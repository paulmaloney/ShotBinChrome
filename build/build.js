// build/build.js
// Simple multi-target builder for ShotBin extension (Chrome + Firefox).
// Copies /src into /dist/{chrome,firefox} and drops the right manifest.json.

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ROOT = path.resolve(__dirname, '..');
const SRC_DIR = path.join(ROOT, 'src');
const MANIFESTS_DIR = path.join(ROOT, 'manifests');
const DIST_DIR = path.join(ROOT, 'dist');

function rm(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function copyFile(src, dest) {
  ensureDir(path.dirname(dest));
  fs.copyFileSync(src, dest);
}

function copyDir(src, dest) {
  ensureDir(dest);

  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);

    if (entry.isDirectory()) {
      copyDir(s, d);
    } else if (entry.isFile()) {
      copyFile(s, d);
    }
    // ignore symlinks etc.
  }
}

function writeManifest(target, outDir) {
  const manifestSrc = path.join(MANIFESTS_DIR, `${target}.mv3.json`);
  const manifestDest = path.join(outDir, 'manifest.json');

  if (!fs.existsSync(manifestSrc)) {
    throw new Error(`Missing manifest template: ${manifestSrc}`);
  }

  copyFile(manifestSrc, manifestDest);
}

function buildTarget(target) {
  const outDir = path.join(DIST_DIR, target);

  rm(outDir);
  ensureDir(outDir);

  // Copy all extension files
  copyDir(SRC_DIR, outDir);

  // Drop in the correct manifest.json
  writeManifest(target, outDir);

  console.log(`✅ Built ${target} -> ${outDir}`);
}

function main() {
  ensureDir(DIST_DIR);

  const targets = ['chrome', 'firefox'];

  for (const t of targets) {
    buildTarget(t);
  }

  console.log('🎉 Done.');
}

main();