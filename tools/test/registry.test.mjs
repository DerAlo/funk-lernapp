// Nutzerliste im Gist (Selbstregistrierung): Lesen mit Ausweichwegen, Schreiben ohne Überschreiben.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as browser from '../../docs/js/crypto.js';
import { emptyRegistry, fetchPublicRegistry, mergeRegistries, NameTakenError, putRegistryEntry, readRegistry, REGISTRY_FILE } from '../../docs/js/registry.js';
import { newContentKey, wrapContentKey } from '../lib/pack.mjs';

function memoryStorage() {
  const data = new Map();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)) };
}

const reply = (body, status = 200) => ({ ok: status < 300, status, json: async () => body, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });

/** Nachgebildeter Gist; api/raw = 'ok' | 'down' | 'limit'. */
function fakeGist({ registry = null, api = 'ok', raw = 'ok' } = {}) {
  const state = { content: registry ? JSON.stringify(registry) : null, calls: [], patches: 0 };
  globalThis.fetch = async (url, opts = {}) => {
    state.calls.push(url.split('?')[0]);
    if (url.startsWith('https://gist.githubusercontent.com/')) {
      if (raw === 'down') throw new TypeError('Failed to fetch');
      assert.match(url, /^https:\/\/gist\.githubusercontent\.com\/owner1\/g1\/raw\/users-registry\.json\?t=\d+$/);
      return state.content ? reply(JSON.parse(state.content)) : reply('Not Found', 404);
    }
    if (api === 'down') throw new TypeError('Failed to fetch');
    if (api === 'limit' && !opts.headers?.Authorization) return reply({ message: 'rate limit' }, 403);
    if (opts.method === 'PATCH') {
      assert.equal(opts.headers.Authorization, 'Bearer tok');
      state.patches++;
      state.content = JSON.parse(opts.body).files[REGISTRY_FILE].content;
      return reply({});
    }
    return reply({ files: state.content ? { [REGISTRY_FILE]: { content: state.content } } : {} });
  };
  return state;
}

const WHERE = { id: 'g1', owner: 'owner1' };
const ENTRY = { salt: 's', iterations: 1, iv: 'i', wrappedKey: 'w' };

test('Öffentlich lesen: API zuerst, fehlende Datei = leere Liste', async () => {
  const gist = fakeGist({ registry: { version: 1, users: { abc: ENTRY } } });
  const reg = await fetchPublicRegistry(WHERE, memoryStorage());
  assert.deepEqual(reg.users.abc, ENTRY);
  assert.deepEqual(gist.calls, ['https://api.github.com/gists/g1']);

  fakeGist();
  assert.deepEqual(await fetchPublicRegistry(WHERE, memoryStorage()), emptyRegistry());
});

test('Öffentlich lesen: bei Rate-Limit über raw-URL, ohne Netz aus dem Cache', async () => {
  const storage = memoryStorage();
  const gist = fakeGist({ registry: { version: 1, users: { abc: ENTRY } }, api: 'limit' });
  const reg = await fetchPublicRegistry(WHERE, storage);
  assert.ok(reg.users.abc);
  assert.equal(gist.calls.length, 2);

  fakeGist({ api: 'down', raw: 'down' });
  const cached = await fetchPublicRegistry(WHERE, storage);
  assert.ok(cached.users.abc, 'aus localStorage');
  await assert.rejects(fetchPublicRegistry({ id: 'anderer', owner: 'owner1' }, storage), /nicht erreichbar/);
});

test('Eintragen: neuer Name wird angehängt, vergebener nicht überschrieben, Ändern erlaubt', async () => {
  const gist = fakeGist({ registry: { version: 1, users: { alt: ENTRY } } });
  const g = { token: 'tok', id: 'g1' };
  const storage = memoryStorage();
  await putRegistryEntry(g, 'neu', { ...ENTRY, wrappedKey: 'x' }, { create: true, now: 5, storage });
  let reg = await readRegistry(g);
  assert.deepEqual(Object.keys(reg.users).sort(), ['alt', 'neu']);
  assert.equal(reg.users.neu.updatedAt, 5);

  await assert.rejects(putRegistryEntry(g, 'alt', ENTRY, { create: true, storage }), NameTakenError);
  assert.equal(gist.patches, 1);

  await putRegistryEntry(g, 'alt', { ...ENTRY, wrappedKey: 'neu' }, { storage });
  reg = await readRegistry(g);
  assert.equal(reg.users.alt.wrappedKey, 'neu');
});

test('Schlüssel einpacken im Browser, auspacken in Node und Browser', async () => {
  const key = newContentKey();
  const entry = await browser.wrapContentKey(new Uint8Array(key), 'Geheim-ß', 1000);
  assert.equal(entry.iterations, 1000);
  assert.deepEqual(Buffer.from(await browser.unwrapContentKey(entry, 'Geheim-ß')), key);
  await assert.rejects(browser.unwrapContentKey(entry, 'falsch'));
  // Node-Eintrag und Browser-Eintrag haben dieselbe Form
  assert.deepEqual(Object.keys(entry).sort(), Object.keys(wrapContentKey(key, 'x', 1000)).sort());
  assert.equal(browser.ITERATIONS, 600000);
});

test('Eigener jüngerer Eintrag im Cache schlägt einen veralteten Lesestand', async () => {
  const storage = memoryStorage();
  fakeGist({ registry: { version: 1, users: { me: { ...ENTRY, updatedAt: 1 } } } });
  await putRegistryEntry({ token: 'tok', id: 'g1' }, 'me', { ...ENTRY, wrappedKey: 'neu' }, { now: 50, storage });
  // Der Gist liefert kurz danach noch den alten Stand:
  fakeGist({ registry: { version: 1, users: { me: { ...ENTRY, updatedAt: 1 }, other: ENTRY } } });
  const reg = await fetchPublicRegistry(WHERE, storage);
  assert.equal(reg.users.me.wrappedKey, 'neu');
  assert.ok(reg.users.other);
  assert.deepEqual(mergeRegistries({ users: { a: { updatedAt: 2, x: 1 } } }, { users: { a: { updatedAt: 1, x: 2 } } }).users.a.x, 1);
});
