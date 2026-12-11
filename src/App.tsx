import { useCallback, useEffect, useMemo, useState } from 'react';
import { AutoMaskBar } from './components/AutoMaskBar';
import { ExportPanel } from './components/ExportPanel';
import { Header } from './components/Header';
import { PreviewCanvas } from './components/PreviewCanvas';
import { RedactionToolbar } from './components/RedactionToolbar';
import { UploadZone } from './components/UploadZone';
import { WatermarkControls } from './components/WatermarkControls';
import { useAutoMasking } from './hooks/useAutoMasking';
import { useImageDocument } from './hooks/useImageDocument';
import { useRedactions } from './hooks/useRedactions';
import type { RedactionMode, RedactionSource, WatermarkConfig } from './types/safeshare';

const DEFAULT_WATERMARK_TEXT = 'Shared only for verification';

const INITIAL_WATERMARK: WatermarkConfig = {
  text: DEFAULT_WATERMARK_TEXT,
  opacity: 0.28,
  angle: -30,
  color: '#0f172a',
  size: 28,
};

const NON_TEXT_INPUT_TYPES = new Set([
  'checkbox',
  'radio',
  'button',
  'submit',
  'reset',
  'range',
  'color',
  'file',
]);

const SOURCE_TAG_META: ReadonlyArray<{
  source: RedactionSource;
  label: string;
  chipClass: string;
}> = [
  { source: 'aadhaar', label: 'Aadhaar', chipClass: 'border-sky-400/30 bg-sky-500/15 text-sky-200' },
  { source: 'pan', label: 'PAN', chipClass: 'border-indigo-400/30 bg-indigo-500/15 text-indigo-200' },
  { source: 'dob', label: 'DOB', chipClass: 'border-violet-400/30 bg-violet-500/15 text-violet-200' },
  { source: 'mobile', label: 'Mobile', chipClass: 'border-teal-400/30 bg-teal-500/15 text-teal-200' },
  { source: 'vid', label: 'VID', chipClass: 'border-amber-400/30 bg-amber-500/15 text-amber-200' },
  { source: 'qr', label: 'QR', chipClass: 'border-emerald-400/30 bg-emerald-500/15 text-emerald-200' },
  { source: 'manual', label: 'Manual', chipClass: 'border-white/15 bg-white/5 text-slate-200' },
];

function isTextInputElement(target: HTMLElement | null): boolean {
  if (!target) return false;
  if (target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable) {
    return true;
  }
  if (target.tagName === 'INPUT') {
    const inputType = (target as HTMLInputElement).type.toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(inputType);
  }
  return false;
}

export function App() {
  const { image, isLoading, error, loadFile, clearImage, clearError } = useImageDocument();
  const {
    redactions,
    mode,
    setMode,
    selectedId,
    selectRedaction,
    addRedaction,
    addSolidRedactions,
    updateRedaction,
    removeRedactionById,
    deleteRedaction,
    deleteSelected,
    undo,
    redo,
    clearAll,
    resetAll,
    canUndo,
    canRedo,
    hasRedactions,
  } = useRedactions();
  const [watermark, setWatermark] = useState<WatermarkConfig>(INITIAL_WATERMARK);

  const {
    isOcrRunning,
    isMaskAllRunning,
    ocrProgress,
    ocrNotice,
    maskVid,
    setMaskVid,
    runAadhaarAutoMask,
    runMaskAll,
    isQrRunning,
    isQrHidden,
    qrNotice,
    toggleHideQr,
  } = useAutoMasking({
    image,
    redactions,
    addSolidRedactions,
    removeRedactionById,
  });

  const selectedBox = useMemo(
    () => (selectedId ? redactions.find((box) => box.id === selectedId) ?? null : null),
    [redactions, selectedId],
  );

  const activeSourceChips = useMemo(() => {
    const counts: Partial<Record<RedactionSource, number>> = {};
    for (const box of redactions) {
      const src: RedactionSource = box.source ?? 'manual';
      counts[src] = (counts[src] ?? 0) + 1;
    }

    return SOURCE_TAG_META.flatMap((item) => {
      const count = counts[item.source] ?? 0;
      return count > 0 ? [{ ...item, count }] : [];
    });
  }, [redactions]);

  const handleSelectFile = async (file: File) => {
    const loaded = await loadFile(file);
    if (loaded) {
      resetAll();
    }
  };

  const handleReplaceImage = () => {
    clearImage();
    resetAll();
  };

  const handleSelectedModeChange = useCallback(
    (nextMode: RedactionMode) => {
      if (!selectedId) return;
      updateRedaction(selectedId, { mode: nextMode });
    },
    [selectedId, updateRedaction],
  );

  useEffect(() => {
    if (!image) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.altKey || isTextInputElement(e.target as HTMLElement | null)) {
        return;
      }

      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;

      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        if (canUndo) {
          e.preventDefault();
          undo();
        }
      } else if ((key === 'z' && e.shiftKey) || (key === 'y' && !e.shiftKey)) {
        if (canRedo) {
          e.preventDefault();
          redo();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [image, canUndo, canRedo, undo, redo]);

  const selectedSource: RedactionSource | null = selectedBox
    ? (selectedBox.source ?? 'manual')
    : null;

  return (
    <div className="flex min-h-screen flex-col">
      <Header image={image} onReplaceImage={handleReplaceImage} />

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-4 sm:px-6 sm:py-6">
        {!image ? (
          <UploadZone
            isLoading={isLoading}
            error={error}
            onSelectFile={handleSelectFile}
            onDismissError={clearError}
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start lg:gap-6">
            <div className="flex min-w-0 flex-col gap-3">
              <RedactionToolbar
                mode={mode}
                onModeChange={setMode}
                redactionCount={redactions.length}
                canUndo={canUndo}
                canRedo={canRedo}
                hasRedactions={hasRedactions}
                hasSelection={selectedBox !== null}
                selectedMode={selectedBox?.mode ?? null}
                selectedLocked={Boolean(selectedBox?.locked)}
                onUndo={undo}
                onRedo={redo}
                onClearAll={clearAll}
                onDeleteSelected={deleteSelected}
                onSelectedModeChange={handleSelectedModeChange}
              />

              <AutoMaskBar
                isOcrRunning={isOcrRunning}
                isMaskAllRunning={isMaskAllRunning}
                ocrProgress={ocrProgress}
                ocrNotice={ocrNotice}
                maskVid={maskVid}
                onMaskVidChange={setMaskVid}
                onMaskAll={runMaskAll}
                onAutoMaskAadhaar={runAadhaarAutoMask}
                isQrRunning={isQrRunning}
                isQrHidden={isQrHidden}
                qrNotice={qrNotice}
                onToggleHideQr={toggleHideQr}
              />

              {activeSourceChips.length > 0 && (
                <div
                  className="flex flex-wrap items-center gap-1.5 px-1"
                  aria-label="Current redaction tags"
                >
                  <span className="text-[11px] font-medium text-slate-400">Mask tags:</span>
                  {activeSourceChips.map(({ source, label, count, chipClass }) => (
                    <span
                      key={source}
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${chipClass} ${
                        selectedSource === source ? 'ring-1 ring-sky-400' : ''
                      }`}
                    >
                      <span>{label}</span>
                      <span className="opacity-80">{count}</span>
                    </span>
                  ))}
                </div>
              )}

              <PreviewCanvas
                image={image}
                redactions={redactions}
                activeMode={mode}
                watermark={watermark}
                onAddRedaction={addRedaction}
                selectedId={selectedId}
                onSelectRedaction={selectRedaction}
                onUpdateRedaction={updateRedaction}
                onDeleteRedaction={deleteRedaction}
              />
            </div>

            <aside className="flex flex-col gap-4">
              <WatermarkControls
                config={watermark}
                onChange={setWatermark}
                defaultText={DEFAULT_WATERMARK_TEXT}
              />

              <ExportPanel image={image} redactions={redactions} watermark={watermark} />
            </aside>
          </div>
        )}
      </main>
    </div>
  );
}

export default App;
