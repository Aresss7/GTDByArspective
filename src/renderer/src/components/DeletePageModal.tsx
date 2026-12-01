import React from 'react';
import { AlertTriangle, Trash2, ArrowUpRight, X } from 'lucide-react';
import { Task } from '@shared/types';
import { Language, translations } from '../i18n/translations';
import { ModalPortal } from './ModalPortal';

interface DeletePageModalProps {
  page: Task;
  childCount: number;
  isOpen: boolean;
  onClose: () => void;
  onDeleteHierarchy: () => Promise<void>;
  onDeletePromoteChildren: () => Promise<void>;
  language?: Language;
}

export const DeletePageModal: React.FC<DeletePageModalProps> = ({
  page,
  childCount,
  isOpen,
  onClose,
  onDeleteHierarchy,
  onDeletePromoteChildren,
  language = 'ru',
}) => {
  const t = translations[language] || translations.ru;

  if (!isOpen) return null;

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 !m-0 z-[120] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-fadeIn select-none"
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        onClick={onClose}
      >
      <div
        className="w-full max-w-md bg-white dark:bg-[#1f1f1f] border border-zinc-200 dark:border-zinc-800 rounded-3xl p-6 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-1">
          <div className="flex items-center space-x-2.5">
            <div className="p-2.5 rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-100">
                {t.pagesDeleteTitle}
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 font-medium truncate max-w-xs">
                {page.title}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Description */}
        <p className="text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed">
          {t.pagesDeleteConfirmDesc}
        </p>

        {/* Choices */}
        <div className="space-y-2.5 pt-1">
          {/* Option 1: Promote children */}
          <button
            type="button"
            onClick={async () => {
              await onDeletePromoteChildren();
              onClose();
            }}
            className="w-full group p-3.5 rounded-2xl border border-zinc-200 dark:border-zinc-800 hover:border-zinc-400 dark:hover:border-zinc-600 bg-zinc-50/70 hover:bg-zinc-100 dark:bg-[#191919] dark:hover:bg-zinc-800 text-left transition-all cursor-pointer shadow-xs"
          >
            <div className="flex items-start space-x-3">
              <div className="p-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 shrink-0 group-hover:scale-105 transition-transform">
                <ArrowUpRight className="w-4 h-4" />
              </div>
              <div className="space-y-0.5">
                <div className="text-xs font-bold text-zinc-900 dark:text-zinc-100 group-hover:text-zinc-900 dark:group-hover:text-white transition-colors">
                  {t.pagesDeletePromote}
                </div>
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-normal">
                  {t.pagesDeletePromoteDesc} ({childCount})
                </div>
              </div>
            </div>
          </button>

          {/* Option 2: Delete hierarchy */}
          <button
            type="button"
            onClick={async () => {
              await onDeleteHierarchy();
              onClose();
            }}
            className="w-full group p-3.5 rounded-2xl border border-red-200/80 dark:border-red-900/40 hover:border-red-400 bg-red-50/30 hover:bg-red-50/60 dark:bg-red-950/10 dark:hover:bg-red-950/20 text-left transition-all cursor-pointer shadow-xs"
          >
            <div className="flex items-start space-x-3">
              <div className="p-2 rounded-xl bg-red-100 dark:bg-red-950/60 text-red-600 dark:text-red-400 shrink-0 group-hover:scale-105 transition-transform">
                <Trash2 className="w-4 h-4" />
              </div>
              <div className="space-y-0.5">
                <div className="text-xs font-bold text-red-600 dark:text-red-400">
                  {t.pagesDeleteHierarchy}
                </div>
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-normal">
                  {t.pagesDeleteHierarchyDesc}
                </div>
              </div>
            </div>
          </button>
        </div>

        {/* Cancel button */}
        <div className="flex justify-end pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            {t.cancel}
          </button>
        </div>
      </div>
    </div>
    </ModalPortal>
  );
};
