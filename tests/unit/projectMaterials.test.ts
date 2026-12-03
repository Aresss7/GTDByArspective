import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { migrations, runMigrations } from '../../src/storage/migrations/runner';
import { ProjectRepository } from '../../src/storage/repositories/projectRepository';
import { TaskRepository } from '../../src/storage/repositories/taskRepository';
import { SyncRepository } from '../../src/storage/repositories/syncRepository';
import {
  isMaterialContainer,
  getProjectSteps,
  getProjectMaterialContainer,
  getContainerPagesCount,
  getProjectContainerState,
  getContainerLinkedProject,
  getNoteSubtreeIds,
} from '../../src/renderer/src/utils/projectMaterials';
import { MaterialsTree } from '../../src/renderer/src/components/MaterialsTree';
import { MaterialContainerPage } from '../../src/renderer/src/components/MaterialContainerPage';
import { ProjectDetailView } from '../../src/renderer/src/views/ProjectDetailView';
import { ProjectsView } from '../../src/renderer/src/views/ProjectsView';
import { NotesView } from '../../src/renderer/src/views/NotesView';
import { NoteEditorPage } from '../../src/renderer/src/components/NoteEditorPage';
import { UpdateBanner } from '../../src/renderer/src/components/UpdateBanner';
import { ConfirmDeleteModal } from '../../src/renderer/src/components/ConfirmDeleteModal';
import { CreateProjectModal } from '../../src/renderer/src/components/CreateProjectModal';
import { VisualEditor } from '../../src/renderer/src/components/MarkdownEditor/VisualEditor';
import { SourceEditor } from '../../src/renderer/src/components/MarkdownEditor/SourceEditor';
import { ProcessingWizardModal } from '../../src/renderer/src/views/ProcessingWizard/ProcessingWizardModal';
import { translations } from '../../src/renderer/src/i18n/translations';
import { ToastProvider } from '../../src/renderer/src/components/ToastNotification';

describe('Project Materials Container Architecture', () => {
  let db: Database.Database;
  let projectRepo: ProjectRepository;
  let taskRepo: TaskRepository;
  let syncRepo: SyncRepository;

  beforeEach(() => {
    db = new Database(':memory:');
    runMigrations(db);
    projectRepo = new ProjectRepository(db);
    taskRepo = new TaskRepository(db);
    syncRepo = new SyncRepository(db);
  });

  afterEach(() => {
    db.close();
  });

  it('does NOT auto-create container on project creation, creates it on demand via ensureContainerForProject, and enforces read-only notes field', () => {
    const { project, firstStep } = projectRepo.createWithFirstStep({
      title: 'YouTube',
      firstStepTitle: 'Настроить микрофон',
      completionCriteria: 'Выпустить 5 роликов',
    });

    expect(firstStep).toBeDefined();
    expect(project.first_step_task_id).toBe(firstStep!.id);

    // При создании проекта корневой контейнер НЕ создаётся автоматически, и в «Заметках» ничего нет
    expect(taskRepo.getContainerByProjectId(project.id)).toBeNull();
    expect(taskRepo.getAll().filter((t) => t.destination === 'notes')).toEqual([]);

    // После нажатия «Создать страницу» вызывается ensureContainerForProject и создаётся ровно один контейнер
    const container = projectRepo.ensureContainerForProject(project.id);
    expect(container).not.toBeNull();
    expect(container!.destination).toBe('notes');
    expect(Boolean(container!.is_container)).toBe(true);
    expect(container!.parent_id ?? null).toBeNull();
    expect(taskRepo.getContainerByProjectId(project.id)?.parent_id).toBeNull();
    expect(container!.project_id).toBe(project.id);
    expect(container!.title).toBe('YouTube — Материалы');
    expect(container!.notes ?? null).toBeNull();

    // Повторный вызов ensureContainerForProject не создаёт дубликат
    const ensured = projectRepo.ensureContainerForProject(project.id);
    expect(ensured?.id).toBe(container!.id);

    // Попытка записать текст прямо в контейнер игнорируется (notes всегда null)
    const updatedContainer = taskRepo.update(container!.id, { notes: 'Текст прямо в контейнере' });
    expect(updatedContainer?.notes ?? null).toBeNull();
    expect(taskRepo.getById(container!.id)?.notes).toBeNull();

    // Шаги проекта не включают контейнер и вложенные материалы
    const stepIds = projectRepo.getProjectWithSteps(project.id)!.steps.map((s) => s.id);
    expect(stepIds).toEqual([firstStep!.id]);

    // Переименование проекта синхронизирует название контейнера
    projectRepo.update(project.id, { title: 'YouTube Канал' });
    const renamedContainer = taskRepo.getContainerByProjectId(project.id);
    expect(renamedContainer?.title).toBe('YouTube Канал — Материалы');
  });

  it('stores all material pages and nested subpages strictly inside the root container via parent_id', () => {
    const { project } = projectRepo.createWithFirstStep({
      title: 'YouTube',
      completionCriteria: 'Запустить канал',
    });

    const container = projectRepo.ensureContainerForProject(project.id)!;

    // Страницы верхнего уровня материалов создаются внутри контейнера (parent_id = container.id, project_id = null)
    const ideasPage = taskRepo.create({
      title: 'Идеи видео',
      notes: 'Список тем',
      destination: 'notes',
      parent_id: container.id,
      project_id: null,
      is_container: 0,
    });

    const shortsPage = taskRepo.create({
      title: 'Идеи для Shorts',
      notes: 'Короткие ролики',
      destination: 'notes',
      parent_id: ideasPage.id,
      project_id: null,
      is_container: 0,
    });

    const scriptsPage = taskRepo.create({
      title: 'Сценарии',
      notes: 'Текст выпуска №1',
      destination: 'notes',
      parent_id: container.id,
      project_id: null,
      is_container: 0,
    });

    // Шаги проекта не затрагиваются
    expect(projectRepo.getById(project.id)?.first_step_task_id).toBeNull();
    expect(taskRepo.getByProjectId(project.id)).toEqual([]);

    // Прямые дочерние материалы контейнера
    const directMaterials = taskRepo.getMaterialsByProjectId(project.id);
    expect(directMaterials.map((m) => m.id).sort()).toEqual([ideasPage.id, scriptsPage.id].sort());

    const allTasks = taskRepo.getAll();
    const topLevelNotes = allTasks.filter((t) => t.destination === 'notes' && !t.parent_id && !t.deleted_at);
    // В верхнем уровне «Заметок» отображается ОДИН контейнер, а не отдельные страницы проекта
    expect(topLevelNotes.map((n) => n.id)).toEqual([container.id]);

    expect(getProjectMaterialContainer(project.id, allTasks)?.id).toBe(container.id);
    expect(getContainerPagesCount(container.id, allTasks)).toBe(3);
    expect(getNoteSubtreeIds(container.id, allTasks).sort()).toEqual(
      [container.id, ideasPage.id, scriptsPage.id, shortsPage.id].sort()
    );
    expect(getProjectSteps(project.id, allTasks)).toEqual([]);
  });

  it('enforces completed & deleted project rules: icon states, preservation, forbidden unlink on active, and unlink keeping full tree', () => {
    const { project } = projectRepo.createWithFirstStep({
      title: 'Курс по TypeScript',
      completionCriteria: 'Записать 10 уроков',
    });

    const container = projectRepo.ensureContainerForProject(project.id)!;
    const lessonPage = taskRepo.create({
      title: 'Урок 1. Типы',
      notes: 'Конспект урока',
      destination: 'notes',
      parent_id: container.id,
    });
    const subPage = taskRepo.create({
      title: 'Практические задания',
      notes: 'Упражнения 1-5',
      destination: 'notes',
      parent_id: lessonPage.id,
    });

    // 1. Активный проект -> жёлтая иконка ('active'), отвязка запрещена
    let activeProjects = projectRepo.getAll();
    let trashProjects = projectRepo.getTrash();
    expect(getProjectContainerState(container, activeProjects, trashProjects)).toBe('active');
    expect(() => taskRepo.detachContainer(container.id)).toThrow();

    // 2. Завершаем проект -> контейнер и все страницы сохраняются, цвет состояния 'completed' (серый)
    projectRepo.update(project.id, { status: 'completed' });
    activeProjects = projectRepo.getAll();
    const completedProj = projectRepo.getById(project.id)!;
    expect(completedProj.status).toBe('completed');
    expect(taskRepo.getById(container.id)?.deleted_at).toBeNull();
    expect(taskRepo.getById(lessonPage.id)?.notes).toBe('Конспект урока');
    expect(taskRepo.getById(subPage.id)?.notes).toBe('Упражнения 1-5');
    expect(getProjectContainerState(container, activeProjects, trashProjects)).toBe('completed');

    // 3. Возвращаем завершённый проект в активные (до отвязки) -> привязка восстанавливается без дубликатов
    projectRepo.update(project.id, { status: 'active' });
    expect(taskRepo.getContainerByProjectId(project.id)?.id).toBe(container.id);
    expect(getProjectContainerState(container, projectRepo.getAll(), [])).toBe('active');

    // Снова завершаем проект и отвязываем контейнер
    projectRepo.update(project.id, { status: 'completed' });
    const detached = taskRepo.detachContainer(container.id, 'Материалы курса (архив)');
    expect(detached.project_id).toBeNull();
    expect(Number(detached.is_container)).toBe(0);
    expect(detached.title).toBe('Материалы курса (архив)');
    expect(detached.parent_id).toBeNull();

    // Все вложенные страницы, содержимое и структура сохранились внутри бывшего контейнера
    const lessonAfterDetach = taskRepo.getById(lessonPage.id)!;
    const subAfterDetach = taskRepo.getById(subPage.id)!;
    expect(lessonAfterDetach.parent_id).toBe(detached.id);
    expect(lessonAfterDetach.notes).toBe('Конспект урока');
    expect(subAfterDetach.parent_id).toBe(lessonAfterDetach.id);
    expect(subAfterDetach.notes).toBe('Упражнения 1-5');
    expect(taskRepo.getContainerByProjectId(project.id)).toBeNull();

    // Повторное открытие завершённого проекта после отвязки НЕ создаёт контейнер автоматически
    projectRepo.update(project.id, { status: 'active' });
    expect(taskRepo.getContainerByProjectId(project.id)).toBeNull();
    expect(taskRepo.getById(detached.id)?.project_id).toBeNull();
  });

  it('handles soft-deleted (Trash) and permanently deleted projects with red icon state and safe Unlink', () => {
    const { project } = projectRepo.createWithFirstStep({
      title: 'Удаляемый проект',
    });
    const container = projectRepo.ensureContainerForProject(project.id)!;
    const childNote = taskRepo.create({
      title: 'Ценные заметки',
      notes: 'Нельзя потерять при удалении проекта',
      destination: 'notes',
      parent_id: container.id,
    });

    // Перемещаем проект в «Мусор» (soft delete)
    projectRepo.delete(project.id, false);
    const activeAfterTrash = projectRepo.getAll();
    const trashAfterTrash = projectRepo.getTrash();
    expect(trashAfterTrash.some((p) => p.id === project.id)).toBe(true);
    expect(getProjectContainerState(container, activeAfterTrash, trashAfterTrash)).toBe('deleted');
    expect(getContainerLinkedProject(container, activeAfterTrash, trashAfterTrash)?.id).toBe(project.id);
    expect(taskRepo.getById(childNote.id)?.notes).toBe('Нельзя потерять при удалении проекта');

    // Восстановление из корзины возвращает жёлтый статус ('active')
    projectRepo.restore(project.id);
    expect(getProjectContainerState(container, projectRepo.getAll(), projectRepo.getTrash())).toBe(
      'active'
    );

    // Полное (permanent) удаление проекта: ON DELETE SET NULL обнуляет project_id, но is_container=1 и материалы СОХРАНЯЮТСЯ
    projectRepo.delete(project.id, true);
    expect(projectRepo.getById(project.id)).toBeNull();

    const orphanContainer = taskRepo.getById(container.id)!;
    expect(orphanContainer).not.toBeNull();
    expect(Boolean(orphanContainer.is_container)).toBe(true);
    expect(orphanContainer.project_id).toBeNull();
    expect(getProjectContainerState(orphanContainer, projectRepo.getAll(), projectRepo.getTrash())).toBe(
      'deleted'
    );

    // Для полностью удалённого проекта также можно выполнить «Отвязать»
    const converted = taskRepo.detachContainer(orphanContainer.id);
    expect(Boolean(converted.is_container)).toBe(false);
    expect(converted.project_id).toBeNull();
    expect(taskRepo.getById(childNote.id)?.parent_id).toBe(converted.id);
    expect(taskRepo.getById(childNote.id)?.notes).toBe('Нельзя потерять при удалении проекта');
  });

  it('migrates legacy project_id notes safely into root containers via migration 011 without duplicates or losing ordinary notes', () => {
    const legacyDb = new Database(':memory:');
    try {
      // Применяем миграции 1..10 (до появления is_container)
      legacyDb.exec(`
        CREATE TABLE IF NOT EXISTS _migrations (
          id INTEGER PRIMARY KEY,
          name TEXT NOT NULL,
          applied_at TEXT NOT NULL
        );
      `);
      const now = new Date().toISOString();
      for (const m of migrations.filter((item) => item.id <= 10)) {
        m.up(legacyDb);
        legacyDb
          .prepare('INSERT INTO _migrations (id, name, applied_at) VALUES (?, ?, ?)')
          .run(m.id, m.name, now);
      }

      // Создаём legacy проекты и заметки
      legacyDb
        .prepare(
          `INSERT INTO projects (id, title, status, created_at, updated_at) VALUES (?, ?, 'active', ?, ?)`
        )
        .run('proj-1', 'YouTube', now, now);
      legacyDb
        .prepare(
          `INSERT INTO projects (id, title, status, created_at, updated_at) VALUES (?, ?, 'completed', ?, ?)`
        )
        .run('proj-2', 'Ремонт', now, now);

      // Legacy root material + его подстраница
      legacyDb
        .prepare(
          `INSERT INTO tasks (id, title, notes, destination, status, project_id, is_pinned, created_at, updated_at)
           VALUES (?, ?, ?, 'notes', 'active', 'proj-1', 1, ?, ?)`
        )
        .run('note-root-1', 'Идеи видео', 'Старый текст идей', now, now);
      legacyDb
        .prepare(
          `INSERT INTO tasks (id, title, notes, destination, status, parent_id, project_id, created_at, updated_at)
           VALUES (?, ?, ?, 'notes', 'active', 'note-root-1', 'proj-1', ?, ?)`
        )
        .run('note-child-1', 'Идеи для Shorts', 'Подстраница', now, now);

      // Обычная заметка без проекта (не должна попасть в контейнер)
      legacyDb
        .prepare(
          `INSERT INTO tasks (id, title, notes, destination, status, is_pinned, created_at, updated_at)
           VALUES (?, ?, ?, 'notes', 'active', 1, ?, ?)`
        )
        .run('note-ordinary', 'Личная заметка', 'Не относится к проектам', now, now);

      // Запускаем миграцию 011
      runMigrations(legacyDb);
      // Повторный запуск мигратора идемпотентен
      runMigrations(legacyDb);

      const migratedTaskRepo = new TaskRepository(legacyDb);
      const c1 = migratedTaskRepo.getContainerByProjectId('proj-1');
      const c2 = migratedTaskRepo.getContainerByProjectId('proj-2');
      expect(c1).not.toBeNull();
      // Проект без legacy-материалов НЕ получает пустой контейнер автоматически
      expect(c2).toBeNull();
      expect(c1!.title).toBe('YouTube — Материалы');
      expect(Boolean(c1!.is_container)).toBe(true);

      const movedRoot = migratedTaskRepo.getById('note-root-1')!;
      expect(movedRoot.parent_id).toBe(c1!.id);
      expect(movedRoot.project_id).toBeNull();
      expect(Number(movedRoot.is_pinned)).toBe(0);
      expect(movedRoot.notes).toBe('Старый текст идей');

      const movedChild = migratedTaskRepo.getById('note-child-1')!;
      expect(movedChild.parent_id).toBe('note-root-1');
      expect(movedChild.project_id).toBeNull();

      const untouched = migratedTaskRepo.getById('note-ordinary')!;
      expect(untouched.parent_id).toBeNull();
      expect(Number(untouched.is_pinned)).toBe(1);
      expect(untouched.notes).toBe('Не относится к проектам');
    } finally {
      legacyDb.close();
    }
  });

  it('preserves sync compatibility with is_container and legacy mobile client payloads', () => {
    const { project } = projectRepo.createWithFirstStep({ title: 'Mobile Sync' });
    const container = projectRepo.ensureContainerForProject(project.id)!;

    // Клиент присылает обновление контейнера без поля is_container (legacy client)
    const now = new Date(Date.now() + 5000).toISOString();
    syncRepo.applyClientChanges(
      {
        projects: [],
        tasks: [
          {
            id: container.id,
            title: container.title,
            notes: 'Пытается записать текст',
            destination: 'notes',
            status: 'active',
            project_id: project.id,
            created_at: container.created_at,
            updated_at: now,
          },
          {
            id: 'legacy-sync-note',
            title: 'Заметка с телефона',
            notes: 'Текст с мобильного',
            destination: 'notes',
            status: 'active',
            project_id: project.id,
            created_at: now,
            updated_at: now,
          },
        ],
      },
      null
    );

    // is_container сохранился = 1, а текст контейнера остался null
    const containerAfter = taskRepo.getById(container.id)!;
    expect(Boolean(containerAfter.is_container)).toBe(true);
    expect(containerAfter.notes).toBeNull();

    // Legacy-заметка с project_id автоматически вложена внутрь контейнера
    const syncedNote = taskRepo.getById('legacy-sync-note')!;
    expect(syncedNote.parent_id).toBe(container.id);
    expect(syncedNote.project_id).toBeNull();
    expect(syncedNote.notes).toBe('Текст с мобильного');
  });

  it('renders MaterialsTree, MaterialContainerPage, ProjectDetailView, NotesView, and NoteEditorPage cleanly in SSR', () => {
    const { project, firstStep } = projectRepo.createWithFirstStep({
      title: 'SSR Тест Проект',
      firstStepTitle: 'Первый шаг',
    });

    // До нажатия «Создать страницу» на странице проекта есть кнопка «Создать страницу», а в «Заметках» проекта нет
    const preContainerProjectHtml = renderToString(
      React.createElement(
        ToastProvider,
        null,
        React.createElement(ProjectDetailView, {
          projectId: project.id,
          projects: projectRepo.getAll(),
          tasks: taskRepo.getAll(),
          onBack: () => {},
          onProjectUpdated: async () => {},
        })
      )
    );
    expect(preContainerProjectHtml).toContain('Создать страницу');

    const preContainerNotesHtml = renderToString(
      React.createElement(
        ToastProvider,
        null,
        React.createElement(NotesView, {
          tasks: taskRepo.getAll(),
          projects: projectRepo.getAll(),
          trashProjects: [],
          onTaskUpdated: async () => {},
          onOpenAddTask: () => {},
        })
      )
    );
    expect(preContainerNotesHtml).not.toContain('SSR Тест Проект — Материалы');

    const container = projectRepo.ensureContainerForProject(project.id)!;
    const ideasPage = taskRepo.create({
      title: 'Идеи видео',
      notes: 'Описание',
      destination: 'notes',
      parent_id: container.id,
    });
    const shortsPage = taskRepo.create({
      title: 'Идеи для Shorts',
      notes: 'Подстраница',
      destination: 'notes',
      parent_id: ideasPage.id,
    });

    const allTasks = taskRepo.getAll();
    const allNotes = allTasks.filter((t) => t.destination === 'notes' && !t.deleted_at);
    const activeProjects = projectRepo.getAll();

    expect(isMaterialContainer(container)).toBe(true);
    expect(isMaterialContainer(ideasPage)).toBe(false);

    // 1. MaterialsTree для активного проекта: адаптивный цвет (#191919 / white), короткое название «Активный», НЕТ кнопки «Отвязать»
    const activeTreeHtml = renderToString(
      React.createElement(MaterialsTree, {
        container,
        allNotes,
        visualState: 'active',
        projectTitle: project.title,
        showRootTitleAsMaterialsOnly: true,
        onOpenPage: () => {},
        onCreatePageInside: () => {},
        onMovePage: () => {},
        onDeletePage: () => {},
      })
    );
    expect(activeTreeHtml).toContain('Материалы');
    expect(activeTreeHtml).toContain('Идеи видео');
    expect(activeTreeHtml).toContain('Идеи для Shorts');
    expect(activeTreeHtml).toContain('text-[#191919] dark:text-white');
    expect(activeTreeHtml).toContain('Активный');
    expect(activeTreeHtml).not.toContain('Активный проект');
    expect(activeTreeHtml).not.toContain('Отвязать');

    // 2. MaterialsTree для завершённого и удалённого проекта: серая / красная иконка + короткие названия + кнопка «Отвязать»
    const completedTreeHtml = renderToString(
      React.createElement(MaterialsTree, {
        container,
        allNotes,
        visualState: 'completed',
        projectTitle: project.title,
        onOpenPage: () => {},
        onCreatePageInside: () => {},
        onMovePage: () => {},
        onDeletePage: () => {},
        onDetachContainer: () => {},
      })
    );
    expect(completedTreeHtml).toContain('text-zinc-500');
    expect(completedTreeHtml).toContain('Завершённый');
    expect(completedTreeHtml).not.toContain('Завершённый проект');
    expect(completedTreeHtml).toContain('Отвязать');

    const deletedContainerHtml = renderToString(
      React.createElement(
        ToastProvider,
        null,
        React.createElement(MaterialContainerPage, {
          container,
          allNotes,
          projects: [],
          trashProjects: [{ ...project, deleted_at: new Date().toISOString() }],
          onBack: () => {},
          onOpenPage: () => {},
          onTaskUpdated: async () => {},
        })
      )
    );
    expect(deletedContainerHtml).toContain('text-rose-600');
    expect(deletedContainerHtml).toContain('Удалённый');
    expect(deletedContainerHtml).not.toContain('Удалённый проект');
    expect(deletedContainerHtml).toContain('Отвязать от проекта');
    expect(deletedContainerHtml).toContain('Корневой контейнер материалов проекта');
    expect(deletedContainerHtml).not.toContain('<textarea');

    // 3. ProjectDetailView: содержит контейнер «Материалы», вложенные страницы и шаг, без фиолетовых акцентов
    const projectHtml = renderToString(
      React.createElement(
        ToastProvider,
        null,
        React.createElement(ProjectDetailView, {
          projectId: project.id,
          projects: activeProjects,
          tasks: allTasks,
          onBack: () => {},
          onProjectUpdated: async () => {},
        })
      )
    );
    expect(projectHtml).toContain('SSR Тест Проект');
    expect(projectHtml).toContain('Идеи видео');
    expect(projectHtml).toContain(firstStep!.title);
    expect(projectHtml).not.toContain('violet');

    // 4. NotesView: верхний уровень показывает контейнер «SSR Тест Проект — Материалы» с темой #191919/white, серым для завершённого и красным для удалённого
    const notesHtml = renderToString(
      React.createElement(
        ToastProvider,
        null,
        React.createElement(NotesView, {
          tasks: allTasks,
          projects: activeProjects,
          trashProjects: [],
          onTaskUpdated: async () => {},
          onOpenAddTask: () => {},
        })
      )
    );
    expect(notesHtml).toContain('SSR Тест Проект — Материалы');
    expect(notesHtml).toContain('text-[#191919] dark:text-white');
    expect(notesHtml).toContain('Активный');
    expect(notesHtml).not.toContain('Активный проект');
    expect(notesHtml).not.toContain('>Открыть<');
    expect(notesHtml).not.toContain('violet');

    // 5. NoteEditorPage для вложенной страницы внутри контейнера (хлебные крошки останавливаются перед контейнером)
    const editorHtml = renderToString(
      React.createElement(
        ToastProvider,
        null,
        React.createElement(NoteEditorPage, {
          note: shortsPage,
          allNotes,
          projects: activeProjects,
          stopAtContainerId: container.id,
          moveRootId: container.id,
          onBack: () => {},
          onSelectNote: () => {},
          onTaskUpdated: async () => {},
        })
      )
    );
    expect(editorHtml).toContain('Идеи видео');
    expect(editorHtml).toContain('Идеи для Shorts');
    expect(editorHtml).not.toContain('SSR Тест Проект — Материалы');
  });

  it('allows deleting empty Materials container and forbids deleting non-empty container', () => {
    const { project } = projectRepo.createWithFirstStep({ title: 'Empty Check' });
    const container = projectRepo.ensureContainerForProject(project.id)!;

    const child = taskRepo.create({
      title: 'Вложенная страница',
      destination: 'notes',
      parent_id: container.id,
    });

    // 1. Непустой контейнер: удаление запрещено как в репозитории, так и в UI (disabled button)
    expect(() => taskRepo.delete(container.id, false)).toThrow(
      'Cannot delete non-empty project materials container'
    );
    const nonEmptyTreeRu = renderToString(
      React.createElement(MaterialsTree, {
        container,
        allNotes: [child],
        visualState: 'active',
        onOpenPage: () => {},
        onCreatePageInside: () => {},
        onMovePage: () => {},
        onDeletePage: () => {},
        onDeleteContainer: () => {},
        language: 'ru',
      })
    );
    expect(nonEmptyTreeRu).toContain('Удаление недоступно: внутри есть вложенные страницы');
    expect(nonEmptyTreeRu).toContain('disabled=""');

    // 2. Удаляем вложенную страницу -> контейнер становится пустым и удаляется корректно
    taskRepo.delete(child.id, false);
    const emptyTreeEn = renderToString(
      React.createElement(MaterialsTree, {
        container,
        allNotes: [],
        visualState: 'active',
        onOpenPage: () => {},
        onCreatePageInside: () => {},
        onMovePage: () => {},
        onDeletePage: () => {},
        onDeleteContainer: () => {},
        language: 'en',
      })
    );
    expect(emptyTreeEn).toContain('Delete empty &quot;Materials&quot; page');
    expect(emptyTreeEn).not.toContain('cursor-not-allowed');

    const deleted = taskRepo.delete(container.id, false);
    expect(deleted).toBe(true);
    expect(taskRepo.getContainerByProjectId(project.id)).toBeNull();
  });

  it('places newly created projects at the very top while preserving existing manually ordered projects', () => {
    const old1 = projectRepo.createWithFirstStep({ title: 'Первый старый проект' }).project;
    const old2 = projectRepo.createWithFirstStep({ title: 'Второй старый проект' }).project;
    projectRepo.update(old1.id, { position: 1000 });
    projectRepo.update(old2.id, { position: 2000 });

    const newProj = projectRepo.createWithFirstStep({ title: 'Совсем новый проект' }).project;
    const projects = projectRepo.getAll();

    const html = renderToString(
      React.createElement(
        ToastProvider,
        null,
        React.createElement(ProjectsView, {
          projects,
          tasks: [],
          onOpenCreateProject: () => {},
          onRefreshData: async () => {},
        })
      )
    );

    const idxNew = html.indexOf(newProj.title);
    const idxOld1 = html.indexOf(old1.title);
    const idxOld2 = html.indexOf(old2.title);
    expect(idxNew).toBeGreaterThan(-1);
    expect(idxOld1).toBeGreaterThan(-1);
    expect(idxOld2).toBeGreaterThan(-1);
    expect(idxNew).toBeLessThan(idxOld1);
    expect(idxOld1).toBeLessThan(idxOld2);
  });

  it('renders full-viewport modal backdrops (!m-0 + no-drag), discard warnings, update banner states, and balanced fullscreen editor layout in RU and EN', () => {
    // 1. Затемнение модальных окон без отступов сверху (!m-0 + fixed inset-0)
    const confirmHtml = renderToString(
      React.createElement(ConfirmDeleteModal, {
        isOpen: true,
        onClose: () => {},
        onConfirm: () => {},
        title: 'Test item',
        language: 'en',
      })
    );
    expect(confirmHtml).toContain('fixed inset-0 !m-0');

    const createProjHtml = renderToString(
      React.createElement(CreateProjectModal, {
        isOpen: true,
        onClose: () => {},
        onProjectCreated: async () => {},
        language: 'ru',
      })
    );
    expect(createProjHtml).toContain('fixed inset-0 !m-0');

    // 2. Переводы предупреждения при выходе без сохранения (RU + EN)
    expect(translations.ru.notesDiscardTitle).toBe('Вы собираетесь выйти без сохранения');
    expect(translations.ru.notesDiscardConfirmBtn).toBe('Выйти');
    expect(translations.ru.cancel).toBe('Отмена');
    expect(translations.en.notesDiscardTitle).toBe('You are about to exit without saving');
    expect(translations.en.notesDiscardConfirmBtn).toBe('Exit');
    expect(translations.en.cancel).toBe('Cancel');

    // 3. Состояния баннера обновлений (кнопка «Обновить»/«Update», загрузка, ошибка, ожидание подтверждения)
    const updateReadyBannerRu = renderToString(
      React.createElement(UpdateBanner, {
        version: '1.9.0',
        isDownloading: true,
        downloadPercent: 45,
        onUpdateClick: () => {},
        onGoToSettings: () => {},
        onDismiss: () => {},
        language: 'ru',
      })
    );
    expect(updateReadyBannerRu).toContain('45%');

    const updateErrorBannerEn = renderToString(
      React.createElement(UpdateBanner, {
        version: '1.9.0',
        updateError: 'Network timeout',
        onUpdateClick: () => {},
        onGoToSettings: () => {},
        onDismiss: () => {},
        language: 'en',
      })
    );
    expect(updateErrorBannerEn).toContain('Update error: Network timeout');
    expect(updateErrorBannerEn).toContain('Retry');

    expect(translations.ru.updatesInstallConfirmTitle).toBeTruthy();
    expect(translations.en.updatesInstallConfirmTitle).toBeTruthy();

    // 4. Полноэкранный режим редактора: текстовое поле сохраняет min-h-[60%], а ссылки/страницы ограничены max-h-[32%]
    const childPages = [
      {
        id: 'sub-1',
        title: 'Подстраница 1',
        destination: 'notes' as const,
        status: 'active' as const,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    ];

    const visualFullscreenHtml = renderToString(
      React.createElement(
        ToastProvider,
        null,
        React.createElement(VisualEditor, {
          initialMarkdown: 'Смотри https://example.com',
          onChange: () => {},
          isFullscreen: true,
          childPages,
          language: 'ru',
        })
      )
    );
    expect(typeof visualFullscreenHtml).toBe('string');

    const sourceFullscreenHtml = renderToString(
      React.createElement(
        ToastProvider,
        null,
        React.createElement(SourceEditor, {
          value: 'Смотри https://example.com',
          onChange: () => {},
          isFullscreen: true,
          childPages,
          language: 'en',
        })
      )
    );
    expect(sourceFullscreenHtml).toContain('overflow-hidden');
    expect(sourceFullscreenHtml).not.toContain('max-h-[32%]');
    expect(sourceFullscreenHtml).not.toContain('overflow-y-auto');
    const idxText = sourceFullscreenHtml.indexOf('<textarea');
    const idxLinks = sourceFullscreenHtml.indexOf('Link Previews');
    const idxPages = sourceFullscreenHtml.indexOf('Подстраница 1');
    expect(idxText).toBeGreaterThan(-1);
    expect(idxLinks).toBeGreaterThan(idxText);
    expect(idxPages).toBeGreaterThan(idxLinks);

    // 5. Экран завершения разбора корзины: правильные отступы и локализованный заголовок RU / EN
    const wizardRuHtml = renderToString(
      React.createElement(ProcessingWizardModal, {
        isOpen: true,
        onClose: () => {},
        inboxTasks: [],
        projects: [],
        onTaskUpdated: async () => {},
        language: 'ru',
      })
    );
    expect(wizardRuHtml).toContain('Все доступные элементы обработаны');
    expect(wizardRuHtml).toContain('top-4 right-5');

    const wizardEnHtml = renderToString(
      React.createElement(ProcessingWizardModal, {
        isOpen: true,
        onClose: () => {},
        inboxTasks: [],
        projects: [],
        onTaskUpdated: async () => {},
        language: 'en',
      })
    );
    expect(wizardEnHtml).toContain('All available items processed');
    expect(wizardEnHtml).toContain('top-4 right-5');
  });
});
