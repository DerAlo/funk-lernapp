#!/usr/bin/env node
// Baut die verschlüsselten Dateien für docs/data aus build/content.json und tools/secrets.json.
//
//   node tools/build-content.mjs
//
// Schreibt docs/data/content.enc, docs/data/config.enc und docs/data/users.json.
// Der Inhaltsschlüssel K liegt in build/content-key.b64 und wird wiederverwendet.
// Mit "invite" (Einladungscode) und Gist in secrets.json kommen dazu: users.json.invite (K mit dem Code
// eingepackt) sowie registry/registryOwner (Gist-ID und GitHub-Login im Klartext) für die Selbstregistrierung.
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
const usersFile = { version: 1, users };
if (secrets.invite && config.gist) {
  usersFile.invite = wrapContentKey(key, secrets.invite);
  usersFile.registry = config.gist.id;
  const owner = secrets.gist.owner ?? (await gistOwner(config.gist));
  if (owner) usersFile.registryOwner = owner;
  else console.warn('Warnung: Gist-Besitzer unbekannt (gist.owner in secrets.json), Nutzerliste nur über die API lesbar.');
} else if (secrets.invite) {
  console.warn('Warnung: Einladungscode ohne Gist-Sync wird ignoriert.');
}

/** GitHub-Login des Gist-Besitzers für die raw-URL (ohne Netz: null). */
async function gistOwner(gist) {
  try {
    const res = await fetch(`https://api.github.com/gists/${gist.id}`, {
      headers: { Authorization: `Bearer ${gist.token}`, Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(8000),
    });
    return res.ok ? ((await res.json()).owner?.login ?? null) : null;
  } catch {
    return null;
  }
}

writeFile(paths.contentEnc, encryptJson(key, content));
writeFile(paths.configEnc, encryptJson(key, config));
writeJson(paths.usersJson, usersFile);

console.log(
  `Fertig: ${Object.keys(content.questions).length} Fragen, ${content.paths.length} Lernpfade, ` +
    `${secrets.users.length} Nutzer, Gist-Sync ${config.gist ? 'an' : 'aus'}, Registrieren ${usersFile.invite ? 'an' : 'aus'}.`,
);
