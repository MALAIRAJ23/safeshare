import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// `worker-src 'self'` covers `/sw.js` (and local Tesseract workers), while
// `default-src 'self'` covers `manifest.webmanifest` (`manifest-src` fallback).
const PRODUCTION_CSP =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; object-src 'none'";

function productionCspPlugin(): Plugin {
  return {
    name: 'safe-share-production-csp',
    apply: 'build',
    transformIndexHtml() {
      return [
        {
          tag: 'meta',
          attrs: {
            'http-equiv': 'Content-Security-Policy',
            content: PRODUCTION_CSP,
          },
          injectTo: 'head',
        },
      ];
    },
  };
}

function pwaPrecachePlugin(): Plugin {
  return {
    name: 'safe-share-pwa-precache',
    apply: 'build',
    generateBundle(_outputOptions, bundle) {
      // Emit built JS/CSS chunks (excluding /tesseract/*) so sw.js can precache
      // the full app shell on install while caching /tesseract/* lazily on OCR use.
      const precacheAssets = Object.keys(bundle)
        .map((fileName) => fileName.replace(/\\/g, '/'))
        .filter((fileName) => {
          if (fileName.includes('tesseract') || fileName.endsWith('.map')) {
            return false;
          }
          return (
            fileName.startsWith('assets/') &&
            (fileName.endsWith('.js') || fileName.endsWith('.css'))
          );
        })
        .sort()
        .map((fileName) => `./${fileName}`);

      this.emitFile({
        type: 'asset',
        fileName: 'precache-manifest.js',
        source: `self.__SAFESHARE_PRECACHE_ASSETS__ = ${JSON.stringify(precacheAssets, null, 2)};\n`,
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), productionCspPlugin(), pwaPrecachePlugin()],
});
