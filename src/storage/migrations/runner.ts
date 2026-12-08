import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';

export interface Migration {
  id: number;
  name: string;
  up: (db: Database.Database) => void;
}

export const migrations: Migration[] = [
  {
    id: 1,
    name: '001_initial_schema',
    up: (db: Database.Database) => {
      // Таблица проектов
      db.exec(`
        CREATE TABLE IF NOT EXISTS projects (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          description TEXT,
          first_step_task_id TEXT,
          approximate_plan TEXT,
          completion_criteria TEXT,
          status TEXT NOT NULL DEFAULT 'active',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          completed_at TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_projects_status ON projects(status);
      `);

      // Таблица задач
      db.exec(`
        CREATE TABLE IF NOT EXISTS tasks (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          notes TEXT,
          destination TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'active',
          project_id TEXT,
          project_order INTEGER DEFAULT 0,
          due_date TEXT,
          due_time TEXT,
          scheduled_date TEXT,
          scheduled_time TEXT,
          delegated_to TEXT,
          delegated_date TEXT,
          waiting_for TEXT,
          check_date TEXT,
          is_pinned INTEGER DEFAULT 0,
          previous_destination TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          completed_at TEXT,
          deleted_at TEXT,
          FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL
        );

        CREATE INDEX IF NOT EXISTS idx_tasks_dest_status ON tasks(destination, status);
        CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(project_id);
        CREATE INDEX IF NOT EXISTS idx_tasks_scheduled ON tasks(scheduled_date);
        CREATE INDEX IF NOT EXISTS idx_tasks_due ON tasks(due_date);
      `);

      // Таблица активных сессий разбора корзины
      db.exec(`
        CREATE TABLE IF NOT EXISTS processing_sessions (
          id TEXT PRIMARY KEY,
          current_task_id TEXT NOT NULL,
          current_question TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'in_progress',
          context_data TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          FOREIGN KEY (current_task_id) REFERENCES tasks(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_sessions_status ON processing_sessions(status);
      `);

      // Таблица истории переходов в сессии (для кнопки «Назад» и отката)
      db.exec(`
        CREATE TABLE IF NOT EXISTS processing_steps_history (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          session_id TEXT NOT NULL,
          question TEXT NOT NULL,
          answer_chosen TEXT NOT NULL,
          snapshot_json TEXT,
          created_at TEXT NOT NULL,
          FOREIGN KEY (session_id) REFERENCES processing_sessions(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_history_session ON processing_steps_history(session_id);
      `);
    },
  },
  {
    id: 2,
    name: '002_sync_support',
    up: (db: Database.Database) => {
      // 1. Поле мягкого удаления для проектов (deleted_at)
      const projectCols = db.pragma('table_info(projects)') as Array<{ name: string }>;
      if (!projectCols.some((col) => col.name === 'deleted_at')) {
        db.exec('ALTER TABLE projects ADD COLUMN deleted_at TEXT;');
      }

      // 2. Журнал меток окончательного удаления (tombstones) для бесконфликтной синхронизации
      db.exec(`
        CREATE TABLE IF NOT EXISTS sync_tombstones (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          entity_type TEXT NOT NULL,
          entity_id TEXT NOT NULL,
          deleted_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_sync_tombstones_type_time ON sync_tombstones(entity_type, deleted_at);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_sync_tombstones_entity ON sync_tombstones(entity_type, entity_id);
      `);

      // 3. Таблица сопряжённых доверенных устройств
      db.exec(`
        CREATE TABLE IF NOT EXISTS sync_devices (
          id TEXT PRIMARY KEY,
          device_name TEXT NOT NULL,
          token_hash TEXT NOT NULL UNIQUE,
          paired_at TEXT NOT NULL,
          last_synced_at TEXT,
          revoked_at TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_sync_devices_token ON sync_devices(token_hash);
      `);

      // 4. Временные сессии сопряжения (PIN + одноразовый секретный токен для QR-кода)
      db.exec(`
        CREATE TABLE IF NOT EXISTS sync_pairings (
          id TEXT PRIMARY KEY,
          pin_code TEXT NOT NULL,
          secret_token TEXT NOT NULL UNIQUE,
          expires_at TEXT NOT NULL,
          used_at TEXT,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_sync_pairings_pin ON sync_pairings(pin_code);
      `);
    },
  },
  {
    id: 3,
    name: '003_link_preview_cache',
    up: (db: Database.Database) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS link_preview_cache (
          url TEXT PRIMARY KEY,
          title TEXT,
          description TEXT,
          image_url TEXT,
          fetched_at TEXT NOT NULL
        );
      `);
    },
  },
  {
    id: 4,
    name: '004_task_enhancements',
    up: (db: Database.Database) => {
      const taskCols = db.pragma('table_info(tasks)') as Array<{ name: string }>;
      if (!taskCols.some((col) => col.name === 'is_pinned')) {
        db.exec('ALTER TABLE tasks ADD COLUMN is_pinned INTEGER DEFAULT 0;');
      }
      if (!taskCols.some((col) => col.name === 'delegated_date')) {
        db.exec('ALTER TABLE tasks ADD COLUMN delegated_date TEXT;');
      }
      if (!taskCols.some((col) => col.name === 'previous_destination')) {
        db.exec('ALTER TABLE tasks ADD COLUMN previous_destination TEXT;');
      }
    },
  },
  {
    id: 5,
    name: '005_clean_pinned_trash',
    up: (db: Database.Database) => {
      db.exec("UPDATE tasks SET is_pinned = 0 WHERE destination = 'trash' OR deleted_at IS NOT NULL;");
    },
  },
  {
    id: 6,
    name: '006_task_reminder_offset',
    up: (db: Database.Database) => {
      const taskCols = db.pragma('table_info(tasks)') as Array<{ name: string }>;
      if (!taskCols.some((col) => col.name === 'reminder_offset')) {
        db.exec('ALTER TABLE tasks ADD COLUMN reminder_offset INTEGER DEFAULT NULL;');
      }
    },
  },
  {
    id: 7,
    name: '007_project_pinning_and_task_position',
    up: (db: Database.Database) => {
      const projCols = db.pragma('table_info(projects)') as Array<{ name: string }>;
      if (!projCols.some((col) => col.name === 'is_pinned')) {
        db.exec('ALTER TABLE projects ADD COLUMN is_pinned INTEGER DEFAULT 0;');
      }
      const taskCols = db.pragma('table_info(tasks)') as Array<{ name: string }>;
      if (!taskCols.some((col) => col.name === 'position')) {
        db.exec('ALTER TABLE tasks ADD COLUMN position REAL DEFAULT 0;');
      }
    },
  },
  {
    id: 8,
    name: '008_project_position',
    up: (db: Database.Database) => {
      const projCols = db.pragma('table_info(projects)') as Array<{ name: string }>;
      if (!projCols.some((col) => col.name === 'position')) {
        db.exec('ALTER TABLE projects ADD COLUMN position REAL DEFAULT 0;');
      }
    },
  },
  {
    id: 9,
    name: '009_nested_pages',
    up: (db: Database.Database) => {
      const taskCols = db.pragma('table_info(tasks)') as Array<{ name: string }>;
      if (!taskCols.some((col) => col.name === 'parent_id')) {
        db.exec('ALTER TABLE tasks ADD COLUMN parent_id TEXT;');
        db.exec('CREATE INDEX IF NOT EXISTS idx_tasks_parent ON tasks(parent_id);');
      }
    },
  },
  {
    id: 10,
    name: '010_clean_pinned_nested_pages',
    up: (db: Database.Database) => {
      db.exec("UPDATE tasks SET is_pinned = 0 WHERE parent_id IS NOT NULL AND parent_id != '';");
    },
  },
  {
    id: 11,
    name: '011_project_material_containers',
    up: (db: Database.Database) => {
      const taskCols = db.pragma('table_info(tasks)') as Array<{ name: string }>;
      if (!taskCols.some((col) => col.name === 'is_container')) {
        db.exec('ALTER TABLE tasks ADD COLUMN is_container INTEGER DEFAULT 0;');
      }

      const now = new Date().toISOString();
      const projects = db.prepare('SELECT id, title FROM projects').all() as Array<{
        id: string;
        title: string;
      }>;

      for (const proj of projects) {
        // Проверяем, есть ли у проекта существующие заметки-материалы или уже созданный контейнер
        const existingContainer = db
          .prepare(
            "SELECT id FROM tasks WHERE project_id = ? AND destination = 'notes' AND COALESCE(is_container, 0) = 1 AND deleted_at IS NULL LIMIT 1"
          )
          .get(proj.id) as { id: string } | undefined;

        const legacyProjectNotes = db
          .prepare(
            "SELECT id, parent_id FROM tasks WHERE project_id = ? AND destination = 'notes' AND COALESCE(is_container, 0) = 0 AND deleted_at IS NULL"
          )
          .all(proj.id) as Array<{ id: string; parent_id: string | null }>;

        // Если у проекта нет ни контейнера, ни legacy-материалов — не создаём пустой контейнер заранее
        if (!existingContainer && legacyProjectNotes.length === 0) {
          continue;
        }

        let containerId: string;
        if (existingContainer) {
          containerId = existingContainer.id;
        } else {
          const deterministicId = `proj_materials_${proj.id}`;
          const collision = db.prepare('SELECT id FROM tasks WHERE id = ?').get(deterministicId) as
            | { id: string }
            | undefined;
          containerId = collision
            ? `proj_materials_${proj.id}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
            : deterministicId;

          const containerTitle = `${proj.title} — Материалы`;
          db.prepare(
            `INSERT INTO tasks (
              id, title, notes, destination, status, project_id, project_order,
              is_pinned, is_container, position, parent_id, created_at, updated_at
            ) VALUES (?, ?, NULL, 'notes', 'active', ?, 0, 0, 1, 0, NULL, ?, ?)`
          ).run(containerId, containerTitle, proj.id, now, now);
        }

        // Переносим ранее созданные отдельные заметки проекта внутрь корневого контейнера с сохранением вложенности
        if (legacyProjectNotes.length > 0) {
          const legacyIds = new Set(legacyProjectNotes.map((n) => n.id));
          const moveRootStmt = db.prepare(
            'UPDATE tasks SET parent_id = ?, project_id = NULL, is_pinned = 0, is_container = 0, updated_at = ? WHERE id = ?'
          );
          const moveChildStmt = db.prepare(
            'UPDATE tasks SET project_id = NULL, is_pinned = 0, is_container = 0, updated_at = ? WHERE id = ?'
          );

          for (const legacy of legacyProjectNotes) {
            if (!legacy.parent_id || !legacyIds.has(legacy.parent_id)) {
              moveRootStmt.run(containerId, now, legacy.id);
            } else {
              moveChildStmt.run(now, legacy.id);
            }
          }
        }
      }
    },
  },
  {
    id: 12,
    name: '012_preserve_pinned_notes_position',
    up: (db: Database.Database) => {
      const pinnedNotes = db
        .prepare(
          "SELECT id, position, updated_at, created_at FROM tasks WHERE destination = 'notes' AND deleted_at IS NULL AND (parent_id IS NULL OR parent_id = '') AND is_pinned = 1"
        )
        .all() as Array<{
        id: string;
        position: number | null;
        updated_at: string | null;
        created_at: string;
      }>;

      if (pinnedNotes.length === 0) return;

      const hasUnpositioned = pinnedNotes.some((n) => !(typeof n.position === 'number' && n.position > 0));
      if (!hasUnpositioned) return;

      // Фиксируем текущий визуальный порядок закреплённых заметок в position без изменения updated_at
      const ordered = [...pinnedNotes].sort((a, b) => {
        const posA = typeof a.position === 'number' && a.position > 0 ? a.position : null;
        const posB = typeof b.position === 'number' && b.position > 0 ? b.position : null;
        if (posA !== null && posB !== null && posA !== posB) return posA - posB;
        if (posA === null && posB !== null) return -1;
        if (posA !== null && posB === null) return 1;
        const aTime = new Date(a.updated_at || a.created_at).getTime();
        const bTime = new Date(b.updated_at || b.created_at).getTime();
        return bTime - aTime;
      });

      const stmt = db.prepare('UPDATE tasks SET position = ? WHERE id = ?');
      ordered.forEach((n, index) => {
        stmt.run((index + 1) * 1000, n.id);
      });
    },
  },
  {
    id: 13,
    name: '013_note_attachments',
    up: (db: Database.Database) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS attachments (
          id TEXT PRIMARY KEY,
          sha256 TEXT NOT NULL UNIQUE,
          mime_type TEXT NOT NULL DEFAULT 'image/webp',
          file_size INTEGER NOT NULL,
          thumb_size INTEGER DEFAULT 0,
          width INTEGER NOT NULL,
          height INTEGER NOT NULL,
          aspect_ratio REAL NOT NULL,
          storage_path TEXT NOT NULL,
          thumb_path TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE UNIQUE INDEX IF NOT EXISTS idx_attachments_sha256 ON attachments(sha256);
        CREATE INDEX IF NOT EXISTS idx_attachments_created_at ON attachments(created_at DESC);

        CREATE TABLE IF NOT EXISTS task_attachments (
          task_id TEXT NOT NULL,
          attachment_id TEXT NOT NULL,
          created_at TEXT NOT NULL,
          PRIMARY KEY (task_id, attachment_id),
          FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
          FOREIGN KEY (attachment_id) REFERENCES attachments(id) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_task_attachments_attachment ON task_attachments(attachment_id);
        CREATE INDEX IF NOT EXISTS idx_task_attachments_task ON task_attachments(task_id);
      `);
    },
  },
];

export function runMigrations(db: Database.Database): void {
  // Включаем поддержку внешних ключей и WAL-режим для надежности
  db.pragma('foreign_keys = ON');
  db.pragma('journal_mode = WAL');

  db.exec(`
    CREATE TABLE IF NOT EXISTS _migrations (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const appliedRows = db.prepare('SELECT id FROM _migrations').all() as { id: number }[];
  const appliedIds = new Set(appliedRows.map((r) => r.id));

  const hasUnapplied = migrations.some((m) => !appliedIds.has(m.id));

  // Перед применением новых миграций к существующей базе создаём автоматический страховочный бэкап
  if (hasUnapplied && appliedIds.size > 0 && db.name && db.name !== ':memory:') {
    try {
      const backupDir = path.join(path.dirname(db.name), 'backups');
      if (!fs.existsSync(backupDir)) {
        fs.mkdirSync(backupDir, { recursive: true });
      }
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const backupPath = path.join(backupDir, `pre-migration-backup-${timestamp}.db`);
      db.prepare('VACUUM INTO ?').run(backupPath);
    } catch (e) {
      console.warn('Could not create pre-migration backup:', e);
    }
  }

  const insertMigration = db.prepare(
    'INSERT INTO _migrations (id, name, applied_at) VALUES (?, ?, ?)'
  );

  for (const migration of migrations) {
    if (!appliedIds.has(migration.id)) {
      const applyTx = db.transaction(() => {
        migration.up(db);
        insertMigration.run(migration.id, migration.name, new Date().toISOString());
      });
      applyTx();
    }
  }
}
