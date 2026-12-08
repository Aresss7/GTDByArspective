import React, { useEffect, useState } from 'react';
import { X, ImageOff, Loader2 } from 'lucide-react';
import { ModalPortal } from './ModalPortal';
import { getAttachmentMediaUrl } from '../utils/imageCache';
import { Language } from '../i18n/translations';

export interface LightboxImageTarget {
  sha256: string;
  alt?: string;
  width?: number;
  height?: number;
}

interface ImageLightboxModalProps {
  image: LightboxImageTarget | null;
  onClose: () => void;
  language?: Language;
}

export const ImageLightboxModal: React.FC<ImageLightboxModalProps> = ({
  image,
  onClose,
  language = 'ru',
}) => {
  const isEn = language === 'en';
  const [status, setStatus] = useState<'loading' | 'loaded' | 'error'>('loading');

  useEffect(() => {
    if (!image) return;
    setStatus('loading');
  }, [image?.sha256]);

  useEffect(() => {
    if (!image) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [image, onClose]);

  if (!image) return null;

  const fullUrl = getAttachmentMediaUrl(image.sha256, 'full');

  return (
    <ModalPortal>
      <div
        onClick={onClose}
        className="fixed inset-0 z-[100] bg-black/85 backdrop-blur-sm flex items-center justify-center p-6 animate-fadeIn select-none"
      >
        {/* Top bar */}
        <div
          onClick={(e) => e.stopPropagation()}
          className="fixed top-4 right-4 left-4 flex items-center justify-between pointer-events-none z-10"
        >
          <div className="px-3 py-1.5 rounded-xl bg-black/60 border border-white/10 text-xs text-zinc-300 backdrop-blur-md pointer-events-auto">
            {image.width && image.height ? `${image.width} × ${image.height} px` : 'WebP'}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-full bg-black/70 hover:bg-zinc-800 border border-white/15 text-white flex items-center justify-center transition-all cursor-pointer pointer-events-auto shadow-lg"
            title={isEn ? 'Close (Esc)' : 'Закрыть (Esc)'}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Image frame */}
        <div
          onClick={(e) => e.stopPropagation()}
          className="relative max-w-[92vw] max-h-[88vh] flex items-center justify-center"
        >
          {status === 'loading' && (
            <div className="flex flex-col items-center justify-center p-10 text-zinc-300">
              <Loader2 className="w-8 h-8 animate-spin mb-2 text-emerald-400" />
              <span className="text-xs">{isEn ? 'Loading image...' : 'Загрузка изображения...'}</span>
            </div>
          )}

          {status === 'error' ? (
            <div className="flex flex-col items-center justify-center p-10 rounded-2xl bg-zinc-900 border border-zinc-800 text-zinc-400 max-w-sm text-center">
              <ImageOff className="w-10 h-10 mb-3 text-zinc-500" />
              <div className="text-sm font-medium text-zinc-200 mb-1">
                {isEn ? 'Image file unavailable' : 'Файл изображения недоступен'}
              </div>
              <div className="text-xs text-zinc-400">
                {isEn
                  ? 'The file may still be downloading during sync.'
                  : 'Возможно, файл ещё загружается в процессе синхронизации.'}
              </div>
            </div>
          ) : (
            <img
              src={fullUrl}
              alt={image.alt || 'image'}
              onLoad={() => setStatus('loaded')}
              onError={() => setStatus('error')}
              className={`max-w-[90vw] max-h-[85vh] object-contain rounded-xl shadow-2xl transition-opacity duration-200 ${
                status === 'loaded' ? 'opacity-100' : 'opacity-0 w-0 h-0'
              }`}
              draggable={false}
            />
          )}
        </div>
      </div>
    </ModalPortal>
  );
};
