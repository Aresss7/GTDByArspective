import React, { useEffect, useRef, useState } from 'react';
import { Node, mergeAttributes } from '@tiptap/core';
import { ReactNodeViewRenderer, NodeViewWrapper, NodeViewProps } from '@tiptap/react';
import { Maximize2, Trash2, ImageOff, RefreshCw } from 'lucide-react';
import {
  AttachmentMetadataRecord,
  ensureAttachmentMetadata,
  getAttachmentMediaUrl,
} from '../../utils/imageCache';
import { Language } from '../../i18n/translations';
import { LightboxImageTarget } from '../ImageLightboxModal';

const THUMB_UPGRADE_WIDTH_THRESHOLD = 340;
const MIN_DISPLAY_WIDTH = 120;

export interface NoteImageExtensionOptions {
  language?: Language;
  onOpenLightbox?: (target: LightboxImageTarget) => void;
}

function escapeAttr(val: string): string {
  return String(val || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function extractShaFromAttachmentId(attachmentId: string): string {
  const m = String(attachmentId || '').match(/^att_([a-f0-9]{64})$/i);
  return m ? m[1].toLowerCase() : '';
}

const NoteImageNodeView: React.FC<NodeViewProps> = ({
  node,
  selected,
  updateAttributes,
  deleteNode,
  extension,
  editor,
}) => {
  const options = (extension.options || {}) as NoteImageExtensionOptions;
  const language: Language =
    options.language ||
    (typeof localStorage !== 'undefined' ? (localStorage.getItem('gtd-language') as Language) : 'ru') ||
    'ru';
  const isEn = language === 'en';

  const attachmentId: string = node.attrs.attachmentId || '';
  const initialSha: string = (node.attrs.sha256 || extractShaFromAttachmentId(attachmentId) || '').toLowerCase();
  const savedWidth: number | null =
    typeof node.attrs.width === 'number' && node.attrs.width > 0 ? node.attrs.width : null;
  const savedAspect: number | null =
    typeof node.attrs.aspectRatio === 'number' && node.attrs.aspectRatio > 0
      ? node.attrs.aspectRatio
      : null;

  const wrapperRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);

  const [isNearViewport, setIsNearViewport] = useState(false);
  const [meta, setMeta] = useState<AttachmentMetadataRecord | null>(null);
  const [metaLoaded, setMetaLoaded] = useState(false);
  const [thumbFailed, setThumbFailed] = useState(false);
  const [fullFailed, setFullFailed] = useState(false);
  const [activeVariant, setActiveVariant] = useState<'thumb' | 'full'>('thumb');
  const [dragWidth, setDragWidth] = useState<number | null>(null);

  const effectiveSha = (meta?.sha256 || initialSha || '').toLowerCase();
  const effectiveAspect = meta?.aspect_ratio || savedAspect || 1.5;

  // Ленивая подгрузка: начинаем загрузку только когда узел рядом с областью видимости
  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setIsNearViewport(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setIsNearViewport(true);
            observer.disconnect();
            break;
          }
        }
      },
      { rootMargin: '220px' }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [attachmentId]);

  // Загружаем метаданные при появлении в зоне видимости и обновляем при событиях синхронизации/кэша
  useEffect(() => {
    if (!isNearViewport || !attachmentId) return;
    let cancelled = false;

    const loadMeta = async (force: boolean = false) => {
      const rec = await ensureAttachmentMetadata(attachmentId, force);
      if (cancelled) return;
      setMeta(rec);
      setMetaLoaded(true);
      if (rec?.hasFile) {
        setThumbFailed(false);
        setFullFailed(false);
      }
      // Если в атрибутах узла ещё не зафиксировано aspectRatio или sha256, мягко не мутируем undo-стек без нужды
    };

    loadMeta(false);

    const handleRefresh = () => {
      loadMeta(true);
    };
    window.addEventListener('gtd-attachments-refreshed', handleRefresh);

    const unsubscribeDataChanged =
      window.gtdApi?.onDataChanged?.(() => {
        loadMeta(true);
      }) || undefined;

    return () => {
      cancelled = true;
      window.removeEventListener('gtd-attachments-refreshed', handleRefresh);
      if (typeof unsubscribeDataChanged === 'function') {
        unsubscribeDataChanged();
      }
    };
  }, [isNearViewport, attachmentId]);

  // Выбираем вариант загрузки (сначала thumb; full — только когда отображаемая ширина превышает порог 340px)
  useEffect(() => {
    if (!isNearViewport || !effectiveSha) return;
    const frameWidth = dragWidth ?? savedWidth ?? frameRef.current?.clientWidth ?? 0;
    if (frameWidth > THUMB_UPGRADE_WIDTH_THRESHOLD || thumbFailed) {
      setActiveVariant('full');
    } else {
      setActiveVariant('thumb');
    }
  }, [isNearViewport, effectiveSha, dragWidth, savedWidth, thumbFailed]);

  const handleOpenLightbox = (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (!effectiveSha || (metaLoaded && meta && !meta.hasFile)) return;
    options.onOpenLightbox?.({
      sha256: effectiveSha,
      alt: node.attrs.alt || 'image',
      width: meta?.width,
      height: meta?.height,
    });
  };

  const handleResizePointerDown = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();

    const frame = frameRef.current;
    const wrapper = wrapperRef.current;
    if (!frame || !wrapper) return;

    const startX = e.clientX;
    const startWidth = frame.getBoundingClientRect().width;
    const maxAllowedWidth = Math.max(
      MIN_DISPLAY_WIDTH,
      Math.floor(wrapper.clientWidth - 4)
    );

    let latestWidth = Math.round(startWidth);

    const handleMove = (moveEv: PointerEvent) => {
      const deltaX = moveEv.clientX - startX;
      const clamped = Math.max(
        MIN_DISPLAY_WIDTH,
        Math.min(maxAllowedWidth, Math.round(startWidth + deltaX))
      );
      latestWidth = clamped;
      setDragWidth(clamped);
    };

    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      setDragWidth(null);
      updateAttributes({
        width: latestWidth,
        aspectRatio: effectiveAspect,
      });
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
  };

  const activeWidth = dragWidth ?? savedWidth;
  const maxDefaultWidth = meta?.width ? Math.min(meta.width, 720) : 560;
  const frameStyle: React.CSSProperties = {
    width: activeWidth ? `${activeWidth}px` : `${maxDefaultWidth}px`,
    maxWidth: '100%',
    aspectRatio: String(effectiveAspect),
  };

  const isFileMissing = metaLoaded && (!meta || !meta.hasFile) && !effectiveSha
    ? true
    : metaLoaded && meta !== null && !meta.hasFile;

  const mediaUrl = effectiveSha
    ? getAttachmentMediaUrl(effectiveSha, activeVariant)
    : '';

  return (
    <NodeViewWrapper
      ref={wrapperRef}
      className="note-image-block my-3 select-none"
      data-drag-handle=""
    >
      <div
        ref={frameRef}
        style={frameStyle}
        onDoubleClick={handleOpenLightbox}
        className={`group relative rounded-xl overflow-hidden bg-zinc-100 dark:bg-[#222222] border transition-all ${
          selected
            ? 'border-emerald-500 ring-2 ring-emerald-500/30 shadow-md'
            : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-400 dark:hover:border-zinc-600'
        }`}
      >
        {!isNearViewport ? (
          <div className="w-full h-full flex items-center justify-center text-xs text-zinc-400">
            <span>{isEn ? 'Image...' : 'Изображение...'}</span>
          </div>
        ) : isFileMissing || fullFailed ? (
          <div className="w-full h-full min-h-[140px] flex flex-col items-center justify-center p-4 text-center text-zinc-400">
            {isFileMissing ? (
              <>
                <RefreshCw className="w-6 h-6 mb-2 text-zinc-400 animate-spin" />
                <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  {isEn
                    ? 'Waiting for image sync...'
                    : 'Ожидание загрузки изображения при синхронизации...'}
                </span>
              </>
            ) : (
              <>
                <ImageOff className="w-6 h-6 mb-2 text-zinc-400" />
                <span className="text-xs text-zinc-500 dark:text-zinc-400">
                  {isEn ? 'Failed to display image' : 'Не удалось отобразить изображение'}
                </span>
              </>
            )}
          </div>
        ) : (
          <img
            src={mediaUrl}
            alt={node.attrs.alt || 'image'}
            loading="lazy"
            draggable={false}
            onClick={() => {
              // Выделяем узел при клике (стандартное поведение атом-узлов, плюс гарантируем фокус)
              if (editor && !editor.isDestroyed && typeof editor.commands?.focus === 'function') {
                // оставляем клик нативным для выделения ProseMirror, двойной клик открывает просмотр
              }
            }}
            onError={() => {
              if (activeVariant === 'thumb' && !thumbFailed) {
                setThumbFailed(true);
                setActiveVariant('full');
              } else {
                setFullFailed(true);
              }
            }}
            className="w-full h-full object-cover block cursor-pointer"
          />
        )}

        {/* Верхняя панель действий при наведении или выделении */}
        <div
          contentEditable={false}
          className={`absolute top-2 right-2 flex items-center space-x-1 transition-opacity ${
            selected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          }`}
        >
          {!isFileMissing && effectiveSha && (
            <button
              type="button"
              onClick={handleOpenLightbox}
              className="w-7 h-7 rounded-lg bg-black/65 hover:bg-black/85 text-white flex items-center justify-center backdrop-blur-xs transition-colors cursor-pointer"
              title={isEn ? 'Open full size' : 'Открыть в полном размере'}
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              deleteNode();
            }}
            className="w-7 h-7 rounded-lg bg-black/65 hover:bg-rose-600 text-white flex items-center justify-center backdrop-blur-xs transition-colors cursor-pointer"
            title={isEn ? 'Remove image from note' : 'Удалить изображение из заметки'}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Угловой маркер изменения размера (с сохранением пропорций) */}
        <div
          contentEditable={false}
          onPointerDown={handleResizePointerDown}
          title={isEn ? 'Drag to resize image' : 'Потяните, чтобы изменить размер'}
          className={`absolute bottom-1.5 right-1.5 w-4 h-4 rounded-sm bg-black/70 hover:bg-emerald-500 border border-white/60 shadow-sm cursor-nwse-resize flex items-center justify-center transition-opacity ${
            selected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          }`}
        >
          <span className="w-1.5 h-1.5 border-r-2 border-b-2 border-white" />
        </div>

        {/* Индикатор текущих размеров при перетаскивании */}
        {dragWidth !== null && (
          <div className="absolute bottom-2 left-2 px-2 py-0.5 rounded-md bg-black/75 text-white text-[11px] font-mono backdrop-blur-xs pointer-events-none">
            {dragWidth} × {Math.round(dragWidth / effectiveAspect)} px
          </div>
        )}
      </div>
    </NodeViewWrapper>
  );
};

export const NoteImageExtension = Node.create<NoteImageExtensionOptions>({
  name: 'noteImage',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,

  addOptions() {
    return {
      language: 'ru',
      onOpenLightbox: undefined,
    };
  },

  addAttributes() {
    return {
      attachmentId: {
        default: null,
        parseHTML: (el) => {
          const explicit = el.getAttribute('data-attachment-id');
          if (explicit) return explicit;
          const src = el.getAttribute('src') || '';
          if (src.startsWith('att://')) return src.slice('att://'.length);
          return null;
        },
        renderHTML: (attrs) =>
          attrs.attachmentId
            ? {
                'data-attachment-id': attrs.attachmentId,
                src: `att://${attrs.attachmentId}`,
              }
            : {},
      },
      sha256: {
        default: null,
        parseHTML: (el) => {
          const explicit = el.getAttribute('data-sha256');
          if (explicit) return explicit;
          const attId =
            el.getAttribute('data-attachment-id') ||
            (el.getAttribute('src') || '').replace(/^att:\/\//, '');
          return extractShaFromAttachmentId(attId) || null;
        },
        renderHTML: (attrs) => (attrs.sha256 ? { 'data-sha256': attrs.sha256 } : {}),
      },
      width: {
        default: null,
        parseHTML: (el) => {
          const raw = el.getAttribute('data-width') || el.getAttribute('width');
          if (!raw) return null;
          const num = parseInt(raw, 10);
          return Number.isFinite(num) && num > 0 ? num : null;
        },
        renderHTML: (attrs) =>
          typeof attrs.width === 'number' && attrs.width > 0
            ? { 'data-width': String(Math.round(attrs.width)) }
            : {},
      },
      aspectRatio: {
        default: null,
        parseHTML: (el) => {
          const raw = el.getAttribute('data-aspect-ratio');
          if (!raw) return null;
          const num = Number(raw);
          return Number.isFinite(num) && num > 0 ? num : null;
        },
        renderHTML: (attrs) =>
          typeof attrs.aspectRatio === 'number' && attrs.aspectRatio > 0
            ? { 'data-aspect-ratio': String(Number(attrs.aspectRatio.toFixed(6))) }
            : {},
      },
      alt: {
        default: 'image',
        parseHTML: (el) => el.getAttribute('alt') || 'image',
        renderHTML: (attrs) => ({ alt: attrs.alt || 'image' }),
      },
    };
  },

  parseHTML() {
    return [
      { tag: 'img[data-attachment-id]' },
      { tag: 'img[src^="att://"]' },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return ['img', mergeAttributes(HTMLAttributes)];
  },

  addNodeView() {
    return ReactNodeViewRenderer(NoteImageNodeView);
  },

  addStorage() {
    return {
      markdown: {
        serialize(state: any, node: any) {
          const attId = node.attrs.attachmentId;
          if (!attId) return;
          const parts: string[] = [
            `src="att://${escapeAttr(attId)}"`,
            `data-attachment-id="${escapeAttr(attId)}"`,
          ];
          if (node.attrs.sha256) {
            parts.push(`data-sha256="${escapeAttr(node.attrs.sha256)}"`);
          }
          if (typeof node.attrs.width === 'number' && node.attrs.width > 0) {
            parts.push(`data-width="${Math.round(node.attrs.width)}"`);
          }
          if (typeof node.attrs.aspectRatio === 'number' && node.attrs.aspectRatio > 0) {
            parts.push(
              `data-aspect-ratio="${Number(node.attrs.aspectRatio.toFixed(6))}"`
            );
          }
          parts.push(`alt="${escapeAttr(node.attrs.alt || 'image')}"`);
          state.write(`<img ${parts.join(' ')} />`);
          state.closeBlock(node);
        },
        parse: {
          updateDOM(element: HTMLElement) {
            // Если markdown-it обернул <img data-attachment-id="..."> в <p>, разворачиваем в самостоятельный block
            const paragraphs = Array.from(element.querySelectorAll('p'));
            for (const p of paragraphs) {
              const imgs = Array.from(p.querySelectorAll('img[data-attachment-id], img[src^="att://"]'));
              if (imgs.length === 0) continue;
              if (imgs.length === 1 && p.textContent?.trim() === '' && p.children.length === 1) {
                p.replaceWith(imgs[0]);
                continue;
              }
              // Если внутри абзаца оказался и текст, и <img> (например после одиночного \n), разделяем безопасно
              const parent = p.parentNode;
              if (!parent) continue;
              const frag = document.createDocumentFragment();
              let currentP = document.createElement('p');
              for (const child of Array.from(p.childNodes)) {
                if (
                  child instanceof HTMLElement &&
                  child.tagName === 'IMG' &&
                  (child.hasAttribute('data-attachment-id') || (child.getAttribute('src') || '').startsWith('att://'))
                ) {
                  if (currentP.textContent?.trim() || currentP.querySelector('*')) {
                    frag.appendChild(currentP);
                  }
                  currentP = document.createElement('p');
                  frag.appendChild(child);
                } else {
                  currentP.appendChild(child.cloneNode(true));
                }
              }
              if (currentP.textContent?.trim() || currentP.querySelector('*')) {
                frag.appendChild(currentP);
              }
              p.replaceWith(frag);
            }
          },
        },
      },
    };
  },
});
