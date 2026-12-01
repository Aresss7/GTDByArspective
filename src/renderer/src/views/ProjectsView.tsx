import React, { useState, useMemo, useRef, useEffect } from 'react';
import { FolderKanban, Search, Pin, GripVertical, FileText } from 'lucide-react';
import { Project, Task } from '@shared/types';
import { matchesSearch } from '@shared/searchEngine';
import { ProjectDetailView } from './ProjectDetailView';
import { ProjectContextMenu } from '../components/ProjectContextMenu';
import { ConfirmDeleteModal } from '../components/ConfirmDeleteModal';
import { useToast } from '../components/ToastNotification';
import { Language, translations } from '../i18n/translations';
import {
  getProjectSteps,
  getProjectMaterialContainer,
  getContainerPagesCount,
} from '../utils/projectMaterials';

interface ProjectsViewProps {
  projects: Project[];
  tasks: Task[];
  onOpenCreateProject: () => void;
  onRefreshData: () => Promise<void>;
  onProcessTask?: (task: Task) => void;
  searchQuery?: string;
  language?: Language;
  autoSaveNotesOnExit?: boolean;
  resetSignal?: number;
}

export const ProjectsView: React.FC<ProjectsViewProps> = ({
  projects,
  tasks,
  onOpenCreateProject,
  onRefreshData,
  onProcessTask,
  searchQuery = '',
  language = 'ru',
  autoSaveNotesOnExit = true,
  resetSignal = 0,
}) => {
  const [localSearch, setLocalSearch] = useState(searchQuery);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);

  const prevResetSignalRef = useRef(resetSignal);
  useEffect(() => {
    if (resetSignal !== prevResetSignalRef.current) {
      prevResetSignalRef.current = resetSignal;
      setSelectedProjectId(null);
    }
  }, [resetSignal]);

  const t = translations[language] || translations.ru;
  const isEn = language === 'en';

  // Контекстное меню ПКМ
  const [contextMenuPos, setContextMenuPos] = useState<{ x: number; y: number } | null>(null);
  const [contextMenuProject, setContextMenuProject] = useState<Project | null>(null);
  const [projectToDelete, setProjectToDelete] = useState<Project | null>(null);

  const { showToast } = useToast();

  const effectiveSearch = localSearch.trim() || searchQuery.trim();

  // В разделе «Проекты» отображаются только активные проекты
  const activeProjects = projects.filter((p) => p.status === 'active' && !p.deleted_at);

  const filteredProjects = activeProjects.filter((p) => matchesSearch(p, effectiveSearch));

  // Закрепленные проекты идут первыми, затем по ручной позиции (position > 0), затем по дате создания
  const sortedProjects = useMemo(() => {
    return [...filteredProjects].sort((a, b) => {
      const aPin = Boolean(a.is_pinned) ? 1 : 0;
      const bPin = Boolean(b.is_pinned) ? 1 : 0;
      if (aPin !== bPin) return bPin - aPin;
      const posA = typeof a.position === 'number' && a.position > 0 ? a.position : null;
      const posB = typeof b.position === 'number' && b.position > 0 ? b.position : null;
      if (posA !== null && posB !== null) {
        if (posA !== posB) return posA - posB;
      } else if (posA !== null && posB === null) {
        return 1;
      } else if (posA === null && posB !== null) {
        return -1;
      }
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  }, [filteredProjects]);

  const draggedProjectIdRef = useRef<string | null>(null);
  const [draggingProjectId, setDraggingProjectId] = useState<string | null>(null);
  const [dragOverProjectId, setDragOverProjectId] = useState<string | null>(null);

  const handleReorderProjects = async (sourceId: string, targetId: string) => {
    if (sourceId === targetId || !window.gtdApi) return;
    const fromIndex = sortedProjects.findIndex((p) => p.id === sourceId);
    const toIndex = sortedProjects.findIndex((p) => p.id === targetId);
    if (fromIndex === -1 || toIndex === -1) return;

    const reordered = [...sortedProjects];
    const [moved] = reordered.splice(fromIndex, 1);
    reordered.splice(toIndex, 0, moved);

    try {
      await Promise.all(
        reordered.map((p, i) => {
          const newPos = (i + 1) * 1000;
          return window.gtdApi.updateProject(p.id, { position: newPos });
        })
      );
      await onRefreshData();
    } catch (e) {
      console.error('Failed to reorder projects:', e);
    }
  };

  const handleContextMenu = (e: React.MouseEvent, project: Project) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenuProject(project);
    setContextMenuPos({ x: e.clientX, y: e.clientY });
  };

  const handleTogglePin = async (project: Project, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (!window.gtdApi) return;
    try {
      const isPinned = Boolean(project.is_pinned);
      await window.gtdApi.updateProject(project.id, { is_pinned: isPinned ? 0 : 1 });
      await onRefreshData();
      showToast(
        isPinned
          ? (isEn ? 'Project unpinned' : 'Проект откреплён')
          : (isEn ? 'Project pinned' : 'Проект закреплён'),
        'info'
      );
    } catch (err) {
      console.error(err);
    }
  };

  const handleToggleStatus = async (project: Project) => {
    if (!window.gtdApi) return;
    try {
      const isCompleted = project.status === 'completed';
      const newStatus = isCompleted ? 'active' : 'completed';
      await window.gtdApi.updateProject(project.id, {
        status: newStatus,
      });
      await onRefreshData();
      showToast(
        isCompleted
          ? (isEn ? 'Project reactivated' : 'Проект возвращён в работу')
          : (isEn ? 'Project completed' : 'Проект успешно завершён'),
        isCompleted ? 'restore' : 'success'
      );
    } catch (err) {
      console.error(err);
    }
  };

  const handleConfirmDelete = async () => {
    if (!window.gtdApi || !projectToDelete) return;
    try {
      await window.gtdApi.deleteProject(projectToDelete.id);
      showToast(
        isEn
          ? `Project "${projectToDelete.title}" moved to trash`
          : `Проект «${projectToDelete.title}» перемещён в корзину`,
        'info'
      );
      setProjectToDelete(null);
      await onRefreshData();
    } catch (err) {
      console.error(err);
    }
  };

  const selectedProject = selectedProjectId
    ? projects.find((p) => p.id === selectedProjectId && !p.deleted_at) || null
    : null;

  if (selectedProject) {
    return (
      <ProjectDetailView
        projectId={selectedProject.id}
        projects={projects}
        tasks={tasks}
        onBack={() => setSelectedProjectId(null)}
        backLabel={t.navProjects}
        onProjectUpdated={onRefreshData}
        onProcessStep={onProcessTask}
        language={language}
        autoSaveNotesOnExit={autoSaveNotesOnExit}
      />
    );
  }

  return (
    <>
    <div className="space-y-6 w-full max-w-6xl mx-auto">
      {/* Панель поиска */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 absolute left-3.5 top-3 text-zinc-400" />
          <input
            type="text"
            value={localSearch}
            onChange={(e) => setLocalSearch(e.target.value)}
            placeholder={t.projectsSearchPlaceholder}
            className="w-full pl-10 pr-4 py-2.5 rounded-full bg-white dark:bg-[#222222] border border-zinc-200 dark:border-zinc-700 focus:border-zinc-400 dark:focus:border-zinc-500 text-xs focus:outline-none transition-all text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 shadow-xs"
          />
        </div>
      </div>

      {/* Сетка проектов */}
      {sortedProjects.length === 0 ? (
        <div className="h-64 flex flex-col items-center justify-center text-center p-8 border-2 border-dashed border-zinc-200 dark:border-zinc-800 rounded-3xl bg-white/60 dark:bg-[#222222]">
          <div className="w-14 h-14 rounded-2xl bg-zinc-100 dark:bg-[#282828] flex items-center justify-center text-zinc-400 mb-3 shadow-xs">
            <FolderKanban className="w-7 h-7" />
          </div>
          <h3 className="text-sm font-bold text-zinc-700 dark:text-zinc-300 mb-1">
            {effectiveSearch ? t.notFoundTitle : t.projectsEmptyActiveTitle}
          </h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-sm">
            {effectiveSearch ? t.notFoundDesc : t.projectsEmptyDesc}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {sortedProjects.map((project, idx) => {
            const isPinned = Boolean(project.is_pinned);
            const projectSteps = getProjectSteps(project.id, tasks);
            const materialContainer = getProjectMaterialContainer(project.id, tasks);
            const materialsCount = materialContainer
              ? getContainerPagesCount(materialContainer.id, tasks)
              : 0;
            const completedCount = projectSteps.filter((t) => t.status === 'completed').length;
            const progressPercent =
              projectSteps.length > 0 ? Math.round((completedCount / projectSteps.length) * 100) : 0;
            const firstStep = projectSteps.find((t) => t.id === project.first_step_task_id);

            return (
              <div
                key={project.id}
                draggable
                onDragStart={(e) => {
                  draggedProjectIdRef.current = project.id;
                  e.dataTransfer.setData('text/plain', project.id);
                  e.dataTransfer.effectAllowed = 'move';
                  setDraggingProjectId(project.id);
                }}
                onDragEnd={() => {
                  draggedProjectIdRef.current = null;
                  setDraggingProjectId(null);
                  setDragOverProjectId(null);
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (dragOverProjectId !== project.id) {
                    setDragOverProjectId(project.id);
                  }
                }}
                onDragLeave={() => {
                  if (dragOverProjectId === project.id) {
                    setDragOverProjectId(null);
                  }
                }}
                onDrop={async (e) => {
                  e.preventDefault();
                  const sourceId = draggedProjectIdRef.current || e.dataTransfer.getData('text/plain') || draggingProjectId;
                  draggedProjectIdRef.current = null;
                  setDraggingProjectId(null);
                  setDragOverProjectId(null);
                  if (sourceId && sourceId !== project.id) {
                    await handleReorderProjects(sourceId, project.id);
                  }
                }}
                onClick={() => setSelectedProjectId(project.id)}
                onContextMenu={(e) => handleContextMenu(e, project)}
                className={`p-6 bg-white dark:bg-[#222222] rounded-3xl border shadow-sm hover:border-zinc-400 dark:hover:border-zinc-600 transition-all cursor-pointer flex flex-col justify-between group ${
                  draggingProjectId === project.id ? 'opacity-40 scale-[0.99]' : ''
                } ${
                  dragOverProjectId === project.id
                    ? 'border-zinc-900 dark:border-white ring-2 ring-zinc-400 dark:ring-zinc-600'
                    : isPinned
                      ? 'border-amber-400/80 dark:border-amber-500/50 bg-amber-50/10 dark:bg-amber-950/10'
                      : 'border-zinc-200 dark:border-zinc-800'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between mb-2">
                    <div className="flex items-center space-x-2 min-w-0 mr-2 flex-1">
                      <div className="text-zinc-300 dark:text-zinc-600 hover:text-zinc-500 cursor-grab shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" title={isEn ? 'Drag to reorder' : 'Перетащите для изменения порядка'}>
                        <GripVertical className="w-3.5 h-3.5" />
                      </div>
                      {isPinned && (
                        <span className="shrink-0 text-amber-500">
                          <Pin className="w-4 h-4 fill-amber-500" />
                        </span>
                      )}
                      <h4 className="text-base font-bold text-zinc-900 dark:text-zinc-100 transition-colors truncate">
                        {project.title}
                      </h4>
                    </div>
                    <div className="flex items-center space-x-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => handleTogglePin(project, e)}
                        className={`p-1.5 rounded-full transition-all shrink-0 cursor-pointer ${
                          isPinned
                            ? 'text-amber-500 bg-amber-100/70 dark:bg-amber-950/60'
                            : 'text-zinc-400 opacity-0 group-hover:opacity-100 hover:text-amber-500 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                        }`}
                        title={isPinned ? (isEn ? 'Unpin project' : 'Открепить проект') : (isEn ? 'Pin project' : 'Закрепить проект')}
                      >
                        <Pin className={`w-3.5 h-3.5 ${isPinned ? 'fill-amber-500' : ''}`} />
                      </button>
                      <span
                        className={`text-[10px] font-black px-2.5 py-0.5 rounded-full uppercase tracking-wider ${
                          project.status === 'completed'
                            ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300'
                            : 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900'
                        }`}
                      >
                        {project.status === 'completed' ? (isEn ? 'Completed' : 'Завершён') : (isEn ? 'Active' : 'В работе')}
                      </span>
                    </div>
                  </div>

                  {project.description && (
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 line-clamp-2 mb-3">{project.description}</p>
                  )}

                  {project.completion_criteria && (
                    <div className="text-[11px] text-zinc-700 dark:text-zinc-300 bg-zinc-50 dark:bg-[#191919] p-2.5 rounded-2xl border border-zinc-200 dark:border-zinc-800 mb-3">
                      <strong>{isEn ? 'Criteria:' : 'Критерий:'}</strong> {project.completion_criteria}
                    </div>
                  )}

                  {firstStep && (
                    <div className="text-xs bg-zinc-50 dark:bg-[#191919] p-3 rounded-2xl border border-zinc-200 dark:border-zinc-800 mb-3">
                      <span className="text-[10px] font-bold uppercase text-zinc-400 dark:text-zinc-500 block mb-0.5">
                        {isEn ? '1st Step:' : '1-й шаг:'}
                      </span>
                      <span className={`break-words whitespace-pre-wrap leading-relaxed block ${firstStep.status === 'completed' ? 'text-zinc-400 dark:text-zinc-500' : 'text-zinc-800 dark:text-zinc-200 font-semibold'}`}>
                        {firstStep.title}
                      </span>
                    </div>
                  )}
                </div>

                {/* Прогресс шагов и материалы */}
                <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800">
                  <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400 mb-1.5 font-semibold">
                    <span>{isEn ? 'Completed:' : 'Выполнено:'}</span>
                    <div className="flex items-center space-x-2.5">
                      {materialsCount > 0 && (
                        <span
                          className="inline-flex items-center space-x-1 text-[11px] text-zinc-500 dark:text-zinc-400"
                          title={isEn ? 'Material pages' : 'Страниц материалов'}
                        >
                          <FileText className="w-3 h-3" />
                          <span>{materialsCount}</span>
                        </span>
                      )}
                      <span>
                        {completedCount} / {projectSteps.length} ({progressPercent}%)
                      </span>
                    </div>
                  </div>
                  <div className="w-full bg-zinc-100 dark:bg-[#191919] h-2 rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all duration-300 ${
                        project.status === 'completed' ? 'bg-zinc-400 dark:bg-zinc-600' : 'bg-zinc-900 dark:bg-white'
                      }`}
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>

      {/* ПКМ меню для проектов */}
      <ProjectContextMenu
        project={contextMenuProject}
        position={contextMenuPos}
        onClose={() => setContextMenuPos(null)}
        onEdit={(proj) => setSelectedProjectId(proj.id)}
        onDelete={(proj) => setProjectToDelete(proj)}
        onToggleStatus={handleToggleStatus}
        onTogglePin={handleTogglePin}
      />

      {/* Модальное окно подтверждения удаления проекта */}
      <ConfirmDeleteModal
        isOpen={Boolean(projectToDelete)}
        title={projectToDelete?.title || ''}
        description={isEn ? 'The project will be moved to Trash. Associated tasks will be preserved.' : 'Проект будет перемещён в раздел «Мусор». Привязанные задачи сохранятся.'}
        confirmText={isEn ? 'Move to Trash' : 'Удалить в корзину'}
        onClose={() => setProjectToDelete(null)}
        onConfirm={handleConfirmDelete}
        language={language}
      />
    </>
  );
};
