#!/usr/bin/env node
// Baut die verschlüsselten Dateien für docs/data aus build/content.json und tools/secrets.json.
//
//   node tools/build-content.mjs
//
// Schreibt docs/data/content.enc, docs/data/config.enc und docs/data/users.json.
// Der Inhaltsschlüssel K liegt in build/content-key.b64 und wird wiederverwendet.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { encryptJson, userId, wrapContentKey } from './lib/pack.mjs';
import { loadContentKey, loadSecrets, paths, readJson, writeFile, writeJson } from './lib/project.mjs';
import { validateContent } from './lib/validate.mjs';

const content = readJson(paths.content);
const secrets = loadSecrets();
const formelIndexFile = join(paths.dataDir, 'formelsammlung', 'index.json');
const formelIndex = existsSync(formelIndexFile) ? readJson(formelIndexFile) : null;

const { errors, warnings } = validateContent(content, formelIndex);
for (const w of warnings) console.warn(`Warnung: ${w}`);
if (errors.length) {
  for (const e of errors) console.error(`Fehler: ${e}`);
  process.exit(1);
}
if (!secrets.users.length) {
  console.error('Fehler: tools/secrets.json enthält keine Nutzer.');
  process.exit(1);
}

const key = loadContentKey({ create: true });
const config = secrets.gist?.token && secrets.gist?.id ? { gist: secrets.gist } : {};
const users = {};
for (const { name, password } of secrets.users) {
  users[userId(name)] = wrapContentKey(key, password);
}

writeFile(paths.contentEnc, encryptJson(key, content));
writeFile(paths.configEnc, encryptJson(key, config));
writeJson(paths.usersJson, { version: 1, users });

console.log(
  `Fertig: ${Object.keys(content.questions).length} Fragen, ${content.paths.length} Lernpfade, ` +
    `${secrets.users.length} Nutzer, Gist-Sync ${config.gist ? 'an' : 'aus'}.`,
);
