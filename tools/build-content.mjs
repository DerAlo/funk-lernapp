#!/usr/bin/env node
// Baut die verschlüsselten Dateien für docs/data aus build/content.json und tools/secrets.json.
//
//   node tools/build-content.mjs
//
// Schreibt docs/data/content.enc, docs/data/config.enc und docs/data/users.json.
// Der Inhaltsschlüssel K liegt in build/content-key.b64 und wird wiederverwendet (ein neuer K macht alle
// entsperrten Geräte ungültig; dann braucht jedes Gerät wieder den Zugangscode).
// users.json: invite = K mit dem Zugangscode ("invite" in secrets.json) eingepackt, users = fest bekannte Namen
// (nur sha256(name klein) → {}; Passwörter gibt es nicht mehr), mit Gist dazu registry/registryOwner.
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
if (!secrets.invite) {
  console.error('Fehler: tools/secrets.json enthält keinen Zugangscode ("invite"); ohne ihn lässt sich kein Gerät entsperren.');
  process.exit(1);
}

const key = loadContentKey({ create: true });
const config = secrets.gist?.token && secrets.gist?.id ? { gist: secrets.gist } : {};
// Fest bekannte Namen (ein "password" aus der Zeit der Passwort-Anmeldung wird ignoriert).
const users = Object.fromEntries(secrets.users.map(({ name }) => [userId(name), {}]));
const usersFile = { version: 1, users, invite: wrapContentKey(key, secrets.invite) };
if (config.gist) {
  usersFile.registry = config.gist.id;
  const owner = secrets.gist.owner ?? (await gistOwner(config.gist));
  if (owner) usersFile.registryOwner = owner;
  else console.warn('Warnung: Gist-Besitzer unbekannt (gist.owner in secrets.json).');
} else {
  console.warn('Warnung: ohne Gist-Sync bleibt der Fortschritt auf dem Gerät, neue Namen werden nicht gemerkt.');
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
    `${secrets.users.length} fest bekannte Namen, Gist-Sync ${config.gist ? 'an' : 'aus'}.`,
);
