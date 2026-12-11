import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const nodeModulesDir = path.join(rootDir, 'node_modules');
const destDir = path.join(rootDir, 'public', 'tesseract');

const workerSrc = path.join(nodeModulesDir, 'tesseract.js', 'dist', 'worker.min.js');
const coreDir = path.join(nodeModulesDir, 'tesseract.js-core');
const langBestIntSrc = path.join(
  nodeModulesDir,
  '@tesseract.js-data',
  'eng',
  '4.0.0_best_int',
  'eng.traineddata.gz',
);
const langFallbackSrc = path.join(
  nodeModulesDir,
  '@tesseract.js-data',
  'eng',
  '4.0.0',
  'eng.traineddata.gz',
);

const langSrc = existsSync(langBestIntSrc) ? langBestIntSrc : langFallbackSrc;

if (!existsSync(workerSrc)) {
  throw new Error(`Missing Tesseract worker script at ${workerSrc}`);
}
if (!existsSync(coreDir)) {
  throw new Error(`Missing tesseract.js-core directory at ${coreDir}`);
}
if (!existsSync(langSrc)) {
  throw new Error(`Missing English traineddata at ${langSrc}`);
}

rmSync(destDir, { recursive: true, force: true });
mkdirSync(destDir, { recursive: true });

copyFileSync(workerSrc, path.join(destDir, 'worker.min.js'));

const coreFiles = readdirSync(coreDir).filter(
  (file) =>
    file.startsWith('tesseract-core') &&
    (file.endsWith('.js') || file.endsWith('.wasm')),
);

if (coreFiles.length === 0) {
  throw new Error(`No tesseract-core WASM/JS files found in ${coreDir}`);
}

for (const file of coreFiles) {
  copyFileSync(path.join(coreDir, file), path.join(destDir, file));
}

copyFileSync(langSrc, path.join(destDir, 'eng.traineddata.gz'));

console.log(
  `Copied worker.min.js, ${coreFiles.length} core files, and eng.traineddata.gz to public/tesseract/`,
);
