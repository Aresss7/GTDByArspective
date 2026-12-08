import { NoteAttachment } from '../../../shared/types';

export const MAX_FULL_IMAGE_DIMENSION = 1920;
export const MAX_THUMB_IMAGE_DIMENSION = 320;
export const WEBP_FULL_QUALITY = 0.82;
export const WEBP_THUMB_QUALITY = 0.8;
export const MAX_SOURCE_IMAGE_BYTES = 50 * 1024 * 1024;

const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'image/bmp',
  'image/avif',
]);

const ALLOWED_EXTENSION_RE = /\.(png|jpe?g|webp|gif|bmp|avif)$/i;

export interface OptimizedImagePayload {
  fullWebp: Uint8Array;
  thumbWebp: Uint8Array;
  width: number;
  height: number;
  mimeType: string;
}

export function isSupportedImageFile(file: {
  name?: string;
  fileName?: string;
  type?: string;
  mimeType?: string;
}): boolean {
  const mime = (file.mimeType || file.type || '').toLowerCase().trim();
  if (mime && ALLOWED_MIME_TYPES.has(mime)) {
    return true;
  }
  const fname = file.name || file.fileName;
  if (fname && ALLOWED_EXTENSION_RE.test(fname)) {
    return true;
  }
  return false;
}

export function validateImageCandidate(file: {
  name?: string;
  fileName?: string;
  mimeType?: string;
  type?: string;
  size?: number;
}): void {
  if (!isSupportedImageFile(file)) {
    throw new Error('UNSUPPORTED_IMAGE_FORMAT');
  }
  if (typeof file.size === 'number') {
    if (file.size <= 0) {
      throw new Error('EMPTY_IMAGE_FILE');
    }
    if (file.size > MAX_SOURCE_IMAGE_BYTES) {
      throw new Error('IMAGE_TOO_LARGE');
    }
  }
}

async function decodeImageSource(blob: Blob): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close(),
      };
    } catch {
      const bitmap = await createImageBitmap(blob);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close(),
      };
    }
  }

  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      resolve({
        source: img,
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        cleanup: () => URL.revokeObjectURL(url),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('IMAGE_DECODE_FAILED'));
    };
    img.src = url;
  });
}

async function encodeCanvasToWebp(
  source: CanvasImageSource,
  targetWidth: number,
  targetHeight: number,
  quality: number
): Promise<Uint8Array> {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, targetWidth);
  canvas.height = Math.max(1, targetHeight);
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) {
    throw new Error('CANVAS_CONTEXT_UNAVAILABLE');
  }

  try {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);

    const encodedBlob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((b) => resolve(b), 'image/webp', quality);
    });

    if (!encodedBlob || encodedBlob.size === 0) {
      throw new Error('WEBP_ENCODE_FAILED');
    }

    const arrayBuf = await encodedBlob.arrayBuffer();
    return new Uint8Array(arrayBuf);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

function computeFittedDimensions(
  srcWidth: number,
  srcHeight: number,
  maxSide: number
): { width: number; height: number } {
  const safeW = Math.max(1, srcWidth);
  const safeH = Math.max(1, srcHeight);
  const largest = Math.max(safeW, safeH);
  if (largest <= maxSide) {
    return { width: Math.round(safeW), height: Math.round(safeH) };
  }
  const scale = maxSide / largest;
  return {
    width: Math.max(1, Math.round(safeW * scale)),
    height: Math.max(1, Math.round(safeH * scale)),
  };
}

/**
 * Оптимизирует изображение для локального хранилища:
 * - применяет EXIF-ориентацию и удаляет EXIF/метаданные при перекодировании в canvas
 * - ограничивает максимальную сторону до 1920 px
 * - кодирует в WebP с качеством 82%
 * - создаёт отдельную миниатюру до 320 px
 */
export async function optimizeImageBytes(
  bytes: Uint8Array,
  mimeType: string = 'image/png'
): Promise<OptimizedImagePayload> {
  if (!bytes || bytes.length === 0) {
    throw new Error('EMPTY_IMAGE_FILE');
  }
  if (bytes.length > MAX_SOURCE_IMAGE_BYTES) {
    throw new Error('IMAGE_TOO_LARGE');
  }

  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: mimeType || 'image/png' });

  const decoded = await decodeImageSource(blob);
  try {
    if (decoded.width <= 0 || decoded.height <= 0) {
      throw new Error('IMAGE_DECODE_FAILED');
    }

    const fullDims = computeFittedDimensions(
      decoded.width,
      decoded.height,
      MAX_FULL_IMAGE_DIMENSION
    );
    const thumbDims = computeFittedDimensions(
      fullDims.width,
      fullDims.height,
      MAX_THUMB_IMAGE_DIMENSION
    );

    const fullWebp = await encodeCanvasToWebp(
      decoded.source,
      fullDims.width,
      fullDims.height,
      WEBP_FULL_QUALITY
    );
    const thumbWebp = await encodeCanvasToWebp(
      decoded.source,
      thumbDims.width,
      thumbDims.height,
      WEBP_THUMB_QUALITY
    );

    return {
      fullWebp,
      thumbWebp,
      width: fullDims.width,
      height: fullDims.height,
      mimeType: 'image/webp',
    };
  } finally {
    decoded.cleanup();
  }
}

export async function processAndSaveImageFile(candidate: {
  bytes: Uint8Array;
  mimeType?: string;
  name?: string;
  fileName?: string;
  size?: number;
}): Promise<{ attachment: NoteAttachment; deduplicated: boolean }> {
  validateImageCandidate({
    name: candidate.name || candidate.fileName,
    mimeType: candidate.mimeType,
    size: candidate.size ?? candidate.bytes.length,
  });

  const optimized = await optimizeImageBytes(candidate.bytes, candidate.mimeType || 'image/png');
  if (!window.gtdApi.saveOptimizedAttachment) {
    throw new Error('ATTACHMENT_IPC_UNAVAILABLE');
  }

  return window.gtdApi.saveOptimizedAttachment(optimized);
}

export async function generateThumbnailFromMediaUrl(url: string): Promise<Uint8Array | null> {
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const blob = await response.blob();
    const decoded = await decodeImageSource(blob);
    try {
      const thumbDims = computeFittedDimensions(
        decoded.width,
        decoded.height,
        MAX_THUMB_IMAGE_DIMENSION
      );
      return await encodeCanvasToWebp(
        decoded.source,
        thumbDims.width,
        thumbDims.height,
        WEBP_THUMB_QUALITY
      );
    } finally {
      decoded.cleanup();
    }
  } catch {
    return null;
  }
}
