// Imports keep their original bytes gzipped in the project's JSON. Text (STEP and whole projects)
// goes through UTF-8. A binary STL must never go through a text decoder.
export async function gzipBytes(data) {
  const bytes = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export const gzipText = gzipBytes;

export function base64Bytes(base64) {
  const s = atob(base64),
    bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return bytes;
}

function unpack(base64) {
  return new Blob([base64Bytes(base64)]).stream().pipeThrough(new DecompressionStream('gzip'));
}

/** Check the actual decompressed size even when a project says the file is small. */
export async function gunzipBytes(base64, limit) {
  const reader = unpack(base64).getReader(), chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw Error('The imported file is too large.');
    }
    chunks.push(value);
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

export async function gunzipText(base64) {
  return new Response(unpack(base64)).text();
}
