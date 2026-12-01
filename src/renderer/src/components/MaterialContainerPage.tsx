import React, { useState, useEffect, useMemo } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  FolderKanban,
  Unlink,
  Lock,
  ExternalLink,
} from 'lucide-react';
import { Project, Task } from '@shared/types';
import { Language, translations } from '../i18n/translations';
import { MaterialsTree } from './MaterialsTree';
import { CreateSubpageModal } from './CreateSubpageModal';
import { AttachNoteModal } from './AttachNoteModal';
import { MovePageModal } from './MovePageModal';
import { DeletePageModal } from './DeletePageModal';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';
import { PageContextMenu } from './PageContextMenu';
import { useToast } from './ToastNotification';
import {
  getProjectContainerState,
  getContainerLinkedProject,
  getContainerPagesCount,
  detachProjectMaterialContainer,
  attachNoteIntoContainer,
  getNoteSubtreeIds,
} from '../utils/projectMaterials';

interface MaterialContainerPageProps {
  container: Task;
  allNotes: Task[];
  projects: Project[];
  trashProjects: Project[];
  onBack: () => void;
  onOpenPage: (page: Task) => void;
  onOpenProject?: (projectId: string) => void;
  onTaskUpdated: () => Promise<void>;
  language?: Language;
}

export const MaterialContainerPage: React.FC<MaterialContainerPageProps> = ({
  container,
  allNotes,
  projects,
  trashProjects,
  onBack,
  onOpenPage,
  onOpenProject,
  onTaskUpdated,
  language = 'ru',
}) => {
  const { showToast } = useToast();
  const t = translations[language] || translations.ru;
  const isEn = language === 'en';

  const visualState = useMemo(
    () => getProjectContainerState(container, projects, trashProjects),
    [container, projects, trashProjects]
  );
  const linkedProject = useMemo(
    () => getContainerLinkedProject(container, projects, trashProjects),
    [container, projects, trashProjects]
  );

  const [createTargetParentId, setCreateTargetParentId] = useState<string | null>(null);
  const [isAttachOpen, setIsAttachOpen] = useState(false);
  const [pageToMove, setPageToMove] = useState<Task | null>(null);
  const [pageToDelete, setPageToDelete] = useState<Task | null>(null);
  const [pageWithChildrenToDelete, setPageWithChildrenToDelete] = useState<Task | null>(null);
  const [isContainerDeleteOpen, setIsContainerDeleteOpen] = useState(false);
  const [pageContextMenu, setPageContextMenu] = useState<{
    x: number;
    y: number;
    page: Task;
  } | null>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (createTargetParentId) {
          e.preventDefault();
          e.stopPropagation();
          setCreateTargetParentId(null);
        } else if (isAttachOpen) {
          e.preventDefault();
          e.stopPropagation();
          setIsAttachOpen(false);
        } else if (pageToMove) {
          e.preventDefault();
          e.stopPropagation();
          setPageToMove(null);
        } else if (pageWithChildrenToDelete) {
          e.preventDefault();
          e.stopPropagation();
          setPageWithChildrenToDelete(null);
        } else if (isContainerDeleteOpen) {
          e.preventDefault();
          e.stopPropagation();
          setIsContainerDeleteOpen(false);
        } else if (pageToDelete) {
          e.preventDefault();
          e.stopPropagation();
          setPageToDelete(null);
        } else {
          e.preventDefault();
          e.stopPropagation();
          onBack();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    createTargetParentId,
    isAttachOpen,
    pageToMove,
    pageWithChildrenToDelete,
    isContainerDeleteOpen,
    pageToDelete,
    onBack,
  ]);

  const handleCreatePage = async (title: string) => {
    if (!window.gtdApi || !createTargetParentId) return;
    try {
      const created = await window.gtdApi.createTask({
        title,
        destination: 'notes',
        parent_id: createTargetParentId,
        project_id: null,
        is_container: 0,
      });
      if (createTargetParentId !== container.id) {
        const parentNote = allNotes.find((n) => n.id === createTargetParentId);
        if (parentNote) {
          const linkMd = `[${title}](page://${created.id})`;
          const updatedMd = parentNote.notes ? `${parentNote.notes}\n\n${linkMd}` : linkMd;
          await window.gtdApi.updateTask(parentNote.id, { notes: updatedMd });
        }
      }
      await onTaskUpdated();
      onOpenPage(created);
      showToast(isEn ? 'Page created' : 'Страница создана', 'success');
    } catch (e) {
      console.error('Failed to create page in container:', e);
    }
  };

  const handleAttachExisting = async (note: Task) => {
    await attachNoteIntoContainer(note, container.id, allNotes);
    await onTaskUpdated();
    showToast(
      isEn
        ? `Note "${note.title}" moved into Materials`
        : `Заметка «${note.title}» добавлена в материалы`,
      'success'
    );
  };

  const handleMovePage = async (pageId: string, newParentId: string | null) => {
    const page = allNotes.find((t) => t.id === pageId);
    if (!page || !window.gtdApi) return;
    const oldParentId = page.parent_id || null;
    if (oldParentId === newParentId) return;

    try {
      await window.gtdApi.updateTask(pageId, {
        parent_id: newParentId,
        is_pinned: 0,
        project_id: null,
      });

      if (oldParentId && oldParentId !== container.id) {
        const oldParent = allNotes.find((t) => t.id === oldParentId);
        if (oldParent && oldParent.notes) {
          const cleaned = oldParent.notes
            .replace(new RegExp(`\\[([^\\]]*)\\]\\(page:\\/\\/${pageId}\\)`, 'g'), '')
            .replace(/\n\s*\n\s*\n/g, '\n\n')
            .trim();
          await window.gtdApi.updateTask(oldParentId, { notes: cleaned });
        }
      }

      if (newParentId && newParentId !== container.id) {
        const newParent = allNotes.find((t) => t.id === newParentId);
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

  const handleRequestDeletePage = (page: Task) => {
    const children = allNotes.filter(
      (n) => n.parent_id === page.id && n.destination === 'notes' && !n.deleted_at
    );
    if (children.length > 0) {
      setPageWithChildrenToDelete(page);
    } else {
      setPageToDelete(page);
    }
  };

  const handleConfirmDeletePage = async () => {
    if (!window.gtdApi || !pageToDelete) return;
    try {
      const deletedId = pageToDelete.id;
      const parentId = pageToDelete.parent_id;
      await window.gtdApi.deleteTask(deletedId, false);
      if (parentId && parentId !== container.id) {
        const parent = allNotes.find((n) => n.id === parentId);
        if (parent && parent.notes) {
          const cleaned = parent.notes
            .replace(new RegExp(`\\[([^\\]]*)\\]\\(page:\\/\\/${deletedId}\\)`, 'g'), '')
            .replace(/\n\s*\n\s*\n/g, '\n\n')
            .trim();
          await window.gtdApi.updateTask(parent.id, { notes: cleaned });
        }
      }
      setPageToDelete(null);
      await onTaskUpdated();
      showToast(isEn ? 'Page moved to Trash' : 'Страница перемещена в «Мусор»', 'info');
    } catch (e) {
      console.error(e);
    }
  };

  const handleDeleteHierarchy = async (page: Task) => {
    if (!window.gtdApi) return;
    try {
      const ids = getNoteSubtreeIds(page.id, allNotes);
      for (const id of ids) {
        await window.gtdApi.deleteTask(id, false);
      }
      if (page.parent_id && page.parent_id !== container.id) {
        const parent = allNotes.find((n) => n.id === page.parent_id);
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
      console.error(e);
    }
  };

  const handleDeletePromoteChildren = async (page: Task) => {
    if (!window.gtdApi) return;
    try {
      const children = allNotes.filter(
        (n) => n.parent_id === page.id && n.destination === 'notes' && !n.deleted_at
      );
      for (const child of children) {
        await window.gtdApi.updateTask(child.id, { parent_id: page.parent_id || container.id });
      }
      await window.gtdApi.deleteTask(page.id, false);
      if (page.parent_id && page.parent_id !== container.id) {
        const parent = allNotes.find((n) => n.id === page.parent_id);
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
      console.error(e);
    }
  };

  const handleDetach = async () => {
    try {
      const unlinkedTitle = linkedProject
        ? `${linkedProject.title} — ${isEn ? 'Materials' : 'Материалы'}`
        : container.title;
      await detachProjectMaterialContainer(container, unlinkedTitle);
      await onTaskUpdated();
      showToast(
        isEn
          ? 'Container unlinked from project and converted into a regular note'
          : 'Контейнер отвязан от проекта и преобразован в обычную заметку',
        'success'
      );
    } catch (e) {
      console.error('Failed to detach container:', e);
    }
  };

  const handleRequestDeleteContainer = () => {
    const pagesCount = getContainerPagesCount(container.id, allNotes);
    if (pagesCount > 0) {
      showToast(t.materialsDeleteEmptyDisabled, 'error');
      return;
    }
    setIsContainerDeleteOpen(true);
  };

  const handleConfirmDeleteContainer = async () => {
    if (!window.gtdApi) return;
    const pagesCount = getContainerPagesCount(container.id, allNotes);
    if (pagesCount > 0) {
      setIsContainerDeleteOpen(false);
      showToast(t.materialsDeleteEmptyDisabled, 'error');
      return;
    }
    try {
      await window.gtdApi.deleteTask(container.id, false);
      setIsContainerDeleteOpen(false);
      onBack();
      await onTaskUpdated();
      showToast(
        isEn ? 'Empty "Materials" page moved to Trash' : 'Пустая страница «Материалы» перемещена в «Мусор»',
        'info'
      );
    } catch (e) {
      console.error('Failed to delete empty materials container:', e);
      showToast(t.materialsDeleteEmptyDisabled, 'error');
    }
  };

  const badgeStyle =
    visualState === 'active'
      ? 'bg-zinc-100 dark:bg-zinc-800/90 text-[#191919] dark:text-white border-zinc-300 dark:border-zinc-700'
      : visualState === 'deleted'
      ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-900/60'
      : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700';

  const stateLabel =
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

  return (
    <>
      <div className="w-full max-w-6xl mx-auto space-y-5 animate-fadeIn">
        {/* Верхняя панель навигации */}
        <div className="space-y-2 pb-3 border-b border-zinc-200 dark:border-zinc-800">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center flex-wrap gap-2.5">
              <button
                type="button"
                onClick={onBack}
                className="flex items-center space-x-2 px-3.5 py-2 rounded-2xl bg-zinc-100 dark:bg-[#222222] hover:bg-zinc-200 dark:hover:bg-[#2b2b2b] text-xs font-bold text-zinc-700 dark:text-zinc-200 transition-all cursor-pointer shadow-xs active:scale-95"
                title={isEn ? 'Back to all notes (Esc)' : 'Вернуться ко всем заметкам (Esc)'}
              >
                <ArrowLeft className="w-4 h-4" />
                <span>{t.notesAll}</span>
              </button>

              <span
                className={`inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-full text-xs font-bold border ${badgeStyle}`}
              >
                <FolderKanban className="w-3.5 h-3.5" />
                <span>{stateLabel}</span>
              </span>
            </div>

            <div className="flex items-center space-x-2">
              {linkedProject && visualState !== 'deleted' && onOpenProject && (
                <button
                  type="button"
                  onClick={() => onOpenProject(linkedProject.id)}
                  className="flex items-center space-x-1.5 px-3.5 py-2 rounded-2xl bg-zinc-100 dark:bg-[#222222] hover:bg-zinc-200 dark:hover:bg-[#2b2b2b] border border-zinc-200 dark:border-zinc-800 text-xs font-bold text-zinc-700 dark:text-zinc-200 transition-all cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Open project' : 'Открыть проект'}</span>
                </button>
              )}

              {visualState !== 'active' && (
                <button
                  type="button"
                  onClick={handleDetach}
                  className="flex items-center space-x-1.5 px-4 py-2 rounded-2xl bg-zinc-900 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-zinc-900 text-xs font-bold shadow-xs transition-all cursor-pointer active:scale-95"
                  title={
                    isEn
                      ? 'Unlink from project and convert into a regular note'
                      : 'Отвязать от проекта — станет обычной заметкой с сохранением всех вложенных страниц'
                  }
                >
                  <Unlink className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Unlink from project' : 'Отвязать от проекта'}</span>
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center space-x-1.5 text-xs text-zinc-500 dark:text-zinc-400 pt-1">
            <button
              type="button"
              onClick={onBack}
              className="hover:text-zinc-900 dark:hover:text-zinc-100 font-semibold transition-colors cursor-pointer"
            >
              {t.pagesBreadcrumbRoot}
            </button>
            <ChevronRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            <span className="font-bold text-zinc-900 dark:text-zinc-100 truncate">
              {container.title}
            </span>
          </div>
        </div>

        {/* Основная карточка контейнера (только иерархия страниц, без текстового редактора) */}
        <div className="bg-white dark:bg-[#1f1f1f] border border-zinc-200 dark:border-zinc-800 rounded-3xl p-6 shadow-xs space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-xl font-black tracking-tight text-zinc-900 dark:text-zinc-50">
                {container.title}
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 flex items-center space-x-1.5">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {isEn
                    ? 'Root container for project materials. Add and organize nested pages below; plain text editing on the container itself is disabled.'
                    : 'Корневой контейнер материалов проекта. Создавайте и организуйте вложенные страницы ниже — редактирование обычного текста внутри самого контейнера отключено.'}
                </span>
              </p>
            </div>
          </div>

          <MaterialsTree
            container={container}
            allNotes={allNotes}
            visualState={visualState}
            projectTitle={linkedProject?.title}
            onOpenPage={onOpenPage}
            onCreatePageInside={(parentId) => setCreateTargetParentId(parentId)}
            onAttachExistingNote={() => setIsAttachOpen(true)}
            onMovePage={(p) => setPageToMove(p)}
            onDeletePage={handleRequestDeletePage}
            onDetachContainer={visualState !== 'active' ? handleDetach : undefined}
            onDeleteContainer={handleRequestDeleteContainer}
            onPageContextMenu={(e, p) =>
              setPageContextMenu({ x: e.clientX, y: e.clientY, page: p })
            }
            language={language}
          />
        </div>
      </div>

      {/* Создание новой страницы или подстраницы внутри контейнера */}
      <CreateSubpageModal
        isOpen={Boolean(createTargetParentId)}
        modalTitle={
          createTargetParentId === container.id
            ? isEn
              ? 'New material page'
              : 'Новая страница материалов'
            : undefined
        }
        placeholder={isEn ? 'Page title...' : 'Название страницы...'}
        onClose={() => setCreateTargetParentId(null)}
        onCreate={handleCreatePage}
        language={language}
      />

      {/* Прикрепление существующей заметки внутрь контейнера */}
      <AttachNoteModal
        isOpen={isAttachOpen}
        containerId={container.id}
        allNotes={allNotes}
        projects={projects}
        onClose={() => setIsAttachOpen(false)}
        onAttach={handleAttachExisting}
        language={language}
      />

      {/* Перемещение страницы */}
      {pageToMove && (
        <MovePageModal
          page={pageToMove}
          allPages={allNotes}
          isOpen={Boolean(pageToMove)}
          onClose={() => setPageToMove(null)}
          onMove={handleMovePage}
          language={language}
        />
      )}

      {/* Подтверждение удаления пустой корневой страницы «Материалы» */}
      <ConfirmDeleteModal
        isOpen={isContainerDeleteOpen}
        title={container.title}
        description={t.materialsDeleteConfirmDesc}
        confirmText={isEn ? 'Move to Trash' : 'Удалить в корзину'}
        onClose={() => setIsContainerDeleteOpen(false)}
        onConfirm={handleConfirmDeleteContainer}
        language={language}
      />

      {/* Подтверждение удаления страницы */}
      <ConfirmDeleteModal
        isOpen={Boolean(pageToDelete)}
        title={pageToDelete?.title || ''}
        description={
          isEn ? 'The page will be moved to Trash.' : 'Страница будет перемещена в раздел «Мусор».'
        }
        confirmText={isEn ? 'Move to Trash' : 'Удалить в корзину'}
        onClose={() => setPageToDelete(null)}
        onConfirm={handleConfirmDeletePage}
        language={language}
      />

      {/* Удаление страницы с дочерними страницами */}
      {pageWithChildrenToDelete && (
        <DeletePageModal
          page={pageWithChildrenToDelete}
          childCount={
            allNotes.filter(
              (n) =>
                n.parent_id === pageWithChildrenToDelete.id &&
                n.destination === 'notes' &&
                !n.deleted_at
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

      {/* Контекстное меню страницы */}
      {pageContextMenu && (
        <PageContextMenu
          x={pageContextMenu.x}
          y={pageContextMenu.y}
          pageId={pageContextMenu.page.id}
          pageTitle={pageContextMenu.page.title}
          isOpen={Boolean(pageContextMenu)}
          onClose={() => setPageContextMenu(null)}
          onOpenPage={(id) => {
            const target = allNotes.find((n) => n.id === id);
            if (target) onOpenPage(target);
          }}
          onMovePage={(id) => {
            const target = allNotes.find((n) => n.id === id);
            if (target) setPageToMove(target);
          }}
          onDeletePage={(id) => {
            const target = allNotes.find((n) => n.id === id) || pageContextMenu.page;
            if (target) handleRequestDeletePage(target);
          }}
          language={language}
        />
      )}
    </>
  );
};
