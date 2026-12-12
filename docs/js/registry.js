// Bekannte Namen: Datei users-registry.json im Sync-Gist.
// Format: { version: 1, users: { <sha256(name klein)>: { createdAt, updatedAt } } }
// Nur Nutzer-IDs, keine Namen. Ältere Einträge (bis Dezember 2026, Anmeldung mit Passwort) enthalten zusätzlich
// { salt, iterations, iv, wrappedKey }; sie bleiben gültig und zählen weiter als bekannter Name.
//
// Gelesen und geschrieben wird mit dem Gist-Token aus config.enc: Die Anmeldung braucht ein entsperrtes Gerät,
// also liegt der Token dann schon vor. Der zuletzt gelesene Stand liegt als Notfallkopie in localStorage
// (ohne Netz lässt sich so trotzdem prüfen, ob ein Name bekannt ist).

export const REGISTRY_FILE = 'users-registry.json';
const API = 'https://api.github.com/gists/';
const CACHE_KEY = 'fla.registry';

export class NameTakenError extends Error {
  constructor() {
    super('Name vergeben');
  }
}

export function emptyRegistry() {
  return { version: 1, users: {} };
}

function normalizeRegistry(data) {
  const users = data && typeof data.users === 'object' && data.users && !Array.isArray(data.users) ? data.users : {};
  return { version: 1, users };
}

function authHeaders(token) {
  return { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
}

/** Holt eine Datei aus einer Gist-Antwort; große Dateien (truncated) über raw_url. null = Datei fehlt. */
export async function gistFileText(gistJson, fileName) {
  const file = gistJson?.files?.[fileName];
  if (!file) return null;
  if (!file.truncated) return file.content;
  const raw = await fetch(file.raw_url, { cache: 'no-store' });
  if (!raw.ok) throw new Error(`Gist-Datei lesen: HTTP ${raw.status}`);
  return raw.text();
}

function cacheRegistry(storage, gistId, registry) {
  try {
    storage?.setItem(CACHE_KEY, JSON.stringify({ gist: gistId, at: Date.now(), registry }));
  } catch {
    // Speicher voll oder gesperrt: dann eben ohne Notfall-Kopie
  }
}

/** Zuletzt gelesener Stand der Registry dieses Gists oder null. */
export function cachedRegistry(gistId, storage = globalThis.localStorage) {
  try {
    const cached = JSON.parse(storage?.getItem(CACHE_KEY) ?? 'null');
    return cached?.gist === gistId ? normalizeRegistry(cached.registry) : null;
  } catch {
    return null;
  }
}

async function readGist(gist) {
  // ?t= umgeht den bis zu 60 s alten API-Cache (sonst überschreibt ein veralteter Stand einen frischen Eintrag)
  const res = await fetch(`${API}${gist.id}?t=${Date.now()}`, { headers: authHeaders(gist.token), cache: 'no-store' });
  if (!res.ok) throw new Error(`Gist lesen: HTTP ${res.status}`);
  return res.json();
}

async function registryOf(gistJson) {
  const text = await gistFileText(gistJson, REGISTRY_FILE);
  return text == null ? emptyRegistry() : normalizeRegistry(JSON.parse(text));
}

/** Liest die Registry (immer aktuell) und merkt sie als Notfallkopie. */
export async function readRegistry(gist, storage = globalThis.localStorage) {
  const registry = await registryOf(await readGist(gist));
  cacheRegistry(storage, gist.id, registry);
  return registry;
}

/**
 * Ist die Nutzer-ID im Gist bekannt? Ja, wenn sie in der Registry steht oder es ihre Fortschrittsdatei gibt.
 * Ohne Netz zählt die Notfallkopie der Registry. Liefert { known, offline }.
 */
export async function lookupUser(gist, userId, progressFile, storage = globalThis.localStorage) {
  try {
    const json = await readGist(gist);
    const registry = await registryOf(json);
    cacheRegistry(storage, gist.id, registry);
    return { known: !!registry.users[userId] || !!json.files?.[progressFile], offline: false };
  } catch (err) {
    console.warn(err);
    return { known: !!cachedRegistry(gist.id, storage)?.users[userId], offline: true };
  }
}

/**
 * Trägt einen Nutzer ein oder ändert seinen Eintrag. create = true: vorhandene Einträge nie überschreiben
 * (NameTakenError). Liefert die geschriebene Registry.
 */
export async function putRegistryEntry(gist, userId, entry = {}, { create = false, now = Date.now(), storage = globalThis.localStorage } = {}) {
  const registry = await readRegistry(gist, storage);
  if (create && registry.users[userId]) throw new NameTakenError();
  registry.users[userId] = { ...registry.users[userId], ...entry, updatedAt: now };
  await writeRegistry(gist, registry);
  cacheRegistry(storage, gist.id, registry);
  return registry;
}

/** Neuer Name: Eintrag ohne Schlüssel. Steht die ID schon drin, bleibt der Eintrag unverändert (false). */
export async function registerUser(gist, userId, { now = Date.now(), storage = globalThis.localStorage } = {}) {
  try {
    await putRegistryEntry(gist, userId, { createdAt: now }, { create: true, now, storage });
    return true;
  } catch (err) {
    if (err instanceof NameTakenError) return false;
    throw err;
  }
}

/** Entfernt einen Eintrag (für Aufräumen und Tests). */
export async function removeRegistryEntry(gist, userId, storage = globalThis.localStorage) {
  const registry = await readRegistry(gist, storage);
  if (!registry.users[userId]) return false;
  delete registry.users[userId];
  await writeRegistry(gist, registry);
  cacheRegistry(storage, gist.id, registry);
  return true;
}

async function writeRegistry(gist, registry) {
  const res = await fetch(API + gist.id, {
    method: 'PATCH',
    headers: { ...authHeaders(gist.token), 'Content-Type': 'application/json' },
    body: JSON.stringify({ files: { [REGISTRY_FILE]: { content: JSON.stringify(registry, null, 1) } } }),
  });
  if (!res.ok) throw new Error(`Gist schreiben: HTTP ${res.status}`);
}
