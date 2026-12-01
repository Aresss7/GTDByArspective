import React from 'react';
import { Sparkles, Download, X, CheckCircle2, RefreshCw, Loader2, Settings, AlertCircle } from 'lucide-react';
import { Language } from '../i18n/translations';

interface UpdateBannerProps {
  version: string;
  releaseName?: string;
  isChecking?: boolean;
  isDownloading?: boolean;
  downloadPercent?: number;
  isDownloaded?: boolean;
  updateError?: string | null;
  onUpdateClick: () => void;
  onGoToSettings: () => void;
  onInstallAndRestart?: () => void;
  onDismiss: () => void;
  language?: Language;
}

export const UpdateBanner: React.FC<UpdateBannerProps> = ({
  version,
  releaseName,
  isChecking = false,
  isDownloading = false,
  downloadPercent = 0,
  isDownloaded = false,
  updateError = null,
  onUpdateClick,
  onGoToSettings,
  onInstallAndRestart,
  onDismiss,
  language = 'ru',
}) => {
  const isEn = language === 'en';

  return (
    <div
      className={`relative px-4 py-2 flex items-center justify-between text-xs select-none shadow-md shrink-0 animate-fadeIn z-40 text-white transition-colors duration-300 ${
        updateError
          ? 'bg-rose-600 dark:bg-rose-700'
          : isDownloaded
          ? 'bg-emerald-600 dark:bg-emerald-700'
          : isDownloading || isChecking
          ? 'bg-sky-700 dark:bg-sky-800'
          : 'bg-sky-600 dark:bg-sky-700'
      }`}
    >
      {/* Тонкий анимированный индикатор прогресса внизу баннера при загрузке */}
      {isDownloading && (
        <div
          className="absolute bottom-0 left-0 h-1 bg-white/70 transition-all duration-200"
          style={{ width: `${Math.max(5, downloadPercent)}%` }}
        />
      )}

      {/* Информация о версии / статусе с возможностью клика */}
      <div
        className="flex items-center space-x-2 truncate mr-3 cursor-pointer group"
        onClick={onGoToSettings}
        title={isEn ? 'Click to view update details in Settings' : 'Нажмите, чтобы открыть подробности обновления в Настройках'}
      >
        {updateError ? (
          <>
            <AlertCircle className="w-4 h-4 text-rose-200 shrink-0" />
            <span className="font-semibold truncate group-hover:underline">
              {isEn ? `Update error: ${updateError}` : `Ошибка обновления: ${updateError}`}
            </span>
          </>
        ) : isDownloaded ? (
          <>
            <CheckCircle2 className="w-4 h-4 text-emerald-200 shrink-0" />
            <span className="font-semibold truncate group-hover:underline">
              {isEn ? `Update ${version} ready to install!` : `Обновление ${version} готово к установке!`}
            </span>
          </>
        ) : isChecking ? (
          <>
            <Loader2 className="w-4 h-4 text-sky-200 animate-spin shrink-0" />
            <span className="font-semibold truncate group-hover:underline">
              {isEn ? 'Checking for updates...' : 'Проверка обновлений...'}
            </span>
          </>
        ) : isDownloading ? (
          <>
            <Loader2 className="w-4 h-4 text-sky-200 animate-spin shrink-0" />
            <span className="font-semibold truncate group-hover:underline">
              {isEn ? `Downloading update (${version})... ${downloadPercent}%` : `Скачивание обновления (${version})... ${downloadPercent}%`}
            </span>
          </>
        ) : (
          <>
            <Sparkles className="w-4 h-4 text-sky-200 shrink-0" />
            <span className="font-semibold truncate group-hover:underline">
              {isEn ? `New version ${version} available!` : `Доступна новая версия ${version}!`}
            </span>
            {releaseName && (
              <span className="hidden sm:inline text-sky-100 truncate opacity-90">
                ({releaseName})
              </span>
            )}
          </>
        )}
      </div>

      {/* Кнопки действий */}
      <div className="flex items-center space-x-2 shrink-0">
        {updateError ? (
          <>
            <button
              type="button"
              onClick={onUpdateClick}
              disabled={isChecking || isDownloading}
              className="px-3 py-1 bg-white text-rose-700 rounded-lg font-bold hover:bg-rose-50 active:scale-95 transition-all shadow-xs cursor-pointer flex items-center space-x-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{isEn ? 'Retry' : 'Повторить'}</span>
            </button>
            <button
              type="button"
              onClick={onGoToSettings}
              className="px-2.5 py-1 bg-white/20 hover:bg-white/30 text-white rounded-lg font-medium transition-colors cursor-pointer flex items-center space-x-1"
              title={isEn ? 'Open Settings' : 'Перейти в настройки'}
            >
              <Settings className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{isEn ? 'Settings' : 'В настройки'}</span>
            </button>
          </>
        ) : isDownloaded ? (
          <>
            {onInstallAndRestart && (
              <button
                type="button"
                onClick={onInstallAndRestart}
                className="px-3 py-1 bg-white text-emerald-800 rounded-lg font-bold hover:bg-emerald-50 active:scale-95 transition-all shadow-xs cursor-pointer flex items-center space-x-1.5 animate-pulse"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{isEn ? 'Install & Restart' : 'Установить и перезапустить'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onGoToSettings}
              className="px-2.5 py-1 bg-white/20 hover:bg-white/30 text-white rounded-lg font-medium transition-colors cursor-pointer flex items-center space-x-1"
              title={isEn ? 'Open Settings' : 'Перейти в настройки'}
            >
              <Settings className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{isEn ? 'Settings' : 'В настройки'}</span>
            </button>
          </>
        ) : isChecking ? (
          <button
            type="button"
            disabled
            className="px-3 py-1 bg-white/20 text-white rounded-lg font-bold text-[11px] flex items-center space-x-1.5 cursor-wait"
          >
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>{isEn ? 'Checking...' : 'Проверка...'}</span>
          </button>
        ) : isDownloading ? (
          <button
            type="button"
            onClick={onGoToSettings}
            className="px-2.5 py-1 bg-white/20 hover:bg-white/30 text-white rounded-lg font-bold text-[11px] flex items-center space-x-1.5 cursor-pointer transition-colors"
            title={isEn ? 'View download progress in Settings' : 'Смотреть загрузку в Настройках'}
          >
            <span>{downloadPercent}%</span>
            <span className="opacity-75">•</span>
            <span>{isEn ? 'Settings' : 'В настройки'}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onUpdateClick}
            className="px-3 py-1 bg-white text-sky-800 rounded-lg font-bold hover:bg-sky-50 active:scale-95 transition-all shadow-xs cursor-pointer flex items-center space-x-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{isEn ? 'Update' : 'Обновить'}</span>
          </button>
        )}

        <button
          type="button"
          onClick={onDismiss}
          className="p-1 rounded-lg hover:bg-white/20 text-white/80 hover:text-white transition-colors cursor-pointer"
          title={isEn ? 'Dismiss notification' : 'Скрыть уведомление'}
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
