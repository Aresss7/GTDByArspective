import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  ArrowLeft,
  Copy,
  Check,
  Save,
  Calendar,
  X,
  Search,
  ChevronUp,
  ChevronDown,
  Undo2,
  Redo2,
  ChevronLeft,
  ChevronRight,
  FolderKanban,
  Unlink,
  AlertTriangle,
} from 'lucide-react';
import { Task, Project } from '@shared/types';
import { formatDateDDMMYYYY } from '@shared/dateUtils';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';
import { CreateSubpageModal } from './CreateSubpageModal';
import { MovePageModal } from './MovePageModal';
import { DeletePageModal } from './DeletePageModal';
import { ModalPortal } from './ModalPortal';
import { PageContextMenu } from './PageContextMenu';
import { MarkdownNoteEditor, MarkdownNoteEditorRef } from './MarkdownEditor';
import { Language, translations } from '../i18n/translations';
import { getNoteSubtreeIds } from '../utils/projectMaterials';
import { buildNoteSaveUpdates } from '../utils/noteSorting';
import { stripNoteImageTagsForCopy } from '../utils/noteImageHelpers';
import { invalidateAttachmentMemoryCache } from '../utils/imageCache';
import { useToast } from './ToastNotification';

export interface BreadcrumbRootItem {
  label: string;
  onClick: () => void;
}

export interface NoteEditorPageProps {
  note: Task;
  allNotes: Task[];
  projects?: Project[];
  backLabel?: string;
  backTooltip?: string;
  rootBreadcrumbs?: BreadcrumbRootItem[];
  projectContextId?: string | null;
  stopAtContainerId?: string | null;
  moveRootId?: string | null;
  onBack: () => void;
  onSelectNote: (note: Task) => void;
  onTaskUpdated: () => Promise<void>;
  onDetachFromProject?: (note: Task) => Promise<void>;
  language?: Language;
  autoSaveNotesOnExit?: boolean;
}

export const NoteEditorPage: React.FC<NoteEditorPageProps> = ({
  note,
  allNotes,
  projects = [],
  backLabel,
  backTooltip,
  rootBreadcrumbs,
  projectContextId = null,
  stopAtContainerId = null,
  moveRootId = null,
  onBack,
  onSelectNote,
  onTaskUpdated,
  onDetachFromProject,
  language = 'ru',
  autoSaveNotesOnExit = true,
}) => {
  const { showToast } = useToast();
  const t = translations[language] || translations.ru;
  const isEn = language === 'en';

  const [draftTitle, setDraftTitle] = useState(note.title);
  const [draftContent, setDraftContent] = useState(note.notes || '');
  const [isCopied, setIsCopied] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Поиск внутри открытой заметки (Ctrl+F)
  const [inNoteSearchOpen, setInNoteSearchOpen] = useState(false);
  const [inNoteQuery, setInNoteQuery] = useState('');
  const [activeMatchIndex, setActiveMatchIndex] = useState(0);
  const inNoteSearchInputRef = useRef<HTMLInputElement>(null);
  const editorRef = useRef<MarkdownNoteEditorRef>(null);

  // Вложенные страницы: создание, перемещение, удаление с потомками, контекстное меню
  const [noteToDelete, setNoteToDelete] = useState<Task | null>(null);
  const [createSubpageOpen, setCreateSubpageOpen] = useState(false);
  const [createSubpageContext, setCreateSubpageContext] = useState<{
    pos?: number;
    selectedText?: string;
    range?: { from: number; to: number };
  }>({});
  const [pageToMove, setPageToMove] = useState<Task | null>(null);
  const [pageWithChildrenToDelete, setPageWithChildrenToDelete] = useState<Task | null>(null);
  const [pageContextMenu, setPageContextMenu] = useState<{ x: number; y: number; page: Task } | null>(null);
  const [isDiscardConfirmOpen, setIsDiscardConfirmOpen] = useState(false);
  const [savedSnapshot, setSavedSnapshot] = useState<{ title: string; content: string }>(() => ({
    title: note.title,
    content: note.notes || '',
  }));

  const draftTitleRef = useRef(draftTitle);
  const draftContentRef = useRef(draftContent);
  const noteRef = useRef(note);
  const lastKnownUpdatedAtRef = useRef(note.updated_at);
  const skipUnmountSaveRef = useRef(false);

  draftTitleRef.current = draftTitle;
  draftContentRef.current = draftContent;
  noteRef.current = note;

  // При переходе к другой странице синхронизируем черновик
  useEffect(() => {
    skipUnmountSaveRef.current = false;
    setDraftTitle(note.title);
    setDraftContent(note.notes || '');
    setSavedSnapshot({ title: note.title, content: note.notes || '' });
    draftTitleRef.current = note.title;
    draftContentRef.current = note.notes || '';
    lastKnownUpdatedAtRef.current = note.updated_at;
    setSaveSuccess(false);
    setIsDiscardConfirmOpen(false);
    setInNoteSearchOpen(false);
    setInNoteQuery('');
    setActiveMatchIndex(0);
  }, [note.id]);

  // Автоматическое обновление открытой заметки при внешней синхронизации
  useEffect(() => {
    if (note.updated_at !== lastKnownUpdatedAtRef.current) {
      const isDirty =
        draftTitleRef.current !== note.title ||
        draftContentRef.current !== (note.notes || '');
      lastKnownUpdatedAtRef.current = note.updated_at;
      if (!isDirty) {
        setDraftTitle(note.title);
        setDraftContent(note.notes || '');
        setSavedSnapshot({ title: note.title, content: note.notes || '' });
        draftTitleRef.current = note.title;
        draftContentRef.current = note.notes || '';
      }
    }
  }, [note.updated_at, note.title, note.notes]);

  // Автосохранение при размонтировании (например, при переключении раздела в боковом меню)
  useEffect(() => {
    return () => {
      if (skipUnmountSaveRef.current) return;
      const curNote = noteRef.current;
      const curTitle = draftTitleRef.current;
      const curContent = draftContentRef.current;
      if (
        autoSaveNotesOnExit &&
        curNote &&
        curTitle.trim() &&
        (curTitle !== curNote.title || curContent !== (curNote.notes || ''))
      ) {
        if (window.gtdApi) {
          window.gtdApi
            .updateTask(curNote.id, buildNoteSaveUpdates(curNote, curTitle, curContent))
            .then(() => window.gtdApi?.cleanupUnusedAttachments?.(0))
            .catch(console.error);
        }
      } else {
        window.gtdApi?.cleanupUnusedAttachments?.(0)?.catch(() => {});
      }
      invalidateAttachmentMemoryCache();
    };
  }, [autoSaveNotesOnExit]);

  // Хлебные крошки для открытой страницы
  const breadcrumbs = useMemo(() => {
    const path: Task[] = [note];
    let curr = note;
    const visited = new Set<string>([note.id]);
    while (curr.parent_id) {
      if (visited.has(curr.parent_id)) break;
      if (stopAtContainerId && curr.parent_id === stopAtContainerId) break;
      const parent = allNotes.find(
        (t) => t.id === curr.parent_id && t.destination === 'notes' && !t.deleted_at
      );
      if (!parent) break;
      visited.add(parent.id);
      path.unshift(parent);
      curr = parent;
    }
    return path;
  }, [note, allNotes, stopAtContainerId]);

  // Дочерние страницы текущей открытой страницы, отсортированные по порядку в тексте заметки
  const currentChildPages = useMemo(() => {
    const directChildren = allNotes.filter(
      (t) =>
        t.parent_id === note.id &&
        t.destination === 'notes' &&
        t.status === 'active' &&
        !t.deleted_at
    );
    const pageIdOrder: string[] = [];
    const regex = /\[([^\]]*)\]\(page:\/\/([a-zA-Z0-9_\-]+)\)/g;
    let match;
    while ((match = regex.exec(draftContent)) !== null) {
      const id = match[2];
      if (!pageIdOrder.includes(id)) {
        pageIdOrder.push(id);
      }
    }

    return [...directChildren].sort((a, b) => {
      const indexA = pageIdOrder.indexOf(a.id);
      const indexB = pageIdOrder.indexOf(b.id);
      if (indexA !== -1 && indexB !== -1) return indexA - indexB;
      if (indexA !== -1 && indexB === -1) return -1;
      if (indexA === -1 && indexB !== -1) return 1;
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  }, [note.id, allNotes, draftContent]);

  // Подсчёт вхождений подстроки при поиске внутри заметки
  const inNoteMatchesCount = useMemo(() => {
    if (!inNoteQuery.trim()) return 0;
    const full = (draftTitle + ' ' + draftContent).toLowerCase();
    const q = inNoteQuery.toLowerCase();
    let count = 0;
    let pos = 0;
    while ((pos = full.indexOf(q, pos)) !== -1) {
      count++;
      pos += q.length;
    }
    return count;
  }, [inNoteQuery, draftTitle, draftContent]);

  const handleQueryChange = (val: string) => {
    setInNoteQuery(val);
    setActiveMatchIndex(0);
  };

  const handleNextMatch = () => {
    if (inNoteMatchesCount <= 0) return;
    setActiveMatchIndex((prev) => (prev + 1) % inNoteMatchesCount);
  };

  const handlePrevMatch = () => {
    if (inNoteMatchesCount <= 0) return;
    setActiveMatchIndex((prev) => (prev - 1 + inNoteMatchesCount) % inNoteMatchesCount);
  };

  const lastSavedAtRef = useRef<number>(0);
  const isSavingRef = useRef<boolean>(false);

  const handleSaveNote = async () => {
    const now = Date.now();
    if (
      !window.gtdApi ||
      !draftTitle.trim() ||
      isSavingRef.current ||
      now - lastSavedAtRef.current < 800
    ) {
      return;
    }
    const contentToSave = editorRef.current?.getMarkdown?.() ?? draftContent;
    isSavingRef.current = true;
    lastSavedAtRef.current = now;
    setIsSaving(true);
    try {
      await window.gtdApi.updateTask(note.id, buildNoteSaveUpdates(note, draftTitle, contentToSave));
      setSavedSnapshot({
        title: draftTitle.trim(),
        content: contentToSave.trim(),
      });
      setSaveSuccess(true);
      showToast(isEn ? 'Note saved' : 'Заметка сохранена', 'success');
      await onTaskUpdated();
      setTimeout(() => setSaveSuccess(false), 2000);
    } catch (e) {
      console.error('Failed to save note:', e);
    } finally {
      setIsSaving(false);
      setTimeout(() => {
        isSavingRef.current = false;
      }, 500);
    }
  };

  const handleCloseNote = async () => {
    setIsFullscreen(false);
    const titleToSave = draftTitle.trim();
    const contentToSave = editorRef.current?.getMarkdown?.() ?? draftContent;
    const shouldSave =
      autoSaveNotesOnExit &&
      titleToSave &&
      (titleToSave !== note.title || contentToSave !== (note.notes || ''));

    skipUnmountSaveRef.current = true;
    setInNoteSearchOpen(false);
    setInNoteQuery('');
    onBack();

    if (shouldSave && window.gtdApi) {
      try {
        await window.gtdApi.updateTask(note.id, buildNoteSaveUpdates(note, titleToSave, contentToSave));
        await window.gtdApi.cleanupUnusedAttachments?.(0);
        showToast(isEn ? 'Note saved' : 'Заметка сохранена', 'success');
        await onTaskUpdated();
      } catch (e) {
        console.error('Failed to auto-save note on exit:', e);
      }
    } else {
      window.gtdApi?.cleanupUnusedAttachments?.(0)?.catch(() => {});
    }
  };

  const confirmExitWithoutSaving = () => {
    setIsDiscardConfirmOpen(false);
    setIsFullscreen(false);
    skipUnmountSaveRef.current = true;
    window.gtdApi?.cleanupUnusedAttachments?.(0)?.catch(() => {});
    onBack();
  };

  const handleExitWithoutSaving = () => {
    const currentContent = (editorRef.current?.getMarkdown?.() ?? draftContent).trim();
    const hasUnsavedChanges =
      draftTitle.trim() !== savedSnapshot.title.trim() ||
      currentContent !== savedSnapshot.content.trim();

    if (hasUnsavedChanges) {
      setIsDiscardConfirmOpen(true);
      return;
    }

    confirmExitWithoutSaving();
  };

  const handleCopyNote = async () => {
    const rawContent = editorRef.current?.getMarkdown?.() ?? draftContent;
    const contentToCopy = stripNoteImageTagsForCopy(rawContent, language);
    const textToCopy = `${draftTitle}\n\n${contentToCopy}`.trim();
    if (navigator.clipboard && textToCopy) {
      await navigator.clipboard.writeText(textToCopy);
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), 2000);
    }
  };

  const saveDraftIfDirtyBeforeNav = async () => {
    const contentToSave = editorRef.current?.getMarkdown?.() ?? draftContent;
    if (
      autoSaveNotesOnExit &&
      draftTitle.trim() &&
      (draftTitle.trim() !== note.title || contentToSave !== (note.notes || ''))
    ) {
      if (window.gtdApi) {
        await window.gtdApi.updateTask(note.id, buildNoteSaveUpdates(note, draftTitle, contentToSave));
        await onTaskUpdated();
      }
    }
  };

  const handleOpenPage = async (pageId: string) => {
    await saveDraftIfDirtyBeforeNav();
    let target = allNotes.find(
      (t) => t.id === pageId && t.destination === 'notes' && !t.deleted_at
    );
    if (!target && window.gtdApi) {
      const fetched = await window.gtdApi.getTaskById(pageId);
      if (fetched && fetched.destination === 'notes' && !fetched.deleted_at) {
        target = fetched;
      }
    }
    if (target) {
      onSelectNote(target);
    }
  };

  const handleNavigateToAncestor = async (ancestorNote: Task) => {
    await saveDraftIfDirtyBeforeNav();
    onSelectNote(ancestorNote);
  };

  const handleCreateSubpage = async (title: string) => {
    if (!window.gtdApi) return;
    try {
      await saveDraftIfDirtyBeforeNav();
      const newPage = await window.gtdApi.createTask({
        title,
        destination: 'notes',
        parent_id: note.id,
        project_id: null,
        is_container: 0,
      });

      const linkMd = `[${title}](page://${newPage.id})`;

      if (createSubpageContext.range) {
        editorRef.current?.insertPageLink(newPage.id, title, undefined, createSubpageContext.range);
      } else if (typeof createSubpageContext.pos === 'number') {
        editorRef.current?.insertPageLink(newPage.id, title, createSubpageContext.pos);
      } else {
        editorRef.current?.insertPageLink(newPage.id, title);
      }
      const updatedMd =
        editorRef.current?.getMarkdown?.() ??
        (draftContent ? `${draftContent}\n\n${linkMd}` : linkMd);
      setDraftContent(updatedMd);
      await window.gtdApi.updateTask(note.id, { notes: updatedMd });
      await onTaskUpdated();
      showToast(isEn ? 'Subpage created' : 'Дочерняя страница создана', 'success');
    } catch (e) {
      console.error('Failed to create subpage:', e);
    }
  };

  const handleMovePage = async (pageId: string, newParentId: string | null) => {
    const page = allNotes.find((t) => t.id === pageId);
    if (!page || !window.gtdApi) return;
    const oldParentId = page.parent_id || null;
    if (oldParentId === newParentId) return;

    try {
      if (newParentId) {
        await window.gtdApi.updateTask(pageId, {
          parent_id: newParentId,
          is_pinned: 0,
          project_id: null,
        });
      } else {
        await window.gtdApi.updateTask(pageId, {
          parent_id: null,
          project_id: null,
        });
      }

      if (oldParentId) {
        const oldParent = allNotes.find((t) => t.id === oldParentId);
        if (oldParent && !oldParent.is_container && oldParent.notes) {
          const cleaned = oldParent.notes
            .replace(new RegExp(`\\[([^\\]]*)\\]\\(page:\\/\\/${pageId}\\)`, 'g'), '')
            .replace(/\n\s*\n\s*\n/g, '\n\n')
            .trim();
          await window.gtdApi.updateTask(oldParentId, { notes: cleaned });
          if (note.id === oldParentId) {
            setDraftContent(cleaned);
          }
        }
      }

      if (newParentId) {
        const newParent = allNotes.find((t) => t.id === newParentId);
        if (newParent && !newParent.is_container) {
          const linkMd = `[${page.title}](page://${pageId})`;
          const updated = newParent.notes ? `${newParent.notes}\n\n${linkMd}` : linkMd;
          await window.gtdApi.updateTask(newParentId, { notes: updated });
          if (note.id === newParentId) {
            setDraftContent(updated);
          }
        }
      }

      await onTaskUpdated();
      showToast(isEn ? 'Page moved' : 'Страница перемещена', 'success');
    } catch (e) {
      console.error('Failed to move page:', e);
    }
  };

  const handleRequestDeleteNote = (target: Task) => {
    const children = allNotes.filter(
      (t) => t.parent_id === target.id && t.destination === 'notes' && !t.deleted_at
    );
    if (children.length > 0) {
      setPageWithChildrenToDelete(target);
    } else {
      setNoteToDelete(target);
    }
  };

  const handleConfirmDelete = async () => {
    if (!window.gtdApi || !noteToDelete) return;
    try {
      const deletedId = noteToDelete.id;
      const parentId = noteToDelete.parent_id;
      await window.gtdApi.deleteTask(deletedId, false);

      const curDraft = draftContentRef.current || draftContent;
      const pageLinkRegex = new RegExp(`\\[([^\\]]*)\\]\\(page:\\/\\/${deletedId}\\)`, 'g');
      if (pageLinkRegex.test(curDraft)) {
        const cleaned = curDraft
          .replace(pageLinkRegex, '')
          .replace(/\n\s*\n\s*\n/g, '\n\n')
          .trim();
        setDraftContent(cleaned);
        draftContentRef.current = cleaned;
        await window.gtdApi.updateTask(note.id, { notes: cleaned });
      }

      if (parentId && parentId !== note.id) {
        const parent = allNotes.find((t) => t.id === parentId);
        if (parent && parent.notes) {
          const cleaned = parent.notes
            .replace(new RegExp(`\\[([^\\]]*)\\]\\(page:\\/\\/${deletedId}\\)`, 'g'), '')
            .replace(/\n\s*\n\s*\n/g, '\n\n')
            .trim();
          await window.gtdApi.updateTask(parent.id, { notes: cleaned });
        }
      }

      setNoteToDelete(null);
      if (note.id === deletedId) {
        skipUnmountSaveRef.current = true;
        onBack();
      }
      await onTaskUpdated();
      showToast(isEn ? 'Page moved to Trash' : 'Страница перемещена в «Мусор»', 'info');
    } catch (e) {
      console.error(e);
    }
  };

  const handleDeleteHierarchy = async (page: Task) => {
    if (!window.gtdApi) return;
    try {
      const queue = [page.id];
      const allIdsToDelete = [page.id];
      while (queue.length > 0) {
        const currId = queue.shift()!;
        for (const t of allNotes) {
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

      let curDraft = draftContentRef.current || draftContent;
      let modified = false;
      for (const id of allIdsToDelete) {
        const reg = new RegExp(`\\[([^\\]]*)\\]\\(page:\\/\\/${id}\\)`, 'g');
        if (reg.test(curDraft)) {
          curDraft = curDraft.replace(reg, '');
          modified = true;
        }
      }
      if (modified) {
        const cleaned = curDraft.replace(/\n\s*\n\s*\n/g, '\n\n').trim();
        setDraftContent(cleaned);
        draftContentRef.current = cleaned;
        await window.gtdApi.updateTask(note.id, { notes: cleaned });
      }

      if (page.parent_id && page.parent_id !== note.id) {
        const parent = allNotes.find((t) => t.id === page.parent_id);
        if (parent && parent.notes) {
          const cleaned = parent.notes
            .replace(new RegExp(`\\[([^\\]]*)\\]\\(page:\\/\\/${page.id}\\)`, 'g'), '')
            .replace(/\n\s*\n\s*\n/g, '\n\n')
            .trim();
          await window.gtdApi.updateTask(parent.id, { notes: cleaned });
        }
      }

      setPageWithChildrenToDelete(null);
      if (allIdsToDelete.includes(note.id)) {
        skipUnmountSaveRef.current = true;
        onBack();
      }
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
      const directChildren = allNotes.filter(
        (t) => t.parent_id === page.id && t.destination === 'notes' && !t.deleted_at
      );
      for (const child of directChildren) {
        await window.gtdApi.updateTask(child.id, { parent_id: page.parent_id || null });
      }

      await window.gtdApi.deleteTask(page.id, false);

      const curDraft = draftContentRef.current || draftContent;
      const reg = new RegExp(`\\[([^\\]]*)\\]\\(page:\\/\\/${page.id}\\)`, 'g');
      if (reg.test(curDraft)) {
        const cleaned = curDraft.replace(reg, '').replace(/\n\s*\n\s*\n/g, '\n\n').trim();
        setDraftContent(cleaned);
        draftContentRef.current = cleaned;
        await window.gtdApi.updateTask(note.id, { notes: cleaned });
      }

      if (page.parent_id && page.parent_id !== note.id) {
        const parent = allNotes.find((t) => t.id === page.parent_id);
        if (parent && parent.notes) {
          const cleaned = parent.notes
            .replace(new RegExp(`\\[([^\\]]*)\\]\\(page:\\/\\/${page.id}\\)`, 'g'), '')
            .replace(/\n\s*\n\s*\n/g, '\n\n')
            .trim();
          await window.gtdApi.updateTask(parent.id, { notes: cleaned });
        }
      }

      setPageWithChildrenToDelete(null);
      if (note.id === page.id) {
        skipUnmountSaveRef.current = true;
        onBack();
      }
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

  // Горячая клавиша Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isDiscardConfirmOpen) {
          e.preventDefault();
          e.stopPropagation();
          setIsDiscardConfirmOpen(false);
          return;
        }
        if (inNoteSearchOpen) {
          e.preventDefault();
          e.stopPropagation();
          setInNoteSearchOpen(false);
          setInNoteQuery('');
          return;
        }
        if (createSubpageOpen) {
          e.preventDefault();
          e.stopPropagation();
          setCreateSubpageOpen(false);
          return;
        }
        if (pageToMove) {
          e.preventDefault();
          e.stopPropagation();
          setPageToMove(null);
          return;
        }
        if (pageWithChildrenToDelete) {
          e.preventDefault();
          e.stopPropagation();
          setPageWithChildrenToDelete(null);
          return;
        }
        if (noteToDelete) {
          e.preventDefault();
          e.stopPropagation();
          setNoteToDelete(null);
          return;
        }
        if (isFullscreen) {
          e.preventDefault();
          e.stopPropagation();
          setIsFullscreen(false);
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        handleCloseNote();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    inNoteSearchOpen,
    isFullscreen,
    note.id,
    draftTitle,
    draftContent,
    noteToDelete,
    isDiscardConfirmOpen,
    createSubpageOpen,
    pageToMove,
    pageWithChildrenToDelete,
    autoSaveNotesOnExit,
    isEn,
  ]);

  // Горячая клавиша Ctrl+F / Cmd+F
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        (e.ctrlKey || e.metaKey) &&
        (e.key === 'f' || e.key === 'F' || e.key === 'а' || e.key === 'А')
      ) {
        e.preventDefault();
        setInNoteSearchOpen(true);
        setTimeout(() => {
          inNoteSearchInputRef.current?.focus();
          inNoteSearchInputRef.current?.select();
        }, 50);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Горячая клавиша Ctrl+S / Cmd+S / Ctrl+Enter
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isSaveKey =
        (e.ctrlKey || e.metaKey) &&
        (e.key === 's' ||
          e.key === 'S' ||
          e.key === 'ы' ||
          e.key === 'Ы' ||
          e.code === 'KeyS' ||
          e.key === 'Enter' ||
          e.code === 'Enter' ||
          e.code === 'NumpadEnter');
      if (isSaveKey) {
        e.preventDefault();
        handleSaveNote();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [note.id, draftTitle, draftContent]);

  const linkedProject = useMemo(() => {
    if (!note.project_id) return null;
    return projects.find((p) => p.id === note.project_id && !p.deleted_at) || null;
  }, [note.project_id, projects]);

  const effectiveRootBreadcrumbs: BreadcrumbRootItem[] = rootBreadcrumbs ?? [
    { label: t.pagesBreadcrumbRoot, onClick: handleCloseNote },
  ];

  const moveModalPages = useMemo(() => {
    if (moveRootId) {
      const subtreeIds = new Set(getNoteSubtreeIds(moveRootId, allNotes));
      return allNotes.filter((n) => subtreeIds.has(n.id) && n.id !== moveRootId);
    }
    if (projectContextId) {
      return allNotes.filter((n) => n.project_id === projectContextId);
    }
    return allNotes.filter((n) => !n.is_container);
  }, [allNotes, moveRootId, projectContextId]);

  return (
    <>
      <div
        className={`w-full max-w-6xl mx-auto space-y-5 animate-fadeIn ${
          isFullscreen ? 'h-full flex flex-col' : ''
        }`}
      >
        {/* Верхняя навигационная панель страницы заметки */}
        {!isFullscreen && (
          <div className="space-y-2 pb-3 border-b border-zinc-200 dark:border-zinc-800">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center flex-wrap gap-2.5">
                <button
                  onClick={handleCloseNote}
                  className="flex items-center space-x-2 px-3.5 py-2 rounded-2xl bg-zinc-100 dark:bg-[#222222] hover:bg-zinc-200 dark:hover:bg-[#2b2b2b] text-xs font-bold text-zinc-700 dark:text-zinc-200 transition-all cursor-pointer shadow-xs active:scale-95"
                  title={
                    backTooltip ||
                    (isEn ? 'Back (Esc)' : 'Назад (Esc)')
                  }
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>{backLabel || t.notesAll}</span>
                </button>
                <span className="text-xs text-zinc-400">|</span>
                <span className="text-xs text-zinc-400 flex items-center space-x-1">
                  <Calendar className="w-3.5 h-3.5" />
                  <span>
                    {t.notesCreated}: {formatDateDDMMYYYY(note.updated_at || note.created_at)}
                  </span>
                </span>
                {linkedProject && !projectContextId && (
                  <span className="inline-flex items-center space-x-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-full bg-zinc-100 dark:bg-[#222222] text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-800">
                    <FolderKanban className="w-3 h-3 text-zinc-500" />
                    <span className="truncate max-w-[160px]">{linkedProject.title}</span>
                    {onDetachFromProject && (
                      <button
                        type="button"
                        onClick={() => onDetachFromProject(note)}
                        className="ml-0.5 text-zinc-400 hover:text-rose-500 transition-colors cursor-pointer"
                        title={isEn ? 'Unlink from project' : 'Открепить от проекта'}
                      >
                        <Unlink className="w-3 h-3" />
                      </button>
                    )}
                  </span>
                )}
              </div>

              <div className="flex items-center space-x-2">
                {/* Группа действий редактирования */}
                <div className="flex items-center bg-zinc-100 dark:bg-[#222222] p-1 rounded-2xl border border-zinc-200 dark:border-zinc-800 space-x-1 shadow-2xs">
                  <button
                    type="button"
                    onClick={() => editorRef.current?.undo()}
                    className="p-2 rounded-xl text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white hover:bg-white dark:hover:bg-[#2c2c2c] transition-all cursor-pointer shadow-2xs active:scale-90"
                    title={isEn ? 'Undo (Ctrl+Z)' : 'Отменить (Ctrl+Z)'}
                  >
                    <Undo2 className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => editorRef.current?.redo()}
                    className="p-2 rounded-xl text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white hover:bg-white dark:hover:bg-[#2c2c2c] transition-all cursor-pointer shadow-2xs active:scale-90"
                    title={
                      isEn ? 'Redo (Ctrl+Y / Ctrl+Shift+Z)' : 'Повторить (Ctrl+Y / Ctrl+Shift+Z)'
                    }
                  >
                    <Redo2 className="w-4 h-4" />
                  </button>

                  <div className="w-[1px] h-4 bg-zinc-200 dark:bg-zinc-700/80 mx-0.5" />

                  <button
                    type="button"
                    onClick={handleCopyNote}
                    className="p-2 rounded-xl text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white hover:bg-white dark:hover:bg-[#2c2c2c] transition-all cursor-pointer shadow-2xs active:scale-90"
                    title={
                      isCopied
                        ? isEn
                          ? 'Copied!'
                          : 'Скопировано!'
                        : isEn
                        ? 'Copy text'
                        : 'Скопировать текст'
                    }
                  >
                    {isCopied ? (
                      <Check className="w-4 h-4 text-emerald-500" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleSaveNote}
                    disabled={isSaving || !draftTitle.trim()}
                    className={`p-2 rounded-xl transition-all cursor-pointer shadow-2xs active:scale-90 ${
                      saveSuccess
                        ? 'bg-emerald-500 text-white'
                        : 'bg-zinc-900 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-zinc-900 disabled:opacity-40'
                    }`}
                    title={
                      saveSuccess
                        ? isEn
                          ? 'Saved!'
                          : 'Сохранено!'
                        : isSaving
                        ? isEn
                          ? 'Saving...'
                          : 'Сохранение...'
                        : isEn
                        ? 'Save note (Ctrl+S)'
                        : 'Сохранить заметку (Ctrl+S)'
                    }
                  >
                    {saveSuccess ? <Check className="w-4 h-4" /> : <Save className="w-4 h-4" />}
                  </button>
                </div>

                {onDetachFromProject && linkedProject && (
                  <button
                    type="button"
                    onClick={() => onDetachFromProject(note)}
                    className="flex items-center space-x-1.5 px-3.5 py-2 rounded-2xl border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-[#282828] text-xs font-semibold text-zinc-600 dark:text-zinc-300 transition-all cursor-pointer shadow-xs active:scale-95"
                    title={
                      isEn
                        ? 'Unlink from project (note remains in Notes)'
                        : 'Открепить от проекта (заметка сохранится в «Заметках»)'
                    }
                  >
                    <Unlink className="w-3.5 h-3.5" />
                    <span>{isEn ? 'Unlink' : 'Открепить'}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleExitWithoutSaving}
                  className="flex items-center space-x-1.5 px-3.5 py-2 rounded-2xl border border-zinc-200 dark:border-zinc-700 hover:bg-rose-50 hover:border-rose-300 dark:hover:bg-rose-950/40 dark:hover:border-rose-900 text-xs font-semibold text-zinc-600 hover:text-rose-600 dark:text-zinc-300 dark:hover:text-rose-400 transition-all cursor-pointer shadow-xs active:scale-95"
                  title={isEn ? 'Discard changes and exit' : 'Выйти без сохранения изменений'}
                >
                  <X className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Discard' : 'Выйти без сохранения'}</span>
                </button>
              </div>
            </div>

            {/* Хлебные крошки и навигация назад к родительской странице */}
            <div className="flex items-center space-x-1.5 text-xs text-zinc-500 dark:text-zinc-400 pt-1 overflow-x-auto scrollbar-none">
              {breadcrumbs.length > 1 && (
                <button
                  type="button"
                  onClick={() => handleNavigateToAncestor(breadcrumbs[breadcrumbs.length - 2])}
                  className="flex items-center space-x-1 px-2.5 py-1 rounded-xl bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 font-bold text-[11px] transition-colors mr-1 cursor-pointer shrink-0 shadow-2xs"
                  title={t.pagesBackToParent}
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>{t.pagesBackToParent}</span>
                </button>
              )}
              {effectiveRootBreadcrumbs.map((rc, idx) => (
                <React.Fragment key={idx}>
                  {idx > 0 && <ChevronRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" />}
                  <button
                    type="button"
                    onClick={rc.onClick}
                    className="hover:text-zinc-900 dark:hover:text-zinc-100 font-semibold transition-colors cursor-pointer flex items-center space-x-1 shrink-0 truncate max-w-[180px]"
                  >
                    <span>{rc.label}</span>
                  </button>
                </React.Fragment>
              ))}
              {breadcrumbs.map((crumb, idx) => (
                <React.Fragment key={crumb.id}>
                  <ChevronRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                  {idx === breadcrumbs.length - 1 ? (
                    <span className="font-bold text-zinc-900 dark:text-zinc-100 truncate max-w-[200px] shrink-0">
                      {crumb.title || (isEn ? 'Untitled' : 'Без названия')}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleNavigateToAncestor(crumb)}
                      className="hover:text-zinc-900 dark:hover:text-zinc-100 font-medium transition-colors cursor-pointer truncate max-w-[150px] shrink-0"
                    >
                      {crumb.title || (isEn ? 'Untitled' : 'Без названия')}
                    </button>
                  )}
                </React.Fragment>
              ))}
            </div>
          </div>
        )}

        {/* Панель поиска внутри заметки (Ctrl+F) */}
        {inNoteSearchOpen && (
          <ModalPortal>
            <div
              className="fixed top-16 right-6 sm:right-10 z-[60] p-3 rounded-2xl bg-white/95 dark:bg-[#242426]/95 backdrop-blur-md border border-zinc-200/90 dark:border-zinc-700/90 shadow-2xl animate-fadeIn flex items-center justify-between gap-3 max-w-sm sm:max-w-md w-[calc(100%-3rem)] sm:w-auto"
              style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
            >
            <div className="flex items-center space-x-2.5 flex-1 max-w-md">
              <Search className="w-4 h-4 text-zinc-400 shrink-0" />
              <input
                ref={inNoteSearchInputRef}
                type="text"
                value={inNoteQuery}
                onChange={(e) => handleQueryChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (e.shiftKey) handlePrevMatch();
                    else handleNextMatch();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setInNoteSearchOpen(false);
                    setInNoteQuery('');
                  }
                }}
                placeholder={isEn ? 'Find in note...' : 'Поиск в тексте заметки...'}
                className="w-full bg-transparent text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none font-medium"
              />
            </div>

            <div className="flex items-center space-x-2 shrink-0 text-xs">
              <span className="text-[11px] text-zinc-400 font-mono">
                {inNoteQuery.trim()
                  ? inNoteMatchesCount > 0
                    ? isEn
                      ? `${activeMatchIndex + 1} of ${inNoteMatchesCount}`
                      : `${activeMatchIndex + 1} из ${inNoteMatchesCount}`
                    : isEn
                    ? 'Not found'
                    : 'Не найдено'
                  : ''}
              </span>
              <button
                type="button"
                onClick={handlePrevMatch}
                disabled={!inNoteQuery.trim() || inNoteMatchesCount === 0}
                className="p-1.5 rounded-lg hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-600 dark:text-zinc-300 disabled:opacity-30 cursor-pointer"
                title={isEn ? 'Previous (Shift+Enter)' : 'Предыдущее (Shift+Enter)'}
              >
                <ChevronUp className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleNextMatch}
                disabled={!inNoteQuery.trim() || inNoteMatchesCount === 0}
                className="p-1.5 rounded-lg hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-600 dark:text-zinc-300 disabled:opacity-30 cursor-pointer"
                title={isEn ? 'Next (Enter)' : 'Следующее (Enter)'}
              >
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setInNoteSearchOpen(false);
                  setInNoteQuery('');
                }}
                className="p-1.5 rounded-lg hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
                title={isEn ? 'Close search (Esc)' : 'Закрыть поиск (Esc)'}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
          </ModalPortal>
        )}

        {/* Рабочая область заметки */}
        <div
          className={`transition-all duration-300 ease-in-out ${
            isFullscreen
              ? 'fixed top-14 bottom-0 left-64 right-0 z-[45] bg-white dark:bg-[#191919] p-6 md:p-8 overflow-y-auto animate-fadeIn'
              : 'bg-white dark:bg-[#1f1f1f] border border-zinc-200 dark:border-zinc-800 rounded-3xl p-6 md:p-8 shadow-sm space-y-4'
          }`}
        >
          {!isFullscreen && (
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-zinc-400 mb-1">
                {t.notesTitleLabel}
              </label>
              <input
                type="text"
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    (e.ctrlKey || e.metaKey) &&
                    (e.key === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter')
                  ) {
                    e.preventDefault();
                    handleSaveNote();
                  }
                }}
                placeholder={t.notesTitlePlaceholder}
                className="w-full text-xl md:text-2xl font-black bg-transparent border-b border-zinc-200 dark:border-zinc-800 pb-2 text-zinc-900 dark:text-zinc-50 focus:outline-none focus:border-zinc-400 dark:focus:border-zinc-600 transition-colors placeholder:text-zinc-400"
              />
            </div>
          )}

          <div className={isFullscreen ? 'w-full' : 'space-y-1.5 pt-1'}>
            <MarkdownNoteEditor
              key={note.id}
              ref={editorRef}
              value={draftContent}
              onChange={(val) => setDraftContent(val)}
              onSave={handleSaveNote}
              placeholder={t.notesContentPlaceholder}
              searchTerm={inNoteSearchOpen ? inNoteQuery : ''}
              activeMatchIndex={activeMatchIndex}
              isFullscreen={isFullscreen}
              onToggleFullscreen={() => setIsFullscreen((prev) => !prev)}
              language={language}
              childPages={currentChildPages}
              onOpenPage={handleOpenPage}
              onRequestCreatePageAtPos={(pos, selectedText, range) => {
                setCreateSubpageContext({ pos, selectedText, range });
                setCreateSubpageOpen(true);
              }}
              onCreateChildPage={() => {
                setCreateSubpageContext({});
                setCreateSubpageOpen(true);
              }}
              onPageContextMenu={(e, p) =>
                setPageContextMenu({ x: e.clientX, y: e.clientY, page: p })
              }
            />
          </div>
        </div>
      </div>

      {/* Модальное окно предупреждения при выходе без сохранения */}
      {isDiscardConfirmOpen && (
        <ModalPortal>
          <div
            className="fixed inset-0 !m-0 z-[120] flex items-center justify-center bg-black/60 backdrop-blur-xs select-none p-4 animate-fadeIn"
            style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
            onClick={() => setIsDiscardConfirmOpen(false)}
          >
            <div
              className="bg-white dark:bg-[#222222] text-zinc-900 dark:text-zinc-100 rounded-3xl shadow-2xl w-full max-w-sm p-6 border border-zinc-200 dark:border-zinc-700 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start space-x-3.5">
                <div className="w-10 h-10 rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h4 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
                    {t.notesDiscardTitle}
                  </h4>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                    {t.notesDiscardDesc}
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end space-x-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsDiscardConfirmOpen(false)}
                  className="px-4 py-2 rounded-full text-xs font-semibold text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                >
                  {t.cancel}
                </button>
                <button
                  type="button"
                  onClick={confirmExitWithoutSaving}
                  className="px-4 py-2 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold shadow-xs transition-all cursor-pointer active:scale-95"
                >
                  {t.notesDiscardConfirmBtn}
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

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

      {/* Модальное окно создания подстраницы */}
      <CreateSubpageModal
        isOpen={createSubpageOpen}
        initialTitle={createSubpageContext.selectedText || ''}
        onClose={() => {
          setCreateSubpageOpen(false);
          setCreateSubpageContext({});
        }}
        onCreate={handleCreateSubpage}
        language={language}
      />

      {/* Модальное окно перемещения страницы */}
      {pageToMove && (
        <MovePageModal
          page={pageToMove}
          allPages={moveModalPages}
          rootContainerId={moveRootId || null}
          rootContainerLabel={isEn ? 'Materials (root)' : 'Материалы (корень)'}
          isOpen={Boolean(pageToMove)}
          onClose={() => setPageToMove(null)}
          onMove={handleMovePage}
          language={language}
        />
      )}

      {/* Модальное окно удаления страницы с дочерними страницами */}
      {pageWithChildrenToDelete && (
        <DeletePageModal
          page={pageWithChildrenToDelete}
          childCount={
            allNotes.filter(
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

      {/* Контекстное меню для дочерних страниц */}
      {pageContextMenu && (
        <PageContextMenu
          x={pageContextMenu.x}
          y={pageContextMenu.y}
          pageId={pageContextMenu.page.id}
          pageTitle={pageContextMenu.page.title}
          isOpen={Boolean(pageContextMenu)}
          onClose={() => setPageContextMenu(null)}
          onOpenPage={handleOpenPage}
          onMovePage={(id) => {
            const target = allNotes.find((t) => t.id === id);
            if (target) setPageToMove(target);
          }}
          onDeletePage={(id) => {
            const target = allNotes.find((t) => t.id === id) || pageContextMenu.page;
            if (target) handleRequestDeleteNote(target);
          }}
          language={language}
        />
      )}
    </>
  );
};
