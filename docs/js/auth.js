// Anmeldung: Passwort → Inhaltsschlüssel K → Inhalt und Konfiguration entschlüsseln.
// Sitzung: K liegt in sessionStorage (dieser Tab) und bei „angemeldet bleiben“ zusätzlich in localStorage.
import { base64ToBytes, bytesToBase64, decryptJson, importContentKey, unwrapContentKey, userId } from './crypto.js';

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

/** Meldet an und liefert { user, content, config }. user = { name, id }. */
export async function login(name, password, remember) {
  const id = await userId(name);
  const { users } = await fetchData('data/users.json', 'json');
  const entry = users[id];
  if (!entry) throw new LoginError('Name oder Passwort stimmt nicht.');
  let rawKey;
  try {
    rawKey = await unwrapContentKey(entry, password);
  } catch {
    throw new LoginError('Name oder Passwort stimmt nicht.');
  }
  const user = { name: name.trim(), id };
  const pkg = await openPackage(rawKey);
  saveSession({ ...user, key: bytesToBase64(rawKey) }, remember);
  return { user, ...pkg };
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
