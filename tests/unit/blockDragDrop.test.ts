import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { getSchema } from '@tiptap/core';
import { EditorState, NodeSelection } from '@tiptap/pm/state';
import StarterKit from '@tiptap/starter-kit';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import { Markdown } from 'tiptap-markdown';
import { VisualEditor } from '../../src/renderer/src/components/MarkdownEditor/VisualEditor';

function createTestEditorContext() {
  const starterKit = StarterKit.configure({
    hardBreak: false,
    heading: { levels: [1, 2, 3] },
    dropcursor: { color: '#10b981', width: 2 },
  });
  const starterKitChildren = (starterKit.config as any).addExtensions.call({
    options: starterKit.options,
  });
  const mdExt = Markdown.configure({
    html: false,
    breaks: true,
    transformPastedText: true,
    transformCopiedText: true,
  });
  const extensions = [
    ...starterKitChildren,
    TaskList,
    TaskItem.configure({ nested: true }),
    mdExt,
  ];
  const schema = getSchema(extensions);
  const editorMock: any = {
    schema,
    storage: {},
    options: { content: '' },
    extensionManager: { extensions },
  };
  const prevWindow = (global as any).window;
  (global as any).window = {
    DOMParser: class {
      parseFromString() {
        return {
          body: {
            firstChild: null,
            childNodes: [],
            innerHTML: '',
            querySelectorAll: () => [],
            querySelector: () => null,
          },
        };
      }
    },
  };
  try {
    (mdExt.config as any).onBeforeCreate.call({
      name: 'markdown',
      options: mdExt.options,
      schema,
      editor: editorMock,
      storage: {},
    });
  } finally {
    (global as any).window = prevWindow;
  }
  const serializer = editorMock.storage.markdown.serializer;
  return { schema, serializer };
}

/**
 * Simulates ProseMirror block drag-and-drop: selects top-level block `fromIndex`
 * via NodeSelection and moves its slice to the position of top-level block `toIndex`.
 */
function moveTopLevelBlock(state: EditorState, fromIndex: number, toIndex: number): EditorState {
  const doc = state.doc;
  const childCount = doc.childCount;
  expect(fromIndex).toBeGreaterThanOrEqual(0);
  expect(fromIndex).toBeLessThan(childCount);
  expect(toIndex).toBeGreaterThanOrEqual(0);
  expect(toIndex).toBeLessThanOrEqual(childCount);

  let fromPos = 0;
  for (let i = 0; i < fromIndex; i++) {
    fromPos += doc.child(i).nodeSize;
  }
  const nodeToMove = doc.child(fromIndex);

  let targetPos = 0;
  for (let i = 0; i < toIndex; i++) {
    targetPos += doc.child(i).nodeSize;
  }

  const selection = NodeSelection.create(doc, fromPos);
  const slice = selection.content();
  let tr = state.tr.delete(fromPos, fromPos + nodeToMove.nodeSize);
  const mappedTarget = tr.mapping.map(targetPos);
  tr = tr.insert(mappedTarget, slice.content);
  return state.apply(tr);
}

describe('Block Drag & Drop & Markdown Preservation', () => {
  it('should render VisualEditor with DragHandle without throwing', () => {
    const html = renderToString(
      React.createElement(VisualEditor, {
        initialMarkdown: '# Heading\n\nParagraph',
        onChange: () => {},
        language: 'ru',
      })
    );
    expect(typeof html).toBe('string');
  });

  it('should move paragraph, heading, blockquote, and nested lists/checklists while preserving Markdown structure', () => {
    const { schema, serializer } = createTestEditorContext();
    const { doc, heading, paragraph, blockquote, bulletList, listItem, taskList, taskItem } = schema.nodes;
    const boldMark = schema.marks.bold.create();

    const initialDoc = doc.create(null, [
      heading.create({ level: 1 }, schema.text('Заголовок 1')),
      paragraph.create(null, [
        schema.text('Обычный абзац с '),
        schema.text('жирным', [boldMark]),
        schema.text(' текстом'),
      ]),
      blockquote.create(null, [paragraph.create(null, schema.text('Цитата для проверки'))]),
      bulletList.create(null, [
        listItem.create(null, [paragraph.create(null, schema.text('Пункт 1'))]),
        listItem.create(null, [
          paragraph.create(null, schema.text('Пункт 2')),
          bulletList.create(null, [
            listItem.create(null, [paragraph.create(null, schema.text('Вложенный подпункт'))]),
          ]),
        ]),
      ]),
      taskList.create(null, [
        taskItem.create({ checked: false }, [
          paragraph.create(null, schema.text('Задача верхнего уровня')),
          taskList.create(null, [
            taskItem.create({ checked: true }, [
              paragraph.create(null, schema.text('Вложенная выполненная подзадача')),
            ]),
            taskItem.create({ checked: false }, [
              paragraph.create(null, schema.text('Вложенная активная подзадача')),
            ]),
          ]),
        ]),
      ]),
    ]);

    const s0 = EditorState.create({ doc: initialDoc, schema });
    const mdBefore = serializer.serialize(s0.doc);
    expect(mdBefore).toContain('# Заголовок 1');
    expect(mdBefore).toContain('**жирным**');
    expect(mdBefore).toContain('> Цитата для проверки');
    expect(mdBefore).toContain('- [ ] Задача верхнего уровня');
    expect(mdBefore).toContain('  - [x] Вложенная выполненная подзадача');

    // 1. Перемещаем последний блок (вложенный чек-лист, index 4) в самое начало (index 0)
    const s1 = moveTopLevelBlock(s0, 4, 0);
    expect(s1.doc.child(0).type.name).toBe('taskList');
    expect(s1.doc.child(1).type.name).toBe('heading');

    // 2. Перемещаем цитату (теперь index 3) через несколько блоков перед заголовком (index 1)
    const s2 = moveTopLevelBlock(s1, 3, 1);
    expect(s2.doc.child(0).type.name).toBe('taskList');
    expect(s2.doc.child(1).type.name).toBe('blockquote');
    expect(s2.doc.child(2).type.name).toBe('heading');

    // 3. Перемещаем заголовок (index 2) в конец (index 5)
    const s3 = moveTopLevelBlock(s2, 2, 5);
    expect(s3.doc.child(0).type.name).toBe('taskList');
    expect(s3.doc.child(1).type.name).toBe('blockquote');
    expect(s3.doc.child(2).type.name).toBe('paragraph');
    expect(s3.doc.child(3).type.name).toBe('bulletList');
    expect(s3.doc.child(4).type.name).toBe('heading');

    // Сериализуем в Markdown (сохранение заметки)
    const savedMd = serializer.serialize(s3.doc);

    // Проверяем фактическую структуру Markdown после перемещения
    const idxTask = savedMd.indexOf('- [ ] Задача верхнего уровня');
    const idxNestedDone = savedMd.indexOf('- [x] Вложенная выполненная подзадача');
    const idxNestedTodo = savedMd.indexOf('- [ ] Вложенная активная подзадача');
    const idxQuote = savedMd.indexOf('> Цитата для проверки');
    const idxPara = savedMd.indexOf('Обычный абзац с **жирным** текстом');
    const idxBullet = savedMd.indexOf('- Пункт 1');
    const idxNestedBullet = savedMd.indexOf('  - Вложенный подпункт');
    const idxHeading = savedMd.indexOf('# Заголовок 1');

    expect(idxTask).toBeGreaterThanOrEqual(0);
    expect(idxNestedDone).toBeGreaterThan(idxTask);
    expect(idxNestedTodo).toBeGreaterThan(idxNestedDone);
    expect(idxQuote).toBeGreaterThan(idxNestedTodo);
    expect(idxPara).toBeGreaterThan(idxQuote);
    expect(idxBullet).toBeGreaterThan(idxPara);
    expect(idxNestedBullet).toBeGreaterThan(idxBullet);
    expect(idxHeading).toBeGreaterThan(idxNestedBullet);

    // Проверяем, что вложенный taskList сохранил структуру узлов в ProseMirror
    const topTaskItem = s3.doc.child(0).child(0);
    expect(topTaskItem.type.name).toBe('taskItem');
    expect(topTaskItem.childCount).toBe(2); // paragraph + nested taskList
    expect(topTaskItem.child(1).type.name).toBe('taskList');
    expect(topTaskItem.child(1).childCount).toBe(2);
  });

  it('should preserve inline page links and ordered lists when moving blocks', () => {
    const { schema, serializer } = createTestEditorContext();
    const { doc, orderedList, listItem, paragraph } = schema.nodes;
    const linkMark = schema.marks.link.create({ href: 'page://task_123' });

    const initialDoc = doc.create(null, [
      orderedList.create(null, [
        listItem.create(null, [paragraph.create(null, schema.text('Первый шаг'))]),
        listItem.create(null, [paragraph.create(null, schema.text('Второй шаг'))]),
      ]),
      paragraph.create(null, [
        schema.text('Ссылка на '),
        schema.text('Подстраницу', [linkMark]),
      ]),
    ]);

    const s0 = EditorState.create({ doc: initialDoc, schema });
    expect(s0.doc.childCount).toBe(2);
    expect(s0.doc.child(0).type.name).toBe('orderedList');
    expect(s0.doc.child(1).type.name).toBe('paragraph');

    // Перемещаем абзац со ссылкой перед нумерованным списком
    const s1 = moveTopLevelBlock(s0, 1, 0);
    const savedMd = serializer.serialize(s1.doc);

    expect(savedMd.indexOf('[Подстраницу](page://task_123)')).toBeLessThan(
      savedMd.indexOf('1. Первый шаг')
    );
    expect(savedMd).toContain('2. Второй шаг');
  });

  it('should format code blocks with pure text content and allow copying without backticks', () => {
    const { schema, serializer } = createTestEditorContext();
    const { doc, codeBlock, paragraph } = schema.nodes;

    const rawCode = 'function hello() {\n  return "world";\n}';
    const initialDoc = doc.create(null, [
      paragraph.create(null, [schema.text('Пример кода:')]),
      codeBlock.create({ language: 'javascript' }, [schema.text(rawCode)]),
    ]);

    const s0 = EditorState.create({ doc: initialDoc, schema });
    expect(s0.doc.childCount).toBe(2);
    expect(s0.doc.child(1).type.name).toBe('codeBlock');

    // Проверяем, что текстовое содержимое узла codeBlock чистое и не содержит ```
    const codeNode = s0.doc.child(1);
    expect(codeNode.textContent).toBe(rawCode);
    expect(codeNode.textContent).not.toContain('```');

    // При сериализации в Markdown оборачивается в ```
    const serialized = serializer.serialize(s0.doc);
    expect(serialized).toContain('```');
    expect(serialized).toContain(rawCode);

    // Тестируем копирование выделенной части блока кода
    // Выделяем только строку 'return "world";'
    const codeStartPos = initialDoc.child(0).nodeSize + 1; // начало содержимого codeBlock
    const returnStart = codeStartPos + 'function hello() {\n  '.length;
    const returnEnd = returnStart + 'return "world";'.length;

    const extractedPart = s0.doc.textBetween(returnStart, returnEnd, '\n');
    expect(extractedPart).toBe('return "world";');
    expect(extractedPart).not.toContain('```');
  });
});
