import { NoteAttachment } from '../../../shared/types';
import { generateThumbnailFromMediaUrl } from './imageOptimizer';

export type AttachmentMetadataRecord = NoteAttachment & {
  hasFile: boolean;
  hasThumb: boolean;
};

const MAX_META_CACHE_ENTRIES = 120;
const metaCache = new Map<string, AttachmentMetadataRecord>();
const inflightMeta = new Map<string, Promise<AttachmentMetadataRecord | null>>();
const inflightThumbBackfill = new Set<string>();

export function getAttachmentMediaUrl(sha256: string, variant: 'thumb' | 'full'): string {
  const clean = String(sha256 || '').toLowerCase();
  return `gtd-media://attachment/${variant}/${clean}`;
}

function setBoundedMetaCache(id: string, record: AttachmentMetadataRecord): void {
  if (metaCache.has(id)) {
    metaCache.delete(id);
  }
  metaCache.set(id, record);
  while (metaCache.size > MAX_META_CACHE_ENTRIES) {
    const oldestKey = metaCache.keys().next().value;
    if (!oldestKey) break;
    metaCache.delete(oldestKey);
  }
}

export async function ensureAttachmentMetadata(
  attachmentId: string,
  forceRefresh: boolean = false
): Promise<AttachmentMetadataRecord | null> {
  if (!attachmentId) return null;

  if (!forceRefresh && metaCache.has(attachmentId)) {
    const cached = metaCache.get(attachmentId)!;
    // Перемещаем ключ в конец LRU, если запись актуальна и файл уже на диске
    if (cached.hasFile) {
      setBoundedMetaCache(attachmentId, cached);
      return cached;
    }
  }

  const pending = inflightMeta.get(attachmentId);
  if (pending && !forceRefresh) {
    return pending;
  }

  const req = (async () => {
    try {
      if (!window.gtdApi.getAttachmentById) return null;
      const fresh = await window.gtdApi.getAttachmentById(attachmentId);
      if (fresh) {
        setBoundedMetaCache(attachmentId, fresh);
        // Если полноразмерный файл пришёл через синхронизацию/бэкап, а миниатюра отсутствует — лениво кэшируем её
        if (fresh.hasFile && !fresh.hasThumb && !inflightThumbBackfill.has(fresh.sha256)) {
          inflightThumbBackfill.add(fresh.sha256);
          generateThumbnailFromMediaUrl(getAttachmentMediaUrl(fresh.sha256, 'full'))
            .then(async (thumbBytes) => {
              if (thumbBytes && window.gtdApi.saveThumbnailCache) {
                await window.gtdApi.saveThumbnailCache(fresh.sha256, thumbBytes);
                const latest = metaCache.get(attachmentId);
                if (latest) {
                  setBoundedMetaCache(attachmentId, { ...latest, hasThumb: true });
                }
              }
            })
            .catch(() => {})
            .finally(() => {
              inflightThumbBackfill.delete(fresh.sha256);
            });
        }
      }
      return fresh;
    } finally {
      inflightMeta.delete(attachmentId);
    }
  })();

  inflightMeta.set(attachmentId, req);
  return req;
}

export function invalidateAttachmentMemoryCache(attachmentId?: string): void {
  if (attachmentId) {
    metaCache.delete(attachmentId);
    return;
  }
  metaCache.clear();
  inflightMeta.clear();
}
