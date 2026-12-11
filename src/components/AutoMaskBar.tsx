import type { StatusNotice } from '../hooks/useAutoMasking';
import type { OcrProgressUpdate } from '../lib/aadhaarOcr';
import { QrCodeIcon, ScanTextIcon, ShieldMaskIcon } from './Icons';

interface AutoMaskBarProps {
  isOcrRunning: boolean;
  isMaskAllRunning: boolean;
  ocrProgress: OcrProgressUpdate | null;
  ocrNotice: StatusNotice | null;
  maskVid: boolean;
  onMaskVidChange: (maskVid: boolean) => void;
  onMaskAll: () => void;
  onAutoMaskAadhaar: () => void;
  isQrRunning: boolean;
  isQrHidden: boolean;
  qrNotice: StatusNotice | null;
  onToggleHideQr: () => void;
}

function noticeClasses(tone: StatusNotice['tone']): string {
  switch (tone) {
    case 'success':
      return 'border-emerald-400/25 bg-emerald-950/45 text-emerald-200';
    case 'warning':
      return 'border-amber-400/30 bg-amber-950/45 text-amber-100';
    case 'error':
      return 'border-rose-400/30 bg-rose-950/45 text-rose-100';
  }
}

function formatProgressLabel(
  update: OcrProgressUpdate | null,
  scope: 'aadhaar' | 'all',
): string {
  if (!update) return scope === 'all' ? 'Scanning fields…' : 'Scanning…';
  const pct = Math.round(update.progress * 100);
  const label = update.status.toLowerCase();
  if (label.includes('recogniz')) {
    return scope === 'all' ? `Scanning fields… ${pct}%` : `Scanning digits… ${pct}%`;
  }
  if (label.includes('traineddata')) {
    return `Loading language data… ${pct}%`;
  }
  if (label.includes('core') || label.includes('load') || label.includes('initial')) {
    return `Loading OCR engine… ${pct}%`;
  }
  return scope === 'all' ? `Scanning fields… ${pct}%` : `Scanning… ${pct}%`;
}

export function AutoMaskBar({
  isOcrRunning,
  isMaskAllRunning,
  ocrProgress,
  ocrNotice,
  maskVid,
  onMaskVidChange,
  onMaskAll,
  onAutoMaskAadhaar,
  isQrRunning,
  isQrHidden,
  qrNotice,
  onToggleHideQr,
}: AutoMaskBarProps) {
  const isScanBusy = isOcrRunning || isMaskAllRunning;

  return (
    <div className="glass-panel flex flex-col gap-2.5 rounded-xl px-3 py-2.5 sm:px-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isScanBusy || isQrRunning}
            onClick={onMaskAll}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-sky-500 px-3.5 py-2 text-xs font-semibold text-slate-950 shadow-md shadow-sky-500/20 transition hover:bg-sky-400 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 disabled:cursor-not-allowed disabled:opacity-65 sm:text-sm"
          >
            <ShieldMaskIcon className="h-4 w-4 shrink-0" />
            <span>
              {isMaskAllRunning
                ? formatProgressLabel(ocrProgress, 'all')
                : 'Mask all sensitive fields'}
            </span>
          </button>

          <button
            type="button"
            disabled={isScanBusy}
            onClick={onAutoMaskAadhaar}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-sky-400/30 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 disabled:cursor-not-allowed disabled:opacity-65 sm:text-sm"
          >
            <ScanTextIcon className="h-4 w-4 shrink-0 text-sky-400" />
            <span>
              {isOcrRunning
                ? formatProgressLabel(ocrProgress, 'aadhaar')
                : 'Auto-mask Aadhaar'}
            </span>
          </button>

          <button
            type="button"
            role="switch"
            aria-checked={isQrHidden}
            disabled={isQrRunning || isMaskAllRunning}
            onClick={onToggleHideQr}
            className={`inline-flex min-h-[44px] items-center gap-2.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 disabled:cursor-not-allowed disabled:opacity-65 sm:text-sm ${
              isQrHidden
                ? 'border-sky-400/50 bg-sky-500/20 text-white'
                : 'border-white/10 bg-white/5 text-slate-200 hover:bg-white/10'
            }`}
          >
            <QrCodeIcon className="h-4 w-4 shrink-0 text-sky-400" />
            <span>{isQrRunning ? 'Detecting QR…' : 'Hide QR code'}</span>
            <span
              aria-hidden="true"
              className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                isQrHidden ? 'bg-sky-400' : 'bg-slate-600'
              }`}
            >
              <span
                className={`inline-block h-3 w-3 rounded-full bg-slate-950 transition-transform ${
                  isQrHidden ? 'translate-x-3.5' : 'translate-x-0.5'
                }`}
              />
            </span>
          </button>
        </div>

        <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-xs font-medium text-slate-300 transition hover:text-white">
          <input
            type="checkbox"
            checked={maskVid}
            disabled={isMaskAllRunning}
            onChange={(e) => onMaskVidChange(e.target.checked)}
            className="h-4 w-4 rounded border-white/25 bg-slate-900 accent-sky-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 disabled:cursor-not-allowed disabled:opacity-60"
          />
          <span>Also mask VID (16-digit)</span>
        </label>
      </div>

      <div className="flex items-center justify-between text-[11px] text-slate-400">
        <span>Keeps last 4 Aadhaar/PAN digits &amp; last 2 mobile digits visible</span>
      </div>

      {isScanBusy && ocrProgress && (
        <div className="h-1 w-full overflow-hidden rounded-full bg-slate-800" aria-hidden="true">
          <div
            className="h-full rounded-full bg-sky-400 transition-[width] duration-150"
            style={{ width: `${Math.max(8, Math.round(ocrProgress.progress * 100))}%` }}
          />
        </div>
      )}

      {(ocrNotice || qrNotice) && (
        <div className="flex flex-col gap-1.5" aria-live="polite">
          {ocrNotice && (
            <p className={`rounded-lg border px-3 py-2 text-xs ${noticeClasses(ocrNotice.tone)}`}>
              {ocrNotice.text}
            </p>
          )}
          {qrNotice && (
            <p className={`rounded-lg border px-3 py-2 text-xs ${noticeClasses(qrNotice.tone)}`}>
              {qrNotice.text}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
