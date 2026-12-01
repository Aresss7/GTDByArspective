import { Project, Task } from '@shared/types';

export type ProjectContainerVisualState = 'active' | 'completed' | 'deleted';

/**
 * Returns true if the task row is a project materials root container.
 */
export function isMaterialContainer(task: Task): boolean {
  return task.destination === 'notes' && Boolean(task.is_container);
}

/**
 * Collects rootNoteId and all recursive nested subpage IDs from active notes.
 */
export function getNoteSubtreeIds(rootNoteId: string, allNotes: Task[]): string[] {
  const result: string[] = [rootNoteId];
  const queue: string[] = [rootNoteId];
  const visited = new Set<string>([rootNoteId]);

  while (queue.length > 0) {
    const currId = queue.shift()!;
    for (const item of allNotes) {
      if (
        item.parent_id === currId &&
        item.destination === 'notes' &&
        !item.deleted_at &&
        !visited.has(item.id)
      ) {
        visited.add(item.id);
        result.push(item.id);
        queue.push(item.id);
      }
    }
  }

  return result;
}

/**
 * Returns only actionable GTD steps belonging to a project (strictly excluding notes, containers and trash).
 */
export function getProjectSteps(projectId: string, tasks: Task[]): Task[] {
  return tasks.filter(
    (t) =>
      t.project_id === projectId &&
      !t.deleted_at &&
      t.destination !== 'trash' &&
      t.destination !== 'notes' &&
      !t.is_container
  );
}

/**
 * Finds the single root Materials container attached to a project.
 */
export function getProjectMaterialContainer(projectId: string, tasks: Task[]): Task | null {
  return (
    tasks.find(
      (t) =>
        t.project_id === projectId &&
        t.destination === 'notes' &&
        !t.deleted_at &&
        Boolean(t.is_container)
    ) || null
  );
}

/**
 * Counts all nested material pages inside a project's Materials container (excluding the container itself).
 */
export function getContainerPagesCount(containerId: string, allNotes: Task[]): number {
  return Math.max(0, getNoteSubtreeIds(containerId, allNotes).length - 1);
}

/**
 * Determines the visual state (active / completed / deleted) of a project materials container.
 */
export function getProjectContainerState(
  container: Task,
  projects: Project[],
  trashProjects: Project[] = []
): ProjectContainerVisualState {
  if (!container.project_id) {
    return 'deleted';
  }
  const deletedProj = trashProjects.find((p) => p.id === container.project_id);
  if (deletedProj) {
    return 'deleted';
  }
  const activeOrCompleted = projects.find((p) => p.id === container.project_id);
  if (!activeOrCompleted || activeOrCompleted.deleted_at) {
    return 'deleted';
  }
  if (activeOrCompleted.status === 'completed') {
    return 'completed';
  }
  return 'active';
}

/**
 * Resolves the associated project record for a container (from active/completed or trash projects).
 */
export function getContainerLinkedProject(
  container: Task,
  projects: Project[],
  trashProjects: Project[] = []
): Project | null {
  if (!container.project_id) return null;
  return (
    projects.find((p) => p.id === container.project_id) ||
    trashProjects.find((p) => p.id === container.project_id) ||
    null
  );
}

/**
 * Unlinks a material container from a completed or deleted project.
 * Converts the container into an ordinary note while preserving all nested pages & contents.
 */
export async function detachProjectMaterialContainer(
  container: Task,
  unlinkedTitle?: string
): Promise<Task | null> {
  if (!window.gtdApi) return null;
  if (window.gtdApi.detachProjectContainer) {
    return window.gtdApi.detachProjectContainer(container.id, unlinkedTitle);
  }
  return window.gtdApi.updateTask(container.id, {
    project_id: null,
    is_container: 0,
    ...(unlinkedTitle ? { title: unlinkedTitle } : {}),
  });
}

/**
 * Moves an existing ordinary note inside a project's Materials container.
 */
export async function attachNoteIntoContainer(
  note: Task,
  containerId: string,
  allNotes: Task[]
): Promise<void> {
  if (!window.gtdApi) return;
  const subtreeIds = getNoteSubtreeIds(note.id, allNotes);
  await window.gtdApi.updateTask(note.id, {
    parent_id: containerId,
    project_id: null,
    is_pinned: 0,
    is_container: 0,
  });
  await Promise.all(
    subtreeIds
      .filter((id) => id !== note.id)
      .map((id) => {
        const item = allNotes.find((n) => n.id === id);
        if (item && item.project_id) {
          return window.gtdApi.updateTask(id, { project_id: null });
        }
        return Promise.resolve(item);
      })
  );
}
