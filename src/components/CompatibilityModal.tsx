import React, { useEffect } from 'react';
import { CheckCircle2, Info, Monitor, Smartphone, X } from 'lucide-react';

interface CompatibilityModalProps {
  open: boolean;
  onClose: () => void;
  pipSupported: boolean;
}

export const CompatibilityModal: React.FC<CompatibilityModalProps> = ({
  open,
  onClose,
  pipSupported,
}) => {
  useEffect(() => {
    if (!open) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="compatibility-title"
        className="w-full max-w-lg rounded-2xl glass-popover p-6 text-slate-900 dark:text-slate-100"
      >
        <div className="flex items-start justify-between gap-4 pb-4 border-b glass-divider">
          <div>
            <h2 id="compatibility-title" className="font-display text-lg font-semibold tracking-tight">
              Device & Always-on-Top Guide
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
              How floating windows and semi-transparency work across browsers and devices.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close compatibility guide"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-900/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Live current browser status */}
        <div className="mt-4 rounded-xl border border-slate-300/60 dark:border-slate-700/70 bg-slate-900/[0.03] dark:bg-white/[0.04] p-3.5 flex items-start gap-3">
          {pipSupported ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          ) : (
            <Info className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
          )}
          <div className="text-xs leading-relaxed">
            <p className="font-semibold text-slate-900 dark:text-white">
              {pipSupported
                ? 'This browser supports native Always-on-Top floating.'
                : 'This browser uses In-Browser Floating Pane mode.'}
            </p>
            <p className="text-slate-600 dark:text-slate-300 mt-0.5">
              {pipSupported
                ? 'Click "Float on Top" in the top bar to open a real floating window that stays above other desktop apps and tabs.'
                : 'Document Picture-in-Picture is currently available in Chrome and Edge on desktop. You can still drag and resize the semi-transparent Floating Pane here or pin the browser window using OS tools.'}
            </p>
          </div>
        </div>

        {/* Platform matrix */}
        <div className="mt-4 space-y-3.5 text-xs">
          <div className="flex items-start gap-3">
            <Monitor className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-slate-900 dark:text-slate-100">
                Windows, macOS, Linux & ChromeOS (Chrome / Edge)
              </p>
              <p className="text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                Full Always-on-Top floating via Document Picture-in-Picture with live sync, theme switching, and interactive checklists. For true OS-level glass transparency over native apps on Windows, you can also press{' '}
                <code className="font-mono text-[11px] px-1 py-0.5 rounded bg-slate-900/8 dark:bg-white/10">
                  Win + Ctrl + T
                </code>{' '}
                with Microsoft PowerToys.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <Monitor className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-slate-900 dark:text-slate-100">
                Desktop Safari & Firefox
              </p>
              <p className="text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                Full semi-transparent writing workspace, draggable Floating Pane, custom reference screenshot backdrop, Markdown checklists, and file import/export.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <Smartphone className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-slate-900 dark:text-slate-100">
                iOS & Android Phones and Tablets
              </p>
              <p className="text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                Responsive touch notepad with local auto-save. On Android and iPadOS, use your device&apos;s built-in Split View or Pop-up View to keep Glasspad open beside another app.
              </p>
            </div>
          </div>
        </div>

        <div className="mt-5 pt-4 border-t glass-divider flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-xs font-medium bg-slate-900 text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100 transition-colors whitespace-nowrap cursor-pointer"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
};
