import React, { useState, useMemo, useEffect, useRef } from 'react';
import { FileText, X, Search, Link2, Folder } from 'lucide-react';
import { Task, Project } from '@shared/types';
import { matchesSearch } from '@shared/searchEngine';
import { Language } from '../i18n/translations';
import { getNoteSubtreeIds } from '../utils/projectMaterials';
import { ModalPortal } from './ModalPortal';

interface AttachNoteModalProps {
  isOpen: boolean;
  containerId: string;
  allNotes: Task[];
  projects: Project[];
  onClose: () => void;
  onAttach: (note: Task) => Promise<void>;
  language?: Language;
}

export const AttachNoteModal: React.FC<AttachNoteModalProps> = ({
  isOpen,
  containerId,
  allNotes,
  onClose,
  onAttach,
  language = 'ru',
}) => {
  const isEn = language === 'en';
  const [searchQuery, setSearchQuery] = useState('');
  const [attachingId, setAttachingId] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setSearchQuery('');
      setAttachingId(null);
      setTimeout(() => searchInputRef.current?.focus(), 50);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const containerSubtreeIds = useMemo(
    () => new Set(getNoteSubtreeIds(containerId, allNotes)),
    [containerId, allNotes]
  );

  // Заметки, которые можно перенести в контейнер: не являются контейнерами и ещё не находятся внутри этого контейнера
  const availableNotes = useMemo(() => {
    const q = searchQuery.trim();
    const candidates = allNotes.filter((n) => {
      if (n.destination !== 'notes' || n.status !== 'active' || n.deleted_at) return false;
      if (n.is_container) return false;
      if (containerSubtreeIds.has(n.id)) return false;
      if (!q && n.parent_id) return false;
      return true;
    });

    const filtered = q ? candidates.filter((n) => matchesSearch(n, q)) : candidates;

    return [...filtered].sort((a, b) => {
      const aTime = new Date(a.updated_at || a.created_at).getTime();
      const bTime = new Date(b.updated_at || b.created_at).getTime();
      return bTime - aTime;
    });
  }, [allNotes, containerSubtreeIds, searchQuery]);

  if (!isOpen) return null;

  const handleSelect = async (note: Task) => {
    if (attachingId) return;
    setAttachingId(note.id);
    try {
      await onAttach(note);
      onClose();
    } finally {
      setAttachingId(null);
    }
  };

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
        <div className="flex items-center justify-between pb-2 border-b border-zinc-100 dark:border-zinc-800 shrink-0">
          <div className="flex items-center space-x-2.5">
            <div className="p-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300">
              <Link2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-100">
                {isEn ? 'Move note into Materials' : 'Прикрепить заметку в материалы'}
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {isEn
                  ? 'Select a note from Notes to move into this Materials container'
                  : 'Выберите заметку, чтобы переместить её внутрь корневого контейнера «Материалы»'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="relative shrink-0">
          <Search className="w-3.5 h-3.5 absolute left-3.5 top-3 text-zinc-400" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={isEn ? 'Search notes...' : 'Поиск по заметкам...'}
            className="w-full pl-9 pr-4 py-2 rounded-xl bg-zinc-50 dark:bg-[#161616] border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-zinc-400 dark:focus:border-zinc-600"
          />
        </div>

        <div className="flex-1 overflow-y-auto space-y-1.5 pr-1 min-h-[200px]">
          {availableNotes.length === 0 ? (
            <div className="h-44 flex flex-col items-center justify-center text-center p-6 border border-dashed border-zinc-200 dark:border-zinc-800 rounded-2xl">
              <FileText className="w-7 h-7 text-zinc-300 dark:text-zinc-600 mb-2" />
              <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                {searchQuery
                  ? isEn
                    ? 'No matching notes found'
                    : 'Подходящих заметок не найдено'
                  : isEn
                  ? 'No available notes to attach'
                  : 'Нет доступных заметок для прикрепления'}
              </p>
            </div>
          ) : (
            availableNotes.map((note) => {
              const parentNote = note.parent_id
                ? allNotes.find((p) => p.id === note.parent_id)
                : null;

              return (
                <button
                  key={note.id}
                  type="button"
                  disabled={Boolean(attachingId)}
                  onClick={() => handleSelect(note)}
                  className="w-full flex items-center justify-between p-3 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/60 hover:bg-zinc-100 dark:bg-[#181818] dark:hover:bg-[#252525] hover:border-zinc-300 dark:hover:border-zinc-700 text-left transition-all cursor-pointer group"
                >
                  <div className="flex items-start space-x-2.5 min-w-0 pr-3">
                    <div className="w-7 h-7 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 flex items-center justify-center shrink-0 mt-0.5">
                      <FileText className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center space-x-1.5 flex-wrap gap-y-1">
                        <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100 truncate max-w-[240px]">
                          {note.title}
                        </span>
                        {parentNote && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-zinc-200/70 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 flex items-center space-x-1">
                            <Folder className="w-2.5 h-2.5" />
                            <span className="truncate max-w-[100px]">{parentNote.title}</span>
                          </span>
                        )}
                      </div>
                      {note.notes && (
                        <p className="text-[11px] text-zinc-400 dark:text-zinc-500 line-clamp-1 mt-0.5">
                          {note.notes.replace(/[#*`>\[\]]/g, '').trim()}
                        </p>
                      )}
                    </div>
                  </div>
                  <span className="text-[11px] font-bold text-zinc-500 group-hover:text-zinc-900 dark:text-zinc-400 dark:group-hover:text-white shrink-0">
                    {attachingId === note.id
                      ? isEn
                        ? 'Adding...'
                        : 'Добавление...'
                      : isEn
                      ? 'Attach'
                      : 'Прикрепить'}
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-end pt-2 border-t border-zinc-100 dark:border-zinc-800 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            {isEn ? 'Close' : 'Закрыть'}
          </button>
        </div>
      </div>
    </div>
    </ModalPortal>
  );
};
