import { NoteAttachment, PickedImageFile } from '../../../shared/types';
import { Language } from '../i18n/translations';
import { isSupportedImageFile, processAndSaveImageFile } from './imageOptimizer';

export function buildNoteImageMarkdownTag(
  attachment: Pick<NoteAttachment, 'id' | 'sha256' | 'aspect_ratio'>,
  width?: number | null,
  alt: string = 'image'
): string {
  const safeAlt = (alt || 'image').replace(/["<>]/g, '');
  const parts: string[] = [
    `src="att://${attachment.id}"`,
    `data-attachment-id="${attachment.id}"`,
    `data-sha256="${attachment.sha256}"`,
  ];
  if (width && Number.isFinite(width) && width > 0) {
    parts.push(`data-width="${Math.round(width)}"`);
  }
  if (attachment.aspect_ratio && Number.isFinite(attachment.aspect_ratio) && attachment.aspect_ratio > 0) {
    parts.push(`data-aspect-ratio="${Number(attachment.aspect_ratio.toFixed(6))}"`);
  }
  parts.push(`alt="${safeAlt}"`);
  return `<img ${parts.join(' ')} />`;
}

export function formatAttachmentError(err: any, language: Language): string {
  const isEn = language === 'en';
  const msg = String(err?.message || err || '');

  if (msg.includes('UNSUPPORTED_IMAGE_FORMAT')) {
    return isEn
      ? 'Unsupported image format. Supported: PNG, JPEG, WebP, GIF, BMP, AVIF.'
      : 'Неподдерживаемый формат изображения. Поддерживаются PNG, JPEG, WebP, GIF, BMP, AVIF.';
  }
  if (msg.includes('IMAGE_TOO_LARGE') || msg.includes('FILE_TOO_LARGE')) {
    return isEn
      ? 'Image file is too large (maximum 50 MB).'
      : 'Файл изображения слишком большой (максимум 50 МБ).';
  }
  if (msg.includes('EMPTY_IMAGE_FILE') || msg.includes('IMAGE_DECODE_FAILED')) {
    return isEn
      ? 'Could not read image. The file may be corrupted.'
      : 'Не удалось прочитать изображение. Возможно, файл повреждён.';
  }
  return isEn
    ? 'Failed to process or save image.'
    : 'Не удалось обработать или сохранить изображение.';
}

export function stripNoteImageTagsForCopy(markdown: string, language: Language = 'ru'): string {
  const placeholder = language === 'en' ? '[Image]' : '[Изображение]';
  return (markdown || '')
    .replace(/<img\b[^>]*data-attachment-id=["'][^"']+["'][^>]*\/?>/gi, placeholder)
    .replace(/<img\b[^>]*src=["']att:\/\/[^"']+["'][^>]*\/?>/gi, placeholder);
}

export function formatBytes(bytes: number, language: Language = 'ru'): string {
  const isEn = language === 'en';
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return isEn ? '0 B' : '0 Б';
  }
  const units = isEn ? ['B', 'KB', 'MB', 'GB'] : ['Б', 'КБ', 'МБ', 'ГБ'];
  let val = bytes;
  let unitIdx = 0;
  while (val >= 1024 && unitIdx < units.length - 1) {
    val /= 1024;
    unitIdx++;
  }
  const digits = unitIdx === 0 ? 0 : val >= 100 ? 0 : val >= 10 ? 1 : 2;
  return `${val.toFixed(digits)} ${units[unitIdx]}`;
}

export function collectImageFilesFromDataTransfer(dt: DataTransfer | null | undefined): {
  imageFiles: File[];
  hasAnyFiles: boolean;
} {
  if (!dt) return { imageFiles: [], hasAnyFiles: false };
  const collected: File[] = [];
  let hasAnyFiles = false;

  if (dt.files && dt.files.length > 0) {
    hasAnyFiles = true;
    for (const file of Array.from(dt.files)) {
      if (isSupportedImageFile(file)) {
        collected.push(file);
      }
    }
  } else if (dt.items && dt.items.length > 0) {
    for (const item of Array.from(dt.items)) {
      if (item.kind === 'file') {
        hasAnyFiles = true;
        const file = item.getAsFile();
        if (file && isSupportedImageFile(file)) {
          collected.push(file);
        }
      }
    }
  }

  return { imageFiles: collected, hasAnyFiles };
}

function isPickedImageFile(file: File | PickedImageFile): file is PickedImageFile {
  return 'bytes' in file && file.bytes instanceof Uint8Array;
}

export async function processImageFilesBatch(
  files: Array<File | PickedImageFile>,
  language: Language
): Promise<{ saved: NoteAttachment[]; errors: string[] }> {
  const saved: NoteAttachment[] = [];
  const errors: string[] = [];

  for (const file of files) {
    try {
      const picked = isPickedImageFile(file);
      const bytes = picked ? file.bytes : new Uint8Array(await file.arrayBuffer());
      const fileName = picked ? file.fileName : file.name;
      const mimeType = picked ? file.mimeType : file.type;
      const size = picked ? (file.size ?? file.bytes.length) : file.size;

      const res = await processAndSaveImageFile({
        bytes,
        name: fileName,
        mimeType,
        size,
      });
      saved.push(res.attachment);
    } catch (err) {
      errors.push(formatAttachmentError(err, language));
    }
  }

  return { saved, errors };
}

