import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { initDatabase, closeDatabase } from '../../src/storage/database';
import { TaskRepository } from '../../src/storage/repositories/taskRepository';
import { AttachmentRepository, extractAttachmentIdsFromNotes } from '../../src/storage/repositories/attachmentRepository';
import { SyncRepository } from '../../src/storage/repositories/syncRepository';
import { BackupManager } from '../../src/storage/backup/backupManager';
import { parseZipBuffer, buildZipBuffer } from '../../src/storage/backup/zipArchive';
import {
  computeSha256,
  getImageFilePath,
  getThumbFilePath,
  resolveAttachmentsBaseDir,
} from '../../src/storage/attachments/attachmentStorage';
import { SyncServer } from '../../src/main/sync/syncServer';
import { buildNoteImageMarkdownTag, stripNoteImageTagsForCopy } from '../../src/renderer/src/utils/noteImageHelpers';
import { getSearchableText } from '../../src/shared/searchEngine';
import { NoteImagesGallery } from '../../src/renderer/src/components/NoteImagesGallery';
import { SettingsView } from '../../src/renderer/src/views/SettingsView';
import { ToastProvider } from '../../src/renderer/src/components/ToastNotification';

describe('Note Image Attachments Architecture', () => {
  const testDir = path.resolve(process.cwd(), '.test_attachments_data');
  const dbPath = path.join(testDir, 'gtd.db');

  beforeEach(() => {
    closeDatabase();
    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true, force: true });
    }
    fs.mkdirSync(testDir, { recursive: true });
    initDatabase(dbPath);
  });

  afterEach(async () => {
    try {
      await SyncServer.getInstance().stop();
    } catch {}
    closeDatabase();
    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true, force: true });
    }
  });

  it('deduplicates identical optimized WebP files by SHA-256 and stores outside SQLite', () => {
    const db = initDatabase(dbPath);
    const attRepo = new AttachmentRepository(db);
    const webpBytes = Buffer.from('RIFF\x00\x00\x00\x00WEBPVP8 TEST_IMAGE_PAYLOAD_1');
    const thumbBytes = Buffer.from('RIFF\x00\x00\x00\x00WEBPVP8 THUMB_1');

    const first = attRepo.saveOrReuseOptimized({
      fullWebp: webpBytes,
      thumbWebp: thumbBytes,
      width: 1600,
      height: 1200,
    });
    expect(first.deduplicated).toBe(false);
    expect(first.attachment.sha256).toBe(computeSha256(webpBytes));
    expect(first.attachment.aspect_ratio).toBeCloseTo(1600 / 1200, 4);

    const second = attRepo.saveOrReuseOptimized({
      fullWebp: webpBytes,
      thumbWebp: thumbBytes,
      width: 1600,
      height: 1200,
    });
    expect(second.deduplicated).toBe(true);
    expect(second.attachment.id).toBe(first.attachment.id);
    expect(attRepo.getAll().length).toBe(1);

    const expectedFullPath = getImageFilePath(first.attachment.sha256);
    const expectedThumbPath = getThumbFilePath(first.attachment.sha256);
    expect(fs.existsSync(expectedFullPath)).toBe(true);
    expect(fs.existsSync(expectedThumbPath)).toBe(true);
    expect(resolveAttachmentsBaseDir().startsWith(testDir)).toBe(true);
  });

  it('preserves shared image files until zero references remain across active and trashed notes', () => {
    const db = initDatabase(dbPath);
    const taskRepo = new TaskRepository(db);
    const attRepo = new AttachmentRepository(db);

    const saved = attRepo.saveOrReuseOptimized({
      fullWebp: Buffer.from('WEBP_SHARED_IMAGE'),
      thumbWebp: Buffer.from('WEBP_SHARED_THUMB'),
      width: 800,
      height: 600,
    });

    const tag = buildNoteImageMarkdownTag(saved.attachment, 480);
    expect(extractAttachmentIdsFromNotes(tag)).toEqual([saved.attachment.id]);

    const noteA = taskRepo.create({
      title: 'Note A',
      destination: 'notes',
      notes: `Text A\n\n${tag}`,
    });
    const noteB = taskRepo.create({
      title: 'Note B',
      destination: 'notes',
      notes: `Text B\n\n${tag}`,
    });

    // Удаляем изображение из первой заметки: вторая всё ещё ссылается
    taskRepo.update(noteA.id, { notes: 'Text A without image' });
    let cleanup = attRepo.cleanupUnusedAttachments(0);
    expect(cleanup.removedCount).toBe(0);
    expect(attRepo.hasFileOnDisk(saved.attachment.sha256)).toBe(true);

    // Перемещаем вторую заметку в корзину (soft delete): файл должен сохраняться
    taskRepo.delete(noteB.id, false);
    cleanup = attRepo.cleanupUnusedAttachments(0);
    expect(cleanup.removedCount).toBe(0);
    expect(attRepo.hasFileOnDisk(saved.attachment.sha256)).toBe(true);

    // Окончательно удаляем вторую заметку: физические файлы должны быть очищены
    taskRepo.delete(noteB.id, true);
    expect(attRepo.getById(saved.attachment.id)).toBeNull();
    expect(attRepo.hasFileOnDisk(saved.attachment.sha256)).toBe(false);
    expect(attRepo.hasThumbOnDisk(saved.attachment.sha256)).toBe(false);
  });

  it('builds deduplicated gallery items sorted newest first and excludes trashed/completed notes', () => {
    const db = initDatabase(dbPath);
    const taskRepo = new TaskRepository(db);
    const attRepo = new AttachmentRepository(db);

    const older = attRepo.saveOrReuseOptimized({
      fullWebp: Buffer.from('IMG_OLDER'),
      width: 1000,
      height: 500,
    }).attachment;
    const newer = attRepo.saveOrReuseOptimized({
      fullWebp: Buffer.from('IMG_NEWER'),
      width: 1200,
      height: 900,
    }).attachment;

    db.prepare('UPDATE attachments SET created_at = ? WHERE id = ?').run('2026-01-01T10:00:00.000Z', older.id);
    db.prepare('UPDATE attachments SET created_at = ? WHERE id = ?').run('2026-01-02T10:00:00.000Z', newer.id);

    const n1 = taskRepo.create({
      title: 'First Note',
      destination: 'notes',
      notes: buildNoteImageMarkdownTag(older, 320),
    });
    const n2 = taskRepo.create({
      title: 'Second Note',
      destination: 'notes',
      notes: `${buildNoteImageMarkdownTag(older)}\n\n${buildNoteImageMarkdownTag(newer)}`,
    });
    const trashedNote = taskRepo.create({
      title: 'Trashed Note',
      destination: 'notes',
      notes: buildNoteImageMarkdownTag(newer),
    });
    taskRepo.delete(trashedNote.id, false);

    const gallery = attRepo.getGalleryItems();
    expect(gallery.length).toBe(2);
    expect(gallery[0].attachment.id).toBe(newer.id);
    expect(gallery[0].notes.map((n) => n.id)).toEqual([n2.id]);
    expect(gallery[1].attachment.id).toBe(older.id);
    expect(gallery[1].notes.map((n) => n.id).sort()).toEqual([n1.id, n2.id].sort());
  });

  it('clears temporary thumbnail cache without deleting saved images or DB links', () => {
    const db = initDatabase(dbPath);
    const taskRepo = new TaskRepository(db);
    const attRepo = new AttachmentRepository(db);

    const saved = attRepo.saveOrReuseOptimized({
      fullWebp: Buffer.from('KEEP_FULL_IMAGE_BYTES'),
      thumbWebp: Buffer.from('TEMP_THUMB_BYTES'),
      width: 1920,
      height: 1080,
    }).attachment;

    taskRepo.create({
      title: 'Keep Note',
      destination: 'notes',
      notes: buildNoteImageMarkdownTag(saved, 640),
    });

    const before = attRepo.getStorageStats();
    expect(before.imagesCount).toBe(1);
    expect(before.imagesBytes).toBeGreaterThan(0);
    expect(before.cacheBytes).toBeGreaterThan(0);

    const cleared = attRepo.clearTemporaryCache();
    expect(cleared.clearedBytes).toBeGreaterThan(0);

    const after = attRepo.getStorageStats();
    expect(after.imagesCount).toBe(1);
    expect(after.imagesBytes).toBe(before.imagesBytes);
    expect(after.cacheBytes).toBe(0);
    expect(attRepo.hasFileOnDisk(saved.sha256)).toBe(true);
    expect(attRepo.getGalleryItems().length).toBe(1);
  });

  it('strips image attachment HTML from search indexing and plain-text note copying', () => {
    const tag = `<img src="att://att_${'a'.repeat(64)}" data-attachment-id="att_${'a'.repeat(64)}" data-sha256="${'a'.repeat(64)}" data-width="480" data-aspect-ratio="1.5" alt="image" />`;
    const notes = `Hello project\n\n${tag}\n\nNext paragraph`;

    const searchable = getSearchableText({ title: 'Title', notes });
    expect(searchable).toContain('Hello project');
    expect(searchable).not.toContain('data-sha256');
    expect(searchable).not.toContain('att://');

    const copiedRu = stripNoteImageTagsForCopy(notes, 'ru');
    expect(copiedRu).toContain('[Изображение]');
    expect(copiedRu).not.toContain('data-attachment-id');
  });

  it('exports full ZIP backup with attachments and verifies SHA-256 before restoring', () => {
    const db = initDatabase(dbPath);
    const taskRepo = new TaskRepository(db);
    const attRepo = new AttachmentRepository(db);

    const payload = Buffer.from('WEBP_BACKUP_PAYLOAD_XYZ');
    const saved = attRepo.saveOrReuseOptimized({
      fullWebp: payload,
      thumbWebp: Buffer.from('WEBP_BACKUP_THUMB'),
      width: 1280,
      height: 720,
    }).attachment;

    const note = taskRepo.create({
      title: 'Backup Note',
      destination: 'notes',
      notes: buildNoteImageMarkdownTag(saved, 400),
    });

    const zipPath = path.join(testDir, 'export.zip');
    BackupManager.exportToFile(zipPath);
    expect(fs.existsSync(zipPath)).toBe(true);

    const entries = parseZipBuffer(fs.readFileSync(zipPath));
    expect(entries.some((e) => e.name === 'gtd.db')).toBe(true);
    expect(entries.some((e) => e.name === 'manifest.json')).toBe(true);
    expect(entries.some((e) => e.name === `attachments/images/${saved.sha256}.webp`)).toBe(true);

    // Повреждаем бинарный файл внутри копии ZIP и проверяем, что импорт отвергается до перезаписи live-БД
    const corruptedEntries = entries.map((e) =>
      e.name.startsWith('attachments/images/') ? { ...e, data: Buffer.from('CORRUPTED_BYTES') } : e
    );
    const corruptedZip = path.join(testDir, 'corrupted.zip');
    fs.writeFileSync(corruptedZip, buildZipBuffer(corruptedEntries));

    taskRepo.create({ title: 'Live Task After Export', destination: 'inbox' });
    expect(() => BackupManager.restoreBackup(corruptedZip)).toThrow();
    expect(new TaskRepository(initDatabase(dbPath)).getAll().some((t) => t.title === 'Live Task After Export')).toBe(true);

    // Удаляем всё и восстанавливаем из валидного ZIP-архива
    taskRepo.delete(note.id, true);
    expect(attRepo.hasFileOnDisk(saved.sha256)).toBe(false);

    const ok = BackupManager.restoreBackup(zipPath);
    expect(ok).toBe(true);

    const restoredDb = initDatabase(dbPath);
    const restoredTasks = new TaskRepository(restoredDb).getAll();
    expect(restoredTasks.some((t) => t.title === 'Backup Note')).toBe(true);
    expect(restoredTasks.some((t) => t.title === 'Live Task After Export')).toBe(false);
    expect(new AttachmentRepository(restoredDb).hasFileOnDisk(saved.sha256)).toBe(true);
    expect(new AttachmentRepository(restoredDb).getGalleryItems().length).toBe(1);
  });

  it('supports attachment metadata delta sync, check, SHA-256 verified upload, and resumable Range download', async () => {
    const port = 52499;
    const server = SyncServer.getInstance();
    await server.start(port);
    const session = await server.createPairingSession();

    const pairRes = await fetch(`http://127.0.0.1:${port}/api/v1/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secretToken: session.secretToken, deviceName: 'Android Pixel' }),
    });
    expect(pairRes.status).toBe(200);
    const { authToken } = await pairRes.json();

    const rawBytes = Buffer.from('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ');
    const sha256 = computeSha256(rawBytes);
    const attId = `att_${sha256}`;

    // 1. Клиент отправляет задачу + метаданные вложения до загрузки бинарника
    const syncRes = await fetch(`http://127.0.0.1:${port}/api/v1/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({
        protocolVersion: 1,
        lastSyncedAt: null,
        clientChanges: {
          tasks: [
            {
              id: 'mobile_note_1',
              title: 'Mobile Note With Photo',
              notes: `<img src="att://${attId}" data-attachment-id="${attId}" data-sha256="${sha256}" data-width="300" data-aspect-ratio="1.5" alt="image" />`,
              destination: 'notes',
              status: 'active',
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            },
          ],
          projects: [],
          tombstones: [],
          attachments: [
            {
              id: attId,
              sha256,
              mime_type: 'image/webp',
              file_size: rawBytes.length,
              width: 1200,
              height: 800,
              aspect_ratio: 1.5,
            },
          ],
        },
      }),
    });
    expect(syncRes.status).toBe(200);
    const syncJson = await syncRes.json();
    expect(syncJson.neededAttachmentSha256s).toContain(sha256);

    // 2. Проверка наличия через /api/v1/attachments/check
    const checkRes = await fetch(`http://127.0.0.1:${port}/api/v1/attachments/check`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ sha256s: [sha256] }),
    });
    const checkJson = await checkRes.json();
    expect(checkJson.missing).toEqual([sha256]);
    expect(checkJson.existing).toEqual([]);

    // 3. Попытка загрузить поддельные байты с чужим SHA-256 должна отклоняться (400)
    const badUpload = await fetch(`http://127.0.0.1:${port}/api/v1/attachments`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${authToken}`,
        'Content-Type': 'application/octet-stream',
        'X-Attachment-Sha256': sha256,
        'X-Attachment-Id': attId,
      },
      body: Buffer.from('WRONG_CONTENT'),
    });
    expect(badUpload.status).toBe(400);

    // 4. Загрузка валидного бинарника
    const okUpload = await fetch(`http://127.0.0.1:${port}/api/v1/attachments`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${authToken}`,
        'Content-Type': 'application/octet-stream',
        'X-Attachment-Sha256': sha256,
        'X-Attachment-Id': attId,
        'X-Attachment-Width': '1200',
        'X-Attachment-Height': '800',
        'X-Attachment-Mime': 'image/webp',
      },
      body: rawBytes,
    });
    expect(okUpload.status).toBe(200);
    const okUploadJson = await okUpload.json();
    expect(okUploadJson.status).toBe('ok');

    // Повторный check показывает, что файл уже есть
    const checkAfter = await fetch(`http://127.0.0.1:${port}/api/v1/attachments/check`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ sha256s: [sha256] }),
    });
    expect((await checkAfter.json()).existing).toEqual([sha256]);

    // 5. Докачка (Range) через GET /api/v1/attachments/:sha256
    const rangeRes = await fetch(`http://127.0.0.1:${port}/api/v1/attachments/${sha256}?variant=full`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${authToken}`,
        Range: 'bytes=0-9',
      },
    });
    expect(rangeRes.status).toBe(206);
    expect(rangeRes.headers.get('content-range')).toBe(`bytes 0-9/${rawBytes.length}`);
    const chunk = Buffer.from(await rangeRes.arrayBuffer());
    expect(chunk.toString()).toBe('0123456789');
  });

  it('renders NoteImagesGallery empty state and SettingsView Storage section in RU and EN', () => {
    (global as any).window = {
      gtdApi: {},
      matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
    };
    (global as any).localStorage = { getItem: () => null, setItem: () => {} };

    const galleryRu = renderToString(
      React.createElement(NoteImagesGallery, { language: 'ru', onOpenNote: () => {} })
    );
    expect(galleryRu).toBeTruthy();

    const settingsRu = renderToString(
      React.createElement(
        ToastProvider,
        null,
        React.createElement(SettingsView, {
          theme: 'system',
          onThemeChange: () => {},
          language: 'ru',
          onLanguageChange: () => {},
        })
      )
    );
    expect(settingsRu).toContain('Хранилище');
    expect(settingsRu).toContain('Очистить временный кэш');

    const settingsEn = renderToString(
      React.createElement(
        ToastProvider,
        null,
        React.createElement(SettingsView, {
          theme: 'system',
          onThemeChange: () => {},
          language: 'en',
          onLanguageChange: () => {},
        })
      )
    );
    expect(settingsEn).toContain('Storage');
    expect(settingsEn).toContain('Clear temporary cache');
  });

  it('allows gtd-media: and blob: in renderer Content-Security-Policy for images', () => {
    const htmlPath = path.resolve(process.cwd(), 'src/renderer/index.html');
    const html = fs.readFileSync(htmlPath, 'utf8');
    expect(html).toContain('img-src');
    expect(html).toContain('gtd-media:');
    expect(html).toContain('blob:');
  });
});
