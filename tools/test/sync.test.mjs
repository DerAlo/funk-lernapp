// Sync gegen einen nachgebildeten Gist (fetch-Stub), ohne Netz.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStore, emptyProgress } from '../../docs/js/store.js';
import { createSync, progressFileName } from '../../docs/js/sync.js';

const USER = 'a'.repeat(64);
const FILE = progressFileName(USER);

globalThis.document ??= { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} };
globalThis.window ??= { addEventListener() {}, removeEventListener() {} };

function memoryStorage() {
  const data = new Map();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)) };
}

function fakeGist(initial, { truncate = false } = {}) {
  const gist = { content: initial ? JSON.stringify(initial) : null, patches: 0, rawReads: 0 };
  globalThis.fetch = async (url, opts = {}) => {
    const json = (body, status = 200) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
    if (url === 'https://gist.example/raw') {
      gist.rawReads++;
      return json(JSON.parse(gist.content));
    }
    assert.match(opts.headers.Authorization, /^Bearer tok$/);
    if (opts.method === 'PATCH') {
      gist.patches++;
      gist.content = JSON.parse(opts.body).files[FILE].content;
      return json({});
    }
    const files = gist.content
      ? { [FILE]: truncate ? { truncated: true, content: gist.content.slice(0, 10), raw_url: 'https://gist.example/raw' } : { content: gist.content } }
      : {};
    return json({ files });
  };
  return gist;
}

test('Erster Sync legt die Datei an, zweiter schreibt nichts Unverändertes', async () => {
  const gist = fakeGist(null);
  const store = createStore(USER.slice(0, 16), memoryStorage());
  store.recordAnswer('NB501', { correct: true }, 1000);
  const statuses = [];
  const sync = createSync({ gist: { token: 'tok', id: 'g1' }, userId: USER, store, onStatus: (s) => statuses.push(s.state) });
  await sync.syncNow();
  assert.equal(gist.patches, 1);
  assert.equal(JSON.parse(gist.content).questions.NB501.box, 2, 'neu und ohne Hilfe richtig: Kasten 2');
  await sync.syncNow();
  assert.equal(gist.patches, 1);
  assert.deepEqual(statuses, ['syncing', 'ok', 'syncing', 'ok']);
  sync.stop();
});

test('Fremdstand wird zusammengeführt, gekürzte Datei über raw_url gelesen', async () => {
  const remote = emptyProgress();
  remote.questions.BB201 = { box: 3, seen: 3, due: '2030-01-01', updatedAt: 5000 };
  remote.questions.NB501 = { box: 5, seen: 5, due: '2030-01-01', updatedAt: 1 };
  const gist = fakeGist(remote, { truncate: true });
  const store = createStore('x', memoryStorage());
  store.recordAnswer('NB501', { correct: false }, 2000);
  const sync = createSync({ gist: { token: 'tok', id: 'g1' }, userId: USER, store });
  await sync.syncNow();
  assert.equal(gist.rawReads, 1);
  assert.equal(store.entry('BB201').box, 3, 'vom anderen Gerät übernommen');
  assert.equal(store.entry('NB501').box, 1, 'lokal neuer gewinnt');
  assert.equal(JSON.parse(gist.content).questions.BB201.box, 3);
  assert.equal(gist.patches, 1);
  sync.stop();
});

test('Ohne Gist-Konfiguration nur lokal; Netzfehler werden gemeldet', async () => {
  const states = [];
  const local = createSync({ gist: null, userId: USER, store: createStore('y', memoryStorage()), onStatus: (s) => states.push(s.state) });
  assert.equal(local.enabled, false);
  assert.deepEqual(states, ['local']);

  globalThis.fetch = async () => {
    throw new TypeError('Failed to fetch');
  };
  globalThis.navigator ??= { onLine: true };
  const seen = [];
  const sync = createSync({ gist: { token: 'tok', id: 'g1' }, userId: USER, store: createStore('z', memoryStorage()), onStatus: (s) => seen.push(s) });
  await sync.syncNow();
  assert.equal(seen.at(-1).state, 'error');
  sync.stop();
});

test('Vor dem Schreiben eine lokale Notfallkopie; offline wird als eigener Zustand gemeldet', async () => {
  const remote = emptyProgress();
  remote.questions.BB201 = { box: 2, seen: 2, due: '2030-01-01', updatedAt: 5000 };
  fakeGist(remote);
  const store = createStore('bk', memoryStorage());
  store.recordAnswer('NB501', { correct: true }, { now: 1000 });
  const seen = [];
  const sync = createSync({ gist: { token: 'tok', id: 'g1' }, userId: USER, store, onStatus: (s) => seen.push(s) });
  await sync.syncNow();
  assert.equal(store.backups().length, 1, 'Stand vor dem Zusammenführen gesichert');
  assert.equal(store.backups()[0].progress.questions.BB201, undefined);
  assert.ok(seen.at(-1).lastOk > 0);

  globalThis.fetch = async () => {
    throw new TypeError('Failed to fetch');
  };
  const online = globalThis.navigator.onLine;
  Object.defineProperty(globalThis.navigator, 'onLine', { value: false, configurable: true });
  await sync.syncNow();
  Object.defineProperty(globalThis.navigator, 'onLine', { value: online, configurable: true });
  assert.equal(seen.at(-1).state, 'offline');
  assert.equal(seen.at(-1).lastOk, seen.find((s) => s.state === 'ok').lastOk, 'letzter Erfolg bleibt sichtbar');
  sync.stop();
});

test('Ältere Stände: Revisionen auflisten und eigene Datei einer Revision lesen', async () => {
  const old = emptyProgress();
  old.questions.NA101 = { box: 4, seen: 4, updatedAt: 10 };
  globalThis.fetch = async (url, opts = {}) => {
    assert.equal(opts.headers.Authorization, 'Bearer tok');
    const json = (body) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) });
    if (url.startsWith('https://api.github.com/gists/g1/commits')) {
      assert.match(url, /per_page=30&page=2$/);
      return json([
        { version: 'v2', committed_at: '2026-12-08T10:00:00Z' },
        { version: 'v1', committed_at: '2026-12-07T10:00:00Z' },
      ]);
    }
    if (url === 'https://api.github.com/gists/g1/v2') return json({ files: { [FILE]: { content: JSON.stringify(old) } } });
    if (url === 'https://api.github.com/gists/g1/v1') return json({ files: { 'README.md': { content: 'x' } } });
    throw new Error(`unerwartet: ${url}`);
  };
  const sync = createSync({ gist: { token: 'tok', id: 'g1' }, userId: USER, store: createStore('rv', memoryStorage()) });
  const revs = await sync.listRevisions(2);
  assert.deepEqual(revs, [
    { version: 'v2', at: Date.parse('2026-12-08T10:00:00Z') },
    { version: 'v1', at: Date.parse('2026-12-07T10:00:00Z') },
  ]);
  assert.equal((await sync.readRevision('v2')).questions.NA101.box, 4);
  assert.equal(await sync.readRevision('v1'), null);
  sync.stop();
});

test('HTTP 409 beim Schreiben wird nach kurzer Pause wiederholt, dauerhaft aber gemeldet', async () => {
  const gist = fakeGist(null);
  const inner = globalThis.fetch;
  let conflicts = 1;
  globalThis.fetch = async (url, opts = {}) => (opts.method === 'PATCH' && conflicts-- > 0 ? { ok: false, status: 409 } : inner(url, opts));
  const store = createStore('c409', memoryStorage());
  store.recordAnswer('NB501', { correct: true }, 1000);
  const statuses = [];
  const sync = createSync({ gist: { token: 'tok', id: 'g1' }, userId: USER, store, conflictDelays: [1, 1], onStatus: (s) => statuses.push(s.state) });
  await sync.syncNow();
  assert.deepEqual(statuses, ['syncing', 'ok']);
  assert.equal(gist.patches, 1);

  conflicts = 3;
  store.recordAnswer('NB502', { correct: true }, 2000);
  await sync.syncNow();
  assert.equal(statuses.at(-1), 'error');
  sync.stop();
});
