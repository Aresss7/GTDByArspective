import Database from 'better-sqlite3';
import { Task, TaskDestination, TaskStatus } from '../../shared/types';
import { randomUUID } from 'crypto';
const uuidv4 = () => randomUUID();

export class TaskRepository {
  constructor(private db: Database.Database) {}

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
      "SELECT * FROM tasks WHERE project_id = ? AND deleted_at IS NULL AND destination != 'trash' ORDER BY project_order ASC, created_at ASC"
    );
    return stmt.all(projectId) as Task[];
  }

  getById(id: string): Task | null {
    const stmt = this.db.prepare('SELECT * FROM tasks WHERE id = ?');
    const row = stmt.get(id);
    return (row as Task) || null;
  }

  create(data: Partial<Task> & { title: string }): Task {
    const id = data.id || `task_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
    const now = new Date().toISOString();

    const task: Task = {
      id,
      title: data.title,
      notes: data.notes || undefined,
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
        delegated_date, waiting_for, check_date, is_pinned, position, parent_id, previous_destination,
        reminder_offset,
        created_at, updated_at, completed_at, deleted_at
      ) VALUES (
        @id, @title, @notes, @destination, @status, @project_id, @project_order,
        @due_date, @due_time, @scheduled_date, @scheduled_time, @delegated_to,
        @delegated_date, @waiting_for, @check_date, @is_pinned, @position, @parent_id, @previous_destination,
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
      position: task.position ?? 0,
      parent_id: task.parent_id || null,
      previous_destination: task.previous_destination || null,
      reminder_offset: task.reminder_offset !== undefined ? task.reminder_offset : null,
      created_at: task.created_at,
      updated_at: task.updated_at,
      completed_at: task.completed_at || null,
      deleted_at: task.deleted_at || null,
    });

    if (task.project_id) {
      try {
        const proj = this.db.prepare('SELECT first_step_task_id FROM projects WHERE id = ?').get(task.project_id) as any;
        if (proj && !proj.first_step_task_id) {
          this.db.prepare('UPDATE projects SET first_step_task_id = ?, updated_at = ? WHERE id = ?').run(task.id, task.updated_at, task.project_id);
        }
      } catch (e) {
        console.warn('Failed to update project first step on task create:', e);
      }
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
    const effectiveIsPinned = effectiveParentId
      ? 0
      : (updates.is_pinned !== undefined ? (updates.is_pinned ? 1 : 0) : (existing.is_pinned ? 1 : 0));

    const updatedTask: Task = {
      ...existing,
      ...updates,
      is_pinned: effectiveIsPinned,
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
      position: updatedTask.position ?? 0,
      parent_id: updatedTask.parent_id || null,
      previous_destination: updatedTask.previous_destination || null,
      reminder_offset: updatedTask.reminder_offset !== undefined ? updatedTask.reminder_offset : null,
      updated_at: updatedTask.updated_at,
      completed_at: updatedTask.completed_at || null,
      deleted_at: updatedTask.deleted_at || null,
    });

    if (updatedTask.project_id) {
      try {
        const proj = this.db.prepare('SELECT first_step_task_id FROM projects WHERE id = ?').get(updatedTask.project_id) as any;
        if (proj && !proj.first_step_task_id) {
          this.db.prepare('UPDATE projects SET first_step_task_id = ?, updated_at = ? WHERE id = ?').run(updatedTask.id, updatedTask.updated_at, updatedTask.project_id);
        }
      } catch (e) {
        console.warn('Failed to update project first step on task update:', e);
      }
    }

    return updatedTask;
  }

  delete(id: string, permanent: boolean = false): boolean {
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
}
