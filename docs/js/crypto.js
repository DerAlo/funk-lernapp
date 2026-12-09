// Verschlüsselung im Browser (nur Web Crypto). Gegenstück: tools/lib/pack.mjs (node:crypto).
//
// Formate:
// - Blob (content.enc, config.enc): Byte 0 = Formatversion (1), Bytes 1..12 = IV,
//   Rest = AES-256-GCM-Chiffrat inkl. 16-Byte-Tag. Klartext = gzip(JSON, UTF-8).
// - users.json: { version, users: { <sha256(name klein)>: { salt, iterations, iv, wrappedKey } },
//                 invite: { salt, iterations, iv, wrappedKey }   K mit dem Einladungscode gewrappt (optional)
//                 registry: <Gist-ID>, registryOwner: <GitHub-Login> }   Selbstregistrierte Nutzer (optional)
//   wrappedKey = AES-GCM(PBKDF2-SHA256(passwort, salt, iterations), K); alles Base64.
// - users-registry.json im Gist: { version, users: { <sha256(name klein)>: { salt, iterations, iv, wrappedKey, updatedAt } } }

const subtle = globalThis.crypto.subtle;
const BLOB_VERSION = 1;
const IV_BYTES = 12;
export const ITERATIONS = 600000;

export function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

export async function sha256Hex(text) {
  const digest = await subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Schlüssel eines Nutzers in users.json: SHA-256 des kleingeschriebenen Namens. */
export function userId(name) {
  return sha256Hex(name.trim().toLowerCase());
}

async function derivePasswordKey(password, salt, iterations) {
  const pw = new TextEncoder().encode(password.normalize('NFC'));
  const base = await subtle.importKey('raw', pw, 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** Packt K (Rohbytes) mit einem Passwort ein; Gegenstück zu wrapContentKey in tools/lib/pack.mjs. */
export async function wrapContentKey(rawKey, password, iterations = ITERATIONS) {
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const kek = await derivePasswordKey(password, salt, iterations);
  const wrapped = await subtle.encrypt({ name: 'AES-GCM', iv }, kek, rawKey);
  return { salt: bytesToBase64(salt), iterations, iv: bytesToBase64(iv), wrappedKey: bytesToBase64(new Uint8Array(wrapped)) };
}

/** Entpackt den Inhaltsschlüssel K (Rohbytes). Wirft bei falschem Passwort. */
export async function unwrapContentKey(entry, password) {
  const kek = await derivePasswordKey(password, base64ToBytes(entry.salt), entry.iterations);
  const raw = await subtle.decrypt({ name: 'AES-GCM', iv: base64ToBytes(entry.iv) }, kek, base64ToBytes(entry.wrappedKey));
  return new Uint8Array(raw);
}

export function importContentKey(rawKey) {
  return subtle.importKey('raw', rawKey, 'AES-GCM', false, ['decrypt']);
}

export async function decryptBlob(key, bytes) {
  if (bytes[0] !== BLOB_VERSION) throw new Error(`Unbekanntes Dateiformat (Version ${bytes[0]})`);
  const iv = bytes.subarray(1, 1 + IV_BYTES);
  const plain = await subtle.decrypt({ name: 'AES-GCM', iv }, key, bytes.subarray(1 + IV_BYTES));
  return new Uint8Array(plain);
}

export async function gunzip(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function decryptJson(key, bytes) {
  const plain = await gunzip(await decryptBlob(key, bytes));
  return JSON.parse(new TextDecoder().decode(plain));
}
