// Static balance in the XY plane. The support is the convex hull of all contacts,
// so separate feet can support a center of mass in the space between them.
import * as Mat from '../core/mat.js';
import { centerOfMass } from '../doc/properties.js';
import { shade } from '../theme.js';

const CONTACT_MM = 0.005;
const turn = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);

/** Monotone chain, counterclockwise, without duplicate or intermediate collinear vertices. */
function hull(points) {
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  function half(list) {
    const side = [];
    for (const p of list) {
      if (p[0] === side.at(-1)?.[0] && p[1] === side.at(-1)[1]) continue;
      while (side.length > 1 && turn(side.at(-2), side.at(-1), p) <= 0) side.pop();
      side.push(p);
    }
    return side;
  }
  const lower = half(points);
  return lower.length < 2 ? lower : lower.slice(0, -1).concat(half(points.reverse()).slice(0, -1));
}

/** Outside a corner the closest point can be the vertex itself. Measure to finite
 *  segments, including a single line or point of contact, which have no interior. */
function marginToSupport(footprint, p) {
  let inside = footprint.length >= 3, distance = Infinity;
  for (let i = 0; i < footprint.length; i++) {
    const a = footprint[i], b = footprint[(i + 1) % footprint.length],
      dx = b[0] - a[0], dy = b[1] - a[1],
      x = p[0] - a[0], y = p[1] - a[1],
      len2 = dx * dx + dy * dy,
      t = len2 ? Math.max(0, Math.min(1, (x * dx + y * dy) / len2)) : 0;
    if (turn(a, b, p) < 0) inside = false;
    distance = Math.min(distance, Math.hypot(x - t * dx, y - t * dy));
  }
  if (distance < 1e-8) return 0; // roundoff at the tipping limit
  return inside ? distance : -distance;
}

/** Visible assembled solids, in their print pose. Only referenced vertices can touch the plate. */
export function analyzeBalance(solids, density) {
  const mass = centerOfMass(solids, density);
  if (!mass) return null;
  let supportZ = Infinity;
  const points = [];
  for (const b of solids) {
    const { positions: p, indices } = b.mesh, m = b.matrix ?? Mat.IDENTITY;
    for (const index of indices) {
      const i = index * 3, x = p[i], y = p[i + 1], z = p[i + 2],
        height = m[8] * x + m[9] * y + m[10] * z + m[11];
      if (height > supportZ + CONTACT_MM) continue;
      if (height < supportZ - CONTACT_MM) points.length = 0;
      supportZ = Math.min(supportZ, height);
      points.push([m[0] * x + m[1] * y + m[2] * z + m[3], m[4] * x + m[5] * y + m[6] * z + m[7], height]);
    }
  }
  // The minimum may have fallen by several small steps along a sloping face.
  const footprint = hull(points.filter((p) => p[2] <= supportZ + CONTACT_MM).map(([x, y]) => [x, y])),
    marginMm = marginToSupport(footprint, mass.center);
  return { ...mass, supportZ, footprint, marginMm, balanced: marginMm > 0 };
}

/** Project with the model camera on every redraw. A fixed-size quartered target and a
 *  contrasting keyline keep the mark readable inside opaque solids and on the bed grid. */
export function drawBalance(ctx, view, { center, supportZ, footprint, balanced }) {
  const project = ([x, y]) => view.project([x, y, supportZ]),
    base = footprint.map(project), foot = project(center), mark = view.project(center),
    visible = (p) => view.view.ortho || p[2] > 0,
    ink = balanced ? shade('#00775a', '#5be2b1') : shade('#c0391c', '#ff896a'),
    halo = shade('#ffffff', '#11201e');
  ctx.save();
  ctx.lineJoin = ctx.lineCap = 'round';
  const stroke = (width, color) => {
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.stroke();
  };
  const disk = ([x, y], radius, color) => {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  };
  if (base.every(visible)) {
    if (base.length === 1) {
      disk(base[0], 5, halo);
      disk(base[0], 3, ink);
    } else {
      ctx.beginPath();
      ctx.moveTo(base[0][0], base[0][1]);
      for (let i = 1; i < base.length; i++) ctx.lineTo(base[i][0], base[i][1]);
      ctx.closePath();
      ctx.fillStyle = ink + '18';
      ctx.fill();
      stroke(4, halo);
      stroke(2, ink);
    }
  }
  if (visible(foot)) {
    if (visible(mark)) {
      ctx.beginPath();
      ctx.moveTo(mark[0], mark[1]);
      ctx.lineTo(foot[0], foot[1]);
      stroke(3.5, halo);
      ctx.setLineDash([5, 4]);
      stroke(2, ink);
      ctx.setLineDash([]);
    }
    disk(foot, 6, halo);
    disk(foot, 4.5, ink);
    disk(foot, 2, halo);
  }
  if (visible(mark)) {
    const [x, y] = mark, dark = '#10201e';
    ctx.beginPath();
    ctx.moveTo(x - 16, y);
    ctx.lineTo(x + 16, y);
    ctx.moveTo(x, y - 16);
    ctx.lineTo(x, y + 16);
    stroke(4, '#ffffff');
    stroke(2, dark);
    disk(mark, 12, '#ffffff');
    disk(mark, 10.5, dark);
    disk(mark, 9, '#ffffff');
    ctx.fillStyle = dark;
    for (const start of [0, Math.PI]) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.arc(x, y, 9, start, start + Math.PI / 2);
      ctx.fill();
    }
  }
  ctx.restore();
}
