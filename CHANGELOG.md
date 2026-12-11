# Changelog

All notable changes to SafeShare are documented in this file.

## [0.1.0] - 2026-12-11

### Added
- **Multi-field local OCR auto-masking (`src/lib/sensitiveFields.ts`, `src/lib/aadhaarOcr.ts`, `src/components/AutoMaskBar.tsx`, `src/hooks/useAutoMasking.ts`)**:
  - Added **"Mask all sensitive fields"** one-click detection running dual-pass (`SPARSE_TEXT` + `AUTO`) local Tesseract.js OCR and `jsQR` scanning together.
  - Added PAN detection (masks first 6 characters via `PAN_MASKED_PREFIX_CHARS`, keeps last 4 visible, tolerates common `0/O`, `1/I`, `5/S`, `8/B` OCR substitutions by slot, rejects plain 10-letter words and pure 10-digit numbers).
  - Added DOB and Year of Birth detection (`dd/mm/yyyy`, `dd-mm-yyyy`, `dd.mm.yyyy`, `Year of Birth` / `YOB`, while skipping non-DOB issue/download/expiry dates).
  - Added Indian mobile number detection (`+91`, `91`, `0`, spaced/hyphenated formats; masks prefix and first 8 digits while keeping the last 2 digits visible; excludes 10-digit runs inside Aadhaar and VID numbers).
  - Added optional 16-digit Virtual ID (VID) masking controlled by **"Also mask VID (16-digit)"** (unchecked by default; masks first 12 digits and keeps last 4 visible when enabled).
  - Added 65% overlap deduplication (`filterDuplicateFieldBoxes`) and redaction source tag chips (`Aadhaar`, `PAN`, `DOB`, `Mobile`, `VID`, `QR`, `Manual`) in `src/App.tsx`.
- **Interactive box editing & Undo/Redo (`src/components/PreviewCanvas.tsx`, `src/components/RedactionToolbar.tsx`, `src/hooks/useRedactions.ts`, `src/lib/coordinates.ts`)**:
  - Added tap/click selection on existing redaction boxes with a DOM-only `sky-400` selection overlay, source badge, and 44×44px corner resize handles (`nw`, `ne`, `sw`, `se`) enforcing a 6px minimum box size (`MIN_BOX_SIZE`) and image-bound clamping.
  - Added live pointer-drag moving and resizing that commit as single undoable history steps, plus mode switching (`Solid Black`, `Blur`, `Pixelate`) for the selected box and `locked` box protection.
  - Added **Redo** (`Ctrl+Shift+Z` / `Cmd+Shift+Z`, `Ctrl+Y` / `Cmd+Y`, and toolbar button) alongside **Undo** (`Ctrl+Z` / `Cmd+Z`) and **Delete** (`Delete` / `Backspace` and toolbar button).
  - Added inline safety reminder `"Solid black is the safest for ID numbers."` when `Blur` or `Pixelate` is active or selected.
- **Privacy, safety & mobile UX polish (`src/components/UploadZone.tsx`, `src/components/WatermarkControls.tsx`, `src/components/ExportPanel.tsx`, `src/components/Header.tsx`, `src/index.css`)**:
  - Added **"Take photo"** (`capture="environment"`) camera upload option and **"How your privacy is protected"** section on the upload screen.
  - Added quick-pick watermark text presets (`"For KYC only"`, `"Shared only for verification"`, `"Do not copy"`).
  - Added accessible inline confirmation (`"No parts are masked. Download anyway?"`) when exporting with zero masks, avoiding `window.confirm`.
  - Enforced `>= 44px` mobile touch targets, `touch-action: manipulation`, and strict dark glassmorphism styling with `sky-400` accents.
- **Offline installable PWA & production CSP (`public/sw.js`, `public/manifest.webmanifest`, `public/icons/*`, `vite.config.ts`, `src/main.tsx`)**:
  - Added zero-dependency Service Worker (`safeshare-shell-v1` and lazy `safeshare-tesseract-v1`), build-time `./precache-manifest.js` generation, app manifest, generated PNG/SVG app icons, and **"Ready for offline use"** header status indicator.
  - Enforced production Content Security Policy (`default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; object-src 'none'`).
- **Tests (`src/lib/__tests__/`)**:
  - Expanded unit test coverage across `aadhaarOcr.test.ts`, `sensitiveFields.test.ts`, and `safeshare.test.ts` (29 tests total).

### Fixed
- Ensured all `RedactionToolbar` mode toggle buttons (`Solid Black`, `Blur`, `Pixelate`) meet the `44×44px` minimum touch target width (`min-w-[44px]`) on 375px mobile viewports.
