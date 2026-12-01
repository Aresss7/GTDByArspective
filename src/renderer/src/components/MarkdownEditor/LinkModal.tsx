import React, { useState, useEffect } from 'react';
import { ExternalLink, Link2, X } from 'lucide-react';
import { Language } from '../../i18n/translations';
import { ModalPortal } from '../ModalPortal';

interface LinkModalProps {
  isOpen: boolean;
  initialUrl?: string;
  initialText?: string;
  onClose: () => void;
  onSave: (url: string, text: string) => void;
  onRemove?: () => void;
  language?: Language;
}

export const LinkModal: React.FC<LinkModalProps> = ({
  isOpen,
  initialUrl = '',
  initialText = '',
  onClose,
  onSave,
  onRemove,
  language = 'ru',
}) => {
  const isEn = language === 'en';
  const [url, setUrl] = useState(initialUrl);
  const [text, setText] = useState(initialText);

  useEffect(() => {
    if (isOpen) {
      setUrl(initialUrl);
      setText(initialText);
    }
  }, [isOpen, initialUrl, initialText]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim()) return;
    let cleanUrl = url.trim();
    if (!/^https?:\/\//i.test(cleanUrl)) {
      cleanUrl = `https://${cleanUrl}`;
    }
    onSave(cleanUrl, text.trim() || cleanUrl);
    onClose();
  };

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 !m-0 z-[120] flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-fadeIn"
        style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
      >
      <div 
        className="w-full max-w-md bg-white dark:bg-[#191919] border border-zinc-200 dark:border-zinc-800 rounded-3xl p-6 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-zinc-800">
          <div className="flex items-center space-x-2 text-zinc-900 dark:text-zinc-100">
            <Link2 className="w-5 h-5 text-emerald-500" />
            <h3 className="text-base font-bold">
              {initialUrl 
                ? (isEn ? 'Edit Link' : 'Редактировать ссылку') 
                : (isEn ? 'Insert Link' : 'Вставить ссылку')}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-zinc-600 dark:text-zinc-400 mb-1.5">
              {isEn ? 'URL Address' : 'URL-адрес'}
            </label>
            <input
              type="text"
              autoFocus
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://example.com"
              className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#222222] border border-zinc-200 dark:border-zinc-700 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-zinc-400 dark:focus:border-zinc-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-zinc-600 dark:text-zinc-400 mb-1.5">
              {isEn ? 'Display text (optional)' : 'Отображаемый текст (необязательно)'}
            </label>
            <input
              type="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={isEn ? 'Link title' : 'Название ссылки'}
              className="w-full px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-[#222222] border border-zinc-200 dark:border-zinc-700 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-zinc-400 dark:focus:border-zinc-500"
            />
          </div>

          <div className="flex items-center justify-between pt-2">
            {onRemove && initialUrl ? (
              <button
                type="button"
                onClick={() => {
                  onRemove();
                  onClose();
                }}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
              >
                {isEn ? 'Remove link' : 'Удалить ссылку'}
              </button>
            ) : <div />}

            <div className="flex items-center space-x-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                {isEn ? 'Cancel' : 'Отмена'}
              </button>
              <button
                type="submit"
                disabled={!url.trim()}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 hover:bg-zinc-800 dark:hover:bg-zinc-200 disabled:opacity-50 transition-all cursor-pointer shadow-sm active:scale-95"
              >
                {isEn ? 'Save' : 'Сохранить'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
    </ModalPortal>
  );
};
