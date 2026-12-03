import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import { Task } from '../../src/shared/types';
import { runMigrations } from '../../src/storage/migrations/runner';
import { TaskRepository } from '../../src/storage/repositories/taskRepository';
import {
  sortNotesForDisplay,
  getNextPinnedNotePosition,
  buildNoteSaveUpdates,
} from '../../src/renderer/src/utils/noteSorting';

function makeNote(overrides: Partial<Task> & { id: string; title: string }): Task {
  return {
    destination: 'notes',
    status: 'active',
    is_pinned: 0,
    is_container: 0,
    position: 0,
    created_at: '2026-12-01T10:00:00.000Z',
    updated_at: '2026-12-01T10:00:00.000Z',
    ...overrides,
  };
}

describe('Pinned & Unpinned Notes Ordering', () => {
  let db: Database.Database;
  let taskRepo: TaskRepository;

  beforeEach(() => {
    db = new Database(':memory:');
    runMigrations(db);
    taskRepo = new TaskRepository(db);
  });

  afterEach(() => {
    db.close();
  });

  it('keeps the 2nd pinned note in 2nd place after editing when pinned notes have explicit positions', () => {
    const pin1 = makeNote({
      id: 'p1',
      title: 'Pinned 1',
      is_pinned: 1,
      position: 1000,
      created_at: '2026-12-01T08:00:00.000Z',
      updated_at: '2026-12-01T08:00:00.000Z',
    });
    const pin2 = makeNote({
      id: 'p2',
      title: 'Pinned 2',
      is_pinned: 1,
      position: 2000,
      created_at: '2026-12-01T09:00:00.000Z',
      updated_at: '2026-12-01T09:00:00.000Z',
    });

    const saveUpdates = buildNoteSaveUpdates(pin2, 'Pinned 2 (edited)', 'Updated text');
    expect(saveUpdates.position).toBeUndefined();

    const pin2Edited: Task = {
      ...pin2,
      ...saveUpdates,
      updated_at: '2026-12-02T12:00:00.000Z',
    };

    const sorted = sortNotesForDisplay([pin2Edited, pin1]);
    expect(sorted.map((n) => n.id)).toEqual(['p1', 'p2']);
  });

  it('keeps the 2nd pinned note in 2nd place even if both pinned notes have position 0', () => {
    const pin1 = makeNote({
      id: 'p1',
      title: 'Pinned 1',
      is_pinned: 1,
      position: 0,
      created_at: '2026-12-01T11:00:00.000Z',
      updated_at: '2026-12-01T11:00:00.000Z',
    });
    const pin2 = makeNote({
      id: 'p2',
      title: 'Pinned 2',
      is_pinned: 1,
      position: 0,
      created_at: '2026-12-01T10:00:00.000Z',
      updated_at: '2026-12-01T10:00:00.000Z',
    });

    const saveUpdates = buildNoteSaveUpdates(pin2, 'Pinned 2 (edited)', 'New content');
    const pin2Edited: Task = {
      ...pin2,
      ...saveUpdates,
      updated_at: '2026-12-02T15:00:00.000Z',
    };

    const sorted = sortNotesForDisplay([pin2Edited, pin1]);
    expect(sorted.map((n) => n.id)).toEqual(['p1', 'p2']);
  });

  it('moves an edited unpinned note to the very top of unpinned notes (right after pinned notes)', () => {
    const pin1 = makeNote({
      id: 'p1',
      title: 'Pinned 1',
      is_pinned: 1,
      position: 1000,
      updated_at: '2026-12-01T08:00:00.000Z',
    });
    const pin2 = makeNote({
      id: 'p2',
      title: 'Pinned 2',
      is_pinned: 1,
      position: 2000,
      updated_at: '2026-12-01T09:00:00.000Z',
    });
    const unpinnedTop = makeNote({
      id: 'u1',
      title: 'Unpinned Recent',
      is_pinned: 0,
      position: 0,
      updated_at: '2026-12-01T12:00:00.000Z',
    });
    const unpinnedOlderWithManualPos = makeNote({
      id: 'u2',
      title: 'Unpinned Older',
      is_pinned: 0,
      position: 3000,
      updated_at: '2026-12-01T07:00:00.000Z',
    });

    const saveUpdates = buildNoteSaveUpdates(unpinnedOlderWithManualPos, 'Unpinned Older (edited)', 'Fresh body');
    expect(saveUpdates.position).toBe(0);

    const u2Edited: Task = {
      ...unpinnedOlderWithManualPos,
      ...saveUpdates,
      updated_at: '2026-12-02T16:00:00.000Z',
    };

    const sorted = sortNotesForDisplay([unpinnedTop, pin2, u2Edited, pin1]);
    expect(sorted.map((n) => n.id)).toEqual(['p1', 'p2', 'u2', 'u1']);
  });

  it('assigns sequential positions when pinning notes one after another', () => {
    const existing = [
      makeNote({ id: 'p1', title: 'Pinned 1', is_pinned: 1, position: 1000 }),
      makeNote({ id: 'u1', title: 'Unpinned 1', is_pinned: 0, position: 5000 }),
    ];

    expect(getNextPinnedNotePosition([])).toBe(1000);
    expect(getNextPinnedNotePosition(existing)).toBe(2000);
  });

  it('preserves visual order of legacy position=0 pinned notes via migration 012 and edits in TaskRepository', () => {
    const legacyDb = new Database(':memory:');
    // Создаём схему до 11 миграции включительно без 12-й, имитируя старую БД
    legacyDb.exec(`
      CREATE TABLE tasks (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        notes TEXT,
        destination TEXT NOT NULL DEFAULT 'inbox',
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
        is_container INTEGER DEFAULT 0,
        position REAL DEFAULT 0,
        parent_id TEXT,
        previous_destination TEXT,
        reminder_offset INTEGER,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        completed_at TEXT,
        deleted_at TEXT
      );
      CREATE TABLE projects (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT,
        completion_criteria TEXT,
        status TEXT NOT NULL DEFAULT 'active',
        first_step_task_id TEXT,
        is_pinned INTEGER DEFAULT 0,
        position REAL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        completed_at TEXT,
        deleted_at TEXT
      );
      CREATE TABLE schema_migrations (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL
      );
    `);
    for (let id = 1; id <= 11; id++) {
      legacyDb
        .prepare('INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)')
        .run(id, `legacy_${id}`, '2026-12-01T00:00:00.000Z');
    }

    // Legacy Pin 1 (первый визуально за счёт updated_at 12:00, несмотря на более старый created_at)
    legacyDb
      .prepare(
        "INSERT INTO tasks (id, title, destination, status, is_pinned, position, created_at, updated_at) VALUES (?, ?, 'notes', 'active', 1, 0, ?, ?)"
      )
      .run('legacy_p1', 'Pin 1', '2026-11-01T10:00:00.000Z', '2026-12-01T12:00:00.000Z');
    // Legacy Pin 2 (второй визуально за счёт updated_at 11:00)
    legacyDb
      .prepare(
        "INSERT INTO tasks (id, title, destination, status, is_pinned, position, created_at, updated_at) VALUES (?, ?, 'notes', 'active', 1, 0, ?, ?)"
      )
      .run('legacy_p2', 'Pin 2', '2026-11-15T10:00:00.000Z', '2026-12-01T11:00:00.000Z');

    runMigrations(legacyDb);
    const repo = new TaskRepository(legacyDb);

    const p1Before = repo.getById('legacy_p1')!;
    const p2Before = repo.getById('legacy_p2')!;
    expect(p1Before.position).toBe(1000);
    expect(p2Before.position).toBe(2000);
    expect(p1Before.updated_at).toBe('2026-12-01T12:00:00.000Z');
    expect(p2Before.updated_at).toBe('2026-12-01T11:00:00.000Z');

    // Редактируем вторую закреплённую заметку
    const updates = buildNoteSaveUpdates(p2Before, 'Pin 2 edited', 'Body');
    repo.update('legacy_p2', updates);

    const sortedAfter = sortNotesForDisplay(repo.getByDestination('notes'));
    expect(sortedAfter.map((n) => n.id)).toEqual(['legacy_p1', 'legacy_p2']);

    legacyDb.close();
  });

  it('clears all text from a note in TaskRepository when saving empty content', () => {
    const created = taskRepo.create({
      title: 'Note to clear',
      notes: 'Initial note text',
      destination: 'notes',
      status: 'active',
    });
    expect(created.notes).toBe('Initial note text');

    const emptyUpdates = buildNoteSaveUpdates(created, 'Note to clear', '   ');
    expect(emptyUpdates.notes).toBeNull();

    const updated = taskRepo.update(created.id, emptyUpdates);
    expect(updated.notes).toBeUndefined();

    const reloaded = taskRepo.getById(created.id);
    expect(reloaded?.notes).toBeNull();
  });
});
