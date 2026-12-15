// The keys of shared folders and files. Everything is encrypted here, in the browser or a cloud tab: the store
// (bridge/store.js) keeps sealed bytes, sealed names and hashes, and can read none of it.
//
// Each folder and file has a key of its own (32 random bytes). A folder holds its children's keys,
// sealed with its own; so whoever can open a folder can open everything in it, and nothing above it.
// A link is the id of a folder or file and 16 random bytes, its secret. From the secret come two
// things that cannot be worked back to it: the token the store asks for (it keeps only a hash of it)
// and the key that unseals that folder's or file's own key (sealed for this link, kept by the store
// with the link). A link to a folder is never made from a name: names are sealed like the rest.
//
// AES-GCM for every seal, a fresh 12-byte IV each time, with a label that says what was sealed and
// for which id, so that the store cannot pass off one sealed thing as another.
const enc = new TextEncoder(),
  dec = new TextDecoder();
const subtle = () => globalThis.crypto.subtle;

export function b64url(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function fromB64url(text) {
  const s = atob(String(text).replace(/-/g, '+').replace(/_/g, '/')),
    out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
export const random = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));
/** A new id for a folder, a file or a ticket: 128 random bits, 22 characters. */
export const newId = () => b64url(random(16));
/** A new key for a folder or a file. */
export const newKey = () => random(32);

async function derive(secret, label) {
  const key = await subtle().importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await subtle().deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: enc.encode(label) }, key, 256));
}
/** What a link's secret gives: the token for the store, and the key its folder's key is sealed with. */
export async function linkKeys(secret) {
  return { token: b64url(await derive(secret, 'corecad share token')), wrap: await derive(secret, 'corecad share wrap') };
}
/** What the store keeps of a token. */
export async function tokenHash(token) {
  return b64url(new Uint8Array(await subtle().digest('SHA-256', enc.encode(token))));
}

export async function seal(keyBytes, data, label) {
  const iv = random(12),
    key = await subtle().importKey('raw', keyBytes, 'AES-GCM', false, ['encrypt']),
    sealed = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(label) }, key, data)),
    out = new Uint8Array(12 + sealed.length);
  out.set(iv);
  out.set(sealed, 12);
  return out;
}
export async function unseal(keyBytes, sealed, label) {
  try {
    const key = await subtle().importKey('raw', keyBytes, 'AES-GCM', false, ['decrypt']);
    return new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: sealed.subarray(0, 12), additionalData: enc.encode(label) }, key, sealed.subarray(12)));
  } catch {
    throw Error('What the store sent could not be opened with this link: it is not what was sealed.');
  }
}
export const sealText = async (key, text, label) => b64url(await seal(key, enc.encode(text), label));
export const unsealText = async (key, sealed, label) => dec.decode(await unseal(key, fromB64url(sealed), label));

/** The labels: what is sealed, for which id. */
export const LABEL = {
  name: (id) => `corecad name ${id}`,
  key: (id) => `corecad key ${id}`,
  link: (id) => `corecad link ${id}`,
  note: (id) => `corecad note ${id}`,
  file: (id, version) => `corecad file ${id} ${version}`,
};

export async function gzip(bytes) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
}
export async function gunzip(bytes) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}
export const utf8 = (text) => enc.encode(text);
export const fromUtf8 = (bytes) => dec.decode(bytes);
