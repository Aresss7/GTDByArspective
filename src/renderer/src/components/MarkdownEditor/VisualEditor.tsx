import React, { useState, useEffect, useRef, useImperativeHandle, forwardRef } from 'react';
import { useEditor, EditorContent, ReactNodeViewRenderer, NodeViewWrapper, NodeViewContent } from '@tiptap/react';
import { DragHandle } from '@tiptap/extension-drag-handle-react';
import { GripVertical, FileCode, Copy, Check } from 'lucide-react';
import { Extension, Mark, mergeAttributes } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import StarterKit from '@tiptap/starter-kit';
import CodeBlock from '@tiptap/extension-code-block';
import Underline from '@tiptap/extension-underline';
import Link from '@tiptap/extension-link';
import HardBreak from '@tiptap/extension-hard-break';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import { Markdown } from 'tiptap-markdown';
import { NoteContextMenu } from './NoteContextMenu';
import { LinkModal } from './LinkModal';
import { LinkPreviewCard } from './LinkPreviewCard';
import { ChildPagesBlock } from '../ChildPagesBlock';
import { NoteImageExtension } from './NoteImageExtension';
import { ImageLightboxModal, LightboxImageTarget } from '../ImageLightboxModal';
import { extractLinkUrls } from './urlExtractor';
import {
  collectImageFilesFromDataTransfer,
  formatAttachmentError,
  processImageFilesBatch,
} from '../../utils/noteImageHelpers';
import { processAndSaveImageFile } from '../../utils/imageOptimizer';
import { Task, NoteAttachment } from '@shared/types';
import { Language } from '../../i18n/translations';
import { useToast } from '../ToastNotification';

const CustomLink = Link.extend({
  parseHTML() {
    return [
      {
        tag: 'a[href]',
        getAttrs: (dom) => {
          const href = (dom as HTMLElement).getAttribute('href');
          if (!href) return false;
          if (href.startsWith('page://')) {
            return { href };
          }
          if (
            !this.options.isAllowedUri(href, {
              defaultValidate: (url: string) => true,
              protocols: this.options.protocols,
              defaultProtocol: this.options.defaultProtocol,
            })
          ) {
            return false;
          }
          return null;
        },
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    const href = HTMLAttributes.href || '';
    if (href.startsWith('page://')) {
      return [
        'a',
        {
          ...HTMLAttributes,
          class:
            'page-link-element inline-flex items-center space-x-1 px-2 py-0.5 my-0.5 mx-0.5 rounded-lg bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 font-semibold no-underline cursor-pointer select-none transition-all shadow-xs',
          'data-page-link': 'true',
          'data-page-id': href.replace('page://', ''),
        },
        ['span', { class: 'opacity-70 text-xs mr-0.5' }, '📄'],
        ['span', { class: 'page-link-title' }, 0],
      ];
    }
    return [
      'a',
      {
        ...HTMLAttributes,
        class:
          'text-emerald-600 dark:text-emerald-400 underline underline-offset-2 hover:text-emerald-500 cursor-pointer font-medium transition-colors',
      },
      0,
    ];
  },
});

export const SearchHighlightKey = new PluginKey('searchHighlight');

export const SearchHighlight = Extension.create({
  name: 'searchHighlight',

  addOptions() {
    return {
      searchTerm: '',
      activeIndex: 0,
    };
  },

  addProseMirrorPlugins() {
    const extension = this;

    return [
      new Plugin({
        key: SearchHighlightKey,
        state: {
          init() {
            return DecorationSet.empty;
          },
          apply(tr, oldSet, oldState, newState) {
            const meta = tr.getMeta(SearchHighlightKey);
            const rawTerm = meta?.searchTerm !== undefined ? meta.searchTerm : extension.options.searchTerm;
            const term = rawTerm ? rawTerm.trim().toLowerCase() : '';
            const targetActive = meta?.activeIndex !== undefined ? meta.activeIndex : extension.options.activeIndex;

            if (!term) {
              return DecorationSet.empty;
            }

            const decorations: Decoration[] = [];
            let matchIdx = 0;

            newState.doc.descendants((node, pos) => {
              if (node.isText && node.text) {
                const text = node.text.toLowerCase();
                let index = text.indexOf(term);

                while (index !== -1) {
                  const from = pos + index;
                  const to = from + term.length;
                  const isActive = matchIdx === targetActive;

                  decorations.push(
                    Decoration.inline(from, to, {
                      class: isActive ? 'search-match search-match-active' : 'search-match',
                    })
                  );

                  matchIdx++;
                  index = text.indexOf(term, index + term.length);
                }
              }
            });

            return DecorationSet.create(newState.doc, decorations);
          },
        },
        props: {
          decorations(state) {
            return this.getState(state);
          },
        },
      }),
    ];
  },
});

// Кастомный перенос строки без обратного слэша "\" при сохранении в Markdown
export const CustomHardBreak = HardBreak.extend({
  addStorage() {
    return {
      markdown: {
        serialize(state: any, node: any, parent: any, index: number) {
          for (let i = index + 1; i < parent.childCount; i++) {
            if (parent.child(i).type !== node.type) {
              state.write(state.inTable ? '<br>' : '\n');
              return;
            }
          }
        },
        parse: {
          // Обрабатывается markdown-it с опцией breaks: true
        },
      },
    };
  },
});

export const TextColor = Mark.create({
  name: 'textColor',
  addOptions() {
    return {
      HTMLAttributes: {},
    };
  },
  addAttributes() {
    return {
      color: {
        default: null,
        parseHTML: (element) => element.style.color || element.getAttribute('data-color'),
        renderHTML: (attributes) => {
          if (!attributes.color || attributes.color === 'inherit') {
            return {};
          }
          return {
            style: `color: ${attributes.color} !important;`,
            'data-color': attributes.color,
          };
        },
      },
    };
  },
  parseHTML() {
    return [
      { tag: 'span[style*=color]' },
      { tag: 'span[data-color]' },
      { tag: 'font[color]', getAttrs: (value) => ({ color: value }) },
    ];
  },
  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(this.options.HTMLAttributes, HTMLAttributes), 0];
  },
  addStorage() {
    return {
      markdown: {
        serialize: {
          open(_state: any, mark: any) {
            return `<span style="color: ${mark.attrs.color}">`;
          },
          close: '</span>',
        },
        parse: {},
      },
    };
  },
});

export const TextHighlight = Mark.create({
  name: 'textHighlight',
  addOptions() {
    return {
      HTMLAttributes: {},
    };
  },
  addAttributes() {
    return {
      backgroundColor: {
        default: null,
        parseHTML: (element) => element.style.backgroundColor || element.getAttribute('data-bg-color'),
        renderHTML: (attributes) => {
          if (!attributes.backgroundColor || attributes.backgroundColor === 'transparent') {
            return {};
          }
          return {
            style: `background-color: ${attributes.backgroundColor}; border-radius: 4px; padding: 1px 4px;`,
            'data-bg-color': attributes.backgroundColor,
          };
        },
      },
    };
  },
  parseHTML() {
    return [
      { tag: 'mark' },
      { tag: 'span[style*=background-color]' },
      { tag: 'span[data-bg-color]' },
    ];
  },
  renderHTML({ HTMLAttributes }) {
    return ['mark', mergeAttributes(this.options.HTMLAttributes, HTMLAttributes), 0];
  },
  addStorage() {
    return {
      markdown: {
        serialize: {
          open(_state: any, mark: any) {
            return `<mark style="background-color: ${mark.attrs.backgroundColor}">`;
          },
          close: '</mark>',
        },
        parse: {},
      },
    };
  },
});

// Кастомный компонент блока кода с кнопкой копирования текста без ```
export const CodeBlockComponent: React.FC<any> = ({ node, editor, getPos }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    let textToCopy = '';

    // Если выделена часть текста внутри блока кода — копируем именно эту выделенную часть
    if (editor && !editor.isDestroyed) {
      const { state } = editor;
      const { from, to, empty } = state.selection;
      const nodePos = typeof getPos === 'function' ? getPos() : null;
      const nodeSize = node.nodeSize;

      if (!empty && nodePos !== null && from < nodePos + nodeSize && to > nodePos) {
        const innerFrom = Math.max(from, nodePos + 1);
        const innerTo = Math.min(to, nodePos + nodeSize - 1);
        if (innerTo > innerFrom) {
          textToCopy = state.doc.textBetween(innerFrom, innerTo, '\n');
        }
      }
    }

    // Иначе копируем весь чистый код блока без бэктиков ```
    if (!textToCopy) {
      textToCopy = node.textContent || '';
    }

    if (navigator.clipboard && textToCopy) {
      navigator.clipboard.writeText(textToCopy);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <NodeViewWrapper className="code-block-wrapper relative my-3 rounded-xl bg-zinc-900 border border-zinc-800 overflow-hidden shadow-xs">
      <div className="flex items-center justify-between px-3.5 py-1.5 bg-zinc-950/80 border-b border-zinc-800 text-[11px] text-zinc-400 font-mono select-none">
        <span className="flex items-center space-x-1.5 text-zinc-400 font-medium">
          <FileCode className="w-3.5 h-3.5" />
          <span>{node.attrs.language || 'code'}</span>
        </span>
        <button
          type="button"
          contentEditable={false}
          onClick={handleCopy}
          className="flex items-center space-x-1.5 px-2.5 py-0.5 rounded-md text-xs font-sans font-medium transition-all bg-zinc-800/90 hover:bg-zinc-700 text-zinc-200 hover:text-white border border-zinc-700/60 shadow-2xs cursor-pointer active:scale-95 select-none"
          title="Копировать"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-400" />
              <span className="text-emerald-400 font-semibold">Скопировано</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5 text-zinc-400" />
              <span>Копировать</span>
            </>
          )}
        </button>
      </div>
      <pre className="p-4 font-mono text-[0.82em] text-zinc-100 overflow-x-auto bg-transparent m-0 leading-relaxed">
        <NodeViewContent as={'code' as any} className="font-mono block" />
      </pre>
    </NodeViewWrapper>
  );
};

export const CustomCodeBlock = CodeBlock.extend({
  addNodeView() {
    return ReactNodeViewRenderer(CodeBlockComponent);
  },
  addStorage() {
    return {
      markdown: {
        serialize(state: any, node: any) {
          state.write('```' + (node.attrs.language || '') + '\n');
          state.text(node.textContent, false);
          state.ensureNewLine();
          state.write('```');
          state.closeBlock(node);
        },
        parse: {
          setup(markdownit: any) {
            markdownit.set({ langPrefix: 'language-' });
          },
          updateDOM(element: HTMLElement) {
            element.innerHTML = element.innerHTML.replace(/\n<\/code><\/pre>/g, '</code></pre>');
          },
        },
      },
    };
  },
});

export interface VisualEditorRef {
  getMarkdown: () => string;
  setMarkdown: (md: string) => void;
  focus: () => void;
  undo: () => void;
  redo: () => void;
  insertPageLink: (pageId: string, title: string, pos?: number, range?: { from: number; to: number }) => void;
  insertAttachments: (attachments: NoteAttachment[], pos?: number) => void;
}

interface VisualEditorProps {
  initialMarkdown: string;
  onChange: (markdown: string) => void;
  onSave?: () => void;
  placeholder?: string;
  searchTerm?: string;
  activeMatchIndex?: number;
  isFullscreen?: boolean;
  language?: Language;
  childPages?: Task[];
  onOpenPage?: (pageId: string) => void;
  onRequestCreatePageAtPos?: (pos: number, selectedText?: string, range?: { from: number; to: number }) => void;
  onCreateChildPage?: () => void;
  onPageContextMenu?: (e: React.MouseEvent, page: Task) => void;
  onProcessingImageChange?: (processing: boolean) => void;
}

export const VisualEditor = forwardRef<VisualEditorRef, VisualEditorProps>(({
  initialMarkdown,
  onChange,
  onSave,
  placeholder,
  searchTerm,
  activeMatchIndex,
  isFullscreen = false,
  language,
  childPages,
  onOpenPage,
  onRequestCreatePageAtPos,
  onCreateChildPage,
  onPageContextMenu,
  onProcessingImageChange,
}, ref) => {
  const currentLang = language || (typeof localStorage !== 'undefined' ? (localStorage.getItem('gtd-language') as Language) : 'ru') || 'ru';
  const isEn = currentLang === 'en';
  const { showToast } = useToast();
  const defaultPlaceholder = isEn 
    ? 'Start typing note content... Right-click for formatting.' 
    : 'Начните вводить текст заметки... Для форматирования нажмите правую кнопку мыши.';
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; isOpen: boolean }>({
    x: 0,
    y: 0,
    isOpen: false,
  });
  const [contextMenuPos, setContextMenuPos] = useState<number>(0);
  const [selectedTextContext, setSelectedTextContext] = useState<{
    text?: string;
    range?: { from: number; to: number };
  }>({});

  const [linkModal, setLinkModal] = useState<{ isOpen: boolean; initialUrl: string; initialText: string }>({
    isOpen: false,
    initialUrl: '',
    initialText: '',
  });
  const [lightboxImage, setLightboxImage] = useState<LightboxImageTarget | null>(null);
  const lightboxCallbackRef = useRef<(target: LightboxImageTarget) => void>((target) => {
    setLightboxImage(target);
  });
  lightboxCallbackRef.current = (target) => setLightboxImage(target);

  const [discoveredUrls, setDiscoveredUrls] = useState<string[]>(() => {
    return extractLinkUrls(initialMarkdown);
  });

  const insertSavedAttachmentsIntoEditor = (
    targetEditor: any,
    attachments: NoteAttachment[],
    pos?: number
  ) => {
    if (!targetEditor || targetEditor.isDestroyed || attachments.length === 0) return;
    const nodes = attachments.map((att) => ({
      type: 'noteImage',
      attrs: {
        attachmentId: att.id,
        sha256: att.sha256,
        width: null,
        aspectRatio: att.aspect_ratio || null,
        alt: 'image',
      },
    }));

    if (typeof pos === 'number') {
      const safePos = Math.max(0, Math.min(pos, targetEditor.state.doc.content.size));
      targetEditor.chain().focus().insertContentAt(safePos, nodes).run();
    } else {
      targetEditor.chain().focus().insertContent(nodes).run();
    }
  };

  const editorInstanceRef = useRef<any>(null);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        hardBreak: false,
        heading: {
          levels: [1, 2, 3],
        },
        codeBlock: false,
        blockquote: {
          HTMLAttributes: {
            class: 'border-l-4 border-emerald-500 pl-4 py-1 italic text-zinc-600 dark:text-zinc-300 my-2',
          },
        },
        bulletList: {
          HTMLAttributes: {
            class: 'list-disc pl-5 my-2 space-y-1',
          },
        },
        orderedList: {
          HTMLAttributes: {
            class: 'list-decimal pl-5 my-2 space-y-1',
          },
        },
        horizontalRule: {
          HTMLAttributes: {
            class: 'my-4 border-t border-zinc-200 dark:border-zinc-800',
          },
        },
        dropcursor: {
          width: 2,
          class: 'gtd-dropcursor',
        },
      }),
      CustomCodeBlock,
      CustomHardBreak,
      NoteImageExtension.configure({
        language: currentLang,
        onOpenLightbox: (target) => lightboxCallbackRef.current(target),
      }),
      Underline,
      TextColor,
      TextHighlight,
      TaskList.configure({
        HTMLAttributes: {
          class: 'task-list',
        },
      }),
      TaskItem.configure({
        nested: true,
        HTMLAttributes: {
          class: 'task-item',
        },
      }),
      CustomLink.configure({
        openOnClick: false,
        protocols: ['page', 'http', 'https', 'ftp', 'mailto'],
        isAllowedUri: (url: string, ctx: any) => {
          if (typeof url === 'string' && url.startsWith('page://')) return true;
          return ctx?.defaultValidate ? ctx.defaultValidate(url) : true;
        },
        HTMLAttributes: {
          class: 'text-emerald-600 dark:text-emerald-400 underline underline-offset-2 hover:text-emerald-500 cursor-pointer font-medium transition-colors',
        },
      }),
      Markdown.configure({
        html: true,
        breaks: true,
        transformPastedText: true,
        transformCopiedText: true,
      }),
      SearchHighlight,
    ],
    content: initialMarkdown,
    editorProps: {
      attributes: {
        class: 'prose dark:prose-invert max-w-none focus:outline-none min-h-[460px] p-5 pr-14 leading-relaxed text-zinc-900 dark:text-zinc-100',
      },
      clipboardTextSerializer: (slice: any, view: any): string => {
        const { state } = view;
        const { selection } = state;
        const { from, to, empty, $from, $to } = selection;

        // 1. Если выделение (включая частичное) находится внутри блока кода — копируем именно выделенный текст без ```
        if (!empty && $from.parent.type.name === 'codeBlock' && $to.parent.type.name === 'codeBlock') {
          return state.doc.textBetween(from, to, '\n');
        }

        // 2. Если скопирован узел codeBlock (NodeSelection) или фрагмент содержит исключительно codeBlock:
        if (slice.content.childCount === 1 && slice.content.firstChild?.type.name === 'codeBlock') {
          return slice.content.firstChild.textContent;
        }

        // 3. Для остального контента: используем стандартную Markdown-сериализацию
        const serializer = (view as any)?.editor?.storage?.markdown?.serializer;
        if (serializer) {
          return serializer.serialize(slice.content);
        }
        return slice.content.textBetween ? slice.content.textBetween(0, slice.content.size, '\n') : '';
      },
      handleKeyDown: (view, event) => {
        // Ctrl+S / Cmd+S or Ctrl+Enter / Cmd+Enter: сохранение заметки
        if ((event.ctrlKey || event.metaKey) && (
          event.key === 's' || event.key === 'S' || event.key === 'ы' || event.key === 'Ы' ||
          event.key === 'Enter' || event.code === 'Enter' || event.code === 'NumpadEnter'
        )) {
          event.preventDefault();
          event.stopPropagation();
          onSave?.();
          return true;
        }

        // Ctrl+Shift+H: применить последний использованный цвет
        if ((event.ctrlKey || event.metaKey) && event.shiftKey && (event.key === 'h' || event.key === 'H' || event.key === 'р' || event.key === 'Р')) {
          event.preventDefault();
          try {
            const raw = localStorage.getItem('gtd-note-last-color');
            if (raw) {
              const lastUsed = JSON.parse(raw);
              if (lastUsed.type === 'text') {
                if (lastUsed.option.color === 'inherit') {
                  editor?.chain().focus().unsetMark('textColor').run();
                } else {
                  editor?.chain().focus().setMark('textColor', { color: lastUsed.option.color }).run();
                }
              } else {
                if (lastUsed.option.bgColor === 'transparent') {
                  editor?.chain().focus().unsetMark('textHighlight').run();
                } else {
                  editor?.chain().focus().setMark('textHighlight', { backgroundColor: lastUsed.option.bgColor }).run();
                }
              }
            }
          } catch {}
          return true;
        }

        return false;
      },
      handleDrop: (view, event, _slice, moved) => {
        if (moved) return false;
        const { imageFiles, hasAnyFiles } = collectImageFilesFromDataTransfer(event.dataTransfer);
        if (!hasAnyFiles) return false;

        event.preventDefault();
        if (imageFiles.length === 0) {
          showToast(formatAttachmentError(new Error('UNSUPPORTED_IMAGE_FORMAT'), currentLang), 'error');
          return true;
        }

        const coords = view.posAtCoords({ left: event.clientX, top: event.clientY });
        const dropPos = coords ? coords.pos : undefined;

        (async () => {
          onProcessingImageChange?.(true);
          try {
            const { saved, errors } = await processImageFilesBatch(imageFiles, currentLang);
            if (saved.length > 0) {
              insertSavedAttachmentsIntoEditor(editorInstanceRef.current, saved, dropPos);
            }
            if (errors.length > 0) {
              showToast(errors[0], 'error');
            }
          } finally {
            onProcessingImageChange?.(false);
          }
        })();
        return true;
      },
      handlePaste: (_view, event) => {
        const dt = event.clipboardData;
        if (!dt) return false;
        const { imageFiles } = collectImageFilesFromDataTransfer(dt);
        const plainText = dt.getData('text/plain') || '';
        const hasFilesType = Boolean(dt.types && Array.from(dt.types).includes('Files'));

        if (imageFiles.length > 0 && !plainText.trim()) {
          event.preventDefault();
          (async () => {
            onProcessingImageChange?.(true);
            try {
              const { saved, errors } = await processImageFilesBatch(imageFiles, currentLang);
              if (saved.length > 0) {
                insertSavedAttachmentsIntoEditor(editorInstanceRef.current, saved);
              }
              if (errors.length > 0) {
                showToast(errors[0], 'error');
              }
            } finally {
              onProcessingImageChange?.(false);
            }
          })();
          return true;
        }

        // Ctrl+V после копирования файла изображения в Проводнике Windows
        if (imageFiles.length === 0 && !plainText.trim() && hasFilesType && window.gtdApi?.readClipboardImage) {
          event.preventDefault();
          (async () => {
            onProcessingImageChange?.(true);
            try {
              const clipFile = await window.gtdApi.readClipboardImage!();
              if (!clipFile) {
                showToast(formatAttachmentError(new Error('UNSUPPORTED_IMAGE_FORMAT'), currentLang), 'error');
                return;
              }
              const res = await processAndSaveImageFile(clipFile);
              insertSavedAttachmentsIntoEditor(editorInstanceRef.current, [res.attachment]);
            } catch (err) {
              showToast(formatAttachmentError(err, currentLang), 'error');
            } finally {
              onProcessingImageChange?.(false);
            }
          })();
          return true;
        }

        return false;
      },
      handleDOMEvents: {
        contextmenu: (view, event) => {
          event.preventDefault();
          const target = event.target as HTMLElement;
          const pageLink = target.closest('a[href^="page://"]');
          if (pageLink) {
            event.stopPropagation();
            const href = pageLink.getAttribute('href') || '';
            const pageId = href.replace('page://', '');
            const child = childPages?.find((c) => c.id === pageId) || ({
              id: pageId,
              title: pageLink.textContent?.replace('📄', '').trim() || '',
            } as Task);
            if (onPageContextMenu) {
              onPageContextMenu(event as any, child);
              return true;
            }
          }
          const { from, to, empty } = view.state.selection;
          let selText = '';
          let selRange: { from: number; to: number } | undefined = undefined;
          if (!empty && to > from) {
            selText = view.state.doc.textBetween(from, to, ' ').trim();
            if (selText) {
              selRange = { from, to };
            }
          }

          const coords = { left: event.clientX, top: event.clientY };
          const hit = view.posAtCoords(coords);
          const clickPos = hit ? hit.pos : from;
          setContextMenuPos(clickPos);
          setSelectedTextContext({ text: selText, range: selRange });
          setContextMenu({
            x: event.clientX,
            y: event.clientY,
            isOpen: true,
          });
          return true;
        },
      },
      handleClick: (view, pos, event) => {
        if (event.button !== 0) return false;
        const target = event.target as HTMLElement;
        const pageLink = target.closest('a[href^="page://"]');
        if (pageLink) {
          event.preventDefault();
          event.stopPropagation();
          const href = pageLink.getAttribute('href') || '';
          const pageId = href.replace('page://', '');
          onOpenPage?.(pageId);
          return true;
        }

        // Ctrl+Click opens link in default external browser
        // Normal click can also open external link safely
        const link = target.closest('a');
        if (link) {
          event.preventDefault();
          const href = link.getAttribute('href');
          if (href) {
            if (event.ctrlKey || event.metaKey) {
              // Edit link on Ctrl+Click
              setLinkModal({
                isOpen: true,
                initialUrl: href,
                initialText: link.textContent || '',
              });
            } else {
              // Open in default browser
              if (window.gtdApi?.openExternalUrl) {
                window.gtdApi.openExternalUrl(href);
              } else {
                window.open(href, '_blank');
              }
            }
          }
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor }) => {
      // @ts-ignore
      const md = editor.storage.markdown?.getMarkdown() ?? '';
      onChange(md);
      const fresh = extractLinkUrls(md, editor);
      setDiscoveredUrls((prev) => (prev.length === fresh.length && prev.every((u, i) => u === fresh[i]) ? prev : fresh));
    },
  });

  editorInstanceRef.current = editor;

  // Синхронизация списка ссылок при изменении входного markdown или загрузке редактора
  useEffect(() => {
    setDiscoveredUrls((prev) => {
      const fresh = extractLinkUrls(initialMarkdown, editor);
      return prev.length === fresh.length && prev.every((u, i) => u === fresh[i]) ? prev : fresh;
    });
  }, [initialMarkdown, editor]);

  // Синхронизация содержимого редактора при смене заметки
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    // @ts-ignore
    const currentMd = editor.storage.markdown?.getMarkdown() ?? '';
    if (initialMarkdown !== currentMd) {
      editor.commands.setContent(initialMarkdown);
    }
  }, [initialMarkdown, editor]);

  // Обновление подсветки поиска и скролл к активному совпадению
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;

    editor.extensionManager.extensions.forEach((ext: any) => {
      if (ext.name === 'searchHighlight') {
        ext.options.searchTerm = searchTerm || '';
        ext.options.activeIndex = activeMatchIndex || 0;
      }
    });

    const { tr } = editor.state;
    editor.view.dispatch(tr.setMeta(SearchHighlightKey, {
      searchTerm: searchTerm || '',
      activeIndex: activeMatchIndex || 0,
    }));

    if (searchTerm?.trim()) {
      setTimeout(() => {
        const activeEl = editor.view.dom.querySelector('.search-match-active');
        if (activeEl) {
          activeEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 40);
    }
  }, [searchTerm, activeMatchIndex, editor]);

  useImperativeHandle(ref, () => ({
    getMarkdown: () => {
      // @ts-ignore
      return editor?.storage.markdown?.getMarkdown() ?? '';
    },
    setMarkdown: (md: string) => {
      editor?.commands.setContent(md);
      setDiscoveredUrls(extractLinkUrls(md, editor));
    },
    focus: () => {
      editor?.commands.focus();
    },
    undo: () => {
      editor?.chain().focus().undo().run();
    },
    redo: () => {
      editor?.chain().focus().redo().run();
    },
    insertPageLink: (pageId: string, title: string, pos?: number, range?: { from: number; to: number }) => {
      if (!editor) return;
      const cleanTitle = title.replace(/^📄\s*/, '').trim() || (isEn ? 'Page' : 'Страница');
      const content = [
        {
          type: 'text',
          text: cleanTitle,
          marks: [{ type: 'link', attrs: { href: `page://${pageId}` } }],
        },
        {
          type: 'text',
          text: ' ',
        },
      ];
      if (range && range.to > range.from) {
        editor.chain()
          .focus()
          .deleteRange({ from: range.from, to: range.to })
          .insertContentAt(range.from, content)
          .run();
      } else if (typeof pos === 'number') {
        const safePos = Math.max(0, Math.min(pos, editor.state.doc.content.size));
        editor.chain().focus().insertContentAt(safePos, content).run();
      } else {
        editor.chain().focus().insertContent(content).run();
      }
      // @ts-ignore
      const md = editor.storage.markdown?.getMarkdown() ?? '';
      onChange(md);
    },
    insertAttachments: (attachments: NoteAttachment[], pos?: number) => {
      insertSavedAttachmentsIntoEditor(editor, attachments, pos);
    },
  }));

  if (!editor) {
    return null;
  }

  // Right-click context menu handler
  const handleContextMenu = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest('a[href^="page://"]') || target.closest('.ProseMirror')) {
      return;
    }
    e.preventDefault();
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      isOpen: true,
    });
  };

  const handleOpenLinkModal = () => {
    const isLink = editor.isActive('link');
    const previousUrl = editor.getAttributes('link').href || '';
    const { from, to } = editor.state.selection;
    const selectedText = editor.state.doc.textBetween(from, to, ' ');

    setLinkModal({
      isOpen: true,
      initialUrl: previousUrl,
      initialText: selectedText || '',
    });
  };

  const handleSaveLink = (url: string, text: string) => {
    if (editor.state.selection.empty && text) {
      editor.chain().focus().insertContent(`<a href="${url}">${text}</a>`).run();
    } else {
      editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
    }
  };

  const handleRemoveLink = () => {
    editor.chain().focus().unsetLink().run();
  };

  // Копирование чистого текста текущего активного блока кода (без ```)
  const handleCopyActiveCodeBlock = () => {
    if (!editor) return;
    const { state } = editor;
    const { from, to, empty, $from, $to } = state.selection;
    let codeText: string | null = null;

    // Если есть непустое выделение внутри блока кода — копируем именно выделенную часть
    if (!empty && $from.parent.type.name === 'codeBlock' && $to.parent.type.name === 'codeBlock') {
      codeText = state.doc.textBetween(from, to, '\n');
    } else {
      // Иначе копируем весь активный блок кода целиком
      state.doc.nodesBetween(from, to, (node: any) => {
        if (node.type.name === 'codeBlock') {
          codeText = node.textContent;
          return false;
        }
      });
      if (codeText === null) {
        for (let d = $from.depth; d > 0; d--) {
          if ($from.node(d).type.name === 'codeBlock') {
            codeText = $from.node(d).textContent;
            break;
          }
        }
      }
    }

    if (codeText !== null && navigator.clipboard) {
      navigator.clipboard.writeText(codeText);
      showToast(isEn ? 'Copied' : 'Скопировано', 'success');
    }
  };

  return (
    <div className="relative w-full">
      <div 
        onContextMenu={handleContextMenu}
        className="relative w-full rounded-2xl bg-zinc-50 dark:bg-[#191919] border border-zinc-200 dark:border-zinc-800 transition-colors focus-within:border-zinc-400 dark:focus-within:border-zinc-600"
      >
        <DragHandle editor={editor} className="gtd-drag-handle">
          <div
            className="flex items-center justify-center w-4 h-6 rounded-md text-zinc-400 hover:text-zinc-700 dark:text-zinc-500 dark:hover:text-zinc-200 hover:bg-zinc-200/70 dark:hover:bg-zinc-700/60 cursor-grab active:cursor-grabbing transition-colors select-none"
            title={isEn ? 'Drag to move block' : 'Перетащите, чтобы переместить блок'}
          >
            <GripVertical className="w-3.5 h-3.5" />
          </div>
        </DragHandle>
        <EditorContent editor={editor} />
      </div>

      {/* Embedded Link Previews for discovered links */}
      {discoveredUrls.length > 0 && (
        <div className="mt-4 pt-4 border-t border-zinc-200 dark:border-zinc-800 space-y-2">
          <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
            {isEn ? `Link Previews (${discoveredUrls.length})` : `Предпросмотр ссылок (${discoveredUrls.length})`}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {discoveredUrls.map((url) => (
              <LinkPreviewCard
                key={url}
                url={url}
              />
            ))}
          </div>
        </div>
      )}

      {/* Child Pages Block directly below discoveredUrls link previews */}
      {childPages && childPages.length > 0 && (
        <ChildPagesBlock
          pages={childPages}
          onOpenPage={(id) => onOpenPage?.(id)}
          onCreatePage={() => onCreateChildPage?.()}
          onPageContextMenu={(e, p) => onPageContextMenu?.(e, p)}
          language={language}
        />
      )}

      {/* Right-click Context Menu */}
      <NoteContextMenu
        x={contextMenu.x}
        y={contextMenu.y}
        isOpen={contextMenu.isOpen}
        onClose={() => setContextMenu((prev) => ({ ...prev, isOpen: false }))}
        isVisualMode={true}
        hasSelection={!editor.state.selection.empty}
        isLinkSelected={editor.isActive('link')}
        activeFormats={{
          bold: editor.isActive('bold'),
          italic: editor.isActive('italic'),
          strike: editor.isActive('strike'),
          underline: editor.isActive('underline'),
          code: editor.isActive('code'),
          h1: editor.isActive('heading', { level: 1 }),
          h2: editor.isActive('heading', { level: 2 }),
          h3: editor.isActive('heading', { level: 3 }),
          paragraph: editor.isActive('paragraph'),
          blockquote: editor.isActive('blockquote'),
          codeBlock: editor.isActive('codeBlock'),
          bulletList: editor.isActive('bulletList'),
          orderedList: editor.isActive('orderedList'),
          taskList: editor.isActive('taskList'),
        }}
        onToggleBold={() => editor.chain().focus().toggleBold().run()}
        onToggleItalic={() => editor.chain().focus().toggleItalic().run()}
        onToggleStrike={() => editor.chain().focus().toggleStrike().run()}
        onToggleUnderline={() => editor.chain().focus().toggleUnderline().run()}
        onToggleCode={() => editor.chain().focus().toggleCode().run()}
        onSetHeading={(level) => editor.chain().focus().toggleHeading({ level }).run()}
        onSetParagraph={() => editor.chain().focus().setParagraph().run()}
        onToggleBlockquote={() => editor.chain().focus().toggleBlockquote().run()}
        onToggleCodeBlock={() => editor.chain().focus().toggleCodeBlock().run()}
        onCopyCodeBlock={handleCopyActiveCodeBlock}
        onToggleBulletList={() => editor.chain().focus().toggleBulletList().run()}
        onToggleOrderedList={() => editor.chain().focus().toggleOrderedList().run()}
        onToggleTaskList={() => editor.chain().focus().toggleTaskList().run()}
        onInsertHorizontalRule={() => editor.chain().focus().setHorizontalRule().run()}
        onInsertOrEditLink={handleOpenLinkModal}
        onRemoveLink={handleRemoveLink}
        onNewPageHere={
          onRequestCreatePageAtPos
            ? () => {
                onRequestCreatePageAtPos(
                  contextMenuPos,
                  selectedTextContext.text,
                  selectedTextContext.range
                );
              }
            : undefined
        }
        onUndo={() => editor.chain().focus().undo().run()}
        onRedo={() => editor.chain().focus().redo().run()}
        onSelectTextColor={(color) => {
          if (!editor) return;
          if (!color || color === 'inherit') {
            editor.chain().focus().unsetMark('textColor').run();
          } else {
            editor.chain().focus().setMark('textColor', { color }).run();
          }
        }}
        onSelectBgColor={(bgColor) => {
          if (!editor) return;
          if (!bgColor || bgColor === 'transparent') {
            editor.chain().focus().unsetMark('textHighlight').run();
          } else {
            editor.chain().focus().setMark('textHighlight', { backgroundColor: bgColor }).run();
          }
        }}
        activeTextColor={editor ? (editor.getAttributes('textColor')?.color || null) : null}
        activeBgColor={editor ? (editor.getAttributes('textHighlight')?.backgroundColor || null) : null}
        language={language}
      />

      {/* Link Modal */}
      <LinkModal
        isOpen={linkModal.isOpen}
        initialUrl={linkModal.initialUrl}
        initialText={linkModal.initialText}
        onClose={() => setLinkModal((prev) => ({ ...prev, isOpen: false }))}
        onSave={handleSaveLink}
        onRemove={editor.isActive('link') ? handleRemoveLink : undefined}
        language={language}
      />

      <ImageLightboxModal
        image={lightboxImage}
        onClose={() => setLightboxImage(null)}
        language={currentLang}
      />
    </div>
  );
});

VisualEditor.displayName = 'VisualEditor';
