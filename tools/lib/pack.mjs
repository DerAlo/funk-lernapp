// Verschlüsselung für die Build-Werkzeuge (node:crypto). Formate siehe docs/js/crypto.js.
import { createCipheriv, createHash, pbkdf2Sync, randomBytes } from 'node:crypto';
import { gzipSync } from 'node:zlib';

export const ITERATIONS = 600000;
const BLOB_VERSION = 1;

export function userId(name) {
  return createHash('sha256').update(name.trim().toLowerCase(), 'utf8').digest('hex');
}

export function newContentKey() {
  return randomBytes(32);
}

function aesGcmEncrypt(key, iv, plain) {
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  return Buffer.concat([cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
}

/** Verschlüsselt ein JSON-Objekt als Blob: [Version][IV 12][Chiffrat+Tag] über gzip(JSON). */
export function encryptJson(key, value) {
  const iv = randomBytes(12);
  const plain = gzipSync(Buffer.from(JSON.stringify(value), 'utf8'), { level: 9 });
  return Buffer.concat([Buffer.from([BLOB_VERSION]), iv, aesGcmEncrypt(key, iv, plain)]);
}

/** Erzeugt den users.json-Eintrag: K, verschlüsselt mit dem aus dem Passwort abgeleiteten Schlüssel. */
export function wrapContentKey(key, password, iterations = ITERATIONS) {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const kek = pbkdf2Sync(Buffer.from(password.normalize('NFC'), 'utf8'), salt, iterations, 32, 'sha256');
  return {
    salt: salt.toString('base64'),
    iterations,
    iv: iv.toString('base64'),
    wrappedKey: aesGcmEncrypt(kek, iv, key).toString('base64'),
  };
}
