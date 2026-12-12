// Prüft, dass node:crypto (Werkzeuge) und Web Crypto (Browser-Code) dieselben Formate sprechen.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as browser from '../../docs/js/crypto.js';
import { encryptJson, newContentKey, userId, wrapContentKey } from '../lib/pack.mjs';
import { paths } from '../lib/project.mjs';

test('Nutzer-ID: Node und Browser gleich, Groß-/Kleinschreibung egal', async () => {
  assert.equal(await browser.userId('  Alfons '), userId('alfons'));
  assert.match(userId('test'), /^[0-9a-f]{64}$/);
});

test('Schlüssel einpacken (Node) und auspacken (Browser)', async () => {
  const key = newContentKey();
  const entry = wrapContentKey(key, 'Pässwört', 1000);
  const raw = await browser.unwrapContentKey(entry, 'Pässwört');
  assert.deepEqual(Buffer.from(raw), key);
  await assert.rejects(browser.unwrapContentKey(entry, 'falsch'));
});

test('Unicode-Passwort wird normalisiert (NFC/NFD)', async () => {
  const key = newContentKey();
  const entry = wrapContentKey(key, 'Müller', 1000); // NFD
  const raw = await browser.unwrapContentKey(entry, 'Müller'); // NFC
  assert.deepEqual(Buffer.from(raw), key);
});

test('Inhalt verschlüsseln (Node, gzip) und entschlüsseln (Browser, DecompressionStream)', async () => {
  const key = newContentKey();
  const value = { text: 'Ohmsches Gesetz $U = R \\cdot I$ – Grüße', list: Array.from({ length: 2000 }, (_, i) => i) };
  const blob = encryptJson(key, value);
  const cryptoKey = await browser.importContentKey(new Uint8Array(key));
  assert.deepEqual(await browser.decryptJson(cryptoKey, new Uint8Array(blob)), value);

  const tampered = new Uint8Array(blob);
  tampered[40] ^= 1;
  await assert.rejects(browser.decryptJson(cryptoKey, tampered));
});

test('Base64-Helfer: Rundreise auch für große Daten', () => {
  const bytes = new Uint8Array(100000).map((_, i) => (i * 7) % 256);
  assert.deepEqual(browser.base64ToBytes(browser.bytesToBase64(bytes)), bytes);
  assert.equal(browser.bytesToBase64(bytes), Buffer.from(bytes).toString('base64'));
});

// Mit Nutzer test/test über dessen Passwort, sonst (Nutzer entfernt) über build/content-key.b64.
test('Gebautes Paket in docs/data lässt sich öffnen (600000 Iterationen)', { skip: !existsSync(paths.usersJson) }, async () => {
  const users = JSON.parse(readFileSync(paths.usersJson, 'utf8'));
  // users-Einträge: {} (nur bekannter Name) oder noch ein alter Passwort-Eintrag
  for (const e of [...Object.values(users.users).filter((x) => x.wrappedKey), ...(users.invite ? [users.invite] : [])]) assert.equal(e.iterations, 600000);
  const entry = users.users[await browser.userId('test')];
  let raw;
  if (entry) raw = await browser.unwrapContentKey(entry, 'test');
  else if (existsSync(paths.contentKey)) raw = new Uint8Array(Buffer.from(readFileSync(paths.contentKey, 'utf8').trim(), 'base64'));
  else return; // weder Testnutzer noch Schlüssel: nichts zu prüfen
  if (users.invite) assert.ok(users.registry, 'Einladung ohne Gist-ID (registry)');
  const key = await browser.importContentKey(raw);
  const content = await browser.decryptJson(key, new Uint8Array(readFileSync(paths.contentEnc)));
  assert.ok(content.paths.length > 0);
  const config = await browser.decryptJson(key, new Uint8Array(readFileSync(paths.configEnc)));
  assert.equal(typeof config, 'object');
});
