// Liste bekannter Namen im Gist: Lesen, Eintragen ohne Überschreiben, Nachschlagen (auch ohne Netz).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as browser from '../../docs/js/crypto.js';
import { cachedRegistry, emptyRegistry, lookupUser, NameTakenError, putRegistryEntry, readRegistry, registerUser, REGISTRY_FILE, removeRegistryEntry } from '../../docs/js/registry.js';
import { newContentKey, wrapContentKey } from '../lib/pack.mjs';

function memoryStorage() {
  const data = new Map();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) };
}

const reply = (body, status = 200) => ({ ok: status < 300, status, json: async () => body, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });

/** Nachgebildeter Gist mit Registry und weiteren Dateien; down = kein Netz. */
function fakeGist({ registry = null, files = {}, down = false } = {}) {
  const state = { content: registry ? JSON.stringify(registry) : null, calls: 0, patches: 0, down };
  globalThis.fetch = async (url, opts = {}) => {
    state.calls++;
    if (state.down) throw new TypeError('Failed to fetch');
    assert.match(url, /^https:\/\/api\.github\.com\/gists\/g1/);
    assert.equal(opts.headers.Authorization, 'Bearer tok');
    if (opts.method === 'PATCH') {
      state.patches++;
      state.content = JSON.parse(opts.body).files[REGISTRY_FILE].content;
      return reply({});
    }
    const all = { ...Object.fromEntries(Object.entries(files).map(([k, v]) => [k, { content: v }])) };
    if (state.content) all[REGISTRY_FILE] = { content: state.content };
    return reply({ files: all });
  };
  return state;
}

const GIST = { token: 'tok', id: 'g1' };
const OLD_ENTRY = { salt: 's', iterations: 1, iv: 'i', wrappedKey: 'w', updatedAt: 1 }; // aus der Passwort-Zeit

test('Lesen: fehlende Datei = leere Liste, Stand wird als Notfallkopie gemerkt', async () => {
  fakeGist();
  const storage = memoryStorage();
  assert.deepEqual(await readRegistry(GIST, storage), emptyRegistry());
  fakeGist({ registry: { version: 1, users: { abc: OLD_ENTRY } } });
  const reg = await readRegistry(GIST, storage);
  assert.deepEqual(reg.users.abc, OLD_ENTRY);
  assert.deepEqual(cachedRegistry('g1', storage).users.abc, OLD_ENTRY);
  assert.equal(cachedRegistry('anderer', storage), null);
});

test('Neuer Name: Eintrag ohne Schlüssel; vorhandene (auch alte mit wrappedKey) bleiben unverändert', async () => {
  const gist = fakeGist({ registry: { version: 1, users: { alt: OLD_ENTRY } } });
  const storage = memoryStorage();
  assert.equal(await registerUser(GIST, 'neu', { now: 5, storage }), true);
  const reg = await readRegistry(GIST, storage);
  assert.deepEqual(reg.users.neu, { createdAt: 5, updatedAt: 5 });
  assert.deepEqual(reg.users.alt, OLD_ENTRY);
  assert.equal(await registerUser(GIST, 'alt', { now: 9, storage }), false, 'schon bekannt');
  assert.deepEqual((await readRegistry(GIST, storage)).users.alt, OLD_ENTRY);
  await assert.rejects(putRegistryEntry(GIST, 'alt', {}, { create: true, storage }), NameTakenError);
  assert.equal(gist.patches, 1);
  assert.equal(await removeRegistryEntry(GIST, 'neu', storage), true);
  assert.equal((await readRegistry(GIST, storage)).users.neu, undefined);
});

test('Nachschlagen: Registry, Fortschrittsdatei, ohne Netz die Notfallkopie', async () => {
  const storage = memoryStorage();
  fakeGist({ registry: { version: 1, users: { reg: { createdAt: 1, updatedAt: 1 }, alt: OLD_ENTRY } }, files: { 'progress-pppppppppppppppp.json': '{}' } });
  assert.deepEqual(await lookupUser(GIST, 'reg', 'progress-x.json', storage), { known: true, offline: false });
  assert.deepEqual(await lookupUser(GIST, 'alt', 'progress-x.json', storage), { known: true, offline: false });
  assert.deepEqual(await lookupUser(GIST, 'p'.repeat(64), 'progress-pppppppppppppppp.json', storage), { known: true, offline: false });
  assert.deepEqual(await lookupUser(GIST, 'tippfehler', 'progress-y.json', storage), { known: false, offline: false });

  fakeGist({ down: true });
  const warn = console.warn;
  console.warn = () => {};
  try {
    assert.deepEqual(await lookupUser(GIST, 'reg', 'progress-x.json', storage), { known: true, offline: true });
    assert.deepEqual(await lookupUser(GIST, 'tippfehler', 'progress-y.json', storage), { known: false, offline: true });
    assert.deepEqual(await lookupUser(GIST, 'reg', 'progress-x.json', memoryStorage()), { known: false, offline: true });
  } finally {
    console.warn = warn;
  }
});

test('Schlüssel einpacken im Browser, auspacken in Node und Browser (Zugangscode)', async () => {
  const key = newContentKey();
  const entry = await browser.wrapContentKey(new Uint8Array(key), 'Geheim-ß', 1000);
  assert.equal(entry.iterations, 1000);
  assert.deepEqual(Buffer.from(await browser.unwrapContentKey(entry, 'Geheim-ß')), key);
  await assert.rejects(browser.unwrapContentKey(entry, 'falsch'));
  assert.deepEqual(Object.keys(entry).sort(), Object.keys(wrapContentKey(key, 'x', 1000)).sort());
  assert.equal(browser.ITERATIONS, 600000);
});
