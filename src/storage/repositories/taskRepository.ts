import Database from 'better-sqlite3';
import { Task, TaskDestination, TaskStatus } from '../../shared/types';
import { AttachmentRepository } from './attachmentRepository';
import { randomUUID } from 'crypto';
const uuidv4 = () => randomUUID();

export class TaskRepository {
  private attachmentRepo: AttachmentRepository;

  constructor(private db: Database.Database) {
    this.attachmentRepo = new AttachmentRepository(db);
  }

  getAll(): Task[] {
    const stmt = this.db.prepare('SELECT * FROM tasks WHERE deleted_at IS NULL ORDER BY is_pinned DESC, position ASC, created_at DESC');
    return stmt.all() as Task[];
  }

  getTrash(): Task[] {
    const stmt = this.db.prepare(
      "SELECT * FROM tasks WHERE destination = 'trash' OR deleted_at IS NOT NULL ORDER BY updated_at DESC"
    );
    return stmt.all() as Task[];
  }

  getByDestination(destination: TaskDestination): Task[] {
    const stmt = this.db.prepare(
      'SELECT * FROM tasks WHERE destination = ? AND deleted_at IS NULL ORDER BY is_pinned DESC, position ASC, created_at DESC'
    );
    return stmt.all(destination) as Task[];
  }

  getByProjectId(projectId: string): Task[] {
    const stmt = this.db.prepare(
      "SELECT * FROM tasks WHERE project_id = ? AND deleted_at IS NULL AND destination NOT IN ('trash', 'notes') AND COALESCE(is_container, 0) = 0 ORDER BY project_order ASC, created_at ASC"
    );
    return stmt.all(projectId) as Task[];
  }

  getContainerByProjectId(projectId: string): Task | null {
    const stmt = this.db.prepare(
      "SELECT * FROM tasks WHERE project_id = ? AND deleted_at IS NULL AND destination = 'notes' AND COALESCE(is_container, 0) = 1 LIMIT 1"
    );
    return (stmt.get(projectId) as Task) || null;
  }

  getMaterialsByProjectId(projectId: string): Task[] {
    const container = this.getContainerByProjectId(projectId);
    if (!container) return [];
    const stmt = this.db.prepare(
      "SELECT * FROM tasks WHERE parent_id = ? AND deleted_at IS NULL AND destination = 'notes' AND status = 'active' ORDER BY position ASC, updated_at DESC"
    );
    return stmt.all(container.id) as Task[];
  }

  getById(id: string): Task | null {
    const stmt = this.db.prepare('SELECT * FROM tasks WHERE id = ?');
    const row = stmt.get(id);
    return (row as Task) || null;
  }

  create(data: Partial<Task> & { title: string }): Task {
    const id = data.id || `task_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
    const now = new Date().toISOString();

    const isContainer = data.is_container ? 1 : 0;
    const task: Task = {
      id,
      title: data.title,
      notes: isContainer ? undefined : data.notes || undefined,
      destination: data.destination || 'inbox',
      status: data.status || 'active',
      project_id: data.project_id || undefined,
      project_order: data.project_order || 0,
      due_date: data.due_date || undefined,
      due_time: data.due_time || undefined,
      scheduled_date: data.scheduled_date || undefined,
      scheduled_time: data.scheduled_time || undefined,
      delegated_to: data.delegated_to || undefined,
      delegated_date: data.delegated_date || undefined,
      waiting_for: data.waiting_for || undefined,
      check_date: data.check_date || undefined,
      is_pinned: data.parent_id ? 0 : (data.is_pinned ? 1 : 0),
      is_container: isContainer,
      position: data.position !== undefined ? data.position : 0,
      parent_id: data.parent_id || undefined,
      previous_destination: data.previous_destination || undefined,
      reminder_offset: data.reminder_offset !== undefined ? data.reminder_offset : undefined,
      created_at: now,
      updated_at: now,
      completed_at: data.status === 'completed' ? now : undefined,
      deleted_at: undefined,
    };

    const stmt = this.db.prepare(`
      INSERT INTO tasks (
        id, title, notes, destination, status, project_id, project_order,
        due_date, due_time, scheduled_date, scheduled_time, delegated_to,
        delegated_date, waiting_for, check_date, is_pinned, is_container, position, parent_id, previous_destination,
        reminder_offset,
        created_at, updated_at, completed_at, deleted_at
      ) VALUES (
        @id, @title, @notes, @destination, @status, @project_id, @project_order,
        @due_date, @due_time, @scheduled_date, @scheduled_time, @delegated_to,
        @delegated_date, @waiting_for, @check_date, @is_pinned, @is_container, @position, @parent_id, @previous_destination,
        @reminder_offset,
        @created_at, @updated_at, @completed_at, @deleted_at
      )
    `);

    stmt.run({
      id: task.id,
      title: task.title,
      notes: task.notes || null,
      destination: task.destination,
      status: task.status,
      project_id: task.project_id || null,
      project_order: task.project_order || 0,
      due_date: task.due_date || null,
      due_time: task.due_time || null,
      scheduled_date: task.scheduled_date || null,
      scheduled_time: task.scheduled_time || null,
      delegated_to: task.delegated_to || null,
      delegated_date: task.delegated_date || null,
      waiting_for: task.waiting_for || null,
      check_date: task.check_date || null,
      is_pinned: task.is_pinned ? 1 : 0,
      is_container: isContainer,
      position: task.position ?? 0,
      parent_id: task.parent_id || null,
      previous_destination: task.previous_destination || null,
      reminder_offset: task.reminder_offset !== undefined ? task.reminder_offset : null,
      created_at: task.created_at,
      updated_at: task.updated_at,
      completed_at: task.completed_at || null,
      deleted_at: task.deleted_at || null,
    });

    if (task.project_id && task.destination !== 'notes' && task.destination !== 'trash') {
      try {
        const proj = this.db.prepare('SELECT first_step_task_id FROM projects WHERE id = ?').get(task.project_id) as any;
        if (proj && !proj.first_step_task_id) {
          this.db.prepare('UPDATE projects SET first_step_task_id = ?, updated_at = ? WHERE id = ?').run(task.id, task.updated_at, task.project_id);
        }
      } catch (e) {
        console.warn('Failed to update project first step on task create:', e);
      }
    }

    if (!isContainer && task.notes) {
      this.attachmentRepo.syncTaskAttachments(task.id, task.notes);
    }

    return task;
  }

  update(id: string, updates: Partial<Task>): Task {
    const existing = this.getById(id);
    if (!existing) {
      throw new Error(`Task with id ${id} not found`);
    }

    const now = new Date().toISOString();
    let completedAt = existing.completed_at;
    if (updates.status === 'completed' && existing.status !== 'completed') {
      completedAt = now;
    } else if (updates.status === 'active' && existing.status === 'completed') {
      completedAt = null;
    }

    // Сохраняем исходный раздел при перемещении в мусор (например, someday)
    let previousDest = updates.previous_destination !== undefined ? updates.previous_destination : existing.previous_destination;
    let deletedAt = updates.deleted_at !== undefined ? updates.deleted_at : existing.deleted_at;

    if (updates.destination === 'trash' && existing.destination !== 'trash') {
      previousDest = existing.destination;
      deletedAt = now;
    } else if (updates.destination && updates.destination !== 'trash' && existing.destination === 'trash') {
      previousDest = null;
      deletedAt = null;
    }

    const effectiveParentId = updates.parent_id !== undefined ? updates.parent_id : existing.parent_id;
    const effectiveIsContainer =
      updates.is_container !== undefined ? (updates.is_container ? 1 : 0) : (existing.is_container ? 1 : 0);
    const effectiveIsPinned = effectiveParentId
      ? 0
      : (updates.is_pinned !== undefined ? (updates.is_pinned ? 1 : 0) : (existing.is_pinned ? 1 : 0));

    const updatedTask: Task = {
      ...existing,
      ...updates,
      notes: effectiveIsContainer
        ? undefined
        : updates.notes !== undefined
        ? (updates.notes || undefined)
        : existing.notes,
      is_pinned: effectiveIsPinned,
      is_container: effectiveIsContainer,
      position: updates.position !== undefined ? updates.position : existing.position,
      parent_id: effectiveParentId || null,
      reminder_offset: updates.reminder_offset !== undefined ? updates.reminder_offset : existing.reminder_offset,
      updated_at: now,
      completed_at: completedAt,
      previous_destination: previousDest || null,
      deleted_at: deletedAt || null,
    };

    const stmt = this.db.prepare(`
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
    `);

    stmt.run({
      id: updatedTask.id,
      title: updatedTask.title,
      notes: updatedTask.notes || null,
      destination: updatedTask.destination,
      status: updatedTask.status,
      project_id: updatedTask.project_id || null,
      project_order: updatedTask.project_order || 0,
      due_date: updatedTask.due_date || null,
      due_time: updatedTask.due_time || null,
      scheduled_date: updatedTask.scheduled_date || null,
      scheduled_time: updatedTask.scheduled_time || null,
      delegated_to: updatedTask.delegated_to || null,
      delegated_date: updatedTask.delegated_date || null,
      waiting_for: updatedTask.waiting_for || null,
      check_date: updatedTask.check_date || null,
      is_pinned: updatedTask.is_pinned ? 1 : 0,
      is_container: effectiveIsContainer,
      position: updatedTask.position ?? 0,
      parent_id: updatedTask.parent_id || null,
      previous_destination: updatedTask.previous_destination || null,
      reminder_offset: updatedTask.reminder_offset !== undefined ? updatedTask.reminder_offset : null,
      updated_at: updatedTask.updated_at,
      completed_at: updatedTask.completed_at || null,
      deleted_at: updatedTask.deleted_at || null,
    });

    if (existing.project_id && (updatedTask.project_id !== existing.project_id || updatedTask.destination === 'notes' || updatedTask.destination === 'trash')) {
      try {
        const oldProj = this.db.prepare('SELECT first_step_task_id FROM projects WHERE id = ?').get(existing.project_id) as any;
        if (oldProj && oldProj.first_step_task_id === updatedTask.id) {
          const nextStep = this.db.prepare(
            "SELECT id FROM tasks WHERE project_id = ? AND id != ? AND deleted_at IS NULL AND destination NOT IN ('trash', 'notes') ORDER BY project_order ASC, created_at ASC LIMIT 1"
          ).get(existing.project_id, updatedTask.id) as { id: string } | undefined;
          this.db.prepare('UPDATE projects SET first_step_task_id = ?, updated_at = ? WHERE id = ?')
            .run(nextStep ? nextStep.id : null, updatedTask.updated_at, existing.project_id);
        }
      } catch (e) {
        console.warn('Failed to clear/reassign project first step on task update:', e);
      }
    }

    if (updatedTask.project_id && updatedTask.destination !== 'notes' && updatedTask.destination !== 'trash') {
      try {
        const proj = this.db.prepare('SELECT first_step_task_id FROM projects WHERE id = ?').get(updatedTask.project_id) as any;
        if (proj && !proj.first_step_task_id) {
          this.db.prepare('UPDATE projects SET first_step_task_id = ?, updated_at = ? WHERE id = ?').run(updatedTask.id, updatedTask.updated_at, updatedTask.project_id);
        }
      } catch (e) {
        console.warn('Failed to update project first step on task update:', e);
      }
    }

    this.attachmentRepo.syncTaskAttachments(updatedTask.id, updatedTask.notes);

    return updatedTask;
  }

  delete(id: string, permanent: boolean = false): boolean {
    const existing = this.getById(id);
    if (existing && Boolean(existing.is_container)) {
      const childRow = this.db
        .prepare(
          "SELECT COUNT(*) as cnt FROM tasks WHERE parent_id = ? AND destination = 'notes' AND deleted_at IS NULL"
        )
        .get(id) as { cnt: number };
      if (childRow && childRow.cnt > 0) {
        throw new Error('Cannot delete non-empty project materials container');
      }
    }

    if (permanent) {
      const now = new Date().toISOString();
      const stmt = this.db.prepare('DELETE FROM tasks WHERE id = ?');
      const res = stmt.run(id);
      if (res.changes > 0) {
        try {
          this.db
            .prepare('INSERT OR REPLACE INTO sync_tombstones (entity_type, entity_id, deleted_at) VALUES (?, ?, ?)')
            .run('task', id, now);
        } catch {
          // Игнорируем в изолированных тестах, если таблица не инициализирована
        }
        try {
          this.attachmentRepo.cleanupUnusedAttachments(0);
        } catch (e) {
          console.warn('Failed to cleanup unused attachments after permanent delete:', e);
        }
      }
      return res.changes > 0;
    } else {
      const existing = this.getById(id);
      const now = new Date().toISOString();
      const prevDest = existing && existing.destination !== 'trash' ? existing.destination : null;
      const stmt = this.db.prepare(
        "UPDATE tasks SET previous_destination = COALESCE(?, previous_destination, 'inbox'), destination = 'trash', is_pinned = 0, deleted_at = ?, updated_at = ? WHERE id = ?"
      );
      const res = stmt.run(prevDest, now, now, id);
      return res.changes > 0;
    }
  }

  restore(id: string): Task | null {
    const existing = this.getById(id);
    if (!existing) return null;
    const now = new Date().toISOString();
    const restoreDest = existing.previous_destination && existing.previous_destination !== 'trash'
      ? existing.previous_destination
      : 'inbox';
    const stmt = this.db.prepare(
      "UPDATE tasks SET destination = ?, previous_destination = NULL, deleted_at = NULL, status = 'active', updated_at = ? WHERE id = ?"
    );
    stmt.run(restoreDest, now, id);
    return this.getById(id);
  }

  getCompletedTasks(): Task[] {
    const stmt = this.db.prepare("SELECT * FROM tasks WHERE status = 'completed' ORDER BY completed_at DESC");
    return stmt.all() as Task[];
  }

  /**
   * Отвязывает корневой контейнер материалов от завершённого или удалённого проекта.
   * Контейнер становится обычной заметкой в разделе «Заметки», вложенные страницы и их содержимое сохраняются.
   */
  detachContainer(containerId: string, unlinkedTitle?: string): Task {
    const existing = this.getById(containerId);
    if (!existing) {
      throw new Error(`Container with id ${containerId} not found`);
    }

    if (existing.project_id) {
      const proj = this.db
        .prepare('SELECT status, deleted_at FROM projects WHERE id = ?')
        .get(existing.project_id) as { status: string; deleted_at: string | null } | undefined;
      if (proj && proj.status === 'active' && !proj.deleted_at) {
        throw new Error('Cannot detach materials container from an active project');
      }
    }

    const now = new Date().toISOString();
    const tx = this.db.transaction(() => {
      const queue: string[] = [containerId];
      const visited = new Set<string>([containerId]);
      const childStmt = this.db.prepare('SELECT id FROM tasks WHERE parent_id = ?');
      const clearChildProjStmt = this.db.prepare(
        'UPDATE tasks SET project_id = NULL, updated_at = ? WHERE id = ? AND project_id IS NOT NULL'
      );

      while (queue.length > 0) {
        const currId = queue.shift()!;
        const children = childStmt.all(currId) as Array<{ id: string }>;
        for (const child of children) {
          if (!visited.has(child.id)) {
            visited.add(child.id);
            queue.push(child.id);
            clearChildProjStmt.run(now, child.id);
          }
        }
      }

      const finalTitle = unlinkedTitle?.trim() || existing.title;
      this.db
        .prepare(
          'UPDATE tasks SET project_id = NULL, is_container = 0, title = ?, updated_at = ? WHERE id = ?'
        )
        .run(finalTitle, now, containerId);
    });

    tx();
    return this.getById(containerId)!;
  }
}
