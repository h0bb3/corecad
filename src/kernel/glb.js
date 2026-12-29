// Binary glTF 2.0. Keep face vertices separate at sharp edges, but share the
// position and normal accessors between all the materials on the same part.
const axes = [0, 2, 1];
const aligned = (n) => Math.ceil(n / 4) * 4;
const linear = (s) => (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4);

/** World-space meshes in mm, flat xyz and triangle indices. Object and
 * triangle colours index the #rrggbb palette, with -1 for no colour. */
export function packageGlb({ title, objects, colors }) {
  const scene = { name: title, nodes: [] },
    gltf = {
      asset: { version: '2.0', generator: 'CoreCAD' },
      scene: 0, scenes: [scene], nodes: [], meshes: [], materials: [],
      accessors: [], bufferViews: [], buffers: [],
    },
    chunks = [],
    materials = new Map();
  let length = 0;

  function material(hex) {
    if (!materials.has(hex)) {
      const rgb = [1, 3, 5].map((i) => linear(parseInt(hex.slice(i, i + 2), 16) / 255));
      materials.set(hex, gltf.materials.length);
      gltf.materials.push({
        name: hex,
        pbrMetallicRoughness: { baseColorFactor: [...rgb, 1], metallicFactor: 0, roughnessFactor: 0.65 },
      });
    }
    return materials.get(hex);
  }

  function accessor(data, componentType, type, count, bounds = {}) {
    const bufferView = gltf.bufferViews.length;
    gltf.bufferViews.push({
      buffer: 0, byteOffset: length, byteLength: data.byteLength,
      target: type === 'SCALAR' ? 34963 : 34962, // element array or vertex array
    });
    chunks.push(new Uint8Array(data.buffer));
    length += aligned(data.byteLength);
    return gltf.accessors.push({ bufferView, componentType, count, type, ...bounds }) - 1;
  }

  for (const { name, vertices, normals, triangles, color, colors: paint } of objects) {
    if (!triangles.length) throw Error(`${name} has no triangles to export.`);
    const count = vertices.length / 3,
      positions = new DataView(new ArrayBuffer(vertices.length * 4)),
      directions = new DataView(new ArrayBuffer(vertices.length * 4)),
      min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < vertices.length; i += 3) {
      // A rotation around X preserves winding. Only positions change units.
      const size = Math.hypot(normals[i], normals[i + 1], normals[i + 2]);
      for (let axis = 0; axis < 3; axis++) {
        const j = i + axes[axis], sign = axis === 2 ? -1 : 1,
          x = Math.fround(sign * vertices[j] / 1000),
          n = sign * normals[j] / size;
        if (!Number.isFinite(x) || !Number.isFinite(n)) throw Error(`${name} has an invalid vertex or normal.`);
        positions.setFloat32((i + axis) * 4, x, true);
        directions.setFloat32((i + axis) * 4, n, true);
        min[axis] = Math.min(min[axis], x);
        max[axis] = Math.max(max[axis], x);
      }
    }
    const attributes = {
        POSITION: accessor(positions, 5126, 'VEC3', count, { min, max }),
        NORMAL: accessor(directions, 5126, 'VEC3', count),
      },
      groups = new Map(), primitives = [];
    for (let i = 0; i < triangles.length; i += 3) {
      const hex = colors[paint[i / 3]] ?? colors[color] ?? '#bac8ca';
      if (!groups.has(hex)) groups.set(hex, []);
      groups.get(hex).push(triangles[i], triangles[i + 1], triangles[i + 2]);
    }
    // glTF reserves the maximum index value (65535 for UNSIGNED_SHORT).
    const wide = count > 65535;
    for (const [hex, indices] of groups) {
      const data = new DataView(new ArrayBuffer(indices.length * (wide ? 4 : 2)));
      indices.forEach((v, i) => wide ? data.setUint32(i * 4, v, true) : data.setUint16(i * 2, v, true));
      primitives.push({ attributes, indices: accessor(data, wide ? 5125 : 5123, 'SCALAR', indices.length), material: material(hex) });
    }
    scene.nodes.push(gltf.nodes.length);
    gltf.nodes.push({ name, mesh: gltf.meshes.length });
    gltf.meshes.push({ name, primitives });
  }
  if (!scene.nodes.length) throw Error('There are no visible solids to export.');
  gltf.buffers.push({ byteLength: length });

  const json = new TextEncoder().encode(JSON.stringify(gltf)),
    bin = 20 + aligned(json.length),
    bytes = new Uint8Array(bin + 8 + length),
    header = new DataView(bytes.buffer);
  header.setUint32(0, 0x46546c67, true); // glTF
  header.setUint32(4, 2, true);
  header.setUint32(8, bytes.length, true);
  header.setUint32(12, aligned(json.length), true);
  header.setUint32(16, 0x4e4f534a, true); // JSON
  bytes.set(json, 20);
  bytes.fill(0x20, 20 + json.length, bin);
  header.setUint32(bin, length, true);
  header.setUint32(bin + 4, 0x004e4942, true); // BIN
  chunks.forEach((chunk, i) => bytes.set(chunk, bin + 8 + gltf.bufferViews[i].byteOffset));
  return bytes;
}
