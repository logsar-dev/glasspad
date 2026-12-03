import { useCallback, useEffect, useState } from 'react';
import { GlassSettings } from '../types';

export interface UseDocumentPiPResult {
  isSupported: boolean;
  pipWindow: Window | null;
  pipError: string | null;
  openPiP: () => Promise<boolean>;
  closePiP: () => void;
  clearPipError: () => void;
}

function syncStylesToPiP(pipWin: Window): void {
  // Copy Google Fonts preconnect & stylesheet links
  document.querySelectorAll('link[rel="stylesheet"], link[rel="preconnect"]').forEach((node) => {
    pipWin.document.head.appendChild(node.cloneNode(true));
  });

  // Copy style sheets (both inline <style> tags and adopted sheets)
  Array.from(document.styleSheets).forEach((sheet) => {
    try {
      if (sheet.href && sheet.href.startsWith('http')) {
        // Already cloned via link[rel="stylesheet"] above
        return;
      }
      const cssRules = Array.from(sheet.cssRules)
        .map((rule) => rule.cssText)
        .join('\n');
      const styleEl = pipWin.document.createElement('style');
      styleEl.textContent = cssRules;
      pipWin.document.head.appendChild(styleEl);
    } catch {
      // Fallback: clone <style> element if cross-origin prevents reading cssRules
      if (sheet.ownerNode instanceof HTMLElement && sheet.ownerNode.tagName === 'STYLE') {
        pipWin.document.head.appendChild(sheet.ownerNode.cloneNode(true));
      }
    }
  });
}

function applySettingsToDocument(doc: Document, settings: GlassSettings): void {
  const root = doc.documentElement;
  if (settings.theme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
  root.style.setProperty('--glass-alpha', settings.opacity.toFixed(2));
  root.style.setProperty(
    '--glass-sidebar-alpha',
    Math.max(0.26, settings.opacity - 0.06).toFixed(2)
  );
  root.style.setProperty('--glass-blur', `${settings.blur}px`);
}

export function useDocumentPiP(settings: GlassSettings): UseDocumentPiPResult {
  const [pipWindow, setPipWindow] = useState<Window | null>(null);
  const [pipError, setPipError] = useState<string | null>(null);

  const isSupported =
    typeof window !== 'undefined' &&
    'documentPictureInPicture' in window &&
    typeof window.documentPictureInPicture?.requestWindow === 'function';

  // Keep both main window and active PiP window synchronized with glass & theme tokens
  useEffect(() => {
    applySettingsToDocument(document, settings);
    if (pipWindow && !pipWindow.closed) {
      applySettingsToDocument(pipWindow.document, settings);
    }
  }, [settings, pipWindow]);

  const closePiP = useCallback(() => {
    setPipWindow((current) => {
      if (current && !current.closed) {
        current.close();
      }
      return null;
    });
  }, []);

  const openPiP = useCallback(async (): Promise<boolean> => {
    setPipError(null);
    if (!isSupported || !window.documentPictureInPicture) {
      setPipError(
        'Always-on-Top floating windows require Chrome or Edge on desktop. Switched to in-browser Floating Pane instead.'
      );
      return false;
    }

    // If already open, focus it
    if (pipWindow && !pipWindow.closed) {
      pipWindow.focus();
      return true;
    }

    try {
      const win = await window.documentPictureInPicture.requestWindow({
        width: 440,
        height: 580,
      });

      win.document.title = 'Glasspad — Floating Note';
      syncStylesToPiP(win);
      applySettingsToDocument(win.document, settings);

      win.document.body.className =
        'm-0 h-screen overflow-hidden bg-slate-100 text-slate-900 dark:bg-[#0B111E] dark:text-slate-100 antialiased selection:bg-blue-500/25';

      win.addEventListener('pagehide', () => {
        setPipWindow(null);
      });

      setPipWindow(win);
      return true;
    } catch {
      setPipError(
        'Could not open a floating PiP window (this can happen inside restricted frames or without a direct click). Switched to in-browser Floating Pane.'
      );
      return false;
    }
  }, [isSupported, pipWindow, settings]);

  // Ensure PiP window closes if parent page unloads
  useEffect(() => {
    const handleUnload = () => {
      if (pipWindow && !pipWindow.closed) {
        pipWindow.close();
      }
    };
    window.addEventListener('beforeunload', handleUnload);
    return () => window.removeEventListener('beforeunload', handleUnload);
  }, [pipWindow]);

  return {
    isSupported,
    pipWindow,
    pipError,
    openPiP,
    closePiP,
    clearPipError: () => setPipError(null),
  };
}
