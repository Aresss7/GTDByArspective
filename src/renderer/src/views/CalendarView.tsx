import React, { useState, useRef, useEffect } from 'react';
import { 
  ChevronLeft, 
  ChevronRight, 
  Calendar as CalendarIcon, 
  Clock, 
  AlertCircle, 
  CheckCircle2, 
  ArrowRight,
  Plus,
  Search
} from 'lucide-react';
import { Task, Project } from '@shared/types';
import { matchesSearch } from '@shared/searchEngine';
import { formatDateDDMMYYYY } from '@shared/dateUtils';
import { ModalPortal } from '../components/ModalPortal';
import { CustomDatePicker } from '../components/CustomDatePicker';
import { CustomTimePicker } from '../components/CustomTimePicker';
import { Checkbox } from '../components/Checkbox';
import { Language, translations } from '../i18n/translations';

interface DayContextMenuProps {
  date: Date;
  dateStr: string;
  position: { x: number; y: number };
  onClose: () => void;
  onAddTask: (dateStr: string) => void;
  onOpenDayView?: () => void;
  language?: Language;
}

const DayContextMenu: React.FC<DayContextMenuProps> = ({
  dateStr,
  position,
  onClose,
  onAddTask,
  onOpenDayView,
  language,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const currentLang = language || (typeof localStorage !== 'undefined' ? (localStorage.getItem('gtd-language') as Language) : 'ru') || 'ru';
  const isEn = currentLang === 'en';

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    const handleScroll = () => {
      onClose();
    };

    window.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScroll, true);

    return () => {
      window.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [onClose]);

  const menuWidth = 240;
  const menuHeight = 110;
  const left = Math.min(position.x, window.innerWidth - menuWidth - 10);
  const top = Math.min(position.y, window.innerHeight - menuHeight - 10);

  return (
    <div
      ref={menuRef}
      style={{ top: `${top}px`, left: `${left}px` }}
      className="fixed z-50 w-60 bg-white dark:bg-[#1f1f1f] border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-xl p-1.5 space-y-1 animate-fadeIn select-none"
    >
      <div className="px-3 py-1.5 border-b border-zinc-100 dark:border-zinc-800 mb-1 flex items-center space-x-2">
        <CalendarIcon className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
        <span className="text-xs font-bold text-zinc-800 dark:text-zinc-200 truncate">
          {formatDateDDMMYYYY(dateStr)}
        </span>
      </div>

      <button
        onClick={() => {
          onClose();
          onAddTask(dateStr);
        }}
        className="w-full flex items-center space-x-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-[#282828] transition-colors cursor-pointer text-left group"
      >
        <Plus className="w-4 h-4 text-purple-600 dark:text-purple-400 group-hover:scale-110 transition-transform" />
        <span>{isEn ? 'Add task for this day' : 'Добавить задачу на этот день'}</span>
      </button>

      {onOpenDayView && (
        <button
          onClick={() => {
            onClose();
            onOpenDayView();
          }}
          className="w-full flex items-center space-x-2.5 px-3 py-1.5 rounded-xl text-xs text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-[#282828] transition-colors cursor-pointer text-left"
        >
          <CalendarIcon className="w-3.5 h-3.5 text-zinc-400" />
          <span>{isEn ? 'Open day schedule' : 'Открыть расписание дня'}</span>
        </button>
      )}
    </div>
  );
};

interface CalendarViewProps {
  tasks: Task[];
  projects: Project[];
  onTaskUpdated: () => Promise<void>;
  onOpenAddTask: (customDate?: string) => void;
  onTaskContextMenu?: (e: React.MouseEvent, task: Task) => void;
  language?: Language;
}

type CalendarMode = 'month' | 'week' | 'day' | 'tasks';

export const CalendarView: React.FC<CalendarViewProps> = ({
  tasks,
  projects,
  onTaskUpdated,
  onOpenAddTask,
  onTaskContextMenu,
  language,
}) => {
  const [mode, setMode] = useState<CalendarMode>('month');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [rescheduleTask, setRescheduleTask] = useState<Task | null>(null);
  const [newDateInput, setNewDateInput] = useState('');
  const [newTimeInput, setNewTimeInput] = useState('');

  const currentLang = language || (typeof localStorage !== 'undefined' ? (localStorage.getItem('gtd-language') as Language) : 'ru') || 'ru';
  const t = translations[currentLang] || translations.ru;
  const isEn = currentLang === 'en';

  // Форматирование даты в YYYY-MM-DD (локальное время)
  const formatDateKey = (date: Date): string => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const todayStr = formatDateKey(new Date());
  const q = searchQuery.toLowerCase().trim();
  const allActiveCalendarTasks = tasks.filter(
    (t) =>
      !t.deleted_at &&
      t.destination !== 'trash' &&
      t.destination !== 'someday' &&
      t.destination !== 'notes' &&
      t.destination !== 'waiting_for' &&
      (t.destination === 'calendar' || Boolean(t.scheduled_date))
  );
  const activeCalendarTasks = allActiveCalendarTasks.filter((t) => matchesSearch(t, searchQuery));
  const selectedDateStr = formatDateKey(selectedDate);

  const [dayContextMenu, setDayContextMenu] = useState<{
    date: Date;
    dateStr: string;
    position: { x: number; y: number };
  } | null>(null);

  // Обработка двойного клика по дню: добавление задачи на эту дату (не раньше сегодняшней)
  const handleDayDoubleClick = (date: Date) => {
    const dateKey = formatDateKey(date);
    if (dateKey < todayStr) return;
    setSelectedDate(date);
    onOpenAddTask(dateKey);
  };

  // Обработка ПКМ по дню: контекстное меню для даты (не раньше сегодняшней)
  const handleDayContextMenu = (e: React.MouseEvent, date: Date) => {
    e.preventDefault();
    e.stopPropagation();
    const dateKey = formatDateKey(date);
    if (dateKey < todayStr) return;
    setSelectedDate(date);
    setDayContextMenu({
      date,
      dateStr: dateKey,
      position: { x: e.clientX, y: e.clientY },
    });
  };

  // Навигация по датам
  const handlePrev = () => {
    const d = new Date(selectedDate);
    if (mode === 'month') d.setMonth(d.getMonth() - 1);
    else if (mode === 'week') d.setDate(d.getDate() - 7);
    else d.setDate(d.getDate() - 1);
    setSelectedDate(d);
  };

  const handleNext = () => {
    const d = new Date(selectedDate);
    if (mode === 'month') d.setMonth(d.getMonth() + 1);
    else if (mode === 'week') d.setDate(d.getDate() + 7);
    else d.setDate(d.getDate() + 1);
    setSelectedDate(d);
  };

  const handleToday = () => {
    setSelectedDate(new Date());
  };

  // Перенос задачи на новую дату
  const handleSaveReschedule = async () => {
    if (!rescheduleTask || !newDateInput || !window.gtdApi) return;
    if (newDateInput < todayStr) {
      alert(isEn ? 'Cannot reschedule task to a past date.' : 'Нельзя переносить задачу на прошедшую дату.');
      return;
    }
    try {
      await window.gtdApi.updateTask(rescheduleTask.id, {
        destination: 'calendar',
        scheduled_date: newDateInput,
        scheduled_time: newTimeInput || null,
      });
      setRescheduleTask(null);
      await onTaskUpdated();
    } catch (e) {
      console.error(e);
    }
  };

  // Выполнение / отмена выполнения задачи прямо из календаря
  const handleToggleTaskStatus = async (task: Task) => {
    if (!window.gtdApi) return;
    const newStatus = task.status === 'completed' ? 'active' : 'completed';
    try {
      await window.gtdApi.updateTask(task.id, { status: newStatus });
      await onTaskUpdated();
    } catch (e) {
      console.error('Failed to toggle status from calendar:', e);
    }
  };

  const tasksForSelectedDay = activeCalendarTasks.filter((t) => t.scheduled_date === selectedDateStr);

  // Проверка на просроченность
  const isOverdue = (task: Task): boolean => {
    if (!task.due_date || task.status === 'completed') return false;
    return task.due_date < todayStr;
  };

  // Генерация дней для вида "Месяц"
  const renderMonthGrid = () => {
    const year = selectedDate.getFullYear();
    const month = selectedDate.getMonth();
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);

    let startDayOfWeek = firstDay.getDay() - 1;
    if (startDayOfWeek === -1) startDayOfWeek = 6;

    const daysInMonth = lastDay.getDate();
    const gridCells = [];

    for (let i = 0; i < startDayOfWeek; i++) {
      gridCells.push(null);
    }
    for (let day = 1; day <= daysInMonth; day++) {
      gridCells.push(new Date(year, month, day));
    }

    const weekDays = isEn
      ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
      : ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

    return (
      <div className="bg-white dark:bg-[#222222] rounded-3xl border border-zinc-200 dark:border-zinc-800 overflow-hidden shadow-sm">
        {/* Шапка дней недели */}
        <div className="grid grid-cols-7 border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#1e1e1e] text-center text-xs font-bold text-zinc-500 dark:text-zinc-400 py-3">
          {weekDays.map((w, idx) => (
            <div key={idx} className={idx >= 5 ? 'text-zinc-400 dark:text-zinc-500' : ''}>
              {w}
            </div>
          ))}
        </div>

        {/* Сетка чисел */}
        <div className="grid grid-cols-7 auto-rows-fr divide-x divide-y divide-zinc-100 dark:divide-zinc-800/80 min-h-[460px]">
          {gridCells.map((date, idx) => {
            if (!date) {
              return <div key={idx} className="bg-zinc-50/40 dark:bg-[#191919] p-2 min-h-[90px]" />;
            }

            const dateStr = formatDateKey(date);
            const isToday = dateStr === todayStr;
            const isSelected = dateStr === selectedDateStr;
            const dayTasks = activeCalendarTasks.filter((t) => t.scheduled_date === dateStr);
            const activeDayTasks = dayTasks.filter((t) => t.status === 'active');

            return (
              <div
                key={idx}
                onClick={() => setSelectedDate(date)}
                onDoubleClick={() => handleDayDoubleClick(date)}
                onContextMenu={(e) => handleDayContextMenu(e, date)}
                title={dateStr >= todayStr ? (isEn ? 'Double-click or right-click to add task' : 'Двойной клик или ПКМ — добавить задачу') : undefined}
                className={`p-2.5 min-h-[95px] cursor-pointer transition-colors flex flex-col justify-between ${
                  isSelected 
                    ? 'bg-zinc-100 dark:bg-[#2a2a2a] ring-2 ring-zinc-900 dark:ring-zinc-400 ring-inset' 
                    : 'hover:bg-zinc-50 dark:hover:bg-[#252525]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span
                    className={`text-xs font-bold w-7 h-7 rounded-full flex items-center justify-center transition-all ${
                      isToday
                        ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 shadow-sm'
                        : isSelected
                        ? 'bg-zinc-200 dark:bg-[#353535] text-zinc-900 dark:text-white'
                        : 'text-zinc-700 dark:text-zinc-300'
                    }`}
                  >
                    {date.getDate()}
                  </span>
                  {activeDayTasks.length > 0 && (
                    <span className="text-[10px] font-black px-1.5 py-0.2 rounded-full bg-indigo-100 dark:bg-purple-900/50 text-indigo-800 dark:text-purple-300">
                      {activeDayTasks.length}
                    </span>
                  )}
                </div>

                <div className="space-y-1 mt-1 overflow-hidden">
                  {dayTasks.slice(0, 2).map((t) => (
                    <div
                      key={t.id}
                      onClick={(e) => e.stopPropagation()}
                      onDoubleClick={(e) => e.stopPropagation()}
                      onContextMenu={(e) => {
                        e.stopPropagation();
                        onTaskContextMenu?.(e, t);
                      }}
                      className={`text-[10px] truncate px-2 py-0.5 rounded-lg border font-medium cursor-context-menu ${
                        t.status === 'completed'
                          ? 'bg-zinc-100 dark:bg-zinc-800/60 text-zinc-400 dark:text-zinc-500 border-transparent'
                          : 'bg-indigo-50 dark:bg-purple-950/50 text-indigo-900 dark:text-purple-200 border-indigo-200/50 dark:border-purple-800/50'
                      }`}
                      title={t.title}
                    >
                      {t.scheduled_time ? `${t.scheduled_time} ` : ''}
                      {t.title}
                    </div>
                  ))}
                  {dayTasks.length > 2 && (
                    <span className="text-[9px] text-zinc-400 dark:text-zinc-500 font-medium pl-1">
                      {isEn ? `+ ${dayTasks.length - 2} more` : `+ ещё ${dayTasks.length - 2}`}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  // Генерация дней для вида "Неделя"
  const renderWeekGrid = () => {
    const startOfWeek = new Date(selectedDate);
    let dayOfWeek = startOfWeek.getDay() - 1;
    if (dayOfWeek === -1) dayOfWeek = 6;
    startOfWeek.setDate(startOfWeek.getDate() - dayOfWeek);

    const weekDays = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(startOfWeek);
      d.setDate(d.getDate() + i);
      weekDays.push(d);
    }

    const dayNames = isEn
      ? ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
      : ['Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота', 'Воскресенье'];

    return (
      <div className="grid grid-cols-1 md:grid-cols-7 gap-3">
        {weekDays.map((d, idx) => {
          const dateStr = formatDateKey(d);
          const isToday = dateStr === todayStr;
          const isSelected = dateStr === selectedDateStr;
          const dayTasks = activeCalendarTasks.filter((t) => t.scheduled_date === dateStr);

          return (
            <div
              key={idx}
              onClick={() => setSelectedDate(d)}
              onDoubleClick={() => handleDayDoubleClick(d)}
              onContextMenu={(e) => handleDayContextMenu(e, d)}
              title={dateStr >= todayStr ? (isEn ? 'Double-click or right-click to add task' : 'Двойной клик или ПКМ — добавить задачу') : undefined}
              className={`p-3.5 bg-white dark:bg-zinc-900 rounded-2xl border transition-all flex flex-col min-h-[320px] cursor-pointer ${
                isSelected
                  ? 'border-indigo-500 dark:border-purple-400 ring-2 ring-indigo-500/20 dark:ring-purple-400/20 shadow-md'
                  : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
              }`}
            >
              <div className="pb-2.5 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between mb-2">
                <div>
                  <span className="text-[11px] font-bold text-zinc-400 dark:text-zinc-500 block uppercase">
                    {dayNames[idx]}
                  </span>
                  <span className={`text-base font-extrabold ${isToday ? 'text-indigo-600 dark:text-purple-400' : 'text-zinc-800 dark:text-zinc-100'}`}>
                    {d.getDate()}
                  </span>
                </div>
                {isToday && (
                  <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-purple-900/60 text-indigo-800 dark:text-purple-200">
                    {isEn ? 'Today' : 'Сегодня'}
                  </span>
                )}
              </div>

              <div className="space-y-2 flex-1 overflow-y-auto">
                {dayTasks.map((t) => (
                  <div
                    key={t.id}
                    onClick={(e) => e.stopPropagation()}
                    onDoubleClick={(e) => e.stopPropagation()}
                    onContextMenu={(e) => {
                      e.stopPropagation();
                      onTaskContextMenu?.(e, t);
                    }}
                    className={`p-2.5 rounded-xl border text-xs transition-all flex items-start space-x-2 cursor-context-menu ${
                      t.status === 'completed'
                        ? 'bg-zinc-50 dark:bg-zinc-900/80 border-zinc-200 dark:border-zinc-800 text-zinc-400 dark:text-zinc-500'
                        : 'bg-indigo-50/70 dark:bg-purple-950/40 border-indigo-200/60 dark:border-purple-800/50 text-zinc-800 dark:text-zinc-200 shadow-sm'
                    }`}
                  >
                    <div className="pt-0.5">
                      <Checkbox
                        checked={t.status === 'completed'}
                        onChange={() => handleToggleTaskStatus(t)}
                        title={isEn ? 'Mark as completed' : 'Отметить выполненным'}
                      />
                    </div>
                    <div className="flex-1 overflow-hidden">
                      {t.scheduled_time && (
                        <span className="text-[10px] text-indigo-700 dark:text-purple-300 font-bold block mb-0.5">
                          🕒 {t.scheduled_time}
                        </span>
                      )}
                      <span className={`line-clamp-2 ${t.status === 'completed' ? 'text-zinc-400 dark:text-zinc-500' : 'font-medium'}`}>
                        {t.title}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  // Генерация вида "День"
  const renderDayView = () => {
    return (
      <div 
        onDoubleClick={() => handleDayDoubleClick(selectedDate)}
        onContextMenu={(e) => handleDayContextMenu(e, selectedDate)}
        className="bg-white dark:bg-[#222222] rounded-3xl border border-zinc-200 dark:border-zinc-800 p-6 shadow-sm space-y-4 max-w-2xl"
      >
        <div className="flex items-center justify-between pb-4 border-b border-zinc-100 dark:border-zinc-800">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
              {isEn ? 'Daily Schedule' : 'Расписание на день'}
            </span>
            <h3 className="text-xl font-extrabold text-zinc-900 dark:text-zinc-100">
              {selectedDate.toLocaleDateString(isEn ? 'en-US' : 'ru-RU', {
                weekday: 'long',
                year: 'numeric',
                month: 'long',
                day: 'numeric',
              })}
            </h3>
          </div>
          <div className="flex items-center space-x-2">
            {selectedDateStr >= todayStr && (
              <button
                onClick={() => onOpenAddTask(selectedDateStr)}
                className="flex items-center space-x-1.5 px-3 py-1.5 rounded-full bg-purple-100 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 hover:bg-purple-200 dark:hover:bg-purple-900 text-xs font-bold transition-colors cursor-pointer"
                title={isEn ? 'Add task for this day' : 'Добавить задачу на этот день'}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isEn ? 'Add task' : 'Добавить'}</span>
              </button>
            )}
            <span className="text-xs font-bold px-3 py-1 rounded-full bg-zinc-100 dark:bg-[#282828] text-zinc-800 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-700">
              {isEn ? `Tasks: ${tasksForSelectedDay.length}` : `Дел: ${tasksForSelectedDay.length}`}
            </span>
          </div>
        </div>

        {tasksForSelectedDay.length === 0 ? (
          <div className="py-12 text-center text-zinc-400 dark:text-zinc-500 text-xs">
            {isEn ? 'No tasks scheduled for this day.' : 'На этот день дел не запланировано.'}
          </div>
        ) : (
          <div className="space-y-2.5">
            {tasksForSelectedDay.map((task) => (
              <div
                key={task.id}
                onDoubleClick={(e) => e.stopPropagation()}
                onContextMenu={(e) => {
                  e.stopPropagation();
                  onTaskContextMenu?.(e, task);
                }}
                className="p-4 bg-zinc-50 dark:bg-[#191919] rounded-2xl border border-zinc-200/80 dark:border-zinc-800 flex items-center justify-between group hover:shadow-sm transition-all cursor-context-menu"
              >
                <div className="flex items-center space-x-3.5">
                  <Checkbox
                    checked={task.status === 'completed'}
                    onChange={() => handleToggleTaskStatus(task)}
                    title={t.markCompleted}
                  />
                  <div>
                    <div className="flex items-center space-x-2">
                      {task.scheduled_time && (
                        <span className="text-xs font-bold text-zinc-700 dark:text-zinc-300 bg-zinc-200 dark:bg-zinc-800 px-2 py-0.5 rounded-full">
                          {task.scheduled_time}
                        </span>
                      )}
                      <h4 className={`text-sm font-semibold ${
                        task.status === 'completed'
                          ? 'text-zinc-400 dark:text-zinc-500'
                          : 'text-zinc-900 dark:text-zinc-100'
                      }`}>
                        {task.title}
                      </h4>
                    </div>
                    {task.notes && <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">{task.notes}</p>}
                  </div>
                </div>

                <button
                  onClick={() => {
                    setRescheduleTask(task);
                    setNewDateInput(task.scheduled_date || '');
                    setNewTimeInput(task.scheduled_time || '');
                  }}
                  className="text-xs text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 font-semibold px-3 py-1.5 rounded-full hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                >
                  {isEn ? 'Reschedule' : 'Перенести'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  // Генерация вида "Задачи" (отображаются только задачи и их даты)
  const renderTasksListView = () => {
    const listTasks = [...activeCalendarTasks].sort((a, b) => {
      const dateA = a.scheduled_date || a.due_date || '9999-99-99';
      const dateB = b.scheduled_date || b.due_date || '9999-99-99';
      if (dateA !== dateB) return dateA.localeCompare(dateB);
      const timeA = a.scheduled_time || a.due_time || '99:99';
      const timeB = b.scheduled_time || b.due_time || '99:99';
      return timeA.localeCompare(timeB);
    });

    const formatReadableDate = (dateStr?: string) => {
      if (!dateStr) return isEn ? 'No date' : 'Без даты';
      if (dateStr === todayStr) return isEn ? 'Today' : 'Сегодня';
      
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      if (dateStr === formatDateKey(tomorrow)) return isEn ? 'Tomorrow' : 'Завтра';

      const [y, m, d] = dateStr.split('-').map(Number);
      const dateObj = new Date(y, m - 1, d);
      return dateObj.toLocaleDateString(isEn ? 'en-US' : 'ru-RU', {
        day: 'numeric',
        month: 'short',
        weekday: 'short',
      });
    };

    return (
      <div className="bg-white dark:bg-[#222222] rounded-3xl border border-zinc-200 dark:border-zinc-800 p-6 shadow-sm space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-zinc-800">
          <div className="flex items-center space-x-2">
            <h4 className="text-sm font-bold text-zinc-900 dark:text-zinc-100">
              {isEn ? 'Tasks & Dates' : 'Задачи и даты'}
            </h4>
            <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400">
              {listTasks.length}
            </span>
          </div>
          <span className="text-xs text-zinc-400">
            {isEn ? 'Sorted chronologically' : 'В хронологическом порядке'}
          </span>
        </div>

        {listTasks.length === 0 ? (
          <div className="py-16 text-center text-zinc-400 dark:text-zinc-500 text-xs">
            {isEn ? 'No scheduled tasks' : 'Задач с датами пока нет'}
          </div>
        ) : (
          <div className="space-y-2.5">
            {listTasks.map((task) => {
              const project = task.project_id ? projects.find((p) => p.id === task.project_id) : null;
              const dateVal = task.scheduled_date || task.due_date;
              const isTaskOverdue = isOverdue(task);

              return (
                <div
                  key={task.id}
                  onContextMenu={(e) => onTaskContextMenu?.(e, task)}
                  className="p-4 bg-zinc-50 dark:bg-[#1e1e1e] rounded-2xl border border-zinc-200 dark:border-zinc-800/80 flex items-center justify-between text-xs hover:border-zinc-300 dark:hover:border-zinc-700 transition-all cursor-context-menu group"
                >
                  <div className="flex items-center space-x-3.5 flex-1 min-w-0 mr-4">
                    <Checkbox
                      checked={task.status === 'completed'}
                      onChange={() => handleToggleTaskStatus(task)}
                      title={isEn ? 'Mark as completed' : 'Выполнить задачу'}
                    />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                        {dateVal ? (
                          <span className={`flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                            isTaskOverdue 
                              ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border border-rose-300 dark:border-rose-800'
                              : dateVal === todayStr
                              ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                              : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200'
                          }`}>
                            <CalendarIcon className="w-3 h-3" />
                            <span>{formatReadableDate(dateVal)} ({dateVal})</span>
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-500 text-[10px]">
                            {isEn ? 'No date' : 'Без точной даты'}
                          </span>
                        )}

                        {task.scheduled_time && (
                          <span className="flex items-center space-x-1 px-2.5 py-0.5 rounded-full bg-zinc-200 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 text-[10px] font-bold">
                            <Clock className="w-3 h-3" />
                            <span>{task.scheduled_time}</span>
                          </span>
                        )}

                        {task.due_date && task.due_date !== task.scheduled_date && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-zinc-200 dark:bg-zinc-700 text-zinc-600 dark:text-zinc-300">
                            {isEn ? 'Due' : 'Дедлайн'}: {task.due_date}
                          </span>
                        )}

                        {project && (
                          <span className="px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 text-[10px] font-medium truncate max-w-[150px]">
                            📁 {project.title}
                          </span>
                        )}
                      </div>

                      <h4 className={`text-sm mt-1 font-semibold truncate ${
                        task.status === 'completed'
                          ? 'text-zinc-400 dark:text-zinc-500'
                          : 'text-zinc-900 dark:text-zinc-100'
                      }`}>
                        {task.title}
                      </h4>
                      {task.notes && (
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 line-clamp-1 mt-0.5">
                          {task.notes}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center space-x-2 shrink-0">
                    <button
                      onClick={() => {
                        if (task.scheduled_date) {
                          setSelectedDate(new Date(task.scheduled_date));
                        }
                        setRescheduleTask(task);
                        setNewDateInput(task.scheduled_date || '');
                        setNewTimeInput(task.scheduled_time || '');
                      }}
                      className="text-xs font-semibold px-3 py-1.5 rounded-full bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
                    >
                      {isEn ? 'Reschedule' : 'Перенести'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <>
    <div className="space-y-6 w-full max-w-6xl mx-auto">
      {/* Панель поиска */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 absolute left-3.5 top-3 text-zinc-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t.calendarSearchPlaceholder}
            className="w-full pl-10 pr-4 py-2.5 rounded-full bg-white dark:bg-[#222222] border border-zinc-200 dark:border-zinc-700 focus:border-zinc-400 dark:focus:border-zinc-500 text-xs focus:outline-none transition-all text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 shadow-xs"
          />
        </div>
      </div>

      {/* Верхняя панель управления календарем */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        {/* Переключатель месяца/недели и кнопки вперед/назад */}
        {mode !== 'tasks' ? (
          <div className="flex items-center space-x-2">
            <button
              onClick={handleToday}
              className="px-4 py-2 bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 rounded-full text-xs font-bold transition-colors cursor-pointer"
            >
              {isEn ? 'Today' : 'Сегодня'}
            </button>
            <div className="flex items-center space-x-1">
              <button
                onClick={handlePrev}
                className="p-2 rounded-full text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-800 dark:hover:text-zinc-200 transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                onClick={handleNext}
                className="p-2 rounded-full text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-800 dark:hover:text-zinc-200 transition-colors cursor-pointer"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>
            <h3 className="text-base font-extrabold text-zinc-800 dark:text-zinc-100 ml-2 capitalize">
              {selectedDate.toLocaleDateString(isEn ? 'en-US' : 'ru-RU', { month: 'long', year: 'numeric' })}
            </h3>
          </div>
        ) : (
          <div className="flex items-center space-x-2">
            <h3 className="text-base font-extrabold text-zinc-800 dark:text-zinc-100">
              {isEn ? 'All Scheduled Tasks' : 'Все задачи по датам'}
            </h3>
          </div>
        )}

        {/* Переключатель режима: Месяц / Неделя / День */}
        <div className="flex items-center space-x-3">
          <div className="flex items-center bg-zinc-100 dark:bg-zinc-800 p-1 rounded-2xl text-xs font-bold">
            <button
              onClick={() => setMode('month')}
              className={`px-4 py-1.5 rounded-xl transition-all cursor-pointer ${
                mode === 'month' 
                  ? 'bg-white dark:bg-zinc-700 text-zinc-900 dark:text-white shadow-sm' 
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              {isEn ? 'Month' : 'Месяц'}
            </button>
            <button
              onClick={() => setMode('week')}
              className={`px-4 py-1.5 rounded-xl transition-all cursor-pointer ${
                mode === 'week' 
                  ? 'bg-white dark:bg-zinc-700 text-zinc-900 dark:text-white shadow-sm' 
                : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              {isEn ? 'Week' : 'Неделя'}
            </button>
            <button
              onClick={() => setMode('day')}
              className={`px-4 py-1.5 rounded-xl transition-all cursor-pointer ${
                mode === 'day' 
                  ? 'bg-white dark:bg-zinc-700 text-zinc-900 dark:text-white shadow-sm' 
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              {isEn ? 'Day' : 'День'}
            </button>
            <button
              onClick={() => setMode('tasks')}
              className={`px-4 py-1.5 rounded-xl transition-all cursor-pointer ${
                mode === 'tasks' 
                  ? 'bg-white dark:bg-zinc-700 text-zinc-900 dark:text-white shadow-sm' 
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              {isEn ? 'Tasks' : 'Задачи'}
            </button>
          </div>
        </div>
      </div>

      {/* Если введён поисковый запрос — показываем список найденных задач */}
      {q ? (
        <div className="bg-white dark:bg-[#222222] rounded-3xl border border-zinc-200 dark:border-zinc-800 p-6 shadow-sm space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-zinc-800">
            <h4 className="text-sm font-bold text-zinc-800 dark:text-zinc-200">
              {isEn ? `Found in calendar (${activeCalendarTasks.length})` : `Найдено в календаре (${activeCalendarTasks.length})`}
            </h4>
            <span className="text-xs text-zinc-400">
              {isEn ? 'Matching events' : 'Все совпадения по расписанию'}
            </span>
          </div>

          {activeCalendarTasks.length === 0 ? (
            <div className="py-12 text-center text-zinc-400 dark:text-zinc-500 text-xs">
              {t.notFoundDesc}
            </div>
          ) : (
            <div className="space-y-2.5">
              {activeCalendarTasks.map((task) => {
                const project = task.project_id ? projects.find((p) => p.id === task.project_id) : null;
                return (
                  <div
                    key={task.id}
                    onContextMenu={(e) => onTaskContextMenu?.(e, task)}
                    className="p-4 bg-zinc-50 dark:bg-[#1e1e1e] rounded-2xl border border-zinc-200 dark:border-zinc-800/80 flex items-center justify-between text-xs hover:border-zinc-300 dark:hover:border-zinc-700 transition-all cursor-context-menu group"
                  >
                    <div className="flex items-center space-x-3.5 flex-1 min-w-0 mr-4">
                      <Checkbox
                        checked={task.status === 'completed'}
                        onChange={() => handleToggleTaskStatus(task)}
                        title={isEn ? 'Mark as completed' : 'Выполнить задачу'}
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                          {task.scheduled_date ? (
                            <span className="flex items-center space-x-1 px-2.5 py-0.5 rounded-full bg-zinc-200 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 text-[10px] font-bold">
                              <CalendarIcon className="w-3 h-3" />
                              <span>{task.scheduled_date}</span>
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-500 text-[10px]">
                              {isEn ? 'No date' : 'Без точной даты'}
                            </span>
                          )}
                          {task.scheduled_time && (
                            <span className="px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-purple-900/60 text-indigo-800 dark:text-purple-200 text-[10px] font-bold">
                              🕒 {task.scheduled_time}
                            </span>
                          )}
                          {task.due_date && (
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                isOverdue(task)
                                  ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border border-rose-300 dark:border-rose-800'
                                  : 'bg-zinc-200 dark:bg-zinc-700 text-zinc-600 dark:text-zinc-300'
                              }`}
                            >
                              {isEn ? 'Due' : 'Дедлайн'}: {task.due_date} {isOverdue(task) && '⚠️'}
                            </span>
                          )}
                          {project && (
                            <span className="px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 text-[10px] font-medium truncate max-w-[150px]">
                              📁 {project.title}
                            </span>
                          )}
                        </div>
                        <h4 className={`text-sm mt-1 font-semibold truncate ${
                          task.status === 'completed'
                            ? 'text-zinc-400 dark:text-zinc-500'
                            : 'text-zinc-900 dark:text-zinc-100'
                        }`}>
                          {task.title}
                        </h4>
                        {task.notes && (
                          <p className="text-xs text-zinc-500 dark:text-zinc-400 line-clamp-1 mt-0.5">
                            {task.notes}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center space-x-2 shrink-0">
                      <button
                        onClick={() => {
                          if (task.scheduled_date) {
                            setSelectedDate(new Date(task.scheduled_date));
                          }
                          setRescheduleTask(task);
                          setNewDateInput(task.scheduled_date || '');
                          setNewTimeInput(task.scheduled_time || '');
                        }}
                        className="text-xs font-semibold px-3 py-1.5 rounded-full bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
                      >
                        {isEn ? 'Reschedule' : 'Перенести'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Основная сетка выбранного режима */}
          {mode === 'month' && renderMonthGrid()}
          {mode === 'week' && renderWeekGrid()}
          {mode === 'day' && renderDayView()}
          {mode === 'tasks' && renderTasksListView()}

          {/* Панель задач на выбранную дату (для режима Месяц) */}
          {mode === 'month' && (
            <div
              onDoubleClick={() => handleDayDoubleClick(selectedDate)}
              onContextMenu={(e) => handleDayContextMenu(e, selectedDate)}
              className="bg-white dark:bg-[#222222] rounded-3xl border border-zinc-200 dark:border-zinc-800 p-6 shadow-sm"
            >
              <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-zinc-800 mb-4">
                <h4 className="text-sm font-bold text-zinc-800 dark:text-zinc-200">
                  {isEn
                    ? `Tasks for ${selectedDate.toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric' })}`
                    : `Задачи на ${selectedDate.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })}`}
                </h4>
                <div className="flex items-center space-x-2">
                  {selectedDateStr >= todayStr && (
                    <button
                      onClick={() => onOpenAddTask(selectedDateStr)}
                      className="flex items-center space-x-1 px-2.5 py-1 rounded-full bg-purple-100 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 hover:bg-purple-200 dark:hover:bg-purple-900 text-xs font-bold transition-colors cursor-pointer"
                      title={isEn ? 'Add task for this day' : 'Добавить задачу на этот день'}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{isEn ? 'Add task' : 'Добавить'}</span>
                    </button>
                  )}
                  <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400">
                    {tasksForSelectedDay.length}
                  </span>
                </div>
              </div>

              {tasksForSelectedDay.length === 0 ? (
                <p className="text-xs text-zinc-400 dark:text-zinc-500 py-3">
                  {isEn ? 'No tasks scheduled for this date.' : 'На эту дату задач не запланировано.'}
                </p>
              ) : (
                <div className="space-y-2">
                  {tasksForSelectedDay.map((task) => (
                    <div
                      key={task.id}
                      onDoubleClick={(e) => e.stopPropagation()}
                      onContextMenu={(e) => {
                        e.stopPropagation();
                        onTaskContextMenu?.(e, task);
                      }}
                      className="p-3.5 bg-zinc-50 dark:bg-zinc-800/50 rounded-2xl border border-zinc-200 dark:border-zinc-700/60 flex items-center justify-between text-xs transition-colors cursor-context-menu hover:border-zinc-400 dark:hover:border-zinc-600"
                    >
                      <div className="flex items-center space-x-3.5">
                        <Checkbox
                          checked={task.status === 'completed'}
                          onChange={() => handleToggleTaskStatus(task)}
                          title={isEn ? 'Complete task' : 'Выполнить задачу'}
                        />
                        <div className="flex items-center space-x-2">
                          {task.scheduled_time && (
                            <span className="px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-purple-900/60 text-indigo-800 dark:text-purple-200 font-bold">
                              {task.scheduled_time}
                            </span>
                          )}
                          <span className={`font-semibold ${
                            task.status === 'completed'
                              ? 'text-zinc-400 dark:text-zinc-500'
                              : 'text-zinc-800 dark:text-zinc-200'
                          }`}>
                            {task.title}
                          </span>
                          {task.due_date && (
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                isOverdue(task)
                                  ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border border-rose-300 dark:border-rose-800'
                                  : 'bg-zinc-200 dark:bg-zinc-700 text-zinc-600 dark:text-zinc-300'
                              }`}
                            >
                              {isEn ? 'Deadline:' : 'Дедлайн:'} {task.due_date} {isOverdue(task) && (isEn ? '⚠️ Overdue!' : '⚠️ Просрочено!')}
                            </span>
                          )}
                        </div>
                      </div>

                      <button
                        onClick={() => {
                          setRescheduleTask(task);
                          setNewDateInput(task.scheduled_date || '');
                          setNewTimeInput(task.scheduled_time || '');
                        }}
                        className="text-indigo-600 dark:text-purple-400 hover:text-indigo-800 dark:hover:text-purple-300 font-bold cursor-pointer"
                      >
                        {isEn ? 'Reschedule' : 'Перенести'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>

      {/* Модальное окно переноса даты задачи */}
      {rescheduleTask && (
        <ModalPortal>
          <div
            className="fixed inset-0 !m-0 z-[120] flex items-center justify-center bg-black/50 backdrop-blur-sm animate-fadeIn p-4"
            style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          >
          <div
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && (e.key === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter')) {
                e.preventDefault();
                handleSaveReschedule();
              }
              if (e.key === 'Escape') {
                setRescheduleTask(null);
              }
            }}
            className="bg-white dark:bg-zinc-900 rounded-3xl p-6 shadow-2xl max-w-sm w-full border border-zinc-200 dark:border-zinc-800 space-y-4"
          >
            <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-100">
              {isEn ? 'Reschedule task' : 'Перенести задачу'}
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 font-medium">{rescheduleTask.title}</p>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
                  {isEn ? 'New date' : 'Новая дата'}
                </label>
                <CustomDatePicker
                  value={newDateInput}
                  onChange={setNewDateInput}
                  minDate={todayStr}
                  placeholder={isEn ? 'Select a new date' : 'Выберите новую дату'}
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-600 dark:text-zinc-400 mb-1">
                  {isEn ? 'Time (optional)' : 'Время (необязательно)'}
                </label>
                <CustomTimePicker
                  value={newTimeInput}
                  onChange={setNewTimeInput}
                />
              </div>
            </div>
            <div className="flex items-center justify-end space-x-2 pt-2">
              <button
                onClick={() => setRescheduleTask(null)}
                className="px-4 py-2 rounded-full text-xs font-semibold text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                {isEn ? 'Cancel' : 'Отмена'}
              </button>
              <button
                onClick={handleSaveReschedule}
                className="px-5 py-2 rounded-full bg-indigo-600 hover:bg-indigo-700 dark:bg-purple-600 dark:hover:bg-purple-500 text-white text-xs font-bold shadow-md cursor-pointer"
              >
                {isEn ? 'Save' : 'Сохранить'}
              </button>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* Контекстное меню дня календаря */}
      {dayContextMenu && (
        <DayContextMenu
          date={dayContextMenu.date}
          dateStr={dayContextMenu.dateStr}
          position={dayContextMenu.position}
          onClose={() => setDayContextMenu(null)}
          onAddTask={(dStr) => {
            setDayContextMenu(null);
            onOpenAddTask(dStr);
          }}
          onOpenDayView={mode !== 'day' ? () => setMode('day') : undefined}
          language={language}
        />
      )}
    </>
  );
};
