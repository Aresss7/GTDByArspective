import React, { useState, useEffect } from 'react';
import { X, Calendar, UserCheck, Clock, CheckSquare, Inbox, FileText, Trash2 } from 'lucide-react';
import { Task, TaskDestination, Project } from '@shared/types';
import { ConfirmDeleteModal } from './ConfirmDeleteModal';
import { CustomDatePicker } from './CustomDatePicker';
import { CustomTimePicker } from './CustomTimePicker';
import { TaskReminderPicker } from './TaskReminderPicker';
import { ProjectSelect } from './ProjectSelect';
import { ModalPortal } from './ModalPortal';
import { Language, translations } from '../i18n/translations';

interface EditTaskModalProps {
  task: Task | null;
  isOpen: boolean;
  onClose: () => void;
  onSave: (taskId: string, updates: Partial<Task>) => Promise<void>;
  onDelete?: (taskId: string) => Promise<void>;
  projects: Project[];
  language?: Language;
  isDarkMode?: boolean;
}

export const EditTaskModal: React.FC<EditTaskModalProps> = ({
  task,
  isOpen,
  onClose,
  onSave,
  onDelete,
  projects,
  language = 'ru',
  isDarkMode = false,
}) => {
  const isEn = language === 'en';
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [destination, setDestination] = useState<TaskDestination>('inbox');
  const [projectId, setProjectId] = useState<string>('');
  const [scheduledDate, setScheduledDate] = useState('');
  const [scheduledTime, setScheduledTime] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [delegatedTo, setDelegatedTo] = useState('');
  const [delegatedDate, setDelegatedDate] = useState('');
  const [waitingFor, setWaitingFor] = useState('');
  const [checkDate, setCheckDate] = useState('');
  const [reminderOffset, setReminderOffset] = useState<number | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isConfirmDeleteOpen, setIsConfirmDeleteOpen] = useState(false);

  const todayStr = new Date().toISOString().split('T')[0];

  useEffect(() => {
    if (task && isOpen) {
      setTitle(task.title || '');
      setNotes(task.notes || '');
      setDestination(task.destination || 'inbox');
      setProjectId(task.project_id || '');
      setScheduledDate(task.scheduled_date || '');
      setScheduledTime(task.scheduled_time || '');
      setDueDate(task.due_date || '');
      setDelegatedTo(task.delegated_to || '');
      setDelegatedDate(task.delegated_date || todayStr);
      setWaitingFor(task.waiting_for || '');
      setCheckDate(task.check_date || '');
      setReminderOffset(task.reminder_offset !== undefined ? task.reminder_offset : null);
    }
  }, [task, isOpen]);

  const handleCtrlEnter = (e: React.KeyboardEvent | KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && (e.key === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter')) {
      e.preventDefault();
      handleSubmit(e as any);
    }
  };

  // Закрытие/отмена по Escape и сохранение по Ctrl+Enter
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (!isConfirmDeleteOpen) {
          e.preventDefault();
          onClose();
        }
      } else if ((e.ctrlKey || e.metaKey) && (e.key === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter')) {
        e.preventDefault();
        handleSubmit(e as any);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isConfirmDeleteOpen, title, notes, destination, projectId, scheduledDate, scheduledTime, dueDate, delegatedTo, delegatedDate, waitingFor, checkDate]);

  if (!isOpen || !task) return null;

  const handleSubmit = async (e?: React.FormEvent | React.KeyboardEvent | KeyboardEvent) => {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
    if (!title.trim() || isSubmitting) return;

    if (destination === 'calendar' && (!scheduledDate || scheduledDate < todayStr)) {
      alert(isEn ? 'For calendar tasks, a scheduled date is required (today or later).' : 'Для задач календаря необходимо указать дату выполнения (сегодня или позже).');
      return;
    }

    setIsSubmitting(true);
    try {
      await onSave(task.id, {
        title: title.trim(),
        notes: notes.trim() || undefined,
        destination,
        project_id: projectId || null,
        scheduled_date: destination === 'calendar' ? scheduledDate || null : null,
        scheduled_time: destination === 'calendar' ? scheduledTime || null : null,
        reminder_offset: destination === 'calendar' ? reminderOffset : null,
        due_date: dueDate || null,
        delegated_to: destination === 'waiting_for' ? delegatedTo || null : null,
        delegated_date: destination === 'waiting_for' ? delegatedDate || null : null,
        waiting_for: destination === 'waiting_for' ? waitingFor || null : null,
        check_date: destination === 'waiting_for' ? checkDate || null : null,
      });
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = () => {
    setIsConfirmDeleteOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (!onDelete) return;
    try {
      await onDelete(task.id);
      setIsConfirmDeleteOpen(false);
      onClose();
    } catch (e) {
      console.error(e);
    }
  };

  const destinationOptions = [
    { id: 'next_actions', label: isEn ? 'Next Actions' : 'Текущие действия', icon: CheckSquare },
    { id: 'inbox', label: isEn ? 'GTD Inbox' : 'Корзина ГТД', icon: Inbox },
    { id: 'calendar', label: isEn ? 'Calendar' : 'Календарь', icon: Calendar },
    { id: 'waiting_for', label: isEn ? 'Delegated' : 'Делегированные', icon: UserCheck },
    { id: 'someday', label: isEn ? 'Someday / Maybe' : 'Когда-нибудь потом', icon: Clock },
    { id: 'notes', label: isEn ? 'Notes' : 'Заметки', icon: FileText },
  ];

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 !m-0 z-[110] flex items-center justify-center bg-black/60 backdrop-blur-xs animate-fadeIn select-none p-4"
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
      >
      <div 
        className="bg-white dark:bg-[#191919] text-zinc-900 dark:text-zinc-100 rounded-3xl shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden border border-zinc-200 dark:border-zinc-800"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Заголовок */}
        <div className="flex items-center justify-between px-6 pt-5 pb-3 border-b border-zinc-100 dark:border-zinc-800 shrink-0">
          <div>
            <h2 className="text-lg font-bold tracking-tight">{isEn ? 'Edit Task' : 'Редактирование задачи'}</h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              {isEn ? 'Modify task parameters and destination' : 'Изменение параметров и назначения дела'}
            </p>
          </div>
          <button
            onClick={onClose}
            className="w-9 h-9 rounded-full flex items-center justify-center text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Форма */}
        <div onKeyDown={handleCtrlEnter} className="px-6 py-4 space-y-4 overflow-y-auto flex-1">
          {/* Название */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 mb-1.5">
              {isEn ? 'Title' : 'Название'} <span className="text-zinc-400">*</span>
            </label>
            <input
              type="text"
              required
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={handleCtrlEnter}
              className="w-full px-4 py-2.5 rounded-2xl bg-zinc-100 dark:bg-[#222222] border border-zinc-200 dark:border-zinc-700 text-sm focus:outline-none text-zinc-900 dark:text-zinc-100"
            />
          </div>

          {/* Заметки / Описание в стиле "Примерный план действий" */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                {destination === 'notes' ? (isEn ? 'Note Content' : 'Текст заметки') : (isEn ? 'Description / Context' : 'Описание / Контекст')}
              </label>
              <span className="text-[11px] text-zinc-400">
                {destination === 'notes' ? (isEn ? 'Reference material' : 'Справочный материал') : (isEn ? 'Plan, details, or links' : 'План, детали или ссылки')}
              </span>
            </div>
            <textarea
              rows={destination === 'notes' ? 6 : 4}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              onKeyDown={handleCtrlEnter}
              placeholder={
                destination === 'notes'
                  ? (isEn ? 'Enter note text, thoughts, helpful links...' : 'Введите текст заметки, мысли, полезные ссылки...')
                  : (isEn ? '1. Details or action plan...\n2. Links, criteria, context...' : '1. Детали или примерный план действий...\n2. Ссылки, критерии, контекст...')
              }
              className="w-full px-4 py-3 rounded-2xl bg-zinc-100 dark:bg-[#222222] border border-zinc-200 dark:border-zinc-700 text-xs focus:outline-none focus:border-zinc-500 dark:focus:border-zinc-500 text-zinc-900 dark:text-zinc-100 resize-y min-h-[90px] leading-relaxed font-sans"
            />
          </div>

          {/* Место назначения */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 mb-2">
              {isEn ? 'Destination' : 'Место назначения'}
            </label>
            <div className="grid grid-cols-2 gap-2 text-xs">
              {destinationOptions.map((opt) => {
                const Icon = opt.icon;
                const isSelected = destination === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      const nextDest = opt.id as TaskDestination;
                      setDestination(nextDest);
                      if (nextDest === 'waiting_for' && !checkDate) {
                        setCheckDate(scheduledDate || dueDate || todayStr);
                      }
                    }}
                    className={`flex items-center space-x-2 px-3 py-2 rounded-xl border transition-all text-left cursor-pointer ${
                      isSelected
                        ? 'border-zinc-900 dark:border-zinc-300 bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 font-bold shadow-sm'
                        : 'border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Календарь */}
          {destination === 'calendar' && (
            <div className="p-4 bg-zinc-50 dark:bg-[#222222] rounded-2xl border border-zinc-200 dark:border-zinc-700 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                    {isEn ? 'Due date' : 'Дата выполнения'} <span className="text-zinc-400">*</span>
                  </label>
                  <CustomDatePicker
                    value={scheduledDate}
                    onChange={setScheduledDate}
                    minDate={todayStr}
                    placeholder={isEn ? 'Select date' : 'Выберите дату'}
                    required
                    language={language}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                    {isEn ? 'Time' : 'Время'}
                  </label>
                  <CustomTimePicker
                    value={scheduledTime}
                    onChange={setScheduledTime}
                    language={language}
                  />
                </div>
              </div>

              {/* Напоминание / Уведомление */}
              <TaskReminderPicker
                reminderOffset={reminderOffset}
                onChange={setReminderOffset}
                language={language}
              />
            </div>
          )}

          {/* Делегирование */}
          {destination === 'waiting_for' && (
            <div className="p-4 bg-zinc-50 dark:bg-[#222222] rounded-2xl border border-zinc-200 dark:border-zinc-700 space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  {isEn ? 'Who is assigned?' : 'Кому поручено дело?'} <span className="text-zinc-400">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={delegatedTo}
                  onChange={(e) => setDelegatedTo(e.target.value)}
                  placeholder={isEn ? 'Name, contact or colleague...' : 'Имя, контакт или коллега...'}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#191919] border border-zinc-300 dark:border-zinc-600 text-xs text-zinc-900 dark:text-zinc-100"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                    {isEn ? 'Start date' : 'Дата от (начала)'}
                  </label>
                  <CustomDatePicker
                    value={delegatedDate}
                    onChange={setDelegatedDate}
                    placeholder={isEn ? 'Start date' : 'Дата от'}
                    language={language}
                  />
                </div>
                <div>
                  <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                    {isEn ? 'Review date' : 'Дата проверки'}
                  </label>
                  <CustomDatePicker
                    value={checkDate}
                    onChange={setCheckDate}
                    minDate={todayStr}
                    placeholder={isEn ? 'Review date' : 'Дата проверки'}
                    align="right"
                    language={language}
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                  {isEn ? 'Expected result' : 'Ожидаемый результат'}
                </label>
                <input
                  type="text"
                  value={waitingFor}
                  onChange={(e) => setWaitingFor(e.target.value)}
                  placeholder={isEn ? 'What is expected...' : 'Что ожидается...'}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#191919] border border-zinc-300 dark:border-zinc-600 text-xs text-zinc-900 dark:text-zinc-100"
                />
              </div>
            </div>
          )}

          {/* Привязка к проекту или создание нового прямо из задачи */}
          {destination !== 'notes' && (
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 mb-1.5">
                {isEn ? 'Project (optional)' : 'Относится к проекту (необязательно)'}
              </label>
              <ProjectSelect
                projects={projects}
                value={projectId}
                onChange={setProjectId}
                taskId={task.id}
                taskTitle={title}
                language={language}
                isDarkMode={isDarkMode}
              />
            </div>
          )}

          {/* Кнопки */}
          <div className="flex items-center justify-between pt-3 border-t border-zinc-100 dark:border-zinc-800 shrink-0">
            {onDelete ? (
              <button
                type="button"
                onClick={handleDelete}
                className="px-4 py-2 rounded-full text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors flex items-center space-x-1 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>{isEn ? 'Delete' : 'Удалить'}</span>
              </button>
            ) : <div />}

            <div className="flex items-center space-x-2">
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2.5 rounded-full text-xs font-semibold text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                {isEn ? 'Cancel' : 'Отмена'}
              </button>
              <button
                type="button"
                onClick={handleSubmit}
                disabled={isSubmitting || !title.trim()}
                className="px-6 py-2.5 rounded-full bg-zinc-900 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-zinc-900 text-xs font-bold shadow-sm transition-all active:scale-95 disabled:opacity-40 cursor-pointer"
              >
                {isEn ? 'Save' : 'Сохранить'}
              </button>
            </div>
          </div>
        </div>
      </div>

      <ConfirmDeleteModal
        isOpen={isConfirmDeleteOpen}
        title={task.title}
        isPermanent={false}
        onClose={() => setIsConfirmDeleteOpen(false)}
        onConfirm={handleConfirmDelete}
        language={language}
      />
    </div>
    </ModalPortal>
  );
};
