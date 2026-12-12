#!/usr/bin/env node
// Trägt einen Namen fest als bekannt ein (oder entfernt ihn), ohne die Inhalte neu zu verschlüsseln.
// Nötig ist das nicht: Neue Namen legt die App nach Rückfrage selbst an (users-registry.json im Gist).
//
//   node tools/add-user.mjs <name>
//   node tools/add-user.mjs --remove <name>
//
// Aktualisiert docs/data/users.json und tools/secrets.json (damit der nächste Build den Namen behält).
import { existsSync } from 'node:fs';
import { userId } from './lib/pack.mjs';
import { paths, readJson, writeJson } from './lib/project.mjs';

const args = process.argv.slice(2);
const remove = args[0] === '--remove';
const name = (remove ? args[1] : args[0])?.trim();
if (!name) {
  console.error('Aufruf: node tools/add-user.mjs <name>  |  --remove <name>');
  process.exit(1);
}

const usersFile = existsSync(paths.usersJson) ? readJson(paths.usersJson) : { version: 1, users: {} };
const secrets = existsSync(paths.secrets) ? readJson(paths.secrets) : { users: [] };
const id = userId(name);
secrets.users = (secrets.users ?? []).filter((u) => userId(u.name) !== id);

if (remove) {
  delete usersFile.users[id];
} else {
  // Vorhandenen Eintrag (z. B. noch mit altem Passwort-Schlüssel) nicht anfassen
  usersFile.users[id] ??= {};
  secrets.users.push({ name });
}

writeJson(paths.usersJson, usersFile);
writeJson(paths.secrets, secrets);
console.log(`${remove ? 'Entfernt' : 'Gespeichert'}: ${name} (${Object.keys(usersFile.users).length} fest bekannte Namen)`);
