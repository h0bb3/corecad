// A 20 × 10 × 4 mm brick with one corner at the origin. No reliance on facet normals.
export function brick(x = 0, y = 0, z = 0, k = 1) {
  const p = [[0,0,0], [20,0,0], [20,10,0], [0,10,0], [0,0,4], [20,0,4], [20,10,4], [0,10,4]]
    .map(([i,j,l]) => [x + i*k, y + j*k, z + l*k]);
  return [[0,3,2,1], [4,5,6,7], [0,1,5,4], [1,2,6,5], [2,3,7,6], [3,0,4,7]]
    .flatMap(([a,b,c,d]) => [[p[a], p[b], p[c]], [p[a], p[c], p[d]]]);
}

export function ascii(triangles = brick()) {
  return 'solid brick\n' + triangles.map(t => 'facet normal 0 0 0\nouter loop\n' +
    t.map(p => 'vertex ' + p.join(' ') + '\n').join('') + 'endloop\nendfacet\n').join('') + 'endsolid brick\n';
}

export function binary(triangles = brick(), header = 'brick') {
  const bytes = new Uint8Array(84 + 50 * triangles.length), view = new DataView(bytes.buffer);
  bytes.set(new TextEncoder().encode(header));
  view.setUint32(80, triangles.length, true);
  triangles.forEach((t, i) => t.flat().forEach((x, j) => view.setFloat32(96 + 50*i + 4*j, x, true)));
  return bytes;
}
