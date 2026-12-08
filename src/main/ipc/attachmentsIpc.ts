import { ipcMain, dialog, clipboard, BrowserWindow } from 'electron';
import fs from 'fs';
import path from 'path';
import { getDatabase } from '../../storage/database';
import { AttachmentRepository } from '../../storage/repositories/attachmentRepository';
import { PickedImageFile } from '../../shared/types';

const ALLOWED_IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.avif']);
const MAX_SOURCE_IMAGE_BYTES = 50 * 1024 * 1024; // 50 MB guard against malformed inputs

function getMimeFromExt(ext: string): string {
  switch (ext.toLowerCase()) {
    case '.png':
      return 'image/png';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.webp':
      return 'image/webp';
    case '.gif':
      return 'image/gif';
    case '.bmp':
      return 'image/bmp';
    case '.avif':
      return 'image/avif';
    default:
      return 'application/octet-stream';
  }
}

function getExtFromMime(mime: string): string {
  switch (mime.toLowerCase()) {
    case 'image/png':
      return 'png';
    case 'image/jpeg':
    case 'image/jpg':
      return 'jpg';
    case 'image/webp':
      return 'webp';
    case 'image/gif':
      return 'gif';
    case 'image/bmp':
      return 'bmp';
    case 'image/avif':
      return 'avif';
    default:
      return 'png';
  }
}

function readPickedFile(filePath: string): PickedImageFile | null {
  const ext = path.extname(filePath).toLowerCase();
  if (!ALLOWED_IMAGE_EXTENSIONS.has(ext)) {
    return null;
  }
  const stat = fs.statSync(filePath);
  if (!stat.isFile() || stat.size === 0) {
    return null;
  }
  if (stat.size > MAX_SOURCE_IMAGE_BYTES) {
    throw new Error(`FILE_TOO_LARGE:${path.basename(filePath)}`);
  }
  const buf = fs.readFileSync(filePath);
  return {
    fileName: path.basename(filePath),
    mimeType: getMimeFromExt(ext),
    size: buf.length,
    bytes: new Uint8Array(buf),
  };
}

function getRepo(): AttachmentRepository {
  return new AttachmentRepository(getDatabase());
}

export function registerAttachmentsIpc(): void {
  ipcMain.handle('attachments:pickFiles', async () => {
    const win = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
    const result = await dialog.showOpenDialog(win, {
      title: 'Выбор изображений',
      properties: ['openFile', 'multiSelections'],
      filters: [
        {
          name: 'Изображения',
          extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif'],
        },
      ],
    });

    if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
      return [];
    }

    const picked: PickedImageFile[] = [];
    for (const filePath of result.filePaths) {
      const fileData = readPickedFile(filePath);
      if (fileData) {
        picked.push(fileData);
      }
    }
    return picked;
  });

  ipcMain.handle('attachments:readClipboard', async (): Promise<PickedImageFile | null> => {
    try {
      const items = await clipboard.read();
      for (const item of items) {
        const imgType = item.types.find((t) => t.toLowerCase().startsWith('image/'));
        if (imgType) {
          const payload = await item.getType(imgType);
          if (payload && typeof (payload as Blob).arrayBuffer === 'function') {
            const arrayBuf = await (payload as Blob).arrayBuffer();
            if (arrayBuf.byteLength > MAX_SOURCE_IMAGE_BYTES) {
              throw new Error('FILE_TOO_LARGE:clipboard');
            }
            if (arrayBuf.byteLength > 0) {
              return {
                fileName: `clipboard-${Date.now()}.${getExtFromMime(imgType)}`,
                mimeType: imgType,
                size: arrayBuf.byteLength,
                bytes: new Uint8Array(arrayBuf),
              };
            }
          }
        }

        // Fallback: image file copied in Windows Explorer via osclipboard FileNameW
        const fileNameWType = item.types.find((t) => t.includes('FileNameW'));
        if (fileNameWType) {
          const payload = await item.getType(fileNameWType);
          if (payload && typeof (payload as Blob).arrayBuffer === 'function') {
            const buf = Buffer.from(await (payload as Blob).arrayBuffer());
            const decoded = buf.toString('utf16le').replace(/\0.*$/, '').trim();
            if (decoded && fs.existsSync(decoded)) {
              const fileData = readPickedFile(decoded);
              if (fileData) return fileData;
            }
          }
        }
      }
    } catch (err: any) {
      if (String(err?.message || '').includes('FILE_TOO_LARGE')) {
        throw err;
      }
    }

    return null;
  });

  ipcMain.handle(
    'attachments:saveOptimized',
    async (
      _,
      payload: {
        fullWebp: Uint8Array;
        thumbWebp?: Uint8Array;
        width: number;
        height: number;
        mimeType?: string;
      }
    ) => {
      if (!payload || !payload.fullWebp || payload.fullWebp.length === 0) {
        throw new Error('EMPTY_IMAGE_PAYLOAD');
      }
      return getRepo().saveOrReuseOptimized({
        fullWebp: payload.fullWebp,
        thumbWebp: payload.thumbWebp,
        width: payload.width,
        height: payload.height,
        mimeType: payload.mimeType || 'image/webp',
      });
    }
  );

  ipcMain.handle(
    'attachments:saveThumb',
    async (_, sha256: string, thumbWebp: Uint8Array): Promise<boolean> => {
      if (!sha256 || !thumbWebp || thumbWebp.length === 0) return false;
      return getRepo().saveThumbnail(sha256, thumbWebp);
    }
  );

  ipcMain.handle('attachments:getById', async (_, id: string) => {
    const repo = getRepo();
    const att = repo.getById(id);
    if (!att) return null;
    return {
      ...att,
      hasFile: repo.hasFileOnDisk(att.sha256),
      hasThumb: repo.hasThumbOnDisk(att.sha256),
    };
  });

  ipcMain.handle('attachments:getGallery', async () => {
    return getRepo().getGalleryItems();
  });

  ipcMain.handle('attachments:getStorageStats', async () => {
    return getRepo().getStorageStats();
  });

  ipcMain.handle('attachments:clearCache', async () => {
    return getRepo().clearTemporaryCache();
  });

  ipcMain.handle('attachments:cleanupUnused', async (_, minAgeMs?: number) => {
    return getRepo().cleanupUnusedAttachments(typeof minAgeMs === 'number' ? minAgeMs : 0);
  });
}
