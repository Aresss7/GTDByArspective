import { Task } from '@shared/types';

/**
 * Проверяет, является ли заметка закреплённой корневой страницей (верхнего уровня).
 */
export function isPinnedTopLevelNote(note: Pick<Task, 'parent_id' | 'is_pinned'>): boolean {
  return !note.parent_id && Boolean(note.is_pinned);
}

/**
 * Сортирует заметки для отображения в списке:
 * - закреплённые корневые заметки всегда первыми;
 * - внутри каждой группы сначала элементы с position <= 0 (новые / поднятые), затем с position > 0 по возрастанию;
 * - при равных позициях закреплённые сортируются по created_at (чтобы редактирование не меняло их порядок),
 *   а незакреплённые — по updated_at || created_at (чтобы редактированная незакреплённая заметка поднималась вверх).
 */
export function sortNotesForDisplay(notes: Task[]): Task[] {
  return [...notes].sort((a, b) => {
    const aPin = isPinnedTopLevelNote(a) ? 1 : 0;
    const bPin = isPinnedTopLevelNote(b) ? 1 : 0;
    if (aPin !== bPin) return bPin - aPin;

    const posA = typeof a.position === 'number' && a.position > 0 ? a.position : null;
    const posB = typeof b.position === 'number' && b.position > 0 ? b.position : null;
    if (posA !== null && posB !== null && posA !== posB) {
      return posA - posB;
    }
    if (posA === null && posB !== null) return -1;
    if (posA !== null && posB === null) return 1;

    if (aPin === 1 && bPin === 1) {
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    }

    const aTime = new Date(a.updated_at || a.created_at).getTime();
    const bTime = new Date(b.updated_at || b.created_at).getTime();
    return bTime - aTime;
  });
}

/**
 * Вычисляет следующую позицию для новой закрепляемой заметки, чтобы она добавлялась после уже закреплённых.
 */
export function getNextPinnedNotePosition(notes: Task[]): number {
  const pinnedPositions = notes
    .filter((n) => isPinnedTopLevelNote(n))
    .map((n) => (typeof n.position === 'number' && n.position > 0 ? n.position : 0))
    .filter((p) => p > 0);
  return pinnedPositions.length > 0 ? Math.max(...pinnedPositions) + 1000 : 1000;
}

/**
 * Формирует payload обновления заметки при сохранении в редакторе:
 * для закреплённой корневой заметки сохраняет текущую позицию, а для незакреплённой сбрасывает position в 0 для подъёма вверх.
 */
export function buildNoteSaveUpdates(
  note: Pick<Task, 'parent_id' | 'is_pinned'>,
  title: string,
  content: string
): Partial<Task> {
  const updates: Partial<Task> = {
    title: title.trim(),
    notes: content.trim() || null,
  };
  if (!isPinnedTopLevelNote(note)) {
    updates.position = 0;
  }
  return updates;
}
