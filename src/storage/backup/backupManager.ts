import fs from 'fs';
import os from 'os';
import path from 'path';
import Database from 'better-sqlite3';
import { getDatabasePath, closeDatabase, initDatabase } from '../database';
import {
  clearThumbnailAndTempCache,
  computeSha256,
  ensureAttachmentDirs,
  getImageFilePath,
  getImageRelativePath,
  isValidSha256,
  resolveAttachmentsBaseDir,
  writeBufferAtomic,
} from '../attachments/attachmentStorage';
import { buildZipBuffer, parseZipBuffer, ZipEntryInput } from './zipArchive';
import { NoteAttachment } from '../../shared/types';
import { AttachmentRepository } from '../repositories/attachmentRepository';

export interface BackupManifest {
  version: number;
  exportedAt: string;
  dbFile: string;
  attachments: Array<{
    id: string;
    sha256: string;
    fileSize: number;
    width: number;
    height: number;
    mimeType: string;
    archivePath: string;
  }>;
}

function isZipFile(filePath: string): boolean {
  const fd = fs.openSync(filePath, 'r');
  try {
    const header = Buffer.alloc(4);
    const bytesRead = fs.readSync(fd, header, 0, 4, 0);
    return bytesRead === 4 && header.readUInt32LE(0) === 0x04034b50;
  } finally {
    fs.closeSync(fd);
  }
}

export class BackupManager {
  static exportToFile(targetFilePath: string): string {
    const dbPath = getDatabasePath();
    if (!fs.existsSync(dbPath)) {
      throw new Error(`Database file at ${dbPath} does not exist`);
    }

    const targetDir = path.dirname(targetFilePath);
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
    }

    if (fs.existsSync(targetFilePath)) {
      fs.unlinkSync(targetFilePath);
    }

    // Legacy режим: прямой экспорт только SQLite-файла (.db)
    if (targetFilePath.toLowerCase().endsWith('.db')) {
      const db = new Database(dbPath);
      try {
        db.prepare('VACUUM INTO ?').run(targetFilePath);
      } finally {
        db.close();
      }
      return targetFilePath;
    }

    // Полный экспорт (ZIP: gtd.db + manifest.json + полноценные изображения)
    const stagingDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gtd-export-'));
    const tempDbPath = path.join(stagingDir, 'gtd.db');

    try {
      const sourceDb = new Database(dbPath);
      try {
        sourceDb.prepare('VACUUM INTO ?').run(tempDbPath);
      } finally {
        sourceDb.close();
      }

      const entries: ZipEntryInput[] = [
        {
          name: 'gtd.db',
          data: fs.readFileSync(tempDbPath),
          compress: true,
        },
      ];

      const manifest: BackupManifest = {
        version: 1,
        exportedAt: new Date().toISOString(),
        dbFile: 'gtd.db',
        attachments: [],
      };

      const attachmentsBaseDir = resolveAttachmentsBaseDir();
      const snapshotDb = new Database(tempDbPath, { readonly: true });
      try {
        const hasTable = snapshotDb
          .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'attachments'")
          .get();
        if (hasTable) {
          const rows = snapshotDb.prepare('SELECT * FROM attachments ORDER BY created_at ASC').all() as NoteAttachment[];
          for (const att of rows) {
            const cleanSha = (att.sha256 || '').toLowerCase();
            if (!isValidSha256(cleanSha)) continue;
            const fullPath = getImageFilePath(cleanSha, attachmentsBaseDir);
            if (!fs.existsSync(fullPath)) continue;

            const imgBuf = fs.readFileSync(fullPath);
            const actualSha = computeSha256(imgBuf);
            if (actualSha !== cleanSha) {
              throw new Error(`Cannot export corrupted attachment (${cleanSha})`);
            }

            const archivePath = `attachments/${getImageRelativePath(cleanSha)}`;
            entries.push({
              name: archivePath,
              data: imgBuf,
              compress: false, // WebP уже сжат
            });
            manifest.attachments.push({
              id: att.id,
              sha256: cleanSha,
              fileSize: imgBuf.length,
              width: att.width,
              height: att.height,
              mimeType: att.mime_type || 'image/webp',
              archivePath,
            });
          }
        }
      } finally {
        snapshotDb.close();
      }

      entries.push({
        name: 'manifest.json',
        data: Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'),
        compress: true,
      });

      const zipBuf = buildZipBuffer(entries);
      writeBufferAtomic(targetFilePath, zipBuf);
      return targetFilePath;
    } finally {
      try {
        fs.rmSync(stagingDir, { recursive: true, force: true });
      } catch {}
    }
  }

  static createBackup(targetDirectory?: string): string {
    const dbPath = getDatabasePath();
    if (!fs.existsSync(dbPath)) {
      throw new Error(`Database file at ${dbPath} does not exist`);
    }

    const backupDir = targetDirectory || path.join(path.dirname(dbPath), 'backups');
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupFileName = `gtd-backup-${timestamp}.zip`;
    const backupFilePath = path.join(backupDir, backupFileName);

    return this.exportToFile(backupFilePath);
  }

  static restoreBackup(backupFilePath: string): boolean {
    if (!fs.existsSync(backupFilePath)) {
      throw new Error(`Backup file ${backupFilePath} not found`);
    }

    const currentDbPath = getDatabasePath();

    // Восстановление из полного ZIP-архива (БД + изображения)
    if (isZipFile(backupFilePath)) {
      const zipBuf = fs.readFileSync(backupFilePath);
      const entries = parseZipBuffer(zipBuf);
      const entryMap = new Map<string, Buffer>();
      for (const e of entries) {
        entryMap.set(e.name.replace(/\\/g, '/'), e.data);
      }

      const dbBuf = entryMap.get('gtd.db');
      if (!dbBuf) {
        throw new Error('Invalid backup archive: gtd.db is missing');
      }

      const stagingDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gtd-restore-'));
      const stagedDbPath = path.join(stagingDir, 'gtd.db');

      try {
        fs.writeFileSync(stagedDbPath, dbBuf);

        // Валидируем БД и проверяем целостность ВСЕХ привязанных файлов ДО перезаписи рабочей базы
        const testDb = new Database(stagedDbPath, { readonly: true });
        const verifiedImages = new Map<string, Buffer>();

        try {
          const tableCheck = testDb.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='tasks'").get();
          if (!tableCheck) {
            throw new Error('Invalid backup file: "tasks" table is missing');
          }

          const hasAttachmentsTable = testDb
            .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='attachments'")
            .get();

          if (hasAttachmentsTable) {
            const manifestRaw = entryMap.get('manifest.json');
            let manifestMap = new Map<string, string>();
            if (manifestRaw) {
              try {
                const parsed = JSON.parse(manifestRaw.toString('utf8')) as BackupManifest;
                for (const m of parsed.attachments || []) {
                  manifestMap.set(m.sha256.toLowerCase(), m.archivePath);
                }
              } catch {}
            }

            const dbAttachments = testDb.prepare('SELECT * FROM attachments').all() as NoteAttachment[];
            const linkedRows = testDb.prepare('SELECT DISTINCT attachment_id FROM task_attachments').all() as Array<{
              attachment_id: string;
            }>;
            const linkedIds = new Set(linkedRows.map((r) => r.attachment_id));

            for (const att of dbAttachments) {
              const cleanSha = (att.sha256 || '').toLowerCase();
              const archivePath =
                manifestMap.get(cleanSha) || `attachments/${getImageRelativePath(cleanSha)}`;
              const imgBuf = entryMap.get(archivePath) || entryMap.get(getImageRelativePath(cleanSha));

              if (!imgBuf) {
                if (linkedIds.has(att.id)) {
                  throw new Error(`Backup integrity error: missing image file for linked attachment ${att.id}`);
                }
                continue;
              }

              const actualSha = computeSha256(imgBuf);
              if (actualSha !== cleanSha) {
                throw new Error(
                  `Backup integrity error: SHA-256 mismatch for ${att.id} (expected ${cleanSha}, got ${actualSha})`
                );
              }
              verifiedImages.set(cleanSha, imgBuf);
            }
          }
        } finally {
          testDb.close();
        }

        // Переключаем рабочую БД и восстанавливаем все файлы вложений
        closeDatabase();
        fs.copyFileSync(stagedDbPath, currentDbPath);

        const walFile = `${currentDbPath}-wal`;
        const shmFile = `${currentDbPath}-shm`;
        if (fs.existsSync(walFile)) fs.unlinkSync(walFile);
        if (fs.existsSync(shmFile)) fs.unlinkSync(shmFile);

        const attachmentsBaseDir = resolveAttachmentsBaseDir();
        ensureAttachmentDirs(attachmentsBaseDir);
        clearThumbnailAndTempCache(attachmentsBaseDir);

        for (const [sha, buf] of verifiedImages.entries()) {
          writeBufferAtomic(getImageFilePath(sha, attachmentsBaseDir), buf);
        }

        const liveDb = initDatabase(currentDbPath);

        // Перепроверяем связи task_attachments для всех заметок с изображениями
        const attRepo = new AttachmentRepository(liveDb, attachmentsBaseDir);
        const notesWithImages = liveDb
          .prepare("SELECT id, notes FROM tasks WHERE notes LIKE '%att_%' OR notes LIKE '%att://%'")
          .all() as Array<{ id: string; notes: string | null }>;
        for (const row of notesWithImages) {
          attRepo.syncTaskAttachments(row.id, row.notes);
        }

        return true;
      } finally {
        try {
          fs.rmSync(stagingDir, { recursive: true, force: true });
        } catch {}
      }
    }

    // Legacy режим восстановления одиночного .db файла
    const testDb = new Database(backupFilePath, { readonly: true });
    try {
      const tableCheck = testDb.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='tasks'").get();
      if (!tableCheck) {
        throw new Error('Invalid backup file: "tasks" table is missing');
      }
    } finally {
      testDb.close();
    }

    closeDatabase();
    fs.copyFileSync(backupFilePath, currentDbPath);

    const walFile = `${currentDbPath}-wal`;
    const shmFile = `${currentDbPath}-shm`;
    if (fs.existsSync(walFile)) fs.unlinkSync(walFile);
    if (fs.existsSync(shmFile)) fs.unlinkSync(shmFile);

    initDatabase(currentDbPath);
    return true;
  }
}
