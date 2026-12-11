import { useRef, useState, type ChangeEvent, type DragEvent, type SVGProps } from 'react';
import { AlertIcon, UploadCloudIcon } from './Icons';

interface UploadZoneProps {
  isLoading: boolean;
  error: string | null;
  onSelectFile: (file: File) => void;
  onDismissError: () => void;
}

function CameraIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85} {...props}>
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M4 8.5A2.5 2.5 0 016.5 6h1.38a1.5 1.5 0 001.24-.66l.76-1.14A1.5 1.5 0 0111.13 3.5h1.74a1.5 1.5 0 011.25.7l.76 1.14a1.5 1.5 0 001.24.66h1.38A2.5 2.5 0 0120 8.5v8.5a2.5 2.5 0 01-2.5 2.5h-11A2.5 2.5 0 014 17V8.5z"
      />
      <circle cx="12" cy="12.5" r="3.25" />
    </svg>
  );
}

function ShieldCheckIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85} {...props}>
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M12 3l7 3v5.5c0 4.6-3 8.5-7 9.5-4-1-7-4.9-7-9.5V6l7-3z"
      />
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.2l2 2 4-4.2" />
    </svg>
  );
}

function CheckIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={2} {...props}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 10.5l3.5 3.5 7.5-7.5" />
    </svg>
  );
}

export function UploadZone({
  isLoading,
  error,
  onSelectFile,
  onDismissError,
}: UploadZoneProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      onSelectFile(file);
    }
  };

  const handleDragEnter = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragging) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setIsDragging(false);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);

    if (isLoading) return;
    const file = e.dataTransfer.files?.[0];
    if (file) {
      onSelectFile(file);
    }
  };

  return (
    <section className="mx-auto flex w-full max-w-3xl flex-col gap-5 py-6 sm:py-12">
      <div
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        aria-busy={isLoading}
        className={`glass-panel backdrop-blur-md relative flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-6 text-center transition sm:p-12 ${
          isDragging
            ? 'border-sky-400 bg-sky-500/10'
            : 'border-white/15 hover:border-white/25'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
          onChange={handleFileChange}
          className="sr-only"
          aria-label="Upload ID card image"
        />
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleFileChange}
          className="sr-only"
          aria-label="Take a photo of your ID card"
        />

        <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-sky-400/25 bg-sky-500/10 text-sky-400">
          <UploadCloudIcon className="h-7 w-7" aria-hidden="true" />
        </div>

        <h2 className="text-lg font-semibold text-white sm:text-2xl">
          Drop your ID card image here
        </h2>
        <p className="mt-2 max-w-md text-sm text-slate-300">
          Mask sensitive details on Aadhaar, PAN, or Driving Licence photos and apply a custom
          verification watermark before sharing.
        </p>

        <div className="mt-6 flex w-full flex-col items-stretch justify-center gap-3 sm:w-auto sm:flex-row sm:items-center">
          <button
            type="button"
            disabled={isLoading}
            onClick={() => inputRef.current?.click()}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-sky-500 px-5 py-2.5 text-sm font-semibold text-slate-950 shadow-lg shadow-sky-500/20 transition hover:bg-sky-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#060913] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <UploadCloudIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{isLoading ? 'Decoding image…' : 'Choose Image'}</span>
          </button>

          <button
            type="button"
            disabled={isLoading}
            onClick={() => cameraInputRef.current?.click()}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-5 py-2.5 text-sm font-semibold text-slate-100 transition hover:border-sky-400/40 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#060913] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <CameraIcon className="h-4 w-4 shrink-0 text-sky-400" aria-hidden="true" />
            <span>Take photo</span>
          </button>
        </div>

        <span className="sr-only" aria-live="polite">
          {isLoading ? 'Decoding and preparing image locally in your browser.' : ''}
        </span>

        <p className="mt-4 text-xs text-slate-400">
          Accepts <span className="text-slate-300">JPG, PNG, WebP</span> up to{' '}
          <span className="text-slate-300">15 MB</span>. Large photos (&gt;4000px) are safely
          downscaled in memory.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          aria-live="assertive"
          className="flex items-center justify-between gap-3 rounded-xl border border-rose-400/30 bg-rose-950/50 px-4 py-2.5 text-sm text-rose-100"
        >
          <div className="flex items-start gap-2.5">
            <AlertIcon className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={onDismissError}
            aria-label="Dismiss error"
            className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-lg px-2.5 text-xs font-medium text-rose-200 transition hover:bg-rose-400/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="glass-subpanel rounded-xl p-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-sky-400">1. Mask</div>
          <p className="mt-1 text-xs leading-relaxed text-slate-300">
            Draw solid black, blurred, or pixelated boxes over ID numbers, QR codes, or addresses.
          </p>
        </div>
        <div className="glass-subpanel rounded-xl p-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-sky-400">2. Watermark</div>
          <p className="mt-1 text-xs leading-relaxed text-slate-300">
            Overlay tiled diagonal purpose text with live opacity, angle, color, and size controls.
          </p>
        </div>
        <div className="glass-subpanel rounded-xl p-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-sky-400">3. Export</div>
          <p className="mt-1 text-xs leading-relaxed text-slate-300">
            Download a re-encoded PNG or JPG directly from HTML5 Canvas with zero EXIF metadata.
          </p>
        </div>
      </div>

      <section
        aria-labelledby="privacy-protection-heading"
        className="glass-subpanel rounded-2xl p-4 sm:p-5"
      >
        <div className="flex items-center gap-2">
          <ShieldCheckIcon className="h-4 w-4 shrink-0 text-sky-400" aria-hidden="true" />
          <h3 id="privacy-protection-heading" className="text-sm font-semibold text-white">
            How your privacy is protected
          </h3>
        </div>

        <ul className="mt-3 grid grid-cols-1 gap-2.5 text-xs leading-relaxed text-slate-300 sm:grid-cols-2">
          <li className="flex items-start gap-2.5 rounded-xl border border-white/5 bg-slate-950/40 p-3">
            <CheckIcon className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" aria-hidden="true" />
            <div>
              <span className="font-semibold text-slate-100">Nothing is uploaded</span>
              <p className="mt-0.5 text-slate-400">
                Your ID photo stays on your device—no servers, uploads, or tracking requests.
              </p>
            </div>
          </li>
          <li className="flex items-start gap-2.5 rounded-xl border border-white/5 bg-slate-950/40 p-3">
            <CheckIcon className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" aria-hidden="true" />
            <div>
              <span className="font-semibold text-slate-100">All processing happens locally</span>
              <p className="mt-0.5 text-slate-400">
                Masking, auto-detection, and watermarking run in your browser&apos;s memory.
              </p>
            </div>
          </li>
          <li className="flex items-start gap-2.5 rounded-xl border border-white/5 bg-slate-950/40 p-3">
            <CheckIcon className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" aria-hidden="true" />
            <div>
              <span className="font-semibold text-slate-100">EXIF metadata is removed on export</span>
              <p className="mt-0.5 text-slate-400">
                Downloads are re-encoded from HTML5 Canvas, stripping GPS, camera, and device info.
              </p>
            </div>
          </li>
          <li className="flex items-start gap-2.5 rounded-xl border border-white/5 bg-slate-950/40 p-3">
            <CheckIcon className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" aria-hidden="true" />
            <div>
              <span className="font-semibold text-slate-100">Works offline after first load</span>
              <p className="mt-0.5 text-slate-400">
                Cached locally on-device so you can even switch to Airplane Mode before redacting.
              </p>
            </div>
          </li>
        </ul>
      </section>
    </section>
  );
}
