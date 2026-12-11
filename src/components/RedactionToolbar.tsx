import type { RedactionMode } from '../types/safeshare';
import { AlertIcon, TrashIcon, UndoIcon } from './Icons';

interface RedactionToolbarProps {
  mode: RedactionMode;
  onModeChange: (mode: RedactionMode) => void;
  redactionCount: number;
  canUndo: boolean;
  canRedo?: boolean;
  hasRedactions: boolean;
  hasSelection?: boolean;
  selectedMode?: RedactionMode | null;
  selectedLocked?: boolean;
  safetyNotice?: string;
  onUndo: () => void;
  onRedo?: () => void;
  onClearAll: () => void;
  onDeleteSelected?: () => void;
  onSelectedModeChange?: (mode: RedactionMode) => void;
}

const MODE_OPTIONS: ReadonlyArray<{ value: RedactionMode; label: string }> = [
  { value: 'solid', label: 'Solid Black' },
  { value: 'blur', label: 'Blur' },
  { value: 'pixelate', label: 'Pixelate' },
];

const DEFAULT_BLUR_SAFETY_NOTE = 'Solid black is the safest for ID numbers.';

export function RedactionToolbar({
  mode,
  onModeChange,
  redactionCount,
  canUndo,
  canRedo = false,
  hasRedactions,
  hasSelection = false,
  selectedMode = null,
  selectedLocked = false,
  safetyNotice,
  onUndo,
  onRedo,
  onClearAll,
  onDeleteSelected,
  onSelectedModeChange,
}: RedactionToolbarProps) {
  const isEditingSelected = hasSelection && selectedMode !== null;
  const activeDisplayMode = isEditingSelected ? selectedMode : mode;
  const showDefaultSafetyNote =
    activeDisplayMode === 'blur' || activeDisplayMode === 'pixelate';
  const displayedSafetyNotice =
    safetyNotice !== undefined
      ? safetyNotice
      : showDefaultSafetyNote
        ? DEFAULT_BLUR_SAFETY_NOTE
        : '';

  const handleModeClick = (nextMode: RedactionMode) => {
    if (isEditingSelected && onSelectedModeChange) {
      onSelectedModeChange(nextMode);
      return;
    }
    onModeChange(nextMode);
  };

  return (
    <div className="glass-panel flex flex-col gap-2 rounded-xl px-3 py-2.5 sm:px-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-400">
            {isEditingSelected ? 'Selected Mask' : 'Mask Mode'}
          </span>
          <div
            role="group"
            aria-label={isEditingSelected ? 'Selected mask mode' : 'Redaction mode'}
            className="inline-flex rounded-lg border border-white/10 bg-slate-950/60 p-0.5"
          >
            {MODE_OPTIONS.map((option) => {
              const active = activeDisplayMode === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={active}
                  disabled={isEditingSelected && selectedLocked}
                  onClick={() => handleModeClick(option.value)}
                  className={`min-h-[44px] min-w-[44px] rounded-md px-2.5 py-1.5 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 disabled:cursor-not-allowed disabled:opacity-50 sm:px-3 ${
                    active
                      ? 'bg-sky-500 text-slate-950 shadow-sm'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1.5 text-[11px] font-medium text-slate-300">
            {redactionCount} {redactionCount === 1 ? 'mask' : 'masks'}
          </span>

          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            title="Undo (Ctrl+Z)"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <UndoIcon className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Undo</span>
          </button>

          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo || !onRedo}
            title="Redo (Ctrl+Shift+Z)"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <UndoIcon className="h-3.5 w-3.5 -scale-x-100" aria-hidden="true" />
            <span>Redo</span>
          </button>

          {hasSelection && onDeleteSelected && (
            <button
              type="button"
              onClick={onDeleteSelected}
              disabled={selectedLocked}
              title="Delete selected mask (Delete / Backspace)"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-rose-400/35 bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-100 transition hover:bg-rose-500/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <TrashIcon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Delete</span>
            </button>
          )}

          <button
            type="button"
            onClick={onClearAll}
            disabled={!hasRedactions}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-rose-400/20 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-200 transition hover:bg-rose-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <TrashIcon className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Clear All</span>
          </button>
        </div>
      </div>

      {displayedSafetyNotice && (
        <p
          aria-live="polite"
          className="flex items-center gap-1.5 rounded-lg border border-amber-400/20 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200"
        >
          <AlertIcon className="h-3.5 w-3.5 shrink-0 text-amber-300" aria-hidden="true" />
          <span>{displayedSafetyNotice}</span>
        </p>
      )}
    </div>
  );
}
