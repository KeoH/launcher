#!/usr/bin/env node
// Generates a Tauri v2 static updater manifest (`latest.json`) from signed installer artifacts
// in a directory (each `<installer>` paired with a `<installer>.sig` file).
//
// Usage:
//   node generate-updater-manifest.mjs --dir <installers-dir> --tag <vX.Y.Z> --repo <owner/repo> --out <path> [--notes-file <path>]

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const val = argv[i + 1];
      if (!val || val.startsWith('--')) {
        throw new Error(`Missing value for --${key}`);
      }
      args[key] = val;
      i++;
    }
  }
  return args;
}

function detectArch(filename) {
  const lower = filename.toLowerCase();
  if (lower.includes('aarch64') || lower.includes('arm64')) return 'aarch64';
  if (lower.includes('x86_64') || lower.includes('amd64') || lower.includes('x64')) return 'x86_64';
  return null;
}

function platformKeysForFile(filename) {
  const arch = detectArch(filename);
  if (!arch) return [];

  const lower = filename.toLowerCase();
  if (lower.endsWith('.appimage')) {
    return [`linux-${arch}-appimage`, `linux-${arch}`];
  }
  if (lower.endsWith('.deb')) {
    return [`linux-${arch}-deb`];
  }
  if (lower.endsWith('.rpm')) {
    return [`linux-${arch}-rpm`];
  }
  if (lower.endsWith('-setup.exe')) {
    return [`windows-${arch}-nsis`, `windows-${arch}`];
  }
  if (lower.endsWith('.msi')) {
    return [`windows-${arch}-msi`];
  }
  if (lower.endsWith('.app.tar.gz')) {
    return [`darwin-${arch}`];
  }
  return [];
}

const args = parseArgs(process.argv.slice(2));
const { dir, tag, repo, out, 'notes-file': notesFile } = args;

if (!dir || !tag || !repo || !out) {
  console.error(
    'Usage: generate-updater-manifest.mjs --dir <dir> --tag <vX.Y.Z> --repo <owner/repo> --out <path> [--notes-file <path>]',
  );
  process.exit(1);
}

const entries = readdirSync(dir).sort();
const platforms = {};

for (const filename of entries) {
  if (filename.endsWith('.sig')) continue;
  const sigPath = join(dir, `${filename}.sig`);
  if (!existsSync(sigPath)) continue;

  const keys = platformKeysForFile(filename);
  if (keys.length === 0) continue;

  const signature = readFileSync(sigPath, 'utf8').trim();
  if (!signature) continue;

  const url = `https://github.com/${repo}/releases/download/${tag}/${encodeURIComponent(filename)}`;
  for (const key of keys) {
    platforms[key] = { url, signature };
  }
}

if (Object.keys(platforms).length === 0) {
  console.warn(`No signed updater artifacts (.sig) found in ${dir}; skipping ${out}.`);
  process.exit(0);
}

const notes = notesFile && existsSync(notesFile) ? readFileSync(notesFile, 'utf8').trim() : '';
const manifest = {
  version: tag.replace(/^v/, ''),
  notes,
  pub_date: new Date().toISOString(),
  platforms,
};

writeFileSync(out, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
console.log(`Generated ${out} with platforms: ${Object.keys(platforms).join(', ')}`);
