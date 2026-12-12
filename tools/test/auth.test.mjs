// Anmeldung nur mit Namen: Gerät entsperren (Code, auch aus dem Link), alte Sitzungen übernehmen, Rückfrage
// bei unbekannten Namen. Inhalt, users.json und Gist sind nachgebildet (fetch-Stub), ohne Netz.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import {
  deviceKey,
  deviceNames,
  forgetDevice,
  hasDeviceKey,
  login,
  LoginError,
  logout,
  parseAccessCode,
  restoreSession,
  unlockDevice,
  UnknownNameError,
} from '../../docs/js/auth.js';
import { userId } from '../../docs/js/crypto.js';
import { REGISTRY_FILE } from '../../docs/js/registry.js';
import { progressFileName } from '../../docs/js/sync.js';
import { encryptJson, newContentKey, wrapContentKey } from '../lib/pack.mjs';

function memoryStorage() {
  const data = new Map();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  };
}

const CODE = 'zugang-123';
const KEY = newContentKey();
const KEY_B64 = KEY.toString('base64');
const CONTENT = { version: 'test', paths: [] };
const CONFIG = { gist: { token: 'tok', id: 'g1' } };

let site; // nachgebildete Seite + Gist
function fakeSite({ fixedUsers = [], registry = {}, progressFiles = [], down = false } = {}) {
  const users = Object.fromEntries(fixedUsers.map((n) => [createId(n), wrapContentKey(KEY, 'altes-passwort', 1000)]));
  site = {
    usersFile: { version: 1, users, invite: wrapContentKey(KEY, CODE, 1000), registry: 'g1', registryOwner: 'owner1' },
    contentEnc: encryptJson(KEY, CONTENT),
    configEnc: encryptJson(KEY, CONFIG),
    registry: { version: 1, users: registry },
    progressFiles: new Set(progressFiles),
    patches: 0,
    down,
  };
  const reply = (body) => ({ ok: true, status: 200, json: async () => body, arrayBuffer: async () => body, text: async () => JSON.stringify(body) });
  globalThis.fetch = async (url, opts = {}) => {
    if (url === 'data/users.json') return reply(structuredClone(site.usersFile));
    if (url === 'data/content.enc') return reply(new Uint8Array(site.contentEnc).buffer);
    if (url === 'data/config.enc') return reply(new Uint8Array(site.configEnc).buffer);
    assert.match(url, /^https:\/\/api\.github\.com\/gists\/g1/);
    if (site.down) throw new TypeError('Failed to fetch');
    if (opts.method === 'PATCH') {
      site.patches++;
      site.registry = JSON.parse(JSON.parse(opts.body).files[REGISTRY_FILE].content);
      return reply({});
    }
    const files = { [REGISTRY_FILE]: { content: JSON.stringify(site.registry) } };
    for (const f of site.progressFiles) files[f] = { content: '{}' };
    return reply({ files });
  };
}

import { createHash } from 'node:crypto';
function createId(name) {
  return createHash('sha256').update(name.trim().toLowerCase(), 'utf8').digest('hex');
}

beforeEach(() => {
  globalThis.localStorage = memoryStorage();
  globalThis.sessionStorage = memoryStorage();
  fakeSite();
});

const quiet = async (fn) => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    return await fn();
  } finally {
    console.warn = warn;
  }
};

test('Nutzer-ID bleibt gleich: Alfons findet seine Fortschrittsdatei', async () => {
  for (const name of ['alfons', ' Alfons ', 'ALFONS']) {
    assert.equal((await userId(name)).slice(0, 16), '7d9a743f9802763d');
    assert.equal(progressFileName(await userId(name)), 'progress-7d9a743f9802763d.json');
  }
});

test('Zugangscode aus dem Adress-Fragment', () => {
  assert.equal(parseAccessCode('#code=abc123'), 'abc123');
  assert.equal(parseAccessCode('#/code=abc123'), 'abc123');
  assert.equal(parseAccessCode('#?code=abc123'), 'abc123');
  assert.equal(parseAccessCode('#/lernen&code=a%20b%2Bc'), 'a b+c');
  assert.equal(parseAccessCode('#x=1&code=a+b'), 'a+b', 'Plus bleibt Plus');
  assert.equal(parseAccessCode('#code=%E0%A4%A'), '%E0%A4%A', 'kaputte %-Folge bleibt roh');
  assert.equal(parseAccessCode('#code='), null);
  assert.equal(parseAccessCode('#/kapitel/code=1'), null);
  assert.equal(parseAccessCode('#/lernen'), null);
  assert.equal(parseAccessCode(''), null);
  assert.equal(parseAccessCode(undefined), null);
});

test('Gerät entsperren: falscher Code abgelehnt, richtiger legt den Schlüssel ab', async () => {
  assert.equal(hasDeviceKey(), false);
  await assert.rejects(unlockDevice('falsch'), (err) => err instanceof LoginError && /stimmt nicht/.test(err.message));
  await assert.rejects(unlockDevice('  '), LoginError);
  assert.equal(hasDeviceKey(), false);
  await unlockDevice(`  ${CODE} `);
  assert.equal(deviceKey(), KEY_B64);
});

test('Ohne entsperrtes Gerät keine Anmeldung', async () => {
  await assert.rejects(login('alfons'), LoginError);
});

test('Alte Sitzung (Passwort-Zeit) läuft ohne Code und ohne Neuanmeldung weiter', async () => {
  const id = createId('zz-test');
  localStorage.setItem('fla.session', JSON.stringify({ name: 'zz-test', id, key: KEY_B64 }));
  const restored = await restoreSession();
  assert.deepEqual(restored.user, { name: 'zz-test', id });
  assert.deepEqual(restored.content, CONTENT);
  assert.equal(localStorage.getItem('fla.device'), KEY_B64, 'K als Geräteschlüssel übernommen');
  assert.deepEqual(deviceNames(), ['zz-test']);
  // Auch eine Sitzung nur in diesem Tab (ohne „angemeldet bleiben“) liefert den Schlüssel
  globalThis.localStorage = memoryStorage();
  sessionStorage.setItem('fla.session', JSON.stringify({ name: 'x', id, key: KEY_B64 }));
  assert.ok(await restoreSession());
  assert.equal(localStorage.getItem('fla.device'), KEY_B64);
  assert.ok(localStorage.getItem('fla.session'), 'Sitzung bleibt jetzt gemerkt');
});

test('Name wechseln behält das Gerät, Gerät vergessen löscht den Schlüssel, lokale Stände bleiben', async () => {
  fakeSite({ fixedUsers: ['alfons'] });
  await unlockDevice(CODE);
  localStorage.setItem('fla.progress.7d9a743f9802763d', '{}');
  const { user } = await login(' Alfons ');
  assert.deepEqual(user, { name: 'Alfons', id: createId('alfons') });
  logout();
  assert.equal(await restoreSession(), null);
  assert.equal(hasDeviceKey(), true);
  forgetDevice();
  assert.equal(hasDeviceKey(), false);
  assert.deepEqual(deviceNames(), []);
  assert.equal(localStorage.getItem('fla.progress.7d9a743f9802763d'), '{}');
});

test('Unbekannter Name: Rückfrage, erst mit create neues Profil samt Registry-Eintrag', async () => {
  await unlockDevice(CODE);
  await assert.rejects(login('zz-tippfehler'), (err) => err instanceof UnknownNameError && err.profile === 'zz-tippfehler' && !err.offline);
  assert.equal(site.patches, 0);
  assert.equal(localStorage.getItem('fla.session'), null);
  await assert.rejects(login('z', { create: true }), /2 bis 40/);
  const { user } = await login('zz-Neu', { create: true });
  assert.equal(site.patches, 1);
  assert.ok(site.registry.users[user.id].createdAt);
  assert.equal(site.registry.users[user.id].wrappedKey, undefined, 'kein Schlüssel in der Registry');
  // Nächstes Mal (anderes Gerät) bekannt, ohne Rückfrage
  globalThis.localStorage = memoryStorage();
  await unlockDevice(CODE);
  assert.equal((await login('zz-neu')).user.id, user.id);
  assert.equal(site.patches, 1);
});

test('Bekannt: users.json, Registry (auch alter Eintrag mit Schlüssel), Fortschrittsdatei, lokaler Stand', async () => {
  const progressOnly = createId('nur-datei');
  fakeSite({
    fixedUsers: ['fest'],
    registry: { [createId('alt-registriert')]: { salt: 's', iterations: 1, iv: 'i', wrappedKey: 'w', updatedAt: 1 } },
    progressFiles: [progressFileName(progressOnly)],
  });
  await unlockDevice(CODE);
  for (const name of ['fest', 'Alt-Registriert', 'nur-datei']) assert.ok((await login(name)).user);
  localStorage.setItem(`fla.progress.${createId('nur-lokal').slice(0, 16)}`, '{}');
  site.down = true;
  assert.ok(await quiet(() => login('nur-lokal')));
  await assert.rejects(
    quiet(() => login('zz-offline')),
    (err) => err instanceof UnknownNameError && err.offline,
  );
  // Ohne Netz neu anlegen geht trotzdem (Registry-Eintrag folgt nicht, die Fortschrittsdatei macht ihn später bekannt)
  assert.ok(await quiet(() => login('zz-offline', { create: true })));
  assert.equal(site.patches, 0);
});

test('Neuer Inhaltsschlüssel: alter Geräteschlüssel wird verworfen, Code nötig', async () => {
  const other = newContentKey().toString('base64');
  localStorage.setItem('fla.session', JSON.stringify({ name: 'zz', id: createId('zz'), key: other }));
  assert.equal(await restoreSession(), null);
  assert.equal(hasDeviceKey(), false);
  assert.equal(localStorage.getItem('fla.session'), null);
});
