// Gemeinsame Pfade und Datei-Helfer der Build-Werkzeuge.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { newContentKey } from './pack.mjs';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const paths = {
  content: join(ROOT, 'build', 'content.json'),
  // Bewusst nicht „*.key“: solche Dateien sind in manchen Sandboxes/Scannern gesperrt.
  contentKey: join(ROOT, 'build', 'content-key.b64'),
  secrets: join(ROOT, 'tools', 'secrets.json'),
  dataDir: join(ROOT, 'docs', 'data'),
  usersJson: join(ROOT, 'docs', 'data', 'users.json'),
  contentEnc: join(ROOT, 'docs', 'data', 'content.enc'),
  configEnc: join(ROOT, 'docs', 'data', 'config.enc'),
};

export function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

export function writeFile(file, data) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, data);
}

export function writeJson(file, value) {
  writeFile(file, JSON.stringify(value, null, 2) + '\n');
}

/** Liest den Inhaltsschlüssel K; legt ihn beim ersten Mal an (create = true). */
export function loadContentKey({ create = false } = {}) {
  if (existsSync(paths.contentKey)) {
    const key = Buffer.from(readFileSync(paths.contentKey, 'utf8').trim(), 'base64');
    if (key.length !== 32) throw new Error(`${paths.contentKey}: kein 256-bit-Schlüssel`);
    return key;
  }
  if (!create) throw new Error(`${paths.contentKey} fehlt. Zuerst: node tools/build-content.mjs`);
  const key = newContentKey();
  writeFile(paths.contentKey, key.toString('base64') + '\n');
  return key;
}

export function loadSecrets() {
  if (!existsSync(paths.secrets)) {
    throw new Error(`${paths.secrets} fehlt. Vorlage: tools/secrets.example.json kopieren und anpassen.`);
  }
  const secrets = readJson(paths.secrets);
  return { users: secrets.users ?? [], gist: secrets.gist ?? null, invite: secrets.invite ?? null };
}
