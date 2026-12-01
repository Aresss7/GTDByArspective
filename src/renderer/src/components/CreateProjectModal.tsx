import React, { useState } from 'react';
import { X, FolderKanban, AlertCircle, ArrowRight } from 'lucide-react';
import { Task, Project } from '@shared/types';
import { Language } from '../i18n/translations';
import { ModalPortal } from './ModalPortal';

interface CreateProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
  sourceTask?: Task | null;
  existingTaskId?: string;
  defaultFirstStepTitle?: string;
  onProjectCreated: (result: { project: Project; firstStep?: Task }) => Promise<void> | void;
  language?: Language;
}

export const CreateProjectModal: React.FC<CreateProjectModalProps> = ({
  isOpen,
  onClose,
  sourceTask,
  existingTaskId,
  defaultFirstStepTitle,
  onProjectCreated,
  language,
}) => {
  const isEn = (language || (typeof localStorage !== 'undefined' ? localStorage.getItem('gtd-language') : 'ru')) === 'en';
  const [title, setTitle] = useState(sourceTask ? sourceTask.title : '');
  const [description, setDescription] = useState(sourceTask ? sourceTask.notes || '' : '');
  const [firstStepTitle, setFirstStepTitle] = useState(defaultFirstStepTitle || '');
  const [approximatePlan, setApproximatePlan] = useState('');
  const [completionCriteria, setCompletionCriteria] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  React.useEffect(() => {
    if (sourceTask) {
      setTitle(sourceTask.title);
      setDescription(sourceTask.notes || '');
      setFirstStepTitle(sourceTask.title);
    } else {
      setTitle('');
      setDescription('');
      setFirstStepTitle(defaultFirstStepTitle || '');
    }
    setApproximatePlan('');
    setCompletionCriteria('');
  }, [sourceTask, isOpen, defaultFirstStepTitle]);

  React.useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        handleSubmit(e as any);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, title, firstStepTitle, completionCriteria, description, approximatePlan]);

  if (!isOpen) return null;

  const handleSubmit = async (e?: React.FormEvent | React.MouseEvent | React.KeyboardEvent) => {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
    if (e && typeof e.stopPropagation === 'function') e.stopPropagation();

    if (!title.trim()) {
      alert(isEn ? 'Please specify project title.' : 'Пожалуйста, укажите название проекта.');
      return;
    }
    if (!firstStepTitle.trim()) {
      alert(isEn ? 'Please specify the first physical step.' : 'Пожалуйста, укажите первый физический шаг проекта.');
      return;
    }
    if (!completionCriteria.trim()) {
      alert(isEn ? 'Please specify project completion criteria (required).' : 'Пожалуйста, укажите критерий завершения проекта (обязательное поле).');
      return;
    }
    if (isSubmitting) return;

    setIsSubmitting(true);
    try {
      if (window.gtdApi) {
        const result = await window.gtdApi.createProject({
          title: title.trim(),
          description: description.trim() || undefined,
          firstStepTitle: firstStepTitle.trim(),
          approximatePlan: approximatePlan.trim() || undefined,
          completionCriteria: completionCriteria.trim(),
          sourceTaskId: sourceTask?.id,
          existingTaskId: existingTaskId,
        });

        if (result && result.project) {
          await onProjectCreated({ project: result.project, firstStep: result.firstStep });
        }
        onClose();
      }
    } catch (err: any) {
      alert(err.message || (isEn ? 'Failed to create project' : 'Ошибка создания проекта'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 !m-0 z-[130] flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fadeIn select-none"
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
      >
      <div 
        className="bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 rounded-3xl shadow-2xl w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden border border-zinc-200 dark:border-zinc-800 transition-colors"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Заголовок Material 3 */}
        <div className="flex items-center justify-between px-6 pt-6 pb-4 border-b border-zinc-100 dark:border-zinc-800">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-2xl bg-indigo-100 dark:bg-purple-950/60 text-indigo-700 dark:text-purple-300 flex items-center justify-center shadow-sm">
              <FolderKanban className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold tracking-tight">
                {isEn ? 'New Project' : 'Новый проект'}
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {isEn ? 'Desired outcome requiring multiple actions' : 'Желаемый результат из нескольких действий'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-10 h-10 rounded-full flex items-center justify-center text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Форма */}
        <div className="p-6 space-y-4 overflow-y-auto flex-1">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-400 mb-1.5">
              {isEn ? 'Project Title' : 'Название проекта'} <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={isEn ? 'e.g. Launch online store' : 'Например: Запустить интернет-магазин'}
              className="w-full px-4 py-2.5 rounded-2xl bg-zinc-100 dark:bg-zinc-800/70 border border-transparent focus:border-indigo-500 dark:focus:border-purple-400 text-sm focus:outline-none transition-all placeholder:text-zinc-400"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-400 mb-1.5">
              {isEn ? 'Description (optional)' : 'Описание (необязательно)'}
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={isEn ? 'Context or details...' : 'Контекст или детали...'}
              className="w-full px-4 py-2 rounded-2xl bg-zinc-100 dark:bg-zinc-800/70 border border-transparent focus:border-indigo-500 dark:focus:border-purple-400 text-xs focus:outline-none resize-none placeholder:text-zinc-400"
            />
          </div>

          {/* Блок первого шага с подсказкой */}
          <div className="p-4 bg-indigo-50/60 dark:bg-purple-950/30 rounded-2xl border border-indigo-100 dark:border-purple-900/50 space-y-2">
            <label className="block text-xs font-bold uppercase tracking-wider text-indigo-900 dark:text-purple-200">
              {isEn ? 'First Next Action' : 'Первый следующий шаг'} <span className="text-rose-500">*</span>
            </label>
            
            <div className="flex items-start space-x-2 text-xs text-indigo-900 dark:text-purple-200 bg-indigo-100/70 dark:bg-purple-900/40 p-3 rounded-xl">
              <AlertCircle className="w-4 h-4 shrink-0 text-indigo-600 dark:text-purple-400 mt-0.5" />
              <span>
                <strong>{isEn ? 'GTD Rule:' : 'Правило ГТД:'}</strong> {isEn
                  ? 'The first step must be a concrete physical action that can be executed directly without further breakdown.'
                  : 'Первый шаг должен быть одним конкретным действием, которое можно выполнить без дополнительного разложения на несколько шагов.'}
              </span>
            </div>

            <input
              type="text"
              required
              value={firstStepTitle}
              onChange={(e) => setFirstStepTitle(e.target.value)}
              placeholder={isEn ? 'e.g. Request price list from supplier' : 'Например: Запросить прайс-лист у поставщика'}
              className="w-full px-4 py-2.5 rounded-xl bg-white dark:bg-zinc-800 border border-indigo-200 dark:border-purple-800/80 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-400 mb-1.5">
              {isEn ? 'Approximate Plan' : 'Примерный план действий'}
            </label>
            <textarea
              rows={3}
              value={approximatePlan}
              onChange={(e) => setApproximatePlan(e.target.value)}
              placeholder={isEn ? '1. Research options\n2. Compare pricing...' : '1. Найти варианты\n2. Сравнить условия...'}
              className="w-full px-4 py-2 rounded-2xl bg-zinc-100 dark:bg-zinc-800/70 border border-transparent focus:border-indigo-500 dark:focus:border-purple-400 text-xs focus:outline-none font-mono"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-400 mb-1.5">
              {isEn ? 'Completion Criteria' : 'Критерий завершения'} <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={completionCriteria}
              onChange={(e) => setCompletionCriteria(e.target.value)}
              placeholder={isEn ? 'When is this project considered completed? (required)' : 'Когда проект считается закрытым? (обязательно)'}
              className="w-full px-4 py-2 rounded-2xl bg-zinc-100 dark:bg-zinc-800/70 border border-transparent focus:border-indigo-500 dark:focus:border-purple-400 text-xs focus:outline-none"
            />
          </div>

          <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-end space-x-3">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 rounded-full text-xs font-semibold text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
            >
              {isEn ? 'Cancel (Esc)' : 'Отмена (Esc)'}
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              disabled={!title.trim() || !firstStepTitle.trim() || !completionCriteria.trim() || isSubmitting}
              className="flex items-center space-x-2 px-6 py-2.5 rounded-full bg-indigo-600 hover:bg-indigo-700 dark:bg-purple-600 dark:hover:bg-purple-500 disabled:opacity-50 text-white text-xs font-bold shadow-md cursor-pointer transition-all active:scale-95"
            >
              <span>{isEn ? 'Create & Process 1st Step' : 'Создать и обработать 1-й шаг'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
    </ModalPortal>
  );
};
