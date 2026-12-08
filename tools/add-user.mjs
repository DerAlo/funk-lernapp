#!/usr/bin/env node
// Legt einen Nutzer an oder ändert sein Passwort, ohne die Inhalte neu zu verschlüsseln.
//
//   node tools/add-user.mjs <name> <passwort>
//   node tools/add-user.mjs --remove <name>
//
// Aktualisiert docs/data/users.json und trägt den Nutzer in tools/secrets.json nach,
// damit ihn der nächste build-content.mjs-Lauf behält.
import { existsSync } from 'node:fs';
import { userId, wrapContentKey } from './lib/pack.mjs';
import { loadContentKey, paths, readJson, writeJson } from './lib/project.mjs';

const args = process.argv.slice(2);
const remove = args[0] === '--remove';
const [name, password] = remove ? args.slice(1) : args;
if (!name || (!remove && !password)) {
  console.error('Aufruf: node tools/add-user.mjs <name> <passwort>  |  --remove <name>');
  process.exit(1);
}

const usersFile = existsSync(paths.usersJson) ? readJson(paths.usersJson) : { version: 1, users: {} };
const secrets = existsSync(paths.secrets) ? readJson(paths.secrets) : { users: [] };
const id = userId(name);
secrets.users = (secrets.users ?? []).filter((u) => userId(u.name) !== id);

if (remove) {
  delete usersFile.users[id];
} else {
  usersFile.users[id] = wrapContentKey(loadContentKey(), password);
  secrets.users.push({ name, password });
}

writeJson(paths.usersJson, usersFile);
writeJson(paths.secrets, secrets);
console.log(`${remove ? 'Entfernt' : 'Gespeichert'}: ${name} (${Object.keys(usersFile.users).length} Nutzer insgesamt)`);
