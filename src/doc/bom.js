// The same visible placements, units and precision for the dialog, CSV and get_bom.
import * as Mat from '../core/mat.js';
import { appearanceOf, treeOrder, worldOf } from './parts.js';
import { combinedBox, massOf, materialFor, sumArea, sumVolume } from './properties.js';

const zero = () => ({ part_count: 0, volume_cm3: 0, area_cm2: 0, mass_g: 0 });
const precision = (n) => Number(n.toPrecision(12));
function measures(row) {
  for (const key of ['volume_cm3', 'area_cm2', 'mass_g']) row[key] = precision(row[key]);
  return row;
}

/** One row per visible tree part with its own solids. A linked assembly can show
 *  several originals under one id. Count that placement once per material it uses. */
export function billOfMaterials(doc, solids, pref) {
  const world = worldOf(doc), materialOf = materialFor(doc, pref),
    byPart = new Map(), byMaterial = new Map(), parts = [], total = zero(), groups = [];
  for (const b of solids) {
    if (!byPart.has(b.part)) byPart.set(b.part, []);
    byPart.get(b.part).push(b);
  }
  for (const { part: p, depth } of treeOrder(doc)) {
    groups.length = depth;
    groups.push(p.group ? p.name : null);
    const own = byPart.get(p.id);
    if (p.group || !own?.length) continue;

    // Measure along the part's axes. Only instances can include other local placements.
    const inverse = Mat.invert(world.get(p.id)),
      box = combinedBox(own.map((b) => ({ ...b, matrix: b.instance ? Mat.mul(inverse, b.matrix) : Mat.IDENTITY }))),
      colors = new Set(), batches = new Map();
    for (const b of own) {
      const look = appearanceOf(doc, b, b.mesh?.faces ?? []);
      if (look.color) colors.add(look.color);
      for (const color of look.faces.values()) colors.add(color);
      const m = materialOf(b);
      if (!batches.has(m)) batches.set(m, []);
      batches.get(m).push(b);
    }

    const materials = [...batches.keys()];
    const row = {
      part: p.id, name: p.name, groups: groups.filter(Boolean), colors: [...colors],
      material: materials.map((m) => m.name).join(' + '),
      density_g_cm3: materials.length === 1 ? materials[0].density : null,
      size_mm: box?.size.map((v) => Number(v.toFixed(6))) ?? null,
      volume_cm3: 0, area_cm2: 0, mass_g: 0,
    };
    for (const [m, bodies] of batches) {
      if (!byMaterial.has(m.id)) byMaterial.set(m.id, { material: m.name, density_g_cm3: m.density, ...zero() });
      const subtotal = byMaterial.get(m.id), volume = sumVolume(bodies), area = sumArea(bodies);
      subtotal.part_count++;
      for (const target of [row, subtotal, total]) {
        target.volume_cm3 += volume / 1000;
        target.area_cm2 += area / 100;
        target.mass_g += massOf(volume, m.density);
      }
    }
    parts.push(measures(row));
    total.part_count++;
  }
  return { parts, materials: [...byMaterial.values()].map(measures), total: measures(total) };
}

// Keep imported names as text even if a spreadsheet splits the file on a
// different separator or treats an embedded line break as a fresh row.
export function csvCell(value) {
  if (typeof value !== 'string') return value ?? '';
  const text = value.replace(/(^|[,;\t\r\n])(?=[^\S\t\r\n]*[=+@\-＝＋＠－])/gu, "$1'")
    .replace(/^(?=[\t\r\n])/, "'");
  return /[",;\t\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function bomCSV({ parts, materials, total }) {
  const rows = [['Type', 'Part ID', 'Group path', 'Part', 'Color', 'Material', 'Density (g/cm³)',
    'Count', 'X (mm)', 'Y (mm)', 'Z (mm)', 'Volume (cm³)', 'Area (cm²)', 'Mass (g)']];
  for (const row of parts) {
    rows.push(['Part', row.part, row.groups.join(' / '), row.name, row.colors.join(' '),
      row.material, row.density_g_cm3, 1, ...(row.size_mm ?? ['', '', '']), row.volume_cm3, row.area_cm2, row.mass_g]);
  }
  for (const row of [...materials, total]) {
    rows.push([row === total ? 'Total' : 'Material', '', '', '', '', row.material, row.density_g_cm3,
      row.part_count, '', '', '', row.volume_cm3, row.area_cm2, row.mass_g]);
  }
  return rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
