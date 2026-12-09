// Anmeldung: Passwort → Inhaltsschlüssel K → Inhalt und Konfiguration entschlüsseln.
// Sitzung: K liegt in sessionStorage (dieser Tab) und bei „angemeldet bleiben“ zusätzlich in localStorage.
// Nutzer stehen in data/users.json (vom Build) oder, selbst registriert, in users-registry.json im Gist.
import { base64ToBytes, bytesToBase64, decryptJson, importContentKey, unwrapContentKey, userId, wrapContentKey } from './crypto.js';
import { fetchPublicRegistry, NameTakenError, putRegistryEntry, readRegistry } from './registry.js';

const SESSION_KEY = 'fla.session';

export class LoginError extends Error {}

async function fetchData(path, type) {
  const res = await fetch(path, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return type === 'json' ? res.json() : new Uint8Array(await res.arrayBuffer());
}

async function openPackage(rawKey) {
  const key = await importContentKey(rawKey);
  const [contentBytes, configBytes] = await Promise.all([
    fetchData('data/content.enc', 'bytes'),
    fetchData('data/config.enc', 'bytes'),
  ]);
  const [content, config] = await Promise.all([decryptJson(key, contentBytes), decryptJson(key, configBytes)]);
  return { content, config };
}

/** Versucht die Einträge der Reihe nach; liefert K oder null. */
async function tryUnwrap(entries, password) {
  for (const entry of entries) {
    if (!entry) continue;
    try {
      return await unwrapContentKey(entry, password);
    } catch {
      // nächster Eintrag
    }
  }
  return null;
}

/** Registry-Eintrag zu einer Nutzer-ID (ohne Anmeldung gelesen); null, wenn keine Registry oder nicht erreichbar. */
async function publicRegistryEntry(usersFile, id) {
  if (!usersFile.registry) return null;
  try {
    const registry = await fetchPublicRegistry({ id: usersFile.registry, owner: usersFile.registryOwner });
    return registry.users[id] ?? null;
  } catch (err) {
    console.warn(err);
    return null;
  }
}

/**
 * Meldet an und liefert { user, content, config }. user = { name, id }.
 * Ein Registry-Eintrag (eigenes oder geändertes Passwort) wird vor dem Eintrag aus users.json probiert.
 */
export async function login(name, password, remember) {
  const id = await userId(name);
  const usersFile = await fetchData('data/users.json', 'json');
  const fromRegistry = await publicRegistryEntry(usersFile, id);
  const rawKey = await tryUnwrap([fromRegistry, usersFile.users?.[id]], password);
  if (!rawKey) throw new LoginError('Name oder Passwort stimmt nicht.');
  const user = { name: name.trim(), id };
  const pkg = await openPackage(rawKey);
  saveSession({ ...user, key: bytesToBase64(rawKey) }, remember);
  return { user, ...pkg };
}

export const MIN_PASSWORD = 6;

function checkNewPassword(password, repeat) {
  if (password.length < MIN_PASSWORD) throw new LoginError(`Das Passwort braucht mindestens ${MIN_PASSWORD} Zeichen.`);
  if (password !== repeat) throw new LoginError('Die beiden Passwörter sind verschieden.');
}

/**
 * Registriert einen neuen Nutzer mit Einladungscode: Code entsperrt K, K entsperrt config.enc mit dem
 * Gist-Token, der neue Eintrag (K mit eigenem Passwort) kommt in users-registry.json. Danach angemeldet.
 */
export async function register({ invite, name, password, repeat, remember }) {
  const cleanName = String(name ?? '').trim();
  if (cleanName.length < 2 || cleanName.length > 40) throw new LoginError('Der Name braucht 2 bis 40 Zeichen.');
  checkNewPassword(password, repeat);
  const usersFile = await fetchData('data/users.json', 'json');
  if (!usersFile.invite || !usersFile.registry) throw new LoginError('Registrieren ist hier nicht eingerichtet.');
  const rawKey = await tryUnwrap([usersFile.invite], String(invite ?? '').trim());
  if (!rawKey) throw new LoginError('Der Einladungscode stimmt nicht.');
  const pkg = await openPackage(rawKey);
  const gist = pkg.config.gist;
  if (!gist?.token || !gist?.id) throw new LoginError('Registrieren geht nur mit eingerichtetem Gist-Sync.');
  const id = await userId(cleanName);
  if (usersFile.users?.[id]) throw new LoginError('Name vergeben.');
  try {
    await putRegistryEntry(gist, id, await wrapContentKey(rawKey, password), { create: true });
  } catch (err) {
    if (err instanceof NameTakenError) throw new LoginError('Name vergeben.');
    throw err;
  }
  const user = { name: cleanName, id };
  saveSession({ ...user, key: bytesToBase64(rawKey) }, remember);
  return { user, ...pkg };
}

/** Ändert das eigene Passwort: prüft das bisherige und schreibt den Registry-Eintrag neu. */
export async function changePassword({ user, gist, current, password, repeat }) {
  checkNewPassword(password, repeat);
  if (!gist?.token || !gist?.id) throw new LoginError('Passwort ändern geht nur mit eingerichtetem Gist-Sync.');
  const session = readSession();
  if (!session || session.id !== user.id) throw new LoginError('Sitzung abgelaufen, bitte neu anmelden.');
  const [usersFile, registry] = await Promise.all([fetchData('data/users.json', 'json'), readRegistry(gist)]);
  const ok = await tryUnwrap([registry.users[user.id], usersFile.users?.[user.id]], current);
  if (!ok) throw new LoginError('Das bisherige Passwort stimmt nicht.');
  const rawKey = base64ToBytes(session.key);
  await putRegistryEntry(gist, user.id, await wrapContentKey(rawKey, password));
}

function readSession() {
  try {
    return JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? localStorage.getItem(SESSION_KEY) ?? 'null');
  } catch {
    return null;
  }
}

function saveSession(session, remember) {
  const text = JSON.stringify(session);
  sessionStorage.setItem(SESSION_KEY, text);
  if (remember) localStorage.setItem(SESSION_KEY, text);
  else localStorage.removeItem(SESSION_KEY);
}

/** Stellt eine gemerkte Sitzung wieder her oder liefert null. */
export async function restoreSession() {
  const text = sessionStorage.getItem(SESSION_KEY) ?? localStorage.getItem(SESSION_KEY);
  if (!text) return null;
  try {
    const { name, id, key } = JSON.parse(text);
    const pkg = await openPackage(base64ToBytes(key));
    sessionStorage.setItem(SESSION_KEY, text);
    return { user: { name, id }, ...pkg };
  } catch (err) {
    // Schlüssel passt nicht mehr (z. B. neues Paket mit neuem K): neu anmelden.
    if (err.name === 'OperationError') logout();
    else throw err;
    return null;
  }
}

export function logout() {
  sessionStorage.removeItem(SESSION_KEY);
  localStorage.removeItem(SESSION_KEY);
}
