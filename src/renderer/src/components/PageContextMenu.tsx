import React, { useEffect, useRef } from 'react';
import { ExternalLink, FolderInput, Trash2, FileText } from 'lucide-react';
import { Language, translations } from '../i18n/translations';

export interface PageContextMenuProps {
  x: number;
  y: number;
  pageId: string;
  pageTitle?: string;
  isOpen: boolean;
  onClose: () => void;
  onOpenPage: (pageId: string) => void;
  onMovePage: (pageId: string) => void;
  onDeletePage: (pageId: string) => void;
  language?: Language;
}

export const PageContextMenu: React.FC<PageContextMenuProps> = ({
  x,
  y,
  pageId,
  pageTitle,
  isOpen,
  onClose,
  onOpenPage,
  onMovePage,
  onDeletePage,
  language = 'ru',
}) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const t = translations[language] || translations.ru;

  useEffect(() => {
    if (!isOpen) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  // Viewport clamping
  const menuWidth = 200;
  const menuHeight = 150;
  const clampedX = Math.min(x, window.innerWidth - menuWidth - 10);
  const clampedY = Math.min(y, window.innerHeight - menuHeight - 10);

  return (
    <div
      ref={menuRef}
      style={{ left: `${Math.max(10, clampedX)}px`, top: `${Math.max(10, clampedY)}px` }}
      className="fixed z-[100] w-52 bg-white dark:bg-[#1f1f1f] border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-2xl p-1.5 space-y-1 animate-fadeIn select-none backdrop-blur-md"
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      {pageTitle && (
        <div className="px-3 py-1.5 border-b border-zinc-100 dark:border-zinc-800/80 mb-1 flex items-center space-x-2">
          <FileText className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 shrink-0" />
          <span className="text-xs font-bold text-zinc-700 dark:text-zinc-300 truncate">
            {pageTitle}
          </span>
        </div>
      )}

      <button
        type="button"
        onClick={() => {
          onClose();
          onOpenPage(pageId);
        }}
        className="w-full flex items-center space-x-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-[#252528] transition-colors cursor-pointer text-left"
      >
        <ExternalLink className="w-4 h-4 text-zinc-600 dark:text-zinc-400 shrink-0" />
        <span>{t.pagesOpenPage}</span>
      </button>

      <button
        type="button"
        onClick={() => {
          onClose();
          onMovePage(pageId);
        }}
        className="w-full flex items-center space-x-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-[#282828] transition-colors cursor-pointer text-left"
      >
        <FolderInput className="w-4 h-4 text-zinc-500 dark:text-zinc-400 shrink-0" />
        <span>{t.pagesMovePage}</span>
      </button>

      <div className="border-t border-zinc-100 dark:border-zinc-800/80 my-1" />

      <button
        type="button"
        onClick={() => {
          onClose();
          onDeletePage(pageId);
        }}
        className="w-full flex items-center space-x-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors cursor-pointer text-left"
      >
        <Trash2 className="w-4 h-4 text-red-500 shrink-0" />
        <span>{t.pagesDeletePage}</span>
      </button>
    </div>
  );
};
