import React from 'react';
import { FileText, ChevronRight } from 'lucide-react';
import { Task } from '@shared/types';
import { Language, translations } from '../i18n/translations';

export interface ChildPagesBlockProps {
  pages: Task[];
  onOpenPage: (pageId: string) => void;
  onCreatePage: () => void;
  onPageContextMenu: (e: React.MouseEvent, page: Task) => void;
  language?: Language;
  compact?: boolean;
}

export const ChildPagesBlock: React.FC<ChildPagesBlockProps> = ({
  pages,
  onOpenPage,
  onCreatePage,
  onPageContextMenu,
  language = 'ru',
  compact = false,
}) => {
  const t = translations[language] || translations.ru;

  return (
    <div
      className={
        compact
          ? 'pt-2 border-t border-zinc-200/80 dark:border-zinc-800/80 space-y-2'
          : 'mt-8 pt-6 border-t border-zinc-200/80 dark:border-zinc-800/80 space-y-3'
      }
    >
      {/* Block Header */}
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center space-x-2 text-xs font-bold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider">
          <FileText className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
          <span>
            {t.pagesBlockTitle} ({pages.length})
          </span>
        </div>

        {/* Create new page button with note icon as required by spec */}
        <button
          type="button"
          onClick={onCreatePage}
          className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-700 text-xs font-semibold transition-all cursor-pointer shadow-xs active:scale-98"
          title={t.pagesNewPageBtn}
        >
          <FileText className="w-3.5 h-3.5 text-zinc-600 dark:text-zinc-300" />
          <span>{t.pagesNewPageBtn}</span>
        </button>
      </div>

      {/* Pages List */}
      {pages.length === 0 ? (
        <div className="px-4 py-6 rounded-2xl bg-zinc-50/50 dark:bg-[#181818]/50 border border-dashed border-zinc-200 dark:border-zinc-800 text-center">
          <p className="text-xs text-zinc-400 dark:text-zinc-500 font-medium">
            {t.pagesNoChildPages}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
          {pages.map((page) => (
            <div
              key={page.id}
              onClick={(e) => {
                if (e.button !== 0) return;
                onOpenPage(page.id);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onPageContextMenu(e, page);
              }}
              className="group flex items-center justify-between p-3 rounded-2xl bg-zinc-50 hover:bg-white dark:bg-[#181818] dark:hover:bg-[#222222] border border-zinc-200/80 hover:border-zinc-300 dark:border-zinc-800 dark:hover:border-zinc-700 transition-all cursor-pointer shadow-xs hover:shadow-md select-none"
              title={page.title}
            >
              <div className="flex items-center space-x-2.5 min-w-0 pr-2">
                <div className="w-7 h-7 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                  <FileText className="w-3.5 h-3.5" />
                </div>
                <span className="text-xs font-bold text-zinc-800 dark:text-zinc-200 truncate group-hover:text-zinc-900 dark:group-hover:text-white transition-colors">
                  {page.title || (language === 'en' ? 'Untitled page' : 'Без названия')}
                </span>
              </div>
              <ChevronRight className="w-4 h-4 text-zinc-400 group-hover:text-zinc-600 dark:group-hover:text-zinc-300 group-hover:translate-x-0.5 transition-all shrink-0" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
