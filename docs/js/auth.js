// Anmeldung nur mit Namen.
//
// Gerät entsperren: Einmal je Gerät entschlüsselt der gemeinsame Zugangscode (users.json → invite) den
// Inhaltsschlüssel K. K bleibt danach in localStorage (fla.device); die Anmeldung braucht nur noch den Namen.
// Der Code kann im Link stecken (…/#code=XXXX); app.js liest ihn und entfernt ihn sofort aus der Adresszeile.
//
// Name → Nutzer-ID = sha256(name.trim().toLowerCase()) (crypto.userId), daran hängen Fortschrittsdatei im Gist
// (progress-<id[0:16]>.json) und lokaler Speicher (fla.progress.<id[0:16]>). Bekannt ist ein Name, wenn er in
// users.json oder users-registry.json steht, es seine Fortschrittsdatei gibt oder auf diesem Gerät schon ein
// Stand von ihm liegt. Unbekannte Namen legt login() erst nach Rückfrage an (create = true).
//
// Sitzung: { name, id, key } in localStorage und sessionStorage (fla.session). key = K wie in der bisherigen
// Passwort-Anmeldung; ältere Sitzungen liefern so beim ersten Start den Geräteschlüssel.
import { base64ToBytes, bytesToBase64, decryptJson, importContentKey, unwrapContentKey, userId } from './crypto.js';
import { lookupUser, registerUser } from './registry.js';
import { progressFileName } from './sync.js';

const SESSION_KEY = 'fla.session';
const DEVICE_KEY = 'fla.device';
const NAMES_KEY = 'fla.names'; // auf diesem Gerät benutzte Namen (nur Anzeige im Anmeldefenster)
const REGISTRY_CACHE_KEY = 'fla.registry';
const NAMES_KEPT = 6;
export const NAME_MIN = 2;
export const NAME_MAX = 40;

export class LoginError extends Error {}

/** Name noch unbekannt: Das Formular fragt nach, ob ein neues Profil angelegt werden soll. */
export class UnknownNameError extends LoginError {
  constructor(name, offline) {
    super(`Profil „${name}“ gibt es noch nicht.`);
    this.profile = name;
    this.offline = offline;
  }
}

/** Der Geräteschlüssel passt nicht mehr zum Inhalt (neuer Inhaltsschlüssel): Zugangscode neu eingeben. */
export class DeviceLockedError extends LoginError {}

const local = () => globalThis.localStorage;
const tab = () => globalThis.sessionStorage;

function safeGet(storage, key) {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function safeSet(storage, key, value) {
  try {
    storage?.setItem(key, value);
  } catch {
    // Speicher gesperrt (privater Modus): dann gilt es nur für diesen Aufruf
  }
}

function safeRemove(storage, key) {
  try {
    storage?.removeItem(key);
  } catch {
    // nichts zu tun
  }
}

/**
 * Zugangscode aus dem Adress-Fragment: „#code=XXXX“, auch „#/code=XXXX“ oder mit weiteren Teilen „…&code=XXXX“.
 * Liefert den Code oder null.
 */
export function parseAccessCode(hash) {
  const text = String(hash ?? '').replace(/^#\/?\??/, '');
  for (const part of text.split(/[&?]/)) {
    const eq = part.indexOf('=');
    if (eq < 0 || part.slice(0, eq) !== 'code') continue;
    let value = part.slice(eq + 1);
    try {
      value = decodeURIComponent(value);
    } catch {
      // ungültige %-Folge: so lassen, wie sie ist
    }
    return value.trim() || null;
  }
  return null;
}

function readSession(storages = [tab(), local()]) {
  for (const storage of storages) {
    try {
      const session = JSON.parse(safeGet(storage, SESSION_KEY) ?? 'null');
      if (session && typeof session === 'object') return session;
    } catch {
      // unlesbar: nächste Quelle
    }
  }
  return null;
}

/**
 * Geräteschlüssel (K, Base64) oder null. Eine Sitzung aus der Zeit der Passwort-Anmeldung enthält K bereits:
 * dann wird er hier als Geräteschlüssel übernommen.
 */
export function deviceKey(storage = local(), tabStorage = tab()) {
  const stored = safeGet(storage, DEVICE_KEY);
  if (stored) return stored;
  const legacy = readSession([tabStorage, storage])?.key;
  if (typeof legacy === 'string' && legacy) {
    safeSet(storage, DEVICE_KEY, legacy);
    return legacy;
  }
  return null;
}

export function hasDeviceKey() {
  return !!deviceKey();
}

/** Auf diesem Gerät benutzte Namen, zuletzt benutzter zuerst. */
export function deviceNames(storage = local()) {
  try {
    const list = JSON.parse(safeGet(storage, NAMES_KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function rememberName(name, storage = local()) {
  const lower = name.toLowerCase();
  const list = [name, ...deviceNames(storage).filter((n) => n.toLowerCase() !== lower)].slice(0, NAMES_KEPT);
  safeSet(storage, NAMES_KEY, JSON.stringify(list));
}

async function fetchData(path, type) {
  const res = await fetch(path, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return type === 'json' ? res.json() : new Uint8Array(await res.arrayBuffer());
}

let opened = null; // { keyB64, promise } – Paket nur einmal je Schlüssel entschlüsseln

async function decryptPackage(rawKey) {
  const key = await importContentKey(rawKey);
  const [contentBytes, configBytes] = await Promise.all([fetchData('data/content.enc', 'bytes'), fetchData('data/config.enc', 'bytes')]);
  const [content, config] = await Promise.all([decryptJson(key, contentBytes), decryptJson(key, configBytes)]);
  return { content, config };
}

/** Öffnet das Inhaltspaket mit dem Geräteschlüssel. Passt er nicht mehr: Schlüssel weg, DeviceLockedError. */
async function openPackage(keyB64) {
  if (opened?.keyB64 !== keyB64) opened = { keyB64, promise: decryptPackage(base64ToBytes(keyB64)) };
  try {
    return await opened.promise;
  } catch (err) {
    opened = null;
    if (err.name === 'OperationError') {
      forgetDevice();
      throw new DeviceLockedError('Der Zugangscode dieses Geräts gilt nicht mehr. Bitte den aktuellen Zugangscode eingeben.');
    }
    throw err;
  }
}

/** Entsperrt dieses Gerät mit dem Zugangscode (= Einladungscode aus users.json). */
export async function unlockDevice(code) {
  const clean = String(code ?? '').trim();
  if (!clean) throw new LoginError('Bitte den Zugangscode eingeben.');
  const usersFile = await fetchData('data/users.json', 'json');
  if (!usersFile.invite) throw new LoginError('Für diese Seite ist kein Zugangscode eingerichtet.');
  let rawKey;
  try {
    rawKey = await unwrapContentKey(usersFile.invite, clean);
  } catch {
    throw new LoginError('Der Zugangscode stimmt nicht.');
  }
  safeSet(local(), DEVICE_KEY, bytesToBase64(rawKey));
}

/**
 * Ist die Nutzer-ID bekannt? users.json, lokaler Stand auf diesem Gerät, sonst Registry und Fortschrittsdatei
 * im Gist (ohne Netz: zuletzt gelesene Registry). Liefert { known, offline }.
 */
export async function isKnownUser({ id, usersFile, gist, storage = local() }) {
  if (usersFile?.users?.[id]) return { known: true, offline: false };
  if (safeGet(storage, `fla.progress.${id.slice(0, 16)}`)) return { known: true, offline: false };
  if (!gist?.token || !gist?.id) return { known: false, offline: false };
  return lookupUser(gist, id, progressFileName(id), storage);
}

export function checkNewName(name) {
  if (name.length < NAME_MIN || name.length > NAME_MAX) throw new LoginError(`Ein neuer Name braucht ${NAME_MIN} bis ${NAME_MAX} Zeichen.`);
}

/**
 * Meldet mit dem Namen an und liefert { user, content, config }; user = { name, id }.
 * Unbekannter Name: UnknownNameError, außer create = true (dann neues Profil, Eintrag in der Registry).
 */
export async function login(name, { create = false } = {}) {
  const cleanName = String(name ?? '').trim();
  if (!cleanName) throw new LoginError('Bitte deinen Namen eingeben.');
  const keyB64 = deviceKey();
  if (!keyB64) throw new DeviceLockedError('Dieses Gerät ist noch nicht entsperrt: Bitte den Zugangscode eingeben.');
  const [pkg, usersFile, id] = await Promise.all([openPackage(keyB64), fetchData('data/users.json', 'json'), userId(cleanName)]);
  const gist = pkg.config.gist;
  const { known, offline } = await isKnownUser({ id, usersFile, gist });
  if (!known) {
    if (!create) throw new UnknownNameError(cleanName, offline);
    checkNewName(cleanName);
    if (gist?.token && gist?.id) {
      try {
        await registerUser(gist, id);
      } catch (err) {
        // Ohne Netz: Das Profil entsteht trotzdem; spätestens die Fortschrittsdatei macht den Namen bekannt.
        console.warn('Name nicht in die Registry eingetragen', err);
      }
    }
  }
  const user = { name: cleanName, id };
  saveSession({ ...user, key: keyB64 });
  rememberName(cleanName);
  return { user, ...pkg };
}

function saveSession(session) {
  const text = JSON.stringify(session);
  safeSet(tab(), SESSION_KEY, text);
  safeSet(local(), SESSION_KEY, text);
}

/** Stellt eine gemerkte Sitzung wieder her oder liefert null (dann Anmeldefenster). */
export async function restoreSession() {
  const session = readSession();
  const keyB64 = deviceKey(); // übernimmt K aus einer Sitzung im alten Format
  if (!session?.id || !session?.name || !keyB64) return null;
  let pkg;
  try {
    pkg = await openPackage(keyB64);
  } catch (err) {
    if (err instanceof DeviceLockedError) return null;
    throw err;
  }
  const user = { name: session.name, id: session.id };
  saveSession({ ...user, key: keyB64 });
  rememberName(user.name);
  return { user, ...pkg };
}

/** „Name wechseln“: Sitzung beenden, das Gerät bleibt entsperrt. */
export function logout() {
  safeRemove(tab(), SESSION_KEY);
  safeRemove(local(), SESSION_KEY);
}

/** „Dieses Gerät vergessen“: Sitzung, Geräteschlüssel und Namensliste löschen. Lokale Lernstände bleiben. */
export function forgetDevice() {
  logout();
  opened = null;
  for (const key of [DEVICE_KEY, NAMES_KEY, REGISTRY_CACHE_KEY]) safeRemove(local(), key);
}
