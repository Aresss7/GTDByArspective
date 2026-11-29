import { describe, it, expect, beforeEach } from 'vitest';
import Database from 'better-sqlite3';
import { runMigrations } from '../../src/storage/migrations/runner';
import { TaskRepository } from '../../src/storage/repositories/taskRepository';
import { SyncRepository } from '../../src/storage/repositories/syncRepository';
import { Task } from '../../src/shared/types';

describe('Nested Pages (Вложенные страницы)', () => {
  let db: Database.Database;
  let taskRepo: TaskRepository;
  let syncRepo: SyncRepository;

  beforeEach(() => {
    db = new Database(':memory:');
    runMigrations(db);
    taskRepo = new TaskRepository(db);
    syncRepo = new SyncRepository(db, taskRepo);
  });

  it('migration 009 adds parent_id column and creates index', () => {
    const cols = db.pragma('table_info(tasks)') as Array<{ name: string }>;
    expect(cols.some((c) => c.name === 'parent_id')).toBe(true);

    const indexes = db.pragma('index_list(tasks)') as Array<{ name: string }>;
    expect(indexes.some((i) => i.name === 'idx_tasks_parent')).toBe(true);
  });

  it('creates top-level notes with parent_id = undefined/null', () => {
    const rootNote = taskRepo.create({
      title: 'Root Note',
      destination: 'notes',
    });
    expect(rootNote.parent_id).toBeUndefined();

    const fetched = taskRepo.getById(rootNote.id);
    expect(fetched?.parent_id).toBeNull();
  });

  it('creates subpage with parent_id pointing to parent note', () => {
    const parent = taskRepo.create({
      title: 'Parent Page',
      destination: 'notes',
    });

    const child = taskRepo.create({
      title: 'Child Page',
      destination: 'notes',
      parent_id: parent.id,
    });

    expect(child.parent_id).toBe(parent.id);

    const fetchedChild = taskRepo.getById(child.id);
    expect(fetchedChild?.parent_id).toBe(parent.id);
  });

  it('updates parent_id when moving a page', () => {
    const parent1 = taskRepo.create({ title: 'Parent 1', destination: 'notes' });
    const parent2 = taskRepo.create({ title: 'Parent 2', destination: 'notes' });
    const child = taskRepo.create({ title: 'Child', destination: 'notes', parent_id: parent1.id });

    // Move to parent2
    const moved = taskRepo.update(child.id, { parent_id: parent2.id });
    expect(moved?.parent_id).toBe(parent2.id);

    // Move to top level (null)
    const movedToRoot = taskRepo.update(child.id, { parent_id: null });
    expect(movedToRoot?.parent_id).toBeNull();
  });

  it('syncs parent_id correctly through SyncRepository', () => {
    const parent = taskRepo.create({ title: 'Cloud Parent', destination: 'notes' });
    const clientNoteId = 'client_note_123';

    syncRepo.applyClientChanges({
      tasks: [
        {
          id: clientNoteId,
          title: 'Client Child Page',
          destination: 'notes',
          status: 'active',
          parent_id: parent.id,
        } as any,
      ],
    });

    const saved = taskRepo.getById(clientNoteId);
    expect(saved).not.toBeNull();
    expect(saved?.parent_id).toBe(parent.id);
  });

  it('unpins a note when it is moved into another page or created with parent_id', () => {
    const parent = taskRepo.create({ title: 'Parent Note', destination: 'notes' });
    const pinnedRoot = taskRepo.create({
      title: 'Pinned Root Note',
      destination: 'notes',
      is_pinned: 1,
    });
    expect(pinnedRoot.is_pinned).toBe(1);

    // Moving pinnedRoot into parent unpins it
    const moved = taskRepo.update(pinnedRoot.id, { parent_id: parent.id });
    expect(moved?.parent_id).toBe(parent.id);
    expect(moved?.is_pinned).toBe(0);

    const fetchedMoved = taskRepo.getById(pinnedRoot.id);
    expect(fetchedMoved?.is_pinned).toBe(0);

    // Creating a child page with is_pinned: 1 forces is_pinned to 0
    const childPinned = taskRepo.create({
      title: 'Direct Child Page',
      destination: 'notes',
      parent_id: parent.id,
      is_pinned: 1,
    });
    expect(childPinned.is_pinned).toBe(0);

    const fetchedChild = taskRepo.getById(childPinned.id);
    expect(fetchedChild?.is_pinned).toBe(0);

    // Syncing a child page with is_pinned: 1 also unpins it
    syncRepo.applyClientChanges({
      tasks: [
        {
          id: 'client_nested_pinned',
          title: 'Client Nested Pinned',
          destination: 'notes',
          status: 'active',
          parent_id: parent.id,
          is_pinned: 1,
        } as any,
      ],
    });
    const syncedChild = taskRepo.getById('client_nested_pinned');
    expect(syncedChild?.is_pinned).toBe(0);
  });

  it('sorts child pages according to their order of appearance in markdown text', () => {
    const parent = taskRepo.create({ title: 'Parent', destination: 'notes' });
    const childA = taskRepo.create({ title: 'Books', destination: 'notes', parent_id: parent.id });
    const childB = taskRepo.create({ title: 'Habits', destination: 'notes', parent_id: parent.id });
    const childC = taskRepo.create({ title: 'Goals', destination: 'notes', parent_id: parent.id });

    const allChildren = [childA, childB, childC];

    // Case 1: Markdown text orders them: Habits, Goals, Books
    const markdown1 = `
Some intro text.
[Habits](page://${childB.id}) is first.
And then [Goals](page://${childC.id}) here.
Finally [Books](page://${childA.id}) at the end.
    `;

    const getOrdered = (md: string, children: Task[]) => {
      const pageIdOrder: string[] = [];
      const regex = /\[([^\]]*)\]\(page:\/\/([a-zA-Z0-9_\-]+)\)/g;
      let match;
      while ((match = regex.exec(md)) !== null) {
        const id = match[2];
        if (!pageIdOrder.includes(id)) pageIdOrder.push(id);
      }
      return [...children].sort((a, b) => {
        const indexA = pageIdOrder.indexOf(a.id);
        const indexB = pageIdOrder.indexOf(b.id);
        if (indexA !== -1 && indexB !== -1) return indexA - indexB;
        if (indexA !== -1 && indexB === -1) return -1;
        if (indexA === -1 && indexB !== -1) return 1;
        return 0;
      });
    };

    const sorted1 = getOrdered(markdown1, allChildren);
    expect(sorted1.map((c) => c.title)).toEqual(['Habits', 'Goals', 'Books']);

    // Case 2: User moved Books to top in markdown
    const markdown2 = `
[Books](page://${childA.id})
[Goals](page://${childC.id})
[Habits](page://${childB.id})
    `;
    const sorted2 = getOrdered(markdown2, allChildren);
    expect(sorted2.map((c) => c.title)).toEqual(['Books', 'Goals', 'Habits']);
  });

  it('prevents circular nesting by identifying all descendants', () => {
    const root = taskRepo.create({ title: 'Root', destination: 'notes' });
    const sub1 = taskRepo.create({ title: 'Sub 1', destination: 'notes', parent_id: root.id });
    const sub2 = taskRepo.create({ title: 'Sub 2', destination: 'notes', parent_id: sub1.id });
    const sub3 = taskRepo.create({ title: 'Sub 3', destination: 'notes', parent_id: sub2.id });
    const unrelated = taskRepo.create({ title: 'Other Root', destination: 'notes' });

    const allNotes = [root, sub1, sub2, sub3, unrelated];

    const getDescendantIds = (targetId: string, all: Task[]): Set<string> => {
      const invalid = new Set<string>([targetId]);
      const queue = [targetId];
      while (queue.length > 0) {
        const currentId = queue.shift()!;
        for (const p of all) {
          if (p.parent_id === currentId && !invalid.has(p.id)) {
            invalid.add(p.id);
            queue.push(p.id);
          }
        }
      }
      return invalid;
    };

    const invalidForSub1 = getDescendantIds(sub1.id, allNotes);
    // sub1 cannot move inside itself (sub1), sub2, or sub3!
    expect(invalidForSub1.has(sub1.id)).toBe(true);
    expect(invalidForSub1.has(sub2.id)).toBe(true);
    expect(invalidForSub1.has(sub3.id)).toBe(true);

    // But it CAN move to root or unrelated!
    expect(invalidForSub1.has(root.id)).toBe(false);
    expect(invalidForSub1.has(unrelated.id)).toBe(false);
  });

  it('preserves page:// URI protocol in markdown links format', () => {
    const rawMarkdown = 'Check out this subpage: [Project Docs](page://task_abc123) and more notes';
    const regex = /\[([^\]]+)\]\(page:\/\/([^)]+)\)/g;
    const matches: Array<{ title: string; pageId: string }> = [];
    let match;
    while ((match = regex.exec(rawMarkdown)) !== null) {
      matches.push({ title: match[1], pageId: match[2] });
    }
    expect(matches).toHaveLength(1);
    expect(matches[0].title).toBe('Project Docs');
    expect(matches[0].pageId).toBe('task_abc123');
  });
});
