import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import {
  AttachmentGalleryItem,
  AttachmentGalleryNoteRef,
  AttachmentStorageStats,
  NoteAttachment,
} from '../../shared/types';
import {
  STORAGE_WARNING_THRESHOLD_BYTES,
  clearThumbnailAndTempCache,
  computeSha256,
  deleteFileSafe,
  ensureAttachmentDirs,
  getDirectoryStats,
  getImageFilePath,
  getImageRelativePath,
  getImagesDir,
  getThumbFilePath,
  getThumbRelativePath,
  getThumbsDir,
  getTmpDir,
  isValidSha256,
  writeBufferAtomic,
} from '../attachments/attachmentStorage';

/**
 * Извлекает все уникальные ID вложений из текста заметки.
 * Поддерживает форматы HTML (`data-attachment-id="..."`) и схемные ссылки (`att://<id>`).
 */
export function extractAttachmentIdsFromNotes(notes?: string | null): string[] {
  if (!notes || typeof notes !== 'string') return [];
  const ids = new Set<string>();

  const attrRegex = /data-attachment-id=["']([a-zA-Z0-9_-]+)["']/gi;
  let m: RegExpExecArray | null;
  while ((m = attrRegex.exec(notes)) !== null) {
    if (m[1]) ids.add(m[1]);
  }

  const schemeRegex = /att:\/\/([a-zA-Z0-9_-]+)/gi;
  while ((m = schemeRegex.exec(notes)) !== null) {
    if (m[1]) ids.add(m[1]);
  }

  return Array.from(ids);
}

export class AttachmentRepository {
  constructor(private db: Database.Database, private baseDirOverride?: string) {}

  private hasAttachmentsTable(): boolean {
    try {
      const row = this.db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'attachments'")
        .get();
      return Boolean(row);
    } catch {
      return false;
    }
  }

  getById(id: string): NoteAttachment | null {
    if (!this.hasAttachmentsTable()) return null;
    const row = this.db.prepare('SELECT * FROM attachments WHERE id = ?').get(id) as NoteAttachment | undefined;
    return row || null;
  }

  getBySha256(sha256: string): NoteAttachment | null {
    if (!this.hasAttachmentsTable()) return null;
    const row = this.db
      .prepare('SELECT * FROM attachments WHERE sha256 = ?')
      .get(sha256.toLowerCase()) as NoteAttachment | undefined;
    return row || null;
  }

  getAll(): NoteAttachment[] {
    if (!this.hasAttachmentsTable()) return [];
    return this.db.prepare('SELECT * FROM attachments ORDER BY created_at DESC').all() as NoteAttachment[];
  }

  hasFileOnDisk(sha256: string): boolean {
    if (!isValidSha256(sha256)) return false;
    const filePath = getImageFilePath(sha256, this.baseDirOverride);
    try {
      return fs.existsSync(filePath) && fs.statSync(filePath).size > 0;
    } catch {
      return false;
    }
  }

  hasThumbOnDisk(sha256: string): boolean {
    if (!isValidSha256(sha256)) return false;
    const filePath = getThumbFilePath(sha256, this.baseDirOverride);
    try {
      return fs.existsSync(filePath) && fs.statSync(filePath).size > 0;
    } catch {
      return false;
    }
  }

  /**
   * Сохраняет оптимизированное WebP-изображение и миниатюру с дедупликацией по SHA-256.
   */
  saveOrReuseOptimized(input: {
    fullWebp: Buffer | Uint8Array;
    thumbWebp?: Buffer | Uint8Array;
    width: number;
    height: number;
    mimeType?: string;
    preferredId?: string;
  }): { attachment: NoteAttachment; deduplicated: boolean } {
    ensureAttachmentDirs(this.baseDirOverride);

    const fullBuf = Buffer.isBuffer(input.fullWebp) ? input.fullWebp : Buffer.from(input.fullWebp);
    if (fullBuf.length === 0) {
      throw new Error('Optimized image buffer is empty');
    }

    const sha256 = computeSha256(fullBuf);
    const thumbBuf = input.thumbWebp
      ? Buffer.isBuffer(input.thumbWebp)
        ? input.thumbWebp
        : Buffer.from(input.thumbWebp)
      : null;

    const existing = this.getBySha256(sha256);
    const fullPath = getImageFilePath(sha256, this.baseDirOverride);
    const thumbPath = getThumbFilePath(sha256, this.baseDirOverride);

    if (existing) {
      if (!this.hasFileOnDisk(sha256)) {
        writeBufferAtomic(fullPath, fullBuf);
      }
      if (thumbBuf && thumbBuf.length > 0 && !this.hasThumbOnDisk(sha256)) {
        writeBufferAtomic(thumbPath, thumbBuf);
        this.db
          .prepare('UPDATE attachments SET thumb_size = ?, thumb_path = ? WHERE id = ?')
          .run(thumbBuf.length, getThumbRelativePath(sha256), existing.id);
      }
      return {
        attachment: this.getById(existing.id) || existing,
        deduplicated: true,
      };
    }

    const now = new Date().toISOString();
    const id = input.preferredId && !this.getById(input.preferredId) ? input.preferredId : `att_${sha256}`;
    const width = Math.max(1, Math.round(input.width || 1));
    const height = Math.max(1, Math.round(input.height || 1));
    const aspectRatio = Number((width / height).toFixed(6));
    const mimeType = input.mimeType || 'image/webp';

    writeBufferAtomic(fullPath, fullBuf);
    let thumbSize = 0;
    let savedThumbRel: string | null = null;
    if (thumbBuf && thumbBuf.length > 0) {
      writeBufferAtomic(thumbPath, thumbBuf);
      thumbSize = thumbBuf.length;
      savedThumbRel = getThumbRelativePath(sha256);
    }

    const record: NoteAttachment = {
      id,
      sha256,
      mime_type: mimeType,
      file_size: fullBuf.length,
      thumb_size: thumbSize,
      width,
      height,
      aspect_ratio: aspectRatio,
      storage_path: getImageRelativePath(sha256),
      thumb_path: savedThumbRel,
      created_at: now,
      updated_at: now,
    };

    this.db
      .prepare(
        `INSERT INTO attachments (
          id, sha256, mime_type, file_size, thumb_size, width, height, aspect_ratio,
          storage_path, thumb_path, created_at, updated_at
        ) VALUES (
          @id, @sha256, @mime_type, @file_size, @thumb_size, @width, @height, @aspect_ratio,
          @storage_path, @thumb_path, @created_at, @updated_at
        )`
      )
      .run(record);

    return { attachment: record, deduplicated: false };
  }

  /**
   * Сохраняет бинарный файл вложения, полученный при синхронизации или импорте, с проверкой SHA-256.
   */
  saveIncomingBinary(
    expectedSha256: string,
    data: Buffer | Uint8Array,
    meta?: Partial<Pick<NoteAttachment, 'id' | 'mime_type' | 'width' | 'height'>>
  ): NoteAttachment {
    const cleanSha = expectedSha256.toLowerCase();
    if (!isValidSha256(cleanSha)) {
      throw new Error('Invalid attachment sha256');
    }

    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
    const actualSha = computeSha256(buf);
    if (actualSha !== cleanSha) {
      throw new Error(`Attachment integrity mismatch: expected ${cleanSha}, got ${actualSha}`);
    }

    ensureAttachmentDirs(this.baseDirOverride);
    const fullPath = getImageFilePath(cleanSha, this.baseDirOverride);
    if (!this.hasFileOnDisk(cleanSha)) {
      writeBufferAtomic(fullPath, buf);
    }

    const existing = this.getBySha256(cleanSha);
    const now = new Date().toISOString();
    if (existing) {
      if (existing.file_size !== buf.length) {
        this.db
          .prepare('UPDATE attachments SET file_size = ?, updated_at = ? WHERE id = ?')
          .run(buf.length, now, existing.id);
      }
      this.relinkTasksReferencingAttachment(existing.id);
      return this.getById(existing.id)!;
    }

    const id = meta?.id && !this.getById(meta.id) ? meta.id : `att_${cleanSha}`;
    const width = Math.max(1, Math.round(meta?.width || 1));
    const height = Math.max(1, Math.round(meta?.height || 1));
    const aspectRatio = Number((width / height).toFixed(6));

    const record: NoteAttachment = {
      id,
      sha256: cleanSha,
      mime_type: meta?.mime_type || 'image/webp',
      file_size: buf.length,
      thumb_size: 0,
      width,
      height,
      aspect_ratio: aspectRatio,
      storage_path: getImageRelativePath(cleanSha),
      thumb_path: null,
      created_at: now,
      updated_at: now,
    };

    this.db
      .prepare(
        `INSERT INTO attachments (
          id, sha256, mime_type, file_size, thumb_size, width, height, aspect_ratio,
          storage_path, thumb_path, created_at, updated_at
        ) VALUES (
          @id, @sha256, @mime_type, @file_size, @thumb_size, @width, @height, @aspect_ratio,
          @storage_path, @thumb_path, @created_at, @updated_at
        )`
      )
      .run(record);

    this.relinkTasksReferencingAttachment(record.id);
    return record;
  }

  /**
   * Сохраняет или обновляет только метаданные вложения (при получении дельты синхронизации до загрузки файла).
   */
  upsertMetadataFromSync(meta: Partial<NoteAttachment> & { sha256: string }): NoteAttachment | null {
    if (!this.hasAttachmentsTable()) return null;
    const cleanSha = String(meta.sha256 || '').toLowerCase();
    if (!isValidSha256(cleanSha)) return null;

    const existing = this.getBySha256(cleanSha) || (meta.id ? this.getById(meta.id) : null);
    const now = new Date().toISOString();
    const width = Math.max(1, Math.round(meta.width || existing?.width || 1));
    const height = Math.max(1, Math.round(meta.height || existing?.height || 1));
    const aspectRatio = meta.aspect_ratio && meta.aspect_ratio > 0 ? meta.aspect_ratio : Number((width / height).toFixed(6));

    if (existing) {
      this.db
        .prepare(
          `UPDATE attachments
           SET width = ?, height = ?, aspect_ratio = ?, file_size = ?, mime_type = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(
          width,
          height,
          aspectRatio,
          meta.file_size || existing.file_size || 0,
          meta.mime_type || existing.mime_type || 'image/webp',
          meta.updated_at || now,
          existing.id
        );
      this.relinkTasksReferencingAttachment(existing.id);
      return this.getById(existing.id);
    }

    const id = meta.id || `att_${cleanSha}`;
    const record: NoteAttachment = {
      id,
      sha256: cleanSha,
      mime_type: meta.mime_type || 'image/webp',
      file_size: meta.file_size || 0,
      thumb_size: 0,
      width,
      height,
      aspect_ratio: aspectRatio,
      storage_path: meta.storage_path || getImageRelativePath(cleanSha),
      thumb_path: null,
      created_at: meta.created_at || now,
      updated_at: meta.updated_at || now,
    };

    this.db
      .prepare(
        `INSERT INTO attachments (
          id, sha256, mime_type, file_size, thumb_size, width, height, aspect_ratio,
          storage_path, thumb_path, created_at, updated_at
        ) VALUES (
          @id, @sha256, @mime_type, @file_size, @thumb_size, @width, @height, @aspect_ratio,
          @storage_path, @thumb_path, @created_at, @updated_at
        )`
      )
      .run(record);

    this.relinkTasksReferencingAttachment(record.id);
    return record;
  }

  saveThumbnail(sha256: string, thumbWebp: Buffer | Uint8Array): boolean {
    const cleanSha = sha256.toLowerCase();
    if (!isValidSha256(cleanSha)) return false;
    const buf = Buffer.isBuffer(thumbWebp) ? thumbWebp : Buffer.from(thumbWebp);
    if (buf.length === 0) return false;

    ensureAttachmentDirs(this.baseDirOverride);
    const thumbPath = getThumbFilePath(cleanSha, this.baseDirOverride);
    writeBufferAtomic(thumbPath, buf);

    const existing = this.getBySha256(cleanSha);
    if (existing) {
      this.db
        .prepare('UPDATE attachments SET thumb_size = ?, thumb_path = ? WHERE id = ?')
        .run(buf.length, getThumbRelativePath(cleanSha), existing.id);
    }
    return true;
  }

  /**
   * Синхронизирует записи task_attachments с фактическими ссылками на вложения в тексте заметки.
   */
  syncTaskAttachments(taskId: string, notes?: string | null): void {
    if (!this.hasAttachmentsTable()) return;

    const referencedIds = extractAttachmentIdsFromNotes(notes);
    const existingRows = this.db
      .prepare('SELECT attachment_id FROM task_attachments WHERE task_id = ?')
      .all(taskId) as Array<{ attachment_id: string }>;
    const currentSet = new Set(existingRows.map((r) => r.attachment_id));

    const validReferenced: string[] = [];
    const checkExistsStmt = this.db.prepare('SELECT id FROM attachments WHERE id = ?');
    for (const attId of referencedIds) {
      if (checkExistsStmt.get(attId)) {
        validReferenced.push(attId);
      }
    }
    const targetSet = new Set(validReferenced);

    const deleteStmt = this.db.prepare(
      'DELETE FROM task_attachments WHERE task_id = ? AND attachment_id = ?'
    );
    for (const oldId of currentSet) {
      if (!targetSet.has(oldId)) {
        deleteStmt.run(taskId, oldId);
      }
    }

    const now = new Date().toISOString();
    const insertStmt = this.db.prepare(
      'INSERT OR IGNORE INTO task_attachments (task_id, attachment_id, created_at) VALUES (?, ?, ?)'
    );
    for (const newId of targetSet) {
      if (!currentSet.has(newId)) {
        insertStmt.run(taskId, newId, now);
      }
    }
  }

  /**
   * При появлении нового вложения досвязывает уже существующие заметки, которые на него ссылаются.
   */
  relinkTasksReferencingAttachment(attachmentId: string): void {
    if (!this.hasAttachmentsTable()) return;
    if (!this.getById(attachmentId)) return;

    const matchingTasks = this.db
      .prepare('SELECT id FROM tasks WHERE notes LIKE ?')
      .all(`%${attachmentId}%`) as Array<{ id: string }>;

    if (matchingTasks.length === 0) return;

    const now = new Date().toISOString();
    const insertStmt = this.db.prepare(
      'INSERT OR IGNORE INTO task_attachments (task_id, attachment_id, created_at) VALUES (?, ?, ?)'
    );
    for (const row of matchingTasks) {
      insertStmt.run(row.id, attachmentId, now);
    }
  }

  /**
   * Возвращает элементы галереи «Изображения»: только уникальные изображения из активных заметок, новые сверху.
   */
  getGalleryItems(): AttachmentGalleryItem[] {
    if (!this.hasAttachmentsTable()) return [];

    const rows = this.db
      .prepare(
        `SELECT
          a.*,
          t.id as note_id,
          t.title as note_title,
          t.parent_id as note_parent_id
        FROM attachments a
        INNER JOIN task_attachments ta ON ta.attachment_id = a.id
        INNER JOIN tasks t ON t.id = ta.task_id
        WHERE t.destination = 'notes'
          AND t.status = 'active'
          AND t.deleted_at IS NULL
          AND COALESCE(t.is_container, 0) = 0
        ORDER BY a.created_at DESC, t.updated_at DESC`
      )
      .all() as Array<
      NoteAttachment & {
        note_id: string;
        note_title: string;
        note_parent_id: string | null;
      }
    >;

    const grouped = new Map<string, AttachmentGalleryItem>();
    for (const r of rows) {
      const noteRef: AttachmentGalleryNoteRef = {
        id: r.note_id,
        title: r.note_title,
        parent_id: r.note_parent_id,
      };
      const existing = grouped.get(r.id);
      if (existing) {
        if (!existing.notes.some((n) => n.id === noteRef.id)) {
          existing.notes.push(noteRef);
        }
      } else {
        grouped.set(r.id, {
          attachment: {
            id: r.id,
            sha256: r.sha256,
            mime_type: r.mime_type,
            file_size: r.file_size,
            thumb_size: r.thumb_size,
            width: r.width,
            height: r.height,
            aspect_ratio: r.aspect_ratio,
            storage_path: r.storage_path,
            thumb_path: r.thumb_path,
            created_at: r.created_at,
            updated_at: r.updated_at,
          },
          notes: [noteRef],
        });
      }
    }

    return Array.from(grouped.values());
  }

  /**
   * Возвращает перечень вложений, которые больше не используются ни в одной заметке (включая корзину).
   */
  getUnusedAttachments(minAgeMs: number = 0): NoteAttachment[] {
    if (!this.hasAttachmentsTable()) return [];
    const cutoffIso = new Date(Date.now() - Math.max(0, minAgeMs)).toISOString();

    const rows = this.db
      .prepare(
        `SELECT a.*
         FROM attachments a
         LEFT JOIN task_attachments ta ON ta.attachment_id = a.id
         WHERE ta.attachment_id IS NULL
           AND a.created_at <= ?`
      )
      .all(cutoffIso) as NoteAttachment[];

    return rows;
  }

  /**
   * Удаляет неиспользуемые записи вложений и соответствующие им физические файлы.
   * Файлы, на которые ссылается хотя бы одна заметка (в т.ч. в Корзине/Мусоре), НЕ удаляются.
   */
  cleanupUnusedAttachments(minAgeMs: number = 0): { removedCount: number; freedBytes: number } {
    let removedCount = 0;
    let freedBytes = 0;

    if (!this.hasAttachmentsTable()) {
      return { removedCount: 0, freedBytes: 0 };
    }

    // Дополнительно синхронизируем ссылки для задач, у которых notes упоминают вложения без записи в task_attachments
    const tasksWithImages = this.db
      .prepare("SELECT id, notes FROM tasks WHERE notes LIKE '%att_%' OR notes LIKE '%att://%'")
      .all() as Array<{ id: string; notes: string | null }>;
    for (const row of tasksWithImages) {
      this.syncTaskAttachments(row.id, row.notes);
    }

    const unused = this.getUnusedAttachments(minAgeMs);
    const deleteStmt = this.db.prepare('DELETE FROM attachments WHERE id = ?');

    for (const att of unused) {
      const fullPath = getImageFilePath(att.sha256, this.baseDirOverride);
      const thumbPath = getThumbFilePath(att.sha256, this.baseDirOverride);

      try {
        if (fs.existsSync(fullPath)) freedBytes += fs.statSync(fullPath).size;
      } catch {}
      try {
        if (fs.existsSync(thumbPath)) freedBytes += fs.statSync(thumbPath).size;
      } catch {}

      deleteFileSafe(fullPath);
      deleteFileSafe(thumbPath);
      deleteStmt.run(att.id);
      removedCount++;
    }

    // Также удаляем бесхозные файлы в папке images/, отсутствующие в таблице attachments
    const imagesDir = getImagesDir(this.baseDirOverride);
    if (fs.existsSync(imagesDir)) {
      const knownHashes = new Set(
        (this.db.prepare('SELECT sha256 FROM attachments').all() as Array<{ sha256: string }>).map((r) =>
          r.sha256.toLowerCase()
        )
      );
      try {
        for (const entry of fs.readdirSync(imagesDir, { withFileTypes: true })) {
          if (!entry.isFile()) continue;
          const match = entry.name.match(/^([a-f0-9]{64})\.webp$/i);
          if (!match) continue;
          const sha = match[1].toLowerCase();
          if (!knownHashes.has(sha)) {
            const p = path.join(imagesDir, entry.name);
            try {
              freedBytes += fs.statSync(p).size;
            } catch {}
            if (deleteFileSafe(p)) {
              removedCount++;
            }
            deleteFileSafe(getThumbFilePath(sha, this.baseDirOverride));
          }
        }
      } catch (err) {
        console.warn('[Attachments] Orphan scan failed:', err);
      }
    }

    return { removedCount, freedBytes };
  }

  getStorageStats(): AttachmentStorageStats {
    const dirs = ensureAttachmentDirs(this.baseDirOverride);
    const imagesDirStats = getDirectoryStats(dirs.imagesDir);
    const thumbsDirStats = getDirectoryStats(dirs.thumbsDir);
    const tmpDirStats = getDirectoryStats(dirs.tmpDir);

    const dbCountRow = this.hasAttachmentsTable()
      ? (this.db.prepare('SELECT COUNT(*) as cnt FROM attachments').get() as { cnt: number })
      : { cnt: 0 };

    const unused = this.getUnusedAttachments(0);

    const imagesCount = Math.max(imagesDirStats.count, dbCountRow?.cnt || 0);
    const imagesBytes = imagesDirStats.bytes;
    const cacheBytes = thumbsDirStats.bytes + tmpDirStats.bytes;

    return {
      imagesCount,
      imagesBytes,
      cacheBytes,
      unusedCount: unused.length,
      storagePath: dirs.baseDir,
      warningThresholdBytes: STORAGE_WARNING_THRESHOLD_BYTES,
      isLargeStorage: imagesBytes >= STORAGE_WARNING_THRESHOLD_BYTES,
    };
  }

  clearTemporaryCache(): { clearedBytes: number } {
    const result = clearThumbnailAndTempCache(this.baseDirOverride);
    if (this.hasAttachmentsTable()) {
      this.db.prepare('UPDATE attachments SET thumb_size = 0, thumb_path = NULL').run();
    }
    return result;
  }

  /**
   * Возвращает список sha256 вложений, которые упоминаются в задачах/метаданных, но отсутствуют физически на диске.
   */
  getMissingAttachmentSha256s(): string[] {
    if (!this.hasAttachmentsTable()) return [];
    const rows = this.db.prepare('SELECT sha256 FROM attachments').all() as Array<{ sha256: string }>;
    return rows.map((r) => r.sha256).filter((sha) => !this.hasFileOnDisk(sha));
  }
}
