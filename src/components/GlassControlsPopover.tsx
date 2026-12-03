import React, { useEffect, useRef } from 'react';
import {
  Grid3X3,
  Image as ImageIcon,
  Maximize2,
  Moon,
  Move,
  RotateCcw,
  SlidersHorizontal,
  Square,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import { BackdropMode, GlassSettings, LayoutMode } from '../types';

interface GlassControlsPopoverProps {
  open: boolean;
  onClose: () => void;
  settings: GlassSettings;
  onUpdateSettings: (patch: Partial<GlassSettings>) => void;
  onResetOverlayBounds: () => void;
  onUploadBackdrop: (file: File) => void;
  compact?: boolean;
}

export const GlassControlsPopover: React.FC<GlassControlsPopoverProps> = ({
  open,
  onClose,
  settings,
  onUpdateSettings,
  onResetOverlayBounds,
  onUploadBackdrop,
  compact = false,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(event.target as Node)) {
        onClose();
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const opacityPercent = Math.round(settings.opacity * 100);

  const backdropOptions: { id: BackdropMode; label: string; icon: React.ReactNode }[] = [
    { id: 'studio', label: 'Studio', icon: <ImageIcon className="w-3.5 h-3.5" /> },
    { id: 'grid', label: 'Grid', icon: <Grid3X3 className="w-3.5 h-3.5" /> },
    { id: 'solid', label: 'Minimal', icon: <Square className="w-3.5 h-3.5" /> },
  ];

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Glass appearance settings"
      className="absolute right-0 top-full mt-2 z-50 w-80 max-w-[calc(100vw-2rem)] rounded-xl glass-popover p-4 text-slate-900 dark:text-slate-100"
    >
      <div className="flex items-center justify-between pb-3 border-b glass-divider">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="w-4 h-4 text-slate-500 dark:text-slate-400" />
          <span className="font-display text-sm font-semibold">Glass & Surface</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close glass settings"
          className="p-1 rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-900/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="space-y-4 pt-3.5">
        {/* Theme switcher */}
        <div>
          <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
            Glass Theme
          </span>
          <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-900/6 dark:bg-white/8">
            <button
              type="button"
              onClick={() => onUpdateSettings({ theme: 'dark' })}
              className={`flex items-center justify-center gap-1.5 py-1.5 px-2.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                settings.theme === 'dark'
                  ? 'bg-slate-900 text-white shadow-sm dark:bg-slate-800'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Moon className="w-3.5 h-3.5" />
              <span>Dark Glass</span>
            </button>
            <button
              type="button"
              onClick={() => onUpdateSettings({ theme: 'light' })}
              className={`flex items-center justify-center gap-1.5 py-1.5 px-2.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                settings.theme === 'light'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
              <span>Light Glass</span>
            </button>
          </div>
        </div>

        {/* Opacity slider */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label
              htmlFor="glass-opacity-slider"
              className="text-xs font-medium text-slate-600 dark:text-slate-400"
            >
              Surface Opacity
            </label>
            <span className="text-xs font-mono tabular-nums text-slate-700 dark:text-slate-200">
              {opacityPercent}%
            </span>
          </div>
          <input
            id="glass-opacity-slider"
            type="range"
            min={30}
            max={98}
            step={1}
            value={opacityPercent}
            onChange={(e) => onUpdateSettings({ opacity: Number(e.target.value) / 100 })}
            className="w-full glass-slider cursor-pointer"
          />
          <div className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            <span>See-through</span>
            <span>Solid</span>
          </div>
        </div>

        {/* Blur slider */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label
              htmlFor="glass-blur-slider"
              className="text-xs font-medium text-slate-600 dark:text-slate-400"
            >
              Frosted Blur
            </label>
            <span className="text-xs font-mono tabular-nums text-slate-700 dark:text-slate-200">
              {settings.blur}px
            </span>
          </div>
          <input
            id="glass-blur-slider"
            type="range"
            min={0}
            max={24}
            step={1}
            value={settings.blur}
            onChange={(e) => onUpdateSettings({ blur: Number(e.target.value) })}
            className="w-full glass-slider cursor-pointer"
          />
        </div>

        {/* Text size */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label
              htmlFor="editor-font-size"
              className="text-xs font-medium text-slate-600 dark:text-slate-400"
            >
              Text Size
            </label>
            <span className="text-xs font-mono tabular-nums text-slate-700 dark:text-slate-200">
              {settings.fontSize}px
            </span>
          </div>
          <input
            id="editor-font-size"
            type="range"
            min={13}
            max={19}
            step={1}
            value={settings.fontSize}
            onChange={(e) => onUpdateSettings({ fontSize: Number(e.target.value) })}
            className="w-full glass-slider cursor-pointer"
          />
        </div>

        {!compact && (
          <>
            {/* Window mode */}
            <div className="pt-2 border-t glass-divider">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  Browser Window Layout
                </span>
                {settings.layoutMode === 'overlay' && (
                  <button
                    type="button"
                    onClick={onResetOverlayBounds}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Center</span>
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-900/6 dark:bg-white/8">
                {(
                  [
                    { id: 'docked', label: 'Centered', icon: <Maximize2 className="w-3.5 h-3.5" /> },
                    { id: 'overlay', label: 'Floating Pane', icon: <Move className="w-3.5 h-3.5" /> },
                  ] as { id: LayoutMode; label: string; icon: React.ReactNode }[]
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => onUpdateSettings({ layoutMode: mode.id })}
                    className={`flex items-center justify-center gap-1.5 py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      settings.layoutMode === mode.id
                        ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {mode.icon}
                    <span>{mode.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Backdrop selection */}
            <div className="pt-2 border-t glass-divider">
              <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
                Background Canvas
              </span>
              <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-900/6 dark:bg-white/8">
                {backdropOptions.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => onUpdateSettings({ backdropMode: option.id })}
                    className={`flex items-center justify-center gap-1 py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      settings.backdropMode === option.id
                        ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {option.icon}
                    <span>{option.label}</span>
                  </button>
                ))}
              </div>

              <div className="mt-2 flex items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      onUploadBackdrop(file);
                      e.target.value = '';
                    }
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg border border-slate-300/70 dark:border-slate-700/80 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-900/5 dark:hover:bg-white/8 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>
                    {settings.backdropMode === 'custom'
                      ? 'Replace Reference Image'
                      : 'Upload Reference Image'}
                  </span>
                </button>
                {settings.customBackdropDataUrl && settings.backdropMode === 'custom' && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSettings({
                        backdropMode: 'studio',
                        customBackdropDataUrl: null,
                      })
                    }
                    className="py-1.5 px-2.5 rounded-lg border border-slate-300/70 dark:border-slate-700/80 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-red-600 dark:hover:text-red-400 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
