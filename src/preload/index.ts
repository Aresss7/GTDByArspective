import { contextBridge, ipcRenderer } from 'electron';
import { GtdApi, Task, Project, TaskDestination, ProjectStatus, GTDQuestionId } from '../shared/types';

const api: GtdApi = {
  // Tasks
  getTasksByDestination: (destination: TaskDestination) =>
    ipcRenderer.invoke('tasks:getByDestination', destination),
  getAllTasks: () =>
    ipcRenderer.invoke('tasks:getAll'),
  getTrashTasks: () =>
    ipcRenderer.invoke('tasks:getTrash'),
  getTaskById: (id: string) =>
    ipcRenderer.invoke('tasks:getById', id),
  createTask: (data: Partial<Task> & { title: string }) =>
    ipcRenderer.invoke('tasks:create', data),
  updateTask: (id: string, updates: Partial<Task>) =>
    ipcRenderer.invoke('tasks:update', id, updates),
  deleteTask: (id: string, permanent?: boolean) =>
    ipcRenderer.invoke('tasks:delete', id, permanent),
  restoreTask: (id: string) =>
    ipcRenderer.invoke('tasks:restore', id),

  // Projects
  getProjects: (status?: ProjectStatus) =>
    ipcRenderer.invoke('projects:getAll', status),
  getTrashProjects: () =>
    ipcRenderer.invoke('projects:getTrash'),
  restoreProject: (id: string) =>
    ipcRenderer.invoke('projects:restore', id),
  getProjectById: (id: string) =>
    ipcRenderer.invoke('projects:getById', id),
  createProject: (data) =>
    ipcRenderer.invoke('projects:create', data),
  updateProject: (id: string, updates: Partial<Project>) =>
    ipcRenderer.invoke('projects:update', id, updates),
  deleteProject: (id: string, permanent?: boolean) =>
    ipcRenderer.invoke('projects:delete', id, permanent),
  ensureProjectContainer: (projectId: string) =>
    ipcRenderer.invoke('projects:ensureContainer', projectId),
  detachProjectContainer: (containerId: string, unlinkedTitle?: string) =>
    ipcRenderer.invoke('projects:detachContainer', containerId, unlinkedTitle),

  // Processing session
  getActiveSession: () =>
    ipcRenderer.invoke('processing:getActiveSession'),
  startSession: (taskId?: string) =>
    ipcRenderer.invoke('processing:startSession', taskId),
  saveStepAnswer: (sessionId: string, question: GTDQuestionId, answer: string, payload?: any) =>
    ipcRenderer.invoke('processing:saveStepAnswer', sessionId, question, answer, payload),
  stepBack: (sessionId: string) =>
    ipcRenderer.invoke('processing:stepBack', sessionId),
  pauseSession: (sessionId: string) =>
    ipcRenderer.invoke('processing:pauseSession', sessionId),
  completeSession: (sessionId: string) =>
    ipcRenderer.invoke('processing:completeSession', sessionId),

  // Sync
  getSyncStatus: () =>
    ipcRenderer.invoke('sync:getStatus'),
  startSyncServer: () =>
    ipcRenderer.invoke('sync:startServer'),
  stopSyncServer: () =>
    ipcRenderer.invoke('sync:stopServer'),
  createPairingSession: () =>
    ipcRenderer.invoke('sync:createPairingSession'),
  getPairedDevices: () =>
    ipcRenderer.invoke('sync:getPairedDevices'),
  revokeDevice: (deviceId: string) =>
    ipcRenderer.invoke('sync:revokeDevice', deviceId),
  onDataChanged: (callback: () => void) => {
    const handler = () => callback();
    ipcRenderer.on('data:changed', handler);
    return () => ipcRenderer.removeListener('data:changed', handler);
  },

  // System
  getAppVersion: () =>
    ipcRenderer.invoke('system:getAppVersion'),
  createBackup: () =>
    ipcRenderer.invoke('system:createBackup'),
  restoreBackup: (filePath: string) =>
    ipcRenderer.invoke('system:restoreBackup', filePath),
  exportData: () =>
    ipcRenderer.invoke('system:exportData'),
  importData: () =>
    ipcRenderer.invoke('system:importData'),
  checkUpdate: () =>
    ipcRenderer.invoke('system:checkUpdate'),
  downloadUpdate: (downloadUrl: string, fileName?: string) =>
    ipcRenderer.invoke('system:downloadUpdate', downloadUrl, fileName),
  installUpdate: (filePath: string) =>
    ipcRenderer.invoke('system:installUpdate', filePath),
  onDownloadProgress: (callback: (progress: any) => void) => {
    const handler = (_: any, progress: any) => callback(progress);
    ipcRenderer.on('system:downloadProgress', handler);
    return () => ipcRenderer.removeListener('system:downloadProgress', handler);
  },
  openExternalUrl: (url: string) =>
    ipcRenderer.invoke('system:openExternalUrl', url),
  fetchLinkPreview: (url: string) =>
    ipcRenderer.invoke('system:fetchLinkPreview', url),
  showNotification: (options: { title: string; body: string; silent?: boolean }) =>
    ipcRenderer.invoke('system:showNotification', options),
  updateNotificationSettings: (settings: import('../shared/types').NotificationSettings) =>
    ipcRenderer.invoke('system:updateNotificationSettings', settings),
  getNotificationSettings: () =>
    ipcRenderer.invoke('system:getNotificationSettings'),

  // Window Controls
  minimizeWindow: () =>
    ipcRenderer.invoke('window:minimize'),
  toggleMaximizeWindow: () =>
    ipcRenderer.invoke('window:toggleMaximize'),
  isWindowMaximized: () =>
    ipcRenderer.invoke('window:isMaximized'),
  closeWindow: () =>
    ipcRenderer.invoke('window:close'),
  setWindowCloseAction: (action: import('../shared/types').WindowCloseAction) =>
    ipcRenderer.invoke('system:setWindowCloseAction', action),
  getWindowCloseAction: () =>
    ipcRenderer.invoke('system:getWindowCloseAction'),
  setAutoLaunchSettings: (settings: import('../shared/types').AutoLaunchSettings) =>
    ipcRenderer.invoke('system:setAutoLaunchSettings', settings),
  getAutoLaunchSettings: () =>
    ipcRenderer.invoke('system:getAutoLaunchSettings'),

  // Attachments (Note Images)
  pickImageFiles: () =>
    ipcRenderer.invoke('attachments:pickFiles'),
  readClipboardImage: () =>
    ipcRenderer.invoke('attachments:readClipboard'),
  saveOptimizedAttachment: (payload: {
    fullWebp: Uint8Array;
    thumbWebp?: Uint8Array;
    width: number;
    height: number;
    mimeType?: string;
  }) =>
    ipcRenderer.invoke('attachments:saveOptimized', payload),
  saveThumbnailCache: (sha256: string, thumbWebp: Uint8Array) =>
    ipcRenderer.invoke('attachments:saveThumb', sha256, thumbWebp),
  getAttachmentById: (id: string) =>
    ipcRenderer.invoke('attachments:getById', id),
  getAttachmentGallery: () =>
    ipcRenderer.invoke('attachments:getGallery'),
  getAttachmentStorageStats: () =>
    ipcRenderer.invoke('attachments:getStorageStats'),
  clearAttachmentCache: () =>
    ipcRenderer.invoke('attachments:clearCache'),
  cleanupUnusedAttachments: (minAgeMs?: number) =>
    ipcRenderer.invoke('attachments:cleanupUnused', minAgeMs),
};

contextBridge.exposeInMainWorld('gtdApi', api);
