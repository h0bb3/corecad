// Pure 2D export (1:1 mm) for laser cutting, vinyl cutting, waterjet and 2.5D CNC.
// Takes closed 2D loops of analytic pieces (line, circle, arc) or fine polylines in mm,
// extracted either from a CoreCAD sketch or from a planar face of an OpenCascade solid.
// Produces:
//   - ASCII DXF R12 (AC1009) with LINE, ARC, CIRCLE and POLYLINE entities on OUTER / HOLES layers
//   - 1:1 mm SVG with true mm width/height, exact viewBox, hairline strokes and no background fill
import { curvesOf, angle, distance, mod, pieceSweep, pointInLoop, TAU } from './sketch/geom2d.js';
import { arrangement } from './sketch/profiles.js';

const DEG = 180 / Math.PI;
const EPS = 1e-7;

/** Clean decimal formatting (up to 6 decimal places, no trailing zeros, no "-0"). */
export function fmtMm(v, digits = 6) {
  if (!Number.isFinite(v)) return '0';
  const rounded = Number(v.toFixed(digits));
  return Object.is(rounded, -0) || Math.abs(rounded) < 1e-12 ? '0' : String(rounded);
}

const escXml = (t) =>
  String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function pieceStart(p) {
  if (p.kind === 'line' || p.kind === 'arc') return p.a;
  if (p.kind === 'polyline') return p.pts[0];
  return null;
}

function pieceEnd(p) {
  if (p.kind === 'line' || p.kind === 'arc') return p.b;
  if (p.kind === 'polyline') return p.pts[p.pts.length - 1];
  return null;
}

function reversePiece(p) {
  if (p.kind === 'line') return { kind: 'line', a: p.b, b: p.a };
  if (p.kind === 'arc') return { kind: 'arc', a: p.b, b: p.a, c: p.c, r: p.r, ccw: !p.ccw };
  if (p.kind === 'polyline') return { kind: 'polyline', pts: p.pts.slice().reverse() };
  return { ...p, ccw: p.ccw === false };
}

function snapStart(p, pt) {
  if (p.kind === 'line' || p.kind === 'arc') return { ...p, a: pt };
  if (p.kind === 'polyline') return { ...p, pts: [pt, ...p.pts.slice(1)] };
  return p;
}

function cleanPiece(p) {
  if (p.kind === 'circle') {
    return p.r > EPS ? { kind: 'circle', c: [p.c[0], p.c[1]], r: p.r, ccw: p.ccw !== false } : null;
  }
  if (p.kind === 'line') {
    return distance(p.a, p.b) > EPS ? { kind: 'line', a: [p.a[0], p.a[1]], b: [p.b[0], p.b[1]] } : null;
  }
  if (p.kind === 'arc') {
    const r = p.r ?? distance(p.c, p.a);
    if (!(r > EPS)) return null;
    if (distance(p.a, p.b) <= EPS) return { kind: 'circle', c: [p.c[0], p.c[1]], r, ccw: p.ccw !== false };
    return { kind: 'arc', a: [p.a[0], p.a[1]], b: [p.b[0], p.b[1]], c: [p.c[0], p.c[1]], r, ccw: p.ccw !== false };
  }
  if (p.kind === 'polyline' && Array.isArray(p.pts) && p.pts.length >= 2) {
    const pts = [p.pts[0]];
    for (let i = 1; i < p.pts.length; i++) {
      if (distance(pts[pts.length - 1], p.pts[i]) > EPS) pts.push([p.pts[i][0], p.pts[i][1]]);
    }
    if (pts.length < 2) return null;
    if (pts.length === 2) return { kind: 'line', a: pts[0], b: pts[1] };
    return { kind: 'polyline', pts };
  }
  return null;
}

/** Merge consecutive collinear lines and co-circular arcs that complete a full circle. */
function simplifyChain(chain) {
  if (chain.length <= 1) return chain;
  // Full circle split into multiple co-circular arcs (common after OCCT booleans)
  if (chain.every((p) => p.kind === 'arc')) {
    const c0 = chain[0].c,
      r0 = chain[0].r,
      ccw0 = chain[0].ccw;
    if (
      chain.every((p) => distance(p.c, c0) <= 1e-4 && Math.abs(p.r - r0) <= 1e-4 && p.ccw === ccw0)
    ) {
      const totalSweep = chain.reduce((sum, p) => sum + Math.abs(pieceSweep(p)), 0);
      if (Math.abs(totalSweep - TAU) <= 1e-3 && distance(pieceStart(chain[0]), pieceEnd(chain[chain.length - 1])) <= 1e-3) {
        return [{ kind: 'circle', c: c0, r: r0, ccw: ccw0 }];
      }
    }
  }
  const collinear = (a, b) => {
    if (a.kind !== 'line' || b.kind !== 'line') return false;
    if (distance(a.b, b.a) > 1e-4) return false;
    const ux = a.b[0] - a.a[0],
      uy = a.b[1] - a.a[1],
      vx = b.b[0] - b.a[0],
      vy = b.b[1] - b.a[1],
      lu = Math.hypot(ux, uy),
      lv = Math.hypot(vx, vy);
    if (lu < EPS || lv < EPS) return false;
    const cross = Math.abs(ux * vy - uy * vx) / (lu * lv),
      dot = (ux * vx + uy * vy) / (lu * lv);
    return cross < 1e-6 && dot > 0;
  };
  const out = [];
  for (const p of chain) {
    if (out.length && collinear(out[out.length - 1], p)) {
      out[out.length - 1] = { kind: 'line', a: out[out.length - 1].a, b: p.b };
    } else {
      out.push(p);
    }
  }
  if (out.length > 1 && collinear(out[out.length - 1], out[0])) {
    out[0] = { kind: 'line', a: out[out.length - 1].a, b: out[0].b };
    out.pop();
  }
  return out;
}

/**
 * Orders an arbitrary set of 2D pieces from one wire into connected head-to-tail piece chains,
 * reversing individual pieces where needed and merging split full circles / collinear segments.
 */
export function chainPieces(rawPieces, tol = 1e-3) {
  const pieces = rawPieces.map(cleanPiece).filter(Boolean);
  if (!pieces.length) return [];
  const circles = pieces.filter((p) => p.kind === 'circle');
  const open = pieces.filter((p) => p.kind !== 'circle');
  if (!open.length) return circles.map((c) => [c]);

  const used = new Array(open.length).fill(false);
  const chains = circles.map((c) => [c]);

  for (let start = 0; start < open.length; start++) {
    if (used[start]) continue;
    used[start] = true;
    const chain = [open[start]];
    // Extend forward from the tail
    while (true) {
      const tail = pieceEnd(chain[chain.length - 1]);
      let best = -1,
        bestRev = false,
        bestDist = tol;
      for (let i = 0; i < open.length; i++) {
        if (used[i]) continue;
        const dStart = distance(tail, pieceStart(open[i])),
          dEnd = distance(tail, pieceEnd(open[i]));
        if (dStart < bestDist) {
          best = i;
          bestRev = false;
          bestDist = dStart;
        }
        if (dEnd < bestDist) {
          best = i;
          bestRev = true;
          bestDist = dEnd;
        }
      }
      if (best < 0) break;
      used[best] = true;
      const next = bestRev ? reversePiece(open[best]) : open[best];
      chain.push(snapStart(next, tail));
    }
    // Extend backward from the head (in case start wasn't an endpoint of an open chain)
    while (true) {
      const head = pieceStart(chain[0]);
      if (distance(head, pieceEnd(chain[chain.length - 1])) <= tol) break;
      let best = -1,
        bestRev = false,
        bestDist = tol;
      for (let i = 0; i < open.length; i++) {
        if (used[i]) continue;
        const dEnd = distance(head, pieceEnd(open[i])),
          dStart = distance(head, pieceStart(open[i]));
        if (dEnd < bestDist) {
          best = i;
          bestRev = false;
          bestDist = dEnd;
        }
        if (dStart < bestDist) {
          best = i;
          bestRev = true;
          bestDist = dStart;
        }
      }
      if (best < 0) break;
      used[best] = true;
      const prev = bestRev ? reversePiece(open[best]) : open[best];
      chain[0] = snapStart(chain[0], pieceEnd(prev));
      chain.unshift(prev);
    }
    chains.push(simplifyChain(chain));
  }
  return chains;
}

/** Exact 2D bounding box of loops (including circular arc cardinal extrema). */
export function contoursBounds(loops) {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  const include = (x, y) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };
  for (const loop of loops) {
    for (const p of loop.pieces) {
      if (p.kind === 'line') {
        include(p.a[0], p.a[1]);
        include(p.b[0], p.b[1]);
      } else if (p.kind === 'circle') {
        include(p.c[0] - p.r, p.c[1] - p.r);
        include(p.c[0] + p.r, p.c[1] + p.r);
      } else if (p.kind === 'arc') {
        include(p.a[0], p.a[1]);
        include(p.b[0], p.b[1]);
        const r = p.r ?? distance(p.c, p.a),
          a0 = angle(p.c, p.a),
          sw = pieceSweep(p),
          extent = Math.abs(sw);
        for (const card of [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2]) {
          const travel = sw > 0 ? mod(card - a0) : mod(a0 - card);
          if (travel > 1e-9 && travel < extent - 1e-9) {
            include(p.c[0] + r * Math.cos(card), p.c[1] + r * Math.sin(card));
          }
        }
      } else if (p.kind === 'polyline') {
        for (const pt of p.pts) include(pt[0], pt[1]);
      }
    }
  }
  if (!Number.isFinite(minX)) return null;
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

/**
 * Extracts deduplicated 2D contours (OUTER and HOLES) directly from a CoreCAD sketch's solved
 * planar arrangement. Every unique active edge in the closed regions is emitted exactly once:
 * - Each connected component's exterior boundary goes to OUTER at even nesting depth (0, 2, …)
 *   and to HOLES at odd nesting depth (1, 3, …).
 * - Internal edges shared between adjacent regions of the same component (dividing lines,
 *   overlapping-shape partitions, tangent inner circles) are emitted once on HOLES so they are
 *   cut before the outer perimeter and never double-cut by a laser.
 */
export function sketchContours(sketch) {
  const name = sketch?.name || 'Sketch';
  if (!curvesOf(sketch).length) {
    throw Error(`${name} has no geometry to export.`);
  }
  const arr = arrangement(sketch);
  if (!arr.regions.length || !arr.exteriors.length) {
    throw Error(`${name} has no closed region to export: close its outline first.`);
  }
  const loops = [];
  for (const ext of arr.exteriors) {
    let depth = 0;
    for (const other of arr.exteriors) {
      if (other.component !== ext.component && pointInLoop(ext.at, other.loop)) depth++;
    }
    const role = depth % 2 === 0 ? 'outer' : 'hole';
    const raw = ext.loop.map(cleanPiece).filter(Boolean);
    const oriented = role === 'outer' ? raw.slice().reverse().map(reversePiece) : raw;
    const pieces = simplifyChain(oriented);
    if (pieces.length) loops.push({ role, pieces });
  }
  // Group internal shared edges per component and chain them into clean single-pass cuts on HOLES
  const byComp = new Map();
  for (const item of arr.internals) {
    if (!byComp.has(item.component)) byComp.set(item.component, []);
    byComp.get(item.component).push(item.piece);
  }
  for (const raw of byComp.values()) {
    for (const chain of chainPieces(raw)) {
      if (chain.length) loops.push({ role: 'hole', pieces: chain });
    }
  }
  const bounds = contoursBounds(loops);
  if (!bounds || !(bounds.width > 1e-6 || bounds.height > 1e-6)) {
    throw Error(`${name} has no usable 2D contour to export.`);
  }
  return { loops, bounds, width: bounds.width, height: bounds.height };
}

function validateLoops(loops) {
  if (!Array.isArray(loops) || !loops.length) throw Error('There are no 2D contours to export.');
  const bounds = contoursBounds(loops);
  if (!bounds || !(bounds.width > 1e-6 || bounds.height > 1e-6)) {
    throw Error('The 2D contour is empty or degenerate.');
  }
  return bounds;
}

/**
 * Serializes 2D loops (in mm) to ASCII DXF R12 (AC1009, with $INSUNITS=4 and $MEASUREMENT=1
 * for metric mm readers) at 1:1 mm scale.
 * Places inner holes/dividers on layer HOLES (cut first, ACI 5) and outer outlines on layer
 * OUTER (ACI 7). Uses native R12 LINE, ARC, CIRCLE and POLYLINE/VERTEX/SEQEND entities.
 */
export function contoursToDXF(loops, opts = {}) {
  const bounds = validateLoops(loops),
    ox = opts.origin === 'raw' ? 0 : bounds.minX,
    oy = opts.origin === 'raw' ? 0 : bounds.minY,
    extMinX = bounds.minX - ox,
    extMinY = bounds.minY - oy,
    extMaxX = bounds.maxX - ox,
    extMaxY = bounds.maxY - oy;
  const out = [];
  const pair = (code, val) => {
    out.push(String(code), typeof val === 'number' ? fmtMm(val) : String(val));
  };

  // HEADER
  pair(0, 'SECTION');
  pair(2, 'HEADER');
  pair(9, '$ACADVER');
  pair(1, 'AC1009');
  pair(9, '$INSUNITS');
  pair(70, 4); // Millimeters
  pair(9, '$MEASUREMENT');
  pair(70, 1); // Metric
  pair(9, '$EXTMIN');
  pair(10, extMinX);
  pair(20, extMinY);
  pair(30, 0);
  pair(9, '$EXTMAX');
  pair(10, extMaxX);
  pair(20, extMaxY);
  pair(30, 0);
  pair(0, 'ENDSEC');

  // TABLES (LTYPE + LAYER)
  pair(0, 'SECTION');
  pair(2, 'TABLES');
  pair(0, 'TABLE');
  pair(2, 'LTYPE');
  pair(70, 1);
  pair(0, 'LTYPE');
  pair(2, 'CONTINUOUS');
  pair(70, 0);
  pair(3, 'Solid line');
  pair(72, 65);
  pair(73, 0);
  pair(40, 0);
  pair(0, 'ENDTAB');
  pair(0, 'TABLE');
  pair(2, 'LAYER');
  pair(70, 3);
  for (const [name, color] of [
    ['0', 7],
    ['OUTER', 7],
    ['HOLES', 5],
  ]) {
    pair(0, 'LAYER');
    pair(2, name);
    pair(70, 0);
    pair(62, color);
    pair(6, 'CONTINUOUS');
  }
  pair(0, 'ENDTAB');
  pair(0, 'ENDSEC');

  // ENTITIES (HOLES first so laser cutters cut interior features before the exterior outline)
  pair(0, 'SECTION');
  pair(2, 'ENTITIES');
  const holeLoops = loops.filter((l) => l.role === 'hole');
  const outerLoops = loops.filter((l) => l.role !== 'hole');
  const emitLoop = (loop, layer) => {
    for (const p of loop.pieces) {
      if (p.kind === 'line') {
        pair(0, 'LINE');
        pair(8, layer);
        pair(10, p.a[0] - ox);
        pair(20, p.a[1] - oy);
        pair(30, 0);
        pair(11, p.b[0] - ox);
        pair(21, p.b[1] - oy);
        pair(31, 0);
      } else if (p.kind === 'circle') {
        pair(0, 'CIRCLE');
        pair(8, layer);
        pair(10, p.c[0] - ox);
        pair(20, p.c[1] - oy);
        pair(30, 0);
        pair(40, p.r);
      } else if (p.kind === 'arc') {
        const r = p.r ?? distance(p.c, p.a),
          // DXF ARC always sweeps counter-clockwise from startAngle (50) to endAngle (51).
          startPt = p.ccw !== false ? p.a : p.b,
          endPt = p.ccw !== false ? p.b : p.a,
          a0 = mod(angle(p.c, startPt)) * DEG,
          a1 = mod(angle(p.c, endPt)) * DEG;
        pair(0, 'ARC');
        pair(8, layer);
        pair(10, p.c[0] - ox);
        pair(20, p.c[1] - oy);
        pair(30, 0);
        pair(40, r);
        pair(50, a0);
        pair(51, a1);
      } else if (p.kind === 'polyline' && p.pts.length >= 2) {
        const closed =
          p.pts.length > 2 && distance(p.pts[0], p.pts[p.pts.length - 1]) <= 1e-4;
        const verts = closed ? p.pts.slice(0, -1) : p.pts;
        pair(0, 'POLYLINE');
        pair(8, layer);
        pair(66, 1);
        pair(10, 0);
        pair(20, 0);
        pair(30, 0);
        pair(70, closed ? 1 : 0);
        for (const pt of verts) {
          pair(0, 'VERTEX');
          pair(8, layer);
          pair(10, pt[0] - ox);
          pair(20, pt[1] - oy);
          pair(30, 0);
        }
        pair(0, 'SEQEND');
        pair(8, layer);
      }
    }
  };
  for (const l of holeLoops) emitLoop(l, 'HOLES');
  for (const l of outerLoops) emitLoop(l, 'OUTER');
  pair(0, 'ENDSEC');
  pair(0, 'EOF');

  return {
    text: out.join('\r\n') + '\r\n',
    width: bounds.width,
    height: bounds.height,
    outer: outerLoops.length,
    holes: holeLoops.length,
  };
}

/**
 * Serializes 2D loops (in mm) to 1:1 mm SVG with exact width="…mm" height="…mm" viewBox,
 * hairline strokes (0.1 mm), no background fill, and separate HOLES / OUTER groups.
 */
export function contoursToSVG(loops, opts = {}) {
  const bounds = validateLoops(loops),
    w = bounds.width,
    h = bounds.height,
    { minX, maxY } = bounds,
    strokeWidth = opts.strokeWidth ?? 0.1;
  const sx = (x) => fmtMm(x - minX);
  const sy = (y) => fmtMm(maxY - y);

  const renderLoop = (loop) => {
    if (loop.pieces.length === 1 && loop.pieces[0].kind === 'circle') {
      const c = loop.pieces[0];
      return `    <circle cx="${sx(c.c[0])}" cy="${sy(c.c[1])}" r="${fmtMm(c.r)}"/>`;
    }
    const segs = [];
    let pen = null,
      subStart = null;
    for (const p of loop.pieces) {
      if (p.kind === 'circle') {
        // Rare: circle mixed into a multi-piece loop
        const cx = p.c[0],
          cy = p.c[1],
          r = p.r;
        segs.push(
          `M${sx(cx - r)} ${sy(cy)}A${fmtMm(r)} ${fmtMm(r)} 0 1 0 ${sx(cx + r)} ${sy(cy)}A${fmtMm(r)} ${fmtMm(r)} 0 1 0 ${sx(cx - r)} ${sy(cy)}Z`
        );
        pen = null;
        subStart = null;
        continue;
      }
      const start = pieceStart(p),
        end = pieceEnd(p);
      if (!pen || distance(pen, start) > 1e-3) {
        if (pen && subStart && distance(pen, subStart) <= 1e-3) segs.push('Z');
        segs.push(`M${sx(start[0])} ${sy(start[1])}`);
        subStart = start;
      }
      if (p.kind === 'line') {
        segs.push(`L${sx(end[0])} ${sy(end[1])}`);
      } else if (p.kind === 'arc') {
        const r = p.r ?? distance(p.c, p.a),
          sw = pieceSweep(p),
          large = Math.abs(sw) > Math.PI ? 1 : 0,
          // Y is flipped for SVG (y_svg = maxY - y_cad), so CAD CCW maps to SVG sweep-flag 0.
          sweep = p.ccw !== false ? 0 : 1;
        segs.push(`A${fmtMm(r)} ${fmtMm(r)} 0 ${large} ${sweep} ${sx(end[0])} ${sy(end[1])}`);
      } else if (p.kind === 'polyline') {
        for (let i = 1; i < p.pts.length; i++) {
          segs.push(`L${sx(p.pts[i][0])} ${sy(p.pts[i][1])}`);
        }
      }
      pen = end;
    }
    if (pen && subStart && distance(pen, subStart) <= 1e-3) segs.push('Z');
    return `    <path d="${segs.join(' ')}"/>`;
  };

  const holeLoops = loops.filter((l) => l.role === 'hole');
  const outerLoops = loops.filter((l) => l.role !== 'hole');
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" width="${fmtMm(w)}mm" height="${fmtMm(h)}mm" viewBox="0 0 ${fmtMm(w)} ${fmtMm(h)}">`,
  ];
  if (opts.title) lines.push(`  <title>${escXml(opts.title)}</title>`);
  if (holeLoops.length) {
    lines.push(
      `  <g id="HOLES" fill="none" stroke="#0000ff" stroke-width="${fmtMm(strokeWidth)}" stroke-linecap="round" stroke-linejoin="round">`
    );
    for (const l of holeLoops) lines.push(renderLoop(l));
    lines.push('  </g>');
  }
  if (outerLoops.length) {
    lines.push(
      `  <g id="OUTER" fill="none" stroke="#000000" stroke-width="${fmtMm(strokeWidth)}" stroke-linecap="round" stroke-linejoin="round">`
    );
    for (const l of outerLoops) lines.push(renderLoop(l));
    lines.push('  </g>');
  }
  lines.push('</svg>');

  return {
    text: lines.join('\n') + '\n',
    width: w,
    height: h,
    outer: outerLoops.length,
    holes: holeLoops.length,
  };
}
