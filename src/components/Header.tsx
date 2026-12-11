import { useEffect, useState } from 'react';
import type { DecodedImage } from '../types/safeshare';
import { ShieldMaskIcon } from './Icons';

interface HeaderProps {
  image: DecodedImage | null;
  onReplaceImage: () => void;
  offlineReady?: boolean;
}

export function Header({ image, onReplaceImage, offlineReady }: HeaderProps) {
  const [swReady, setSwReady] = useState<boolean>(() => {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      return Boolean(navigator.serviceWorker.controller);
    }
    return false;
  });

  useEffect(() => {
    if (offlineReady !== undefined) return;
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return;
    if (!('serviceWorker' in navigator)) return;

    let cancelled = false;

    if (navigator.serviceWorker.controller) {
      setSwReady(true);
    }

    const handleOfflineReady = () => {
      if (!cancelled) {
        setSwReady(true);
      }
    };

    const handleControllerChange = () => {
      if (!cancelled && navigator.serviceWorker.controller) {
        setSwReady(true);
      }
    };

    window.addEventListener('safeshare:offline-ready', handleOfflineReady);
    navigator.serviceWorker.addEventListener?.('controllerchange', handleControllerChange);

    void navigator.serviceWorker
      .getRegistration?.()
      .then((registration) => {
        if (!cancelled && registration?.active) {
          setSwReady(true);
        }
      })
      .catch(() => {
        // Ignore service worker query failures in restricted environments
      });

    return () => {
      cancelled = true;
      window.removeEventListener('safeshare:offline-ready', handleOfflineReady);
      navigator.serviceWorker.removeEventListener?.('controllerchange', handleControllerChange);
    };
  }, [offlineReady]);

  const isOfflineReady = offlineReady ?? swReady;

  return (
    <header className="sticky top-0 z-30 border-b border-white/10 bg-[#060913]/80 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-sky-400/30 bg-sky-500/10 text-sky-400">
            <ShieldMaskIcon className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h1 className="text-base font-semibold tracking-tight text-white sm:text-lg">
                SafeShare
              </h1>
              <span className="hidden rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] font-medium text-slate-300 sm:inline-block">
                Offline Canvas Masking
              </span>
              {isOfflineReady && (
                <span
                  role="status"
                  aria-live="polite"
                  className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/25 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
                  <span>Ready for offline use</span>
                </span>
              )}
            </div>
            <p className="truncate text-xs text-slate-400">
              {image ? (
                <>
                  <span className="text-slate-300">{image.fileName}</span>
                  <span className="mx-1.5 text-slate-600">•</span>
                  <span>
                    {image.width} × {image.height}px
                  </span>
                  {image.wasDownscaled && (
                    <span className="ml-1.5 text-sky-300/90">
                      (scaled from {image.originalWidth} × {image.originalHeight})
                    </span>
                  )}
                </>
              ) : (
                'Mask sensitive Indian ID fields and add watermarks in your browser'
              )}
            </p>
          </div>
        </div>

        {image && (
          <button
            type="button"
            onClick={onReplaceImage}
            className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-medium text-slate-200 transition hover:border-white/25 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 active:scale-[0.99] sm:text-sm"
          >
            New Image
          </button>
        )}
      </div>
    </header>
  );
}
