import React, { useState, useMemo } from 'react';
import { FolderInput, FileText, ChevronRight, Check, X, Search, CornerDownRight } from 'lucide-react';
import { Task } from '@shared/types';
import { Language, translations } from '../i18n/translations';
import { ModalPortal } from './ModalPortal';

interface MovePageModalProps {
  page: Task;
  allPages: Task[];
  isOpen: boolean;
  onClose: () => void;
  onMove: (pageId: string, newParentId: string | null) => Promise<void>;
  rootContainerId?: string | null;
  rootContainerLabel?: string;
  language?: Language;
}

export const MovePageModal: React.FC<MovePageModalProps> = ({
  page,
  allPages,
  isOpen,
  onClose,
  onMove,
  rootContainerId = null,
  rootContainerLabel,
  language = 'ru',
}) => {
  const t = translations[language] || translations.ru;
  const isEn = language === 'en';

  // Find all recursive descendants of the page to prevent circular nesting
  const invalidTargetIds = useMemo(() => {
    const invalid = new Set<string>([page.id]);
    const queue = [page.id];
    while (queue.length > 0) {
      const currentId = queue.shift()!;
      for (const p of allPages) {
        if (p.parent_id === currentId && !invalid.has(p.id)) {
          invalid.add(p.id);
          queue.push(p.id);
        }
      }
    }
    return invalid;
  }, [page.id, allPages]);

  // Initial selection is current parent
  const [selectedParentId, setSelectedParentId] = useState<string | null>(page.parent_id || null);
  const [searchQuery, setSearchQuery] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Group pages by parent_id for hierarchical tree
  const treeMap = useMemo(() => {
    const map = new Map<string | null, Task[]>();
    for (const p of allPages) {
      const pId = p.parent_id || null;
      if (!map.has(pId)) {
        map.set(pId, []);
      }
      map.get(pId)!.push(p);
    }
    return map;
  }, [allPages]);

  if (!isOpen) return null;

  const handleConfirm = async () => {
    if (selectedParentId === (page.parent_id || null)) {
      onClose();
      return;
    }
    setIsSubmitting(true);
    try {
      await onMove(page.id, selectedParentId);
      onClose();
    } catch (e) {
      console.error('Failed to move page:', e);
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderPageItem = (p: Task, level: number = 0) => {
    const isInvalid = invalidTargetIds.has(p.id);
    const isCurrent = p.id === (page.parent_id || null);
    const isSelected = selectedParentId === p.id;
    const children = treeMap.get(p.id) || [];

    // Filter by search query if present
    const q = searchQuery.toLowerCase().trim();
    if (q && !p.title.toLowerCase().includes(q) && !children.some(c => c.title.toLowerCase().includes(q))) {
      return null;
    }

    return (
      <div key={p.id} className="space-y-1">
        <button
          type="button"
          disabled={isInvalid}
          onClick={() => !isInvalid && setSelectedParentId(p.id)}
          style={{ paddingLeft: `${Math.max(12, level * 20 + 12)}px` }}
          className={`w-full flex items-center justify-between py-2 pr-3 rounded-xl text-left text-xs transition-colors cursor-pointer ${
            isInvalid
              ? 'opacity-40 cursor-not-allowed text-zinc-400 bg-zinc-50/50 dark:bg-zinc-900/30'
              : isSelected
              ? 'bg-zinc-200 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 font-bold border border-zinc-300 dark:border-zinc-700 shadow-2xs'
              : 'hover:bg-zinc-100 dark:hover:bg-[#252525] text-zinc-700 dark:text-zinc-300 font-medium'
          }`}
          title={isInvalid ? t.pagesCannotMoveInsideSelf : undefined}
        >
          <div className="flex items-center space-x-2 min-w-0 pr-2">
            {level > 0 && <CornerDownRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" />}
            <FileText className={`w-3.5 h-3.5 shrink-0 ${isSelected ? 'text-zinc-900 dark:text-zinc-100' : 'text-zinc-400'}`} />
            <span className="truncate">{p.title || (isEn ? 'Untitled page' : 'Без названия')}</span>
            {isCurrent && (
              <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-zinc-300/80 dark:bg-zinc-700 text-zinc-800 dark:text-zinc-200 font-medium shrink-0">
                {t.pagesCurrentParent}
              </span>
            )}
          </div>
          {isSelected && <Check className="w-4 h-4 text-zinc-900 dark:text-zinc-100 shrink-0" />}
        </button>

        {children.length > 0 && (
          <div className="space-y-1">
            {children.map((child) => renderPageItem(child, level + 1))}
          </div>
        )}
      </div>
    );
  };

  const rootTargetId = rootContainerId || null;
  const rootPages = treeMap.get(rootTargetId) || [];

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 !m-0 z-[120] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-fadeIn select-none"
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        onClick={onClose}
      >
      <div
        className="w-full max-w-lg bg-white dark:bg-[#1f1f1f] border border-zinc-200 dark:border-zinc-800 rounded-3xl p-6 shadow-2xl space-y-4 max-h-[85vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-2 border-b border-zinc-100 dark:border-zinc-800 shrink-0">
          <div className="flex items-center space-x-2.5">
            <div className="p-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300">
              <FolderInput className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-100">
                {t.pagesMoveTitle}
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate max-w-xs">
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

        {/* Search */}
        <div className="relative shrink-0">
          <Search className="w-3.5 h-3.5 absolute left-3 top-3 text-zinc-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={isEn ? 'Filter pages...' : 'Фильтр страниц...'}
            className="w-full pl-9 pr-4 py-2 rounded-xl bg-zinc-50 dark:bg-[#161616] border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-zinc-400 dark:focus:border-zinc-600"
          />
        </div>

        {/* Tree Container */}
        <div className="flex-1 overflow-y-auto space-y-1.5 pr-1 min-h-[220px]">
          {/* Top level destination */}
          <button
            type="button"
            onClick={() => setSelectedParentId(rootTargetId)}
            className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-left text-xs transition-colors cursor-pointer ${
              selectedParentId === rootTargetId
                ? 'bg-zinc-200 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 font-bold border border-zinc-300 dark:border-zinc-700 shadow-2xs'
                : 'hover:bg-zinc-100 dark:hover:bg-[#252525] text-zinc-700 dark:text-zinc-300 font-medium'
            }`}
          >
            <div className="flex items-center space-x-2">
              <span className="text-base">📁</span>
              <span>{rootContainerLabel || t.pagesTopLevel}</span>
              {(page.parent_id || null) === rootTargetId && (
                <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-zinc-300/80 dark:bg-zinc-700 text-zinc-800 dark:text-zinc-200 font-medium">
                  {t.pagesCurrentLocation}
                </span>
              )}
            </div>
            {selectedParentId === rootTargetId && <Check className="w-4 h-4 text-zinc-900 dark:text-zinc-100 shrink-0" />}
          </button>

          <div className="pt-1 border-t border-zinc-100 dark:border-zinc-800/80">
            {rootPages.map((rootPage) => renderPageItem(rootPage, 0))}
          </div>
        </div>

        {/* Actions */}
        <div className="flex items-center justify-end space-x-2 pt-3 border-t border-zinc-100 dark:border-zinc-800 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            {t.cancel}
          </button>
          <button
            type="button"
            disabled={isSubmitting || selectedParentId === (page.parent_id || null)}
            onClick={handleConfirm}
            className="px-5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 disabled:cursor-not-allowed text-white dark:bg-white dark:hover:bg-zinc-100 dark:text-zinc-900 text-xs font-bold shadow-xs transition-all cursor-pointer"
          >
            {t.pagesMoveConfirm}
          </button>
        </div>
      </div>
    </div>
    </ModalPortal>
  );
};
