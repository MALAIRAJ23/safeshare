# SafeShare

**100% client-side ID card redaction, QR masking, and watermarking in your browser.**  
Nothing is uploaded to any server, no external CDNs or analytics are loaded, and EXIF metadata is stripped on export.

## Features

- **Local Image Loading (`src/lib/imageLoader.ts`, `src/components/UploadZone.tsx`)**
  - Supports **JPG, PNG, and WebP** up to **15 MB** via drag-and-drop, file picker (**Choose Image**), or mobile camera capture (**Take photo**).
  - Validates files by magic bytes (with explicit errors for unsupported formats like HEIC/PDF), bakes EXIF orientation during `createImageBitmap`, and safely downscales images larger than `4000px` on the longest side in memory.
- **One-Click Auto-Masking (`src/lib/sensitiveFields.ts`, `src/lib/aadhaarOcr.ts`, `src/lib/qrMasker.ts`, `src/components/AutoMaskBar.tsx`)**
  - **Mask all sensitive fields**: Runs dual-pass local Tesseract.js OCR (`SPARSE_TEXT` + `AUTO`) and `jsQR` scanning to mask:
    - **Aadhaar (12-digit)**: Masks the first 8 digits and keeps the last 4 visible (uses Verhoeff checksum as a hint only).
    - **PAN**: Masks the first 6 characters and keeps the last 4 visible.
    - **DOB / Year of Birth**: Masks `dd/mm/yyyy`, `dd-mm-yyyy`, `dd.mm.yyyy`, and `Year of Birth` / `YOB` values while ignoring unrelated issue/download/expiry dates.
    - **Mobile numbers**: Masks country/trunk prefix and first 8 digits, keeping the last 2 digits visible (excludes 10-digit runs inside Aadhaar or VID numbers).
    - **QR codes**: Covers detected QR codes with quiet-zone padding without retaining or logging decoded payloads.
    - **16-digit VID (optional)**: Disabled by default; enable **"Also mask VID (16-digit)"** to mask the first 12 digits and keep the last 4 visible.
  - Also includes dedicated **Auto-mask Aadhaar** and **Hide QR code** toggle controls, plus per-source **Mask tags** chips (`Aadhaar`, `PAN`, `DOB`, `Mobile`, `VID`, `QR`, `Manual`).
- **Interactive Mask Editor (`src/components/PreviewCanvas.tsx`, `src/components/RedactionToolbar.tsx`, `src/hooks/useRedactions.ts`)**
  - Draw new masks directly with mouse, touch, or pen (`Solid Black`, `Blur`, or `Pixelate`).
  - Tap any existing mask to select it, drag to move, drag 44×44px corner handles to resize (clamped to image bounds, minimum `6×6px`), switch its redaction mode, or delete it (`Delete` / `Backspace` or toolbar **Delete** button).
  - Full **Undo / Redo** history (`Ctrl+Z` / `Cmd+Z`, `Ctrl+Shift+Z` / `Cmd+Shift+Z`, `Ctrl+Y` / `Cmd+Y`, and toolbar buttons).
  - Displays a safety note (`"Solid black is the safest for ID numbers."`) whenever `Blur` or `Pixelate` is active or selected.
- **Diagonal Watermarking (`src/components/WatermarkControls.tsx`, `src/lib/canvasDrawing.ts`)**
  - Seamless staggered diagonal tiled watermark rendered via HTML5 Canvas `createPattern`.
  - Includes quick-pick presets (**"For KYC only"**, **"Shared only for verification"**, **"Do not copy"**) plus live controls for text, opacity, angle, size, and color.
- **Clean Export & Empty-Mask Safeguard (`src/components/ExportPanel.tsx`, `src/lib/exporter.ts`)**
  - Exports at full working resolution as **PNG (Lossless)** or **JPG (Compact)** using the exact same `src/lib/canvasDrawing.ts` renderer used for the live preview.
  - Re-encodes through `canvas.toBlob`, stripping all EXIF/GPS/camera metadata.
  - Shows an accessible inline confirmation (`"No parts are masked. Download anyway?"`) if attempting to export with zero masks.
- **Offline-Ready PWA (`public/sw.js`, `public/manifest.webmanifest`, `vite.config.ts`)**
  - Installs as a standalone PWA and precaches the app shell and JS/CSS bundles on first load (`safeshare-shell-v1`), with a **"Ready for offline use"** badge in the header.
  - Lazily caches self-hosted `/tesseract/*` WASM/worker/traineddata assets (`safeshare-tesseract-v1`) on first OCR use.

## Privacy-First Local Architecture

- **Zero network transmission**: All decoding, OCR (`tesseract.js` + self-hosted `public/tesseract/` assets copied at install/build), QR detection (`jsqr`), canvas rendering, and export run strictly in browser memory.
- **Zero persistent data storage**: User images, OCR text, and decoded QR contents are never logged to the console or persisted to `localStorage`, `sessionStorage`, `IndexedDB`, or the Service Worker cache.
- **Strict Production CSP**: `vite.config.ts` injects a build-time Content Security Policy (`default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; object-src 'none'`).
- **Shared Renderer**: Both `PreviewCanvas.tsx` and `exporter.ts` call `drawBaseImage`, `drawRedactions`, and `drawWatermark` from `src/lib/canvasDrawing.ts` so exports match the preview.

## Getting Started

### Prerequisites
- Node.js (tested on Node 26; any modern LTS with npm works)

### Install

```bash
npm install
```

> `postinstall` automatically runs `node scripts/copy-tesseract.mjs` to copy local `tesseract.js` worker, core WASM files, and `eng.traineddata.gz` into `public/tesseract/`.

### Development Server

```bash
npm run dev
```

### Run Unit Tests

```bash
npm test
```

### Build for Production

```bash
npm run build
```

This runs `node scripts/copy-tesseract.mjs` (`prebuild`), TypeScript strict type-checking (`tsc -b`), and `vite build`, emitting `dist/` with the production CSP and `precache-manifest.js`.

### Preview Production Build (Tests CSP & Service Worker)

```bash
npm run preview
```

## Known Limits

- **OCR accuracy depends on photo quality**: Skewed angles, glare, heavy compression, handwritten numbers, or low-contrast photos may cause OCR to miss digits or fields, or produce partial masks. **Always inspect the preview carefully and adjust or draw manual solid black masks before downloading.**
- **Blur & Pixelate are weaker than Solid Black**: Pixelated or blurred text can sometimes remain partially inferable; use **Solid Black** for ID numbers and sensitive text.
- **Offline OCR requires first-use initialization**: The app shell and QR masker work offline immediately after the first page load, while OCR language/WASM files (`/tesseract/*`) are lazily cached on first OCR run.
- **Unsupported input formats**: HEIC/HEIF photos and PDFs are not decoded directly and must be converted/screenshotted to JPG, PNG, or WebP first.
- **Canvas resolution cap**: Images exceeding `4000px` on the longest side are downscaled proportionally in memory to stay responsive on mobile browsers.
"# safeshare" 
