// The parts table becomes a labelled list on a phone. Keep a single set of
// controls in the tab order, including when a material changes.
import { escapeHTML as esc } from '../ui.js';
import { formatNumber } from '../core/num.js';
import { MATERIALS, formatDensity, formatDimMm } from '../doc/properties.js';

const value = (n) => n > 0 && n < 0.001 ? '&lt;0.001' : formatNumber(n, n < 0.1 ? 3 : 2);
const headings = '<th>Volume <span>cm³</span></th><th>Area <span>cm²</span></th><th>Mass <span>g</span></th>';
const numbers = (r) => `<td class="bom-vol">${value(r.volume_cm3)}<span> cm³</span></td>
  <td class="bom-area">${value(r.area_cm2)}<span> cm²</span></td>
  <td class="bom-mass">${value(r.mass_g)}<span> g</span></td>`;

function materialMenu(p, fallback) {
  const tip = esc(`Material for ${p.name} and its linked copies`);
  return `<select id="bom-material-${p.id}" data-material="${p.id}" aria-label="${tip}" title="${tip}">
    <option value="">Default (${esc(fallback.name)})</option>
    ${MATERIALS.map((m) => `<option value="${m.id}"${p.material === m.id ? ' selected' : ''}>${m.name}</option>`).join('')}
  </select>`;
}

export function bomTable({ parts, materials, total }, { editing, editable, fallback, selected }) {
  if (!parts.length) return '<p class="props-empty">No visible solids. Create or unhide a part to see it here.</p>';
  const summary = materials.map((m) => `<tr><th scope="row">${esc(m.material)}
    <small>${formatDensity(m.density_g_cm3)} g/cm³</small></th><td>${m.part_count}</td>${numbers(m)}</tr>`).join('');
  const rows = parts.map((r) => {
    const path = r.groups.join(' / '), label = path ? `${path} / ${r.name}` : r.name,
      dots = r.colors.map((c) => `<i class="props-dot" style="background:${esc(c)}"></i>`).join(''),
      part = editable.get(r.part),
      material = editing && part ? materialMenu(part, fallback) : esc(r.material);
    return `<tr data-modal="pick-${r.part}"${selected === r.part ? ' class="bom-selected"' : ''}>
      <th scope="row"><button id="bom-pick-${r.part}" title="Focus ${esc(label)} in 3D">
        <span class="bom-colors" title="${esc(r.colors.join(', '))}" aria-hidden="true">${dots}</span>
        <span>${path ? `<small>${esc(path)}</small>` : ''}${esc(r.name)}</span>
      </button></th>
      <td class="bom-material">${material}</td>
      <td class="bom-size">${r.size_mm ? r.size_mm.map(formatDimMm).join(' × ') : '—'}<span> mm</span></td>
      ${numbers(r)}
    </tr>`;
  }).join('');
  return `<table class="bom-totals" aria-label="Material totals at 100% infill">
      <thead><tr><th>Material</th><th>Parts</th>${headings}</tr></thead>
      <tbody>${summary}</tbody>
      <tfoot><tr><th scope="row">Total</th><td>${total.part_count}</td>${numbers(total)}</tr></tfoot>
    </table>
    <div class="bom-tools">
      <span>${editing ? 'Changes are saved with the project. Linked copies follow the original.' :
        'Visible parts in tree order · 100% infill<br>Choose a row to focus the part in 3D.'}</span>
      ${editable.size ? `<button id="bom-edit" data-modal="materials" aria-pressed="${editing}" title="Set a material for each original part">${editing ? 'Done' : 'Edit materials'}</button>` : ''}
    </div>
    <table class="bom-parts" aria-label="Visible parts in tree order">
      <thead><tr><th>Part</th><th>Material</th><th>X × Y × Z <span>mm</span></th>${headings}</tr></thead>
      <tbody>${rows}</tbody>
    </table>`;
}
