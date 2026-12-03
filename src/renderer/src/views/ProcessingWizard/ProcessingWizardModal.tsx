import React, { useState, useEffect, useRef } from 'react';
import { 
  ArrowLeft, 
  Pause, 
  CheckCircle2, 
  Trash2, 
  FileText, 
  Calendar, 
  Clock, 
  UserCheck, 
  Zap, 
  Sparkles,
  SkipForward,
  X,
  FolderKanban,
  AlertCircle,
  ArrowRight,
} from 'lucide-react';
import { Task, GTDQuestionId, Project } from '@shared/types';
import { GTDStateMachine } from '@domain/gtd/stateMachine';
import { GTDAnswer } from '@domain/gtd/types';
import { CustomDatePicker } from '../../components/CustomDatePicker';
import { CustomTimePicker } from '../../components/CustomTimePicker';
import { TaskReminderPicker } from '../../components/TaskReminderPicker';
import { SelectProjectModal } from '../../components/SelectProjectModal';
import { Language } from '../../i18n/translations';
import { ModalPortal } from '../../components/ModalPortal';

interface ProcessingWizardModalProps {
  isOpen: boolean;
  onClose: () => void;
  inboxTasks: Task[];
  projects: Project[];
  initialTask?: Task | null;
  initialQuestion?: GTDQuestionId;
  onTaskUpdated: () => Promise<void>;
  onCreateProjectRequested?: (sourceTask: Task) => void;
  language?: Language;
}

export const ProcessingWizardModal: React.FC<ProcessingWizardModalProps> = ({
  isOpen,
  onClose,
  inboxTasks,
  projects,
  initialTask,
  initialQuestion,
  onTaskUpdated,
  onCreateProjectRequested,
  language,
}) => {
  const isEn = (language || (typeof localStorage !== 'undefined' ? localStorage.getItem('gtd-language') : 'ru')) === 'en';
  const todayStr = new Date().toISOString().split('T')[0];
  const [currentTask, setCurrentTask] = useState<Task | null>(null);
  const [currentQuestion, setCurrentQuestion] = useState<GTDQuestionId>('WHAT_IS_IT');
  const [historyStack, setHistoryStack] = useState<GTDQuestionId[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [skippedTaskIds, setSkippedTaskIds] = useState<string[]>([]);

  // Состояние поля заметок для шага «Что это?»
  const [taskNotes, setTaskNotes] = useState('');

  // Состояния для форм
  const [delegatedTo, setDelegatedTo] = useState('');
  const [waitingFor, setWaitingFor] = useState('');
  const [delegatedDate, setDelegatedDate] = useState(todayStr);
  const [checkDate, setCheckDate] = useState('');

  const [scheduledDate, setScheduledDate] = useState('');
  const [scheduledTime, setScheduledTime] = useState('');
  const [reminderOffset, setReminderOffset] = useState<number | null>(null);

  // Состояния для формы создания проекта непосредственно внутри мастера
  const [projectTitleDraft, setProjectTitleDraft] = useState('');
  const [projectDescDraft, setProjectDescDraft] = useState('');
  const [projectFirstStepDraft, setProjectFirstStepDraft] = useState('');
  const [projectApproximatePlanDraft, setProjectApproximatePlanDraft] = useState('');
  const [projectCriteriaDraft, setProjectCriteriaDraft] = useState('');
  const [isCreatingProject, setIsCreatingProject] = useState(false);
  const [isSelectProjectModalOpen, setIsSelectProjectModalOpen] = useState(false);

  const isInitializedRef = useRef(false);
  const primaryButtonRef = useRef<HTMLButtonElement | null>(null);
  const yesButtonRef = useRef<HTMLButtonElement | null>(null);
  const noButtonRef = useRef<HTMLButtonElement | null>(null);
  const projectButtonRef = useRef<HTMLButtonElement | null>(null);

  // Инициализация задачи и сессии строго один раз при открытии модального окна
  useEffect(() => {
    if (!isOpen) {
      isInitializedRef.current = false;
      setSkippedTaskIds([]);
      return;
    }

    if (isInitializedRef.current) {
      // Модальное окно уже открыто и шаг в процессе — не сбрасывать состояние при фоновом обновлении задач
      return;
    }
    isInitializedRef.current = true;

    const initWizard = async () => {
      setReminderOffset(null);
      // Если передан конкретный initialTask (по выбору пользователя или первый шаг проекта)
      if (initialTask) {
        setCurrentTask(initialTask);
        setTaskNotes(initialTask.notes || '');
        setCurrentQuestion(initialQuestion || (initialTask.project_id ? 'FOR_ME' : 'WHAT_IS_IT'));
        setHistoryStack([]);
        if (window.gtdApi) {
          try {
            const sess = await window.gtdApi.startSession(initialTask.id);
            if (sess) setSessionId(sess.id);
          } catch (e) {
            console.warn(e);
          }
        }
        return;
      }

      // При последовательном разборе корзины по порядку всегда начинаем с 1-го шага («Что это?»)
      const available = inboxTasks.filter((t) => !skippedTaskIds.includes(t.id));
      if (available.length > 0) {
        setCurrentTask(available[0]);
        setTaskNotes(available[0].notes || '');
        setCurrentQuestion('WHAT_IS_IT');
        setHistoryStack([]);
        if (window.gtdApi) {
          try {
            const sess = await window.gtdApi.startSession(available[0].id);
            if (sess) setSessionId(sess.id);
          } catch (e) {
            console.warn(e);
          }
        }
      } else {
        setCurrentTask(null);
      }
    };

    initWizard();
  }, [isOpen, initialTask?.id]);

  // Фокус на кнопку выбора при смене вопроса для удобной навигации Tab + Enter / Arrow
  useEffect(() => {
    if (!isOpen || !currentTask) return;
    const timer = setTimeout(() => {
      if (yesButtonRef.current) {
        yesButtonRef.current.focus();
      } else {
        primaryButtonRef.current?.focus();
      }
    }, 50);
    return () => clearTimeout(timer);
  }, [isOpen, currentQuestion, currentTask?.id]);

  // Предзаполнение данных проекта при переходе к созданию проекта из разбора
  useEffect(() => {
    if (currentQuestion === 'CREATE_PROJECT_FORM' && currentTask) {
      setProjectTitleDraft(currentTask.title);
      setProjectDescDraft(taskNotes || currentTask.notes || '');
      setProjectFirstStepDraft(''); // Первый шаг изначально пустой
      setProjectApproximatePlanDraft('');
      setProjectCriteriaDraft('');
    }
  }, [currentQuestion, currentTask?.id]);

  // Управление с клавиатуры: стрелки наводят фокус на кнопки, подтверждение через Enter, Backspace - назад
  useEffect(() => {
    if (!isOpen || !currentTask || isSelectProjectModalOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      // Прерывание разбора при нажатии Escape
      if (e.key === 'Escape') {
        e.preventDefault();
        handlePause();
        return;
      }

      const activeEl = document.activeElement;
      const isInput = activeEl && (
        activeEl.tagName === 'INPUT' ||
        activeEl.tagName === 'TEXTAREA' ||
        activeEl.tagName === 'SELECT' ||
        (activeEl as HTMLElement).isContentEditable
      );

      // Кнопка «Назад» через Backspace, если не введено/не выделено текстовое поле
      if (e.key === 'Backspace' && !isInput && historyStack.length > 0) {
        e.preventDefault();
        handleStepBack();
        return;
      }

      if (isInput) return;

      // Навигация стрелками: только наведение фокуса (навестись), подтверждение строго через Enter/Space
      if (currentQuestion === 'IS_SINGLE_STEP') {
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          noButtonRef.current?.focus();
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          yesButtonRef.current?.focus();
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          projectButtonRef.current?.focus();
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          yesButtonRef.current?.focus();
        }
      } else if (['ACTIONABLE', 'FOR_ME', 'IS_NOW'].includes(currentQuestion)) {
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
          e.preventDefault();
          noButtonRef.current?.focus();
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
          e.preventDefault();
          yesButtonRef.current?.focus();
        }
      } else if (currentQuestion === 'IS_TWO_MINUTES') {
        if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
          e.preventDefault();
          noButtonRef.current?.focus();
        } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
          e.preventDefault();
          yesButtonRef.current?.focus();
        }
      } else if (currentQuestion === 'CHOOSE_NOT_ACTIONABLE') {
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
          e.preventDefault();
          noButtonRef.current?.focus();
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
          e.preventDefault();
          yesButtonRef.current?.focus();
        }
      } else if (currentQuestion === 'WHAT_IS_IT') {
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
          e.preventDefault();
          noButtonRef.current?.focus();
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
          e.preventDefault();
          yesButtonRef.current?.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, currentTask, currentQuestion, isSelectProjectModalOpen, historyStack.length]);

  if (!isOpen) return null;

  const handleStepAnswer = async (answer: GTDAnswer, payload?: any) => {
    if (!currentTask) return;

    try {
      // Если пользователь ранее выбрал проект, вернулся назад на «Одношаговая?» и нажал «Да» (автономная задача)
      if (currentQuestion === 'IS_SINGLE_STEP' && answer === 'YES' && currentTask.project_id) {
        if (window.gtdApi) {
          await window.gtdApi.updateTask(currentTask.id, { project_id: null });
        }
        currentTask.project_id = null;
        await onTaskUpdated();
      }

      // Для первого шага проекта: если он на шаге IS_NOW отвечает YES,
      // мы пропускаем IS_SINGLE_STEP (так как он заведомо одношаговый)
      // и переходим сразу к IS_TWO_MINUTES!
      let result;
      if (currentTask.project_id && currentQuestion === 'IS_NOW' && answer === 'YES') {
        result = { nextQuestion: 'IS_TWO_MINUTES' as GTDQuestionId };
      } else {
        result = GTDStateMachine.transition(currentQuestion, answer, payload);
      }

      if (result.isCompletedItem && result.taskUpdates) {
        // Сохраняем изменения задачи в базе данных
        if (window.gtdApi) {
          await window.gtdApi.updateTask(currentTask.id, result.taskUpdates);
          if (sessionId) {
            await window.gtdApi.completeSession(sessionId);
            setSessionId(null);
          }
        } else {
          Object.assign(currentTask, result.taskUpdates);
        }

        await onTaskUpdated();

        // Сброс полей ввода
        setDelegatedTo('');
        setWaitingFor('');
        setDelegatedDate(todayStr);
        setCheckDate('');
        setScheduledDate('');
        setScheduledTime('');
        setReminderOffset(null);

        // Если это была обработка выбранной задачи или 1-го шага проекта
        if (initialTask && currentTask.id === initialTask.id) {
          onClose();
          return;
        }

        // Переходим к следующей задаче из корзины (исключая пропущенные в текущей сессии)
        const remaining = inboxTasks.filter((t) => t.id !== currentTask.id && !skippedTaskIds.includes(t.id));
        if (remaining.length > 0) {
          const next = remaining[0];
          setCurrentTask(next);
          setTaskNotes(next.notes || '');
          setCurrentQuestion('WHAT_IS_IT');
          setHistoryStack([]);
          if (window.gtdApi) {
            const newSess = await window.gtdApi.startSession(next.id);
            if (newSess) setSessionId(newSess.id);
          }
        } else {
          setCurrentTask(null);
        }
      } else if (result.nextQuestion !== 'COMPLETED') {
        // Если шаг вернул обновления задачи (например сохранение описания в «Что это?»)
        if (result.taskUpdates) {
          if (window.gtdApi) {
            await window.gtdApi.updateTask(currentTask.id, result.taskUpdates);
          }
          Object.assign(currentTask, result.taskUpdates);
          await onTaskUpdated();
        }

        // Переход к следующему вопросу внутри той же задачи
        setHistoryStack((prev) => [...prev, currentQuestion]);
        setCurrentQuestion(result.nextQuestion);

        if (window.gtdApi && sessionId) {
          await window.gtdApi.saveStepAnswer(sessionId, currentQuestion, answer, {
            nextQuestion: result.nextQuestion,
            payload,
          });
        }
      }
    } catch (err: any) {
      alert(err.message || (isEn ? 'Error processing step' : 'Ошибка при обработке шага'));
    }
  };

  const handleChooseProjectForTask = async (project: Project) => {
    setIsSelectProjectModalOpen(false);
    await handleStepAnswer('SELECT_PROJECT', { projectId: project.id });
  };

  const clearActiveSession = async () => {
    if (window.gtdApi && sessionId) {
      try {
        await window.gtdApi.completeSession(sessionId);
      } catch (e) {
        console.warn(e);
      }
      setSessionId(null);
    }
  };

  const handleSkipCurrentTask = async () => {
    if (!currentTask) return;
    const nextSkipped = [...skippedTaskIds, currentTask.id];
    setSkippedTaskIds(nextSkipped);

    // Сброс полей
    setDelegatedTo('');
    setWaitingFor('');
    setDelegatedDate(todayStr);
    setCheckDate('');
    setScheduledDate('');
    setScheduledTime('');
    setReminderOffset(null);

    await clearActiveSession();

    const remaining = inboxTasks.filter((t) => t.id !== currentTask.id && !nextSkipped.includes(t.id));
    if (remaining.length > 0) {
      const next = remaining[0];
      setCurrentTask(next);
      setTaskNotes(next.notes || '');
      setCurrentQuestion('WHAT_IS_IT');
      setHistoryStack([]);
      if (window.gtdApi) {
        try {
          const newSess = await window.gtdApi.startSession(next.id);
          if (newSess) setSessionId(newSess.id);
        } catch (e) {
          console.warn(e);
        }
      }
    } else {
      setCurrentTask(null);
    }
  };

  const handleCloseCompleted = async () => {
    await clearActiveSession();
    onClose();
  };

  const handleStepBack = async () => {
    if (historyStack.length === 0) return;
    const previousQuestion = historyStack[historyStack.length - 1];
    setHistoryStack((prev) => prev.slice(0, -1));
    setCurrentQuestion(previousQuestion);

    if (window.gtdApi && sessionId) {
      await window.gtdApi.stepBack(sessionId);
    }
  };

  const handlePause = async () => {
    if (window.gtdApi && sessionId) {
      await window.gtdApi.pauseSession(sessionId);
    }
    onClose();
  };

  const handleCreateProjectFromWizardStep = async () => {
    if (
      !currentTask ||
      !projectTitleDraft.trim() ||
      !projectFirstStepDraft.trim() ||
      !projectCriteriaDraft.trim() ||
      isCreatingProject
    ) {
      return;
    }

    setIsCreatingProject(true);
    try {
      if (window.gtdApi) {
        // Создаем проект в БД с привязкой текущей задачи в качестве 1-го шага
        const result = await window.gtdApi.createProject({
          title: projectTitleDraft.trim(),
          description: projectDescDraft.trim() || undefined,
          firstStepTitle: projectFirstStepDraft.trim(),
          approximatePlan: projectApproximatePlanDraft.trim() || undefined,
          completionCriteria: projectCriteriaDraft.trim(),
          existingTaskId: currentTask.id,
        });

        // После создания проекта первый шаг задачи направляется к вопросу «Делать мне?»
        const updatedTask: Task = {
          ...currentTask,
          title: projectFirstStepDraft.trim(),
          project_id: result.project.id,
          project_order: 1,
        };
        setCurrentTask(updatedTask);
        setHistoryStack((prev) => [...prev, 'CREATE_PROJECT_FORM']);
        setCurrentQuestion('FOR_ME');

        await onTaskUpdated();
      }
    } catch (err: any) {
      alert(err.message || (isEn ? 'Failed to create project' : 'Ошибка создания проекта'));
    } finally {
      setIsCreatingProject(false);
    }
  };

  const isProjectFirstStepReview = Boolean(initialTask?.project_id || historyStack.includes('CREATE_PROJECT_FORM'));
  const progress = GTDStateMachine.getStepNumber(currentQuestion, isProjectFirstStepReview);
  const questionTitle = GTDStateMachine.getQuestionTitle(currentQuestion, isEn ? 'en' : 'ru');
  const currentProject = currentTask?.project_id ? projects.find((p) => p.id === currentTask.project_id) : null;

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 !m-0 z-[110] flex items-center justify-center bg-black/60 backdrop-blur-md animate-fadeIn select-none"
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
      >
      <div className="bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 w-full max-w-3xl h-[85vh] max-h-[720px] rounded-3xl shadow-2xl flex flex-col overflow-hidden border border-zinc-200 dark:border-zinc-800 transition-colors">
        {/* Минималистичная верхняя навигационная панель мастера (скрыта, когда разбор завершён) */}
        {currentTask && (
          <>
            <header className="px-6 py-3 flex items-center justify-between bg-zinc-50/80 dark:bg-zinc-900/90 border-b border-zinc-200/50 dark:border-zinc-800/50 relative">
              {/* Левая часть: кнопка Назад (если доступна) */}
              <div className="flex items-center min-w-[36px]">
                {historyStack.length > 0 && (
                  <button
                    onClick={handleStepBack}
                    className="p-1.5 rounded-full text-zinc-600 hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-white hover:bg-zinc-200/70 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                    title={isEn ? 'Back to previous question (Backspace)' : 'Назад к предыдущему вопросу (Backspace)'}
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Капсула с номером шага x/n строго по центру панели */}
              <div className="absolute left-1/2 -translate-x-1/2 px-3.5 py-1.5 rounded-2xl bg-purple-100 dark:bg-[#2b173f] border border-purple-200 dark:border-purple-500/30 text-purple-700 dark:text-[#c084fc] font-bold text-sm tracking-wide shadow-xs flex items-center justify-center pointer-events-none">
                {progress.step}/{progress.total}
              </div>

              {/* Правая часть: кнопка Пропустить (->) и кнопка Закрыть (X) */}
              <div className="flex items-center space-x-1.5">
                <button
                  onClick={handleSkipCurrentTask}
                  className="p-2 rounded-full text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white hover:bg-zinc-200/70 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                  title={isEn ? 'Skip task (process later)' : 'Пропустить задачу (разобрать позже)'}
                >
                  <ArrowRight className="w-5 h-5" />
                </button>
                <button
                  onClick={handlePause}
                  className="p-2 rounded-full text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white hover:bg-zinc-200/70 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                  title={isEn ? 'Pause and close wizard (Esc)' : 'Приостановить и закрыть разбор (Esc)'}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </header>

            {/* Тонкий фиолетовый индикатор прогресса под панелью */}
            <div className="w-full bg-zinc-200 dark:bg-zinc-800 h-[2.5px] overflow-hidden">
              <div
                className="bg-purple-600 dark:bg-purple-500 h-[2.5px] transition-all duration-300"
                style={{ width: `${(progress.step / progress.total) * 100}%` }}
              />
            </div>
          </>
        )}

        {/* Центральное рабочее тело */}
        {!currentTask ? (
          // Экран успешного завершения разбора (верхняя панель скрыта)
          <div className="flex-1 flex flex-col items-center justify-center text-center px-8 py-10 relative">
            <button
              onClick={handleCloseCompleted}
              className="absolute top-4 right-5 p-2 rounded-full text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
              title={isEn ? 'Close' : 'Закрыть'}
            >
              <X className="w-5 h-5" />
            </button>
            <div className="w-16 h-16 rounded-3xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mb-5 shadow-sm">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <h3 className="text-xl font-extrabold text-zinc-900 dark:text-zinc-100 mb-2.5">
              {isEn ? 'All available items processed' : 'Все доступные элементы обработаны'}
            </h3>
            <p className="text-sm text-zinc-500 dark:text-zinc-400 max-w-md mb-7 leading-relaxed">
              {skippedTaskIds.length > 0
                ? isEn
                  ? 'Processed items are organized into their sections. Skipped items remain in your Inbox for later.'
                  : 'Обработанные задачи распределены по разделам, а пропущенные остались в корзине.'
                : isEn
                ? 'All items are organized into their respective sections and ready for action.'
                : 'Все задачи распределены по соответствующим разделам и готовы к выполнению.'}
            </p>
            <button
              ref={primaryButtonRef}
              onClick={handleCloseCompleted}
              className="px-6 py-2.5 rounded-full bg-indigo-600 hover:bg-indigo-700 dark:bg-purple-600 dark:hover:bg-purple-500 text-white font-bold text-xs shadow-md transition-all cursor-pointer focus:ring-4 focus:ring-indigo-500/50 outline-none"
            >
              {isEn ? 'Return to tasks' : 'Вернуться к делам'}
            </button>
          </div>
        ) : currentQuestion === 'CREATE_PROJECT_FORM' ? (
          /* Экран создания проекта (в точности как на втором скриншоте: 1 слайдер, без двойных рамок) */
          <div className="flex-1 overflow-y-auto px-8 py-6 space-y-4 custom-scrollbar">
            <div>
              <h2 className="text-lg font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
                {isEn ? 'New Project' : 'Новый проект'}
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {isEn ? 'Desired outcome requiring multiple actions' : 'Желаемый результат из нескольких действий'}
              </p>
            </div>

            {/* НАЗВАНИЕ ПРОЕКТА * */}
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-400 mb-1.5">
                {isEn ? 'Project Title' : 'Название проекта'} <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={projectTitleDraft}
                onChange={(e) => setProjectTitleDraft(e.target.value)}
                placeholder={isEn ? 'e.g. Launch online store' : 'Например: Запустить интернет-магазин'}
                className="w-full px-4 py-2.5 rounded-2xl bg-zinc-100 dark:bg-zinc-800/70 border border-transparent focus:border-indigo-500 dark:focus:border-purple-400 text-sm focus:outline-none transition-all placeholder:text-zinc-400 text-zinc-900 dark:text-zinc-100"
              />
            </div>

            {/* ОПИСАНИЕ (НЕОБЯЗАТЕЛЬНО) */}
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-400 mb-1.5">
                {isEn ? 'Description (optional)' : 'Описание (необязательно)'}
              </label>
              <textarea
                rows={2}
                value={projectDescDraft}
                onChange={(e) => setProjectDescDraft(e.target.value)}
                placeholder={isEn ? 'Context or details...' : 'Контекст или детали...'}
                className="w-full px-4 py-2 rounded-2xl bg-zinc-100 dark:bg-zinc-800/70 border border-transparent focus:border-indigo-500 dark:focus:border-purple-400 text-xs focus:outline-none resize-none placeholder:text-zinc-400 text-zinc-900 dark:text-zinc-100"
              />
            </div>

            {/* ПЕРВЫЙ СЛЕДУЮЩИЙ ШАГ * (в фиолетовой рамке) */}
            <div className="p-4 bg-indigo-50/60 dark:bg-purple-950/30 rounded-2xl border border-indigo-100 dark:border-purple-900/50 space-y-2">
              <label className="block text-xs font-bold uppercase tracking-wider text-indigo-900 dark:text-purple-200">
                {isEn ? 'First Next Action' : 'Первый следующий шаг'} <span className="text-rose-500">*</span>
              </label>

              <div className="flex items-start space-x-2 text-xs text-indigo-900 dark:text-purple-200 bg-indigo-100/70 dark:bg-purple-900/40 p-3 rounded-xl">
                <AlertCircle className="w-4 h-4 shrink-0 text-indigo-600 dark:text-purple-400 mt-0.5" />
                <span>
                  <strong>{isEn ? 'GTD Rule:' : 'Правило ГТД:'}</strong> {isEn
                    ? 'The first step must be a concrete physical action that can be executed directly without further planning.'
                    : 'Первый шаг должен быть одним конкретным действием, которое можно выполнить без дополнительного разложения на несколько шагов.'}
                </span>
              </div>

              <input
                type="text"
                required
                value={projectFirstStepDraft}
                onChange={(e) => setProjectFirstStepDraft(e.target.value)}
                placeholder={isEn ? 'e.g. Request price list from supplier' : 'Например: Запросить прайс-лист у поставщика'}
                className="w-full px-4 py-2.5 rounded-xl bg-white dark:bg-zinc-800 border border-indigo-200 dark:border-purple-800/80 text-sm focus:outline-none focus:ring-2 focus:ring-purple-500 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400"
              />
            </div>

            {/* ПРИМЕРНЫЙ ПЛАН ДЕЙСТВИЙ */}
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-400 mb-1.5">
                {isEn ? 'Approximate Plan' : 'Примерный план действий'}
              </label>
              <textarea
                rows={3}
                value={projectApproximatePlanDraft}
                onChange={(e) => setProjectApproximatePlanDraft(e.target.value)}
                placeholder={isEn ? '1. Research options\n2. Compare pricing...' : '1. Найти варианты\n2. Сравнить условия...'}
                className="w-full px-4 py-2 rounded-2xl bg-zinc-100 dark:bg-zinc-800/70 border border-transparent focus:border-indigo-500 dark:focus:border-purple-400 text-xs focus:outline-none font-mono resize-none text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400"
              />
            </div>

            {/* КРИТЕРИИ ЗАВЕРШЕНИЯ * */}
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-400 mb-1.5">
                {isEn ? 'Completion Criteria' : 'Критерии завершения'} <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={projectCriteriaDraft}
                onChange={(e) => setProjectCriteriaDraft(e.target.value)}
                placeholder={isEn ? 'When is this project considered completed? (required)' : 'Когда проект считается закрытым? (обязательно)'}
                className="w-full px-4 py-2.5 rounded-2xl bg-zinc-100 dark:bg-zinc-800/70 border border-transparent focus:border-indigo-500 dark:focus:border-purple-400 text-sm focus:outline-none text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400"
              />
            </div>

            {/* Кнопки действий */}
            <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-end space-x-3">
              <button
                type="button"
                onClick={handleStepBack}
                className="px-5 py-2.5 rounded-full text-xs font-semibold text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                {isEn ? 'Cancel (Esc)' : 'Отмена (Esc)'}
              </button>
              <button
                ref={primaryButtonRef}
                type="button"
                onClick={handleCreateProjectFromWizardStep}
                disabled={
                  !projectTitleDraft.trim() ||
                  !projectFirstStepDraft.trim() ||
                  !projectCriteriaDraft.trim() ||
                  isCreatingProject
                }
                className="flex items-center space-x-2 px-6 py-2.5 rounded-full bg-indigo-600 hover:bg-indigo-700 dark:bg-purple-600 dark:hover:bg-purple-500 disabled:opacity-50 text-white text-xs font-bold shadow-md cursor-pointer transition-all active:scale-95 outline-none"
              >
                <span>{isCreatingProject ? (isEn ? 'Creating...' : 'Создание...') : (isEn ? 'Create & Process 1st Step' : 'Создать и обработать 1-й шаг')}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-8 flex flex-col justify-between">
            {/* Карточка текущей задачи Material 3 */}
            <div className="p-6 bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200/80 dark:border-zinc-700/60 rounded-3xl mb-6 shadow-sm">
              <div className="text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-purple-400 mb-1.5 flex items-center space-x-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  {currentTask.project_id 
                    ? (currentProject 
                        ? (isEn ? `Project step: "${currentProject.title}"` : `Шаг проекта «${currentProject.title}»`) 
                        : (isEn ? 'Project step' : 'Шаг проекта')) 
                    : (isEn ? 'Current task to process' : 'Текущая задача для обработки')}
                </span>
              </div>
              <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-100 leading-snug">{currentTask.title}</h2>
              {currentTask.notes && (
                <div className="text-xs text-zinc-600 dark:text-zinc-400 mt-2 bg-white/70 dark:bg-zinc-800 p-3 rounded-2xl border border-zinc-200/50 dark:border-zinc-700/50 max-h-24 overflow-y-auto whitespace-pre-wrap leading-relaxed custom-scrollbar">
                  {currentTask.notes}
                </div>
              )}
            </div>

            {/* Интерактивная область активного вопроса */}
            <div className="flex-1 flex flex-col items-center justify-center text-center max-w-xl mx-auto w-full my-auto py-4">
              <h3 className="text-2xl font-extrabold text-zinc-900 dark:text-zinc-100 mb-8 leading-tight">
                {questionTitle}
              </h3>

                {/* 0. Вводный вопрос: «Что это?» */}
                {currentQuestion === 'WHAT_IS_IT' && (
                  <div className="w-full space-y-5 max-w-lg mx-auto text-left">
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 text-center">
                      {isEn ? 'Clarify what this item is, and add notes or criteria if needed.' : 'Разберись, что это, и добавь пояснение, если нужно.'}
                    </p>
                    <div>
                      <textarea
                        value={taskNotes}
                        onChange={(e) => setTaskNotes(e.target.value)}
                        placeholder={isEn ? 'Explanation, details, links, or criteria...' : 'Пояснение, детали, ссылки или критерии...'}
                        rows={4}
                        className="w-full px-4 py-3 rounded-2xl bg-white dark:bg-zinc-800 border border-zinc-300 dark:border-zinc-700 text-sm focus:ring-2 focus:ring-indigo-500 dark:focus:ring-purple-500 focus:outline-none resize-none text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-3 pt-2">
                      <button
                        ref={yesButtonRef}
                        onClick={() => {
                          const trimmed = taskNotes.trim();
                          const original = (currentTask.notes || '').trim();
                          const hasChanged = trimmed !== original;
                          handleStepAnswer('CONTINUE', {
                            notes: hasChanged ? (trimmed || null) : currentTask.notes,
                          });
                        }}
                        className="py-3.5 px-6 rounded-2xl bg-indigo-600 hover:bg-indigo-700 dark:bg-purple-600 dark:hover:bg-purple-500 text-white font-bold text-sm shadow-md transition-all active:scale-[0.98] cursor-pointer text-center focus:ring-4 focus:ring-indigo-500/50 outline-none"
                      >
                        {isEn ? 'Continue' : 'Продолжить'}
                      </button>
                      <button
                        ref={noButtonRef}
                        onClick={() => handleStepAnswer('SKIP')}
                        className="py-3.5 px-6 rounded-2xl border-2 border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-750 text-zinc-700 dark:text-zinc-300 font-bold text-sm transition-all active:scale-[0.98] cursor-pointer text-center focus:ring-4 focus:ring-zinc-400 outline-none"
                      >
                        {isEn ? 'Skip' : 'Пропустить'}
                      </button>
                    </div>
                  </div>
                )}

                {/* 1. Бинарные вопросы: ACTIONABLE, FOR_ME, IS_NOW */}
                {['ACTIONABLE', 'FOR_ME', 'IS_NOW'].includes(currentQuestion) && (
                  <div className="grid grid-cols-2 gap-4 w-full">
                    <button
                      ref={yesButtonRef}
                      onClick={() => handleStepAnswer('YES')}
                      className="py-5 px-6 rounded-3xl border-2 border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/40 hover:bg-emerald-500 text-emerald-800 dark:text-emerald-300 hover:text-white font-bold text-lg shadow-sm transition-all active:scale-[0.98] cursor-pointer flex items-center justify-center space-x-2 focus:ring-4 focus:ring-emerald-500/50 outline-none"
                    >
                      <span>{isEn ? 'Yes' : 'Да'}</span>
                    </button>
                    <button
                      ref={noButtonRef}
                      onClick={() => handleStepAnswer('NO')}
                      className="py-5 px-6 rounded-3xl border-2 border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 hover:text-white font-bold text-lg shadow-sm transition-all active:scale-[0.98] cursor-pointer focus:ring-4 focus:ring-zinc-400 dark:focus:ring-zinc-500 outline-none"
                    >
                      {isEn ? 'No' : 'Нет'}
                    </button>
                  </div>
                )}

                {/* Вопрос «Одношаговая?»: Да и Нет сверху, а ниже кнопка «Да, выбрать проект» на всю ширину двух кнопок */}
                {currentQuestion === 'IS_SINGLE_STEP' && (
                  <div className="w-full space-y-3">
                    <div className="grid grid-cols-2 gap-4 w-full">
                      <button
                        ref={yesButtonRef}
                        onClick={() => handleStepAnswer('YES')}
                        className="py-5 px-6 rounded-3xl border-2 border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/40 hover:bg-emerald-500 text-emerald-800 dark:text-emerald-300 hover:text-white font-bold text-lg shadow-sm transition-all active:scale-[0.98] cursor-pointer flex items-center justify-center space-x-2 focus:ring-4 focus:ring-emerald-500/50 outline-none"
                      >
                        <span>{isEn ? 'Yes' : 'Да'}</span>
                      </button>
                      <button
                        ref={noButtonRef}
                        onClick={() => handleStepAnswer('NO')}
                        className="py-5 px-6 rounded-3xl border-2 border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 hover:text-white font-bold text-lg shadow-sm transition-all active:scale-[0.98] cursor-pointer focus:ring-4 focus:ring-zinc-400 dark:focus:ring-zinc-500 outline-none"
                      >
                        {isEn ? 'No' : 'Нет'}
                      </button>
                    </div>

                    <button
                      ref={projectButtonRef}
                      onClick={() => setIsSelectProjectModalOpen(true)}
                      className="w-full py-4 px-6 rounded-3xl border-2 border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-750 text-purple-600 dark:text-purple-400 font-bold text-base shadow-sm transition-all active:scale-[0.98] cursor-pointer flex items-center justify-center space-x-2 focus:ring-4 focus:ring-purple-500/40 outline-none"
                    >
                      <FolderKanban className="w-5 h-5 shrink-0" />
                      <span>{isEn ? 'Yes, choose project' : 'Да, выбрать проект'}</span>
                    </button>
                  </div>
                )}

                {/* 2. Экран выбора: Мусор или Заметки */}
                {currentQuestion === 'CHOOSE_NOT_ACTIONABLE' && (
                  <div className="grid grid-cols-2 gap-4 w-full">
                    <button
                      ref={yesButtonRef}
                      onClick={() => handleStepAnswer('CHOOSE_TRASH')}
                      className="p-6 rounded-3xl border-2 border-zinc-200 dark:border-zinc-800 hover:border-rose-400 bg-white dark:bg-zinc-850 hover:bg-rose-50/50 dark:hover:bg-rose-950/30 text-left transition-all group cursor-pointer focus:ring-4 focus:ring-rose-500/30 outline-none"
                    >
                      <Trash2 className="w-8 h-8 text-rose-500 mb-3 group-hover:scale-110 transition-transform" />
                      <h4 className="font-bold text-zinc-800 dark:text-zinc-200 text-base mb-1">{isEn ? 'Trash' : 'Мусор'}</h4>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        {isEn ? 'Item is not actionable and no longer needed.' : 'Задача неактуальна и не требует сохранения информации.'}
                      </p>
                    </button>

                    <button
                      ref={noButtonRef}
                      onClick={() => handleStepAnswer('CHOOSE_NOTES')}
                      className="p-6 rounded-3xl border-2 border-zinc-200 dark:border-zinc-800 hover:border-indigo-400 bg-white dark:bg-zinc-850 hover:bg-indigo-50/50 dark:hover:bg-indigo-950/30 text-left transition-all group cursor-pointer focus:ring-4 focus:ring-indigo-500/30 outline-none"
                    >
                      <FileText className="w-8 h-8 text-indigo-500 mb-3 group-hover:scale-110 transition-transform" />
                      <h4 className="font-bold text-zinc-800 dark:text-zinc-200 text-base mb-1">{isEn ? 'Notes' : 'Заметки'}</h4>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        {isEn ? 'No action needed now, but reference information is useful for the future.' : 'Действия не требуется, но справочная информация полезна на будущее.'}
                      </p>
                    </button>
                  </div>
                )}

                {/* 3. Форма делегирования */}
                {currentQuestion === 'DELEGATE_FORM' && (
                  <div className="w-full bg-zinc-50 dark:bg-zinc-800/60 p-6 rounded-3xl border border-zinc-200 dark:border-zinc-700 space-y-4 text-left">
                    <div>
                      <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-400 mb-1">
                        {isEn ? 'Who is assigned?' : 'Кому поручено дело?'} <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={delegatedTo}
                        onChange={(e) => setDelegatedTo(e.target.value)}
                        placeholder={isEn ? 'Name, role, or contact...' : 'Имя, должность или контакт...'}
                        className="w-full px-4 py-2.5 rounded-2xl bg-white dark:bg-zinc-800 border border-zinc-300 dark:border-zinc-700 text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-400 mb-1">
                        {isEn ? 'Expected result' : 'Ожидаемый результат'}
                      </label>
                      <input
                        type="text"
                        value={waitingFor}
                        onChange={(e) => setWaitingFor(e.target.value)}
                        placeholder={isEn ? 'What specifically must be delivered...' : 'Что конкретно должен предоставить ответственный...'}
                        className="w-full px-4 py-2 rounded-2xl bg-white dark:bg-zinc-800 border border-zinc-300 dark:border-zinc-700 text-sm focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-400 mb-1">
                          {isEn ? 'Start date' : 'Дата от'}
                        </label>
                        <CustomDatePicker
                          value={delegatedDate}
                          onChange={setDelegatedDate}
                          placeholder={isEn ? 'Start date' : 'Дата начала'}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-400 mb-1">
                          {isEn ? 'Review date' : 'Дата проверки'}
                        </label>
                        <CustomDatePicker
                          value={checkDate}
                          onChange={setCheckDate}
                          minDate={todayStr}
                          placeholder={isEn ? 'Select date' : 'Выберите дату'}
                          align="right"
                        />
                      </div>
                    </div>
                    <button
                      onClick={() => {
                        if (checkDate && checkDate < todayStr) {
                          alert(isEn ? 'Review date cannot be earlier than today.' : 'Дата проверки не может быть раньше сегодняшнего дня.');
                          return;
                        }
                        handleStepAnswer('SUBMIT_DELEGATION', {
                          delegatedTo: delegatedTo.trim(),
                          waitingFor: waitingFor.trim(),
                          delegatedDate: delegatedDate || undefined,
                          checkDate: checkDate || undefined,
                        });
                      }}
                      disabled={!delegatedTo.trim()}
                      className="w-full py-3 rounded-full bg-indigo-600 hover:bg-indigo-700 dark:bg-purple-600 dark:hover:bg-purple-500 disabled:opacity-50 text-white font-bold text-xs shadow-md transition-all cursor-pointer"
                    >
                      {isEn ? 'Move to «Delegated»' : 'Поместить в «Делегированные»'}
                    </button>
                  </div>
                )}

                {/* 4. Выбор: Календарь или Когда-нибудь потом */}
                {currentQuestion === 'CHOOSE_LATER' && (
                  <div className="grid grid-cols-2 gap-4 w-full">
                    <button
                      onClick={() => handleStepAnswer('CHOOSE_CALENDAR')}
                      className="p-6 rounded-3xl border-2 border-zinc-200 dark:border-zinc-800 hover:border-blue-500 bg-white dark:bg-zinc-850 hover:bg-blue-50/50 dark:hover:bg-blue-950/30 text-left transition-all group cursor-pointer"
                    >
                      <Calendar className="w-8 h-8 text-blue-500 mb-3 group-hover:scale-110 transition-transform" />
                      <h4 className="font-bold text-zinc-800 dark:text-zinc-200 text-base mb-1">{isEn ? 'Calendar' : 'Календарь'}</h4>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        {isEn ? 'Task is tied to a specific date or time.' : 'Дело привязано к конкретному дню или времени позже этой недели.'}
                      </p>
                    </button>

                    <button
                      onClick={() => handleStepAnswer('CHOOSE_SOMEDAY')}
                      className="p-6 rounded-3xl border-2 border-zinc-200 dark:border-zinc-800 hover:border-purple-500 bg-white dark:bg-zinc-850 hover:bg-purple-50/50 dark:hover:bg-purple-950/30 text-left transition-all group cursor-pointer"
                    >
                      <Clock className="w-8 h-8 text-purple-500 mb-3 group-hover:scale-110 transition-transform" />
                      <h4 className="font-bold text-zinc-800 dark:text-zinc-200 text-base mb-1">{isEn ? 'Someday / Maybe' : 'Когда-нибудь потом'}</h4>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        {isEn ? 'Idea or task without a strict deadline. Review periodically.' : 'Идея или задача без жесткого срока. Вернуться при следующем обзоре.'}
                      </p>
                    </button>
                  </div>
                )}

                {/* 5. Форма календаря */}
                {currentQuestion === 'CALENDAR_FORM' && (
                  <div className="w-full bg-zinc-50 dark:bg-zinc-800/60 p-6 rounded-3xl border border-zinc-200 dark:border-zinc-700 space-y-4 text-left">
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-400 mb-1">
                          {isEn ? 'Due date' : 'Дата выполнения'} <span className="text-rose-500">*</span>
                        </label>
                        <CustomDatePicker
                          value={scheduledDate}
                          onChange={setScheduledDate}
                          minDate={todayStr}
                          placeholder={isEn ? 'Select due date' : 'Выберите дату выполнения'}
                          required
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-400 mb-1">
                          {isEn ? 'Time (optional)' : 'Время (необязательно)'}
                        </label>
                        <CustomTimePicker
                          value={scheduledTime}
                          onChange={setScheduledTime}
                        />
                      </div>
                    </div>
                    <TaskReminderPicker
                      reminderOffset={reminderOffset}
                      onChange={setReminderOffset}
                      language={language}
                    />
                    <button
                      onClick={() => {
                        if (scheduledDate && scheduledDate < todayStr) {
                          alert(isEn ? 'Due date cannot be earlier than today.' : 'Дата выполнения не может быть раньше сегодняшнего дня.');
                          return;
                        }
                        handleStepAnswer('SUBMIT_CALENDAR', {
                          scheduledDate,
                          scheduledTime: scheduledTime || undefined,
                          reminderOffset,
                        });
                      }}
                      disabled={!scheduledDate}
                      className="w-full py-3 rounded-full bg-indigo-600 hover:bg-indigo-700 dark:bg-purple-600 dark:hover:bg-purple-500 disabled:opacity-50 text-white font-bold text-xs shadow-md transition-all cursor-pointer"
                    >
                      {isEn ? 'Schedule in Calendar' : 'Запланировать в Календарь'}
                    </button>
                  </div>
                )}

                {/* 6. Вопрос 5: «Можно сделать за 2 минуты?» */}
                {currentQuestion === 'IS_TWO_MINUTES' && (
                  <div className="space-y-3 w-full">
                    <button
                      ref={yesButtonRef}
                      onClick={() => handleStepAnswer('DO_NOW')}
                      className="w-full py-4 px-6 rounded-full border-2 border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-500 text-emerald-800 dark:text-emerald-300 hover:text-white font-bold text-base flex items-center justify-center space-x-2 transition-all shadow-sm cursor-pointer focus:ring-4 focus:ring-emerald-500/50 outline-none"
                    >
                      <Zap className="w-5 h-5" />
                      <span>{isEn ? 'Yes, do it now' : 'Да, выполнить сейчас'}</span>
                    </button>

                    <button
                      ref={noButtonRef}
                      onClick={() => handleStepAnswer('DEFER_TO_NEXT_ACTIONS')}
                      className="w-full py-4 px-6 rounded-full border-2 border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 font-semibold text-base flex items-center justify-center space-x-2 transition-all cursor-pointer focus:ring-4 focus:ring-zinc-400 outline-none"
                    >
                      <span>{isEn ? 'Add to Next Actions' : 'Добавить в текущие действия'}</span>
                    </button>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-2">
                      {isEn 
                        ? 'Select "Add to Next Actions" if this takes more than 2 minutes, or if you cannot do it right now.' 
                        : 'Выберите «Добавить в текущие действия», если дело занимает больше 2 минут, или занимает 2 минуты, но вы не можете сделать его прямо сейчас.'}
                    </p>
                  </div>
                )}

                {/* 7. Экран непосредственного выполнения двухминутного действия */}
                {currentQuestion === 'DO_TWO_MINUTES' && (
                  <div className="space-y-4 w-full">
                    <div className="p-4 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-2xl text-emerald-800 dark:text-emerald-300 text-sm">
                      {isEn 
                        ? 'Do this action right now without delaying. Once finished, click "Done".' 
                        : 'Сделайте действие прямо сейчас, не откладывая. Как только завершите, нажмите «Выполнено».'}
                    </div>

                    <button
                      ref={primaryButtonRef}
                      onClick={() => handleStepAnswer('COMPLETE_ACTION')}
                      className="w-full py-5 px-6 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-lg flex items-center justify-center space-x-2 shadow-md transition-all active:scale-[0.98] cursor-pointer focus:ring-4 focus:ring-emerald-500/50 outline-none"
                    >
                      <CheckCircle2 className="w-6 h-6" />
                      <span>{isEn ? 'Done' : 'Выполнено'}</span>
                    </button>

                    <button
                      onClick={() => handleStepAnswer('DEFER_TO_NEXT_ACTIONS')}
                      className="w-full py-3 px-4 rounded-full border border-zinc-300 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 font-semibold text-xs transition-colors cursor-pointer focus:ring-4 focus:ring-zinc-400 outline-none"
                    >
                      {isEn ? 'Could not complete now — move to Next Actions' : 'Не удалось сделать сейчас — перенести в текущие действия'}
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
      </div>

      {/* Модальное окно выбора проекта на шаге «Одношаговая?» */}
      <SelectProjectModal
        isOpen={isSelectProjectModalOpen}
        onClose={() => setIsSelectProjectModalOpen(false)}
        projects={projects}
        onSelectProject={handleChooseProjectForTask}
      />
    </div>
    </ModalPortal>
  );
};
