import React, { useEffect, useState, useCallback } from 'react';
import { Image as ImageIcon, FileText, Loader2, RefreshCw } from 'lucide-react';
import { AttachmentGalleryItem } from '../../../shared/types';
import { Language } from '../i18n/translations';
import { getAttachmentMediaUrl } from '../utils/imageCache';
import { formatBytes } from '../utils/noteImageHelpers';
import { ImageLightboxModal, LightboxImageTarget } from './ImageLightboxModal';

interface NoteImagesGalleryProps {
  language?: Language;
  onOpenNote: (noteId: string) => void;
  refreshTrigger?: any;
}

export const NoteImagesGallery: React.FC<NoteImagesGalleryProps> = ({
  language = 'ru',
  onOpenNote,
  refreshTrigger,
}) => {
  const isEn = language === 'en';
  const [items, setItems] = useState<AttachmentGalleryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [lightboxImage, setLightboxImage] = useState<LightboxImageTarget | null>(null);
  const [failedThumbShas, setFailedThumbShas] = useState<Record<string, boolean>>({});
  const [failedFullShas, setFailedFullShas] = useState<Record<string, boolean>>({});

  const loadGallery = useCallback(async () => {
    if (!window.gtdApi?.getAttachmentGallery) {
      setItems([]);
      setLoading(false);
      return;
    }
    try {
      const data = await window.gtdApi.getAttachmentGallery();
      setItems(Array.isArray(data) ? data : []);
      setFailedThumbShas({});
      setFailedFullShas({});
    } catch (err) {
      console.error('Failed to load attachment gallery:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadGallery();
  }, [loadGallery, refreshTrigger]);

  useEffect(() => {
    const unsub = window.gtdApi?.onDataChanged?.(() => {
      loadGallery();
    });
    return () => {
      if (typeof unsub === 'function') unsub();
    };
  }, [loadGallery]);

  if (loading) {
    return (
      <div className="h-64 flex flex-col items-center justify-center text-zinc-400">
        <Loader2 className="w-7 h-7 animate-spin mb-2 text-emerald-500" />
        <span className="text-xs">{isEn ? 'Loading images...' : 'Загрузка изображений...'}</span>
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="h-64 flex flex-col items-center justify-center text-center p-8 border-2 border-dashed border-zinc-200 dark:border-zinc-800 rounded-3xl bg-white/60 dark:bg-[#222222]">
        <div className="w-14 h-14 rounded-2xl bg-zinc-100 dark:bg-[#282828] flex items-center justify-center text-zinc-400 mb-3 shadow-sm">
          <ImageIcon className="w-7 h-7" />
        </div>
        <p className="text-sm font-medium text-zinc-600 dark:text-zinc-300 max-w-md">
          {isEn
            ? 'Images from your notes will appear here'
            : 'Здесь будут отображаться изображения из ваших заметок'}
        </p>
      </div>
    );
  }

  return (
    <>
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
        {items.map((item) => {
          const att = item.attachment;
          const sha = att.sha256.toLowerCase();
          const useFullFallback = Boolean(failedThumbShas[sha]);
          const isMissing = Boolean(failedFullShas[sha]);
          const imgSrc = getAttachmentMediaUrl(sha, useFullFallback ? 'full' : 'thumb');

          return (
            <div
              key={att.id}
              className="group rounded-2xl bg-white dark:bg-[#222222] border border-zinc-200 dark:border-zinc-800 overflow-hidden shadow-xs hover:shadow-md hover:border-zinc-300 dark:hover:border-zinc-600 transition-all flex flex-col"
            >
              {/* Миниатюра изображения (клик открывает полный просмотр) */}
              <button
                type="button"
                onClick={() => {
                  if (!isMissing) {
                    setLightboxImage({
                      sha256: sha,
                      alt: item.notes[0]?.title || 'image',
                      width: att.width,
                      height: att.height,
                    });
                  }
                }}
                className="relative aspect-4/3 w-full bg-zinc-100 dark:bg-[#191919] overflow-hidden cursor-pointer flex items-center justify-center"
              >
                {isMissing ? (
                  <div className="flex flex-col items-center justify-center p-3 text-center text-zinc-400">
                    <RefreshCw className="w-5 h-5 mb-1.5 animate-spin" />
                    <span className="text-[11px]">
                      {isEn ? 'Waiting for sync...' : 'Ожидает синхронизации...'}
                    </span>
                  </div>
                ) : (
                  <img
                    src={imgSrc}
                    alt={item.notes[0]?.title || 'image'}
                    loading="lazy"
                    onError={() => {
                      if (!useFullFallback) {
                        setFailedThumbShas((prev) => ({ ...prev, [sha]: true }));
                      } else {
                        setFailedFullShas((prev) => ({ ...prev, [sha]: true }));
                      }
                    }}
                    className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                    draggable={false}
                  />
                )}

                <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded-md bg-black/65 text-white text-[10px] font-mono backdrop-blur-xs">
                  {att.width}×{att.height} • {formatBytes(att.file_size, language)}
                </span>
              </button>

              {/* Ссылки на заметки, в которых используется изображение */}
              <div className="p-2.5 flex flex-wrap gap-1.5 bg-white dark:bg-[#222222] border-t border-zinc-100 dark:border-zinc-800">
                {item.notes.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => onOpenNote(n.id)}
                    className="inline-flex items-center space-x-1 max-w-full px-2 py-1 rounded-lg bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-[11px] font-medium text-zinc-700 dark:text-zinc-200 transition-colors cursor-pointer"
                    title={n.title}
                  >
                    <FileText className="w-3 h-3 text-zinc-400 shrink-0" />
                    <span className="truncate">{n.title || (isEn ? 'Untitled note' : 'Без названия')}</span>
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <ImageLightboxModal
        image={lightboxImage}
        onClose={() => setLightboxImage(null)}
        language={language}
      />
    </>
  );
};
