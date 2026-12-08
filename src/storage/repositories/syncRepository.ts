import Database from 'better-sqlite3';
import crypto from 'crypto';
import { 
  SyncDevice, 
  SyncTombstone, 
  Task, 
  Project,
  NoteAttachment,
} from '../../shared/types';
import { TaskRepository } from './taskRepository';
import { ProjectRepository } from './projectRepository';
import { AttachmentRepository, extractAttachmentIdsFromNotes } from './attachmentRepository';

function parseTimestamp(ts: any): number {
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  const num = Number(ts);
  if (!isNaN(num) && num > 1000000000) return num;
  let str = String(ts).trim();
  // Поддержка стандартного формата SQLite "YYYY-MM-DD HH:MM:SS"
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(str)) {
    str = str.replace(' ', 'T') + (str.includes('Z') || str.includes('+') ? '' : 'Z');
  }
  const parsed = Date.parse(str);
  return isNaN(parsed) ? 0 : parsed;
}

export function stripLegacyConflictDuplicates(text: string | null | undefined): string | null {
  if (!text) return null;
  // Удаляем устаревшие дублирующие хвосты конфликтов вида "[Версия с компьютера (...)]:"
  const markerIdx = text.search(/(\n\s*(\[|\\\[)Версия с (компьютера|телефона) \([^)]*\)(\]|\\\]):)/i);
  if (markerIdx !== -1) {
    return text.substring(0, markerIdx).trim();
  }
  return text;
}

export class SyncRepository {
  private taskRepo: TaskRepository;
  private projectRepo: ProjectRepository;
  private attachmentRepo: AttachmentRepository;

  constructor(private db: Database.Database) {
    this.taskRepo = new TaskRepository(db);
    this.projectRepo = new ProjectRepository(db);
    this.attachmentRepo = new AttachmentRepository(db);
  }

  getAttachmentRepository(): AttachmentRepository {
    return this.attachmentRepo;
  }

  // Хэширование секретного токена авторизации (в базе хранится только хэш)
  private hashToken(rawToken: string): string {
    return crypto.createHash('sha256').update(rawToken).digest('hex');
  }

  // 1. Управление доверенными устройствами
  getPairedDevices(): SyncDevice[] {
    const stmt = this.db.prepare(`
      SELECT 
        id, 
        device_name as deviceName, 
        paired_at as pairedAt, 
        last_synced_at as lastSyncedAt, 
        (revoked_at IS NOT NULL) as isRevoked
      FROM sync_devices
      ORDER BY paired_at DESC
    `);
    const rows = stmt.all() as Array<{
      id: string;
      deviceName: string;
      pairedAt: string;
      lastSyncedAt: string | null;
      isRevoked: number;
    }>;

    return rows.map((r) => ({
      id: r.id,
      deviceName: r.deviceName,
      pairedAt: r.pairedAt,
      lastSyncedAt: r.lastSyncedAt,
      isRevoked: Boolean(r.isRevoked),
    }));
  }

  registerDevice(deviceName: string, rawToken: string): SyncDevice {
    const id = `dev_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
    const now = new Date().toISOString();
    const tokenHash = this.hashToken(rawToken);

    const stmt = this.db.prepare(`
      INSERT INTO sync_devices (
        id, device_name, token_hash, paired_at, last_synced_at, revoked_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, NULL, NULL, ?, ?)
    `);
    stmt.run(id, deviceName.trim(), tokenHash, now, now, now);

    return {
      id,
      deviceName: deviceName.trim(),
      pairedAt: now,
      lastSyncedAt: null,
      isRevoked: false,
    };
  }

  authenticateDevice(rawToken: string): SyncDevice | null {
    if (!rawToken) return null;
    const tokenHash = this.hashToken(rawToken);

    const stmt = this.db.prepare(`
      SELECT 
        id, 
        device_name as deviceName, 
        paired_at as pairedAt, 
        last_synced_at as lastSyncedAt, 
        revoked_at
      FROM sync_devices
      WHERE token_hash = ?
    `);
    const row = stmt.get(tokenHash) as {
      id: string;
      deviceName: string;
      pairedAt: string;
      lastSyncedAt: string | null;
      revoked_at: string | null;
    } | undefined;

    if (!row || row.revoked_at !== null) {
      return null;
    }

    return {
      id: row.id,
      deviceName: row.deviceName,
      pairedAt: row.pairedAt,
      lastSyncedAt: row.lastSyncedAt,
      isRevoked: false,
    };
  }

  revokeDevice(deviceId: string): boolean {
    const now = new Date().toISOString();
    const stmt = this.db.prepare(`
      UPDATE sync_devices 
      SET revoked_at = ?, updated_at = ? 
      WHERE id = ? AND revoked_at IS NULL
    `);
    const res = stmt.run(now, now, deviceId);
    return res.changes > 0;
  }

  updateDeviceLastSync(deviceId: string, timestamp?: string): void {
    const now = timestamp || new Date().toISOString();
    this.db.prepare(`
      UPDATE sync_devices 
      SET last_synced_at = ?, updated_at = ? 
      WHERE id = ?
    `).run(now, now, deviceId);
  }

  // 2. Временные сессии сопряжения
  createPairingSession(pinCode: string, secretToken: string, ttlSeconds = 600): {
    id: string;
    pinCode: string;
    secretToken: string;
    expiresAt: string;
  } {
    this.cleanExpiredPairings();
    const id = `pair_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
    const now = new Date();
    const expiresDate = new Date(now.getTime() + ttlSeconds * 1000);
    const expiresAt = expiresDate.toISOString();

    const stmt = this.db.prepare(`
      INSERT INTO sync_pairings (id, pin_code, secret_token, expires_at, used_at, created_at)
      VALUES (?, ?, ?, ?, NULL, ?)
    `);
    stmt.run(id, pinCode, secretToken, expiresAt, now.toISOString());

    return {
      id,
      pinCode,
      secretToken,
      expiresAt,
    };
  }

  verifyAndUsePairing(pinOrSecret: string): { id: string } | null {
    const now = new Date().toISOString();
    const stmt = this.db.prepare(`
      SELECT id FROM sync_pairings
      WHERE (pin_code = ? OR secret_token = ?)
        AND expires_at > ?
        AND used_at IS NULL
    `);
    const row = stmt.get(pinOrSecret, pinOrSecret, now) as { id: string } | undefined;

    if (!row) return null;

    // Помечаем как использованный (одноразовый)
    this.db.prepare(`
      UPDATE sync_pairings SET used_at = ? WHERE id = ?
    `).run(now, row.id);

    return { id: row.id };
  }

  cleanExpiredPairings(): void {
    const now = new Date().toISOString();
    this.db.prepare(`
      DELETE FROM sync_pairings 
      WHERE expires_at < ? OR used_at IS NOT NULL
    `).run(now);
  }

  // 3. Метки окончательного удаления (Tombstones)
  recordTombstone(entityType: 'task' | 'project', entityId: string, deletedAt?: string): void {
    const now = deletedAt || new Date().toISOString();
    this.db.prepare(`
      INSERT OR REPLACE INTO sync_tombstones (entity_type, entity_id, deleted_at)
      VALUES (?, ?, ?)
    `).run(entityType, entityId, now);
  }

  // 4. Получение изменений, произошедших после `sinceTimestamp`
  getChangesSince(sinceTimestamp: string | null): {
    tasks: Task[];
    projects: Project[];
    tombstones: SyncTombstone[];
    attachments: NoteAttachment[];
  } {
    // Если sinceTimestamp отсутствует или невалиден — отправляем все существующие данные (первая синхронизация)
    if (!sinceTimestamp) {
      const tasks = this.db.prepare('SELECT * FROM tasks').all() as Task[];
      const projects = this.db.prepare('SELECT * FROM projects').all() as Project[];
      const tombstones = this.db.prepare('SELECT entity_type, entity_id, deleted_at FROM sync_tombstones').all() as SyncTombstone[];
      const attachments = this.attachmentRepo.getAll();
      return { tasks, projects, tombstones, attachments };
    }

    const sinceMs = parseTimestamp(sinceTimestamp);
    if (sinceMs === 0) {
      const tasks = this.db.prepare('SELECT * FROM tasks').all() as Task[];
      const projects = this.db.prepare('SELECT * FROM projects').all() as Project[];
      const tombstones = this.db.prepare('SELECT entity_type, entity_id, deleted_at FROM sync_tombstones').all() as SyncTombstone[];
      const attachments = this.attachmentRepo.getAll();
      return { tasks, projects, tombstones, attachments };
    }

    // Безопасный перехлёст в 5 секунд (5000 мс) нивелирует дрейф часов между устройствами и погрешности миллисекунд
    const safeSinceMs = Math.max(0, sinceMs - 5000);

    const allTasks = this.db.prepare('SELECT * FROM tasks').all() as Task[];
    const tasks = allTasks.filter((t) => parseTimestamp(t.updated_at) > safeSinceMs);

    const allProjects = this.db.prepare('SELECT * FROM projects').all() as Project[];
    const projects = allProjects.filter((p) => parseTimestamp(p.updated_at) > safeSinceMs);

    const allTombstones = this.db.prepare('SELECT entity_type, entity_id, deleted_at FROM sync_tombstones').all() as SyncTombstone[];
    const tombstones = allTombstones.filter((tb) => parseTimestamp(tb.deleted_at) > safeSinceMs);

    // Вложения, обновлённые после safeSinceMs ИЛИ привязанные к изменившимся задачам (важно при дедупликации)
    const referencedAttIds = new Set<string>();
    for (const task of tasks) {
      for (const attId of extractAttachmentIdsFromNotes(task.notes)) {
        referencedAttIds.add(attId);
      }
    }
    const allAttachments = this.attachmentRepo.getAll();
    const attachments = allAttachments.filter(
      (att) => parseTimestamp(att.updated_at) > safeSinceMs || referencedAttIds.has(att.id)
    );

    return { tasks, projects, tombstones, attachments };
  }

  // 5. Безопасное применение изменений клиента с защитой от потери данных
  applyClientChanges(
    clientChanges: {
      tasks?: Task[];
      projects?: Project[];
      tombstones?: SyncTombstone[];
      attachments?: NoteAttachment[];
    },
    deviceId: string
  ): {
    appliedTasks: number;
    appliedProjects: number;
    appliedTombstones: number;
    conflictsResolved: number;
  } {
    let appliedTasks = 0;
    let appliedProjects = 0;
    let appliedTombstones = 0;
    let conflictsResolved = 0;

    const tx = this.db.transaction(() => {
      // 1. Применяем метки удаления (tombstones) с поддержкой camelCase и snake_case
      if (clientChanges.tombstones && clientChanges.tombstones.length > 0) {
        for (const rawT of clientChanges.tombstones) {
          const t = rawT as any;
          const entityType = t.entity_type || t.entityType;
          const entityId = t.entity_id || t.entityId;
          const deletedAt = t.deleted_at || t.deletedAt || new Date().toISOString();

          if (entityType === 'task') {
            const res = this.db.prepare('DELETE FROM tasks WHERE id = ?').run(entityId);
            if (res.changes > 0) appliedTombstones++;
            this.recordTombstone('task', entityId, deletedAt);
          } else if (entityType === 'project') {
            const res = this.db.prepare('DELETE FROM projects WHERE id = ?').run(entityId);
            if (res.changes > 0) appliedTombstones++;
            this.recordTombstone('project', entityId, deletedAt);
          }
        }
      }

      // 2. Применяем изменения проектов с защитой от воскрешения удалённых проектов
      if (clientChanges.projects && clientChanges.projects.length > 0) {
        for (const rawP of clientChanges.projects) {
          const p = rawP as any;
          const projectId = p.id;
          const pTitle = p.title;
          const pDesc = p.description || null;
          const pFirstStep = p.first_step_task_id || p.firstStepTaskId || null;
          const pPlan = p.approximate_plan || p.approximatePlan || null;
          const pCriteria = p.completion_criteria || p.completionCriteria || null;
          const pStatus = p.status || 'active';
          const pIsPinned = p.is_pinned !== undefined ? (p.is_pinned ? 1 : 0) : (p.isPinned !== undefined ? (p.isPinned ? 1 : 0) : 0);
          const pPosition = p.position !== undefined ? Number(p.position) : (p.order !== undefined ? Number(p.order) : (p.sort_order !== undefined ? Number(p.sort_order) : 0));
          const pCreatedAt = p.created_at || p.createdAt || new Date().toISOString();
          const pUpdatedAt = p.updated_at || p.updatedAt || new Date().toISOString();
          const pCompletedAt = p.completed_at || p.completedAt || null;
          const pDeletedAt = p.deleted_at || p.deletedAt || null;

          // Проверяем наличие метки удаления (tombstone) для проекта
          const tombstone = this.db.prepare(
            'SELECT deleted_at FROM sync_tombstones WHERE entity_type = ? AND entity_id = ?'
          ).get('project', projectId) as { deleted_at: string } | undefined;

          if (tombstone && (!pUpdatedAt || tombstone.deleted_at >= pUpdatedAt)) {
            // Проект был окончательно удален — не воскрешаем его!
            continue;
          }

          const local = this.projectRepo.getById(projectId);
          if (!local) {
            // Новый проект с телефона
            this.db.prepare(`
              INSERT INTO projects (
                id, title, description, first_step_task_id, approximate_plan,
                completion_criteria, status, is_pinned, position, created_at, updated_at, completed_at, deleted_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).run(
              projectId,
              pTitle,
              pDesc,
              pFirstStep,
              pPlan,
              pCriteria,
              pStatus,
              pIsPinned,
              pPosition,
              pCreatedAt,
              pUpdatedAt,
              pCompletedAt,
              pDeletedAt
            );
            appliedProjects++;
          } else {
            // Проект уже существует: сравниваем даты обновления
            const clientProjTs = parseTimestamp(pUpdatedAt);
            const localProjTs = parseTimestamp(local.updated_at);
            const isProjClientNewer = clientProjTs > localProjTs || Math.abs(clientProjTs - localProjTs) <= 60000;

            if (isProjClientNewer) {
              const mergedDeletedAt = pDeletedAt !== null ? pDeletedAt : (pStatus === 'trash' ? (local.deleted_at || pUpdatedAt) : local.deleted_at);
              this.db.prepare(`
                UPDATE projects SET
                  title = @title,
                  description = @description,
                  first_step_task_id = @first_step_task_id,
                  approximate_plan = @approximate_plan,
                  completion_criteria = @completion_criteria,
                  status = @status,
                  is_pinned = @is_pinned,
                  position = @position,
                  updated_at = @updated_at,
                  completed_at = @completed_at,
                  deleted_at = @deleted_at
                WHERE id = @id
              `).run({
                id: projectId,
                title: pTitle,
                description: pDesc,
                first_step_task_id: pFirstStep,
                approximate_plan: pPlan,
                completion_criteria: pCriteria,
                status: pStatus,
                is_pinned: pIsPinned,
                position: pPosition !== undefined ? pPosition : (local.position ?? 0),
                updated_at: clientProjTs >= localProjTs ? pUpdatedAt : new Date().toISOString(),
                completed_at: pCompletedAt,
                deleted_at: mergedDeletedAt,
              });
              appliedProjects++;
            }
          }
        }
      }

      // 3. Применяем изменения задач с защитой от воскрешения удалённых задач
      if (clientChanges.tasks && clientChanges.tasks.length > 0) {
        for (const rawT of clientChanges.tasks) {
          const t = rawT as any;
          const taskId = t.id;
          const tTitle = t.title;
          const tNotes = t.notes !== undefined ? t.notes : null;
          const cleanNotes = stripLegacyConflictDuplicates(tNotes !== null ? tNotes : null);

          // Нормализуем destination (например, если мобильный клиент передал 'note' вместо 'notes')
          let tDestination = (t.destination || 'inbox').toLowerCase().trim();
          if (tDestination === 'note') tDestination = 'notes';
          if (tDestination === 'next' || tDestination === 'nextaction' || tDestination === 'nextactions') tDestination = 'next_actions';
          if (tDestination === 'waiting' || tDestination === 'waitingfor') tDestination = 'waiting_for';

          const tStatus = t.status || 'active';
          const tProjectId = t.project_id || t.projectId || null;
          const tProjectOrder = t.project_order !== undefined ? t.project_order : (t.projectOrder !== undefined ? t.projectOrder : 0);
          const tDueDate = t.due_date !== undefined ? t.due_date : (t.dueDate !== undefined ? t.dueDate : null);
          const tDueTime = t.due_time !== undefined ? t.due_time : (t.dueTime !== undefined ? t.dueTime : null);
          const tScheduledDate = t.scheduled_date !== undefined ? t.scheduled_date : (t.scheduledDate !== undefined ? t.scheduledDate : null);
          const tScheduledTime = t.scheduled_time !== undefined ? t.scheduled_time : (t.scheduledTime !== undefined ? t.scheduledTime : null);
          const tDelegatedTo = t.delegated_to !== undefined ? t.delegated_to : (t.delegatedTo !== undefined ? t.delegatedTo : null);
          const tDelegatedDate = t.delegated_date !== undefined ? t.delegated_date : (t.delegatedDate !== undefined ? t.delegatedDate : null);
          const tWaitingFor = t.waiting_for !== undefined ? t.waiting_for : (t.waitingFor !== undefined ? t.waitingFor : null);
          const tCheckDate = t.check_date !== undefined ? t.check_date : (t.checkDate !== undefined ? t.checkDate : null);
          const tIsPinned = t.is_pinned !== undefined ? (t.is_pinned ? 1 : 0) : (t.isPinned !== undefined ? (t.isPinned ? 1 : 0) : 0);
          const hasIsContainerField = t.is_container !== undefined || t.isContainer !== undefined;
          const tIsContainer = hasIsContainerField
            ? ((t.is_container !== undefined ? t.is_container : t.isContainer) ? 1 : 0)
            : undefined;
          const tPosition = t.position !== undefined ? Number(t.position) : (t.order !== undefined ? Number(t.order) : (t.sort_order !== undefined ? Number(t.sort_order) : undefined));

          // Нормализуем parent_id (если мобильный клиент передал пустую строку или строку "null")
          let tParentId: string | null = null;
          const rawParent = t.parent_id !== undefined ? t.parent_id : t.parentId;
          if (rawParent && rawParent !== 'null' && rawParent !== 'undefined' && String(rawParent).trim() !== '') {
            tParentId = String(rawParent).trim();
          }

          const tPreviousDestination = t.previous_destination || t.previousDestination || null;
          
          // Гибкое и отказоустойчивое распознавание reminder_offset в различных форматах клиента (Android/Web)
          let rawReminder: any = undefined;
          if (t.reminder_offset !== undefined) rawReminder = t.reminder_offset;
          else if (t.reminderOffset !== undefined) rawReminder = t.reminderOffset;
          else if (t.reminder_minutes !== undefined) rawReminder = t.reminder_minutes;
          else if (t.reminderMinutes !== undefined) rawReminder = t.reminderMinutes;
          else if (t.reminder !== undefined) rawReminder = t.reminder;
          else if (t.reminder_offset_minutes !== undefined) rawReminder = t.reminder_offset_minutes;
          else if (t.notification_offset !== undefined) rawReminder = t.notification_offset;
          else if (t.notificationOffset !== undefined) rawReminder = t.notificationOffset;

          let tReminderOffset: number | null | undefined = undefined;
          if (rawReminder !== undefined) {
            if (rawReminder === null || rawReminder === '' || rawReminder === 'null') {
              tReminderOffset = null;
            } else if (typeof rawReminder === 'boolean') {
              tReminderOffset = rawReminder ? 0 : null;
            } else {
              const num = Number(rawReminder);
              tReminderOffset = !isNaN(num) ? num : null;
            }
          }

          const tCreatedAt = t.created_at || t.createdAt || new Date().toISOString();
          const tUpdatedAt = t.updated_at || t.updatedAt || new Date().toISOString();
          const tCompletedAt = t.completed_at || t.completedAt || null;
          const tDeletedAt = t.deleted_at || t.deletedAt || null;

          // Проверяем наличие метки удаления (tombstone) для задачи
          const taskTombstone = this.db.prepare(
            'SELECT deleted_at FROM sync_tombstones WHERE entity_type = ? AND entity_id = ?'
          ).get('task', taskId) as { deleted_at: string } | undefined;

          if (taskTombstone && (!tUpdatedAt || taskTombstone.deleted_at >= tUpdatedAt)) {
            // Задача была окончательно удалена — не воскрешаем её!
            continue;
          }

          const local = this.taskRepo.getById(taskId);
          if (!local) {
            let finalIsContainer =
              tIsContainer !== undefined
                ? tIsContainer
                : tDestination === 'notes' && tProjectId && !tParentId && String(taskId).startsWith('proj_materials_')
                ? 1
                : 0;
            let finalCreateParentId = tParentId || undefined;
            let finalCreateProjectId = tProjectId || undefined;

            // Совместимость со старыми мобильными клиентами: отдельную заметку с project_id укладываем внутрь контейнера проекта
            if (tDestination === 'notes' && finalCreateProjectId && !finalCreateParentId && finalIsContainer === 0 && !tDeletedAt) {
              const container = this.projectRepo.ensureContainerForProject(finalCreateProjectId);
              if (container) {
                finalCreateParentId = container.id;
                finalCreateProjectId = undefined;
              }
            }

            // Новая задача с телефона
            this.taskRepo.create({
              id: taskId,
              title: tTitle || 'Без названия',
              notes: cleanNotes || undefined,
              destination: tDestination as any,
              status: tStatus || 'active',
              project_id: finalCreateProjectId,
              project_order: tProjectOrder,
              due_date: tDueDate || undefined,
              due_time: tDueTime || undefined,
              scheduled_date: tScheduledDate || undefined,
              scheduled_time: tScheduledTime || undefined,
              delegated_to: tDelegatedTo || undefined,
              delegated_date: tDelegatedDate || undefined,
              waiting_for: tWaitingFor || undefined,
              check_date: tCheckDate || undefined,
              is_pinned: tIsPinned,
              is_container: finalIsContainer,
              position: tPosition !== undefined ? tPosition : 0,
              parent_id: finalCreateParentId,
              previous_destination: tPreviousDestination || undefined,
              reminder_offset: tReminderOffset !== undefined ? tReminderOffset : null,
            });
            // Фиксируем исходные даты создания/обновления с клиента
            this.db.prepare(`
              UPDATE tasks 
              SET created_at = ?, updated_at = ?, completed_at = ?, deleted_at = ?
              WHERE id = ?
            `).run(tCreatedAt, tUpdatedAt, tCompletedAt, tDeletedAt, taskId);

            appliedTasks++;
          } else {
            // Задача существует на обоих устройствах.
            // Сравниваем временные метки через parseTimestamp
            const clientTs = parseTimestamp(tUpdatedAt);
            const localTs = parseTimestamp(local.updated_at);

            // Проверяем, изменились ли конкретные полезные данные клиентом
            const reminderChanged = tReminderOffset !== undefined && tReminderOffset !== local.reminder_offset;
            const titleChanged = Boolean(tTitle && tTitle !== local.title);
            const notesChanged = Boolean(cleanNotes !== null && cleanNotes !== local.notes);
            const destinationChanged = Boolean(tDestination && tDestination !== local.destination);
            const statusChanged = Boolean(tStatus && tStatus !== local.status);
            const hasScheduledDateField = t.scheduled_date !== undefined || t.scheduledDate !== undefined;
            const hasScheduledTimeField = t.scheduled_time !== undefined || t.scheduledTime !== undefined;
            const hasDueDateField = t.due_date !== undefined || t.dueDate !== undefined;
            const datesChanged = Boolean(
              (hasScheduledDateField && (tScheduledDate ?? null) !== (local.scheduled_date ?? null)) ||
              (hasScheduledTimeField && (tScheduledTime ?? null) !== (local.scheduled_time ?? null)) ||
              (hasDueDateField && (tDueDate ?? null) !== (local.due_date ?? null))
            );
            const pinnedChanged = (t.is_pinned !== undefined || t.isPinned !== undefined) && tIsPinned !== local.is_pinned;
            const containerChanged = hasIsContainerField && tIsContainer !== (local.is_container ? 1 : 0);
            const parentChanged = (t.parent_id !== undefined || t.parentId !== undefined) && tParentId !== local.parent_id;
            const projectChanged = (t.project_id !== undefined || t.projectId !== undefined) && tProjectId !== local.project_id;

            const hasClientDataChanges = reminderChanged || titleChanged || notesChanged || destinationChanged || statusChanged || datesChanged || pinnedChanged || containerChanged || parentChanged || projectChanged;

            // Версия клиента принимается, если:
            // 1. clientTs > localTs (клиент новее)
            // 2. hasClientDataChanges при равных timestamp
            // 3. reminderChanged явно отличается (состояние уведомления изменено на телефоне)
            const shouldApplyClient = clientTs > localTs || 
                                      (hasClientDataChanges && clientTs === localTs) ||
                                      (reminderChanged);

            if (shouldApplyClient) {
              const finalNotes = cleanNotes !== null ? cleanNotes : local.notes;
              const finalReminderOffset = tReminderOffset !== undefined 
                ? tReminderOffset 
                : (local.reminder_offset !== undefined ? local.reminder_offset : null);

              const finalUpdatedAt = clientTs >= localTs ? tUpdatedAt : new Date().toISOString();

              const finalParentId = (t.parent_id !== undefined || t.parentId !== undefined) ? tParentId : (local.parent_id || null);
              let finalIsPinned = (t.is_pinned !== undefined || t.isPinned !== undefined) ? tIsPinned : (local.is_pinned ? 1 : 0);
              if (finalParentId) {
                finalIsPinned = 0;
              }
              const finalIsContainer = hasIsContainerField ? tIsContainer! : (local.is_container ? 1 : 0);

              this.db.prepare(`
                UPDATE tasks SET
                  title = @title,
                  notes = @notes,
                  destination = @destination,
                  status = @status,
                  project_id = @project_id,
                  project_order = @project_order,
                  due_date = @due_date,
                  due_time = @due_time,
                  scheduled_date = @scheduled_date,
                  scheduled_time = @scheduled_time,
                  delegated_to = @delegated_to,
                  delegated_date = @delegated_date,
                  waiting_for = @waiting_for,
                  check_date = @check_date,
                  is_pinned = @is_pinned,
                  is_container = @is_container,
                  position = @position,
                  parent_id = @parent_id,
                  previous_destination = @previous_destination,
                  reminder_offset = @reminder_offset,
                  updated_at = @updated_at,
                  completed_at = @completed_at,
                  deleted_at = @deleted_at
                WHERE id = @id
              `).run({
                id: taskId,
                title: tTitle || local.title,
                notes: finalIsContainer ? null : finalNotes,
                destination: tDestination || local.destination,
                status: tStatus || local.status,
                project_id: tProjectId !== undefined ? tProjectId : local.project_id,
                project_order: tProjectOrder !== undefined ? tProjectOrder : local.project_order,
                due_date: tDueDate !== undefined ? tDueDate : local.due_date,
                due_time: tDueTime !== undefined ? tDueTime : local.due_time,
                scheduled_date: tScheduledDate !== undefined ? tScheduledDate : local.scheduled_date,
                scheduled_time: tScheduledTime !== undefined ? tScheduledTime : local.scheduled_time,
                delegated_to: tDelegatedTo !== undefined ? tDelegatedTo : local.delegated_to,
                delegated_date: tDelegatedDate !== undefined ? tDelegatedDate : local.delegated_date,
                waiting_for: tWaitingFor !== undefined ? tWaitingFor : local.waiting_for,
                check_date: tCheckDate !== undefined ? tCheckDate : local.check_date,
                is_pinned: finalIsPinned,
                is_container: finalIsContainer,
                position: tPosition !== undefined ? tPosition : (local.position ?? 0),
                parent_id: finalParentId,
                previous_destination: tPreviousDestination || local.previous_destination || null,
                reminder_offset: finalReminderOffset,
                updated_at: finalUpdatedAt,
                completed_at: tCompletedAt !== undefined ? tCompletedAt : local.completed_at,
                deleted_at: tDeletedAt !== undefined ? tDeletedAt : local.deleted_at,
              });

              const persistedNotes = finalIsContainer ? null : finalNotes;
              this.attachmentRepo.syncTaskAttachments(taskId, persistedNotes);

              appliedTasks++;
            } else if (localTs > clientTs) {
              // Версия на компьютере новее — компьютерные изменения вернутся клиенту в serverChanges
            }
          }
        }
      }

      // 4. Применяем метаданные вложений клиента (сами бинарные файлы передаются отдельно)
      if (clientChanges.attachments && clientChanges.attachments.length > 0) {
        for (const rawAtt of clientChanges.attachments) {
          const a = rawAtt as any;
          const sha256 = a.sha256 || a.hash;
          if (!sha256) continue;
          this.attachmentRepo.upsertMetadataFromSync({
            id: a.id,
            sha256: String(sha256).toLowerCase(),
            mime_type: a.mime_type || a.mimeType || 'image/webp',
            file_size: Number(a.file_size ?? a.fileSize ?? 0),
            width: Number(a.width ?? 1),
            height: Number(a.height ?? 1),
            aspect_ratio: a.aspect_ratio ?? a.aspectRatio,
            storage_path: a.storage_path || a.storagePath,
            created_at: a.created_at || a.createdAt,
            updated_at: a.updated_at || a.updatedAt,
          });
        }
      }

      // Обновляем отметку времени последней синхронизации для устройства
      this.updateDeviceLastSync(deviceId);
    });

    tx();

    return {
      appliedTasks,
      appliedProjects,
      appliedTombstones,
      conflictsResolved,
    };
  }
}
