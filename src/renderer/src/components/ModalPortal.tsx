import React from 'react';
import { createPortal } from 'react-dom';

/**
 * Renders modal overlays directly into document.body in browser environments
 * so fixed inset-0 backdrops always cover the full window (including the top titlebar)
 * without being trapped by parent overflow, spacing, or stacking contexts.
 */
export const ModalPortal: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  if (typeof document === 'undefined') {
    return <>{children}</>;
  }
  return createPortal(children, document.body);
};
