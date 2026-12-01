import React, { useState, useMemo } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FileText,
  FolderKanban,
  Plus,
  FolderInput,
  Trash2,
  Link2,
  Unlink,
  Lock,
} from 'lucide-react';
import { Task } from '@shared/types';
import { Language } from '../i18n/translations';
import { ProjectContainerVisualState } from '../utils/projectMaterials';

interface MaterialsTreeProps {
  container: Task;
  allNotes: Task[];
  visualState: ProjectContainerVisualState;
  projectTitle?: string;
  onOpenPage: (page: Task) => void;
  onCreatePageInside: (parentId: string, parentTitle?: string) => void;
  onAttachExistingNote?: () => void;
  onMovePage: (page: Task) => void;
  onDeletePage: (page: Task) => void;
  onDetachContainer?: () => void;
  onDeleteContainer?: () => void;
  onPageContextMenu?: (e: React.MouseEvent, page: Task) => void;
  language?: Language;
  showRootTitleAsMaterialsOnly?: boolean;
}

export const MaterialsTree: React.FC<MaterialsTreeProps> = ({
  container,
  allNotes,
  visualState,
  projectTitle,
  onOpenPage,
  onCreatePageInside,
  onAttachExistingNote,
  onMovePage,
  onDeletePage,
  onDetachContainer,
  onDeleteContainer,
  onPageContextMenu,
  language = 'ru',
  showRootTitleAsMaterialsOnly = false,
}) => {
  const isEn = language === 'en';
  // По умолчанию узлы развёрнуты; отслеживаем свёрнутые узлы по ID
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());

  const toggleCollapse = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Группировка активных заметок по parent_id
  const childrenMap = useMemo(() => {
    const map = new Map<string, Task[]>();
    for (const note of allNotes) {
      if (note.destination !== 'notes' || note.status !== 'active' || note.deleted_at) continue;
      if (!note.parent_id) continue;
      if (!map.has(note.parent_id)) {
        map.set(note.parent_id, []);
      }
      map.get(note.parent_id)!.push(note);
    }
    for (const [k, list] of map.entries()) {
      list.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
      map.set(k, list);
    }
    return map;
  }, [allNotes]);

  const directPages = childrenMap.get(container.id) || [];
  const isRootCollapsed = collapsedIds.has(container.id);

  // Подсчёт всех вложенных страниц внутри контейнера
  const totalPagesCount = useMemo(() => {
    let count = 0;
    const queue = [container.id];
    const visited = new Set([container.id]);
    while (queue.length > 0) {
      const curr = queue.shift()!;
      const kids = childrenMap.get(curr) || [];
      for (const kid of kids) {
        if (!visited.has(kid.id)) {
          visited.add(kid.id);
          count++;
          queue.push(kid.id);
        }
      }
    }
    return count;
  }, [container.id, childrenMap]);

  const iconWrapperClass =
    visualState === 'active'
      ? 'bg-zinc-100 dark:bg-zinc-800/90 text-[#191919] dark:text-white border-zinc-300 dark:border-zinc-700'
      : visualState === 'deleted'
      ? 'bg-rose-100/90 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-900/60'
      : 'bg-zinc-200/80 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400 border-zinc-300 dark:border-zinc-700';

  const stateBadgeText =
    visualState === 'active'
      ? isEn
        ? 'Active'
        : 'Активный'
      : visualState === 'deleted'
      ? isEn
        ? 'Deleted'
        : 'Удалённый'
      : isEn
      ? 'Completed'
      : 'Завершённый';

  const canDetach = visualState !== 'active' && Boolean(onDetachContainer);

  const renderNode = (page: Task, depth: number) => {
    const children = childrenMap.get(page.id) || [];
    const hasChildren = children.length > 0;
    const isCollapsed = collapsedIds.has(page.id);

    return (
      <div key={page.id} className="select-none">
        <div
          onClick={() => onOpenPage(page)}
          onContextMenu={(e) => {
            if (onPageContextMenu) {
              e.preventDefault();
              e.stopPropagation();
              onPageContextMenu(e, page);
            }
          }}
          style={{ paddingLeft: `${depth * 20 + 10}px` }}
          className="group flex items-center justify-between pr-2.5 py-2 rounded-xl hover:bg-zinc-100 dark:hover:bg-[#2a2a2a] transition-colors cursor-pointer"
        >
          <div className="flex items-center space-x-2 min-w-0 flex-1 pr-2">
            {hasChildren ? (
              <button
                type="button"
                onClick={(e) => toggleCollapse(page.id, e)}
                className="w-5 h-5 rounded-md flex items-center justify-center text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-100 hover:bg-zinc-200/70 dark:hover:bg-zinc-700 transition-colors shrink-0 cursor-pointer"
                title={isCollapsed ? (isEn ? 'Expand' : 'Развернуть') : (isEn ? 'Collapse' : 'Свернуть')}
              >
                {isCollapsed ? (
                  <ChevronRight className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            ) : (
              <span className="w-5 h-5 shrink-0 flex items-center justify-center">
                <span className="w-1 h-1 rounded-full bg-zinc-300 dark:bg-zinc-600" />
              </span>
            )}

            <div className="w-6 h-6 rounded-lg bg-zinc-200/60 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 flex items-center justify-center shrink-0">
              <FileText className="w-3.5 h-3.5" />
            </div>

            <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200 group-hover:text-zinc-950 dark:group-hover:text-white truncate">
              {page.title || (isEn ? 'Untitled' : 'Без названия')}
            </span>

            {hasChildren && (
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-zinc-200/70 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400 shrink-0">
                {children.length}
              </span>
            )}
          </div>

          <div className="flex items-center space-x-1 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onCreatePageInside(page.id, page.title);
              }}
              className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white hover:bg-zinc-200/80 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
              title={isEn ? 'Create subpage inside' : 'Создать вложенную страницу'}
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onMovePage(page);
              }}
              className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white hover:bg-zinc-200/80 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
              title={isEn ? 'Move page' : 'Переместить страницу'}
            >
              <FolderInput className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDeletePage(page);
              }}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
              title={isEn ? 'Move to Trash' : 'Удалить в корзину'}
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {hasChildren && !isCollapsed && (
          <div className="ml-3 border-l border-zinc-200 dark:border-zinc-800/90">
            {children.map((child) => renderNode(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  const rootTitle = showRootTitleAsMaterialsOnly
    ? isEn
      ? 'Materials'
      : 'Материалы'
    : container.title || (projectTitle ? `${projectTitle} — Материалы` : isEn ? 'Materials' : 'Материалы');

  return (
    <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-[#191919] overflow-hidden">
      {/* Строка корневой страницы-контейнера «Материалы» */}
      <div className="px-3.5 py-3 bg-zinc-100/70 dark:bg-[#1e1e1e] border-b border-zinc-200/80 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2.5">
        <div
          onClick={(e) => toggleCollapse(container.id, e)}
          className="flex items-center space-x-2.5 min-w-0 cursor-pointer select-none"
        >
          <button
            type="button"
            onClick={(e) => toggleCollapse(container.id, e)}
            className="w-6 h-6 rounded-lg flex items-center justify-center text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-200/70 dark:hover:bg-zinc-700 transition-colors shrink-0 cursor-pointer"
            title={
              isRootCollapsed
                ? isEn
                  ? 'Expand materials'
                  : 'Развернуть материалы'
                : isEn
                ? 'Collapse materials'
                : 'Свернуть материалы'
            }
          >
            {isRootCollapsed ? (
              <ChevronRight className="w-4 h-4" />
            ) : (
              <ChevronDown className="w-4 h-4" />
            )}
          </button>

          <div
            className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 ${iconWrapperClass}`}
            title={stateBadgeText}
          >
            <FolderKanban className="w-4 h-4" />
          </div>

          <div className="min-w-0">
            <div className="flex items-center space-x-2 flex-wrap gap-y-0.5">
              <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100 truncate">
                {rootTitle}
              </span>
              <span
                className="inline-flex items-center space-x-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white/80 dark:bg-[#252525] text-zinc-500 dark:text-zinc-400 border border-zinc-200 dark:border-zinc-700"
                title={
                  isEn
                    ? 'Root container: stores nested material pages'
                    : 'Корневой контейнер: хранит только иерархию страниц'
                }
              >
                <Lock className="w-2.5 h-2.5" />
                <span>{totalPagesCount}</span>
              </span>
            </div>
            {projectTitle && !showRootTitleAsMaterialsOnly && (
              <p className="text-[10px] text-zinc-500 dark:text-zinc-400 truncate">
                {stateBadgeText} • {projectTitle}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center flex-wrap gap-1.5 shrink-0">
          {canDetach && (
            <button
              type="button"
              onClick={onDetachContainer}
              className="flex items-center space-x-1.5 px-3 py-1.5 rounded-full bg-white dark:bg-[#252525] hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-700 text-[11px] font-bold transition-all cursor-pointer active:scale-95"
              title={
                isEn
                  ? 'Unlink container from project and keep all pages in Notes'
                  : 'Отвязать от проекта — станет обычной заметкой со всеми вложенными страницами'
              }
            >
              <Unlink className="w-3 h-3" />
              <span>{isEn ? 'Unlink' : 'Отвязать'}</span>
            </button>
          )}

          {onAttachExistingNote && (
            <button
              type="button"
              onClick={onAttachExistingNote}
              className="flex items-center space-x-1.5 px-3 py-1.5 rounded-full bg-white dark:bg-[#252525] hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-700 text-[11px] font-semibold transition-all cursor-pointer active:scale-95"
              title={isEn ? 'Move existing note into Materials' : 'Перенести существующую заметку в материалы'}
            >
              <Link2 className="w-3 h-3" />
              <span>{isEn ? 'Attach note' : 'Прикрепить заметку'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onCreatePageInside(container.id, rootTitle)}
            className="flex items-center space-x-1 px-3 py-1.5 rounded-full bg-zinc-900 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-zinc-900 text-[11px] font-bold shadow-2xs transition-all cursor-pointer active:scale-95"
          >
            <Plus className="w-3 h-3" />
            <span>{isEn ? 'New page' : 'Новая страница'}</span>
          </button>

          {onDeleteContainer && (
            <button
              type="button"
              disabled={totalPagesCount > 0}
              onClick={totalPagesCount === 0 ? onDeleteContainer : undefined}
              className={`p-1.5 rounded-full border transition-colors ${
                totalPagesCount === 0
                  ? 'bg-white dark:bg-[#252525] border-zinc-200 dark:border-zinc-700 text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer active:scale-95'
                  : 'bg-zinc-100 dark:bg-zinc-800/60 border-zinc-200/70 dark:border-zinc-800 text-zinc-300 dark:text-zinc-600 cursor-not-allowed'
              }`}
              title={
                totalPagesCount === 0
                  ? isEn
                    ? 'Delete empty "Materials" page'
                    : 'Удалить пустую страницу «Материалы»'
                  : isEn
                  ? 'Deletion unavailable: contains nested pages'
                  : 'Удаление недоступно: внутри есть вложенные страницы'
              }
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Иерархия страниц внутри контейнера */}
      {!isRootCollapsed && (
        <div className="p-2">
          {directPages.length === 0 ? (
            <div className="py-5 px-4 text-center space-y-1">
              <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                {isEn
                  ? 'No pages inside Materials yet'
                  : 'В контейнере «Материалы» пока нет страниц'}
              </p>
              <p className="text-[11px] text-zinc-400 dark:text-zinc-500">
                {isEn
                  ? 'Click «New page» to add video ideas, scripts, research, or links.'
                  : 'Нажмите «Новая страница», чтобы добавить идеи, сценарии, исследования или ссылки.'}
              </p>
            </div>
          ) : (
            <div className="space-y-0.5">
              {directPages.map((page) => renderNode(page, 0))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
