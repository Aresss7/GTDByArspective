import React, { useState, useEffect, useRef } from 'react';
import { 
  Settings as SettingsIcon, 
  Sun, 
  Moon, 
  Globe, 
  Smartphone, 
  Info,
  ShieldCheck,
  ChevronRight,
  RefreshCw,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  Download,
  Loader2,
  Check,
  PlusCircle,
  Inbox,
  Layers,
  Monitor,
  Minimize2,
  Power,
  FileText,
  Bell,
  Database,
  Upload,
  FileDown,
  FileUp,
  HardDrive,
  Trash2,
  AlertTriangle
} from 'lucide-react';
import { Language, translations } from '../i18n/translations';
import { useToast } from '../components/ToastNotification';
import { CustomTimePicker } from '../components/CustomTimePicker';
import {
  WindowCloseAction,
  InboxReminderFrequency,
  AutoLaunchMode,
  AutoLaunchSettings,
  AttachmentStorageStats,
} from '@shared/types';
import { formatBytes } from '../utils/noteImageHelpers';
import { invalidateAttachmentMemoryCache } from '../utils/imageCache';

export type DefaultCaptureTabSetting = 'inbox' | 'current_menu';
export type ThemeMode = 'system' | 'light' | 'dark';

export interface UpdateInfoState {
  checked: boolean;
  hasUpdate: boolean;
  currentVersion: string;
  latestVersion?: string;
  releaseName?: string;
  releaseUrl?: string;
  downloadUrl?: string;
  fileName?: string;
  error?: string;
}

interface SettingsViewProps {
  isDarkMode: boolean;
  onToggleTheme: () => void;
  themeMode?: ThemeMode;
  onChangeThemeMode?: (mode: ThemeMode) => void;
  language: Language;
  onChangeLanguage: (lang: Language) => void;
  onOpenSync: () => void;
  defaultCaptureTab?: DefaultCaptureTabSetting;
  onChangeDefaultCaptureTab?: (setting: DefaultCaptureTabSetting) => void;
  windowCloseAction?: WindowCloseAction;
  onChangeWindowCloseAction?: (action: WindowCloseAction) => void;
  autoSaveNotesOnExit?: boolean;
  onChangeAutoSaveNotesOnExit?: (val: boolean) => void;
  // Сквозные пропсы обновлений (сохраняются при смене вкладок)
  updateInfo?: UpdateInfoState | null;
  checkingUpdate?: boolean;
  isDownloadingUpdate?: boolean;
  updateDownloadPercent?: number;
  downloadedFilePath?: string | null;
  onCheckUpdate?: (isManual?: boolean) => Promise<unknown>;
  onStartDownloadUpdate?: () => Promise<void>;
  onInstallUpdate?: () => void | Promise<void>;
  targetSection?: string | null;
  onClearTargetSection?: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  isDarkMode,
  onToggleTheme,
  themeMode = 'system',
  onChangeThemeMode,
  language,
  onChangeLanguage,
  onOpenSync,
  defaultCaptureTab = 'inbox',
  onChangeDefaultCaptureTab,
  windowCloseAction = 'tray',
  onChangeWindowCloseAction,
  autoSaveNotesOnExit = true,
  onChangeAutoSaveNotesOnExit,
  updateInfo: externalUpdateInfo,
  checkingUpdate: externalCheckingUpdate,
  isDownloadingUpdate: externalIsDownloadingUpdate,
  updateDownloadPercent: externalUpdateDownloadPercent,
  downloadedFilePath: externalDownloadedFilePath,
  onCheckUpdate,
  onStartDownloadUpdate,
  onInstallUpdate,
  targetSection,
  onClearTargetSection,
}) => {
  const t = translations[language] || translations.ru;
  const isEn = language === 'en';
  const { showToast } = useToast();

  const updatesSectionRef = useRef<HTMLDivElement>(null);
  const [highlightUpdates, setHighlightUpdates] = useState(false);

  // Плавная прокрутка к блоку обновлений при переходе из верхнего баннера
  useEffect(() => {
    if (targetSection === 'updates') {
      const scrollTimer = setTimeout(() => {
        if (updatesSectionRef.current) {
          updatesSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
          setHighlightUpdates(true);
          const ringTimer = setTimeout(() => setHighlightUpdates(false), 2500);
          return () => clearTimeout(ringTimer);
        }
      }, 80);
      onClearTargetSection?.();
      return () => clearTimeout(scrollTimer);
    }
  }, [targetSection, onClearTargetSection]);

  const [internalChecking, setInternalChecking] = useState(false);
  const [internalDownloading, setInternalDownloading] = useState(false);
  const [internalDownloadPercent, setInternalDownloadPercent] = useState(0);
  const [internalDownloadedFilePath, setInternalDownloadedFilePath] = useState<string | null>(null);

  const [inboxReminderFreq, setInboxReminderFreq] = useState<InboxReminderFrequency>(() => {
    return (localStorage.getItem('gtd-inbox-reminder-freq') as InboxReminderFrequency) || 'off';
  });
  const [inboxReminderDay, setInboxReminderDay] = useState<number>(() => {
    const val = localStorage.getItem('gtd-inbox-reminder-day');
    return val ? parseInt(val, 10) : 1; // 1 = Пн
  });
  const [inboxReminderTime, setInboxReminderTime] = useState<string>(() => {
    return localStorage.getItem('gtd-inbox-reminder-time') || '18:00';
  });

  // Напоминание о еженедельном обзоре («Вик ревью»)
  const [weeklyReviewEnabled, setWeeklyReviewEnabled] = useState<boolean>(() => {
    return localStorage.getItem('gtd-weekly-review-enabled') === 'true';
  });
  const [weeklyReviewDay, setWeeklyReviewDay] = useState<number>(() => {
    const val = localStorage.getItem('gtd-weekly-review-day');
    return val ? parseInt(val, 10) : 5; // 5 = Пт (пятница)
  });
  const [weeklyReviewTime, setWeeklyReviewTime] = useState<string>(() => {
    return localStorage.getItem('gtd-weekly-review-time') || '17:00';
  });

  const [appVersion, setAppVersion] = useState<string>('1.7.5');
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [storageStats, setStorageStats] = useState<AttachmentStorageStats | null>(null);
  const [clearingCache, setClearingCache] = useState(false);

  const loadStorageStats = async () => {
    if (!window.gtdApi?.getAttachmentStorageStats) return;
    try {
      const stats = await window.gtdApi.getAttachmentStorageStats();
      setStorageStats(stats);
    } catch (err) {
      console.error('Failed to load attachment storage stats:', err);
    }
  };

  useEffect(() => {
    loadStorageStats();
  }, []);

  const handleClearAttachmentCache = async () => {
    if (!window.gtdApi?.clearAttachmentCache || clearingCache) return;
    setClearingCache(true);
    try {
      await window.gtdApi.clearAttachmentCache();
      invalidateAttachmentMemoryCache();
      await loadStorageStats();
      showToast(t.storageCacheCleared, 'success');
    } catch (err) {
      console.error('Failed to clear attachment cache:', err);
    } finally {
      setClearingCache(false);
    }
  };

  const [autoLaunch, setAutoLaunch] = useState<AutoLaunchSettings>(() => {
    if (typeof localStorage === 'undefined') return { enabled: false, mode: 'tray' };
    return {
      enabled: localStorage.getItem('gtd-autostart-enabled') === 'true',
      mode: localStorage.getItem('gtd-autostart-mode') === 'window' ? 'window' : 'tray',
    };
  });

  useEffect(() => {
    if (window.gtdApi?.getAppVersion) {
      window.gtdApi.getAppVersion().then((v) => {
        if (v) setAppVersion(v);
      }).catch(() => {});
    }

    if (window.gtdApi?.getAutoLaunchSettings) {
      window.gtdApi.getAutoLaunchSettings().then((s) => {
        if (s) {
          setAutoLaunch(s);
          if (typeof localStorage !== 'undefined') {
            localStorage.setItem('gtd-autostart-enabled', String(s.enabled));
            localStorage.setItem('gtd-autostart-mode', s.mode);
          }
        }
      }).catch(() => {});
    }

    if (window.gtdApi?.getNotificationSettings) {
      window.gtdApi.getNotificationSettings().then((s) => {
        if (s) {
          if (s.inboxReminderFrequency) setInboxReminderFreq(s.inboxReminderFrequency);
          if (s.inboxReminderDay) setInboxReminderDay(s.inboxReminderDay);
          if (s.inboxReminderTime) setInboxReminderTime(s.inboxReminderTime);
          if (s.weeklyReviewEnabled !== undefined) setWeeklyReviewEnabled(s.weeklyReviewEnabled);
          if (s.weeklyReviewDay) setWeeklyReviewDay(s.weeklyReviewDay);
          if (s.weeklyReviewTime) setWeeklyReviewTime(s.weeklyReviewTime);
        }
      }).catch(() => {});
    }
  }, []);

  const handleUpdateNotificationSettings = (
    freq: InboxReminderFrequency,
    day: number,
    time: string
  ) => {
    setInboxReminderFreq(freq);
    setInboxReminderDay(day);
    setInboxReminderTime(time);
    localStorage.setItem('gtd-inbox-reminder-freq', freq);
    localStorage.setItem('gtd-inbox-reminder-day', String(day));
    localStorage.setItem('gtd-inbox-reminder-time', time);

    if (window.gtdApi?.updateNotificationSettings) {
      window.gtdApi.updateNotificationSettings({
        inboxReminderFrequency: freq,
        inboxReminderDay: day,
        inboxReminderTime: time,
        weeklyReviewEnabled,
        weeklyReviewDay,
        weeklyReviewTime,
      }).catch(() => {});
    }
  };

  const handleUpdateWeeklyReviewSettings = (
    enabled: boolean,
    day: number,
    time: string
  ) => {
    setWeeklyReviewEnabled(enabled);
    setWeeklyReviewDay(day);
    setWeeklyReviewTime(time);
    localStorage.setItem('gtd-weekly-review-enabled', String(enabled));
    localStorage.setItem('gtd-weekly-review-day', String(day));
    localStorage.setItem('gtd-weekly-review-time', time);

    if (window.gtdApi?.updateNotificationSettings) {
      window.gtdApi.updateNotificationSettings({
        inboxReminderFrequency: inboxReminderFreq,
        inboxReminderDay: inboxReminderDay,
        inboxReminderTime: inboxReminderTime,
        weeklyReviewEnabled: enabled,
        weeklyReviewDay: day,
        weeklyReviewTime: time,
      }).catch(() => {});
    }
  };

  const handleUpdateAutoLaunch = async (enabled: boolean, mode: AutoLaunchMode) => {
    const next: AutoLaunchSettings = { enabled, mode };
    setAutoLaunch(next);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('gtd-autostart-enabled', String(enabled));
      localStorage.setItem('gtd-autostart-mode', mode);
    }
    if (window.gtdApi?.setAutoLaunchSettings) {
      try {
        const saved = await window.gtdApi.setAutoLaunchSettings(next);
        if (saved) setAutoLaunch(saved);
      } catch (err) {
        console.error('Failed to update auto launch settings:', err);
      }
    }
  };

  // Проверка и скачивание обновлений (поддерживает как сквозное управление из App, так и автономное)
  const isControlledUpdates = externalUpdateInfo !== undefined;
  const [internalUpdateInfo, setInternalUpdateInfo] = useState<UpdateInfoState | null>(null);

  const currentUpdateInfo = isControlledUpdates ? externalUpdateInfo : internalUpdateInfo;
  const isChecking = externalCheckingUpdate !== undefined ? externalCheckingUpdate : internalChecking;
  const isDownloading = externalIsDownloadingUpdate !== undefined ? externalIsDownloadingUpdate : internalDownloading;
  const downloadPercent = externalUpdateDownloadPercent !== undefined ? externalUpdateDownloadPercent : internalDownloadPercent;
  const downloadedPath = externalDownloadedFilePath !== undefined ? externalDownloadedFilePath : internalDownloadedFilePath;

  useEffect(() => {
    if (!isControlledUpdates && window.gtdApi?.onDownloadProgress) {
      const unsubscribe = window.gtdApi.onDownloadProgress((progress) => {
        setInternalDownloadPercent(progress.percent);
      });
      return unsubscribe;
    }
  }, [isControlledUpdates]);

  useEffect(() => {
    if (!isControlledUpdates) {
      handleInternalCheckUpdate(false);
    }
  }, [isControlledUpdates]);

  const handleInternalCheckUpdate = async (isManual = true) => {
    if (!window.gtdApi?.checkUpdate) return;
    setInternalChecking(true);
    setInternalDownloadedFilePath(null);
    setInternalDownloadPercent(0);
    try {
      const res = await window.gtdApi.checkUpdate();
      setInternalUpdateInfo({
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
        if (isManual) {
          showToast(
            isEn ? `Failed to check for updates: ${res.error}` : `Не удалось проверить обновления: ${res.error}`,
            'error'
          );
        }
      } else if (isManual) {
        if (res.hasUpdate) {
          showToast(
            isEn 
              ? `New version available: ${res.releaseName || res.latestVersion}!` 
              : `Доступна новая версия: ${res.releaseName || res.latestVersion}!`, 
            'info'
          );
        } else {
          showToast(isEn ? 'You have the latest version' : 'У вас установлена актуальная версия', 'success');
        }
      }
    } catch (e) {
      console.error(e);
      if (isManual) {
        showToast(isEn ? 'Failed to check for updates' : 'Не удалось проверить обновления', 'info');
      }
    } finally {
      setInternalChecking(false);
    }
  };

  const handleInternalStartDownload = async () => {
    if (!currentUpdateInfo?.downloadUrl || !window.gtdApi?.downloadUpdate) return;
    setInternalDownloading(true);
    setInternalDownloadPercent(0);
    try {
      const res = await window.gtdApi.downloadUpdate(currentUpdateInfo.downloadUrl, currentUpdateInfo.fileName);
      if (res.success && res.filePath) {
        setInternalDownloadedFilePath(res.filePath);
        showToast(
          isEn 
            ? 'Update successfully downloaded! Click "Install & Restart"' 
            : 'Обновление успешно скачано! Нажмите «Установить и перезапустить»', 
          'success'
        );
      } else {
        showToast(
          isEn 
            ? `Download error: ${res.error || 'unknown'}` 
            : `Ошибка скачивания: ${res.error || 'неизвестно'}`, 
          'info'
        );
      }
    } catch (err: any) {
      console.error(err);
      showToast(
        isEn 
          ? `Download error: ${err.message}` 
          : `Ошибка скачивания: ${err.message}`, 
        'info'
      );
    } finally {
      setInternalDownloading(false);
    }
  };

  const handleInternalInstallAndRestart = async () => {
    if (!downloadedPath || !window.gtdApi?.installUpdate) return;
    try {
      showToast(
        isEn 
          ? 'Launching installer and restarting application...' 
          : 'Запуск обновления и перезапуск приложения...', 
        'info'
      );
      await window.gtdApi.installUpdate(downloadedPath);
    } catch (err) {
      console.error(err);
    }
  };

  const handleOpenReleaseUrl = (url?: string) => {
    const targetUrl = url || 'https://github.com/Aresss7/GTDByArspective/releases';
    if (window.gtdApi?.openExternalUrl) {
      window.gtdApi.openExternalUrl(targetUrl);
    } else {
      window.open(targetUrl, '_blank');
    }
  };

  const handleExportData = async () => {
    if (!window.gtdApi?.exportData || exporting) return;
    setExporting(true);
    try {
      const res = await window.gtdApi.exportData();
      if (res.success) {
        showToast(t.exportSuccess, 'success');
      } else if (!res.canceled) {
        showToast(res.error || (isEn ? 'Failed to export database' : 'Не удалось экспортировать данные'), 'error');
      }
    } catch (err: any) {
      showToast(err.message || (isEn ? 'Failed to export database' : 'Не удалось экспортировать данные'), 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleImportData = async () => {
    if (!window.gtdApi?.importData || importing) return;
    if (!window.confirm(t.importConfirm)) {
      return;
    }
    setImporting(true);
    try {
      const res = await window.gtdApi.importData();
      if (res.success) {
        invalidateAttachmentMemoryCache();
        await loadStorageStats();
        showToast(t.importSuccess, 'success');
      } else if (!res.canceled) {
        showToast(res.error || t.importError, 'error');
      }
    } catch (err: any) {
      showToast(err.message || t.importError, 'error');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="w-full max-w-4xl mx-auto space-y-6 animate-fadeIn pb-12">
      {/* Шапка настроек */}
      <div className="border-b border-zinc-200 dark:border-zinc-800 pb-5">
        <div className="flex items-center space-x-3">
          <div className="w-10 h-10 rounded-2xl bg-zinc-100 dark:bg-[#222222] flex items-center justify-center text-zinc-900 dark:text-zinc-100 shadow-xs">
            <SettingsIcon className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-xl font-black text-zinc-900 dark:text-zinc-50 tracking-tight">
              {t.settingsTitle}
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {t.settingsSubtitle}
            </p>
          </div>
        </div>
      </div>

      {/* Секция: Автозапуск вместе с Windows (первый пункт настроек) */}
      <div className="bg-white dark:bg-[#1f1f1f] border border-zinc-200 dark:border-zinc-800 rounded-3xl p-6 shadow-xs space-y-4">
        <div className="flex items-center justify-between gap-4 max-w-2xl">
          <div className="space-y-0.5">
            <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 flex items-center space-x-2">
              <Power className="w-4 h-4 text-zinc-700 dark:text-zinc-300" />
              <span>{t.autoLaunchTitle}</span>
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {t.autoLaunchDesc}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoLaunch.enabled}
            onClick={() => handleUpdateAutoLaunch(!autoLaunch.enabled, autoLaunch.mode)}
            className={`w-11 h-6 flex items-center rounded-full p-1 transition-colors cursor-pointer shrink-0 ${
              autoLaunch.enabled ? 'bg-zinc-900 dark:bg-zinc-100' : 'bg-zinc-300 dark:bg-zinc-700'
            }`}
          >
            <div
              className={`w-4 h-4 rounded-full shadow-md transform transition-transform ${
                autoLaunch.enabled ? 'translate-x-5 bg-white dark:bg-zinc-900' : 'translate-x-0 bg-white'
              }`}
            />
          </button>
        </div>

        {autoLaunch.enabled && (
          <div className="space-y-2.5 pt-2 border-t border-zinc-100 dark:border-zinc-800 animate-fadeIn">
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {t.autoLaunchModeLabel}
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-w-2xl">
              <button
                type="button"
                onClick={() => handleUpdateAutoLaunch(true, 'tray')}
                className={`flex items-start justify-between p-4 rounded-2xl border text-left transition-all cursor-pointer ${
                  autoLaunch.mode === 'tray'
                    ? 'border-zinc-900 dark:border-white bg-zinc-50 dark:bg-[#252525] shadow-xs'
                    : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
                }`}
              >
                <div className="space-y-1 pr-2">
                  <div className="flex items-center space-x-2">
                    <Minimize2 className="w-4 h-4 text-zinc-600 dark:text-zinc-400" />
                    <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                      {t.autoLaunchTray}
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                    {t.autoLaunchTrayDesc}
                  </p>
                </div>
                {autoLaunch.mode === 'tray' && (
                  <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0 mt-1" />
                )}
              </button>

              <button
                type="button"
                onClick={() => handleUpdateAutoLaunch(true, 'window')}
                className={`flex items-start justify-between p-4 rounded-2xl border text-left transition-all cursor-pointer ${
                  autoLaunch.mode === 'window'
                    ? 'border-zinc-900 dark:border-white bg-zinc-50 dark:bg-[#252525] shadow-xs'
                    : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
                }`}
              >
                <div className="space-y-1 pr-2">
                  <div className="flex items-center space-x-2">
                    <Monitor className="w-4 h-4 text-zinc-600 dark:text-zinc-400" />
                    <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                      {t.autoLaunchWindow}
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                    {t.autoLaunchWindowDesc}
                  </p>
                </div>
                {autoLaunch.mode === 'window' && (
                  <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0 mt-1" />
                )}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Секция: Тема оформления */}
      <div className="bg-white dark:bg-[#1f1f1f] border border-zinc-200 dark:border-zinc-800 rounded-3xl p-6 shadow-xs space-y-4">
        <div>
          <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 flex items-center space-x-2">
            <span>{t.appearanceSection}</span>
          </h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
            {t.themeLabel}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 max-w-xl">
          <button
            type="button"
            onClick={() => onChangeThemeMode ? onChangeThemeMode('system') : null}
            className={`flex items-center justify-between p-3.5 rounded-2xl border transition-all cursor-pointer ${
              themeMode === 'system'
                ? 'border-zinc-900 dark:border-white bg-zinc-50 dark:bg-[#252525] font-bold shadow-xs'
                : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
            }`}
          >
            <div className="flex items-center space-x-2.5">
              <Monitor className="w-4 h-4 text-zinc-500" />
              <span className="text-xs text-zinc-900 dark:text-zinc-100">{t.themeSystem}</span>
            </div>
            {themeMode === 'system' && (
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
            )}
          </button>

          <button
            type="button"
            onClick={() => onChangeThemeMode ? onChangeThemeMode('light') : onToggleTheme()}
            className={`flex items-center justify-between p-3.5 rounded-2xl border transition-all cursor-pointer ${
              themeMode === 'light'
                ? 'border-zinc-900 dark:border-white bg-zinc-50 dark:bg-[#252525] font-bold shadow-xs'
                : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
            }`}
          >
            <div className="flex items-center space-x-2.5">
              <Sun className="w-4 h-4 text-amber-500" />
              <span className="text-xs text-zinc-900 dark:text-zinc-100">{t.themeLight}</span>
            </div>
            {themeMode === 'light' && (
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
            )}
          </button>

          <button
            type="button"
            onClick={() => onChangeThemeMode ? onChangeThemeMode('dark') : onToggleTheme()}
            className={`flex items-center justify-between p-3.5 rounded-2xl border transition-all cursor-pointer ${
              themeMode === 'dark'
                ? 'border-zinc-900 dark:border-white bg-zinc-50 dark:bg-[#252525] font-bold shadow-xs'
                : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
            }`}
          >
            <div className="flex items-center space-x-2.5">
              <Moon className="w-4 h-4 text-indigo-400" />
              <span className="text-xs text-zinc-900 dark:text-zinc-100">{t.themeDark}</span>
            </div>
            {themeMode === 'dark' && (
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
            )}
          </button>
        </div>
      </div>

      {/* Секция: Язык интерфейса */}
      <div className="bg-white dark:bg-[#1f1f1f] border border-zinc-200 dark:border-zinc-800 rounded-3xl p-6 shadow-xs space-y-4">
        <div>
          <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 flex items-center space-x-2">
            <Globe className="w-4 h-4 text-zinc-400" />
            <span>{t.languageSection}</span>
          </h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
            {t.languageLabel}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3 max-w-md">
          <button
            type="button"
            onClick={() => onChangeLanguage('ru')}
            className={`flex items-center justify-between p-3.5 rounded-2xl border transition-all cursor-pointer ${
              language === 'ru'
                ? 'border-zinc-900 dark:border-white bg-zinc-50 dark:bg-[#252525] font-bold shadow-xs'
                : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
            }`}
          >
            <span className="text-xs text-zinc-900 dark:text-zinc-100">Русский (RU)</span>
            {language === 'ru' && (
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
            )}
          </button>

          <button
            type="button"
            onClick={() => onChangeLanguage('en')}
            className={`flex items-center justify-between p-3.5 rounded-2xl border transition-all cursor-pointer ${
              language === 'en'
                ? 'border-zinc-900 dark:border-white bg-zinc-50 dark:bg-[#252525] font-bold shadow-xs'
                : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
            }`}
          >
            <span className="text-xs text-zinc-900 dark:text-zinc-100">English (EN)</span>
            {language === 'en' && (
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
            )}
          </button>
        </div>
      </div>

      {/* Секция: Быстрое добавление («+» / Ctrl+N) */}
      <div className="bg-white dark:bg-[#1f1f1f] border border-zinc-200 dark:border-zinc-800 rounded-3xl p-6 shadow-xs space-y-4">
        <div>
          <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 flex items-center space-x-2">
            <PlusCircle className="w-4 h-4 text-zinc-700 dark:text-zinc-300" />
            <span>{t.captureSection}</span>
          </h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
            {t.captureSubtitle}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-w-2xl">
          <button
            type="button"
            onClick={() => onChangeDefaultCaptureTab?.('inbox')}
            className={`flex items-start justify-between p-4 rounded-2xl border text-left transition-all cursor-pointer ${
              defaultCaptureTab === 'inbox'
                ? 'border-zinc-900 dark:border-white bg-zinc-50 dark:bg-[#252525] shadow-xs'
                : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
            }`}
          >
            <div className="space-y-1 pr-2">
              <div className="flex items-center space-x-2">
                <Inbox className="w-4 h-4 text-zinc-600 dark:text-zinc-400" />
                <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                  {t.captureAlwaysInbox}
                </span>
              </div>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                {t.captureAlwaysInboxDesc}
              </p>
            </div>
            {defaultCaptureTab === 'inbox' && (
              <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0 mt-1" />
            )}
          </button>

          <button
            type="button"
            onClick={() => onChangeDefaultCaptureTab?.('current_menu')}
            className={`flex items-start justify-between p-4 rounded-2xl border text-left transition-all cursor-pointer ${
              defaultCaptureTab === 'current_menu'
                ? 'border-zinc-900 dark:border-white bg-zinc-50 dark:bg-[#252525] shadow-xs'
                : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
            }`}
          >
            <div className="space-y-1 pr-2">
              <div className="flex items-center space-x-2">
                <Layers className="w-4 h-4 text-zinc-600 dark:text-zinc-400" />
                <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                  {t.captureCurrentMenu}
                </span>
              </div>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                {t.captureCurrentMenuDesc}
              </p>
            </div>
            {defaultCaptureTab === 'current_menu' && (
              <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0 mt-1" />
            )}
          </button>
        </div>
      </div>

      {/* Секция: Заметки и автосохранение */}
      <div className="bg-white dark:bg-[#1f1f1f] border border-zinc-200 dark:border-zinc-800 rounded-3xl p-6 shadow-xs space-y-4">
        <div>
          <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 flex items-center space-x-2">
            <FileText className="w-4 h-4 text-zinc-700 dark:text-zinc-300" />
            <span>{language === 'en' ? 'Notes & Auto-save' : 'Заметки и автосохранение'}</span>
          </h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
            {language === 'en' ? 'Behavior when closing a note or switching section' : 'Поведение при закрытии заметки или смене раздела'}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-w-2xl">
          <button
            type="button"
            onClick={() => onChangeAutoSaveNotesOnExit?.(true)}
            className={`flex items-start justify-between p-4 rounded-2xl border text-left transition-all cursor-pointer ${
              autoSaveNotesOnExit
                ? 'border-zinc-900 dark:border-white bg-zinc-50 dark:bg-[#252525] shadow-xs'
                : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
            }`}
          >
            <div className="space-y-1 pr-2">
              <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100 block">
                {language === 'en' ? 'Auto-save on exit' : 'Автосохранение при выходе'}
              </span>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                {language === 'en' ? 'Automatically saves draft when closing note or switching sections.' : 'Автоматически сохраняет изменения при закрытии заметки или смене раздела.'}
              </p>
            </div>
            {autoSaveNotesOnExit && (
              <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0 mt-1" />
            )}
          </button>

          <button
            type="button"
            onClick={() => onChangeAutoSaveNotesOnExit?.(false)}
            className={`flex items-start justify-between p-4 rounded-2xl border text-left transition-all cursor-pointer ${
              !autoSaveNotesOnExit
                ? 'border-zinc-900 dark:border-white bg-zinc-50 dark:bg-[#252525] shadow-xs'
                : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
            }`}
          >
            <div className="space-y-1 pr-2">
              <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100 block">
                {language === 'en' ? 'Manual save only' : 'Только вручную'}
              </span>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                {language === 'en' ? 'Save only by clicking Save or pressing Ctrl+Enter.' : 'Сохранение только по кнопке «Сохранить» или Ctrl+Enter.'}
              </p>
            </div>
            {!autoSaveNotesOnExit && (
              <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0 mt-1" />
            )}
          </button>
        </div>
      </div>

      {/* Секция: Работа приложения и закрытие (Трей) */}
      <div className="bg-white dark:bg-[#1f1f1f] border border-zinc-200 dark:border-zinc-800 rounded-3xl p-6 shadow-xs space-y-4">
        <div>
          <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 flex items-center space-x-2">
            <Minimize2 className="w-4 h-4 text-zinc-700 dark:text-zinc-300" />
            <span>{t.windowSection}</span>
          </h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
            {t.windowCloseBehaviorLabel}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-w-2xl">
          <button
            type="button"
            onClick={() => onChangeWindowCloseAction?.('tray')}
            className={`flex items-start justify-between p-4 rounded-2xl border text-left transition-all cursor-pointer ${
              windowCloseAction === 'tray'
                ? 'border-zinc-900 dark:border-white bg-zinc-50 dark:bg-[#252525] shadow-xs'
                : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
            }`}
          >
            <div className="space-y-1 pr-2">
              <div className="flex items-center space-x-2">
                <Minimize2 className="w-4 h-4 text-zinc-600 dark:text-zinc-400" />
                <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                  {t.windowCloseMinimizeToTray}
                </span>
              </div>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                {t.windowCloseMinimizeToTrayDesc}
              </p>
            </div>
            {windowCloseAction === 'tray' && (
              <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0 mt-1" />
            )}
          </button>

          <button
            type="button"
            onClick={() => onChangeWindowCloseAction?.('quit')}
            className={`flex items-start justify-between p-4 rounded-2xl border text-left transition-all cursor-pointer ${
              windowCloseAction === 'quit'
                ? 'border-zinc-900 dark:border-white bg-zinc-50 dark:bg-[#252525] shadow-xs'
                : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
            }`}
          >
            <div className="space-y-1 pr-2">
              <div className="flex items-center space-x-2">
                <Power className="w-4 h-4 text-zinc-600 dark:text-zinc-400" />
                <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                  {t.windowCloseQuit}
                </span>
              </div>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                {t.windowCloseQuitDesc}
              </p>
            </div>
            {windowCloseAction === 'quit' && (
              <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0 mt-1" />
            )}
          </button>
        </div>
      </div>

      {/* Секция: Синхронизация */}
      <div className="bg-white dark:bg-[#1f1f1f] border border-zinc-200 dark:border-zinc-800 rounded-3xl p-6 shadow-xs space-y-4">
        <div className="flex items-start justify-between">
          <div>
            <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 flex items-center space-x-2">
              <Smartphone className="w-4 h-4 text-emerald-500" />
              <span>{t.syncSection}</span>
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 max-w-xl">
              {t.syncDescription}
            </p>
          </div>
        </div>

        <div className="pt-2">
          <button
            type="button"
            onClick={onOpenSync}
            className="flex items-center justify-between w-full p-4 rounded-2xl bg-zinc-50 dark:bg-[#252525] hover:bg-zinc-100 dark:hover:bg-[#2a2a2a] border border-zinc-200 dark:border-zinc-700 text-left transition-all cursor-pointer group shadow-xs"
          >
            <div className="flex items-center space-x-3">
              <ShieldCheck className="w-5 h-5 text-emerald-500 shrink-0" />
              <div>
                <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100 block">
                  {t.openSyncPanel}
                </span>
                <span className="text-[11px] text-zinc-400">
                  {isEn 
                    ? 'QR code, pairing PIN, and authorized devices list' 
                    : 'QR-код, PIN-код привязки и список авторизованных устройств'}
                </span>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-zinc-400 group-hover:translate-x-1 transition-transform" />
          </button>
        </div>
      </div>

      {/* Секция: Уведомления */}
      <div className="bg-white dark:bg-[#1f1f1f] border border-zinc-200 dark:border-zinc-800 rounded-3xl p-6 shadow-xs space-y-4">
        <div>
          <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 flex items-center space-x-2">
            <Bell className="w-4 h-4 text-zinc-600 dark:text-zinc-400" />
            <span>{t.notificationsSection}</span>
          </h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
            {t.notificationsSubtitle}
          </p>
        </div>

        {/* Напоминание о разборе корзины */}
        <div className="p-4 rounded-2xl bg-zinc-50 dark:bg-[#252525] border border-zinc-200 dark:border-zinc-700/80 space-y-3.5">
          <div>
            <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100 block">
              {t.inboxReminderTitle}
            </span>
            <span className="text-[11px] text-zinc-400">
              {t.inboxReminderDesc}
            </span>
          </div>

          {/* Варианты: Отключить / Раз в день / Раз в неделю */}
          <div className="grid grid-cols-3 gap-2">
            {[
              { id: 'off', label: t.reminderOff },
              { id: 'daily', label: t.reminderDaily },
              { id: 'weekly', label: t.reminderWeekly },
            ].map((opt) => {
              const isSelected = inboxReminderFreq === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleUpdateNotificationSettings(opt.id as InboxReminderFrequency, inboxReminderDay, inboxReminderTime)}
                  className={`py-2 px-3 rounded-xl border text-xs font-medium transition-all text-center cursor-pointer ${
                    isSelected
                      ? 'border-zinc-900 dark:border-zinc-100 bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 font-bold shadow-xs'
                      : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-[#1e1e1e] text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-[#2a2a2a]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Дополнительные параметры при выборе 'daily' или 'weekly' */}
          {inboxReminderFreq !== 'off' && (
            <div className="pt-2 border-t border-zinc-200/60 dark:border-zinc-700/60 space-y-3 animate-fadeIn">
              {/* При раз в неделю: выбор дня недели */}
              {inboxReminderFreq === 'weekly' && (
                <div>
                  <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1.5">
                    {t.reminderDayLabel}
                  </label>
                  <div className="grid grid-cols-7 gap-1.5">
                    {[
                      { day: 1, label: isEn ? 'Mon' : 'Пн' },
                      { day: 2, label: isEn ? 'Tue' : 'Вт' },
                      { day: 3, label: isEn ? 'Wed' : 'Ср' },
                      { day: 4, label: isEn ? 'Thu' : 'Чт' },
                      { day: 5, label: isEn ? 'Fri' : 'Пт' },
                      { day: 6, label: isEn ? 'Sat' : 'Сб' },
                      { day: 7, label: isEn ? 'Sun' : 'Вс' },
                    ].map((d) => {
                      const isSel = inboxReminderDay === d.day;
                      return (
                        <button
                          key={d.day}
                          type="button"
                          onClick={() => handleUpdateNotificationSettings(inboxReminderFreq, d.day, inboxReminderTime)}
                          className={`py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                            isSel
                              ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900 shadow-xs font-bold'
                              : 'bg-white dark:bg-[#1e1e1e] border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-[#2a2a2a]'
                          }`}
                        >
                          {d.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Выбор времени (для daily и weekly) */}
              <div className="max-w-xs">
                <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1.5">
                  {t.reminderTimeLabel}
                </label>
                <CustomTimePicker
                  value={inboxReminderTime}
                  onChange={(newTime) => handleUpdateNotificationSettings(inboxReminderFreq, inboxReminderDay, newTime || '18:00')}
                />
              </div>
            </div>
          )}
        </div>

        {/* Напоминание о еженедельном обзоре («Вик ревью») */}
        <div className="p-4 rounded-2xl bg-zinc-50 dark:bg-[#252525] border border-zinc-200 dark:border-zinc-700/80 space-y-3.5">
          <div>
            <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100 block">
              {t.weeklyReviewReminderTitle}
            </span>
            <span className="text-[11px] text-zinc-400">
              {t.weeklyReviewReminderDesc}
            </span>
          </div>

          {/* Варианты: Отключено / Включено */}
          <div className="grid grid-cols-2 gap-2 max-w-sm">
            <button
              type="button"
              onClick={() => handleUpdateWeeklyReviewSettings(false, weeklyReviewDay, weeklyReviewTime)}
              className={`py-2 px-3 rounded-xl border text-xs font-medium transition-all text-center cursor-pointer ${
                !weeklyReviewEnabled
                  ? 'border-zinc-900 dark:border-zinc-100 bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 font-bold shadow-xs'
                  : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-[#1e1e1e] text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-[#2a2a2a]'
              }`}
            >
              {t.reminderDisabled}
            </button>
            <button
              type="button"
              onClick={() => handleUpdateWeeklyReviewSettings(true, weeklyReviewDay, weeklyReviewTime)}
              className={`py-2 px-3 rounded-xl border text-xs font-medium transition-all text-center cursor-pointer ${
                weeklyReviewEnabled
                  ? 'border-zinc-900 dark:border-zinc-100 bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 font-bold shadow-xs'
                  : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-[#1e1e1e] text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-[#2a2a2a]'
              }`}
            >
              {t.reminderEnabled}
            </button>
          </div>

          {/* Параметры при включённом напоминании: день недели и время */}
          {weeklyReviewEnabled && (
            <div className="pt-2 border-t border-zinc-200/60 dark:border-zinc-700/60 space-y-3 animate-fadeIn">
              {/* Выбор дня недели */}
              <div>
                <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1.5">
                  {t.reminderDayLabel}
                </label>
                <div className="grid grid-cols-7 gap-1.5">
                  {[
                    { day: 1, label: isEn ? 'Mon' : 'Пн' },
                    { day: 2, label: isEn ? 'Tue' : 'Вт' },
                    { day: 3, label: isEn ? 'Wed' : 'Ср' },
                    { day: 4, label: isEn ? 'Thu' : 'Чт' },
                    { day: 5, label: isEn ? 'Fri' : 'Пт' },
                    { day: 6, label: isEn ? 'Sat' : 'Сб' },
                    { day: 7, label: isEn ? 'Sun' : 'Вс' },
                  ].map((d) => {
                    const isSel = weeklyReviewDay === d.day;
                    return (
                      <button
                        key={d.day}
                        type="button"
                        onClick={() => handleUpdateWeeklyReviewSettings(true, d.day, weeklyReviewTime)}
                        className={`py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                          isSel
                            ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-900 shadow-xs font-bold'
                            : 'bg-white dark:bg-[#1e1e1e] border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-[#2a2a2a]'
                        }`}
                      >
                        {d.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Выбор времени */}
              <div className="max-w-xs">
                <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-400 mb-1.5">
                  {t.reminderTimeLabel}
                </label>
                <CustomTimePicker
                  value={weeklyReviewTime}
                  onChange={(newTime) => handleUpdateWeeklyReviewSettings(true, weeklyReviewDay, newTime || '17:00')}
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Секция: Резервное копирование и перенос данных */}
      <div className="bg-white dark:bg-[#1f1f1f] border border-zinc-200 dark:border-zinc-800 rounded-3xl p-6 shadow-xs space-y-4">
        <div>
          <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 flex items-center space-x-2">
            <Database className="w-4 h-4 text-emerald-500" />
            <span>{t.dataManagementSection}</span>
          </h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
            {t.dataManagementSubtitle}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
          {/* Экспорт */}
          <div className="p-4 rounded-2xl bg-zinc-50 dark:bg-zinc-850/50 border border-zinc-200/80 dark:border-zinc-800 flex flex-col justify-between space-y-3">
            <div>
              <div className="flex items-center space-x-2 text-xs font-bold text-zinc-900 dark:text-zinc-100">
                <FileDown className="w-4 h-4 text-sky-500" />
                <span>{t.exportDataBtn}</span>
              </div>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
                {t.exportDataDesc}
              </p>
            </div>
            <button
              type="button"
              onClick={handleExportData}
              disabled={exporting}
              className="w-full flex items-center justify-center space-x-2 px-4 py-2.5 rounded-xl bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 text-xs font-bold hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-all cursor-pointer shadow-xs disabled:opacity-50"
            >
              {exporting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>{t.exportDataBtn}</span>
            </button>
          </div>

          {/* Импорт */}
          <div className="p-4 rounded-2xl bg-zinc-50 dark:bg-zinc-850/50 border border-zinc-200/80 dark:border-zinc-800 flex flex-col justify-between space-y-3">
            <div>
              <div className="flex items-center space-x-2 text-xs font-bold text-zinc-900 dark:text-zinc-100">
                <FileUp className="w-4 h-4 text-amber-500" />
                <span>{t.importDataBtn}</span>
              </div>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
                {t.importDataDesc}
              </p>
            </div>
            <button
              type="button"
              onClick={handleImportData}
              disabled={importing}
              className="w-full flex items-center justify-center space-x-2 px-4 py-2.5 rounded-xl bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 text-xs font-bold hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-all cursor-pointer shadow-xs disabled:opacity-50"
            >
              {importing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Upload className="w-3.5 h-3.5" />
              )}
              <span>{t.importDataBtn}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Секция: Хранилище изображений заметок */}
      <div className="bg-white dark:bg-[#1f1f1f] border border-zinc-200 dark:border-zinc-800 rounded-3xl p-6 shadow-xs space-y-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 flex items-center space-x-2">
              <HardDrive className="w-4 h-4 text-violet-500" />
              <span>{t.storageSection}</span>
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              {t.storageSubtitle}
            </p>
          </div>

          <button
            type="button"
            onClick={handleClearAttachmentCache}
            disabled={clearingCache || !storageStats || storageStats.cacheBytes === 0}
            className="flex items-center space-x-2 px-4 py-2 rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-[#262626] hover:bg-zinc-100 dark:hover:bg-[#303030] text-zinc-800 dark:text-zinc-200 text-xs font-bold transition-all cursor-pointer shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {clearingCache ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Trash2 className="w-3.5 h-3.5 text-zinc-500" />
            )}
            <span>{t.storageClearCacheBtn}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
          <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-850/50 border border-zinc-200/80 dark:border-zinc-800">
            <div className="text-[11px] text-zinc-500 dark:text-zinc-400">{t.storageImagesCount}</div>
            <div className="text-base font-bold text-zinc-900 dark:text-zinc-100 mt-0.5">
              {storageStats ? storageStats.imagesCount : '—'}
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-850/50 border border-zinc-200/80 dark:border-zinc-800">
            <div className="text-[11px] text-zinc-500 dark:text-zinc-400">{t.storageImagesSize}</div>
            <div className="text-base font-bold text-zinc-900 dark:text-zinc-100 mt-0.5">
              {storageStats ? formatBytes(storageStats.imagesBytes, language) : '—'}
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-850/50 border border-zinc-200/80 dark:border-zinc-800">
            <div className="text-[11px] text-zinc-500 dark:text-zinc-400">{t.storageCacheSize}</div>
            <div className="text-base font-bold text-zinc-900 dark:text-zinc-100 mt-0.5">
              {storageStats ? formatBytes(storageStats.cacheBytes, language) : '—'}
            </div>
          </div>
        </div>

        {storageStats?.isLargeStorage && (
          <div className="flex items-start space-x-2.5 p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 text-xs text-amber-800 dark:text-amber-300">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
            <span>{t.storageLargeWarning}</span>
          </div>
        )}
      </div>

      {/* Секция: Обновления с GitHub */}
      <div 
        ref={updatesSectionRef}
        id="settings-updates-section"
        className={`bg-white dark:bg-[#1f1f1f] border rounded-3xl p-6 shadow-xs space-y-4 transition-all duration-500 ${
          highlightUpdates
            ? 'border-sky-500 ring-4 ring-sky-400/40 dark:ring-sky-500/40 shadow-lg shadow-sky-500/10 scale-[1.01]'
            : 'border-zinc-200 dark:border-zinc-800'
        }`}
      >
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 flex items-center space-x-2">
              <RefreshCw className="w-4 h-4 text-sky-500" />
              <span>{t.updatesSection}</span>
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              {t.updatesSubtitle}
            </p>
          </div>

          <button
            type="button"
            onClick={() => (onCheckUpdate ? onCheckUpdate(true) : handleInternalCheckUpdate(true))}
            disabled={isChecking || isDownloading}
            className="flex items-center space-x-2 px-4 py-2 rounded-2xl bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 text-xs font-bold hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-all cursor-pointer shadow-xs disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isChecking ? 'animate-spin' : ''}`} />
            <span>{isChecking ? t.updatesChecking : t.updatesCheckBtn}</span>
          </button>
        </div>

        {currentUpdateInfo?.checked && (
          <div className="pt-2">
            {currentUpdateInfo.hasUpdate ? (
              <div className="p-5 rounded-2xl bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 space-y-4">
                <div className="flex items-start justify-between">
                  <div className="flex items-start space-x-3">
                    <AlertCircle className="w-5 h-5 text-sky-500 shrink-0 mt-0.5" />
                    <div>
                      <h4 className="text-sm font-bold text-sky-950 dark:text-sky-200">
                        {isEn ? 'Update available:' : 'Доступно обновление:'} {currentUpdateInfo.releaseName || currentUpdateInfo.latestVersion}
                      </h4>
                      <p className="text-xs text-sky-800 dark:text-sky-300 mt-0.5">
                        {isEn ? 'Current version:' : 'Текущая версия:'} {currentUpdateInfo.currentVersion} • {isEn ? 'New version:' : 'Новая версия:'} {currentUpdateInfo.latestVersion}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleOpenReleaseUrl(currentUpdateInfo.releaseUrl)}
                    className="text-[11px] text-sky-700 dark:text-sky-400 hover:underline flex items-center space-x-1 shrink-0"
                    title={isEn ? 'Open release page on GitHub' : 'Открыть страницу релиза на GitHub'}
                  >
                    <span>{t.updatesReleasePage}</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                </div>

                {/* Скачивание и установка */}
                <div className="pt-2 border-t border-sky-200/60 dark:border-sky-800/60">
                  {downloadedPath ? (
                    <div className="flex items-center justify-between">
                      <div className="flex items-center space-x-2 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                        <Check className="w-4 h-4" />
                        <span>{t.updatesReadyToInstall}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => (onInstallUpdate ? onInstallUpdate() : handleInternalInstallAndRestart())}
                        className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-all shadow-sm cursor-pointer active:scale-95"
                      >
                        {t.updatesInstallAndRestart}
                      </button>
                    </div>
                  ) : isDownloading ? (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs text-sky-900 dark:text-sky-200 font-semibold">
                        <span className="flex items-center space-x-2">
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-600" />
                          <span>{t.updatesDownloading}</span>
                        </span>
                        <span>{downloadPercent}%</span>
                      </div>
                      <div className="w-full bg-sky-200 dark:bg-sky-900 h-2 rounded-full overflow-hidden">
                        <div
                          className="bg-sky-600 h-full transition-all duration-200 rounded-full"
                          style={{ width: `${downloadPercent}%` }}
                        />
                      </div>
                    </div>
                  ) : currentUpdateInfo.downloadUrl ? (
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-sky-800 dark:text-sky-300">
                        {isEn ? 'File:' : 'Файл:'} {currentUpdateInfo.fileName || 'Arspective GTD Setup.exe'}
                      </span>
                      <button
                        type="button"
                        onClick={() => (onStartDownloadUpdate ? onStartDownloadUpdate() : handleInternalStartDownload())}
                        className="flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold transition-all shadow-sm cursor-pointer active:scale-95"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>{t.updatesDownloadToApp}</span>
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-sky-800 dark:text-sky-300">
                        {t.updatesDirectFileNotFound}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleOpenReleaseUrl(currentUpdateInfo.releaseUrl)}
                        className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold transition-all shadow-xs cursor-pointer"
                      >
                        <span>{t.updatesDownloadManual}</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ) : currentUpdateInfo.error ? (
              <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 flex items-center space-x-2.5 text-xs text-rose-800 dark:text-rose-300">
                <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
                <span>{t.updatesCheckError}: {currentUpdateInfo.error}</span>
              </div>
            ) : (
              <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 flex items-center space-x-2.5 text-xs text-emerald-800 dark:text-emerald-300">
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>{t.updatesLatestInstalled} ({currentUpdateInfo.currentVersion}).</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Секция: О приложении */}
      <div className="bg-white dark:bg-[#1f1f1f] border border-zinc-200 dark:border-zinc-800 rounded-3xl p-6 shadow-xs space-y-2 text-xs text-zinc-500 dark:text-zinc-400">
        <div className="flex items-center space-x-2 text-zinc-800 dark:text-zinc-200 font-bold mb-1">
          <Info className="w-4 h-4" />
          <span>{t.aboutSection}</span>
        </div>
        <div className="flex items-center justify-between py-1 border-b border-zinc-100 dark:border-zinc-800">
          <span>{t.aboutVersion}</span>
          <span className="font-mono font-semibold text-zinc-800 dark:text-zinc-200">{appVersion}</span>
        </div>
        <div className="flex items-center justify-between py-1">
          <span>{t.aboutDeveloper}</span>
          <span className="font-semibold text-zinc-800 dark:text-zinc-200">Arspective</span>
        </div>
      </div>
    </div>
  );
};
