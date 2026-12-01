import { ipcMain } from 'electron';
import { ProjectRepository } from '../../storage/repositories/projectRepository';
import { TaskRepository } from '../../storage/repositories/taskRepository';
import { getDatabase } from '../../storage/database';
import { ProjectStatus, Project } from '../../shared/types';
import { SyncServer } from '../sync/syncServer';

export function registerProjectsIpc(): void {
  const getRepo = () => new ProjectRepository(getDatabase());
  const getTaskRepo = () => new TaskRepository(getDatabase());

  ipcMain.handle('projects:getAll', async (_, status?: ProjectStatus) => {
    return getRepo().getAll(status);
  });

  ipcMain.handle('projects:getTrash', async () => {
    return getRepo().getTrash();
  });

  ipcMain.handle('projects:restore', async (_, id: string) => {
    const res = getRepo().restore(id);
    SyncServer.getInstance().broadcastChange();
    return res;
  });

  ipcMain.handle('projects:getById', async (_, id: string) => {
    return getRepo().getProjectWithSteps(id);
  });

  ipcMain.handle('projects:create', async (_, data: {
    title: string;
    description?: string;
    firstStepTitle?: string;
    approximatePlan?: string;
    completionCriteria?: string;
    sourceTaskId?: string;
    existingTaskId?: string;
  }) => {
    const res = getRepo().createWithFirstStep(data);
    SyncServer.getInstance().broadcastChange();
    return res;
  });

  ipcMain.handle('projects:update', async (_, id: string, updates: Partial<Project>) => {
    const res = getRepo().update(id, updates);
    SyncServer.getInstance().broadcastChange();
    return res;
  });

  ipcMain.handle('projects:delete', async (_, id: string, permanent?: boolean) => {
    const res = getRepo().delete(id, permanent);
    SyncServer.getInstance().broadcastChange();
    return res;
  });

  ipcMain.handle('projects:ensureContainer', async (_, projectId: string) => {
    const res = getRepo().ensureContainerForProject(projectId);
    SyncServer.getInstance().broadcastChange();
    return res;
  });

  ipcMain.handle('projects:detachContainer', async (_, containerId: string, unlinkedTitle?: string) => {
    const res = getTaskRepo().detachContainer(containerId, unlinkedTitle);
    SyncServer.getInstance().broadcastChange();
    return res;
  });
}
