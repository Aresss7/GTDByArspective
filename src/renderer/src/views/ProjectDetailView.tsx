import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  ArrowLeft,
  FolderKanban,
  CheckCircle2,
  Plus,
  Edit2,
  Trash2,
  FileCheck,
  ListTodo,
  Calendar,
  Inbox,
  CheckSquare,
  UserCheck,
  Check,
  Pin,
  Play,
  Loader2,
  FileText,
  BookOpen,
  X,
  ChevronRight,
} from 'lucide-react';
import { Project, Task } from '@shared/types';
import { formatDateDDMMYYYY } from '@shared/dateUtils';
import { TaskContextMenu } from '../components/TaskContextMenu';
import { PageContextMenu } from '../components/PageContextMenu';
import { ConfirmDeleteModal } from '../components/ConfirmDeleteModal';
import { CreateSubpageModal } from '../components/CreateSubpageModal';
import { DeletePageModal } from '../components/DeletePageModal';
import { MovePageModal } from '../components/MovePageModal';
import { AttachNoteModal } from '../components/AttachNoteModal';
import { MaterialsTree } from '../components/MaterialsTree';
import { NoteEditorPage } from '../components/NoteEditorPage';
import { Checkbox } from '../components/Checkbox';
import { useToast } from '../components/ToastNotification';
import { Language, translations } from '../i18n/translations';
import {
  getProjectSteps,
  getProjectMaterialContainer,
  getContainerPagesCount,
  getNoteSubtreeIds,
  detachProjectMaterialContainer,
  attachNoteIntoContainer,
} from '../utils/projectMaterials';

export interface ProjectDetailViewProps {
  projectId: string;
  projects: Project[];
  tasks: Task[];
  onBack: () => void;
  backLabel?: string;
  onProjectUpdated: () => Promise<void>;
  onProcessStep?: (step: Task) => void;
  language?: Language;
  autoSaveNotesOnExit?: boolean;
}

export const ProjectDetailView: React.FC<ProjectDetailViewProps> = ({
  projectId,
  projects,
  tasks,
  onBack,
  backLabel,
  onProjectUpdated,
  onProcessStep,
  language,
  autoSaveNotesOnExit = true,
}) => {
  const { showToast } = useToast();
  const currentLang: Language =
    language ||
    (typeof localStorage !== 'undefined' && localStorage.getItem('gtd-language') === 'en'
      ? 'en'
      : 'ru');
  const t = translations[currentLang] || translations.ru;
  const isEn = currentLang === 'en';

  const [fallbackProject, setFallbackProject] = useState<Project | null>(null);
  const project = useMemo(
    () => projects.find((p) => p.id === projectId) || fallbackProject,
    [projects, projectId, fallbackProject]
  );

  // Шаги проекта (исключая заметки и корзину)
  const steps = useMemo(() => getProjectSteps(projectId, tasks), [projectId, tasks]);

  // Активные заметки всего приложения и материалы текущего проекта
  const allActiveNotes = useMemo(
    () => tasks.filter((item) => item.destination === 'notes' && item.status === 'active' && !item.deleted_at),
    [tasks]
  );

  const materialContainer = useMemo(
    () => getProjectMaterialContainer(projectId, tasks),
    [projectId, tasks]
  );

  const materialsCount = useMemo(
    () => (materialContainer ? getContainerPagesCount(materialContainer.id, allActiveNotes) : 0),
    [materialContainer, allActiveNotes]
  );

  const handleCreateRootMaterialsContainer = async () => {
    if (!window.gtdApi?.ensureProjectContainer || !project) return;
    try {
      await window.gtdApi.ensureProjectContainer(project.id);
      await onProjectUpdated();
      showToast(
        isEn ? 'Project materials page created' : 'Страница материалов проекта создана',
        'success'
      );
    } catch (err) {
      console.error('Failed to create project materials container:', err);
    }
  };

  // Открытая страница материала в редакторе заметок
  const [selectedMaterialId, setSelectedMaterialId] = useState<string | null>(null);
  const selectedMaterialNote = useMemo(
    () => (selectedMaterialId ? allActiveNotes.find((n) => n.id === selectedMaterialId) || null : null),
    [selectedMaterialId, allActiveNotes]
  );

  const [newStepTitle, setNewStepTitle] = useState('');

  // Редактирование плана с автоматическим сохранением
  const [isEditingPlan, setIsEditingPlan] = useState(false);
  const [planDraft, setPlanDraft] = useState('');
  const [planSaveStatus, setPlanSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const planSaveTimerRef = useRef<NodeJS.Timeout | null>(null);
  const planDraftRef = useRef(planDraft);
  const projectRef = useRef(project);
  const isEditingPlanRef = useRef(isEditingPlan);

  planDraftRef.current = planDraft;
  projectRef.current = project;
  isEditingPlanRef.current = isEditingPlan;

  // Редактирование конкретного шага
  const [editingStepId, setEditingStepId] = useState<string | null>(null);
  const [editingStepTitle, setEditingStepTitle] = useState('');

  // Контекстное меню ПКМ для шагов
  const [contextMenuPos, setContextMenuPos] = useState<{ x: number; y: number } | null>(null);
  const [contextMenuTask, setContextMenuTask] = useState<Task | null>(null);
  const [deleteStepTarget, setDeleteStepTarget] = useState<Task | null>(null);
  const [isDeleteProjectOpen, setIsDeleteProjectOpen] = useState(false);

  // Модальные окна и контекстное меню для материалов
  const [createMaterialParentId, setCreateMaterialParentId] = useState<string | null>(null);
  const [createMaterialParentTitle, setCreateMaterialParentTitle] = useState('');
  const [isAttachMaterialOpen, setIsAttachMaterialOpen] = useState(false);
  const [pageContextMenu, setPageContextMenu] = useState<{
    x: number;
    y: number;
    page: Task;
  } | null>(null);
  const [pageToMove, setPageToMove] = useState<Task | null>(null);
  const [materialToDelete, setMaterialToDelete] = useState<Task | null>(null);
  const [materialWithChildrenToDelete, setMaterialWithChildrenToDelete] = useState<Task | null>(null);
  const [containerToDelete, setContainerToDelete] = useState<Task | null>(null);

  // Редактирование информации о проекте
  const [isEditingProject, setIsEditingProject] = useState(false);
  const [projectTitleDraft, setProjectTitleDraft] = useState('');
  const [projectDescDraft, setProjectDescDraft] = useState('');
  const [projectCriteriaDraft, setProjectCriteriaDraft] = useState('');

  // Загрузка данных проекта при открытии
  useEffect(() => {
    setSelectedMaterialId(null);
    setIsEditingPlan(false);
    setIsEditingProject(false);
    setEditingStepId(null);

    if (window.gtdApi && projectId) {
      window.gtdApi
        .getProjectById(projectId)
        .then((data) => {
          if (data?.project) {
            setFallbackProject(data.project);
          }
        })
        .catch((err) => console.error('Failed to load project details:', err));
    }
  }, [projectId]);

  useEffect(() => {
    if (!project) return;
    if (!isEditingPlanRef.current) {
      setPlanDraft(project.approximate_plan || '');
    }
    if (!isEditingProject) {
      setProjectTitleDraft(project.title);
      setProjectDescDraft(project.description || '');
      setProjectCriteriaDraft(project.completion_criteria || '');
    }
  }, [project?.id, project?.updated_at, project?.title, project?.description, project?.completion_criteria, project?.approximate_plan]);

  // Автосохранение плана проекта в базу данных
  const handleAutoSavePlan = async (content: string) => {
    if (!window.gtdApi || !projectRef.current) return;
    const cleanPlan = content.trim();
    const currentSavedPlan = (projectRef.current.approximate_plan || '').trim();
    if (cleanPlan === currentSavedPlan) {
      setPlanSaveStatus('idle');
      return;
    }
    setPlanSaveStatus('saving');
    try {
      await window.gtdApi.updateProject(projectRef.current.id, {
        approximate_plan: cleanPlan || undefined,
      });
      setPlanSaveStatus('saved');
      await onProjectUpdated();
      setTimeout(() => setPlanSaveStatus('idle'), 2000);
    } catch (err) {
      console.error('Failed to auto-save project plan:', err);
      setPlanSaveStatus('idle');
    }
  };

  const handlePlanChange = (newVal: string) => {
    setPlanDraft(newVal);
    setPlanSaveStatus('saving');
    if (planSaveTimerRef.current) {
      clearTimeout(planSaveTimerRef.current);
    }
    planSaveTimerRef.current = setTimeout(() => {
      handleAutoSavePlan(newVal);
    }, 700);
  };

  const handlePlanBlur = () => {
    if (planSaveTimerRef.current) {
      clearTimeout(planSaveTimerRef.current);
    }
    handleAutoSavePlan(planDraft);
  };

  const handleSavePlan = async () => {
    if (planSaveTimerRef.current) {
      clearTimeout(planSaveTimerRef.current);
    }
    await handleAutoSavePlan(planDraft);
    setIsEditingPlan(false);
  };

  const flushPlanAndBack = () => {
    if (planSaveTimerRef.current) {
      clearTimeout(planSaveTimerRef.current);
    }
    const curProj = projectRef.current;
    const curDraft = planDraftRef.current.trim();
    if (window.gtdApi && curProj && curDraft !== (curProj.approximate_plan || '').trim()) {
      window.gtdApi
        .updateProject(curProj.id, {
          approximate_plan: curDraft || undefined,
        })
        .then(() => onProjectUpdated())
        .catch(console.error);
    }
    onBack();
  };

  // Автосохранение плана при размонтировании страницы проекта
  useEffect(() => {
    return () => {
      if (planSaveTimerRef.current) {
        clearTimeout(planSaveTimerRef.current);
      }
      const curProj = projectRef.current;
      const curDraft = planDraftRef.current.trim();
      if (window.gtdApi && curProj && curDraft !== (curProj.approximate_plan || '').trim()) {
        window.gtdApi
          .updateProject(curProj.id, {
            approximate_plan: curDraft || undefined,
          })
          .catch(console.error);
      }
    };
  }, []);

  // Горячая клавиша Escape на странице проекта (не срабатывает, когда открыта страница материала)
  useEffect(() => {
    if (selectedMaterialNote) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (createMaterialParentId) {
          e.preventDefault();
          e.stopPropagation();
          setCreateMaterialParentId(null);
          setCreateMaterialParentTitle('');
        } else if (pageToMove) {
          e.preventDefault();
          e.stopPropagation();
          setPageToMove(null);
        } else if (isAttachMaterialOpen) {
          e.preventDefault();
          e.stopPropagation();
          setIsAttachMaterialOpen(false);
        } else if (containerToDelete) {
          e.preventDefault();
          e.stopPropagation();
          setContainerToDelete(null);
        } else if (materialToDelete) {
          e.preventDefault();
          e.stopPropagation();
          setMaterialToDelete(null);
        } else if (materialWithChildrenToDelete) {
          e.preventDefault();
          e.stopPropagation();
          setMaterialWithChildrenToDelete(null);
        } else if (deleteStepTarget) {
          e.preventDefault();
          e.stopPropagation();
          setDeleteStepTarget(null);
        } else if (isDeleteProjectOpen) {
          e.preventDefault();
          e.stopPropagation();
          setIsDeleteProjectOpen(false);
        } else if (isEditingPlan) {
          e.preventDefault();
          e.stopPropagation();
          if (planSaveTimerRef.current) clearTimeout(planSaveTimerRef.current);
          handleAutoSavePlan(planDraft);
          setIsEditingPlan(false);
        } else if (isEditingProject) {
          e.preventDefault();
          e.stopPropagation();
          setIsEditingProject(false);
        } else if (editingStepId) {
          e.preventDefault();
          e.stopPropagation();
          setEditingStepId(null);
        } else {
          e.preventDefault();
          e.stopPropagation();
          flushPlanAndBack();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    selectedMaterialNote,
    createMaterialParentId,
    pageToMove,
    isAttachMaterialOpen,
    containerToDelete,
    materialToDelete,
    materialWithChildrenToDelete,
    deleteStepTarget,
    isDeleteProjectOpen,
    isEditingPlan,
    isEditingProject,
    editingStepId,
    planDraft,
  ]);

  if (!project) {
    return (
      <div className="w-full max-w-6xl mx-auto py-16 text-center text-xs text-zinc-500 dark:text-zinc-400">
        {isEn ? 'Loading project...' : 'Загрузка проекта...'}
      </div>
    );
  }

  // Действия с проектом
  const handleToggleProjectStatus = async () => {
    if (!window.gtdApi) return;
    try {
      const newStatus = project.status === 'completed' ? 'active' : 'completed';
      await window.gtdApi.updateProject(project.id, { status: newStatus });
      await onProjectUpdated();
      showToast(
        newStatus === 'completed'
          ? isEn
            ? 'Project completed'
            : 'Проект завершён'
          : isEn
          ? 'Project reactivated'
          : 'Проект возвращён в работу',
        newStatus === 'completed' ? 'success' : 'restore'
      );
    } catch (err) {
      console.error(err);
    }
  };

  const handleTogglePin = async () => {
    if (!window.gtdApi) return;
    try {
      const nextPin = !Boolean(project.is_pinned);
      await window.gtdApi.updateProject(project.id, { is_pinned: nextPin ? 1 : 0 });
      await onProjectUpdated();
    } catch (e) {
      console.error(e);
    }
  };

  const handleConfirmDeleteProject = async () => {
    if (!window.gtdApi) return;
    try {
      await window.gtdApi.deleteProject(project.id);
      setIsDeleteProjectOpen(false);
      await onProjectUpdated();
      showToast(
        isEn
          ? `Project "${project.title}" moved to trash`
          : `Проект «${project.title}» перемещён в корзину`,
        'info'
      );
      onBack();
    } catch (err) {
      console.error(err);
    }
  };

  const handleSaveProjectDetails = async () => {
    if (!window.gtdApi) return;
    if (!projectTitleDraft.trim()) {
      alert(isEn ? 'Please specify project title.' : 'Пожалуйста, укажите название проекта.');
      return;
    }
    if (!projectCriteriaDraft.trim()) {
      alert(
        isEn
          ? 'Please specify project completion criteria (required).'
          : 'Пожалуйста, укажите критерий завершения проекта (обязательное поле).'
      );
      return;
    }
    try {
      await window.gtdApi.updateProject(project.id, {
        title: projectTitleDraft.trim(),
        description: projectDescDraft.trim() || undefined,
        completion_criteria: projectCriteriaDraft.trim(),
      });
      setIsEditingProject(false);
      await onProjectUpdated();
      showToast(isEn ? 'Project updated' : 'Данные проекта обновлены', 'success');
    } catch (err: any) {
      alert(err.message || (isEn ? 'Failed to update project' : 'Ошибка обновления проекта'));
    }
  };

  // Действия с шагами проекта (конкретные физические действия)
  const handleAddStep = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStepTitle.trim() || !window.gtdApi) return;
    try {
      await window.gtdApi.createTask({
        title: newStepTitle.trim(),
        destination: 'inbox',
        project_id: project.id,
      });
      setNewStepTitle('');
      await onProjectUpdated();
    } catch (err) {
      console.error(err);
    }
  };

  const handleToggleStep = async (step: Task) => {
    if (!window.gtdApi) return;
    try {
      const newStatus = step.status === 'completed' ? 'active' : 'completed';
      await window.gtdApi.updateTask(step.id, { status: newStatus });
      await onProjectUpdated();
    } catch (err) {
      console.error(err);
    }
  };

  const handleSaveEditStep = async (stepId: string) => {
    if (!window.gtdApi || !editingStepTitle.trim()) {
      setEditingStepId(null);
      return;
    }
    try {
      await window.gtdApi.updateTask(stepId, { title: editingStepTitle.trim() });
      setEditingStepId(null);
      await onProjectUpdated();
    } catch (err) {
      console.error(err);
    }
  };

  const handleStartEditStep = (step: Task) => {
    setEditingStepId(step.id);
    setEditingStepTitle(step.title);
  };

  const handleConfirmDeleteStep = async () => {
    if (!deleteStepTarget || !window.gtdApi) return;
    try {
      await window.gtdApi.deleteTask(deleteStepTarget.id);
      setDeleteStepTarget(null);
      await onProjectUpdated();
    } catch (err) {
      console.error(err);
    }
  };

  // Действия с контейнером и страницами материалов проекта
  const handleCreateMaterialPage = async (title: string) => {
    if (!window.gtdApi) return;
    try {
      let targetParentId = createMaterialParentId || materialContainer?.id || null;
      if (!targetParentId && window.gtdApi.ensureProjectContainer) {
        const ensured = await window.gtdApi.ensureProjectContainer(project.id);
        targetParentId = ensured?.id || null;
      }
      if (!targetParentId) return;

      const created = await window.gtdApi.createTask({
        title,
        destination: 'notes',
        parent_id: targetParentId,
        project_id: null,
        is_container: 0,
      });
      setCreateMaterialParentId(null);
      setCreateMaterialParentTitle('');
      await onProjectUpdated();
      setSelectedMaterialId(created.id);
      showToast(isEn ? 'Material page created' : 'Страница материалов создана', 'success');
    } catch (err) {
      console.error('Failed to create project material page:', err);
    }
  };

  const handleAttachExistingNote = async (note: Task) => {
    try {
      let containerId = materialContainer?.id;
      if (!containerId && window.gtdApi?.ensureProjectContainer) {
        const ensured = await window.gtdApi.ensureProjectContainer(project.id);
        containerId = ensured?.id;
      }
      if (!containerId) return;

      await attachNoteIntoContainer(note, containerId, allActiveNotes);
      await onProjectUpdated();
      showToast(
        isEn
          ? `Note "${note.title}" added to Materials`
          : `Заметка «${note.title}» перенесена в «Материалы»`,
        'success'
      );
    } catch (err) {
      console.error('Failed to attach note to project:', err);
    }
  };

  const handleDetachContainer = async () => {
    if (!materialContainer || project.status !== 'completed') return;
    try {
      await detachProjectMaterialContainer(materialContainer, materialContainer.title);
      setSelectedMaterialId(null);
      await onProjectUpdated();
      showToast(
        isEn
          ? 'Materials container unlinked and kept as an ordinary note'
          : 'Контейнер «Материалы» отвязан от проекта и сохранён в «Заметках»',
        'info'
      );
    } catch (err) {
      console.error('Failed to detach project materials container:', err);
    }
  };

  const handleRequestDeleteContainer = () => {
    if (!materialContainer) return;
    const count = getContainerPagesCount(materialContainer.id, allActiveNotes);
    if (count > 0) {
      showToast(t.materialsDeleteEmptyDisabled, 'error');
      return;
    }
    setContainerToDelete(materialContainer);
  };

  const handleConfirmDeleteContainer = async () => {
    if (!window.gtdApi || !containerToDelete) return;
    const count = getContainerPagesCount(containerToDelete.id, allActiveNotes);
    if (count > 0) {
      setContainerToDelete(null);
      showToast(t.materialsDeleteEmptyDisabled, 'error');
      return;
    }
    try {
      await window.gtdApi.deleteTask(containerToDelete.id, false);
      setContainerToDelete(null);
      setSelectedMaterialId(null);
      await onProjectUpdated();
      showToast(
        isEn ? 'Empty "Materials" page moved to Trash' : 'Пустая страница «Материалы» перемещена в «Мусор»',
        'info'
      );
    } catch (err) {
      console.error('Failed to delete empty materials container:', err);
      showToast(t.materialsDeleteEmptyDisabled, 'error');
    }
  };

  const handleMoveMaterialPage = async (pageId: string, newParentId: string | null) => {
    if (!window.gtdApi || !materialContainer) return;
    const page = allActiveNotes.find((n) => n.id === pageId);
    if (!page) return;
    const targetParentId = newParentId || materialContainer.id;
    const oldParentId = page.parent_id || null;
    if (oldParentId === targetParentId) return;

    try {
      await window.gtdApi.updateTask(pageId, {
        parent_id: targetParentId,
        is_pinned: 0,
        project_id: null,
      });

      if (oldParentId) {
        const oldParent = allActiveNotes.find((n) => n.id === oldParentId);
        if (oldParent && !oldParent.is_container && oldParent.notes) {
          const cleaned = oldParent.notes
            .replace(new RegExp(`\\[([^\\]]*)\\]\\(page:\\/\\/${pageId}\\)`, 'g'), '')
            .replace(/\n\s*\n\s*\n/g, '\n\n')
            .trim();
          await window.gtdApi.updateTask(oldParentId, { notes: cleaned });
        }
      }

      if (targetParentId !== materialContainer.id) {
        const newParent = allActiveNotes.find((n) => n.id === targetParentId);
        if (newParent && !newParent.is_container) {
          const linkMd = `[${page.title}](page://${pageId})`;
          const updated = newParent.notes ? `${newParent.notes}\n\n${linkMd}` : linkMd;
          await window.gtdApi.updateTask(targetParentId, { notes: updated });
        }
      }

      setPageToMove(null);
      await onProjectUpdated();
      showToast(isEn ? 'Page moved' : 'Страница перемещена', 'success');
    } catch (err) {
      console.error('Failed to move material page:', err);
    }
  };

  const handleRequestDeleteMaterial = (note: Task) => {
    const children = allActiveNotes.filter(
      (t) => t.parent_id === note.id && t.destination === 'notes' && !t.deleted_at
    );
    if (children.length > 0) {
      setMaterialWithChildrenToDelete(note);
    } else {
      setMaterialToDelete(note);
    }
  };

  const handleConfirmDeleteMaterial = async () => {
    if (!window.gtdApi || !materialToDelete) return;
    try {
      await window.gtdApi.deleteTask(materialToDelete.id, false);
      setMaterialToDelete(null);
      await onProjectUpdated();
      showToast(isEn ? 'Page moved to Trash' : 'Страница перемещена в «Мусор»', 'info');
    } catch (err) {
      console.error(err);
    }
  };

  const handleDeleteMaterialHierarchy = async (page: Task) => {
    if (!window.gtdApi) return;
    try {
      const ids = getNoteSubtreeIds(page.id, allActiveNotes);
      for (const id of ids) {
        await window.gtdApi.deleteTask(id, false);
      }
      setMaterialWithChildrenToDelete(null);
      await onProjectUpdated();
      showToast(
        isEn ? 'Page hierarchy moved to Trash' : 'Иерархия страниц перемещена в «Мусор»',
        'info'
      );
    } catch (err) {
      console.error(err);
    }
  };

  const handleDeleteMaterialPromoteChildren = async (page: Task) => {
    if (!window.gtdApi) return;
    try {
      const directChildren = allActiveNotes.filter(
        (t) => t.parent_id === page.id && t.destination === 'notes' && !t.deleted_at
      );
      for (const child of directChildren) {
        await window.gtdApi.updateTask(child.id, {
          parent_id: page.parent_id || materialContainer?.id || null,
          project_id: null,
        });
      }
      await window.gtdApi.deleteTask(page.id, false);
      setMaterialWithChildrenToDelete(null);
      await onProjectUpdated();
      showToast(
        isEn
          ? 'Page deleted, subpages moved up'
          : 'Страница удалена, дочерние перемещены на уровень выше',
        'info'
      );
    } catch (err) {
      console.error(err);
    }
  };

  // Страницы внутри контейнера для модального окна перемещения
  const containerMovePages = useMemo(() => {
    if (!materialContainer) return [];
    const subtreeIds = new Set(getNoteSubtreeIds(materialContainer.id, allActiveNotes));
    return allActiveNotes.filter((n) => subtreeIds.has(n.id) && n.id !== materialContainer.id);
  }, [materialContainer, allActiveNotes]);

  // Если открыта вложенная страница материала — открываем существующий редактор заметок
  if (selectedMaterialNote) {
    const resolvedBackLabel = backLabel || t.navProjects;
    return (
      <NoteEditorPage
        note={selectedMaterialNote}
        allNotes={allActiveNotes}
        projects={projects}
        backLabel={project.title}
        backTooltip={
          isEn ? `Back to project "${project.title}" (Esc)` : `Вернуться к проекту «${project.title}» (Esc)`
        }
        rootBreadcrumbs={[
          { label: resolvedBackLabel, onClick: flushPlanAndBack },
          { label: project.title, onClick: () => setSelectedMaterialId(null) },
        ]}
        stopAtContainerId={materialContainer?.id || null}
        moveRootId={materialContainer?.id || null}
        onBack={() => setSelectedMaterialId(null)}
        onSelectNote={(n) => setSelectedMaterialId(n.id)}
        onTaskUpdated={onProjectUpdated}
        language={currentLang}
        autoSaveNotesOnExit={autoSaveNotesOnExit}
      />
    );
  }

  const activeSteps = steps.filter((s) => s.status === 'active');
  const completedStepsCount = steps.filter((s) => s.status === 'completed').length;
  const totalStepsCount = activeSteps.length + completedStepsCount;
  const progressPercent =
    totalStepsCount > 0 ? Math.round((completedStepsCount / totalStepsCount) * 100) : 0;

  // Сортировка шагов: 1-й шаг всегда сверху, далее незавершенные, далее завершенные
  const sortedSteps = [...steps].sort((a, b) => {
    if (a.id === project.first_step_task_id) return -1;
    if (b.id === project.first_step_task_id) return 1;
    if (a.status === 'active' && b.status === 'completed') return -1;
    if (a.status === 'completed' && b.status === 'active') return 1;
    return (a.project_order ?? 0) - (b.project_order ?? 0);
  });

  const resolvedBackLabel = backLabel || (isEn ? 'All Projects' : 'Все проекты');

  return (
    <>
      <div className="w-full max-w-6xl mx-auto space-y-6 animate-fadeIn">
        {/* Верхняя панель навигации обратно к списку */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-zinc-200 dark:border-zinc-800">
          <div className="flex items-center space-x-3 min-w-0">
            <button
              type="button"
              onClick={flushPlanAndBack}
              className="flex items-center space-x-2 px-3.5 py-2 rounded-2xl bg-white dark:bg-[#222222] hover:bg-zinc-100 dark:hover:bg-[#2b2b2b] border border-zinc-200 dark:border-zinc-800 text-xs font-bold text-zinc-700 dark:text-zinc-200 transition-all cursor-pointer shadow-xs active:scale-95 shrink-0"
              title={isEn ? 'Back (Esc)' : 'Назад к проектам (Esc)'}
            >
              <ArrowLeft className="w-4 h-4" />
              <span>{resolvedBackLabel}</span>
            </button>

            <div className="hidden sm:flex items-center space-x-1.5 text-xs text-zinc-400 dark:text-zinc-500 min-w-0">
              <button
                type="button"
                onClick={flushPlanAndBack}
                className="hover:text-zinc-700 dark:hover:text-zinc-200 transition-colors cursor-pointer shrink-0 font-medium"
              >
                {resolvedBackLabel}
              </button>
              <ChevronRight className="w-3.5 h-3.5 shrink-0" />
              <span className="font-bold text-zinc-700 dark:text-zinc-200 truncate max-w-[260px]">
                {project.title}
              </span>
            </div>
          </div>

          {/* Действия над проектом */}
          <div className="flex items-center space-x-2 shrink-0">
            <button
              type="button"
              onClick={handleToggleProjectStatus}
              className={`flex items-center space-x-1.5 px-4 py-2 rounded-full text-xs font-bold transition-all cursor-pointer ${
                project.status === 'completed'
                  ? 'bg-zinc-200 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-300 dark:hover:bg-zinc-700'
                  : 'bg-zinc-900 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-100 text-white dark:text-zinc-900 shadow-sm'
              }`}
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>
                {project.status === 'completed'
                  ? isEn
                    ? 'Reopen Project'
                    : 'Вернуть в работу'
                  : isEn
                  ? 'Complete Project'
                  : 'Завершить проект'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleTogglePin}
              className={`w-9 h-9 rounded-full flex items-center justify-center border transition-colors cursor-pointer ${
                Boolean(project.is_pinned)
                  ? 'text-amber-500 bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 hover:bg-amber-100'
                  : 'text-zinc-400 bg-white dark:bg-[#222222] border-zinc-200 dark:border-zinc-800 hover:text-amber-500 hover:bg-zinc-100 dark:hover:bg-zinc-800'
              }`}
              title={
                Boolean(project.is_pinned)
                  ? isEn
                    ? 'Unpin project'
                    : 'Открепить проект'
                  : isEn
                  ? 'Pin project'
                  : 'Закрепить проект'
              }
            >
              <Pin className={`w-4 h-4 ${Boolean(project.is_pinned) ? 'fill-amber-500' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => setIsEditingProject(!isEditingProject)}
              className={`w-9 h-9 rounded-full flex items-center justify-center border transition-colors cursor-pointer ${
                isEditingProject
                  ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 border-transparent'
                  : 'text-zinc-500 bg-white dark:bg-[#222222] border-zinc-200 dark:border-zinc-800 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800'
              }`}
              title={isEn ? 'Edit project' : 'Редактировать проект'}
            >
              <Edit2 className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setIsDeleteProjectOpen(true)}
              className="w-9 h-9 rounded-full flex items-center justify-center bg-white dark:bg-[#222222] border border-zinc-200 dark:border-zinc-800 text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
              title={isEn ? 'Delete project' : 'Удалить проект'}
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Основная шапка страницы проекта */}
        <div className="p-6 bg-white dark:bg-[#222222] rounded-3xl border border-zinc-200 dark:border-zinc-800 shadow-xs space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-start space-x-4 min-w-0">
              <div className="w-12 h-12 rounded-2xl bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 flex items-center justify-center shrink-0 shadow-sm">
                <FolderKanban className="w-6 h-6" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center flex-wrap gap-2">
                  <h2 className="text-xl font-black tracking-tight text-zinc-900 dark:text-zinc-50 break-words">
                    {project.title}
                  </h2>
                  <span
                    className={`text-[10px] uppercase font-bold px-2.5 py-0.5 rounded-full border ${
                      project.status === 'completed'
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800'
                        : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700'
                    }`}
                  >
                    {project.status === 'completed'
                      ? isEn
                        ? 'Completed'
                        : 'Завершен'
                      : isEn
                      ? 'In progress'
                      : 'В работе'}
                  </span>
                </div>
                <div className="flex items-center flex-wrap gap-3 text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                  <span>
                    {isEn
                      ? `Steps completed: ${completedStepsCount} of ${totalStepsCount}`
                      : `Шагов выполнено: ${completedStepsCount} из ${totalStepsCount}`}
                  </span>
                  <span>•</span>
                  <span>
                    {isEn
                      ? `Materials: ${materialsCount}`
                      : `Материалов: ${materialsCount}`}
                  </span>
                </div>
              </div>
            </div>

            {totalStepsCount > 0 && (
              <div className="w-full md:w-56 shrink-0 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-bold text-zinc-500 dark:text-zinc-400">
                  <span>{isEn ? 'Step progress' : 'Прогресс шагов'}</span>
                  <span>{progressPercent}%</span>
                </div>
                <div className="w-full bg-zinc-100 dark:bg-[#191919] h-2 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all duration-300 ${
                      project.status === 'completed'
                        ? 'bg-zinc-400 dark:bg-zinc-600'
                        : 'bg-zinc-900 dark:bg-white'
                    }`}
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Режим редактирования метаданных проекта */}
          {isEditingProject ? (
            <div className="p-4 bg-zinc-50 dark:bg-[#191919] rounded-2xl border border-zinc-200 dark:border-zinc-700 space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-300">
                {isEn ? 'Edit Project' : 'Редактирование проекта'}
              </h4>
              <div>
                <label className="block text-xs font-semibold text-zinc-500 mb-1">
                  {isEn ? 'Project Title' : 'Название проекта'}
                </label>
                <input
                  type="text"
                  value={projectTitleDraft}
                  onChange={(e) => setProjectTitleDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (
                      (e.ctrlKey || e.metaKey) &&
                      (e.key === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter')
                    ) {
                      handleSaveProjectDetails();
                    }
                    if (e.key === 'Escape') setIsEditingProject(false);
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#222222] border border-zinc-300 dark:border-zinc-700 text-xs font-bold text-zinc-900 dark:text-zinc-100"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-500 mb-1">
                  {isEn ? 'Description' : 'Описание'}
                </label>
                <textarea
                  rows={2}
                  value={projectDescDraft}
                  onChange={(e) => setProjectDescDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (
                      (e.ctrlKey || e.metaKey) &&
                      (e.key === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter')
                    ) {
                      e.preventDefault();
                      handleSaveProjectDetails();
                    }
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#222222] border border-zinc-300 dark:border-zinc-700 text-xs text-zinc-900 dark:text-zinc-100"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-500 mb-1">
                  {isEn ? 'Completion Criteria' : 'Критерий завершения'}{' '}
                  <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={projectCriteriaDraft}
                  onChange={(e) => setProjectCriteriaDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (
                      (e.ctrlKey || e.metaKey) &&
                      (e.key === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter')
                    ) {
                      handleSaveProjectDetails();
                    }
                    if (e.key === 'Escape') setIsEditingProject(false);
                  }}
                  placeholder={
                    isEn
                      ? 'What must happen for this project to be considered done...'
                      : 'Что должно произойти, чтобы проект считался завершенным...'
                  }
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#222222] border border-zinc-300 dark:border-zinc-700 text-xs text-zinc-900 dark:text-zinc-100"
                />
              </div>
              <div className="flex justify-end space-x-2 pt-1">
                <button
                  type="button"
                  onClick={() => setIsEditingProject(false)}
                  className="px-4 py-1.5 rounded-full text-xs font-semibold text-zinc-500 hover:bg-zinc-200 dark:hover:bg-zinc-700 cursor-pointer"
                >
                  {isEn ? 'Cancel' : 'Отмена'}
                </button>
                <button
                  type="button"
                  onClick={handleSaveProjectDetails}
                  className="px-4 py-1.5 rounded-full bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 text-xs font-bold shadow-sm cursor-pointer"
                >
                  {isEn ? 'Save Changes' : 'Сохранить изменения'}
                </button>
              </div>
            </div>
          ) : (
            (project.description || project.completion_criteria) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {project.description && (
                  <div className="p-4 bg-zinc-50 dark:bg-[#191919] rounded-2xl border border-zinc-200 dark:border-zinc-800">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 dark:text-zinc-500 block mb-1">
                      {isEn ? 'Description' : 'Описание'}
                    </span>
                    <p className="text-xs text-zinc-700 dark:text-zinc-300 leading-relaxed whitespace-pre-wrap">
                      {project.description}
                    </p>
                  </div>
                )}

                {project.completion_criteria && (
                  <div className="p-4 bg-zinc-50 dark:bg-[#191919] rounded-2xl border border-zinc-200 dark:border-zinc-800">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-400 flex items-center space-x-1 mb-1">
                      <FileCheck className="w-4 h-4" />
                      <span>{isEn ? 'Completion Criteria' : 'Критерии завершения'}</span>
                    </span>
                    <p className="text-xs text-zinc-800 dark:text-zinc-200 leading-relaxed font-semibold whitespace-pre-wrap">
                      {project.completion_criteria}
                    </p>
                  </div>
                )}
              </div>
            )
          )}

          {/* Примерный план с автоматическим сохранением */}
          <div className="p-4 bg-zinc-50 dark:bg-[#191919] rounded-2xl border border-zinc-200 dark:border-zinc-800">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-300 flex items-center space-x-1.5">
                <ListTodo className="w-4 h-4" />
                <span>{isEn ? 'Approximate Plan' : 'Примерный план действий'}</span>
              </span>
              <div className="flex items-center space-x-2.5">
                {planSaveStatus === 'saving' && (
                  <span className="text-[11px] text-zinc-400 dark:text-zinc-500 flex items-center space-x-1 animate-pulse select-none">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    <span>{isEn ? 'Saving...' : 'Сохранение...'}</span>
                  </span>
                )}
                {planSaveStatus === 'saved' && (
                  <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium flex items-center space-x-1 select-none">
                    <Check className="w-3 h-3" />
                    <span>{isEn ? 'Saved' : 'Сохранено'}</span>
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (isEditingPlan) handleSavePlan();
                    else setIsEditingPlan(true);
                  }}
                  className="text-xs font-bold text-zinc-800 dark:text-zinc-200 hover:underline cursor-pointer"
                >
                  {isEditingPlan ? (isEn ? 'Done' : 'Готово') : isEn ? 'Edit Plan' : 'Редактировать план'}
                </button>
              </div>
            </div>

            {isEditingPlan ? (
              <textarea
                rows={4}
                value={planDraft}
                onChange={(e) => handlePlanChange(e.target.value)}
                onBlur={handlePlanBlur}
                onKeyDown={(e) => {
                  if (
                    (e.ctrlKey || e.metaKey) &&
                    (e.key === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter')
                  ) {
                    e.preventDefault();
                    handleSavePlan();
                  }
                }}
                placeholder={
                  isEn
                    ? '1. Research options\n2. Compare pricing...'
                    : '1. Найти варианты\n2. Сравнить условия...'
                }
                className="w-full p-3 bg-white dark:bg-[#222222] border border-zinc-300 dark:border-zinc-700 rounded-xl text-xs font-mono focus:ring-1 focus:ring-zinc-500 focus:outline-none transition-colors text-zinc-900 dark:text-zinc-100"
                autoFocus
              />
            ) : (
              <div
                onClick={() => setIsEditingPlan(true)}
                className="cursor-pointer group rounded-xl p-1 -m-1 hover:bg-zinc-100/70 dark:hover:bg-zinc-800/40 transition-colors"
                title={isEn ? 'Click to edit plan' : 'Нажмите, чтобы редактировать план'}
              >
                <pre className="text-xs text-zinc-600 dark:text-zinc-400 whitespace-pre-wrap font-sans leading-relaxed group-hover:text-zinc-800 dark:group-hover:text-zinc-200 transition-colors">
                  {project.approximate_plan ||
                    (isEn
                      ? 'Approximate plan not specified. Click to add.'
                      : 'Примерный план не задан. Нажмите, чтобы добавить.')}
                </pre>
              </div>
            )}
          </div>
        </div>

        {/* Блок 1: Единая корневая страница-контейнер «Материалы» проекта */}
        <section className="p-6 bg-white dark:bg-[#222222] rounded-3xl border border-zinc-200 dark:border-zinc-800 shadow-xs space-y-4">
          <div className="flex items-center space-x-2.5">
            <div className="w-8 h-8 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 flex items-center justify-center shrink-0">
              <BookOpen className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-700 dark:text-zinc-200">
                {isEn ? 'Materials' : 'Материалы'}
              </h3>
              <p className="text-[11px] text-zinc-400 dark:text-zinc-500">
                {isEn
                  ? 'Single root container for project pages, ideas, scripts, and nested subpages'
                  : 'Единый контейнер проекта с иерархией вложенных страниц заметок'}
              </p>
            </div>
          </div>

          {materialContainer ? (
            <MaterialsTree
              container={materialContainer}
              allNotes={allActiveNotes}
              visualState={project.status === 'completed' ? 'completed' : 'active'}
              projectTitle={project.title}
              showRootTitleAsMaterialsOnly
              onOpenPage={(page) => setSelectedMaterialId(page.id)}
              onCreatePageInside={(parentId, parentTitle) => {
                setCreateMaterialParentId(parentId);
                setCreateMaterialParentTitle(parentTitle || '');
              }}
              onAttachExistingNote={() => setIsAttachMaterialOpen(true)}
              onMovePage={(page) => setPageToMove(page)}
              onDeletePage={handleRequestDeleteMaterial}
              onDetachContainer={project.status === 'completed' ? handleDetachContainer : undefined}
              onDeleteContainer={handleRequestDeleteContainer}
              onPageContextMenu={(e, page) => {
                e.preventDefault();
                e.stopPropagation();
                setPageContextMenu({ x: e.clientX, y: e.clientY, page });
              }}
              language={currentLang}
            />
          ) : (
            <div className="p-6 rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-800 bg-zinc-50/60 dark:bg-[#191919]/60 text-center space-y-3">
              <FileText className="w-6 h-6 text-zinc-300 dark:text-zinc-600 mx-auto" />
              <div className="space-y-1">
                <p className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                  {project.status === 'completed'
                    ? isEn
                      ? 'Project has no materials page (or it was unlinked to Notes)'
                      : 'Страница материалов отсутствует или была отвязана в «Заметки»'
                    : isEn
                      ? 'No materials page yet'
                      : 'У проекта пока нет страницы материалов'}
                </p>
                <p className="text-[11px] text-zinc-400 dark:text-zinc-500 max-w-md mx-auto">
                  {isEn
                    ? 'Click "Create page" to add a Materials page for notes, ideas, and subpages.'
                    : 'Нажмите «Создать страницу», чтобы завести страницу материалов проекта и добавлять туда заметки и подстраницы.'}
                </p>
              </div>
              {project.status === 'active' && (
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleCreateRootMaterialsContainer}
                    className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-full bg-zinc-900 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-zinc-900 text-xs font-bold shadow-xs transition-all cursor-pointer active:scale-95"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{isEn ? 'Create page' : 'Создать страницу'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsAttachMaterialOpen(true)}
                    className="inline-flex items-center space-x-1.5 px-3.5 py-2 rounded-full bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-700 text-xs font-semibold transition-all cursor-pointer active:scale-95"
                  >
                    <span>{isEn ? 'Attach note' : 'Прикрепить заметку'}</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Блок 2: Шаги и действия проекта (конкретные одношаговые задачи GTD) */}
        <section className="p-6 bg-white dark:bg-[#222222] rounded-3xl border border-zinc-200 dark:border-zinc-800 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-700 dark:text-zinc-200">
                {isEn
                  ? `Project Steps & Actions (${steps.length})`
                  : `Шаги и действия проекта (${steps.length})`}
              </h3>
              <p className="text-[11px] text-zinc-400 dark:text-zinc-500">
                {isEn
                  ? 'Concrete physical next actions • Right-click task for menu'
                  : 'Конкретные действия для выполнения проекта • Кликните ПКМ по задаче для меню'}
              </p>
            </div>
          </div>

          <form onSubmit={handleAddStep} className="flex items-center space-x-2">
            <input
              type="text"
              value={newStepTitle}
              onChange={(e) => setNewStepTitle(e.target.value)}
              placeholder={isEn ? 'Add next project step...' : 'Добавить следующий шаг проекта...'}
              className="flex-1 px-4 py-2.5 rounded-full bg-zinc-100 dark:bg-[#191919] border border-zinc-200 dark:border-zinc-700 text-xs focus:outline-none transition-all placeholder:text-zinc-400 text-zinc-900 dark:text-zinc-100"
            />
            <button
              type="submit"
              disabled={!newStepTitle.trim()}
              className="px-5 py-2.5 bg-zinc-900 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-200 disabled:opacity-40 text-white dark:text-zinc-900 rounded-full text-xs font-bold flex items-center space-x-1 shadow-sm cursor-pointer transition-all active:scale-95"
            >
              <Plus className="w-4 h-4" />
              <span>{isEn ? 'Add' : 'Добавить'}</span>
            </button>
          </form>

          {sortedSteps.length === 0 ? (
            <div className="p-5 rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-800 text-center text-xs text-zinc-400 dark:text-zinc-500">
              {isEn ? 'No project steps added yet.' : 'Шаги проекта пока не добавлены.'}
            </div>
          ) : (
            <div className="space-y-2">
              {sortedSteps.map((step) => {
                const isEditing = editingStepId === step.id;

                return (
                  <div
                    key={step.id}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setContextMenuPos({ x: e.clientX, y: e.clientY });
                      setContextMenuTask(step);
                    }}
                    className={`p-3.5 rounded-2xl border flex items-start justify-between text-xs transition-colors group cursor-context-menu ${
                      step.status === 'completed'
                        ? 'bg-zinc-50 dark:bg-[#191919] border-zinc-200 dark:border-zinc-800/80 text-zinc-400 dark:text-zinc-500'
                        : 'bg-zinc-50/70 dark:bg-[#191919] border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 shadow-2xs hover:border-zinc-400 dark:hover:border-zinc-600'
                    }`}
                  >
                    {isEditing ? (
                      <div className="flex items-center space-x-2 flex-1 mr-2">
                        <input
                          type="text"
                          value={editingStepTitle}
                          onChange={(e) => setEditingStepTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (
                              e.key === 'Enter' ||
                              ((e.ctrlKey || e.metaKey) &&
                                (e.key === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter'))
                            ) {
                              handleSaveEditStep(step.id);
                            }
                            if (e.key === 'Escape') setEditingStepId(null);
                          }}
                          autoFocus
                          className="flex-1 px-3 py-1.5 rounded-xl bg-white dark:bg-[#222222] border border-zinc-300 dark:border-zinc-600 text-xs focus:outline-none text-zinc-900 dark:text-zinc-100"
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveEditStep(step.id)}
                          className="p-1.5 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 hover:opacity-90 cursor-pointer"
                          title={isEn ? 'Save' : 'Сохранить'}
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingStepId(null)}
                          className="p-1.5 rounded-lg hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-400 cursor-pointer"
                          title={isEn ? 'Cancel' : 'Отмена'}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-start space-x-3.5 flex-1 min-w-0 mr-2">
                          <div className="pt-0.5 shrink-0">
                            <Checkbox
                              checked={step.status === 'completed'}
                              onChange={() => handleToggleStep(step)}
                              title={isEn ? 'Mark as completed' : 'Отметить выполненным'}
                            />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-start gap-2">
                              <span
                                className={`break-words whitespace-pre-wrap leading-relaxed ${
                                  step.status === 'completed'
                                    ? 'text-zinc-400 dark:text-zinc-500'
                                    : 'font-semibold text-zinc-900 dark:text-zinc-100'
                                }`}
                              >
                                {step.title}
                              </span>
                              {step.id === project.first_step_task_id && (
                                <span className="text-[10px] px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 border border-zinc-300 dark:border-zinc-700 font-bold shrink-0 self-start mt-0.5">
                                  {isEn ? '1st step' : '1-й шаг'}
                                </span>
                              )}
                            </div>
                            {step.notes && (
                              <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400 break-words whitespace-pre-wrap leading-relaxed">
                                {step.notes}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center space-x-2 shrink-0 pt-0.5">
                          {step.destination === 'inbox' && (
                            <span className="flex items-center space-x-1 px-2.5 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700 text-[10px] font-bold">
                              <Inbox className="w-3 h-3" />
                              <span>{isEn ? 'Inbox' : 'В корзине'}</span>
                            </span>
                          )}
                          {step.destination === 'next_actions' && (
                            <span className="flex items-center space-x-1 px-2.5 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700 text-[10px] font-bold">
                              <CheckSquare className="w-3 h-3" />
                              <span>{isEn ? 'Next' : 'Текущие'}</span>
                            </span>
                          )}
                          {step.destination === 'calendar' && (
                            <span className="flex items-center space-x-1 px-2.5 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700 text-[10px] font-bold">
                              <Calendar className="w-3 h-3" />
                              <span>{step.scheduled_date}</span>
                            </span>
                          )}
                          {step.destination === 'waiting_for' && (
                            <span className="flex items-center space-x-1 px-2.5 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700 text-[10px] font-bold">
                              <UserCheck className="w-3 h-3" />
                              <span>{step.delegated_to || (isEn ? 'Waiting' : 'Ожидание')}</span>
                            </span>
                          )}

                          {onProcessStep && step.status !== 'completed' && step.destination === 'inbox' && (
                            <button
                              type="button"
                              onClick={() => onProcessStep(step)}
                              className="flex items-center space-x-1 px-3 py-1 rounded-full bg-zinc-900 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-100 text-white dark:text-zinc-900 text-[11px] font-bold transition-all shadow-xs active:scale-95 cursor-pointer"
                              title={isEn ? 'Process step with GTD wizard' : 'Разобрать шаг по алгоритму ГТД'}
                            >
                              <Play className="w-3 h-3 fill-current" />
                              <span>{isEn ? 'Process' : 'Разобрать'}</span>
                            </button>
                          )}

                          <div className="flex items-center space-x-1">
                            <button
                              type="button"
                              onClick={() => handleStartEditStep(step)}
                              className="p-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-600 dark:text-zinc-300 transition-colors cursor-pointer"
                              title={isEn ? 'Edit title (or right-click)' : 'Редактировать название (или нажмите ПКМ)'}
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteStepTarget(step)}
                              className="p-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-rose-100 dark:hover:bg-rose-950/40 text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer"
                              title={isEn ? 'Delete step (or right-click)' : 'Удалить шаг (или нажмите ПКМ)'}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Контекстное меню ПКМ для шагов */}
      <TaskContextMenu
        task={contextMenuTask}
        position={contextMenuPos}
        onClose={() => setContextMenuPos(null)}
        onEdit={(task) => handleStartEditStep(task)}
        onDelete={(task) => setDeleteStepTarget(task)}
        onToggleStatus={(task) => handleToggleStep(task)}
        onProcess={onProcessStep ? (task) => onProcessStep(task) : undefined}
        language={currentLang}
      />

      {/* Контекстное меню для страниц материалов */}
      {pageContextMenu && (
        <PageContextMenu
          x={pageContextMenu.x}
          y={pageContextMenu.y}
          pageId={pageContextMenu.page.id}
          pageTitle={pageContextMenu.page.title}
          isOpen={Boolean(pageContextMenu)}
          onClose={() => setPageContextMenu(null)}
          onOpenPage={(id) => {
            setSelectedMaterialId(id);
            setPageContextMenu(null);
          }}
          onMovePage={(id) => {
            const target = allActiveNotes.find((n) => n.id === id);
            if (target) setPageToMove(target);
          }}
          onDeletePage={(id) => {
            const target = allActiveNotes.find((n) => n.id === id);
            if (target) handleRequestDeleteMaterial(target);
          }}
          language={currentLang}
        />
      )}

      {/* Создание новой страницы или вложенной подстраницы материалов */}
      <CreateSubpageModal
        isOpen={Boolean(createMaterialParentId)}
        modalTitle={
          createMaterialParentTitle
            ? isEn
              ? `New page inside "${createMaterialParentTitle}"`
              : `Новая подстраница в «${createMaterialParentTitle}»`
            : isEn
              ? 'New material page'
              : 'Новая страница материалов'
        }
        placeholder={isEn ? 'Page title...' : 'Название страницы...'}
        onClose={() => {
          setCreateMaterialParentId(null);
          setCreateMaterialParentTitle('');
        }}
        onCreate={handleCreateMaterialPage}
        language={currentLang}
      />

      {/* Прикрепление существующей заметки внутрь контейнера материалов */}
      <AttachNoteModal
        isOpen={isAttachMaterialOpen}
        containerId={materialContainer?.id || ''}
        allNotes={allActiveNotes}
        projects={projects}
        onClose={() => setIsAttachMaterialOpen(false)}
        onAttach={handleAttachExistingNote}
        language={currentLang}
      />

      {/* Перемещение страницы внутри контейнера материалов */}
      {pageToMove && materialContainer && (
        <MovePageModal
          page={pageToMove}
          allPages={containerMovePages}
          rootContainerId={materialContainer.id}
          rootContainerLabel={isEn ? 'Materials (root)' : 'Материалы (корень)'}
          isOpen={Boolean(pageToMove)}
          onClose={() => setPageToMove(null)}
          onMove={handleMoveMaterialPage}
          language={currentLang}
        />
      )}

      {/* Подтверждение удаления шага */}
      <ConfirmDeleteModal
        isOpen={Boolean(deleteStepTarget)}
        title={deleteStepTarget?.title || ''}
        isPermanent={false}
        onClose={() => setDeleteStepTarget(null)}
        onConfirm={handleConfirmDeleteStep}
        language={currentLang}
      />

      {/* Подтверждение удаления пустой корневой страницы «Материалы» */}
      <ConfirmDeleteModal
        isOpen={Boolean(containerToDelete)}
        title={containerToDelete?.title || ''}
        description={t.materialsDeleteConfirmDesc}
        confirmText={isEn ? 'Move to Trash' : 'Удалить в корзину'}
        onClose={() => setContainerToDelete(null)}
        onConfirm={handleConfirmDeleteContainer}
        language={currentLang}
      />

      {/* Подтверждение удаления материала */}
      <ConfirmDeleteModal
        isOpen={Boolean(materialToDelete)}
        title={materialToDelete?.title || ''}
        description={
          isEn
            ? 'The material page will be moved to Trash.'
            : 'Страница материала будет перемещена в раздел «Мусор».'
        }
        confirmText={isEn ? 'Move to Trash' : 'Удалить в корзину'}
        onClose={() => setMaterialToDelete(null)}
        onConfirm={handleConfirmDeleteMaterial}
        language={currentLang}
      />

      {/* Удаление страницы материала с вложенными страницами */}
      {materialWithChildrenToDelete && (
        <DeletePageModal
          page={materialWithChildrenToDelete}
          childCount={
            allActiveNotes.filter(
              (n) =>
                n.parent_id === materialWithChildrenToDelete.id &&
                n.destination === 'notes' &&
                !n.deleted_at
            ).length
          }
          isOpen={Boolean(materialWithChildrenToDelete)}
          onClose={() => setMaterialWithChildrenToDelete(null)}
          onDeleteHierarchy={() => handleDeleteMaterialHierarchy(materialWithChildrenToDelete)}
          onDeletePromoteChildren={() =>
            handleDeleteMaterialPromoteChildren(materialWithChildrenToDelete)
          }
          language={currentLang}
        />
      )}

      {/* Подтверждение удаления проекта */}
      <ConfirmDeleteModal
        isOpen={isDeleteProjectOpen}
        title={project.title}
        description={
          isEn
            ? 'The project will be moved to Trash. Associated steps and notes will be preserved.'
            : 'Проект будет перемещён в раздел «Мусор». Связанные шаги и заметки сохранятся.'
        }
        confirmText={isEn ? 'Move to Trash' : 'Удалить в корзину'}
        onClose={() => setIsDeleteProjectOpen(false)}
        onConfirm={handleConfirmDeleteProject}
        language={currentLang}
      />
    </>
  );
};
