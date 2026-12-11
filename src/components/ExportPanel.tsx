import { useEffect, useRef, useState } from 'react';
import { buildExportFileName, composeExportBlob, downloadBlob } from '../lib/exporter';
import type { DecodedImage, ExportFormat, RedactionBox, WatermarkConfig } from '../types/safeshare';
import { AlertIcon, DownloadIcon } from './Icons';

interface ExportPanelProps {
  image: DecodedImage;
  redactions: readonly RedactionBox[];
  watermark: WatermarkConfig;
}

export function ExportPanel({ image, redactions, watermark }: ExportPanelProps) {
  const [format, setFormat] = useState<ExportFormat>('png');
  const [isExporting, setIsExporting] = useState(false);
  const [confirmNoRedactions, setConfirmNoRedactions] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const downloadButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (redactions.length > 0) {
      setConfirmNoRedactions(false);
    }
  }, [redactions.length]);

  useEffect(() => {
    setConfirmNoRedactions(false);
    setStatusMessage(null);
    setExportError(null);
  }, [image]);

  const performDownload = async () => {
    setConfirmNoRedactions(false);
    setIsExporting(true);
    setStatusMessage(null);
    setExportError(null);

    try {
      const blob = await composeExportBlob(image, redactions, watermark, format);
      const filename = buildExportFileName(image.fileName, format);
      downloadBlob(blob, filename);
      const sizeKb = Math.max(1, Math.round(blob.size / 1024));
      setStatusMessage(`Exported ${filename} (${sizeKb} KB, EXIF stripped)`);
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : 'Unable to export image. Please try again.',
      );
    } finally {
      setIsExporting(false);
    }
  };

  const handleDownloadClick = () => {
    if (redactions.length === 0) {
      setStatusMessage(null);
      setExportError(null);
      setConfirmNoRedactions(true);
      return;
    }
    void performDownload();
  };

  const handleFormatChange = (fmt: ExportFormat) => {
    setFormat(fmt);
    setConfirmNoRedactions(false);
    setStatusMessage(null);
    setExportError(null);
  };

  const handleCancelConfirm = () => {
    setConfirmNoRedactions(false);
    downloadButtonRef.current?.focus();
  };

  const showNoMaskConfirm = confirmNoRedactions && redactions.length === 0;
  const hasNotice = showNoMaskConfirm || Boolean(statusMessage) || Boolean(exportError);

  return (
    <section className="glass-panel rounded-2xl p-4 sm:p-5" aria-labelledby="export-heading">
      <h2 id="export-heading" className="text-sm font-semibold text-white">
        Export Image
      </h2>
      <p className="mt-1 text-xs text-slate-400">
        Full working resolution ({image.width} × {image.height}px), re-encoded with zero EXIF metadata.
      </p>

      <div className="mt-4">
        <span id="export-format-label" className="mb-1.5 block text-xs font-medium text-slate-300">
          File Format
        </span>
        <div
          role="group"
          aria-labelledby="export-format-label"
          className="grid grid-cols-2 gap-2 rounded-xl border border-white/10 bg-slate-950/60 p-1"
        >
          {(['png', 'jpg'] as const).map((fmt) => {
            const active = format === fmt;
            return (
              <button
                key={fmt}
                type="button"
                aria-pressed={active}
                onClick={() => handleFormatChange(fmt)}
                className={`min-h-[44px] rounded-lg px-3 py-1.5 text-xs font-semibold uppercase tracking-wide transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                  active
                    ? 'bg-white/15 text-white ring-1 ring-white/20'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {fmt === 'png' ? 'PNG (Lossless)' : 'JPG (Compact)'}
              </button>
            );
          })}
        </div>
      </div>

      <button
        ref={downloadButtonRef}
        type="button"
        disabled={isExporting}
        aria-expanded={redactions.length === 0 ? showNoMaskConfirm : undefined}
        onClick={handleDownloadClick}
        className="mt-4 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-semibold text-slate-950 shadow-lg shadow-sky-500/20 transition hover:bg-sky-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#060913] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
      >
        <DownloadIcon className="h-4 w-4" aria-hidden="true" />
        <span>{isExporting ? 'Preparing download…' : `Download ${format.toUpperCase()}`}</span>
      </button>

      <div aria-live="polite" className={hasNotice ? 'mt-3 space-y-2' : ''}>
        {showNoMaskConfirm && (
          <div
            role="region"
            aria-labelledby="no-mask-confirm-text"
            className="rounded-xl border border-amber-400/30 bg-amber-950/35 p-3 text-xs text-amber-100"
          >
            <div className="flex items-start gap-2">
              <AlertIcon className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
              <p id="no-mask-confirm-text" className="font-medium leading-relaxed text-amber-100">
                No parts are masked. Download anyway?
              </p>
            </div>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                disabled={isExporting}
                onClick={() => void performDownload()}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-lg bg-amber-400 px-3 py-2 text-xs font-semibold text-slate-950 transition hover:bg-amber-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Download anyway
              </button>
              <button
                type="button"
                disabled={isExporting}
                onClick={handleCancelConfirm}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:border-white/25 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {statusMessage && (
          <p className="text-xs text-emerald-300" role="status">
            {statusMessage}
          </p>
        )}
        {exportError && (
          <p className="text-xs text-rose-300" role="alert">
            {exportError}
          </p>
        )}
      </div>
    </section>
  );
}
