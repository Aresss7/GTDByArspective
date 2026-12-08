import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  FileText,
  Trash2,
  Search,
  Pin,
  LayoutGrid,
  List,
  GripVertical,
  Folder,
  FolderKanban,
  ChevronRight,
  Unlink,
  Image as ImageIcon,
} from 'lucide-react';
import { Task, Project } from '@shared/types';
import { matchesSearch } from '@shared/searchEngine';
import { formatDateDDMMYYYY } from '@shared/dateUtils';
import { ConfirmDeleteModal } from '../components/ConfirmDeleteModal';
import { PinLimitModal } from '../components/PinLimitModal';
import { NoteCardContextMenu } from '../components/NoteCardContextMenu';
import { MovePageModal } from '../components/MovePageModal';
import { DeletePageModal } from '../components/DeletePageModal';
import { NoteEditorPage } from '../components/NoteEditorPage';
import { MaterialContainerPage } from '../components/MaterialContainerPage';
import { NoteImagesGallery } from '../components/NoteImagesGallery';
import { MarkdownPreview } from '../components/MarkdownEditor';
import { Language, translations } from '../i18n/translations';
import { useToast } from '../components/ToastNotification';
import { getNextPinnedNotePosition, sortNotesForDisplay } from '../utils/noteSorting';
import { stripNoteImageTagsForCopy } from '../utils/noteImageHelpers';
import {
  isMaterialContainer,
  getContainerPagesCount,
  getProjectContainerState,
  getContainerLinkedProject,
  detachProjectMaterialContainer,
  ProjectContainerVisualState,
} from '../utils/projectMaterials';

function getContainerIconClasses(state: ProjectContainerVisualState): string {
  switch (state) {
    case 'active':
      return 'bg-zinc-100 dark:bg-zinc-800/90 text-[#191919] dark:text-white border-zinc-300 dark:border-zinc-700';
    case 'completed':
      return 'bg-zinc-100 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400 border-zinc-200 dark:border-zinc-700';
    case 'deleted':
      return 'bg-rose-50 dark:bg-rose-950/40 text-rose-500 dark:text-rose-400 border-rose-200 dark:border-rose-800/60';
  }
}

function getContainerStateLabel(state: ProjectContainerVisualState, isEn: boolean): string {
  switch (state) {
    case 'active':
      return isEn ? 'Active' : 'Активный';
    case 'completed':
      return isEn ? 'Completed' : 'Завершённый';
    case 'deleted':
      return isEn ? 'Deleted' : 'Удалённый';
  }
}

interface NotesViewProps {
  tasks: Task[];
  projects?: Project[];
  trashProjects?: Project[];
  onTaskUpdated: () => Promise<void>;
  onOpenAddTask: () => void;
  language?: Language;
  autoSaveNotesOnExit?: boolean;
  resetSignal?: number;
}

export const NotesView: React.FC<NotesViewProps> = ({
  tasks,
  projects = [],
  trashProjects = [],
  onTaskUpdated,
  language = 'ru',
  autoSaveNotesOnExit = true,
  resetSignal = 0,
}) => {
  const { showToast } = useToast();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [noteToDelete, setNoteToDelete] = useState<Task | null>(null);
  const [activeNotesTab, setActiveNotesTab] = useState<'notes' | 'images'>('notes');

  const t = translations[language] || translations.ru;
  const isEn = language === 'en';

  const [isPinLimitOpen, setIsPinLimitOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Контекстное меню ПКМ для карточки заметки
  const [contextMenuNote, setContextMenuNote] = useState<Task | null>(null);
  const [contextMenuPos, setContextMenuPos] = useState<{ x: number; y: number } | null>(null);
  const [pageToMove, setPageToMove] = useState<Task | null>(null);
  const [pageWithChildrenToDelete, setPageWithChildrenToDelete] = useState<Task | null>(null);

  // Сброс открытой заметки при повторном нажатии на раздел «Заметки» в меню
  const prevResetSignalRef = useRef(resetSignal);
  useEffect(() => {
    if (resetSignal !== prevResetSignalRef.current) {
      prevResetSignalRef.current = resetSignal;
      setSelectedNoteId(null);
    }
  }, [resetSignal]);

  const noteItems = useMemo(
    () => tasks.filter((t) => t.destination === 'notes' && t.status === 'active' && !t.deleted_at),
    [tasks]
  );

  const selectedNote = useMemo(
    () => (selectedNoteId ? noteItems.find((n) => n.id === selectedNoteId) || null : null),
    [selectedNoteId, noteItems]
  );

  const projectsMap = useMemo(() => {
    const map = new Map<string, Project>();
    for (const p of projects) {
      if (!p.deleted_at) map.set(p.id, p);
    }
    return map;
  }, [projects]);

  const handleNoteContextMenu = (e: React.MouseEvent, note: Task) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenuNote(note);
    setContextMenuPos({ x: e.clientX, y: e.clientY });
  };

  const handleCopyNoteFromList = async (note: Task) => {
    const cleanBody = stripNoteImageTagsForCopy(note.notes || '', language);
    const textToCopy = `${note.title}\n\n${cleanBody}`.trim();
    if (navigator.clipboard && textToCopy) {
      await navigator.clipboard.writeText(textToCopy);
      showToast(isEn ? 'Note copied to clipboard' : 'Текст заметки скопирован', 'success');
    }
  };

  const pinnedNotesCount = useMemo(() => {
    return noteItems.filter((n) => !n.parent_id && Boolean(n.is_pinned) && !isMaterialContainer(n)).length;
  }, [noteItems]);

  // Переключение режима отображения: 'grid' (сетка) или 'list' (список)
  const [notesViewMode, setNotesViewMode] = useState<'grid' | 'list'>(() => {
    try {
      const saved = localStorage.getItem('gtd-notes-view-mode');
      return saved === 'list' ? 'list' : 'grid';
    } catch {
      return 'grid';
    }
  });

  const handleToggleViewMode = () => {
    const nextMode = notesViewMode === 'grid' ? 'list' : 'grid';
    setNotesViewMode(nextMode);
    try {
      localStorage.setItem('gtd-notes-view-mode', nextMode);
    } catch {}
  };

  // Однократная миграция старых закреплений из localStorage в SQLite
  useEffect(() => {
    try {
      const raw = localStorage.getItem('gtd-pinned-notes');
      if (raw && window.gtdApi) {
        const parsed: string[] = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          for (const id of parsed) {
            const match = noteItems.find((n) => n.id === id);
            if (match && !match.is_pinned && !match.parent_id) {
              window.gtdApi.updateTask(id, { is_pinned: 1 }).catch(console.warn);
            }
          }
        }
        localStorage.removeItem('gtd-pinned-notes');
      }
    } catch {}
  }, []);

  // Автоочистка: если у вложенной заметки (parent_id) выставлен is_pinned === 1, сбрасываем его
  useEffect(() => {
    const pinnedNested = noteItems.filter((n) => n.parent_id && Boolean(n.is_pinned));
    if (pinnedNested.length > 0 && window.gtdApi) {
      Promise.all(pinnedNested.map((n) => window.gtdApi.updateTask(n.id, { is_pinned: 0 })))
        .then(() => onTaskUpdated())
        .catch(console.warn);
    }
  }, [noteItems, onTaskUpdated]);

  const handleTogglePin = async (note: Task, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (note.parent_id || isMaterialContainer(note)) return;

    const isCurrentlyPinned = Boolean(note.is_pinned);
    if (isCurrentlyPinned) {
      if (window.gtdApi) {
        await window.gtdApi.updateTask(note.id, { is_pinned: 0, position: 0 });
        await onTaskUpdated();
      }
    } else {
      const activePinnedCount = noteItems.filter(
        (n) => !n.parent_id && Boolean(n.is_pinned)
      ).length;
      if (activePinnedCount >= 4) {
        setIsPinLimitOpen(true);
        return;
      }
      if (window.gtdApi) {
        const nextPinPosition = getNextPinnedNotePosition(noteItems);
        await window.gtdApi.updateTask(note.id, { is_pinned: 1, position: nextPinPosition });
        await onTaskUpdated();
      }
    }
  };

  // Если поиск пуст — отображаем страницы верхнего уровня (!parent_id).
  // При активном поиске ищем по всем заметкам и подстраницам.
  const filteredNotes = useMemo(() => {
    if (!searchQuery.trim()) {
      return noteItems.filter((n) => !n.parent_id);
    }
    return noteItems.filter((n) => {
      const linkedProj = n.project_id
        ? projectsMap.get(n.project_id) || getContainerLinkedProject(n, projects, trashProjects)
        : null;
      const projTitle = linkedProj?.title;
      return matchesSearch(
        projTitle ? { ...n, project_title: projTitle, project_name: projTitle } : n,
        searchQuery
      );
    });
  }, [noteItems, searchQuery, projectsMap, projects, trashProjects]);

  // Закреплённые активные заметки верхнего уровня идут первыми и сохраняют порядок при редактировании,
  // а незакреплённые поднимаются в самый верх своей группы после редактирования
  const sortedNotes = useMemo(() => {
    return sortNotesForDisplay(filteredNotes);
  }, [filteredNotes]);

  const draggedNoteIdRef = useRef<string | null>(null);
  const [draggingNoteId, setDraggingNoteId] = useState<string | null>(null);
  const [dragOverNoteId, setDragOverNoteId] = useState<string | null>(null);

  const handleReorderNotes = async (sourceId: string, targetId: string) => {
    if (sourceId === targetId || !window.gtdApi) return;
    const fromIndex = sortedNotes.findIndex((n) => n.id === sourceId);
    const toIndex = sortedNotes.findIndex((n) => n.id === targetId);
    if (fromIndex === -1 || toIndex === -1) return;

    const reordered = [...sortedNotes];
    const [moved] = reordered.splice(fromIndex, 1);
    reordered.splice(toIndex, 0, moved);

    try {
      await Promise.all(
        reordered.map((n, i) => {
          const newPos = (i + 1) * 1000;
          return window.gtdApi.updateTask(n.id, { position: newPos });
        })
      );
      await onTaskUpdated();
    } catch (e) {
      console.error('Failed to reorder notes:', e);
    }
  };

  const handleOpenNote = (note: Task) => {
    setSelectedNoteId(note.id);
  };

  const handleDetachContainer = async (container: Task) => {
    if (!isMaterialContainer(container)) return;
    const state = getProjectContainerState(container, projects, trashProjects);
    if (state === 'active') return;
    try {
      await detachProjectMaterialContainer(container, container.title);
      await onTaskUpdated();
      showToast(
        isEn
          ? `"${container.title}" unlinked from project and saved as a note`
          : `Контейнер «${container.title}» отвязан от проекта и стал обычной заметкой`,
        'info'
      );
    } catch (e) {
      console.error('Failed to detach container from project:', e);
    }
  };

  const handleConfirmDelete = async () => {
    if (!window.gtdApi || !noteToDelete) return;
    try {
      const deletedId = noteToDelete.id;
      const parentId = noteToDelete.parent_id;
      await window.gtdApi.deleteTask(deletedId, false);

      if (parentId) {
        const parent = noteItems.find((t) => t.id === parentId);
        if (parent && parent.notes) {
          const cleaned = parent.notes
            .replace(new RegExp(`\\[([^\\]]*)\\]\\(page:\\/\\/${deletedId}\\)`, 'g'), '')
            .replace(/\n\s*\n\s*\n/g, '\n\n')
            .trim();
          await window.gtdApi.updateTask(parent.id, { notes: cleaned });
        }
      }

      setNoteToDelete(null);
      await onTaskUpdated();
      showToast(isEn ? 'Page moved to Trash' : 'Страница перемещена в «Мусор»', 'info');
    } catch (e) {
      console.error(e);
    }
  };

  const handleMovePageFromList = async (pageId: string, newParentId: string | null) => {
    const page = noteItems.find((t) => t.id === pageId);
    if (!page || !window.gtdApi) return;
    const oldParentId = page.parent_id || null;
    if (oldParentId === newParentId) return;

    try {
      if (newParentId) {
        const newParent = noteItems.find((t) => t.id === newParentId);
        await window.gtdApi.updateTask(pageId, {
          parent_id: newParentId,
          is_pinned: 0,
          project_id: newParent?.project_id !== undefined ? newParent.project_id : page.project_id || null,
        });
      } else {
        await window.gtdApi.updateTask(pageId, { parent_id: null });
      }

      if (oldParentId) {
        const oldParent = noteItems.find((t) => t.id === oldParentId);
        if (oldParent && oldParent.notes) {
          const cleaned = oldParent.notes
            .replace(new RegExp(`\\[([^\\]]*)\\]\\(page:\\/\\/${pageId}\\)`, 'g'), '')
            .replace(/\n\s*\n\s*\n/g, '\n\n')
            .trim();
          await window.gtdApi.updateTask(oldParentId, { notes: cleaned });
        }
      }

      if (newParentId) {
        const newParent = noteItems.find((t) => t.id === newParentId);
        if (newParent) {
          const linkMd = `[${page.title}](page://${pageId})`;
          const updated = newParent.notes ? `${newParent.notes}\n\n${linkMd}` : linkMd;
          await window.gtdApi.updateTask(newParentId, { notes: updated });
        }
      }

      await onTaskUpdated();
      showToast(isEn ? 'Page moved' : 'Страница перемещена', 'success');
    } catch (e) {
      console.error('Failed to move page:', e);
    }
  };

  const handleRequestDeleteNote = (note: Task) => {
    if (isMaterialContainer(note)) {
      const subtreePagesCount = getContainerPagesCount(note.id, noteItems);
      if (subtreePagesCount > 0) {
        showToast(t.materialsDeleteEmptyDisabled, 'error');
        return;
      }
      setNoteToDelete(note);
      return;
    }

    const children = noteItems.filter(
      (t) => t.parent_id === note.id && t.destination === 'notes' && !t.deleted_at
    );
    if (children.length > 0) {
      setPageWithChildrenToDelete(note);
    } else {
      setNoteToDelete(note);
    }
  };

  const handleDeleteHierarchy = async (page: Task) => {
    if (!window.gtdApi) return;
    try {
      const queue = [page.id];
      const allIdsToDelete = [page.id];
      while (queue.length > 0) {
        const currId = queue.shift()!;
        for (const t of noteItems) {
          if (
            t.parent_id === currId &&
            t.destination === 'notes' &&
            !t.deleted_at &&
            !allIdsToDelete.includes(t.id)
          ) {
            allIdsToDelete.push(t.id);
            queue.push(t.id);
          }
        }
      }

      for (const id of allIdsToDelete) {
        await window.gtdApi.deleteTask(id, false);
      }

      if (page.parent_id) {
        const parent = noteItems.find((t) => t.id === page.parent_id);
        if (parent && parent.notes) {
          const cleaned = parent.notes
            .replace(new RegExp(`\\[([^\\]]*)\\]\\(page:\\/\\/${page.id}\\)`, 'g'), '')
            .replace(/\n\s*\n\s*\n/g, '\n\n')
            .trim();
          await window.gtdApi.updateTask(parent.id, { notes: cleaned });
        }
      }

      setPageWithChildrenToDelete(null);
      await onTaskUpdated();
      showToast(
        isEn ? 'Page hierarchy moved to Trash' : 'Иерархия страниц перемещена в «Мусор»',
        'info'
      );
    } catch (e) {
      console.error('Failed to delete hierarchy:', e);
    }
  };

  const handleDeletePromoteChildren = async (page: Task) => {
    if (!window.gtdApi) return;
    try {
      const directChildren = noteItems.filter(
        (t) => t.parent_id === page.id && t.destination === 'notes' && !t.deleted_at
      );
      for (const child of directChildren) {
        await window.gtdApi.updateTask(child.id, { parent_id: page.parent_id || null });
      }

      await window.gtdApi.deleteTask(page.id, false);

      if (page.parent_id) {
        const parent = noteItems.find((t) => t.id === page.parent_id);
        if (parent && parent.notes) {
          const cleaned = parent.notes
            .replace(new RegExp(`\\[([^\\]]*)\\]\\(page:\\/\\/${page.id}\\)`, 'g'), '')
            .replace(/\n\s*\n\s*\n/g, '\n\n')
            .trim();
          await window.gtdApi.updateTask(parent.id, { notes: cleaned });
        }
      }

      setPageWithChildrenToDelete(null);
      await onTaskUpdated();
      showToast(
        isEn
          ? 'Page deleted, subpages moved up'
          : 'Страница удалена, дочерние перемещены на уровень выше',
        'info'
      );
    } catch (e) {
      console.error('Failed to promote children on delete:', e);
    }
  };

  // Ctrl+F фокус на общем поиске заметок (когда заметка не открыта)
  useEffect(() => {
    if (selectedNote) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        (e.key === 'f' || e.key === 'F' || e.key === 'а' || e.key === 'А')
      ) {
        e.preventDefault();
        setTimeout(() => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        }, 50);
      } else if (e.key === 'Escape') {
        if (pageToMove) {
          e.preventDefault();
          e.stopPropagation();
          setPageToMove(null);
        } else if (pageWithChildrenToDelete) {
          e.preventDefault();
          e.stopPropagation();
          setPageWithChildrenToDelete(null);
        } else if (noteToDelete) {
          e.preventDefault();
          e.stopPropagation();
          setNoteToDelete(null);
        } else if (isPinLimitOpen) {
          e.preventDefault();
          e.stopPropagation();
          setIsPinLimitOpen(false);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedNote, pageToMove, pageWithChildrenToDelete, noteToDelete, isPinLimitOpen]);

  if (selectedNote) {
    if (isMaterialContainer(selectedNote)) {
      return (
        <MaterialContainerPage
          container={selectedNote}
          allNotes={noteItems}
          projects={projects}
          trashProjects={trashProjects}
          onBack={() => setSelectedNoteId(null)}
          onOpenPage={(page) => setSelectedNoteId(page.id)}
          onTaskUpdated={onTaskUpdated}
          language={language}
        />
      );
    }

    return (
      <NoteEditorPage
        note={selectedNote}
        allNotes={noteItems}
        projects={projects}
        backLabel={t.notesAll}
        backTooltip={isEn ? 'Back to all notes (Esc)' : 'Вернуться ко всем заметкам (Esc)'}
        onBack={() => setSelectedNoteId(null)}
        onSelectNote={(n) => setSelectedNoteId(n.id)}
        onTaskUpdated={onTaskUpdated}
        language={language}
        autoSaveNotesOnExit={autoSaveNotesOnExit}
      />
    );
  }

  return (
    <>
      <div className="w-full max-w-6xl mx-auto space-y-6">
        {/* Переключатель вкладок Заметки / Изображения + поиск и инструменты */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center space-x-3 flex-1 min-w-[260px]">
            <div className="flex items-center space-x-1 p-1 bg-zinc-100 dark:bg-[#222222] rounded-full border border-zinc-200 dark:border-zinc-700 shrink-0 shadow-xs">
              <button
                type="button"
                onClick={() => setActiveNotesTab('notes')}
                className={`flex items-center space-x-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                  activeNotesTab === 'notes'
                    ? 'bg-white dark:bg-[#191919] text-zinc-900 dark:text-zinc-100 shadow-xs'
                    : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-300'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>{t.notesTabNotes}</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveNotesTab('images')}
                className={`flex items-center space-x-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                  activeNotesTab === 'images'
                    ? 'bg-white dark:bg-[#191919] text-zinc-900 dark:text-zinc-100 shadow-xs'
                    : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-300'
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5" />
                <span>{t.notesTabImages}</span>
              </button>
            </div>

            {activeNotesTab === 'notes' && (
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 absolute left-3.5 top-3 text-zinc-400" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t.notesSearchPlaceholder}
                  className="w-full pl-10 pr-4 py-2.5 rounded-full bg-white dark:bg-[#222222] border border-zinc-200 dark:border-zinc-700 focus:border-zinc-400 dark:focus:border-zinc-500 text-xs focus:outline-none transition-all text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 shadow-xs"
                />
              </div>
            )}
          </div>

          {activeNotesTab === 'notes' && (
          <div className="flex items-center space-x-2 shrink-0">
            <span
              className={`text-xs font-semibold px-2.5 py-1.5 rounded-full border flex items-center space-x-1.5 shadow-xs transition-colors ${
                pinnedNotesCount > 0
                  ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300'
                  : 'bg-zinc-100 dark:bg-[#222222] border-zinc-200 dark:border-zinc-700 text-zinc-500 dark:text-zinc-400'
              }`}
              title={
                isEn
                  ? `Pinned notes: ${pinnedNotesCount}/4`
                  : `Закреплено заметок: ${pinnedNotesCount}/4`
              }
            >
              <Pin
                className={`w-3.5 h-3.5 ${
                  pinnedNotesCount > 0 ? 'fill-amber-500 text-amber-500' : 'text-zinc-400'
                }`}
              />
              <span>{pinnedNotesCount}/4</span>
            </span>

            <button
              type="button"
              onClick={handleToggleViewMode}
              className="p-2 rounded-full bg-white dark:bg-[#222222] hover:bg-zinc-100 dark:hover:bg-[#2b2b2b] border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-zinc-100 transition-all cursor-pointer shadow-xs active:scale-95"
              title={
                notesViewMode === 'grid'
                  ? isEn
                    ? 'Switch to list view'
                    : 'Переключить на список'
                  : isEn
                  ? 'Switch to grid view'
                  : 'Переключить на сетку'
              }
            >
              {notesViewMode === 'grid' ? (
                <List className="w-4 h-4" />
              ) : (
                <LayoutGrid className="w-4 h-4" />
              )}
            </button>
          </div>
          )}
        </div>

        {activeNotesTab === 'images' ? (
          <NoteImagesGallery
            language={language}
            onOpenNote={(noteId) => setSelectedNoteId(noteId)}
            refreshTrigger={tasks}
          />
        ) : sortedNotes.length === 0 ? (
          <div className="h-64 flex flex-col items-center justify-center text-center p-8 border-2 border-dashed border-zinc-200 dark:border-zinc-800 rounded-3xl bg-white/60 dark:bg-[#222222]">
            <div className="w-14 h-14 rounded-2xl bg-zinc-100 dark:bg-[#282828] flex items-center justify-center text-zinc-400 mb-3 shadow-sm">
              <FileText className="w-7 h-7" />
            </div>
            <h3 className="text-sm font-bold text-zinc-700 dark:text-zinc-300 mb-1">
              {searchQuery ? t.notFoundTitle : t.notesEmpty}
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-sm">
              {searchQuery
                ? t.notFoundDesc
                : isEn
                ? 'Use the «+» button or press Ctrl+N to create notes, checklists, or ideas.'
                : 'Нажмите кнопку «+» внизу или нажмите Ctrl+N, чтобы записать справочную информацию, чек-лист или идеи.'}
            </p>
          </div>
        ) : notesViewMode === 'grid' ? (
          /* Режим сетки (Grid) */
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {sortedNotes.map((note) => {
              const isContainer = isMaterialContainer(note);
              const containerState = isContainer
                ? getProjectContainerState(note, projects, trashProjects)
                : null;
              const containerPagesCount = isContainer ? getContainerPagesCount(note.id, noteItems) : 0;
              const containerPreviewPages = isContainer
                ? noteItems.filter((n) => n.parent_id === note.id).slice(0, 3)
                : [];
              const isPinned = !note.parent_id && !isContainer && Boolean(note.is_pinned);
              const linkedProject = !isContainer && note.project_id ? projectsMap.get(note.project_id) : null;

              return (
                <div
                  key={note.id}
                  draggable
                  onDragStart={(e) => {
                    draggedNoteIdRef.current = note.id;
                    e.dataTransfer.setData('text/plain', note.id);
                    e.dataTransfer.effectAllowed = 'move';
                    setDraggingNoteId(note.id);
                  }}
                  onDragEnd={() => {
                    draggedNoteIdRef.current = null;
                    setDraggingNoteId(null);
                    setDragOverNoteId(null);
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dragOverNoteId !== note.id) {
                      setDragOverNoteId(note.id);
                    }
                  }}
                  onDragLeave={() => {
                    if (dragOverNoteId === note.id) {
                      setDragOverNoteId(null);
                    }
                  }}
                  onDrop={async (e) => {
                    e.preventDefault();
                    const sourceId =
                      draggedNoteIdRef.current ||
                      e.dataTransfer.getData('text/plain') ||
                      draggingNoteId;
                    draggedNoteIdRef.current = null;
                    setDraggingNoteId(null);
                    setDragOverNoteId(null);
                    if (sourceId && sourceId !== note.id) {
                      await handleReorderNotes(sourceId, note.id);
                    }
                  }}
                  onClick={(e) => {
                    if (e.button !== 0) return;
                    handleOpenNote(note);
                  }}
                  onContextMenu={(e) => handleNoteContextMenu(e, note)}
                  className={`p-5 bg-white dark:bg-[#222222] rounded-3xl border shadow-sm hover:shadow-md transition-all flex flex-col justify-between group cursor-pointer ${
                    draggingNoteId === note.id ? 'opacity-40 scale-[0.99]' : ''
                  } ${
                    dragOverNoteId === note.id
                      ? 'border-zinc-900 dark:border-white ring-2 ring-zinc-400 dark:ring-zinc-600'
                      : isPinned
                      ? 'border-amber-400/80 dark:border-amber-500/50 bg-amber-50/15 dark:bg-amber-950/10'
                      : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-400 dark:hover:border-zinc-600'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <div className="flex items-center space-x-1.5 min-w-0 flex-wrap gap-y-1">
                        <div
                          className="text-zinc-300 dark:text-zinc-600 hover:text-zinc-500 cursor-grab shrink-0 opacity-0 group-hover:opacity-100 transition-opacity"
                          title={isEn ? 'Drag to reorder' : 'Перетащите для изменения порядка'}
                        >
                          <GripVertical className="w-3.5 h-3.5" />
                        </div>
                        {isContainer && containerState && (
                          <span
                            className={`w-6 h-6 rounded-lg border flex items-center justify-center shrink-0 ${getContainerIconClasses(containerState)}`}
                            title={getContainerStateLabel(containerState, isEn)}
                          >
                            <FolderKanban className="w-3.5 h-3.5" />
                          </span>
                        )}
                        {isPinned && (
                          <span className="shrink-0 text-[11px] font-bold text-amber-600 dark:text-amber-400 flex items-center">
                            <Pin className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                          </span>
                        )}
                        <h4 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 group-hover:text-zinc-600 dark:group-hover:text-zinc-300 transition-colors line-clamp-2">
                          {note.title}
                        </h4>
                        {note.parent_id && (
                          <span className="shrink-0 text-[10px] font-semibold text-zinc-600 dark:text-zinc-300 bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 px-1.5 py-0.5 rounded-md flex items-center space-x-1">
                            <Folder className="w-2.5 h-2.5 text-zinc-400" />
                            <span className="truncate max-w-[80px]">
                              {noteItems.find((p) => p.id === note.parent_id)?.title ||
                                (isEn ? 'Parent' : 'Родитель')}
                            </span>
                          </span>
                        )}
                      </div>

                      {!note.parent_id && !isContainer && (
                        <button
                          type="button"
                          onClick={(e) => handleTogglePin(note, e)}
                          className={`p-1.5 rounded-full transition-all shrink-0 cursor-pointer ${
                            isPinned
                              ? 'text-amber-500 bg-amber-100/70 dark:bg-amber-950/60'
                              : 'text-zinc-400 opacity-0 group-hover:opacity-100 hover:text-amber-500 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                          }`}
                          title={
                            isPinned
                              ? isEn
                                ? 'Unpin note'
                                : 'Открепить заметку'
                              : isEn
                              ? 'Pin note (up to 4)'
                              : 'Закрепить заметку (до 4)'
                          }
                        >
                          <Pin className={`w-3.5 h-3.5 ${isPinned ? 'fill-amber-500' : ''}`} />
                        </button>
                      )}
                    </div>

                    {isContainer ? (
                      <div className="mt-2 space-y-1.5">
                        {containerPreviewPages.length > 0 ? (
                          <div className="space-y-1">
                            {containerPreviewPages.map((child) => (
                              <div
                                key={child.id}
                                className="flex items-center space-x-1.5 text-xs text-zinc-600 dark:text-zinc-300"
                              >
                                <ChevronRight className="w-3 h-3 text-zinc-400 shrink-0" />
                                <span className="truncate">{child.title}</span>
                              </div>
                            ))}
                            {containerPagesCount > containerPreviewPages.length && (
                              <p className="text-[11px] text-zinc-400 pl-4">
                                {isEn
                                  ? `+${containerPagesCount - containerPreviewPages.length} more pages`
                                  : `и ещё ${containerPagesCount - containerPreviewPages.length} стр.`}
                              </p>
                            )}
                          </div>
                        ) : (
                          <p className="text-xs text-zinc-400 italic">
                            {isEn
                              ? 'Project container. Click to add material pages.'
                              : 'Контейнер проекта. Нажмите, чтобы открыть и добавить страницы.'}
                          </p>
                        )}
                      </div>
                    ) : note.notes ? (
                      <MarkdownPreview content={note.notes} maxLines={4} className="mt-1" />
                    ) : (
                      <p className="text-xs text-zinc-400 italic">
                        {isEn
                          ? 'Empty note. Click to add text.'
                          : 'Пустая заметка. Нажмите, чтобы добавить текст.'}
                      </p>
                    )}
                  </div>

                  <div className="pt-3 mt-4 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between text-[11px] text-zinc-400 dark:text-zinc-500 gap-2">
                    <div className="flex items-center space-x-2 min-w-0">
                      <span className="shrink-0">
                        {formatDateDDMMYYYY(note.updated_at || note.created_at)}
                      </span>
                      {isContainer && containerState && (
                        <span
                          className={`inline-flex items-center space-x-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border shrink-0 whitespace-nowrap ${getContainerIconClasses(containerState)}`}
                        >
                          <span>{getContainerStateLabel(containerState, isEn)}</span>
                          <span>• {containerPagesCount}</span>
                        </span>
                      )}
                      {linkedProject && (
                        <span className="inline-flex items-center space-x-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-[#282828] text-zinc-600 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700 truncate max-w-[120px]">
                          <FolderKanban className="w-2.5 h-2.5 shrink-0" />
                          <span className="truncate">{linkedProject.title}</span>
                        </span>
                      )}
                      {isPinned && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 shrink-0">
                          {isEn ? 'Pinned' : 'Закреплено'}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center space-x-1 shrink-0">
                      {isContainer ? (
                        <div className="flex items-center space-x-1">
                          {containerState && containerState !== 'active' && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDetachContainer(note);
                              }}
                              className="p-1.5 rounded-full text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                              title={isEn ? 'Unlink from project' : 'Отвязать от проекта'}
                            >
                              <Unlink className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={containerPagesCount > 0}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (containerPagesCount === 0) {
                                handleRequestDeleteNote(note);
                              }
                            }}
                            className={`p-1.5 rounded-full transition-colors ${
                              containerPagesCount === 0
                                ? 'text-zinc-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer'
                                : 'text-zinc-300 dark:text-zinc-600 cursor-not-allowed opacity-50'
                            }`}
                            title={
                              containerPagesCount === 0
                                ? t.materialsDeleteEmpty
                                : t.materialsDeleteEmptyDisabled
                            }
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRequestDeleteNote(note);
                          }}
                          className="p-1.5 rounded-full text-zinc-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                          title={t.notesDeleteTrash}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* Режим списка (List) */
          <div className="space-y-2">
            {sortedNotes.map((note) => {
              const isContainer = isMaterialContainer(note);
              const containerState = isContainer
                ? getProjectContainerState(note, projects, trashProjects)
                : null;
              const containerPagesCount = isContainer ? getContainerPagesCount(note.id, noteItems) : 0;
              const isPinned = !note.parent_id && !isContainer && Boolean(note.is_pinned);
              const linkedProject = !isContainer && note.project_id ? projectsMap.get(note.project_id) : null;

              return (
                <div
                  key={note.id}
                  draggable
                  onDragStart={(e) => {
                    draggedNoteIdRef.current = note.id;
                    e.dataTransfer.setData('text/plain', note.id);
                    e.dataTransfer.effectAllowed = 'move';
                    setDraggingNoteId(note.id);
                  }}
                  onDragEnd={() => {
                    draggedNoteIdRef.current = null;
                    setDraggingNoteId(null);
                    setDragOverNoteId(null);
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dragOverNoteId !== note.id) {
                      setDragOverNoteId(note.id);
                    }
                  }}
                  onDragLeave={() => {
                    if (dragOverNoteId === note.id) {
                      setDragOverNoteId(null);
                    }
                  }}
                  onDrop={async (e) => {
                    e.preventDefault();
                    const sourceId =
                      draggedNoteIdRef.current ||
                      e.dataTransfer.getData('text/plain') ||
                      draggingNoteId;
                    draggedNoteIdRef.current = null;
                    setDraggingNoteId(null);
                    setDragOverNoteId(null);
                    if (sourceId && sourceId !== note.id) {
                      await handleReorderNotes(sourceId, note.id);
                    }
                  }}
                  onClick={(e) => {
                    if (e.button !== 0) return;
                    handleOpenNote(note);
                  }}
                  onContextMenu={(e) => handleNoteContextMenu(e, note)}
                  className={`px-4 py-3 bg-white dark:bg-[#222222] rounded-2xl border shadow-xs hover:shadow-md transition-all flex items-center justify-between group cursor-pointer ${
                    draggingNoteId === note.id ? 'opacity-40 scale-[0.99]' : ''
                  } ${
                    dragOverNoteId === note.id
                      ? 'border-zinc-900 dark:border-white ring-2 ring-zinc-400 dark:ring-zinc-600'
                      : isPinned
                      ? 'border-amber-400/80 dark:border-amber-500/50 bg-amber-50/15 dark:bg-amber-950/10'
                      : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-400 dark:hover:border-zinc-600'
                  }`}
                >
                  <div className="flex items-center space-x-3 flex-1 min-w-0 mr-4">
                    <div
                      className="text-zinc-300 dark:text-zinc-600 hover:text-zinc-500 cursor-grab shrink-0 opacity-0 group-hover:opacity-100 transition-opacity"
                      title={isEn ? 'Drag to reorder' : 'Перетащите для изменения порядка'}
                    >
                      <GripVertical className="w-3.5 h-3.5" />
                    </div>
                    {isContainer && containerState && (
                      <span
                        className={`w-6 h-6 rounded-lg border flex items-center justify-center shrink-0 ${getContainerIconClasses(containerState)}`}
                        title={getContainerStateLabel(containerState, isEn)}
                      >
                        <FolderKanban className="w-3.5 h-3.5" />
                      </span>
                    )}
                    {isPinned && (
                      <span className="shrink-0 text-amber-500">
                        <Pin className="w-3.5 h-3.5 fill-amber-500" />
                      </span>
                    )}
                    <div className="flex items-baseline space-x-3 min-w-0 flex-1">
                      <h4 className="text-sm font-bold text-zinc-900 dark:text-zinc-100 group-hover:text-zinc-600 dark:group-hover:text-zinc-300 transition-colors truncate shrink-0 max-w-[280px] sm:max-w-[360px]">
                        {note.title}
                      </h4>
                      {isContainer && containerState && (
                        <span
                          className={`shrink-0 text-[10px] font-semibold border px-2 py-0.5 rounded-full flex items-center space-x-1 ${getContainerIconClasses(containerState)}`}
                        >
                          <span>{getContainerStateLabel(containerState, isEn)}</span>
                          <span>• {containerPagesCount}</span>
                        </span>
                      )}
                      {note.parent_id && (
                        <span className="shrink-0 text-[10px] font-semibold text-zinc-600 dark:text-zinc-300 bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 px-1.5 py-0.5 rounded-md flex items-center space-x-1">
                          <Folder className="w-2.5 h-2.5 text-zinc-400" />
                          <span className="truncate max-w-[80px]">
                            {noteItems.find((p) => p.id === note.parent_id)?.title ||
                              (isEn ? 'Parent' : 'Родитель')}
                          </span>
                        </span>
                      )}
                      {linkedProject && (
                        <span className="shrink-0 text-[10px] font-semibold text-zinc-600 dark:text-zinc-300 bg-zinc-100 dark:bg-[#282828] border border-zinc-200 dark:border-zinc-700 px-2 py-0.5 rounded-full flex items-center space-x-1">
                          <FolderKanban className="w-2.5 h-2.5 text-zinc-400" />
                          <span className="truncate max-w-[100px]">{linkedProject.title}</span>
                        </span>
                      )}
                      {!isContainer && note.notes && (
                        <MarkdownPreview
                          content={note.notes}
                          maxLines={1}
                          className="hidden sm:inline-block truncate max-w-[320px] md:max-w-[420px] !space-y-0 text-xs text-zinc-400 dark:text-zinc-500"
                        />
                      )}
                    </div>
                  </div>

                  <div className="flex items-center space-x-3 shrink-0">
                    <span className="text-[11px] text-zinc-400 dark:text-zinc-500 hidden md:inline">
                      {formatDateDDMMYYYY(note.updated_at || note.created_at)}
                    </span>
                    {isPinned && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 hidden sm:inline">
                        {isEn ? 'Pinned' : 'Закреплено'}
                      </span>
                    )}
                    <div className="flex items-center space-x-1">
                      {!note.parent_id && !isContainer && (
                        <button
                          type="button"
                          onClick={(e) => handleTogglePin(note, e)}
                          className={`p-1.5 rounded-full transition-all cursor-pointer ${
                            isPinned
                              ? 'text-amber-500 bg-amber-100/70 dark:bg-amber-950/60'
                              : 'text-zinc-400 opacity-0 group-hover:opacity-100 hover:text-amber-500 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                          }`}
                          title={
                            isPinned
                              ? isEn
                                ? 'Unpin note'
                                : 'Открепить заметку'
                              : isEn
                              ? 'Pin note (up to 4)'
                              : 'Закрепить заметку (до 4)'
                          }
                        >
                          <Pin className={`w-3.5 h-3.5 ${isPinned ? 'fill-amber-500' : ''}`} />
                        </button>
                      )}
                      {isContainer ? (
                        <div className="flex items-center space-x-1">
                          {containerState && containerState !== 'active' && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDetachContainer(note);
                              }}
                              className="p-1.5 rounded-full text-zinc-400 opacity-0 group-hover:opacity-100 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                              title={isEn ? 'Unlink from project' : 'Отвязать от проекта'}
                            >
                              <Unlink className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={containerPagesCount > 0}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (containerPagesCount === 0) {
                                handleRequestDeleteNote(note);
                              }
                            }}
                            className={`p-1.5 rounded-full opacity-0 group-hover:opacity-100 transition-colors ${
                              containerPagesCount === 0
                                ? 'text-zinc-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer'
                                : 'text-zinc-300 dark:text-zinc-600 cursor-not-allowed'
                            }`}
                            title={
                              containerPagesCount === 0
                                ? t.materialsDeleteEmpty
                                : t.materialsDeleteEmptyDisabled
                            }
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRequestDeleteNote(note);
                          }}
                          className="p-1.5 rounded-full text-zinc-400 opacity-0 group-hover:opacity-100 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                          title={t.notesDeleteTrash}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Модальное окно подтверждения удаления */}
      <ConfirmDeleteModal
        isOpen={Boolean(noteToDelete)}
        title={noteToDelete?.title || ''}
        description={
          isEn ? 'The note will be moved to Trash.' : 'Заметка будет перемещена в раздел «Мусор».'
        }
        confirmText={isEn ? 'Move to Trash' : 'Удалить в корзину'}
        onClose={() => setNoteToDelete(null)}
        onConfirm={handleConfirmDelete}
        language={language}
      />

      {/* Модальное окно предупреждения о лимите закреплений */}
      <PinLimitModal
        isOpen={isPinLimitOpen}
        onClose={() => setIsPinLimitOpen(false)}
        language={language}
      />

      {/* Контекстное меню ПКМ для карточки заметки или контейнера */}
      <NoteCardContextMenu
        note={contextMenuNote}
        position={contextMenuPos}
        onClose={() => {
          setContextMenuPos(null);
          setContextMenuNote(null);
        }}
        onOpen={handleOpenNote}
        onTogglePin={handleTogglePin}
        onCopy={handleCopyNoteFromList}
        onMove={(note) => setPageToMove(note)}
        onDetachFromProject={
          contextMenuNote &&
          isMaterialContainer(contextMenuNote) &&
          getProjectContainerState(contextMenuNote, projects, trashProjects) !== 'active'
            ? handleDetachContainer
            : undefined
        }
        onDelete={(note) => handleRequestDeleteNote(note)}
        canDeleteContainer={
          Boolean(
            contextMenuNote &&
              isMaterialContainer(contextMenuNote) &&
              getContainerPagesCount(contextMenuNote.id, noteItems) === 0
          )
        }
        language={language}
      />

      {/* Модальное окно перемещения страницы */}
      {pageToMove && (
        <MovePageModal
          page={pageToMove}
          allPages={noteItems.filter((n) => !isMaterialContainer(n))}
          isOpen={Boolean(pageToMove)}
          onClose={() => setPageToMove(null)}
          onMove={handleMovePageFromList}
          language={language}
        />
      )}

      {/* Модальное окно удаления страницы с дочерними страницами */}
      {pageWithChildrenToDelete && (
        <DeletePageModal
          page={pageWithChildrenToDelete}
          childCount={
            noteItems.filter(
              (t) =>
                t.parent_id === pageWithChildrenToDelete.id &&
                t.destination === 'notes' &&
                !t.deleted_at
            ).length
          }
          isOpen={Boolean(pageWithChildrenToDelete)}
          onClose={() => setPageWithChildrenToDelete(null)}
          onDeleteHierarchy={() => handleDeleteHierarchy(pageWithChildrenToDelete)}
          onDeletePromoteChildren={() =>
            handleDeletePromoteChildren(pageWithChildrenToDelete)
          }
          language={language}
        />
      )}
    </>
  );
};
