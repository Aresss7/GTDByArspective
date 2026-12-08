import React, { useState, useRef, useEffect, forwardRef, useImperativeHandle } from 'react';
import { Eye, Code2, Maximize2, Minimize2, ImagePlus, FolderOpen, ClipboardPaste, Loader2 } from 'lucide-react';
import { VisualEditor, VisualEditorRef } from './VisualEditor';
import { SourceEditor, SourceEditorRef } from './SourceEditor';
import { processAndSaveImageFile } from '../../utils/imageOptimizer';
import { formatAttachmentError, processImageFilesBatch } from '../../utils/noteImageHelpers';
import { useToast } from '../ToastNotification';
import { Task, NoteAttachment } from '@shared/types';
import { Language } from '../../i18n/translations';

export interface MarkdownNoteEditorRef {
  undo: () => void;
  redo: () => void;
  getMarkdown: () => string;
  focus: () => void;
  insertPageLink: (pageId: string, title: string, pos?: number, range?: { from: number; to: number }) => void;
}

interface MarkdownNoteEditorProps {
  value: string;
  onChange: (val: string) => void;
  onSave?: () => void;
  placeholder?: string;
  searchTerm?: string;
  activeMatchIndex?: number;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
  language?: Language;
  childPages?: Task[];
  onOpenPage?: (pageId: string) => void;
  onRequestCreatePageAtPos?: (pos: number, selectedText?: string, range?: { from: number; to: number }) => void;
  onCreateChildPage?: () => void;
  onPageContextMenu?: (e: React.MouseEvent, page: Task) => void;
}

const NOTE_ZOOM_STORAGE_KEY = 'gtd-note-zoom';
const MIN_NOTE_ZOOM = 0.7;
const MAX_NOTE_ZOOM = 2.2;
const NOTE_ZOOM_STEP = 0.1;

function clampZoom(val: number): number {
  const rounded = Math.round(val * 10) / 10;
  return Math.max(MIN_NOTE_ZOOM, Math.min(MAX_NOTE_ZOOM, rounded));
}

export const MarkdownNoteEditor = forwardRef<MarkdownNoteEditorRef, MarkdownNoteEditorProps>(({
  value,
  onChange,
  onSave,
  placeholder,
  searchTerm,
  activeMatchIndex,
  isFullscreen = false,
  onToggleFullscreen,
  language,
  childPages,
  onOpenPage,
  onRequestCreatePageAtPos,
  onCreateChildPage,
  onPageContextMenu,
}, ref) => {
  const currentLang = language || (typeof localStorage !== 'undefined' ? (localStorage.getItem('gtd-language') as Language) : 'ru') || 'ru';
  const isEn = currentLang === 'en';
  const { showToast } = useToast();
  // Always start in visual mode when opening a note
  const [mode, setMode] = useState<'visual' | 'source'>('visual');
  const [content, setContent] = useState(value);
  const [isImageMenuOpen, setIsImageMenuOpen] = useState(false);
  const [isProcessingImage, setIsProcessingImage] = useState(false);
  const imageMenuRef = useRef<HTMLDivElement>(null);
  const [zoomScale, setZoomScale] = useState<number>(() => {
    if (typeof localStorage === 'undefined') return 1;
    const saved = Number(localStorage.getItem(NOTE_ZOOM_STORAGE_KEY));
    return Number.isFinite(saved) && saved > 0 ? clampZoom(saved) : 1;
  });

  const editorRootRef = useRef<HTMLDivElement>(null);
  const visualEditorRef = useRef<VisualEditorRef>(null);
  const sourceEditorRef = useRef<SourceEditorRef>(null);

  useImperativeHandle(ref, () => ({
    undo: () => {
      if (mode === 'visual') {
        visualEditorRef.current?.undo();
      } else {
        sourceEditorRef.current?.undo();
      }
    },
    redo: () => {
      if (mode === 'visual') {
        visualEditorRef.current?.redo();
      } else {
        sourceEditorRef.current?.redo();
      }
    },
    getMarkdown: () => {
      if (mode === 'visual') {
        return visualEditorRef.current?.getMarkdown() ?? content;
      }
      return sourceEditorRef.current?.getValue() ?? content;
    },
    focus: () => {
      if (mode === 'visual') {
        visualEditorRef.current?.focus();
      } else {
        sourceEditorRef.current?.focus();
      }
    },
    insertPageLink: (pageId: string, title: string, pos?: number, range?: { from: number; to: number }) => {
      if (mode === 'visual') {
        visualEditorRef.current?.insertPageLink(pageId, title, pos, range);
      } else {
        sourceEditorRef.current?.insertPageLink(pageId, title, pos, range);
      }
    },
  }));

  // Sync external value when opened
  useEffect(() => {
    setContent(value);
  }, [value]);

  // Масштабирование текста заметки через Ctrl + колесо мыши (и сброс на Ctrl + 0)
  useEffect(() => {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(NOTE_ZOOM_STORAGE_KEY, String(zoomScale));
    }
  }, [zoomScale]);

  useEffect(() => {
    const root = editorRootRef.current;
    if (!root) return;

    const handleWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.deltaY === 0) return;
      e.preventDefault();
      e.stopPropagation();
      const delta = e.deltaY < 0 ? NOTE_ZOOM_STEP : -NOTE_ZOOM_STEP;
      setZoomScale((prev) => clampZoom(prev + delta));
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === '0') {
        e.preventDefault();
        setZoomScale(1);
      }
    };

    root.addEventListener('wheel', handleWheel, { passive: false });
    root.addEventListener('keydown', handleKeyDown);
    return () => {
      root.removeEventListener('wheel', handleWheel);
      root.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const handleSwitchMode = (targetMode: 'visual' | 'source') => {
    if (targetMode === mode) return;

    if (mode === 'visual' && targetMode === 'source') {
      // Pull latest markdown from TipTap visual editor
      const currentMd = visualEditorRef.current?.getMarkdown() ?? content;
      setContent(currentMd);
      onChange(currentMd);
      setMode('source');
      setTimeout(() => sourceEditorRef.current?.focus(), 50);
    } else if (mode === 'source' && targetMode === 'visual') {
      // Pull latest text from source editor
      const currentText = sourceEditorRef.current?.getValue() ?? content;
      setContent(currentText);
      onChange(currentText);
      setMode('visual');
      setTimeout(() => visualEditorRef.current?.focus(), 50);
    }
  };

  const handleContentChange = (newVal: string) => {
    setContent(newVal);
    onChange(newVal);
  };

  useEffect(() => {
    if (!isImageMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (imageMenuRef.current && !imageMenuRef.current.contains(e.target as Node)) {
        setIsImageMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsImageMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isImageMenuOpen]);

  const insertSavedIntoActiveEditor = (saved: NoteAttachment[]) => {
    if (saved.length === 0) return;
    if (mode === 'visual') {
      visualEditorRef.current?.insertAttachments(saved);
    } else {
      sourceEditorRef.current?.insertAttachments(saved);
    }
  };

  const handlePickImageFiles = async () => {
    setIsImageMenuOpen(false);
    if (!window.gtdApi?.pickImageFiles) return;
    setIsProcessingImage(true);
    try {
      const picked = await window.gtdApi.pickImageFiles();
      if (!picked || picked.length === 0) return;
      const { saved, errors } = await processImageFilesBatch(picked, currentLang);
      insertSavedIntoActiveEditor(saved);
      if (errors.length > 0) {
        showToast(errors[0], 'error');
      }
    } catch (err) {
      showToast(formatAttachmentError(err, currentLang), 'error');
    } finally {
      setIsProcessingImage(false);
    }
  };

  const handlePasteClipboardImage = async () => {
    setIsImageMenuOpen(false);
    if (!window.gtdApi?.readClipboardImage) return;
    setIsProcessingImage(true);
    try {
      const clipFile = await window.gtdApi.readClipboardImage();
      if (!clipFile) {
        showToast(
          isEn ? 'No image found in clipboard.' : 'В буфере обмена нет изображения.',
          'info'
        );
        return;
      }
      const res = await processAndSaveImageFile(clipFile);
      insertSavedIntoActiveEditor([res.attachment]);
    } catch (err) {
      showToast(formatAttachmentError(err, currentLang), 'error');
    } finally {
      setIsProcessingImage(false);
    }
  };

  const zoomPercent = Math.round(zoomScale * 100);

  return (
    <div ref={editorRootRef} className="space-y-3 w-full">
      {/* Mode Switcher & Stats Header (скрывается в полноэкранном режиме) */}
      {!isFullscreen && (
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center space-x-2">
            <div className="flex items-center space-x-1 p-1 bg-zinc-100 dark:bg-[#222222] rounded-xl border border-zinc-200 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => handleSwitchMode('visual')}
                className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  mode === 'visual'
                    ? 'bg-white dark:bg-[#191919] text-zinc-900 dark:text-zinc-100 shadow-xs'
                    : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-300'
                }`}
                title={isEn ? 'Visual mode (WYSIWYG)' : 'Обычный визуальный режим (WYSIWYG)'}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>{isEn ? 'Visual' : 'Визуальный'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleSwitchMode('source')}
                className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  mode === 'source'
                    ? 'bg-white dark:bg-[#191919] text-zinc-900 dark:text-zinc-100 shadow-xs'
                    : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-300'
                }`}
                title={isEn ? 'Markdown mode (source code)' : 'Markdown режим (исходный код)'}
              >
                <Code2 className="w-3.5 h-3.5" />
                <span>Markdown</span>
              </button>
            </div>

            {/* Кнопка добавления изображения с мини-меню */}
            <div ref={imageMenuRef} className="relative">
              <button
                type="button"
                disabled={isProcessingImage}
                onClick={() => setIsImageMenuOpen((v) => !v)}
                className={`flex items-center space-x-1.5 px-2.5 py-2 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
                  isImageMenuOpen
                    ? 'bg-white dark:bg-[#282828] border-zinc-300 dark:border-zinc-600 text-zinc-900 dark:text-zinc-100 shadow-xs'
                    : 'bg-zinc-100 dark:bg-[#222222] border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white'
                } disabled:opacity-60`}
                title={isEn ? 'Add image' : 'Добавить изображение'}
              >
                {isProcessingImage ? (
                  <Loader2 className="w-4 h-4 animate-spin text-emerald-500" />
                ) : (
                  <ImagePlus className="w-4 h-4" />
                )}
              </button>

              {isImageMenuOpen && (
                <div className="absolute left-0 top-full mt-1.5 w-60 rounded-xl bg-white dark:bg-[#222222] border border-zinc-200 dark:border-zinc-700 shadow-xl py-1 z-40 animate-fadeIn">
                  <button
                    type="button"
                    onClick={handlePickImageFiles}
                    className="w-full px-3.5 py-2 flex items-center space-x-2.5 text-left text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-[#2c2c2c] transition-colors cursor-pointer"
                  >
                    <FolderOpen className="w-4 h-4 text-zinc-500 shrink-0" />
                    <span>{isEn ? 'Choose image' : 'Выбрать изображение'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handlePasteClipboardImage}
                    className="w-full px-3.5 py-2 flex items-center space-x-2.5 text-left text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-[#2c2c2c] transition-colors cursor-pointer"
                  >
                    <ClipboardPaste className="w-4 h-4 text-zinc-500 shrink-0" />
                    <span>{isEn ? 'Paste from clipboard' : 'Вставить из буфера обмена'}</span>
                  </button>
                </div>
              )}
            </div>

            {isProcessingImage && (
              <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                {isEn ? 'Optimizing image...' : 'Обработка изображения...'}
              </span>
            )}
          </div>

          <div className="flex items-center space-x-3">
            {zoomScale !== 1 && (
              <button
                type="button"
                onClick={() => setZoomScale(1)}
                className="px-2 py-0.5 rounded-md bg-zinc-100 dark:bg-[#282828] border border-zinc-200 dark:border-zinc-700 text-[11px] font-semibold text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white transition-colors cursor-pointer"
                title={isEn ? 'Click or press Ctrl+0 to reset zoom' : 'Нажмите или Ctrl+0 для сброса масштаба'}
              >
                {zoomPercent}%
              </button>
            )}
            <span className="text-[11px] text-zinc-400">
              {isEn 
                ? `${content.length} chars • ${content.split('\n').filter(Boolean).length} lines`
                : `${content.length} симв. • ${content.split('\n').filter(Boolean).length} строк`}
            </span>
          </div>
        </div>
      )}

      {/* Editor Body */}
      <div
        className="relative w-full"
        style={{ '--note-zoom': String(zoomScale) } as React.CSSProperties}
      >
        {isFullscreen && zoomScale !== 1 && (
          <button
            type="button"
            onClick={() => setZoomScale(1)}
            className="absolute top-3 right-12 z-30 h-8 px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-100/90 dark:bg-[#282828]/90 hover:bg-zinc-200 dark:hover:bg-[#333333] text-[11px] font-semibold text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white flex items-center justify-center transition-all cursor-pointer shadow-xs backdrop-blur-xs"
            title={isEn ? 'Click or press Ctrl+0 to reset zoom' : 'Нажмите или Ctrl+0 для сброса масштаба'}
          >
            {zoomPercent}%
          </button>
        )}
        {onToggleFullscreen && (
          <button
            type="button"
            onClick={onToggleFullscreen}
            className="absolute top-3 right-3 z-30 w-8 h-8 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-100/90 dark:bg-[#282828]/90 hover:bg-zinc-200 dark:hover:bg-[#333333] text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:white flex items-center justify-center transition-all cursor-pointer shadow-xs active:scale-95 backdrop-blur-xs"
            title={isFullscreen 
              ? (isEn ? 'Exit fullscreen (Esc)' : 'Свернуть полноэкранный режим (Esc)') 
              : (isEn ? 'Enter fullscreen (Esc)' : 'Развернуть область содержимого (Esc)')}
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        )}
        {mode === 'visual' ? (
          <VisualEditor
            ref={visualEditorRef}
            initialMarkdown={content}
            onChange={handleContentChange}
            onSave={onSave}
            placeholder={placeholder}
            searchTerm={searchTerm}
            activeMatchIndex={activeMatchIndex}
            isFullscreen={isFullscreen}
            language={language}
            childPages={childPages}
            onOpenPage={onOpenPage}
            onRequestCreatePageAtPos={onRequestCreatePageAtPos}
            onCreateChildPage={onCreateChildPage}
            onPageContextMenu={onPageContextMenu}
            onProcessingImageChange={setIsProcessingImage}
          />
        ) : (
          <SourceEditor
            ref={sourceEditorRef}
            value={content}
            onChange={handleContentChange}
            onSave={onSave}
            placeholder={placeholder}
            searchTerm={searchTerm}
            activeMatchIndex={activeMatchIndex}
            isFullscreen={isFullscreen}
            zoomScale={zoomScale}
            language={language}
            childPages={childPages}
            onOpenPage={onOpenPage}
            onRequestCreatePageAtPos={onRequestCreatePageAtPos}
            onCreateChildPage={onCreateChildPage}
            onPageContextMenu={onPageContextMenu}
            onProcessingImageChange={setIsProcessingImage}
          />
        )}
      </div>
    </div>
  );
});

MarkdownNoteEditor.displayName = 'MarkdownNoteEditor';
