import React, { useState, useEffect, useRef } from 'react';
import { 
  X, 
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
  Loader2
} from 'lucide-react';
import { Project, Task } from '@shared/types';
import { TaskContextMenu } from '../components/TaskContextMenu';
import { ConfirmDeleteModal } from '../components/ConfirmDeleteModal';
import { Checkbox } from '../components/Checkbox';
import { Language } from '../i18n/translations';

interface ProjectDetailModalProps {
  projectId: string | null;
  isOpen: boolean;
  onClose: () => void;
  onProjectUpdated: () => Promise<void>;
  onProcessStep?: (step: Task) => void;
  language?: Language;
}

export const ProjectDetailModal: React.FC<ProjectDetailModalProps> = ({
  projectId,
  isOpen,
  onClose,
  onProjectUpdated,
  onProcessStep,
  language,
}) => {
  const isEn = (language || (typeof localStorage !== 'undefined' ? localStorage.getItem('gtd-language') : 'ru')) === 'en';
  const [project, setProject] = useState<Project | null>(null);
  const [steps, setSteps] = useState<Task[]>([]);
  const [newStepTitle, setNewStepTitle] = useState('');
  
  // Редактирование плана с автоматическим сохранением
  const [isEditingPlan, setIsEditingPlan] = useState(false);
  const [planDraft, setPlanDraft] = useState('');
  const [planSaveStatus, setPlanSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const planSaveTimerRef = useRef<NodeJS.Timeout | null>(null);
  const planDraftRef = useRef(planDraft);
  const projectRef = useRef(project);

  planDraftRef.current = planDraft;
  projectRef.current = project;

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
      setProject((prev) => (prev ? { ...prev, approximate_plan: cleanPlan || undefined } : null));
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

  const handleModalClose = () => {
    if (planSaveTimerRef.current) {
      clearTimeout(planSaveTimerRef.current);
    }
    const curProj = projectRef.current;
    const curDraft = planDraftRef.current.trim();
    if (window.gtdApi && curProj && curDraft !== (curProj.approximate_plan || '').trim()) {
      window.gtdApi.updateProject(curProj.id, {
        approximate_plan: curDraft || undefined,
      }).then(() => onProjectUpdated()).catch(console.error);
    }
    onClose();
  };

  // Автосохранение плана при размонтировании модального окна
  useEffect(() => {
    return () => {
      if (planSaveTimerRef.current) {
        clearTimeout(planSaveTimerRef.current);
      }
      const curProj = projectRef.current;
      const curDraft = planDraftRef.current.trim();
      if (window.gtdApi && curProj && curDraft !== (curProj.approximate_plan || '').trim()) {
        window.gtdApi.updateProject(curProj.id, {
          approximate_plan: curDraft || undefined,
        }).catch(console.error);
      }
    };
  }, []);

  // Редактирование конкретного шага
  const [editingStepId, setEditingStepId] = useState<string | null>(null);
  const [editingStepTitle, setEditingStepTitle] = useState('');

  // Контекстное меню ПКМ для задач
  const [contextMenuPos, setContextMenuPos] = useState<{ x: number; y: number } | null>(null);
  const [contextMenuTask, setContextMenuTask] = useState<Task | null>(null);
  const [deleteStepTarget, setDeleteStepTarget] = useState<Task | null>(null);
  const [isDeleteProjectOpen, setIsDeleteProjectOpen] = useState(false);

  // Редактирование информации о проекте
  const [isEditingProject, setIsEditingProject] = useState(false);
  const [projectTitleDraft, setProjectTitleDraft] = useState('');
  const [projectDescDraft, setProjectDescDraft] = useState('');
  const [projectCriteriaDraft, setProjectCriteriaDraft] = useState('');

  // Загрузка деталей проекта и его шагов
  const loadProjectData = async () => {
    if (!projectId || !window.gtdApi) return;
    try {
      const data = await window.gtdApi.getProjectById(projectId);
      if (data) {
        setProject(data.project);
        setSteps(data.steps);
        setPlanDraft(data.project.approximate_plan || '');
        setProjectTitleDraft(data.project.title);
        setProjectDescDraft(data.project.description || '');
        setProjectCriteriaDraft(data.project.completion_criteria || '');
      }
    } catch (e) {
      console.error('Failed to load project details:', e);
    }
  };

  useEffect(() => {
    if (isOpen && projectId) {
      loadProjectData();
      setIsEditingPlan(false);
      setIsEditingProject(false);
      setEditingStepId(null);
    } else {
      setProject(null);
      setSteps([]);
    }
  }, [isOpen, projectId]);

  // Закрытие по Escape
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isEditingPlan) {
          if (planSaveTimerRef.current) {
            clearTimeout(planSaveTimerRef.current);
          }
          handleAutoSavePlan(planDraft);
          setIsEditingPlan(false);
        } else if (isEditingProject) {
          setIsEditingProject(false);
        } else if (editingStepId) {
          setEditingStepId(null);
        } else {
          handleModalClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isEditingPlan, isEditingProject, editingStepId, planDraft, onClose]);

  if (!isOpen || !project) return null;

  // Добавление шага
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
      await loadProjectData();
      await onProjectUpdated();
    } catch (err) {
      console.error(err);
    }
  };

  // Переключение статуса проекта
  const handleToggleProjectStatus = async () => {
    if (!window.gtdApi) return;
    try {
      const newStatus = project.status === 'completed' ? 'active' : 'completed';
      await window.gtdApi.updateProject(project.id, { status: newStatus });
      await loadProjectData();
      await onProjectUpdated();
    } catch (err) {
      console.error(err);
    }
  };

  // Переключение статуса задачи/шага проекта
  const handleToggleStep = async (step: Task) => {
    if (!window.gtdApi) return;
    try {
      const newStatus = step.status === 'completed' ? 'active' : 'completed';
      await window.gtdApi.updateTask(step.id, { status: newStatus });
      await loadProjectData();
      await onProjectUpdated();
    } catch (err) {
      console.error(err);
    }
  };

  // Сохранение отредактированного названия шага
  const handleSaveEditStep = async (stepId: string) => {
    if (!window.gtdApi || !editingStepTitle.trim()) {
      setEditingStepId(null);
      return;
    }
    try {
      await window.gtdApi.updateTask(stepId, { title: editingStepTitle.trim() });
      setEditingStepId(null);
      await loadProjectData();
      await onProjectUpdated();
    } catch (err) {
      console.error(err);
    }
  };

  const handleStartEditStep = (step: Task) => {
    setEditingStepId(step.id);
    setEditingStepTitle(step.title);
  };

  // Удаление шага
  const handleDeleteStep = (step: Task) => {
    setDeleteStepTarget(step);
  };

  const handleConfirmDeleteStep = async () => {
    if (!deleteStepTarget || !window.gtdApi) return;
    try {
      await window.gtdApi.deleteTask(deleteStepTarget.id);
      setDeleteStepTarget(null);
      await loadProjectData();
      await onProjectUpdated();
    } catch (err) {
      console.error(err);
    }
  };

  // Удаление проекта
  const handleDeleteProject = () => {
    setIsDeleteProjectOpen(true);
  };

  const handleConfirmDeleteProject = async () => {
    if (!window.gtdApi) return;
    try {
      await window.gtdApi.deleteProject(project.id);
      setIsDeleteProjectOpen(false);
      onClose();
      await onProjectUpdated();
    } catch (err) {
      console.error(err);
    }
  };


  // Сохранение настроек проекта (заголовок, описание, критерии)
  const handleSaveProjectDetails = async () => {
    if (!window.gtdApi) return;
    if (!projectTitleDraft.trim()) {
      alert(isEn ? 'Please specify project title.' : 'Пожалуйста, укажите название проекта.');
      return;
    }
    if (!projectCriteriaDraft.trim()) {
      alert(isEn ? 'Please specify project completion criteria (required).' : 'Пожалуйста, укажите критерий завершения проекта (обязательное поле).');
      return;
    }
    try {
      await window.gtdApi.updateProject(project.id, {
        title: projectTitleDraft.trim(),
        description: projectDescDraft.trim() || undefined,
        completion_criteria: projectCriteriaDraft.trim(),
      });
      setIsEditingProject(false);
      await loadProjectData();
      await onProjectUpdated();
    } catch (err: any) {
      alert(err.message || (isEn ? 'Failed to update project' : 'Ошибка обновления проекта'));
    }
  };

  const handleTogglePin = async () => {
    if (!project || !window.gtdApi) return;
    try {
      const nextPin = !Boolean(project.is_pinned);
      await window.gtdApi.updateProject(project.id, { is_pinned: nextPin });
      setProject({ ...project, is_pinned: nextPin });
      await onProjectUpdated();
    } catch (e) {
      console.error(e);
    }
  };

  const activeSteps = steps.filter((s) => s.status === 'active');
  const completedStepsCount = steps.filter((s) => s.status === 'completed').length;

  // Сортировка шагов: 1-й шаг всегда сверху, далее незавершенные, далее завершенные
  const sortedSteps = [...steps].sort((a, b) => {
    if (a.id === project.first_step_task_id) return -1;
    if (b.id === project.first_step_task_id) return 1;
    if (a.status === 'active' && b.status === 'completed') return -1;
    if (a.status === 'completed' && b.status === 'active') return 1;
    return (a.project_order ?? 0) - (b.project_order ?? 0);
  });

  return (
    <>
      <div 
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs animate-fadeIn select-none p-4"
        onClick={handleModalClose}
      >
        <div 
          className="bg-white dark:bg-[#191919] text-zinc-900 dark:text-zinc-100 rounded-3xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden border border-zinc-200 dark:border-zinc-800 transition-colors"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Шапка проекта */}
          <header className="px-6 py-5 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between bg-zinc-50 dark:bg-[#222222]">
            <div className="flex items-center space-x-3.5 min-w-0 pr-4">
              <div className="w-11 h-11 rounded-2xl bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 flex items-center justify-center shrink-0 shadow-sm">
                <FolderKanban className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center space-x-2">
                  <h2 className="text-lg font-bold truncate tracking-tight text-zinc-900 dark:text-zinc-100">
                    {project.title}
                  </h2>
                  <span className={`text-[10px] uppercase font-bold px-2 py-0.5 rounded-full border ${
                    project.status === 'completed'
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800'
                      : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 border-zinc-200 dark:border-zinc-700'
                  }`}>
                    {project.status === 'completed' ? (isEn ? 'Completed' : 'Завершен') : (isEn ? 'In progress' : 'В работе')}
                  </span>
                  <button
                    onClick={() => setIsEditingProject(!isEditingProject)}
                    className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 p-1 rounded-lg hover:bg-zinc-200/60 dark:hover:bg-zinc-700/60 transition-colors cursor-pointer"
                    title={isEn ? 'Edit project' : 'Редактировать проект'}
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  {isEn 
                    ? `Steps completed: ${completedStepsCount} of ${activeSteps.length + completedStepsCount}`
                    : `Шагов выполнено: ${completedStepsCount} из ${activeSteps.length + completedStepsCount}`}
                </p>
              </div>
            </div>

            <div className="flex items-center space-x-2 shrink-0">
              <button
                onClick={handleToggleProjectStatus}
                className={`flex items-center space-x-1.5 px-4 py-2 rounded-full text-xs font-bold transition-all cursor-pointer ${
                  project.status === 'completed'
                    ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700'
                    : 'bg-zinc-900 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-100 text-white dark:text-zinc-900 shadow-sm'
                }`}
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{project.status === 'completed' ? (isEn ? 'Reopen Project' : 'Вернуть в работу') : (isEn ? 'Complete Project' : 'Завершить проект')}</span>
              </button>

              <button
                onClick={handleTogglePin}
                className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                  Boolean(project.is_pinned)
                    ? 'text-amber-500 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100'
                    : 'text-zinc-400 hover:text-amber-500 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                }`}
                title={Boolean(project.is_pinned) ? (isEn ? 'Unpin project' : 'Открепить проект') : (isEn ? 'Pin project' : 'Закрепить проект')}
              >
                <Pin className={`w-4 h-4 ${Boolean(project.is_pinned) ? 'fill-amber-500' : ''}`} />
              </button>

              <button
                onClick={handleDeleteProject}
                className="w-9 h-9 rounded-full flex items-center justify-center text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                title={isEn ? 'Delete project' : 'Удалить проект'}
              >
                <Trash2 className="w-4 h-4" />
              </button>

              <button
                onClick={handleModalClose}
                className="w-9 h-9 rounded-full flex items-center justify-center text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </header>

          {/* Тело карточки проекта */}
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {/* Режим редактирования метаданных проекта */}
            {isEditingProject ? (
              <div className="p-4 bg-zinc-50 dark:bg-[#222222] rounded-2xl border border-zinc-200 dark:border-zinc-700 space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-300">
                  {isEn ? 'Edit Project' : 'Редактирование проекта'}
                </h4>
                <div>
                  <label className="block text-xs font-semibold text-zinc-500 mb-1">{isEn ? 'Project Title' : 'Название проекта'}</label>
                  <input
                    type="text"
                    value={projectTitleDraft}
                    onChange={(e) => setProjectTitleDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if ((e.ctrlKey || e.metaKey) && (e.key === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter')) handleSaveProjectDetails();
                      if (e.key === 'Escape') setIsEditingProject(false);
                    }}
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#191919] border border-zinc-300 dark:border-zinc-700 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-zinc-500 mb-1">{isEn ? 'Description' : 'Описание'}</label>
                  <textarea
                    rows={2}
                    value={projectDescDraft}
                    onChange={(e) => setProjectDescDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if ((e.ctrlKey || e.metaKey) && (e.key === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter')) {
                        e.preventDefault();
                        handleSaveProjectDetails();
                      }
                    }}
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#191919] border border-zinc-300 dark:border-zinc-700 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-zinc-500 mb-1">
                    {isEn ? 'Completion Criteria' : 'Критерий завершения'} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={projectCriteriaDraft}
                    onChange={(e) => setProjectCriteriaDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if ((e.ctrlKey || e.metaKey) && (e.key === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter')) handleSaveProjectDetails();
                      if (e.key === 'Escape') setIsEditingProject(false);
                    }}
                    placeholder={isEn ? 'What must happen for this project to be considered done...' : 'Что должно произойти, чтобы проект считался завершенным...'}
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#191919] border border-zinc-300 dark:border-zinc-700 text-xs"
                  />
                </div>
                <div className="flex justify-end space-x-2 pt-1">
                  <button
                    onClick={() => setIsEditingProject(false)}
                    className="px-4 py-1.5 rounded-full text-xs font-semibold text-zinc-500 hover:bg-zinc-200 dark:hover:bg-zinc-700 cursor-pointer"
                  >
                    {isEn ? 'Cancel' : 'Отмена'}
                  </button>
                  <button
                    onClick={handleSaveProjectDetails}
                    className="px-4 py-1.5 rounded-full bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 text-xs font-bold shadow-sm cursor-pointer"
                  >
                    {isEn ? 'Save Changes' : 'Сохранить изменения'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {project.description && (
                  <div className="p-4 bg-zinc-50 dark:bg-[#222222] rounded-2xl border border-zinc-200 dark:border-zinc-800">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400 dark:text-zinc-500 block mb-1">
                      {isEn ? 'Description' : 'Описание'}
                    </span>
                    <p className="text-xs text-zinc-700 dark:text-zinc-300 leading-relaxed">{project.description}</p>
                  </div>
                )}

                {project.completion_criteria && (
                  <div className="p-4 bg-zinc-50 dark:bg-[#222222] rounded-2xl border border-zinc-200 dark:border-zinc-800">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-400 flex items-center space-x-1 mb-1">
                      <FileCheck className="w-4 h-4" />
                      <span>{isEn ? 'Completion Criteria' : 'Критерии завершения'}</span>
                    </span>
                    <p className="text-xs text-zinc-800 dark:text-zinc-200 leading-relaxed font-semibold">
                      {project.completion_criteria}
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Примерный план с автоматическим сохранением */}
            <div className="p-4 bg-zinc-50 dark:bg-[#222222] rounded-2xl border border-zinc-200 dark:border-zinc-800">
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
                    onClick={() => {
                      if (isEditingPlan) handleSavePlan();
                      else setIsEditingPlan(true);
                    }}
                    className="text-xs font-bold text-zinc-800 dark:text-zinc-200 hover:underline cursor-pointer"
                  >
                    {isEditingPlan ? (isEn ? 'Done' : 'Готово') : (isEn ? 'Edit Plan' : 'Редактировать план')}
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
                  if ((e.ctrlKey || e.metaKey) && (e.key === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter')) {
                    e.preventDefault();
                    handleSavePlan();
                  }
                }}
                placeholder={isEn ? '1. Research options\n2. Compare pricing...' : '1. Найти варианты\n2. Сравнить условия...'}
                className="w-full p-3 bg-white dark:bg-[#191919] border border-zinc-300 dark:border-zinc-700 rounded-xl text-xs font-mono focus:ring-1 focus:ring-zinc-500 focus:outline-none transition-colors"
                autoFocus
              />
            ) : (
              <div
                onClick={() => setIsEditingPlan(true)}
                className="cursor-pointer group rounded-xl p-1 -m-1 hover:bg-zinc-100/50 dark:hover:bg-zinc-800/40 transition-colors"
                title={isEn ? 'Click to edit plan' : 'Нажмите, чтобы редактировать план'}
              >
                <pre className="text-xs text-zinc-600 dark:text-zinc-400 whitespace-pre-wrap font-sans leading-relaxed group-hover:text-zinc-800 dark:group-hover:text-zinc-200 transition-colors">
                  {project.approximate_plan || (isEn ? 'Approximate plan not specified. Click to add.' : 'Примерный план не задан. Нажмите, чтобы добавить.')}
                </pre>
              </div>
            )}
          </div>

          {/* Связанные действия (шаги проекта) с редактированием и удалением */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                {isEn ? `Project Steps & Actions (${steps.length})` : `Шаги и действия проекта (${steps.length})`} • <span className="normal-case text-[11px] font-normal text-zinc-400">{isEn ? 'Right-click task for menu' : 'Кликните ПКМ по задаче для меню'}</span>
              </h3>
            </div>

            {/* Быстрое добавление нового шага */}
            <form onSubmit={handleAddStep} className="flex items-center space-x-2">
              <input
                type="text"
                value={newStepTitle}
                onChange={(e) => setNewStepTitle(e.target.value)}
                placeholder={isEn ? 'Add next project step...' : 'Добавить следующий шаг проекта...'}
                className="flex-1 px-4 py-2.5 rounded-full bg-zinc-100 dark:bg-[#222222] border border-zinc-200 dark:border-zinc-700 text-xs focus:outline-none transition-all placeholder:text-zinc-400 text-zinc-900 dark:text-zinc-100"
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

            {/* Список шагов */}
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
                        : 'bg-white dark:bg-[#222222] border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 shadow-sm hover:border-zinc-400 dark:hover:border-zinc-600'
                    }`}
                  >
                    {isEditing ? (
                      <div className="flex items-center space-x-2 flex-1 mr-2">
                        <input
                          type="text"
                          value={editingStepTitle}
                          onChange={(e) => setEditingStepTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || ((e.ctrlKey || e.metaKey) && (e.key === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter'))) {
                              handleSaveEditStep(step.id);
                            }
                            if (e.key === 'Escape') setEditingStepId(null);
                          }}
                          autoFocus
                          className="flex-1 px-3 py-1.5 rounded-xl bg-zinc-100 dark:bg-[#191919] border border-zinc-300 dark:border-zinc-600 text-xs focus:outline-none text-zinc-900 dark:text-zinc-100"
                        />
                        <button
                          onClick={() => handleSaveEditStep(step.id)}
                          className="p-1.5 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 hover:opacity-90 cursor-pointer"
                          title={isEn ? 'Save' : 'Сохранить'}
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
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
                              <span className={`break-words whitespace-pre-wrap leading-relaxed ${step.status === 'completed' ? 'text-zinc-400 dark:text-zinc-500' : 'font-semibold text-zinc-900 dark:text-zinc-100'}`}>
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

                          {/* Кнопка "Разобрать" только для ещё неразобранных шагов в корзине */}
                          {onProcessStep && step.status !== 'completed' && step.destination === 'inbox' && (
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onProcessStep(step);
                              }}
                              className="flex items-center space-x-1 px-3 py-1 rounded-full bg-zinc-900 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-100 text-white dark:text-zinc-900 text-[11px] font-bold transition-all shadow-xs active:scale-95 cursor-pointer"
                              title={isEn ? 'Process step with GTD wizard' : 'Разобрать шаг по алгоритму ГТД'}
                            >
                              <Play className="w-3 h-3 fill-current" />
                              <span>{isEn ? 'Process' : 'Разобрать'}</span>
                            </button>
                          )}

                          {/* Явные кнопки редактирования и удаления задачи */}
                          <div className="flex items-center space-x-1">
                            <button
                              onClick={() => handleStartEditStep(step)}
                              className="p-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-600 dark:text-zinc-300 transition-colors cursor-pointer"
                              title={isEn ? 'Edit title (or right-click)' : 'Редактировать название (или нажмите ПКМ)'}
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => handleDeleteStep(step)}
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
          </div>
        </div>
      </div>
    </div>

    {/* Контекстное меню ПКМ */}
    <TaskContextMenu
      task={contextMenuTask}
      position={contextMenuPos}
      onClose={() => setContextMenuPos(null)}
      onEdit={(t) => handleStartEditStep(t)}
      onDelete={(t) => handleDeleteStep(t)}
      onToggleStatus={(t) => handleToggleStep(t)}
      onProcess={onProcessStep ? (t) => { onClose(); onProcessStep(t); } : undefined}
      language={language}
    />

    {/* Красивое окно подтверждения удаления шага проекта */}
    <ConfirmDeleteModal
      isOpen={Boolean(deleteStepTarget)}
      title={deleteStepTarget?.title || ''}
      isPermanent={false}
      onClose={() => setDeleteStepTarget(null)}
      onConfirm={handleConfirmDeleteStep}
      language={language}
    />

    {/* Красивое окно подтверждения удаления проекта */}
    <ConfirmDeleteModal
      isOpen={isDeleteProjectOpen}
      title={project.title}
      isPermanent={true}
      onClose={() => setIsDeleteProjectOpen(false)}
      onConfirm={handleConfirmDeleteProject}
      language={language}
    />
  </>
  );
};
