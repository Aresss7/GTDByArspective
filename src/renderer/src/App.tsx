import React, { useState, useEffect, useLayoutEffect, useMemo, useCallback } from 'react';
import { Plus, CheckSquare, Inbox as InboxIcon, Play, Edit2, Trash2, Search, RefreshCw } from 'lucide-react';
import { Navigation, NavigationTab } from './components/Navigation';
import { UniversalAddModal } from './components/UniversalAddModal';
import { EditTaskModal } from './components/EditTaskModal';
import { TaskContextMenu } from './components/TaskContextMenu';
import { ProcessingWizardModal } from './views/ProcessingWizard/ProcessingWizardModal';
import { ProjectsView } from './views/ProjectsView';
import { CalendarView } from './views/CalendarView';
import { WaitingForView } from './views/WaitingForView';
import { SomedayView } from './views/SomedayView';
import { NotesView } from './views/NotesView';
import { TrashView } from './views/TrashView';
import { CompletedView } from './views/CompletedView';
import { SyncView } from './views/SyncView';
import { SettingsView } from './views/SettingsView';
import { WindowTitleBar } from './components/WindowTitleBar';
import { UpdateBanner } from './components/UpdateBanner';
import { ConfirmDeleteModal } from './components/ConfirmDeleteModal';
import { DelegateTaskModal } from './components/DelegateTaskModal';
import { ScheduleTaskModal } from './components/ScheduleTaskModal';
import { ModalPortal } from './components/ModalPortal';
import { useToast } from './components/ToastNotification';
import { Checkbox } from './components/Checkbox';
import { Task, Project, TaskDestination, WindowCloseAction } from '@shared/types';
import { matchesSearch } from '@shared/searchEngine';
import { formatDateDDMMYYYY } from '@shared/dateUtils';
import { Language, getStoredLanguage, setStoredLanguage, translations } from './i18n/translations';

export const App: React.FC = () => {
  const { showToast } = useToast();
  // Стартовый экран по умолчанию — «Текущие действия»
  const [activeTab, setActiveTab] = useState<NavigationTab>('next_actions');
  const [tabResetSignal, setTabResetSignal] = useState(0);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [universalAddInitialMode, setUniversalAddInitialMode] = useState<'quick' | 'full' | undefined>(undefined);
  const [explicitDestination, setExplicitDestination] = useState<TaskDestination | null>(null);
  const [addModalInitialDate, setAddModalInitialDate] = useState<string | null>(null);
  const [isProcessingOpen, setIsProcessingOpen] = useState(false);
  const [projectSourceTask, setProjectSourceTask] = useState<Task | null>(null);

  // Для передачи конкретной задачи на обработку (по выбору пользователя)
  const [wizardInitialTask, setWizardInitialTask] = useState<Task | null>(null);

  // Редактирование и контекстное меню ПКМ
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [contextMenuPos, setContextMenuPos] = useState<{ x: number; y: number } | null>(null);
  const [contextMenuTask, setContextMenuTask] = useState<Task | null>(null);
  const [taskToDelete, setTaskToDelete] = useState<Task | null>(null);

  const [tasks, setTasks] = useState<Task[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [trashProjects, setTrashProjects] = useState<Project[]>([]);
  const [nextActionsSearch, setNextActionsSearch] = useState('');
  const [inboxSearch, setInboxSearch] = useState('');
  
  // Сквозное управление обновлением приложения (сохраняется при смене вкладок)
  const [updateInfo, setUpdateInfo] = useState<{
    checked: boolean;
    hasUpdate: boolean;
    currentVersion: string;
    latestVersion?: string;
    releaseName?: string;
    releaseUrl?: string;
    downloadUrl?: string;
    fileName?: string;
    error?: string;
  } | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [isDownloadingUpdate, setIsDownloadingUpdate] = useState(false);
  const [updateDownloadPercent, setUpdateDownloadPercent] = useState(0);
  const [downloadedFilePath, setDownloadedFilePath] = useState<string | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [isInstallConfirmOpen, setIsInstallConfirmOpen] = useState(false);
  const [dismissedUpdateVersion, setDismissedUpdateVersion] = useState<string | null>(null);
  const [settingsTargetSection, setSettingsTargetSection] = useState<string | null>(null);

  // Тема оформления: 'system' (по умолчанию), 'light' или 'dark'
  const [themeMode, setThemeMode] = useState<'system' | 'light' | 'dark'>(() => {
    return (localStorage.getItem('gtd-theme-mode') as 'system' | 'light' | 'dark') || 'system';
  });

  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    const savedMode = (localStorage.getItem('gtd-theme-mode') as 'system' | 'light' | 'dark') || 'system';
    if (savedMode === 'dark') return true;
    if (savedMode === 'light') return false;
    return typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

  useIsomorphicLayoutEffect(() => {
    const syncDomTheme = (dark: boolean) => {
      if (typeof document === 'undefined') return;
      if (dark) {
        document.documentElement.classList.add('dark');
        document.documentElement.style.colorScheme = 'dark';
      } else {
        document.documentElement.classList.remove('dark');
        document.documentElement.style.colorScheme = 'light';
      }
    };

    const applyTheme = () => {
      let isDark = false;
      if (themeMode === 'system') {
        isDark = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
      } else {
        isDark = themeMode === 'dark';
      }
      setIsDarkMode(isDark);
      syncDomTheme(isDark);
    };

    applyTheme();
    localStorage.setItem('gtd-theme-mode', themeMode);

    if (themeMode === 'system' && typeof window !== 'undefined' && window.matchMedia) {
      const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
      const listener = (e: MediaQueryListEvent) => {
        setIsDarkMode(e.matches);
        syncDomTheme(e.matches);
      };
      mediaQuery.addEventListener('change', listener);
      return () => mediaQuery.removeEventListener('change', listener);
    }
  }, [themeMode]);

  const handleThemeModeChange = (mode: 'system' | 'light' | 'dark') => {
    setThemeMode(mode);
  };

  const toggleTheme = () => {
    if (isDarkMode) {
      handleThemeModeChange('light');
    } else {
      handleThemeModeChange('dark');
    }
  };

  // Язык интерфейса
  const [language, setLanguage] = useState<Language>(() => {
    return getStoredLanguage();
  });

  const handleLanguageChange = (lang: Language) => {
    setLanguage(lang);
    setStoredLanguage(lang);
  };

  // Настройка вкладки по умолчанию для быстрого добавления: 'inbox' (по умолчанию) или 'current_menu'
  const [defaultCaptureTab, setDefaultCaptureTab] = useState<'inbox' | 'current_menu'>(() => {
    return (localStorage.getItem('gtd-default-capture-tab') as 'inbox' | 'current_menu') || 'inbox';
  });

  const handleDefaultCaptureTabChange = (val: 'inbox' | 'current_menu') => {
    setDefaultCaptureTab(val);
    localStorage.setItem('gtd-default-capture-tab', val);
  };

  // Настройка действия при закрытии окна: 'tray' (по умолчанию) или 'quit'
  const [windowCloseAction, setWindowCloseAction] = useState<WindowCloseAction>(() => {
    return (localStorage.getItem('gtd-window-close-action') as WindowCloseAction) || 'tray';
  });

  const handleWindowCloseActionChange = (action: WindowCloseAction) => {
    setWindowCloseAction(action);
    localStorage.setItem('gtd-window-close-action', action);
    if (window.gtdApi?.setWindowCloseAction) {
      window.gtdApi.setWindowCloseAction(action);
    }
  };

  // Автосохранение заметок при выходе
  const [autoSaveNotesOnExit, setAutoSaveNotesOnExit] = useState<boolean>(() => {
    const stored = localStorage.getItem('gtd-auto-save-notes');
    return stored === null ? true : stored === 'true';
  });

  const handleAutoSaveNotesOnExitChange = (val: boolean) => {
    setAutoSaveNotesOnExit(val);
    localStorage.setItem('gtd-auto-save-notes', String(val));
  };

  useEffect(() => {
    if (window.gtdApi?.setWindowCloseAction) {
      window.gtdApi.setWindowCloseAction(windowCloseAction);
    }
  }, []);

  // Загрузка актуальных данных
  const refreshData = async () => {
    if (window.gtdApi) {
      try {
        const [allTasks, trashTasks, allProjects, deletedProjects] = await Promise.all([
          window.gtdApi.getAllTasks(),
          window.gtdApi.getTrashTasks(),
          window.gtdApi.getProjects(),
          window.gtdApi.getTrashProjects ? window.gtdApi.getTrashProjects() : Promise.resolve([]),
        ]);
        setTasks([...(allTasks || []), ...(trashTasks || [])]);
        setProjects(allProjects || []);
        setTrashProjects(deletedProjects || []);
      } catch (e) {
        console.warn('API error during refresh:', e);
      }
    }
  };

  // Открытие подробного модального окна добавления с контекстом текущей вкладки
  const openAddModal = (customDest?: TaskDestination, customDate?: string) => {
    setExplicitDestination(customDest || null);
    setAddModalInitialDate(customDate || null);
    setUniversalAddInitialMode('full');
    setIsAddModalOpen(true);
  };

  const openRapidAddModal = () => {
    setExplicitDestination(null);
    setUniversalAddInitialMode(undefined);
    setIsAddModalOpen(true);
  };

  // Горячая клавиша Ctrl+N для быстрого добавления задач
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isNKey = e.code === 'KeyN' || e.key.toLowerCase() === 'n' || e.key.toLowerCase() === 'т';
      if ((e.ctrlKey || e.metaKey) && isNKey) {
        e.preventDefault();
        openRapidAddModal();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Первоначальная загрузка данных и очистка незавершённой авто-сессии, чтобы приложение не открывалось с мастера разбора
  useEffect(() => {
    refreshData().then(async () => {
      if (window.gtdApi) {
        try {
          const session = await window.gtdApi.getActiveSession();
          if (session && session.status === 'in_progress') {
            await window.gtdApi.pauseSession(session.id);
          }
        } catch (e) {
          console.warn('Session check failed:', e);
        }
      }
    });

    // Мгновенная реакция на любые изменения данных (локальные или синхронизация с мобильным приложением)
    let unsubscribe: (() => void) | undefined;
    if (window.gtdApi?.onDataChanged) {
      unsubscribe = window.gtdApi.onDataChanged(() => {
        refreshData();
      });
    }

    const handleFocus = () => {
      refreshData();
    };
    const handleVisibilityChange = () => {
      if (!document.hidden) {
        refreshData();
      }
    };

    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    // Фоновое периодическое обновление (каждые 4 секунды) для мгновенного отображения без перезапуска
    const pollInterval = setInterval(refreshData, 4000);

    return () => {
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      clearInterval(pollInterval);
      if (unsubscribe) unsubscribe();
    };
  }, []);

  // Слушатель прогресса загрузки обновлений на уровне App (не прерывается при переключении вкладок)
  useEffect(() => {
    if (window.gtdApi?.onDownloadProgress) {
      const unsubscribe = window.gtdApi.onDownloadProgress((progress: any) => {
        setUpdateDownloadPercent(progress?.percent || 0);
      });
      return unsubscribe;
    }
  }, []);

  const handleCheckUpdate = useCallback(async (isManual = false) => {
    if (!window.gtdApi?.checkUpdate) return null;
    setCheckingUpdate(true);
    setUpdateError(null);
    try {
      const res = await window.gtdApi.checkUpdate();
      setUpdateInfo({
        checked: true,
        hasUpdate: res.hasUpdate,
        currentVersion: res.currentVersion,
        latestVersion: res.latestVersion,
        releaseName: res.releaseName,
        releaseUrl: res.releaseUrl,
        downloadUrl: res.downloadUrl,
        fileName: res.fileName,
        error: res.error,
      });

      if (res.error) {
        setUpdateError(res.error);
        if (isManual) {
          showToast(
            language === 'en'
              ? `Failed to check for updates: ${res.error}`
              : `Не удалось проверить обновления: ${res.error}`,
            'error'
          );
        }
        return res;
      }

      if (res.hasUpdate && res.latestVersion) {
        const updateKey = `gtd-update-notified-${res.latestVersion}`;
        if (isManual || !sessionStorage.getItem(updateKey)) {
          sessionStorage.setItem(updateKey, 'true');
          showToast(
            language === 'en'
              ? `New version available: ${res.releaseName || res.latestVersion}!`
              : `Доступно обновление: ${res.releaseName || res.latestVersion}!`,
            'info',
            6000
          );
        }
      } else if (isManual) {
        showToast(
          language === 'en' ? 'You have the latest version' : 'У вас установлена актуальная версия',
          'success'
        );
      }
      return res;
    } catch (e: any) {
      console.warn('Update check error:', e);
      const errMsg = e?.message || (language === 'en' ? 'Failed to check for updates' : 'Не удалось проверить обновления');
      setUpdateError(errMsg);
      if (isManual) {
        showToast(
          language === 'en' ? 'Failed to check for updates' : 'Не удалось проверить обновления',
          'error'
        );
      }
      return null;
    } finally {
      setCheckingUpdate(false);
    }
  }, [language, showToast]);

  const handleStartDownloadUpdate = useCallback(
    async (overrideTarget?: { downloadUrl?: string; fileName?: string }) => {
      const downloadUrl = overrideTarget?.downloadUrl ?? updateInfo?.downloadUrl;
      const fileName = overrideTarget?.fileName ?? updateInfo?.fileName;
      if (!downloadUrl || !window.gtdApi?.downloadUpdate) {
        const missingMsg =
          language === 'en'
            ? 'Direct installer file was not found in the release.'
            : 'Прямой файл установщика не найден в релизе.';
        setUpdateError(missingMsg);
        showToast(missingMsg, 'error');
        return;
      }
      if (isDownloadingUpdate) return;
      setUpdateError(null);
      setIsDownloadingUpdate(true);
      setUpdateDownloadPercent(0);
      try {
        const res = await window.gtdApi.downloadUpdate(downloadUrl, fileName);
        if (res.success && res.filePath) {
          setDownloadedFilePath(res.filePath);
          showToast(
            language === 'en'
              ? 'Update successfully downloaded! Click "Install & Restart" when ready.'
              : 'Обновление успешно скачано! Нажмите «Установить и перезапустить», когда будете готовы.',
            'success'
          );
        } else {
          const errMsg = res.error || (language === 'en' ? 'unknown error' : 'неизвестная ошибка');
          setUpdateError(errMsg);
          showToast(
            language === 'en'
              ? `Download error: ${errMsg}`
              : `Ошибка скачивания: ${errMsg}`,
            'error'
          );
        }
      } catch (err: any) {
        console.error('Download update error:', err);
        const errMsg = err?.message || (language === 'en' ? 'unknown error' : 'неизвестная ошибка');
        setUpdateError(errMsg);
        showToast(
          language === 'en'
            ? `Download error: ${errMsg}`
            : `Ошибка скачивания: ${errMsg}`,
          'error'
        );
      } finally {
        setIsDownloadingUpdate(false);
      }
    },
    [updateInfo, isDownloadingUpdate, language, showToast]
  );

  // Нажатие «Обновить» в верхней панели: проверяет обновление и сразу запускает скачивание
  const handleBannerUpdateAction = useCallback(async () => {
    if (checkingUpdate || isDownloadingUpdate) return;
    const checked = await handleCheckUpdate(true);
    if (!checked || checked.error || !checked.hasUpdate) {
      return;
    }
    await handleStartDownloadUpdate({
      downloadUrl: checked.downloadUrl,
      fileName: checked.fileName,
    });
  }, [checkingUpdate, isDownloadingUpdate, handleCheckUpdate, handleStartDownloadUpdate]);

  // Установка обновления возможна только после явного подтверждения пользователем
  const handleInstallUpdate = useCallback(() => {
    if (!downloadedFilePath) return;
    setIsInstallConfirmOpen(true);
  }, [downloadedFilePath]);

  const handleConfirmInstallUpdate = useCallback(async () => {
    if (!downloadedFilePath || !window.gtdApi?.installUpdate) return;
    setIsInstallConfirmOpen(false);
    try {
      showToast(
        language === 'en'
          ? 'Launching installer and restarting application...'
          : 'Запуск обновления и перезапуск приложения...',
        'info'
      );
      await window.gtdApi.installUpdate(downloadedFilePath);
    } catch (err: any) {
      console.error('Install update error:', err);
      const errMsg = err?.message || (language === 'en' ? 'unknown error' : 'неизвестная ошибка');
      setUpdateError(errMsg);
      showToast(
        language === 'en'
          ? `Failed to launch installer: ${errMsg}`
          : `Ошибка запуска установщика: ${errMsg}`,
        'error'
      );
    }
  }, [downloadedFilePath, language, showToast]);

  const handleGoToSettingsUpdate = useCallback(() => {
    setActiveTab('settings');
    setSettingsTargetSection('updates');
  }, []);

  // Первоначальная тихая проверка обновлений при старте приложения
  useEffect(() => {
    let isMounted = true;
    const timer = setTimeout(() => {
      if (isMounted) {
        handleCheckUpdate(false);
      }
    }, 1500);

    return () => {
      isMounted = false;
      clearTimeout(timer);
    };
  }, [handleCheckUpdate]);

  // Навигация по пунктам меню с помощью клавиш Ctrl+Tab и Ctrl+Shift+Tab
  useEffect(() => {
    const handleTabNav = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || (!e.ctrlKey && !e.metaKey)) return;

      // Если открыт мастер разбора или другие модальные окна — не перехватываем
      if (isProcessingOpen || isAddModalOpen || editingTask || taskToDelete) return;

      e.preventDefault();
      const tabs: NavigationTab[] = [
        'next_actions',
        'inbox',
        'projects',
        'calendar',
        'waiting_for',
        'someday',
        'notes',
        'completed',
        'trash',
        'settings',
      ];
      const currentIndex = tabs.indexOf(activeTab);
      if (currentIndex === -1) return;

      let nextIndex: number;
      if (e.shiftKey) {
        nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
      } else {
        nextIndex = (currentIndex + 1) % tabs.length;
      }
      setActiveTab(tabs[nextIndex]);
    };

    window.addEventListener('keydown', handleTabNav);
    return () => window.removeEventListener('keydown', handleTabNav);
  }, [isProcessingOpen, isAddModalOpen, editingTask, taskToDelete, activeTab]);

  const handleSaveTask = async (taskData: Partial<Task> & { title: string }) => {
    if (window.gtdApi) {
      try {
        const newTask = await window.gtdApi.createTask(taskData);
        setTasks((prev) => [newTask, ...prev]);
        if (taskData.destination && taskData.destination !== activeTab && activeTab !== 'inbox') {
          setActiveTab(taskData.destination);
        }
        return;
      } catch (err) {
        console.error('Failed to save via IPC:', err);
      }
    }

    const mockTask: Task = {
      id: 'task_' + Date.now(),
      title: taskData.title,
      notes: taskData.notes,
      destination: taskData.destination || 'inbox',
      status: 'active',
      project_id: taskData.project_id,
      scheduled_date: taskData.scheduled_date,
      scheduled_time: taskData.scheduled_time,
      due_date: taskData.due_date,
      delegated_to: taskData.delegated_to,
      waiting_for: taskData.waiting_for,
      check_date: taskData.check_date,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    setTasks((prev) => [mockTask, ...prev]);
  };

  // Быстрое непрерывное сохранение из плюсика (в Корзину или выбранную вкладку)
  const handleRapidSaveTask = async (title: string, destination: TaskDestination = 'inbox') => {
    const todayStr = new Date().toISOString().split('T')[0];
    if (window.gtdApi) {
      try {
        const newTask = await window.gtdApi.createTask({
          title,
          destination,
          status: 'active',
          scheduled_date: destination === 'calendar' ? todayStr : undefined,
        });
        setTasks((prev) => [newTask, ...prev]);
        return;
      } catch (err) {
        console.error('Failed to rapid save via IPC:', err);
      }
    }

    const mockTask: Task = {
      id: 'task_' + Date.now(),
      title,
      destination,
      status: 'active',
      scheduled_date: destination === 'calendar' ? todayStr : undefined,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    setTasks((prev) => [mockTask, ...prev]);
  };

  const handleToggleTaskStatus = async (task: Task) => {
    const nextStatus = task.status === 'completed' ? 'active' : 'completed';
    if (window.gtdApi) {
      try {
        await window.gtdApi.updateTask(task.id, { status: nextStatus });
        await refreshData();
        return;
      } catch (e) {
        console.error(e);
      }
    }

    setTasks((prev) =>
      prev.map((t) => (t.id === task.id ? { ...t, status: nextStatus } : t))
    );
  };

  // Контекстное меню ПКМ
  const handleTaskContextMenu = (e: React.MouseEvent, task: Task) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenuPos({ x: e.clientX, y: e.clientY });
    setContextMenuTask(task);
  };

  // Сохранение изменений отредактированной задачи
  const handleSaveEditedTask = async (taskId: string, updates: Partial<Task>) => {
    if (window.gtdApi) {
      try {
        await window.gtdApi.updateTask(taskId, updates);
        await refreshData();
        return;
      } catch (e) {
        console.error('Failed to update task:', e);
      }
    }
    setTasks((prev) =>
      prev.map((t) => (t.id === taskId ? { ...t, ...updates } : t))
    );
  };

  // Прямое удаление задачи из окна редактирования (где пользователь уже нажал «Удалить» в диалоге подтверждения)
  const handleDeleteTaskFromEditModal = async (taskId: string) => {
    if (window.gtdApi) {
      try {
        await window.gtdApi.deleteTask(taskId, false);
        await refreshData();
      } catch (e) {
        console.error('Failed to move task to trash from edit modal:', e);
      }
    } else {
      setTasks((prev) =>
        prev.map((t) => (t.id === taskId ? { ...t, destination: 'trash' } : t))
      );
    }
  };

  // Запрос на удаление задачи (открывает красивое окно подтверждения)
  const handleDeleteTask = (taskOrId: Task | string) => {
    if (typeof taskOrId === 'string') {
      const found = tasks.find((t) => t.id === taskOrId);
      if (found) {
        setTaskToDelete(found);
      }
    } else {
      setTaskToDelete(taskOrId);
    }
  };

  // Подтверждение перемещения в Мусор
  const handleConfirmSoftDelete = async () => {
    if (!taskToDelete) return;
    if (window.gtdApi) {
      try {
        await window.gtdApi.deleteTask(taskToDelete.id, false);
        await refreshData();
      } catch (e) {
        console.error('Failed to move task to trash:', e);
      }
    } else {
      setTasks((prev) =>
        prev.map((t) => (t.id === taskToDelete.id ? { ...t, destination: 'trash' } : t))
      );
    }
    setTaskToDelete(null);
  };

  // Состояние модального окна делегирования
  const [taskToDelegate, setTaskToDelegate] = useState<Task | null>(null);
  // Состояние модального окна планирования в календарь
  const [taskToSchedule, setTaskToSchedule] = useState<Task | null>(null);

  const handleConfirmDelegate = async (
    taskId: string,
    data: { delegated_to: string; delegated_date?: string; waiting_for?: string; check_date?: string }
  ) => {
    if (window.gtdApi) {
      try {
        await window.gtdApi.updateTask(taskId, {
          destination: 'waiting_for',
          delegated_to: data.delegated_to,
          delegated_date: data.delegated_date || null,
          waiting_for: data.waiting_for || null,
          check_date: data.check_date || null,
          scheduled_date: null,
          scheduled_time: null,
        });
        await refreshData();
      } catch (e) {
        console.error('Failed to delegate task:', e);
      }
    }
  };

  const handleConfirmSchedule = async (taskId: string, scheduledDate: string, scheduledTime?: string, reminderOffset?: number | null) => {
    if (window.gtdApi) {
      try {
        await window.gtdApi.updateTask(taskId, {
          destination: 'calendar',
          scheduled_date: scheduledDate,
          scheduled_time: scheduledTime || null,
          reminder_offset: reminderOffset !== undefined ? reminderOffset : null,
        });
        await refreshData();
      } catch (e) {
        console.error('Failed to schedule task:', e);
      }
    }
  };

  // Перемещение задачи в другое место назначения
  const handleMoveTaskDestination = async (task: Task, destination: TaskDestination) => {
    // При выборе делегирования открываем специальное окно с вводом «Кому» и выбором даты контроля
    if (destination === 'waiting_for') {
      setTaskToDelegate(task);
      return;
    }

    // При выборе календаря открываем специальное окно с обязательным выбором даты
    if (destination === 'calendar') {
      setTaskToSchedule(task);
      return;
    }

    // При перемещении в корзину/мусор вызываем мягкое удаление, сохраняющее исходный раздел
    if (destination === 'trash') {
      if (window.gtdApi) {
        try {
          await window.gtdApi.deleteTask(task.id);
          await refreshData();
        } catch (e) {
          console.error('Failed to move task to trash:', e);
        }
      }
      return;
    }

    if (window.gtdApi) {
      try {
        const updates: Partial<Task> = { destination };
        // При перемещении в «Когда-нибудь потом», заметки или корзину — полностью убираем задачу из календаря
        if (destination === 'someday' || destination === 'notes' || destination === 'inbox') {
          updates.scheduled_date = null;
          updates.scheduled_time = null;
        }
        await window.gtdApi.updateTask(task.id, updates);
        await refreshData();
        return;
      } catch (e) {
        console.error('Failed to move task:', e);
      }
    }
  };

  // Обработка создания проекта (с переходом к первому шагу в визарде)
  const handleProjectCreated = async (result: { project: Project; firstStep: Task }) => {
    await refreshData();
    setWizardInitialTask(result.firstStep);
    setIsProcessingOpen(true);
  };

  // Запуск мастера обработки для конкретной выбранной задачи
  const handleProcessSingleTask = (task: Task) => {
    setWizardInitialTask(task);
    setIsProcessingOpen(true);
  };

  // Обработка перехода в создание проекта из мастера обработки
  const handleCreateProjectFromWizard = (task: Task) => {
    setIsProcessingOpen(false);
    setProjectSourceTask(task);
    setUniversalAddInitialMode('full');
    setIsAddModalOpen(true);
  };

  // Списки задач для разделов
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  // Ровно 7 календарных дней вперед (устойчиво к часовым поясам и летнему времени)
  const sevenDaysLater = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7, 23, 59, 59, 999);
  const sevenDaysLaterStr = `${sevenDaysLater.getFullYear()}-${String(sevenDaysLater.getMonth() + 1).padStart(2, '0')}-${String(sevenDaysLater.getDate()).padStart(2, '0')}`;

  const projectsMap = useMemo(() => {
    return new Map(projects.map((p) => [p.id, p]));
  }, [projects]);

  const allNextActions = useMemo(() => {
    return tasks.filter((t) => {
      if (t.status !== 'active' || t.deleted_at || t.destination === 'trash') return false;
      // Прямые текущие действия
      if (t.destination === 'next_actions') return true;

      // Задачи из календаря, до которых осталась неделя или меньше (включая сегодня и просроченные)
      if (t.destination === 'calendar' || Boolean(t.scheduled_date)) {
        const rawDate = t.scheduled_date || t.due_date;
        if (!rawDate) {
          return t.destination === 'calendar';
        }
        const taskDateOnly = rawDate.split('T')[0].split(' ')[0];
        if (taskDateOnly <= sevenDaysLaterStr) {
          return true;
        }
      }
      return false;
    });
  }, [tasks, sevenDaysLaterStr]);

  const nextActionsTasks = useMemo(() => {
    const query = nextActionsSearch.trim();
    if (!query) {
      return allNextActions;
    }

    // Проекты, название или описание которых совпадает с поисковым запросом
    const matchingProjectIds = new Set(
      projects.filter((p) => matchesSearch(p, query)).map((p) => p.id)
    );

    // Пул кандидатов при поиске в Следующих действиях:
    // 1. Все обычные задачи Следующих действий
    // 2. Все активные задачи, привязанные к проектам (project_id)
    const candidateTasks = tasks.filter((t) => {
      if (t.status !== 'active' || t.deleted_at || t.destination === 'trash' || t.destination === 'notes') return false;
      return t.destination === 'next_actions' || Boolean(t.project_id) || (
        (t.destination === 'calendar' || Boolean(t.scheduled_date)) && (
          !(t.scheduled_date || t.due_date) || (t.scheduled_date || t.due_date)!.split('T')[0].split(' ')[0] <= sevenDaysLaterStr
        )
      );
    });

    return candidateTasks.filter((t) => {
      // Если задача из проекта, название которого совпало с запросом (например, поиск "Х")
      if (t.project_id && matchingProjectIds.has(t.project_id)) {
        return true;
      }

      const parentProject = t.project_id ? projectsMap.get(t.project_id) : null;
      return matchesSearch(
        {
          ...t,
          project_title: parentProject?.title,
          project_name: parentProject?.title,
        },
        query
      );
    });
  }, [allNextActions, tasks, projects, projectsMap, nextActionsSearch, sevenDaysLaterStr]);

  const allInboxTasks = tasks.filter((t) => t.destination === 'inbox' && t.status === 'active' && !t.deleted_at);
  const inboxTasks = useMemo(() => {
    const query = inboxSearch.trim();
    if (!query) return allInboxTasks;
    return allInboxTasks.filter((t) => {
      const parentProject = t.project_id ? projectsMap.get(t.project_id) : null;
      return matchesSearch(
        {
          ...t,
          project_title: parentProject?.title,
          project_name: parentProject?.title,
        },
        query
      );
    });
  }, [allInboxTasks, inboxSearch, projectsMap]);

  // Сортировка по позиции, закреплению и дате создания
  const sortedInboxTasks = useMemo(() => {
    return [...inboxTasks].sort((a, b) => {
      const aPin = Boolean(a.is_pinned) ? 1 : 0;
      const bPin = Boolean(b.is_pinned) ? 1 : 0;
      if (aPin !== bPin) return bPin - aPin;
      const posA = typeof a.position === 'number' && a.position > 0 ? a.position : null;
      const posB = typeof b.position === 'number' && b.position > 0 ? b.position : null;
      if (posA !== null && posB !== null) {
        if (posA !== posB) return posA - posB;
      } else if (posA !== null && posB === null) {
        return 1;
      } else if (posA === null && posB !== null) {
        return -1;
      }
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  }, [inboxTasks]);

  const sortedNextActionsTasks = useMemo(() => {
    return [...nextActionsTasks].sort((a, b) => {
      const aPin = Boolean(a.is_pinned) ? 1 : 0;
      const bPin = Boolean(b.is_pinned) ? 1 : 0;
      if (aPin !== bPin) return bPin - aPin;

      // Если обе задачи принадлежат одному проекту, упорядочиваем по порядку шагов в проекте
      if (a.project_id && b.project_id && a.project_id === b.project_id) {
        const orderA = typeof a.project_order === 'number' ? a.project_order : 999999;
        const orderB = typeof b.project_order === 'number' ? b.project_order : 999999;
        if (orderA !== orderB) return orderA - orderB;
      }

      const posA = typeof a.position === 'number' && a.position > 0 ? a.position : null;
      const posB = typeof b.position === 'number' && b.position > 0 ? b.position : null;
      if (posA !== null && posB !== null) {
        if (posA !== posB) return posA - posB;
      } else if (posA !== null && posB === null) {
        return 1;
      } else if (posA === null && posB !== null) {
        return -1;
      }
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  }, [nextActionsTasks]);

  const t = translations[language] || translations.ru;

  const getTabTitle = () => {
    switch (activeTab) {
      case 'next_actions':
        return t.navNextActions;
      case 'inbox':
        return t.navInbox;
      case 'projects':
        return t.navProjects;
      case 'calendar':
        return t.navCalendar;
      case 'waiting_for':
        return t.navWaitingFor;
      case 'someday':
        return t.navSomeday;
      case 'notes':
        return t.navNotes;
      case 'completed':
        return t.navCompleted;
      case 'trash':
        return t.navTrash;
      case 'sync':
        return t.navSync;
      case 'settings':
        return t.navSettings;
      default:
        return 'Arspective GTD';
    }
  };

  const completedTasksCount = useMemo(() => {
    return tasks.filter((t) => t.status === 'completed' && !t.deleted_at && t.destination !== 'trash').length;
  }, [tasks]);

  const trashItemsCount = useMemo(() => {
    return tasks.filter((t) => t.destination === 'trash' || t.deleted_at != null).length;
  }, [tasks]);

  const getTabCount = () => {
    const t = translations[language];
    if (activeTab === 'projects') return `${projects.length} ${t.pcs}`;
    if (activeTab === 'sync') return t.wifiNetwork;
    if (activeTab === 'settings') return t.parameters;
    if (activeTab === 'inbox') return `${allInboxTasks.length} ${t.pcs}`;
    if (activeTab === 'next_actions') return `${allNextActions.length} ${t.pcs}`;
    if (activeTab === 'completed') return `${completedTasksCount} ${t.pcs}`;
    if (activeTab === 'trash') return `${trashItemsCount} ${t.pcs}`;
    return `${tasks.filter((t) => t.destination === activeTab && !t.deleted_at).length} ${t.pcs}`;
  };

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-white dark:bg-[#191919] text-zinc-900 dark:text-zinc-100 transition-colors">
      {/* Интегрированная верхняя панель приложения без строки поиска */}
        <WindowTitleBar 
          tabTitle={getTabTitle()} 
          tabCount={getTabCount()}
          language={language}
        />

        {/* Информационный баннер об обнаруженном обновлении */}
        {updateInfo && updateInfo.hasUpdate && updateInfo.latestVersion && dismissedUpdateVersion !== updateInfo.latestVersion && (
          <UpdateBanner
            version={updateInfo.latestVersion}
            releaseName={updateInfo.releaseName}
            isChecking={checkingUpdate}
            isDownloading={isDownloadingUpdate}
            downloadPercent={updateDownloadPercent}
            isDownloaded={Boolean(downloadedFilePath)}
            updateError={updateError}
            onUpdateClick={handleBannerUpdateAction}
            onGoToSettings={handleGoToSettingsUpdate}
            onInstallAndRestart={handleInstallUpdate}
            onDismiss={() => setDismissedUpdateVersion(updateInfo.latestVersion || '')}
            language={language}
          />
        )}

        <div className="flex flex-1 overflow-hidden relative">
          {/* Боковая панель навигации Arspective GTD */}
          <Navigation
            activeTab={activeTab}
            onSelectTab={(tab) => {
              setActiveTab(tab);
              setTabResetSignal((s) => s + 1);
            }}
            inboxCount={allInboxTasks.length}
            completedCount={completedTasksCount}
            trashCount={trashItemsCount}
            onStartProcessing={() => {
              setWizardInitialTask(null);
              setIsProcessingOpen(true);
            }}
            language={language}
          />

        {/* Основная рабочая область */}
        <main className="flex-1 flex flex-col h-full overflow-hidden bg-white dark:bg-[#191919] transition-colors relative">
          {/* Тело раздела */}
          <div className="flex-1 overflow-y-auto p-8 bg-zinc-50 dark:bg-[#191919] transition-colors pb-24">
          {activeTab === 'projects' && (
            <ProjectsView
              projects={projects}
              tasks={tasks}
              onOpenCreateProject={() => {
                setProjectSourceTask(null);
                setUniversalAddInitialMode('full');
                setIsAddModalOpen(true);
              }}
              onRefreshData={refreshData}
              onProcessTask={handleProcessSingleTask}
              language={language}
              autoSaveNotesOnExit={autoSaveNotesOnExit}
              resetSignal={tabResetSignal}
            />
          )}

          {activeTab === 'calendar' && (
            <CalendarView
              tasks={tasks}
              projects={projects}
              onTaskUpdated={refreshData}
              onOpenAddTask={(customDate) => openAddModal('calendar', customDate)}
              onTaskContextMenu={handleTaskContextMenu}
              language={language}
            />
          )}

          {activeTab === 'waiting_for' && (
            <WaitingForView
              tasks={tasks}
              projects={projects}
              onTaskUpdated={refreshData}
              onOpenAddTask={() => openAddModal('waiting_for')}
              onTaskContextMenu={handleTaskContextMenu}
              onEditTask={setEditingTask}
              language={language}
            />
          )}

          {activeTab === 'someday' && (
            <SomedayView
              tasks={tasks}
              projects={projects}
              onTaskUpdated={refreshData}
              onOpenAddTask={() => openAddModal('someday')}
              onTaskContextMenu={handleTaskContextMenu}
              onEditTask={setEditingTask}
              language={language}
            />
          )}

          {activeTab === 'notes' && (
            <NotesView
              tasks={tasks}
              projects={projects}
              trashProjects={trashProjects}
              onTaskUpdated={refreshData}
              onOpenAddTask={() => openAddModal('notes')}
              language={language}
              autoSaveNotesOnExit={autoSaveNotesOnExit}
              resetSignal={tabResetSignal}
            />
          )}

          {activeTab === 'trash' && (
            <TrashView
              tasks={tasks}
              projects={projects}
              onTaskUpdated={refreshData}
              language={language}
            />
          )}

          {activeTab === 'completed' && (
            <CompletedView
              tasks={tasks}
              projects={projects}
              onTaskUpdated={refreshData}
              language={language}
              autoSaveNotesOnExit={autoSaveNotesOnExit}
              resetSignal={tabResetSignal}
            />
          )}

          {activeTab === 'sync' && (
            <SyncView onRefreshData={refreshData} language={language} />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              isDarkMode={isDarkMode}
              onToggleTheme={toggleTheme}
              themeMode={themeMode}
              onChangeThemeMode={handleThemeModeChange}
              language={language}
              onChangeLanguage={handleLanguageChange}
              onOpenSync={() => setActiveTab('sync')}
              defaultCaptureTab={defaultCaptureTab}
              onChangeDefaultCaptureTab={handleDefaultCaptureTabChange}
              windowCloseAction={windowCloseAction}
              onChangeWindowCloseAction={handleWindowCloseActionChange}
              autoSaveNotesOnExit={autoSaveNotesOnExit}
              onChangeAutoSaveNotesOnExit={handleAutoSaveNotesOnExitChange}
              updateInfo={updateInfo}
              checkingUpdate={checkingUpdate}
              isDownloadingUpdate={isDownloadingUpdate}
              updateDownloadPercent={updateDownloadPercent}
              downloadedFilePath={downloadedFilePath}
              onCheckUpdate={handleCheckUpdate}
              onStartDownloadUpdate={handleStartDownloadUpdate}
              onInstallUpdate={handleInstallUpdate}
              targetSection={settingsTargetSection}
              onClearTargetSection={() => setSettingsTargetSection(null)}
            />
          )}

          {/* Специальное представление для «Корзина ГТД»: разбор по выбору или по очереди */}
          {activeTab === 'inbox' && (
            allInboxTasks.length === 0 ? (
              <div className="w-full max-w-6xl mx-auto h-full min-h-[320px] flex flex-col items-center justify-center text-center p-8 border-2 border-dashed border-zinc-200 dark:border-zinc-800 rounded-3xl bg-white/60 dark:bg-[#222222]">
                <div className="w-14 h-14 rounded-2xl bg-zinc-100 dark:bg-[#282828] text-zinc-600 dark:text-zinc-300 flex items-center justify-center mb-3.5 shadow-sm">
                  <InboxIcon className="w-7 h-7" />
                </div>
                <h3 className="text-base font-bold text-zinc-800 dark:text-zinc-200 mb-1">{t.inboxEmptyTitle}</h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-sm">
                  {t.inboxEmptyDesc}
                </p>
              </div>
            ) : (
              <div className="space-y-4 w-full max-w-6xl mx-auto">
                {/* Панель поиска и действий в стиле NotesView */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="relative flex-1 max-w-md">
                    <Search className="w-4 h-4 absolute left-3.5 top-3 text-zinc-400" />
                    <input
                      type="text"
                      value={inboxSearch}
                      onChange={(e) => setInboxSearch(e.target.value)}
                      placeholder={t.inboxSearchPlaceholder}
                      className="w-full pl-10 pr-4 py-2.5 rounded-full bg-white dark:bg-[#222222] border border-zinc-200 dark:border-zinc-700 focus:border-zinc-400 dark:focus:border-zinc-500 text-xs focus:outline-none transition-all text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 shadow-xs"
                    />
                  </div>

                  <button
                    onClick={() => {
                      setWizardInitialTask(null);
                      setIsProcessingOpen(true);
                    }}
                    className="flex items-center space-x-1.5 px-5 py-2.5 rounded-full text-xs font-bold text-white dark:text-zinc-900 bg-zinc-900 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-100 shadow-sm cursor-pointer transition-all active:scale-95"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>{t.inboxProcessAll}</span>
                  </button>
                </div>

                <div className="flex items-center justify-between pb-2 border-b border-zinc-200 dark:border-zinc-800">
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    {t.inboxHint}
                  </p>
                </div>

                {sortedInboxTasks.length === 0 ? (
                  <div className="h-48 flex flex-col items-center justify-center text-center p-8 border-2 border-dashed border-zinc-200 dark:border-zinc-800 rounded-3xl bg-white/60 dark:bg-[#222222]">
                    <InboxIcon className="w-8 h-8 text-zinc-400 mb-2" />
                    <h4 className="text-xs font-bold text-zinc-700 dark:text-zinc-300">{t.notFoundTitle}</h4>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                      {t.notFoundDesc}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {sortedInboxTasks.map((task) => {
                      const parentProject = task.project_id
                        ? projects.find((p) => p.id === task.project_id)
                        : null;

                      return (
                        <div
                          key={task.id}
                          onContextMenu={(e) => handleTaskContextMenu(e, task)}
                          className="p-4 bg-white dark:bg-[#222222] rounded-2xl border border-zinc-200 dark:border-zinc-800 hover:border-zinc-400 dark:hover:border-zinc-600 shadow-sm transition-all flex items-center justify-between group"
                        >
                          <div className="flex-1 min-w-0 pr-4">
                            <div className="flex items-center space-x-2">
                              <h4 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 truncate">{task.title}</h4>
                              {parentProject && (
                                <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-zinc-100 dark:bg-[#282828] text-zinc-600 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700 shrink-0">
                                  📂 {parentProject.title}
                                </span>
                              )}
                            </div>
                            {task.notes && (
                              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 line-clamp-2">{task.notes}</p>
                            )}
                            <span className="text-[10px] text-zinc-400 dark:text-zinc-500 mt-1 block">
                              {t.inboxAddedAt}: {formatDateDDMMYYYY(task.created_at)}
                            </span>
                          </div>

                          <div className="flex items-center space-x-2 shrink-0">
                            {/* Кнопка выборочного разбора */}
                            <button
                              onClick={() => handleProcessSingleTask(task)}
                              className="flex items-center space-x-1.5 px-4 py-2 rounded-full bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 text-xs font-bold transition-all cursor-pointer shadow-xs active:scale-95"
                              title={t.inboxProcessSingle}
                            >
                              <Play className="w-3 h-3 fill-current" />
                              <span>{t.inboxProcessSingle}</span>
                            </button>

                            {/* Кнопки редактирования и удаления */}
                            <button
                              onClick={() => setEditingTask(task)}
                              className="p-2 rounded-xl bg-zinc-100 dark:bg-[#2c2c2c] hover:bg-zinc-200 dark:hover:bg-[#353535] text-zinc-700 dark:text-zinc-300 transition-colors cursor-pointer"
                              title={t.edit}
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => setTaskToDelete(task)}
                              className="p-2 rounded-xl bg-zinc-100 dark:bg-[#2c2c2c] hover:bg-rose-100 dark:hover:bg-rose-950/40 text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer"
                              title={t.delete}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )
          )}

          {/* Представление «Текущие действия» */}
          {activeTab === 'next_actions' && (
            <div className="space-y-4 w-full max-w-6xl mx-auto">
              {/* Панель поиска */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-4 h-4 absolute left-3.5 top-3 text-zinc-400" />
                  <input
                    type="text"
                    value={nextActionsSearch}
                    onChange={(e) => setNextActionsSearch(e.target.value)}
                    placeholder={t.nextActionsSearchPlaceholder}
                    className="w-full pl-10 pr-4 py-2.5 rounded-full bg-white dark:bg-[#222222] border border-zinc-200 dark:border-zinc-700 focus:border-zinc-400 dark:focus:border-zinc-500 text-xs focus:outline-none transition-all text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 shadow-xs"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pb-2 border-b border-zinc-200 dark:border-zinc-800">
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  {t.nextActionsHint}
                </p>
              </div>

              {allNextActions.length === 0 ? (
                <div className="h-64 flex flex-col items-center justify-center text-center p-8 border-2 border-dashed border-zinc-200 dark:border-zinc-800 rounded-3xl bg-white/60 dark:bg-[#222222]">
                  <div className="w-14 h-14 rounded-2xl bg-zinc-100 dark:bg-[#282828] text-zinc-600 dark:text-zinc-300 flex items-center justify-center mb-3.5 shadow-sm">
                    <CheckSquare className="w-7 h-7" />
                  </div>
                  <h3 className="text-base font-bold text-zinc-800 dark:text-zinc-200 mb-1">{t.nextActionsEmptyTitle}</h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-sm">
                    {t.nextActionsEmptyDesc}
                  </p>
                </div>
              ) : sortedNextActionsTasks.length === 0 ? (
                <div className="h-48 flex flex-col items-center justify-center text-center p-8 border-2 border-dashed border-zinc-200 dark:border-zinc-800 rounded-3xl bg-white/60 dark:bg-[#222222]">
                  <CheckSquare className="w-8 h-8 text-zinc-400 mb-2" />
                  <h4 className="text-xs font-bold text-zinc-700 dark:text-zinc-300">{t.notFoundTitle}</h4>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                    {t.notFoundDesc}
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {sortedNextActionsTasks.map((task) => {
                    const parentProject = task.project_id
                      ? projects.find((p) => p.id === task.project_id)
                      : null;

                    return (
                      <div
                        key={task.id}
                        onContextMenu={(e) => handleTaskContextMenu(e, task)}
                        className="p-4 bg-white dark:bg-[#222222] rounded-2xl border border-zinc-200 dark:border-zinc-800 hover:border-zinc-400 dark:hover:border-zinc-600 shadow-sm transition-all flex items-start justify-between group"
                      >
                        <div className="flex items-start space-x-2.5 flex-1 min-w-0 mr-4">
                          <div className="pt-0.5">
                            <Checkbox
                              checked={task.status === 'completed'}
                              onChange={() => handleToggleTaskStatus(task)}
                              title={language === 'en' ? 'Mark as completed' : 'Отметить выполненным'}
                            />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center space-x-2">
                              <h4
                                className={`text-sm font-semibold truncate ${
                                  task.status === 'completed'
                                    ? 'text-zinc-400 dark:text-zinc-500'
                                    : 'text-zinc-900 dark:text-zinc-100'
                                }`}
                              >
                                {task.title}
                              </h4>
                              {parentProject && (
                                <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-zinc-100 dark:bg-[#282828] text-zinc-600 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700 shrink-0">
                                  📂 {parentProject.title}
                                </span>
                              )}
                            </div>
                            {task.notes && (
                              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 line-clamp-2">{task.notes}</p>
                            )}
                            <div className="flex flex-wrap gap-2 mt-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                              {task.scheduled_date && (
                                <span className={`px-2.5 py-0.5 rounded-full font-semibold ${
                                  task.destination === 'calendar'
                                    ? 'bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800'
                                    : 'bg-zinc-100 dark:bg-[#282828] text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700'
                                }`}>
                                  📅 {formatDateDDMMYYYY(task.scheduled_date)}{task.scheduled_time ? ` ${task.scheduled_time}` : ''}
                                </span>
                              )}
                              {task.delegated_to && (
                                <span className="px-2.5 py-0.5 rounded-full bg-zinc-100 dark:bg-[#282828] text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700">
                                  👤 {task.delegated_to}
                                  {task.delegated_date && ` (${formatDateDDMMYYYY(task.delegated_date)})`}
                                </span>
                              )}
                              {task.waiting_for && (
                                <span className="px-2.5 py-0.5 rounded-full bg-zinc-100 dark:bg-[#282828] text-zinc-600 dark:text-zinc-300">
                                  {language === 'en' ? 'Waiting for:' : 'Ожидается:'} {task.waiting_for}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Явные кнопки редактирования и удаления на карточке */}
                        <div className="flex items-center space-x-1 shrink-0">
                          <button
                            onClick={() => setEditingTask(task)}
                            className="p-2 rounded-xl bg-zinc-100 dark:bg-[#2c2c2c] hover:bg-zinc-200 dark:hover:bg-[#353535] text-zinc-700 dark:text-zinc-300 transition-colors cursor-pointer"
                            title={language === 'en' ? 'Edit task (or right-click)' : 'Редактировать задачу (или нажмите ПКМ)'}
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => setTaskToDelete(task)}
                            className="p-2 rounded-xl bg-zinc-100 dark:bg-[#2c2c2c] hover:bg-rose-100 dark:hover:bg-rose-950/40 text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer"
                            title={language === 'en' ? 'Delete task (or right-click)' : 'Удалить задачу (или нажмите ПКМ)'}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Самая нижняя кнопка добавления («+» / Ctrl+N) */}
        <button
          onClick={openRapidAddModal}
          className="fixed bottom-6 right-8 w-14 h-14 rounded-full bg-zinc-900 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-100 text-white dark:text-zinc-900 shadow-2xl flex items-center justify-center transition-colors cursor-pointer z-40 border border-zinc-700/20 dark:border-zinc-300/20"
          title={language === 'en' ? 'Add task / note (Ctrl+N)' : 'Добавить задачу / мысль (Ctrl+N)'}
        >
          <Plus className="w-7 h-7 stroke-[2.5]" />
        </button>
      </main>
      </div>

      {/* Единое модальное окно добавления с ровными вкладками */}
      <UniversalAddModal
        isOpen={isAddModalOpen}
        onClose={() => {
          setIsAddModalOpen(false);
          setProjectSourceTask(null);
          setUniversalAddInitialMode(undefined);
          setExplicitDestination(null);
          setAddModalInitialDate(null);
        }}
        currentTab={activeTab}
        defaultCaptureSetting={defaultCaptureTab}
        targetDestination={explicitDestination}
        initialScheduledDate={addModalInitialDate}
        initialMode={universalAddInitialMode}
        projects={projects}
        onSaveTask={handleSaveTask}
        onRapidSaveTask={handleRapidSaveTask}
        onProjectCreated={handleProjectCreated}
        sourceTask={projectSourceTask}
        language={language}
        isDarkMode={isDarkMode}
      />

      {/* Модальное окно редактирования задачи (по клику на карандаш или через ПКМ) */}
      <EditTaskModal
        task={editingTask}
        isOpen={Boolean(editingTask)}
        onClose={() => setEditingTask(null)}
        onSave={handleSaveEditedTask}
        onDelete={handleDeleteTaskFromEditModal}
        projects={projects}
        language={language}
        isDarkMode={isDarkMode}
      />

      {/* Контекстное меню ПКМ (правый клик мыши) */}
      <TaskContextMenu
        task={contextMenuTask}
        position={contextMenuPos}
        onClose={() => setContextMenuPos(null)}
        onEdit={(t) => setEditingTask(t)}
        onDelete={(t) => setTaskToDelete(t)}
        onToggleStatus={(t) => handleToggleTaskStatus(t)}
        onProcess={handleProcessSingleTask}
        onMoveToDestination={(t, dest) => handleMoveTaskDestination(t, dest)}
      />

      {/* Красивое всплывающее окно подтверждения удаления задачи */}
      <ConfirmDeleteModal
        isOpen={Boolean(taskToDelete)}
        title={taskToDelete?.title || ''}
        isPermanent={false}
        onClose={() => setTaskToDelete(null)}
        onConfirm={handleConfirmSoftDelete}
        language={language}
      />

      {/* Окно быстрого делегирования задачи с автозаполненной датой и полем «Кому» */}
      <DelegateTaskModal
        task={taskToDelegate}
        isOpen={Boolean(taskToDelegate)}
        onClose={() => setTaskToDelegate(null)}
        onDelegate={handleConfirmDelegate}
        language={language}
      />

      {/* Окно обязательного выбора даты при переносе задачи в Календарь */}
      <ScheduleTaskModal
        task={taskToSchedule}
        isOpen={Boolean(taskToSchedule)}
        onClose={() => setTaskToSchedule(null)}
        onSchedule={handleConfirmSchedule}
        language={language}
      />

      {/* Полноэкранный мастер обработки корзины ГТД */}
      <ProcessingWizardModal
        isOpen={isProcessingOpen}
        onClose={() => {
          setIsProcessingOpen(false);
          setWizardInitialTask(null);
        }}
        inboxTasks={inboxTasks}
        projects={projects}
        initialTask={wizardInitialTask}
        initialQuestion={wizardInitialTask?.project_id ? 'FOR_ME' : 'WHAT_IS_IT'}
        onTaskUpdated={refreshData}
        onCreateProjectRequested={handleCreateProjectFromWizard}
        language={language}
      />

      {/* Подтверждение установки обновления и перезапуска приложения */}
      {isInstallConfirmOpen && (
        <ModalPortal>
          <div
            className="fixed inset-0 !m-0 z-[130] flex items-center justify-center bg-black/60 backdrop-blur-xs select-none p-4 animate-fadeIn"
            style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
            onClick={() => setIsInstallConfirmOpen(false)}
          >
            <div
              className="bg-white dark:bg-[#222222] text-zinc-900 dark:text-zinc-100 rounded-3xl shadow-2xl w-full max-w-sm p-6 border border-zinc-200 dark:border-zinc-700 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start space-x-3.5">
                <div className="w-10 h-10 rounded-2xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <RefreshCw className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h4 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    {t.updatesInstallConfirmTitle}
                  </h4>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                    {t.updatesInstallConfirmDesc}
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end space-x-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsInstallConfirmOpen(false)}
                  className="px-4 py-2 rounded-full text-xs font-semibold text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                >
                  {t.cancel}
                </button>
                <button
                  type="button"
                  onClick={handleConfirmInstallUpdate}
                  className="px-4 py-2 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-xs transition-all cursor-pointer active:scale-95"
                >
                  {t.updatesInstallConfirmBtn}
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
};

export default App;
