import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import React from 'react';
import { renderToString } from 'react-dom/server';
import Database from 'better-sqlite3';

const mockTestDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gtd-autostart-test-'));
const mockSetLoginItemSettings = vi.fn();

vi.mock('electron', () => ({
  app: {
    getPath: () => mockTestDir,
    isPackaged: true,
    setLoginItemSettings: (...args: any[]) => mockSetLoginItemSettings(...args),
  },
  BrowserWindow: vi.fn(),
  Tray: vi.fn(),
  Menu: { buildFromTemplate: vi.fn() },
  Notification: { isSupported: () => false },
  ipcMain: { handle: vi.fn() },
  nativeImage: { createFromPath: vi.fn(), createEmpty: vi.fn() },
}));

import { runMigrations } from '../../src/storage/migrations/runner';
import { TaskRepository } from '../../src/storage/repositories/taskRepository';
import { ProjectRepository } from '../../src/storage/repositories/projectRepository';
import { SyncRepository } from '../../src/storage/repositories/syncRepository';
import {
  formatLocalDateStr,
  getTodayScheduledNotificationTasks,
} from '../../src/main/notifications';
import {
  AUTOSTART_TRAY_ARG,
  loadAutoLaunchSettings,
  setAutoLaunchSettings,
  loadCloseAction,
  setCloseAction,
  shouldStartMinimizedToTray,
} from '../../src/main/tray';
import { translations } from '../../src/renderer/src/i18n/translations';
import { WaitingForView } from '../../src/renderer/src/views/WaitingForView';
import { TaskContextMenu } from '../../src/renderer/src/components/TaskContextMenu';
import { SettingsView } from '../../src/renderer/src/views/SettingsView';
import { ToastProvider } from '../../src/renderer/src/components/ToastNotification';

describe('Windows Release Requirements', () => {
  let db: Database.Database;
  let taskRepo: TaskRepository;
  let projectRepo: ProjectRepository;
  let syncRepo: SyncRepository;

  beforeEach(() => {
    db = new Database(':memory:');
    runMigrations(db);
    taskRepo = new TaskRepository(db);
    projectRepo = new ProjectRepository(db);
    syncRepo = new SyncRepository(db);
    mockSetLoginItemSettings.mockClear();

    if (typeof (globalThis as any).window === 'undefined') {
      (globalThis as any).window = { innerWidth: 1280, innerHeight: 800 };
    }
    if (typeof (globalThis as any).localStorage === 'undefined') {
      const store: Record<string, string> = {};
      (globalThis as any).localStorage = {
        getItem: (k: string) => (k in store ? store[k] : null),
        setItem: (k: string, v: string) => { store[k] = String(v); },
        removeItem: (k: string) => { delete store[k]; },
      };
    }
  });

  afterEach(() => {
    db.close();
    const settingsPath = path.join(mockTestDir, 'app-settings.json');
    if (fs.existsSync(settingsPath)) {
      fs.unlinkSync(settingsPath);
    }
  });

  it('uses renamed section titles across translations, context menu, and settings', () => {
    expect(translations.ru.navInbox).toBe('Корзина GTD');
    expect(translations.ru.navNextActions).toBe('Текущие задачи');
    expect(translations.ru.captureAlwaysInbox).toBe('Всегда «Корзина GTD»');
    expect(translations.ru.waitingForPostponeUntil).toBe('Отложить до…');
    expect(translations.en.waitingForPostponeUntil).toBe('Postpone until…');

    const ctxMenuHtml = renderToString(
      React.createElement(TaskContextMenu, {
        task: {
          id: 't1',
          title: 'Порученная задача',
          destination: 'waiting_for',
          status: 'active',
          delegated_to: 'Иван',
          created_at: '2026-12-06T10:00:00.000Z',
          updated_at: '2026-12-06T10:00:00.000Z',
        },
        position: { x: 100, y: 100 },
        onClose: () => {},
        onEdit: () => {},
        onDelete: () => {},
        onToggleStatus: () => {},
        onMoveToDestination: () => {},
        language: 'ru',
      })
    );
    expect(ctxMenuHtml).toContain('Текущие задачи');
    expect(ctxMenuHtml).toContain('Корзина GTD');
    expect(ctxMenuHtml).not.toContain('Текущие действия');
    expect(ctxMenuHtml).not.toContain('Корзина ГТД');
  });

  it('persists Windows autostart settings independently from close-to-tray and sets tray startup args', () => {
    setCloseAction('quit');
    expect(loadCloseAction()).toBe('quit');

    setAutoLaunchSettings({ enabled: true, mode: 'tray' });
    expect(mockSetLoginItemSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        openAtLogin: true,
        args: [AUTOSTART_TRAY_ARG],
      })
    );
    expect(loadAutoLaunchSettings()).toEqual({ enabled: true, mode: 'tray' });
    expect(loadCloseAction()).toBe('quit');

    expect(shouldStartMinimizedToTray(['app.exe', AUTOSTART_TRAY_ARG])).toBe(true);
    expect(shouldStartMinimizedToTray(['app.exe'])).toBe(false);

    setAutoLaunchSettings({ enabled: true, mode: 'window' });
    expect(mockSetLoginItemSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        openAtLogin: true,
        args: [],
      })
    );
    expect(loadAutoLaunchSettings()).toEqual({ enabled: true, mode: 'window' });

    setAutoLaunchSettings({ enabled: false, mode: 'window' });
    expect(mockSetLoginItemSettings).toHaveBeenCalledWith(
      expect.objectContaining({ openAtLogin: false })
    );
    expect(loadAutoLaunchSettings()).toEqual({ enabled: false, mode: 'window' });
    expect(loadCloseAction()).toBe('quit');

    const settingsHtml = renderToString(
      React.createElement(
        ToastProvider,
        null,
        React.createElement(SettingsView, {
          isDarkMode: false,
          onToggleTheme: () => {},
          language: 'ru',
          onChangeLanguage: () => {},
          onOpenSync: () => {},
        })
      )
    );
    expect(settingsHtml).toContain('Запускать вместе с Windows');
    expect(settingsHtml).toContain('Сворачивать в системный трей (по умолчанию)');
    expect(settingsHtml.indexOf('Запускать вместе с Windows')).toBeLessThan(
      settingsHtml.indexOf('Внешний вид')
    );
  });

  it('formats local date safely and only counts active non-deleted Calendar tasks scheduled for today', () => {
    // 2026-12-06 01:30 в часовом поясе (даже если в UTC ещё 2026-12-05 21:30)
    const localAfterMidnight = new Date(2026, 11, 6, 1, 30, 0);
    const todayStr = formatLocalDateStr(localAfterMidnight);
    expect(todayStr).toBe('2026-12-06');

    // 1. Делегированные задачи с check_date = today НЕ должны считаться в "Задачи на сегодня"
    taskRepo.create({
      title: 'Delegated 1',
      destination: 'waiting_for',
      delegated_to: 'Алексей',
      check_date: todayStr,
    });
    taskRepo.create({
      title: 'Delegated 2',
      destination: 'waiting_for',
      delegated_to: 'Мария',
      check_date: todayStr,
    });

    // 2. Задачи в Корзине/Когда-нибудь/Заметках/Текущих с устаревшим scheduled_date или due_date = today НЕ должны считаться
    taskRepo.create({
      title: 'Someday task',
      destination: 'someday',
      due_date: todayStr,
      scheduled_date: todayStr,
    });
    taskRepo.create({
      title: 'Note task',
      destination: 'notes',
      due_date: todayStr,
    });
    taskRepo.create({
      title: 'Next action with due date',
      destination: 'next_actions',
      due_date: todayStr,
    });

    // 3. Завершённая и удалённая задачи в календаре НЕ должны считаться
    taskRepo.create({
      title: 'Completed today',
      destination: 'calendar',
      status: 'completed',
      scheduled_date: todayStr,
    });
    const deletedToday = taskRepo.create({
      title: 'Deleted today',
      destination: 'calendar',
      scheduled_date: todayStr,
    });
    taskRepo.delete(deletedToday.id, false);

    // 4. Задача из завершённого или удалённого проекта НЕ должна считаться
    const { project: completedProj } = projectRepo.createWithFirstStep({
      title: 'Done Project',
      completionCriteria: 'Done',
    });
    projectRepo.update(completedProj.id, { status: 'completed' });
    taskRepo.create({
      title: 'Task of completed project',
      destination: 'calendar',
      project_id: completedProj.id,
      scheduled_date: todayStr,
    });

    const { project: deletedProj } = projectRepo.createWithFirstStep({
      title: 'Deleted Project',
      completionCriteria: 'Done',
    });
    projectRepo.delete(deletedProj.id, false);
    taskRepo.create({
      title: 'Task of deleted project',
      destination: 'calendar',
      project_id: deletedProj.id,
      scheduled_date: todayStr,
    });

    // 5. Задача на вчера / завтра НЕ должна считаться
    taskRepo.create({
      title: 'Yesterday task',
      destination: 'calendar',
      scheduled_date: '2026-12-05',
    });

    expect(getTodayScheduledNotificationTasks(db as any, todayStr)).toHaveLength(0);

    // 6. Настоящая активная задача календаря на сегодня (включая ISO-формат от синхронизации) считается
    const { project: validProj } = projectRepo.createWithFirstStep({
      title: 'Active Project',
      completionCriteria: 'Done',
    });
    const validToday = taskRepo.create({
      title: 'Real Calendar Task',
      destination: 'calendar',
      project_id: validProj.id,
      scheduled_date: `${todayStr}T00:00:00.000Z`,
      scheduled_time: '15:00',
    });

    const matched = getTodayScheduledNotificationTasks(db as any, todayStr);
    expect(matched.map((t) => t.id)).toEqual([validToday.id]);
  });

  it('replaces Move to Next Actions button with Postpone until in WaitingForView and preserves delegation on date update or context-menu move', () => {
    const waitingTask = taskRepo.create({
      title: 'Получить макеты',
      destination: 'waiting_for',
      delegated_to: 'Дизайнер Анна',
      waiting_for: 'Макеты главной страницы',
      delegated_date: '2026-12-01',
      check_date: '2026-12-06',
    });

    const html = renderToString(
      React.createElement(WaitingForView, {
        tasks: [waitingTask],
        projects: [],
        onTaskUpdated: async () => {},
        onOpenAddTask: () => {},
        language: 'ru',
      })
    );
    expect(html).toContain('Отложить до…');
    expect(html).not.toContain('В текущие задачи');
    expect(html).not.toContain('В текущие действия');

    // Обновление даты проверки при "Отложить до…" сохраняет раздел и делегирование
    const postponed = taskRepo.update(waitingTask.id, { check_date: '2026-12-12' });
    expect(postponed.destination).toBe('waiting_for');
    expect(postponed.check_date).toBe('2026-12-12');
    expect(postponed.delegated_to).toBe('Дизайнер Анна');
    expect(postponed.waiting_for).toBe('Макеты главной страницы');

    // Перемещение в Текущие задачи через ПКМ сохраняет delegated_to
    const movedToNext = taskRepo.update(waitingTask.id, { destination: 'next_actions' });
    expect(movedToNext.destination).toBe('next_actions');
    expect(movedToNext.delegated_to).toBe('Дизайнер Анна');
  });

  it('clears scheduled_date when Android sync explicitly clears scheduled_date', () => {
    const device = syncRepo.registerDevice('Pixel', 'token-clear-date');
    const task = taskRepo.create({
      title: 'Synced calendar task',
      destination: 'calendar',
      scheduled_date: '2026-12-06',
    });
    const ts = task.updated_at;

    syncRepo.applyClientChanges(
      {
        tasks: [
          {
            id: task.id,
            title: task.title,
            destination: 'next_actions',
            status: 'active',
            scheduled_date: null,
            scheduled_time: null,
            updated_at: ts,
          },
        ],
        projects: [],
      },
      device.id
    );

    const after = taskRepo.getById(task.id)!;
    expect(after.destination).toBe('next_actions');
    expect(after.scheduled_date).toBeNull();
  });
});
