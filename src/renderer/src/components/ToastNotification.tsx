import React, { createContext, useContext, useState, useCallback, useRef } from 'react';
import { CheckCircle2, RotateCcw, Info, AlertCircle, X } from 'lucide-react';

export interface ToastMessage {
  id: string;
  text: string;
  type?: 'success' | 'info' | 'restore' | 'error';
  duration?: number;
}

interface ToastContextType {
  showToast: (text: string, type?: 'success' | 'info' | 'restore' | 'error', duration?: number) => void;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const timeoutRef = useRef<NodeJS.Timeout | null>(null);

  const showToast = useCallback((text: string, type: 'success' | 'info' | 'restore' | 'error' = 'success', duration = 3000) => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }

    const id = `${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    setToast({ id, text, type, duration });

    timeoutRef.current = setTimeout(() => {
      setToast(null);
      timeoutRef.current = null;
    }, duration);
  }, []);

  const removeToast = () => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    setToast(null);
  };

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      {/* Toast container (всегда 1 уведомление одновременно, новое плавно замещает предыдущее) */}
      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex flex-col items-center pointer-events-none">
          <div
            key={toast.id}
            className="pointer-events-auto flex items-center space-x-2.5 px-4 py-2.5 rounded-2xl bg-zinc-900/95 dark:bg-white/95 text-white dark:text-zinc-900 text-xs font-semibold shadow-2xl backdrop-blur-md border border-zinc-700/50 dark:border-zinc-300/50 animate-fadeIn"
          >
            {toast.type === 'restore' ? (
              <RotateCcw className="w-4 h-4 text-emerald-400 dark:text-emerald-600 shrink-0" />
            ) : toast.type === 'info' ? (
              <Info className="w-4 h-4 text-sky-400 dark:text-sky-600 shrink-0" />
            ) : toast.type === 'error' ? (
              <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 dark:text-emerald-600 shrink-0" />
            )}
            <span>{toast.text}</span>
            <button
              onClick={removeToast}
              className="p-1 rounded-full hover:bg-white/10 dark:hover:bg-zinc-800/10 transition-colors ml-1 cursor-pointer"
            >
              <X className="w-3 h-3 text-zinc-400" />
            </button>
          </div>
        </div>
      )}
    </ToastContext.Provider>
  );
};

export const useToast = () => {
  const context = useContext(ToastContext);
  if (!context) {
    return {
      toasts: [],
      showToast: () => {},
      removeToast: () => {},
    };
  }
  return context;
};
