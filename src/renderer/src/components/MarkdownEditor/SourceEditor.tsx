import React, { useRef, useImperativeHandle, forwardRef, useState, useEffect, useMemo } from 'react';
import { NoteContextMenu } from './NoteContextMenu';
import { LinkModal } from './LinkModal';
import { LinkPreviewCard } from './LinkPreviewCard';
import { ChildPagesBlock } from '../ChildPagesBlock';
import { extractLinkUrls } from './urlExtractor';
import {
  buildNoteImageMarkdownTag,
  collectImageFilesFromDataTransfer,
  formatAttachmentError,
  processImageFilesBatch,
} from '../../utils/noteImageHelpers';
import { processAndSaveImageFile } from '../../utils/imageOptimizer';
import { Task, NoteAttachment } from '@shared/types';
import { Language } from '../../i18n/translations';
import { useToast } from '../ToastNotification';

export interface SourceEditorRef {
  getValue: () => string;
  setValue: (val: string) => void;
  focus: () => void;
  getSelection: () => { start: number; end: number };
  undo: () => void;
  redo: () => void;
  insertPageLink: (pageId: string, title: string, pos?: number, range?: { from: number; to: number }) => void;
  insertAttachments: (attachments: NoteAttachment[], pos?: number) => void;
}

interface SourceEditorProps {
  value: string;
  onChange: (val: string) => void;
  onSave?: () => void;
  placeholder?: string;
  searchTerm?: string;
  activeMatchIndex?: number;
  isFullscreen?: boolean;
  zoomScale?: number;
  language?: Language;
  childPages?: Task[];
  onOpenPage?: (pageId: string) => void;
  onRequestCreatePageAtPos?: (pos: number, selectedText?: string, range?: { from: number; to: number }) => void;
  onCreateChildPage?: () => void;
  onPageContextMenu?: (e: React.MouseEvent, page: Task) => void;
  onProcessingImageChange?: (processing: boolean) => void;
}

export const SourceEditor = forwardRef<SourceEditorRef, SourceEditorProps>(({
  value,
  onChange,
  onSave,
  placeholder,
  searchTerm,
  activeMatchIndex,
  isFullscreen = false,
  zoomScale = 1,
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
  const defaultPlaceholder = isEn ? 'Enter text in Markdown format...' : 'Введите текст в формате Markdown...';
  const textareaRef = useRef<HTMLTextAreaElement>(null);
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

  useImperativeHandle(ref, () => ({
    getValue: () => textareaRef.current?.value || '',
    setValue: (val: string) => {
      if (textareaRef.current) {
        textareaRef.current.value = val;
      }
    },
    focus: () => textareaRef.current?.focus(),
    getSelection: () => ({
      start: textareaRef.current?.selectionStart || 0,
      end: textareaRef.current?.selectionEnd || 0,
    }),
    undo: () => {
      textareaRef.current?.focus();
      document.execCommand('undo');
    },
    redo: () => {
      textareaRef.current?.focus();
      document.execCommand('redo');
    },
    insertPageLink: (pageId: string, title: string, pos?: number, range?: { from: number; to: number }) => {
      const el = textareaRef.current;
      if (!el) return;
      const linkText = `[${title}](page://${pageId}) `;
      let nextVal = '';
      let nextCursor = 0;
      if (range && range.to > range.from) {
        nextVal = value.slice(0, range.from) + linkText + value.slice(range.to);
        nextCursor = range.from + linkText.length;
      } else {
        const insertIndex = typeof pos === 'number' ? pos : el.selectionStart;
        nextVal = value.slice(0, insertIndex) + linkText + value.slice(insertIndex);
        nextCursor = insertIndex + linkText.length;
      }
      onChange(nextVal);
      setTimeout(() => {
        el.focus();
        el.setSelectionRange(nextCursor, nextCursor);
      }, 0);
    },
    insertAttachments: (attachments: NoteAttachment[], pos?: number) => {
      const el = textareaRef.current;
      if (!el || attachments.length === 0) return;
      const currentVal = el.value ?? value;
      const insertIndex = typeof pos === 'number' ? pos : el.selectionStart;
      const tags = attachments.map((att) => buildNoteImageMarkdownTag(att)).join('\n\n');
      const prefix = insertIndex > 0 && !currentVal.slice(0, insertIndex).endsWith('\n') ? '\n\n' : '';
      const suffix = insertIndex < currentVal.length && !currentVal.slice(insertIndex).startsWith('\n') ? '\n\n' : '\n';
      const insertion = `${prefix}${tags}${suffix}`;
      const nextVal = currentVal.slice(0, insertIndex) + insertion + currentVal.slice(insertIndex);
      onChange(nextVal);
      const nextCursor = insertIndex + insertion.length;
      setTimeout(() => {
        el.focus();
        el.setSelectionRange(nextCursor, nextCursor);
      }, 0);
    },
  }));

  // Переход и подсветка совпадения в textarea
  useEffect(() => {
    if (!searchTerm?.trim() || !textareaRef.current) return;
    const val = textareaRef.current.value.toLowerCase();
    const term = searchTerm.toLowerCase();
    let count = 0;
    let pos = 0;
    let foundIndex = -1;
    while ((pos = val.indexOf(term, pos)) !== -1) {
      if (count === (activeMatchIndex || 0)) {
        foundIndex = pos;
        break;
      }
      count++;
      pos += term.length;
    }
    if (foundIndex !== -1) {
      textareaRef.current.setSelectionRange(foundIndex, foundIndex + term.length);
    }
  }, [searchTerm, activeMatchIndex]);

  // Context Menu opener
  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    const el = textareaRef.current;
    let selText = '';
    let selRange: { from: number; to: number } | undefined = undefined;
    if (el && el.selectionStart !== el.selectionEnd) {
      selText = el.value.substring(el.selectionStart, el.selectionEnd).trim();
      if (selText) {
        selRange = { from: el.selectionStart, to: el.selectionEnd };
      }
    }
    const pos = el ? el.selectionStart : 0;
    setContextMenuPos(pos);
    setSelectedTextContext({ text: selText, range: selRange });
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      isOpen: true,
    });
  };

  // Helper to wrap selected text or insert prefix/suffix
  const wrapSelection = (before: string, after: string = before, defaultText: string = '') => {
    const el = textareaRef.current;
    if (!el) return;

    const start = el.selectionStart;
    const end = el.selectionEnd;
    const currentVal = el.value;
    const selectedText = currentVal.substring(start, end) || defaultText;

    const nextVal = currentVal.substring(0, start) + before + selectedText + after + currentVal.substring(end);
    onChange(nextVal);

    setTimeout(() => {
      el.focus();
      el.setSelectionRange(start + before.length, start + before.length + selectedText.length);
    }, 0);
  };

  // Helper to prefix each selected line (for lists, blockquotes, headings)
  const prefixLines = (prefix: string) => {
    const el = textareaRef.current;
    if (!el) return;

    const start = el.selectionStart;
    const end = el.selectionEnd;
    const currentVal = el.value;

    const lineStart = currentVal.lastIndexOf('\n', start - 1) + 1;
    let lineEnd = currentVal.indexOf('\n', end);
    if (lineEnd === -1) lineEnd = currentVal.length;

    const targetChunk = currentVal.substring(lineStart, lineEnd);
    const lines = targetChunk.split('\n');
    const cleanPrefix = prefix.trim();
    const modified = lines.map((line) => {
      const stripped = line.replace(/^(\s*([-*+]\s+\[[ xX]\]|[-*+]|\d+\.|#+|>)\s*)/, '');
      return cleanPrefix ? `${cleanPrefix} ${stripped}` : stripped;
    }).join('\n');

    const nextVal = currentVal.substring(0, lineStart) + modified + currentVal.substring(lineEnd);
    onChange(nextVal);

    setTimeout(() => {
      el.focus();
      el.setSelectionRange(lineStart, lineStart + modified.length);
    }, 0);
  };

  // Key handlers (smart Enter continuation and Tab indentation)
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const el = textareaRef.current;
    if (!el) return;

    // Ctrl+S / Ctrl+Enter to save
    if ((e.ctrlKey || e.metaKey) && (
      e.key === 's' || e.key === 'S' || e.key === 'ы' || e.key === 'Ы' ||
      e.key === 'Enter' || e.code === 'Enter' || e.code === 'NumpadEnter'
    )) {
      e.preventDefault();
      e.stopPropagation();
      onSave?.();
      return;
    }

    // Tab key
    if (e.key === 'Tab') {
      e.preventDefault();
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const val = el.value;
      const nextVal = val.substring(0, start) + '  ' + val.substring(end);
      onChange(nextVal);
      setTimeout(() => {
        el.setSelectionRange(start + 2, start + 2);
      }, 0);
      return;
    }

    // Smart Enter continuation for lists
    if (e.key === 'Enter') {
      const start = el.selectionStart;
      const val = el.value;
      const currentLineStart = val.lastIndexOf('\n', start - 1) + 1;
      const currentLine = val.substring(currentLineStart, start);

      const taskMatch = currentLine.match(/^(\s*)([-*+])\s+\[([ xX])\]\s*(.*)$/);
      if (taskMatch) {
        e.preventDefault();
        const indent = taskMatch[1];
        const content = taskMatch[4];

        if (content.trim() === '') {
          // Пустой пункт чекбокса -> выход из списка
          const nextVal = val.substring(0, currentLineStart) + val.substring(start);
          onChange(nextVal);
          setTimeout(() => el.setSelectionRange(currentLineStart, currentLineStart), 0);
        } else {
          const insertText = `\n${indent}- [ ] `;
          const nextVal = val.substring(0, start) + insertText + val.substring(start);
          onChange(nextVal);
          setTimeout(() => el.setSelectionRange(start + insertText.length, start + insertText.length), 0);
        }
        return;
      }

      const bulletMatch = currentLine.match(/^(\s*)([-*+])\s+(.*)$/);
      const orderedMatch = currentLine.match(/^(\s*)(\d+)\.\s+(.*)$/);

      if (bulletMatch) {
        e.preventDefault();
        const indent = bulletMatch[1];
        const bullet = bulletMatch[2];
        const content = bulletMatch[3];

        if (content.trim() === '') {
          // Empty bullet item -> exit list
          const nextVal = val.substring(0, currentLineStart) + val.substring(start);
          onChange(nextVal);
          setTimeout(() => el.setSelectionRange(currentLineStart, currentLineStart), 0);
        } else {
          const insertText = `\n${indent}${bullet} `;
          const nextVal = val.substring(0, start) + insertText + val.substring(start);
          onChange(nextVal);
          setTimeout(() => el.setSelectionRange(start + insertText.length, start + insertText.length), 0);
        }
        return;
      }

      if (orderedMatch) {
        e.preventDefault();
        const indent = orderedMatch[1];
        const num = parseInt(orderedMatch[2], 10);
        const content = orderedMatch[3];

        if (content.trim() === '') {
          // Empty ordered item -> exit list
          const nextVal = val.substring(0, currentLineStart) + val.substring(start);
          onChange(nextVal);
          setTimeout(() => el.setSelectionRange(currentLineStart, currentLineStart), 0);
        } else {
          const insertText = `\n${indent}${num + 1}. `;
          const nextVal = val.substring(0, start) + insertText + val.substring(start);
          onChange(nextVal);
          setTimeout(() => el.setSelectionRange(start + insertText.length, start + insertText.length), 0);
        }
        return;
      }
    }

    // Ctrl+B / Ctrl+I / Ctrl+U shortcuts in Source mode
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
      if (e.key === 'b' || e.key === 'B') {
        e.preventDefault();
        wrapSelection('**', '**', isEn ? 'bold text' : 'жирный текст');
      } else if (e.key === 'i' || e.key === 'I') {
        e.preventDefault();
        wrapSelection('*', '*', isEn ? 'italic' : 'курсив');
      } else if (e.key === 'u' || e.key === 'U') {
        e.preventDefault();
        wrapSelection('<u>', '</u>', isEn ? 'underlined text' : 'подчёркнутый текст');
      } else if (e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        handleOpenLinkModal();
      }
    }
  };

  const handleOpenLinkModal = () => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = el.value.substring(start, end).trim();

    const isUrl = /^https?:\/\//i.test(selected);
    setLinkModal({
      isOpen: true,
      initialUrl: isUrl ? selected : '',
      initialText: isUrl ? '' : selected,
    });
  };

  const handleSaveLink = (url: string, text: string) => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const val = el.value;
    const linkMd = `[${text || url}](${url})`;
    const nextVal = val.substring(0, start) + linkMd + val.substring(end);
    onChange(nextVal);
    setTimeout(() => {
      el.focus();
      el.setSelectionRange(start + linkMd.length, start + linkMd.length);
    }, 0);
  };

  const discoveredUrls = useMemo(() => extractLinkUrls(value), [value]);

  // Проверка, находится ли курсор внутри блока кода ``` ... ```
  const isInsideCodeBlock = useMemo(() => {
    const el = textareaRef.current;
    if (!el) return false;
    const pos = el.selectionStart || 0;
    const before = value.slice(0, pos);
    const count = (before.match(/```/g) || []).length;
    return count % 2 === 1;
  }, [value, contextMenu.isOpen]);

  // Копирование текста блока кода без бэктиков ```
  const handleCopyCodeBlock = () => {
    const el = textareaRef.current;
    if (!el) return;
    const text = el.value;
    const selStart = el.selectionStart || 0;
    const selEnd = el.selectionEnd || 0;

    // Если выделена часть — копируем именно эту выделенную часть
    if (selEnd > selStart) {
      const selText = text.slice(selStart, selEnd);
      const cleaned = selText
        .replace(/^```[a-zA-Z0-9_\-]*\r?\n?/, '')
        .replace(/\r?\n?```$/, '');
      if (cleaned && navigator.clipboard) {
        navigator.clipboard.writeText(cleaned);
        showToast(isEn ? 'Copied' : 'Скопировано', 'success');
        return;
      }
    }

    // Иначе копируем весь окружающий блок кода целиком
    const beforeText = text.slice(0, selStart);
    const afterText = text.slice(selStart);
    const startIdx = beforeText.lastIndexOf('```');
    const endOffset = afterText.indexOf('```');
    if (startIdx !== -1 && endOffset !== -1) {
      const blockContent = text.slice(startIdx, selStart + endOffset + 3);
      const cleaned = blockContent
        .replace(/^```[a-zA-Z0-9_\-]*\r?\n?/, '')
        .replace(/\r?\n?```$/, '');
      if (navigator.clipboard) {
        navigator.clipboard.writeText(cleaned);
        showToast(isEn ? 'Copied' : 'Скопировано', 'success');
      }
    }
  };

  // Автоматическое растягивание высоты textarea по содержимому в полноэкранном режиме (без внутреннего скролла)
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    if (isFullscreen) {
      el.style.height = 'auto';
      el.style.height = `${Math.max(460, el.scrollHeight)}px`;
    } else {
      el.style.height = '';
    }
  }, [value, isFullscreen, zoomScale]);

  const insertAttachmentsIntoSource = (attachments: NoteAttachment[]) => {
    const el = textareaRef.current;
    if (!el || attachments.length === 0) return;
    const currentVal = el.value ?? value;
    const insertIndex = el.selectionStart || 0;
    const tags = attachments.map((att) => buildNoteImageMarkdownTag(att)).join('\n\n');
    const prefix = insertIndex > 0 && !currentVal.slice(0, insertIndex).endsWith('\n') ? '\n\n' : '';
    const suffix = insertIndex < currentVal.length && !currentVal.slice(insertIndex).startsWith('\n') ? '\n\n' : '\n';
    const insertion = `${prefix}${tags}${suffix}`;
    const nextVal = currentVal.slice(0, insertIndex) + insertion + currentVal.slice(insertIndex);
    onChange(nextVal);
    const nextCursor = insertIndex + insertion.length;
    setTimeout(() => {
      el.focus();
      el.setSelectionRange(nextCursor, nextCursor);
    }, 0);
  };

  const handleSourceDrop = async (e: React.DragEvent<HTMLTextAreaElement>) => {
    const { imageFiles, hasAnyFiles } = collectImageFilesFromDataTransfer(e.dataTransfer);
    if (!hasAnyFiles) return;
    e.preventDefault();
    if (imageFiles.length === 0) {
      showToast(formatAttachmentError(new Error('UNSUPPORTED_IMAGE_FORMAT'), currentLang), 'error');
      return;
    }
    onProcessingImageChange?.(true);
    try {
      const { saved, errors } = await processImageFilesBatch(imageFiles, currentLang);
      if (saved.length > 0) insertAttachmentsIntoSource(saved);
      if (errors.length > 0) showToast(errors[0], 'error');
    } finally {
      onProcessingImageChange?.(false);
    }
  };

  const handleSourcePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const dt = e.clipboardData;
    if (!dt) return;
    const { imageFiles } = collectImageFilesFromDataTransfer(dt);
    const plainText = dt.getData('text/plain') || '';
    const hasFilesType = Boolean(dt.types && Array.from(dt.types).includes('Files'));

    if (imageFiles.length > 0 && !plainText.trim()) {
      e.preventDefault();
      onProcessingImageChange?.(true);
      try {
        const { saved, errors } = await processImageFilesBatch(imageFiles, currentLang);
        if (saved.length > 0) insertAttachmentsIntoSource(saved);
        if (errors.length > 0) showToast(errors[0], 'error');
      } finally {
        onProcessingImageChange?.(false);
      }
      return;
    }

    if (imageFiles.length === 0 && !plainText.trim() && hasFilesType && window.gtdApi?.readClipboardImage) {
      e.preventDefault();
      onProcessingImageChange?.(true);
      try {
        const clipFile = await window.gtdApi.readClipboardImage();
        if (!clipFile) {
          showToast(formatAttachmentError(new Error('UNSUPPORTED_IMAGE_FORMAT'), currentLang), 'error');
          return;
        }
        const res = await processAndSaveImageFile(clipFile);
        insertAttachmentsIntoSource([res.attachment]);
      } catch (err) {
        showToast(formatAttachmentError(err, currentLang), 'error');
      } finally {
        onProcessingImageChange?.(false);
      }
    }
  };

  return (
    <div className="relative w-full">
      <textarea
        ref={textareaRef}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={handleKeyDown}
        onDrop={handleSourceDrop}
        onPaste={handleSourcePaste}
        onContextMenu={handleContextMenu}
        placeholder={placeholder || defaultPlaceholder}
        style={{ fontSize: 'calc(0.875rem * var(--note-zoom, 1))' }}
        className={`w-full p-5 pr-14 rounded-2xl bg-zinc-50 dark:bg-[#191919] border border-zinc-200 dark:border-zinc-800 font-mono leading-relaxed text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-zinc-400 dark:focus:border-zinc-600 transition-colors min-h-[460px] ${
          isFullscreen ? 'resize-none overflow-hidden' : 'resize-y'
        } whitespace-pre-wrap selection:bg-emerald-500/20`}
        spellCheck={false}
      />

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

      <NoteContextMenu
        x={contextMenu.x}
        y={contextMenu.y}
        isOpen={contextMenu.isOpen}
        onClose={() => setContextMenu((prev) => ({ ...prev, isOpen: false }))}
        isVisualMode={false}
        hasSelection={Boolean(textareaRef.current && textareaRef.current.selectionStart !== textareaRef.current.selectionEnd)}
        activeFormats={{
          codeBlock: isInsideCodeBlock,
        }}
        onToggleBold={() => wrapSelection('**', '**', isEn ? 'bold text' : 'жирный текст')}
        onToggleItalic={() => wrapSelection('*', '*', isEn ? 'italic' : 'курсив')}
        onToggleStrike={() => wrapSelection('~~', '~~', isEn ? 'strikethrough text' : 'зачёркнутый текст')}
        onToggleUnderline={() => wrapSelection('<u>', '</u>', isEn ? 'underlined text' : 'подчёркнутый текст')}
        onToggleCode={() => wrapSelection('`', '`', isEn ? 'code' : 'код')}
        onSetHeading={(lvl) => prefixLines('#'.repeat(lvl))}
        onSetParagraph={() => prefixLines('')}
        onToggleBlockquote={() => prefixLines('>')}
        onToggleCodeBlock={() => wrapSelection('```\n', '\n```', isEn ? 'code' : 'код')}
        onCopyCodeBlock={handleCopyCodeBlock}
        onToggleTaskList={() => prefixLines('- [ ]')}
        onToggleBulletList={() => prefixLines('-')}
        onToggleOrderedList={() => prefixLines('1.')}
        onInsertHorizontalRule={() => wrapSelection('\n---\n', '')}
        onInsertOrEditLink={handleOpenLinkModal}
        onUndo={() => document.execCommand('undo')}
        onRedo={() => document.execCommand('redo')}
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
        onSelectTextColor={(color) => wrapSelection(`<span style="color: ${color}">`, '</span>', isEn ? 'text' : 'текст')}
        onSelectBgColor={(bgColor) => wrapSelection(`<mark style="background-color: ${bgColor}">`, '</mark>', isEn ? 'text' : 'текст')}
        language={language}
      />

      <LinkModal
        isOpen={linkModal.isOpen}
        initialUrl={linkModal.initialUrl}
        initialText={linkModal.initialText}
        onClose={() => setLinkModal((prev) => ({ ...prev, isOpen: false }))}
        onSave={handleSaveLink}
        language={language}
      />
    </div>
  );
});

SourceEditor.displayName = 'SourceEditor';
