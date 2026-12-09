// Selbst registrierte Nutzer: Datei users-registry.json im Sync-Gist.
// Format: { version: 1, users: { <sha256(name klein)>: { salt, iterations, iv, wrappedKey, updatedAt } } }
// Die Einträge enthalten nur den mit dem eigenen Passwort eingepackten Inhaltsschlüssel, keine Namen.
//
// Lesen ohne Anmeldung (vor dem Login gibt es noch kein Token):
//   1. GitHub-API ohne Token (CORS erlaubt, mit ?t= aktuell, aber nur 60 Anfragen/Stunde je IP)
//   2. raw-URL gist.githubusercontent.com/<owner>/<id>/raw/… (CORS erlaubt, ohne Limit, bis 5 min Cache)
//   3. zuletzt erfolgreich gelesener Stand aus localStorage
// Schreiben nur mit dem Gist-Token aus config.enc (nach Einladungscode oder Anmeldung).

export const REGISTRY_FILE = 'users-registry.json';
const API = 'https://api.github.com/gists/';
const RAW = 'https://gist.githubusercontent.com/';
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
  const users = data && typeof data.users === 'object' && !Array.isArray(data.users) ? data.users : {};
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

/** Je Nutzer gewinnt der jüngere Eintrag (updatedAt); nur in einer Liste vorhandene bleiben. */
export function mergeRegistries(a, b) {
  const users = { ...(a?.users ?? {}) };
  for (const [id, entry] of Object.entries(b?.users ?? {})) {
    if (!users[id] || (entry.updatedAt ?? 0) >= (users[id].updatedAt ?? 0)) users[id] = entry;
  }
  return { version: 1, users };
}

function cacheRegistry(storage, gistId, registry) {
  try {
    storage?.setItem(CACHE_KEY, JSON.stringify({ gist: gistId, at: Date.now(), registry }));
  } catch {
    // Speicher voll oder gesperrt: dann eben ohne Notfall-Kopie
  }
}

function cachedRegistry(storage, gistId) {
  try {
    const cached = JSON.parse(storage?.getItem(CACHE_KEY) ?? 'null');
    return cached?.gist === gistId ? normalizeRegistry(cached.registry) : null;
  } catch {
    return null;
  }
}

/**
 * Liest die Registry ohne Token. Wirft nur, wenn weder API noch raw-URL noch Cache etwas liefern.
 * @param {{ id: string, owner?: string }} where
 */
export async function fetchPublicRegistry({ id, owner }, storage = globalThis.localStorage) {
  const errors = [];
  // Gelesene Stände können kurz veraltet sein (direkt nach dem Schreiben, CDN der raw-URL). Was dieses Gerät
  // selbst geschrieben hat (Registrieren, Passwort ändern), liegt im Cache und gewinnt, wenn es jünger ist.
  const cached = cachedRegistry(storage, id);
  const remember = (fetched) => {
    const registry = mergeRegistries(fetched, cached);
    cacheRegistry(storage, id, registry);
    return registry;
  };
  try {
    // ?t= umgeht den 60-s-Cache der API (sonst sieht ein anderes Gerät ein geändertes Passwort erst später)
    const res = await fetch(`${API}${id}?t=${Date.now()}`, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' });
    if (!res.ok) throw new Error(`API HTTP ${res.status}`);
    const text = await gistFileText(await res.json(), REGISTRY_FILE);
    return remember(text == null ? emptyRegistry() : normalizeRegistry(JSON.parse(text)));
  } catch (err) {
    errors.push(err.message);
  }
  if (owner) {
    try {
      // Der Zeitstempel umgeht Browser-Caches; das CDN von GitHub kann trotzdem bis zu 5 Minuten alt sein.
      const res = await fetch(`${RAW}${owner}/${id}/raw/${REGISTRY_FILE}?t=${Date.now()}`, { cache: 'no-store' });
      // 404: Datei gibt es (noch) nicht; nicht cachen, falls nur der Besitzername falsch ist
      if (res.status === 404) return cached ?? emptyRegistry();
      if (!res.ok) throw new Error(`raw HTTP ${res.status}`);
      return remember(normalizeRegistry(await res.json()));
    } catch (err) {
      errors.push(err.message);
    }
  }
  if (cached) return cached;
  throw new Error(`Nutzerliste nicht erreichbar (${errors.join('; ')})`);
}

/** Liest die Registry mit Token (immer aktuell). */
export async function readRegistry(gist) {
  // ?t= auch hier: sonst kann ein bis zu 60 s alter Stand einen frischen Eintrag überschreiben
  const res = await fetch(`${API}${gist.id}?t=${Date.now()}`, { headers: authHeaders(gist.token), cache: 'no-store' });
  if (!res.ok) throw new Error(`Gist lesen: HTTP ${res.status}`);
  const text = await gistFileText(await res.json(), REGISTRY_FILE);
  return text == null ? emptyRegistry() : normalizeRegistry(JSON.parse(text));
}

/**
 * Trägt einen Nutzer ein oder ändert seinen Eintrag. create = true: vorhandene Einträge nie überschreiben
 * (NameTakenError). Liefert die geschriebene Registry.
 */
export async function putRegistryEntry(gist, userId, entry, { create = false, now = Date.now(), storage = globalThis.localStorage } = {}) {
  const registry = await readRegistry(gist);
  if (create && registry.users[userId]) throw new NameTakenError();
  registry.users[userId] = { ...entry, updatedAt: now };
  await writeRegistry(gist, registry);
  cacheRegistry(storage, gist.id, registry);
  return registry;
}

/** Entfernt einen Eintrag (für Aufräumen und Tests). */
export async function removeRegistryEntry(gist, userId) {
  const registry = await readRegistry(gist);
  if (!registry.users[userId]) return false;
  delete registry.users[userId];
  await writeRegistry(gist, registry);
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
