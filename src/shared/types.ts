// Common types shared between Electron Main and Renderer

export type TaskDestination =
  | 'inbox'
  | 'next_actions'
  | 'calendar'
  | 'waiting_for'
  | 'someday'
  | 'notes'
  | 'trash';

export type TaskStatus = 'active' | 'completed' | 'cancelled';

export interface Task {
  id: string;
  title: string;
  notes?: string | null;
  destination: TaskDestination;
  status: TaskStatus;
  project_id?: string | null;
  project_order?: number;
  due_date?: string | null;       // YYYY-MM-DD
  due_time?: string | null;       // HH:mm
  scheduled_date?: string | null; // YYYY-MM-DD
  scheduled_time?: string | null; // HH:mm
  delegated_to?: string | null;
  delegated_date?: string | null; // YYYY-MM-DD
  waiting_for?: string | null;
  check_date?: string | null;     // YYYY-MM-DD
  is_pinned?: boolean | number;
  is_container?: boolean | number;
  position?: number;
  parent_id?: string | null;
  previous_destination?: TaskDestination | null;
  reminder_offset?: number | null; // minutes before event: 0, 10, 15, 30, 60, 120, 1440 or null (disabled)
  created_at: string;
  updated_at: string;
  completed_at?: string | null;
  deleted_at?: string | null;
}

export type ProjectStatus = 'active' | 'completed' | 'archived' | 'on_hold';

export interface Project {
  id: string;
  title: string;
  description?: string;
  first_step_task_id?: string | null;
  approximate_plan?: string;
  completion_criteria?: string;
  status: ProjectStatus;
  is_pinned?: boolean | number;
  is_container?: boolean | number;
  position?: number;
  created_at: string;
  updated_at: string;
  completed_at?: string | null;
  deleted_at?: string | null;
}

export type GTDQuestionId =
  | 'WHAT_IS_IT'          // «Что это?» (добавление/редактирование описания)
  | 'ACTIONABLE'          // «С этим надо что-то делать?»
  | 'CHOOSE_NOT_ACTIONABLE' // Выбор: Мусор или Заметки
  | 'FOR_ME'              // «Мне?»
  | 'DELEGATE_FORM'       // Форма делегирования
  | 'IS_NOW'              // «Сейчас?» (в пределах недели)
  | 'CHOOSE_LATER'        // Выбор: Календарь или Когда-нибудь потом
  | 'CALENDAR_FORM'       // Форма выбора даты и времени
  | 'IS_SINGLE_STEP'      // «Одношаговая?»
  | 'CREATE_PROJECT_FORM' // Создание проекта и первого шага
  | 'IS_TWO_MINUTES'      // «Можно сделать за 2 минуты?»
  | 'DO_TWO_MINUTES';     // Экран непосредственного выполнения

export interface ProcessingSession {
  id: string;
  current_task_id: string;
  current_question: GTDQuestionId;
  status: 'in_progress' | 'paused' | 'completed';
  context_data?: Record<string, any>;
  created_at: string;
  updated_at: string;
}

export interface ProcessingHistoryStep {
  id?: number;
  session_id: string;
  question: GTDQuestionId;
  answer_chosen: string;
  snapshot_json: string;
  created_at: string;
}

// Sync Interfaces
export interface SyncDevice {
  id: string;
  deviceName: string;
  pairedAt: string;
  lastSyncedAt: string | null;
  isRevoked: boolean;
}

export interface SyncPairingSession {
  pairingId: string;
  pinCode: string;
  secretToken: string;
  qrPayload: string;
  serverIp: string;
  serverPort: number;
  expiresAt: string;
}

export interface SyncStatus {
  isRunning: boolean;
  serverIp: string;
  serverPort: number;
  pairedDevicesCount: number;
}

export interface NoteAttachment {
  id: string;
  sha256: string;
  mime_type: string;
  file_size: number;
  thumb_size?: number;
  width: number;
  height: number;
  aspect_ratio: number;
  storage_path: string;
  thumb_path?: string | null;
  created_at: string;
  updated_at: string;
}

export interface AttachmentGalleryNoteRef {
  id: string;
  title: string;
  parent_id?: string | null;
}

export interface AttachmentGalleryItem {
  attachment: NoteAttachment;
  notes: AttachmentGalleryNoteRef[];
}

export interface AttachmentStorageStats {
  imagesCount: number;
  imagesBytes: number;
  cacheBytes: number;
  unusedCount: number;
  storagePath: string;
  warningThresholdBytes: number;
  isLargeStorage: boolean;
}

export interface PickedImageFile {
  fileName: string;
  mimeType: string;
  bytes: Uint8Array;
  size?: number;
}

export interface SyncTombstone {
  entity_type: 'task' | 'project';
  entity_id: string;
  deleted_at: string;
}

export interface SyncPayload {
  protocolVersion: number;
  lastSyncedAt: string | null;
  clientChanges: {
    tasks: Task[];
    projects: Project[];
    tombstones: SyncTombstone[];
    attachments?: NoteAttachment[];
  };
}

export interface SyncResult {
  protocolVersion: number;
  syncedAt: string;
  serverChanges: {
    tasks: Task[];
    projects: Project[];
    tombstones: SyncTombstone[];
    attachments?: NoteAttachment[];
  };
  neededAttachmentSha256s?: string[];
  stats: {
    appliedTasks: number;
    appliedProjects: number;
    appliedTombstones: number;
    conflictsResolved: number;
  };
}

export interface LinkPreviewData {
  url: string;
  title: string | null;
  description: string | null;
  imageUrl: string | null;
}

// IPC API definition
export interface GtdApi {
  // Tasks
  getTasksByDestination: (destination: TaskDestination) => Promise<Task[]>;
  getAllTasks: () => Promise<Task[]>;
  getTrashTasks: () => Promise<Task[]>;
  getTaskById: (id: string) => Promise<Task | null>;
  createTask: (data: Partial<Task> & { title: string }) => Promise<Task>;
  updateTask: (id: string, updates: Partial<Task>) => Promise<Task>;
  deleteTask: (id: string, permanent?: boolean) => Promise<boolean>;
  restoreTask: (id: string) => Promise<Task | null>;
  
  // Projects
  getProjects: (status?: ProjectStatus) => Promise<Project[]>;
  getTrashProjects: () => Promise<Project[]>;
  restoreProject: (id: string) => Promise<Project | null>;
  getProjectById: (id: string) => Promise<{ project: Project; steps: Task[] } | null>;
  createProject: (data: {
    title: string;
    description?: string;
    firstStepTitle?: string;
    approximatePlan?: string;
    completionCriteria?: string;
    sourceTaskId?: string;
    existingTaskId?: string;
  }) => Promise<{ project: Project; firstStep?: Task }>;
  updateProject: (id: string, updates: Partial<Project>) => Promise<Project>;
  deleteProject: (id: string, permanent?: boolean) => Promise<boolean>;
  ensureProjectContainer?: (projectId: string) => Promise<Task | null>;
  detachProjectContainer?: (containerId: string, unlinkedTitle?: string) => Promise<Task>;

  // Processing session
  getActiveSession: () => Promise<ProcessingSession | null>;
  startSession: (taskId?: string) => Promise<ProcessingSession | null>;
  saveStepAnswer: (sessionId: string, question: GTDQuestionId, answer: string, payload?: any) => Promise<ProcessingSession>;
  stepBack: (sessionId: string) => Promise<ProcessingSession | null>;
  pauseSession: (sessionId: string) => Promise<boolean>;
  completeSession: (sessionId: string) => Promise<boolean>;

  // Sync
  getSyncStatus: () => Promise<SyncStatus>;
  startSyncServer: () => Promise<SyncStatus>;
  stopSyncServer: () => Promise<SyncStatus>;
  createPairingSession: () => Promise<SyncPairingSession>;
  getPairedDevices: () => Promise<SyncDevice[]>;
  revokeDevice: (deviceId: string) => Promise<boolean>;
  onDataChanged?: (callback: () => void) => () => void;

  // Links & Preview
  fetchLinkPreview: (url: string) => Promise<LinkPreviewData>;
  openExternalUrl: (url: string) => Promise<boolean>;
  showNotification: (options: { title: string; body: string; silent?: boolean }) => Promise<boolean>;
  updateNotificationSettings?: (settings: NotificationSettings) => Promise<boolean>;
  getNotificationSettings?: () => Promise<NotificationSettings>;

  // System
  getAppVersion: () => Promise<string>;
  createBackup: () => Promise<string>;
  restoreBackup: (filePath: string) => Promise<boolean>;
  exportData: () => Promise<{ success: boolean; filePath?: string; canceled?: boolean; error?: string }>;
  importData: () => Promise<{ success: boolean; filePath?: string; canceled?: boolean; error?: string }>;
  checkUpdate: () => Promise<{
    hasUpdate: boolean;
    currentVersion: string;
    latestVersion?: string;
    releaseName?: string;
    releaseNotes?: string;
    releaseUrl?: string;
    downloadUrl?: string;
    fileName?: string;
    error?: string;
  }>;
  downloadUpdate: (downloadUrl: string, fileName?: string) => Promise<{
    success: boolean;
    filePath?: string;
    error?: string;
  }>;
  installUpdate: (filePath: string) => Promise<boolean>;
  onDownloadProgress: (callback: (progress: { receivedBytes: number; totalBytes: number; percent: number }) => void) => () => void;

  // Window Controls
  minimizeWindow: () => Promise<void>;
  toggleMaximizeWindow: () => Promise<boolean>;
  isWindowMaximized: () => Promise<boolean>;
  closeWindow: () => Promise<void>;
  setWindowCloseAction: (action: WindowCloseAction) => Promise<void>;
  getWindowCloseAction: () => Promise<WindowCloseAction>;
  setAutoLaunchSettings?: (settings: AutoLaunchSettings) => Promise<AutoLaunchSettings>;
  getAutoLaunchSettings?: () => Promise<AutoLaunchSettings>;

  // Attachments (Note Images)
  pickImageFiles?: () => Promise<PickedImageFile[]>;
  readClipboardImage?: () => Promise<PickedImageFile | null>;
  saveOptimizedAttachment?: (payload: {
    fullWebp: Uint8Array;
    thumbWebp?: Uint8Array;
    width: number;
    height: number;
    mimeType?: string;
  }) => Promise<{ attachment: NoteAttachment; deduplicated: boolean }>;
  saveThumbnailCache?: (sha256: string, thumbWebp: Uint8Array) => Promise<boolean>;
  getAttachmentById?: (id: string) => Promise<(NoteAttachment & { hasFile: boolean; hasThumb: boolean }) | null>;
  getAttachmentGallery?: () => Promise<AttachmentGalleryItem[]>;
  getAttachmentStorageStats?: () => Promise<AttachmentStorageStats>;
  clearAttachmentCache?: () => Promise<{ clearedBytes: number }>;
  cleanupUnusedAttachments?: (minAgeMs?: number) => Promise<{ removedCount: number; freedBytes: number }>;
}

export type WindowCloseAction = 'tray' | 'quit';

export type AutoLaunchMode = 'tray' | 'window';

export interface AutoLaunchSettings {
  enabled: boolean;
  mode: AutoLaunchMode;
}

export type InboxReminderFrequency = 'off' | 'daily' | 'weekly';

export interface NotificationSettings {
  inboxReminderFrequency: InboxReminderFrequency;
  inboxReminderDay?: number; // 1 (Mon) - 7 (Sun)
  inboxReminderTime?: string; // HH:mm (e.g. "18:00")
  weeklyReviewEnabled?: boolean;
  weeklyReviewDay?: number; // 1 (Mon) - 7 (Sun)
  weeklyReviewTime?: string; // HH:mm (e.g. "17:00")
}

declare global {
  interface Window {
    gtdApi: GtdApi;
  }
}
