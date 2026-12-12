// Abgleich des Fortschritts mit einem privaten GitHub Gist (eine Datei pro Nutzer).
// Ohne Gist-Konfiguration bleibt alles lokal.
import { gistFileText } from './registry.js';
import { mergeProgress, normalizeProgress } from './store.js';

const API = 'https://api.github.com/gists/';
const ANSWERS_PER_SYNC = 10;
const DEBOUNCE_MS = 60_000;
const RETRY_MS = 120_000;
// HTTP 409: Der Gist wird gerade noch geschrieben (z. B. kurz nach dem Neuladen).
const CONFLICT_DELAYS = [2000, 5000];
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
 * onStatus({ state: 'local' | 'syncing' | 'ok' | 'offline' | 'error', at, lastOk, message })
 * lastOk = Zeitpunkt des letzten erfolgreichen Abgleichs in dieser Sitzung (oder null).
 */
export function createSync({ gist, userId, store, onStatus = () => {}, conflictDelays = CONFLICT_DELAYS }) {
  if (!gist?.token || !gist?.id) {
    onStatus({ state: 'local', lastOk: null });
    return { enabled: false, syncNow: async () => {}, listRevisions: async () => [], readRevision: async () => null, stop() {} };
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
  let lastOk = null;
  const status = (state, extra = {}) => onStatus({ state, lastOk, ...extra });

  async function readRemote() {
    // ?t= umgeht den bis zu 60 s alten API-Cache; ein veralteter Stand würde frische Antworten
    // eines anderen Geräts beim anschließenden Schreiben überdecken.
    const res = await fetch(`${API}${gist.id}?t=${Date.now()}`, { headers, cache: 'no-store' });
    if (!res.ok) throw new Error(`Gist lesen: HTTP ${res.status}`);
    // Große Dateien liefert die API gekürzt; gistFileText holt sie dann über raw_url.
    const text = await gistFileText(await res.json(), fileName);
    return text == null ? null : normalizeProgress(JSON.parse(text));
  }

  function writeRemote(progress, keepalive = false) {
    const body = JSON.stringify({ files: { [fileName]: { content: JSON.stringify(progress) } } });
    return fetch(API + gist.id, {
      method: 'PATCH',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body,
      keepalive: keepalive && body.length < KEEPALIVE_LIMIT,
    }).then((res) => {
      if (!res.ok) throw Object.assign(new Error(`Gist schreiben: HTTP ${res.status}`), { status: res.status });
      lastRemote = progress;
    });
  }

  async function run() {
    status('syncing');
    let backedUp = false;
    for (let attempt = 0; ; attempt++) {
      try {
        const remote = await readRemote();
        const merged = remote ? mergeProgress(store.progress, remote) : store.progress;
        const mergedJson = stableJson(merged);
        const changesLocal = mergedJson !== stableJson(store.progress);
        const changesRemote = !remote || mergedJson !== stableJson(remote);
        // Lokale Notfallkopie des Stands vor dem Zusammenführen/Schreiben (store.js behält die letzten drei).
        if (!backedUp && (changesLocal || changesRemote)) {
          store.saveBackup?.('sync');
          backedUp = true;
        }
        if (changesLocal) store.replace(merged);
        if (changesRemote) await writeRemote(merged);
        else lastRemote = remote;
        dirty = false;
        answers = 0;
        lastOk = Date.now();
        status('ok', { at: lastOk });
        return;
      } catch (err) {
        if (err.status === 409 && attempt < conflictDelays.length) {
          await new Promise((resolve) => setTimeout(resolve, conflictDelays[attempt]));
          continue;
        }
        if (navigator.onLine === false) status('offline', { at: Date.now(), message: 'offline' });
        else status('error', { at: Date.now(), message: err.message });
        schedule(RETRY_MS);
        return;
      }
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
    store.saveBackup?.('sync');
    writeRemote(mergeProgress(store.progress, lastRemote), true).then(
      () => {
        dirty = false;
      },
      () => {},
    );
  }
  function onOnline() {
    syncNow();
  }
  function onOffline() {
    if (!running) status('offline', { at: Date.now(), message: 'offline' });
  }
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);

  /**
   * Ältere Stände: die Revisionen des Gists, neueste zuerst (30 je Seite).
   * Liefert [{ version, at }]; jede Revision betrifft irgendeine Datei, nicht unbedingt die eigene.
   */
  async function listRevisions(page = 1) {
    const res = await fetch(`${API}${gist.id}/commits?per_page=30&page=${page}`, { headers, cache: 'no-store' });
    if (!res.ok) throw new Error(`Gist-Versionen lesen: HTTP ${res.status}`);
    return (await res.json()).map((c) => ({ version: c.version, at: Date.parse(c.committed_at) }));
  }

  /** Eigener Fortschritt in einer Gist-Revision (normalisiert) oder null, wenn die Datei dort fehlt. */
  async function readRevision(version) {
    const res = await fetch(`${API}${gist.id}/${version}`, { headers, cache: 'force-cache' });
    if (!res.ok) throw new Error(`Gist-Version lesen: HTTP ${res.status}`);
    const text = await gistFileText(await res.json(), fileName);
    return text == null ? null : normalizeProgress(JSON.parse(text));
  }

  return {
    enabled: true,
    syncNow,
    listRevisions,
    readRevision,
    stop() {
      clearTimeout(timer);
      unsubscribe();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    },
  };
}
