// One sheet in paper mm, y up, just as layout.js gives it. R12 has no native
// hatch or lineweight. Keep the actual hatch strokes and editable geometry.
import { DASH } from './layout.js';
import { textWidth } from './font.js';

const layers = ['0', 'FRAME', 'VISIBLE', 'HIDDEN', 'CENTER', 'HATCH', 'DIMENSIONS'];
const types = { CONTINUOUS: [], HIDDEN: DASH.hidden, CENTER: DASH.centre };
const n = (v) => +v.toFixed(5);

// Keep group 1 on a single ASCII line. Use the traditional CAD control codes
// for engineering symbols and escape literal control sequences in user text.
function encoded(c) {
  if (c === 'Ø' || c === '⌀') return '%%c';
  if (c === '±') return '%%p';
  if (c === '°') return '%%d';
  if (c < ' ') return ' ';
  if (c <= '~' && c !== '\\' && c !== '%') return c;
  return '\\U+' + c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0');
}

// A long note can exceed R12's 255 bytes per string even when it fits the
// paper. Split between characters, preserving the baseline and alignment.
function textRuns(text) {
  const runs = [];
  let value = '', raw = '';
  let index = 0;
  for (const c of text) {
    // Don't turn a literal % followed by a CAD symbol or another % into a control code.
    const literal = c === '%' && !'%Ø⌀±°'.includes(text[index + 1]);
    const code = literal ? c : c.split('').map(encoded).join('');
    index += c.length;
    if (value.length + code.length > 255) {
      runs.push({ value, raw });
      value = raw = '';
    }
    value += code;
    raw += c;
  }
  if (value) runs.push({ value, raw });
  return runs;
}

/** A composeSheet result as an ASCII DXF R12 string. */
export function sheetToDXF(sheet) {
  const out = [],
    write = (...pairs) => out.push(pairs.join('\r\n')),
    point = (i, x, y) => write(10 + i, n(x), 20 + i, n(y), 30 + i, 0);
  write(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009', 9, '$INSUNITS', 70, 4, 9, '$MEASUREMENT', 70, 1);
  write(9, '$EXTMIN');
  point(0, 0, 0);
  write(9, '$EXTMAX');
  point(0, ...sheet.size);
  write(0, 'ENDSEC', 0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LTYPE', 70, Object.keys(types).length);
  for (const [name, pattern] of Object.entries(types)) {
    write(0, 'LTYPE', 2, name, 70, 0, 3, name, 72, 65, 73, pattern.length, 40, n(pattern.reduce((a, b) => a + b, 0)));
    pattern.forEach((v, i) => write(49, i % 2 ? -v : v));
  }
  write(0, 'ENDTAB', 0, 'TABLE', 2, 'LAYER', 70, layers.length);
  for (const layer of layers) write(0, 'LAYER', 2, layer, 70, 0, 62, 7, 6, types[layer] ? layer : 'CONTINUOUS');
  // Arial has the Helvetica advances used when fitting the title block.
  write(0, 'ENDTAB', 0, 'TABLE', 2, 'STYLE', 70, 1);
  write(0, 'STYLE', 2, 'CORECAD', 70, 0, 40, 0, 41, 1, 50, 0, 71, 0, 42, 2.5, 3, 'arial.ttf', 4, '');
  write(0, 'ENDTAB', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES');
  for (const it of sheet.items) {
    if (it.t === 'text') {
      const runs = textRuns(String(it.text)),
        align = it.anchor === 'end' ? 2 : it.anchor === 'middle' ? 1 : 0,
        angle = it.angle || 0,
        a = angle * Math.PI / 180;
      let offset = runs.length > 1 ? -align * textWidth(it.text, it.size) / 2 : 0;
      for (const { value, raw } of runs) {
        const x = it.x + Math.cos(a) * offset, y = it.y + Math.sin(a) * offset;
        write(0, 'TEXT', 8, it.layer, 7, 'CORECAD');
        point(0, x, y);
        // DXF height is cap height. Helvetica capitals are 718 units per em.
        write(40, n(it.size * 0.718), 1, value, 50, n(angle));
        if (align && runs.length === 1) {
          write(72, align);
          point(1, x, y);
        }
        offset += textWidth(raw, it.size);
      }
      continue;
    }
    const p = it.pts;
    if (p.length < 4) continue;
    // The cutting plane uses the centre pattern on the dimensions layer.
    const type = it.dash ? (it.dash.length === 2 ? 'HIDDEN' : 'CENTER') : 'CONTINUOUS';
    if (it.fill) {
      // Arrowheads and datum triangles. Repeat the last corner for a triangular SOLID.
      write(0, 'SOLID', 8, it.layer);
      point(0, p[0], p[1]);
      point(1, p[2], p[3]);
      point(2, p[4], p[5]);
      point(3, p[4], p[5]);
    } else if (p.length === 4) {
      write(0, 'LINE', 8, it.layer, 6, type);
      point(0, p[0], p[1]);
      point(1, p[2], p[3]);
    } else {
      write(0, 'POLYLINE', 8, it.layer, 6, type, 66, 1);
      point(0, 0, 0);
      write(70, (it.closed ? 1 : 0) | (it.dash ? 128 : 0)); // continue dashes across vertices
      for (let i = 0; i < p.length; i += 2) {
        write(0, 'VERTEX', 8, it.layer);
        point(0, p[i], p[i + 1]);
      }
      write(0, 'SEQEND', 8, it.layer);
    }
  }
  write(0, 'ENDSEC', 0, 'EOF');
  return out.join('\r\n') + '\r\n';
}
