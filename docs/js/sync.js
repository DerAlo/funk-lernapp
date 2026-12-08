// Abgleich des Fortschritts mit einem privaten GitHub Gist (eine Datei pro Nutzer).
// Ohne Gist-Konfiguration bleibt alles lokal.
import { mergeProgress, normalizeProgress } from './store.js';

const API = 'https://api.github.com/gists/';
const ANSWERS_PER_SYNC = 10;
const DEBOUNCE_MS = 60_000;
const RETRY_MS = 120_000;
const KEEPALIVE_LIMIT = 60_000; // Browser erlauben keepalive-Anfragen nur bis 64 KB

/** JSON mit sortierten Schlüsseln, damit gleiche Stände gleich aussehen. */
function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableJson(value[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

export function progressFileName(userId) {
  return `progress-${userId.slice(0, 16)}.json`;
}

/**
 * onStatus({ state: 'local' | 'syncing' | 'ok' | 'error', at, message })
 */
export function createSync({ gist, userId, store, onStatus = () => {} }) {
  if (!gist?.token || !gist?.id) {
    onStatus({ state: 'local' });
    return { enabled: false, syncNow: async () => {}, stop() {} };
  }
  const fileName = progressFileName(userId);
  const headers = {
    Authorization: `Bearer ${gist.token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  let lastRemote = null; // zuletzt gelesener Gist-Stand
  let dirty = false;
  let answers = 0;
  let timer = null;
  let running = null;

  async function readRemote() {
    const res = await fetch(API + gist.id, { headers, cache: 'no-store' });
    if (!res.ok) throw new Error(`Gist lesen: HTTP ${res.status}`);
    const file = (await res.json()).files?.[fileName];
    if (!file) return null;
    // Große Dateien liefert die API gekürzt; dann den vollständigen Inhalt über raw_url holen.
    if (file.truncated) {
      const raw = await fetch(file.raw_url, { cache: 'no-store' });
      if (!raw.ok) throw new Error(`Gist-Datei lesen: HTTP ${raw.status}`);
      return normalizeProgress(await raw.json());
    }
    return normalizeProgress(JSON.parse(file.content));
  }

  function writeRemote(progress, keepalive = false) {
    const body = JSON.stringify({ files: { [fileName]: { content: JSON.stringify(progress) } } });
    return fetch(API + gist.id, {
      method: 'PATCH',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body,
      keepalive: keepalive && body.length < KEEPALIVE_LIMIT,
    }).then((res) => {
      if (!res.ok) throw new Error(`Gist schreiben: HTTP ${res.status}`);
      lastRemote = progress;
    });
  }

  async function run() {
    onStatus({ state: 'syncing' });
    try {
      const remote = await readRemote();
      const merged = remote ? mergeProgress(store.progress, remote) : store.progress;
      const mergedJson = stableJson(merged);
      if (mergedJson !== stableJson(store.progress)) store.replace(merged);
      if (!remote || mergedJson !== stableJson(remote)) await writeRemote(merged);
      else lastRemote = remote;
      dirty = false;
      answers = 0;
      onStatus({ state: 'ok', at: Date.now() });
    } catch (err) {
      onStatus({ state: 'error', at: Date.now(), message: navigator.onLine ? err.message : 'offline' });
      schedule(RETRY_MS);
    }
  }

  function syncNow() {
    clearTimeout(timer);
    running ??= run().finally(() => {
      running = null;
    });
    return running;
  }

  function schedule(ms) {
    clearTimeout(timer);
    timer = setTimeout(syncNow, ms);
  }

  const unsubscribe = store.onChange((kind) => {
    if (kind === 'replace') return;
    dirty = true;
    if (kind === 'answer' && ++answers >= ANSWERS_PER_SYNC) syncNow();
    else schedule(DEBOUNCE_MS);
  });

  // Beim Verlassen nur schreiben: Lesen und Zusammenführen schafft der Browser dann oft nicht mehr.
  // Änderungen anderer Geräte seit dem letzten Abgleich bleiben dort erhalten und kommen beim nächsten Sync zurück.
  function onVisibility() {
    if (document.visibilityState !== 'hidden' || !dirty || running || !lastRemote) return;
    writeRemote(mergeProgress(store.progress, lastRemote), true).then(
      () => {
        dirty = false;
      },
      () => {},
    );
  }
  function onOnline() {
    if (dirty) syncNow();
  }
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('online', onOnline);

  return {
    enabled: true,
    syncNow,
    stop() {
      clearTimeout(timer);
      unsubscribe();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
    },
  };
}
