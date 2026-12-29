// Numbers typed by a person or given by an agent: plain arithmetic (+ - * / and brackets), and in a
// formula the names of the project's named numbers (doc/numbers.js). No eval, no functions, no
// access to page globals. A decimal comma is read as a point; a trailing mm, deg or ° is left out.

const NUMBER = /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/i;
const NAME = /^[A-Za-z_][A-Za-z0-9_]*/;

/** What is wrong with a formula, as a sentence; `name` is set when it is a name that is not known. */
class FormulaError extends Error {
  constructor(message, name) {
    super(message);
    if (name) this.unknown = name;
  }
}

/** The text a formula is read from: the comma made a point, a trailing unit left out. */
const cleaned = (text) =>
  String(text)
    .trim()
    .replace(/(?<=[\d.)\s])(?:mm|deg|°)\s*$/i, '')
    .replace(/^(?:mm|deg|°)$/i, '')
    .replaceAll(',', '.')
    .trim();

/** The tokens of a formula: numbers, names, operators and brackets, each with where it starts. */
function tokens(text) {
  const s = cleaned(text),
    out = [];
  let i = 0;
  while (i < s.length) {
    if (/\s/.test(s[i])) {
      i++;
      continue;
    }
    const rest = s.slice(i),
      n = rest.match(NUMBER),
      w = !n && rest.match(NAME);
    if (n) {
      if (NAME.test(rest.slice(n[0].length))) throw new FormulaError(`"${rest.match(/^[\w.]+/)[0]}" is neither a number nor a name: put a * between a number and a name.`);
      out.push({ t: 'num', v: Number(n[0]), at: i, end: i + n[0].length });
      i += n[0].length;
    } else if (w) {
      out.push({ t: 'name', v: w[0], at: i, end: i + w[0].length });
      i += w[0].length;
    } else if ('+-*/()'.includes(s[i])) {
      out.push({ t: s[i], at: i, end: i + 1 });
      i++;
    } else throw new FormulaError(`"${s[i]}" cannot be in a formula: it is numbers and names with + - * / and brackets.`);
  }
  return { s, list: out };
}

/**
 * Works out a formula. `lookup(name)` gives a named number's value, or undefined when there is none
 * (null: names are not taken here). Throws a FormulaError with a sentence when it cannot be worked out.
 */
export function formulaValue(text, lookup = null) {
  return evaluate(text, lookup, false);
}

function evaluate(text, lookup, syntaxOnly) {
  const { list } = tokens(text);
  if (!list.length) throw new FormulaError('The formula is empty.');
  let i = 0;
  const peek = () => list[i]?.t;
  function atom() {
    const k = list[i];
    if (!k) throw new FormulaError('The formula ends too soon.');
    if (k.t === '+' || k.t === '-') {
      i++;
      return (k.t === '-' ? -1 : 1) * atom();
    }
    if (k.t === '(') {
      i++;
      const v = sum();
      if (peek() !== ')') throw new FormulaError('A bracket is not closed.');
      i++;
      return v;
    }
    if (k.t === 'num') {
      i++;
      return k.v;
    }
    if (k.t === 'name') {
      i++;
      if (!lookup) throw new FormulaError(`"${k.v}" is a name: a number is wanted here.`, k.v);
      const v = lookup(k.v);
      if (v === undefined) throw new FormulaError(`There is no number named "${k.v}".`, k.v);
      return v;
    }
    throw new FormulaError(`"${k.t}" cannot stand there.`);
  }
  function product() {
    let v = atom();
    while (peek() === '*' || peek() === '/') {
      const op = list[i++].t,
        b = atom();
      v = op === '*' ? v * b : v / b;
    }
    return v;
  }
  function sum() {
    let v = product();
    while (peek() === '+' || peek() === '-') {
      const op = list[i++].t,
        b = product();
      v = op === '+' ? v + b : v - b;
    }
    return v;
  }
  const v = sum();
  if (i < list.length) throw new FormulaError(list[i].t === ')' ? 'A bracket is closed that was not opened.' : `Something is missing before "${list[i].t === 'num' || list[i].t === 'name' ? list[i].v : list[i].t}": + - * or /.`);
  if (!syntaxOnly && !Number.isFinite(v)) throw new FormulaError('It comes to no number (a division by 0?).');
  return v;
}

/** The names a formula uses, each once, in the order they come. Throws when it does not read as a formula. */
export function namesIn(text) {
  // The placeholder values can make a valid divisor (e.g. teeth - 1) zero.
  evaluate(text, () => 1, true);
  return [...new Set(tokens(text).list.filter((k) => k.t === 'name').map((k) => k.v))];
}

/** A formula with names replaced (`map`: old name -> new name); the rest of its text as it was. */
export function renameIn(text, map) {
  const { s, list } = tokens(text);
  let out = '',
    at = 0;
  for (const k of list)
    if (k.t === 'name' && map.has(k.v)) {
      out += s.slice(at, k.at) + map.get(k.v);
      at = k.end;
    }
  return out + s.slice(at);
}

/** Arithmetic only, for a field that takes a number: the value, or null when it is not one. */
export function parseNumber(text) {
  try {
    return formulaValue(text, null);
  } catch {
    return null;
  }
}
export const formatNumber = (v, digits = 3) => String(+Number(v).toFixed(digits));
