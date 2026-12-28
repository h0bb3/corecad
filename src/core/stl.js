import { base64Bytes } from './pack.js';

// A triangle becomes a face of a solid. Bound both the input and the work of building and meshing it.
export const STL_BYTES = 2_000_000;
export const STL_TRIANGLES = 4000;
export const STL_LIMIT = `STL import takes up to ${STL_BYTES / 1e6} MB and ${STL_TRIANGLES} triangles. Reduce the mesh and try again.`;

/** The Import button passes its File directly. Scripts give ASCII text or base64 bytes. */
export async function stlBytes(content) {
  let bytes;
  if (typeof File !== 'undefined' && content instanceof File) {
    if (content.size > STL_BYTES) throw Error(STL_LIMIT);
    bytes = new Uint8Array(await content.arrayBuffer());
  } else {
    const need = 'Give the ASCII STL text or the binary STL file as base64 in "content".';
    if (typeof content !== 'string' || !content) throw Error(need);
    if (content.length > 4 * Math.ceil(STL_BYTES / 3)) throw Error(STL_LIMIT);
    try {
      bytes = /^\s*solid(?:\s|$)/i.test(content) ? new TextEncoder().encode(content) : base64Bytes(content);
    } catch {
      throw Error(need);
    }
  }
  if (!bytes.length) throw Error('The STL file is empty.');
  if (bytes.length > STL_BYTES) throw Error(STL_LIMIT);
  return bytes;
}
