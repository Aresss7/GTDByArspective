import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { getDatabasePath } from '../database';

export const STORAGE_WARNING_THRESHOLD_BYTES = 250 * 1024 * 1024; // 250 MB

export function resolveAttachmentsBaseDir(baseDirOverride?: string): string {
  if (baseDirOverride) {
    return baseDirOverride;
  }
  const dbPath = getDatabasePath();
  return path.join(path.dirname(dbPath), 'attachments');
}

export function getImagesDir(baseDirOverride?: string): string {
  return path.join(resolveAttachmentsBaseDir(baseDirOverride), 'images');
}

export function getThumbsDir(baseDirOverride?: string): string {
  return path.join(resolveAttachmentsBaseDir(baseDirOverride), 'thumbs');
}

export function getTmpDir(baseDirOverride?: string): string {
  return path.join(resolveAttachmentsBaseDir(baseDirOverride), 'tmp');
}

export function ensureAttachmentDirs(baseDirOverride?: string): {
  baseDir: string;
  imagesDir: string;
  thumbsDir: string;
  tmpDir: string;
} {
  const baseDir = resolveAttachmentsBaseDir(baseDirOverride);
  const imagesDir = getImagesDir(baseDir);
  const thumbsDir = getThumbsDir(baseDir);
  const tmpDir = getTmpDir(baseDir);

  for (const dir of [baseDir, imagesDir, thumbsDir, tmpDir]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  return { baseDir, imagesDir, thumbsDir, tmpDir };
}

export function computeSha256(data: Buffer | Uint8Array): string {
  return crypto.createHash('sha256').update(data).digest('hex').toLowerCase();
}

export function isValidSha256(sha256: string): boolean {
  return /^[a-f0-9]{64}$/i.test(sha256);
}

export function getImageRelativePath(sha256: string): string {
  return path.posix.join('images', `${sha256.toLowerCase()}.webp`);
}

export function getThumbRelativePath(sha256: string): string {
  return path.posix.join('thumbs', `${sha256.toLowerCase()}_thumb.webp`);
}

export function getImageFilePath(sha256: string, baseDirOverride?: string): string {
  return path.join(getImagesDir(baseDirOverride), `${sha256.toLowerCase()}.webp`);
}

export function getThumbFilePath(sha256: string, baseDirOverride?: string): string {
  return path.join(getThumbsDir(baseDirOverride), `${sha256.toLowerCase()}_thumb.webp`);
}

export function writeBufferAtomic(targetPath: string, data: Buffer | Uint8Array): void {
  const dir = path.dirname(targetPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmpPath, data);
    fs.renameSync(tmpPath, targetPath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {}
    throw err;
  }
}

export function deleteFileSafe(filePath: string): boolean {
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
      return true;
    }
  } catch (err) {
    console.warn(`[Attachments] Failed to delete file ${filePath}:`, err);
  }
  return false;
}

export function getDirectoryStats(dirPath: string): { count: number; bytes: number } {
  let count = 0;
  let bytes = 0;
  try {
    if (!fs.existsSync(dirPath)) return { count: 0, bytes: 0 };
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);
      if (entry.isFile()) {
        try {
          const st = fs.statSync(fullPath);
          count++;
          bytes += st.size;
        } catch {}
      } else if (entry.isDirectory()) {
        const sub = getDirectoryStats(fullPath);
        count += sub.count;
        bytes += sub.bytes;
      }
    }
  } catch (err) {
    console.warn(`[Attachments] Failed to stat directory ${dirPath}:`, err);
  }
  return { count, bytes };
}

/**
 * Очищает ТОЛЬКО временный кэш (thumbs/ и tmp/).
 * Сохранённые полные изображения в images/ и записи в БД не затрагиваются.
 */
export function clearThumbnailAndTempCache(baseDirOverride?: string): { clearedBytes: number } {
  let clearedBytes = 0;
  for (const dir of [getThumbsDir(baseDirOverride), getTmpDir(baseDirOverride)]) {
    if (!fs.existsSync(dir)) continue;
    try {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        const fullPath = path.join(dir, entry.name);
        try {
          const st = fs.statSync(fullPath);
          fs.unlinkSync(fullPath);
          clearedBytes += st.size;
        } catch (err) {
          console.warn(`[Attachments] Failed to remove cache file ${fullPath}:`, err);
        }
      }
    } catch (err) {
      console.warn(`[Attachments] Failed to read cache dir ${dir}:`, err);
    }
  }
  return { clearedBytes };
}
