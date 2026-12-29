// Named numbers: sizes with a name, shared by the whole project, which other sizes are worked out
// from. `doc.numbers` is a list of { name, value, description? }, where value is a number or a
// formula (text) of other named numbers: { name: 'socket', value: 'tail + 2 * clearance' }.
//
// A size that is worked out from them keeps its formula next to its number: a sketch's dimension
// as `formula` on the constraint, a feature's number in `formulas` by the name of its field
// ({ distance: 'wall * 2' } on an extrusion). The number is always what the formula gives:
// changing a named number works out again everything that uses it (applyNumbers), and a size given
// a number of its own lets go of its formula. A formula is kept only where it names a number:
// arithmetic alone is worked out once, as in any field.
//
// Pure functions of the document.
import { formulaValue, namesIn, renameIn, formatNumber } from '../core/num.js';
import { setDimensions } from '../sketch/solver.js';
import { DIMENSIONS } from '../sketch/catalogue.js';
import { fitJointSets } from './joints.js';
import { closeFormulaLoops } from './loops.js';
import { validateFeature, descriptionProblem } from './features.js';

/** A name: a letter or _ first, then letters, digits and _; at most 40 of them. */
export const NAME = /^[A-Za-z_][A-Za-z0-9_]{0,39}$/;
/** Names that a formula reads as something else: the units a field may end with. */
const RESERVED = new Set(['mm', 'deg']);
/** The longest formula, in characters. */
export const MAX_FORMULA = 400;

/** The fields of a feature that may be worked out from named numbers: the name an agent gives it -> where it is kept. */
export const FORMULA_FIELDS = {
  extrude: { distance: ['extent', 'distance'], distance2: ['extent', 'distance2'] },
  revolve: { angle: ['angle'], rise: ['rise'] },
  fillet: { radius: ['radius'] },
  chamfer: { distance: ['distance'] },
  shell: { thickness: ['thickness'] },
  sketch: { offset: ['plane', 'offset'] },
};

// Placement, limits and coupling each own their formulas. Removing a joint or a
// follows link thus also removes exactly the formulas that belonged to it.
const PLACEMENT_FIELDS = { x: ['pos', 0], y: ['pos', 1], z: ['pos', 2], rx: ['rot', 0], ry: ['rot', 1], rz: ['rot', 2] };
const partFields = [
  [[], PLACEMENT_FIELDS],
  [['joint'], { min: ['min'], max: ['max'] }],
  [['joint', 'follows'], { ratio: ['ratio'], offset: ['offset'] }],
];
const hasPartFormulas = (p) => p.formulas || p.joint?.formulas || p.joint?.follows?.formulas;
const read = (f, path) => path.reduce((o, k) => o?.[k], f);
function write(o, [key, ...rest], v) {
  const next = Array.isArray(o) ? [...o] : { ...o };
  next[key] = rest.length ? write(o?.[key], rest, v) : v;
  return next;
}

function mapPartFormulas(part, transform) {
  let next = part;
  for (const [path, fields] of partFields) {
    const owner = read(next, path);
    if (!owner?.formulas) continue;
    const updated = transform(owner, fields);
    if (updated !== owner) next = path.length ? write(next, path, updated) : updated;
  }
  return next;
}

export const withoutPartFormulas = (part) => mapPartFormulas(part, withoutFormulas);

function partSites(part) {
  const sites = [];
  for (const [prefix, fields] of partFields) {
    const owner = read(part, prefix);
    for (const [key, formula] of Object.entries(owner?.formulas ?? {})) {
      const field = Object.hasOwn(fields, key) ? fields[key] : null;
      const path = field && [...prefix, ...field];
      sites.push({ part, key: [...prefix, key].join('.'), formula, path, value: path && read(part, path) });
    }
  }
  return sites;
}
const agrees = (a, b) => typeof a === 'number' && Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b));
const fmt = (v) => formatNumber(v, 6);

export const numbersOf = (doc) => doc.numbers ?? [];
export const numberByName = (doc, name) => numbersOf(doc).find((n) => n.name === name);
const withNumbers = (doc, list) => {
  const { numbers: _, ...rest } = doc;
  return list.length ? { ...rest, numbers: list } : rest;
};

/** Why `name` cannot be the name of a new number in `doc`, or null. */
export function nameProblem(doc, name, except = null) {
  if (typeof name !== 'string' || !NAME.test(name))
    return `"${name}" cannot be a name: a name is letters, digits and _, beginning with a letter or _ (at most 40), such as "wall" or "clearance_2".`;
  if (RESERVED.has(name.toLowerCase())) return `"${name}" cannot be a name: it is read as a unit.`;
  const clash = numbersOf(doc).find((n) => n.name !== except && n.name.toLowerCase() === name.toLowerCase());
  if (clash) return clash.name === name ? `There is a number named "${name}" already.` : `There is a number named "${clash.name}" already: a name that differs only in capitals would be mistaken for it.`;
  return null;
}

/**
 * The values of the named numbers, each worked out from its formula.
 * @returns {{ values: Map<string, number>, problems: string[] }}  problems: what could not be worked out, as sentences.
 */
export function numberValues(doc) {
  const list = numbersOf(doc),
    byName = new Map(list.map((n) => [n.name, n])),
    values = new Map(),
    failed = new Map(),
    busy = [];
  function value(name) {
    if (values.has(name)) return values.get(name);
    if (failed.has(name)) throw failed.get(name);
    const n = byName.get(name);
    if (!n) return undefined;
    if (busy.includes(name)) {
      const ring = [...busy.slice(busy.indexOf(name)), name];
      throw Object.assign(Error(`${ring.join(' uses ')}: a number cannot be worked out from itself.`), { ring: true });
    }
    busy.push(name);
    try {
      const v = typeof n.value === 'number' ? n.value : formulaValue(n.value, value);
      values.set(name, v);
      return v;
    } catch (e) {
      const err = e.ring || e.inner ? e : Object.assign(Error(`${name} = ${n.value}: ${e.message}`), { inner: true });
      failed.set(name, err);
      throw err;
    } finally {
      busy.pop();
    }
  }
  const problems = [];
  for (const n of list)
    try {
      value(n.name);
    } catch (e) {
      if (!problems.includes(e.message)) problems.push(e.message);
    }
  return { values, problems };
}

/** A value for a size, from what is given: a number, or a formula. { value, formula? }; throws a sentence. */
export function amountOf(doc, given, what = 'The value') {
  if (typeof given === 'number') {
    if (!Number.isFinite(given)) throw Error(`${what} is a number, or a formula of named numbers.`);
    return { value: given };
  }
  if (typeof given !== 'string' || !given.trim()) throw Error(`${what} is a number, or a formula of named numbers (such as "wall * 2").`);
  const text = given.trim();
  if (text.length > MAX_FORMULA) throw Error(`A formula is at most ${MAX_FORMULA} characters.`);
  const { values, problems } = numberValues(doc);
  let names;
  try {
    names = namesIn(text);
  } catch (e) {
    throw Error(`${what} "${text}" cannot be read: ${e.message}`);
  }
  const unknown = names.filter((n) => !numberByName(doc, n));
  if (unknown.length) {
    const known = numbersOf(doc).map((n) => n.name);
    throw Error(`There is no number named ${unknown.map((n) => `"${n}"`).join(', ')}: set_number makes one. ${known.length ? 'The numbers: ' + known.join(', ') + '.' : 'The project has no named numbers yet.'}`);
  }
  const broken = names.find((n) => !values.has(n));
  if (broken) throw Error(problems.find((p) => p.includes(broken)) ?? `${broken} cannot be worked out.`);
  const value = formulaValue(text, (n) => values.get(n));
  return names.length ? { value, formula: text } : { value };
}

/**
 * Every size that is worked out from named numbers: { feature, key, formula, value }, key being a
 * sketch dimension's id (`dimension: true`) or the name of a feature's field.
 * A placement or joint instead has { part, key, path, formula, value }.
 */
export function formulaSites(doc) {
  const out = [];
  for (const f of doc.features) {
    if (f.type === 'sketch')
      for (const c of f.constraints ?? []) if (typeof c.formula === 'string') out.push({ feature: f, key: c.id, formula: c.formula, value: c.value, dimension: true });
    for (const [key, formula] of Object.entries(f.formulas ?? {})) {
      const path = FORMULA_FIELDS[f.type]?.[key];
      out.push({ feature: f, key, formula, value: path ? read(f, path) : undefined });
    }
  }
  for (const p of doc.parts ?? []) if (hasPartFormulas(p)) out.push(...partSites(p));
  return out;
}

/** In words, what uses a named number: sizes worked out from it and other numbers whose formulas name it. */
export function usersOfNumber(doc, name) {
  const uses = (formula) => {
    try {
      return namesIn(formula).includes(name);
    } catch {
      return false;
    }
  };
  return [
    ...numbersOf(doc)
      .filter((n) => n.name !== name && typeof n.value === 'string' && uses(n.value))
      .map((n) => ({ number: n.name, text: `the number ${n.name}` })),
    ...formulaSites(doc)
      .filter((s) => uses(s.formula))
      .map((s) => s.part
        ? { part: s.part.id, key: s.key, text: `${s.key.replace(/^joint\.(follows\.)?/, 'joint ')} of ${s.part.name}` }
        : ({ feature: s.feature.id, key: s.key, text: s.dimension ? `dimension ${s.key} of ${s.feature.name}` : `the ${s.key} of ${s.feature.name}` })),
  ];
}

/**
 * The document with every size that is worked out from named numbers worked out again: the sketches
 * solved with their new dimensions, the features given their new numbers.
 * @returns {{ doc: object, changed: { feature?: string, part?: string, key: string, value: number, was: number }[] } | { problem: string }}
 */
export function applyNumbers(doc) {
  const { values, problems } = numberValues(doc);
  if (problems.length) return { problem: problems[0] };
  const lookup = (n) => values.get(n),
    changed = [];
  const valueOf = (f, key, formula) => {
    try {
      return { v: formulaValue(formula, lookup) };
    } catch (e) {
      return { problem: `${f.name}: the ${key} = ${formula}: ${e.message}` };
    }
  };
  const features = [];
  for (const f of doc.features) {
    let next = f;
    if (f.type === 'sketch' && f.constraints?.some((c) => typeof c.formula === 'string')) {
      const moves = [];
      for (const c of f.constraints) {
        if (typeof c.formula !== 'string') continue;
        const r = valueOf(f, `dimension ${c.id}`, c.formula);
        if (r.problem) return { problem: r.problem };
        if (agrees(c.value, r.v)) continue;
        if (!(r.v > 1e-6)) return { problem: `${f.name}: dimension ${c.id} = ${c.formula} would be ${fmt(r.v)}${c.type === 'angle' ? '°' : ' mm'}: a size is more than 0.` };
        moves.push({ id: c.id, value: r.v, was: c.value });
      }
      if (moves.length) {
        const solved = setDimensions(f, moves);
        if (!solved.ok)
          return {
            problem: `${f.name} cannot take ${moves.map((m) => `${m.id} = ${fmt(m.value)}`).join(', ')}: ${solved.message}${solved.reached ? ` (It could go ${Math.round(solved.reached * 100)} % of the way.)` : ''}`,
          };
        next = solved.sketch;
        changed.push(...moves.map((m) => ({ feature: f.id, key: m.id, value: m.value, was: m.was })));
      }
    }
    for (const [key, formula] of Object.entries(f.formulas ?? {})) {
      const path = FORMULA_FIELDS[f.type]?.[key];
      if (!path) continue;
      const r = valueOf(f, key, formula);
      if (r.problem) return { problem: r.problem };
      const was = read(next, path);
      if (agrees(was, r.v)) continue;
      next = write(next, path, r.v);
      changed.push({ feature: f.id, key, value: r.v, was });
    }
    if (next !== f && next.type !== 'sketch') {
      const errors = validateFeature(next);
      if (errors.length) return { problem: `${f.name}: ${errors.join(' ')}` };
    }
    features.push(next);
  }
  let next = changed.length ? { ...doc, features } : doc;
  const joints = new Set();
  const parts = [];
  let placed = false;
  for (const p of doc.parts ?? []) {
    let part = p;
    if (hasPartFormulas(p)) for (const { key, path, formula, value: was } of partSites(p)) {
      const r = valueOf(p, key, formula);
      if (r.problem) return { problem: r.problem };
      if (was === r.v) continue;
      part = write(part, path, r.v);
      if (path[0] === 'joint') joints.add(p.id);
      else placed = true;
      changed.push({ part: p.id, key, value: r.v, was });
    }
    parts.push(part);
  }
  if (placed || joints.size) {
    next = { ...next, parts };
    if (joints.size) {
      const fitted = fitJointSets(next, joints);
      if (fitted.problem) return fitted;
      next = fitted.doc;
    }
    const closed = closeFormulaLoops(doc, next);
    if (closed.problem) return { problem: closed.problem };
    next = closed.doc;
    next.parts.forEach((p, i) => {
      const was = doc.parts[i].joint?.value;
      if (p.joint && p.joint.value !== was) changed.push({ part: p.id, key: 'joint.value', value: p.joint.value, was });
    });
  }
  return { doc: next, changed };
}

/** The document with the formulas let go of whose sizes have been given another number (a person typed one over it). */
export function dropStale(doc) {
  if (!doc.parts?.some(hasPartFormulas) && !doc.features.some((f) => f.formulas || f.constraints?.some((c) => c.formula !== undefined))) return doc;
  const { values } = numberValues(doc),
    gives = (formula, v) => {
      try {
        return agrees(v, formulaValue(formula, (n) => values.get(n)));
      } catch {
        return true; // what cannot be worked out is said by validateNumbers, not let go of here
      }
    };
  let any = false;
  const features = doc.features.map((f) => {
    let next = f;
    if (f.type === 'sketch' && f.constraints?.some((c) => c.formula !== undefined && (c.driven || !gives(c.formula, c.value)))) {
      next = { ...f, constraints: f.constraints.map((c) => (c.formula !== undefined && (c.driven || !gives(c.formula, c.value)) ? withoutKey(c, 'formula') : c)) };
    }
    if (f.formulas) {
      const kept = Object.fromEntries(Object.entries(f.formulas).filter(([k, formula]) => FORMULA_FIELDS[f.type]?.[k] && gives(formula, read(f, FORMULA_FIELDS[f.type][k]))));
      if (Object.keys(kept).length !== Object.keys(f.formulas).length) next = Object.keys(kept).length ? { ...next, formulas: kept } : withoutKey(next, 'formulas');
    }
    if (next !== f) any = true;
    return next;
  });
  const parts = doc.parts?.map((p) => {
    if (!hasPartFormulas(p)) return p;
    const next = mapPartFormulas(p, (owner, fields) => {
      let kept = owner;
      for (const [key, formula] of Object.entries(owner.formulas)) {
        if (!Object.hasOwn(fields, key) || !gives(formula, read(owner, fields[key]))) kept = withFormula(kept, key, null);
      }
      return kept;
    });
    if (next !== p) any = true;
    return next;
  });
  return any ? { ...doc, features, parts } : doc;
}
const withoutKey = (o, key) => {
  const { [key]: _, ...rest } = o;
  return rest;
};

/** A feature, or a sketch constraint, with the formula of `key` set (or let go of, when there is none). */
export function withFormula(f, key, formula) {
  const formulas = { ...(f.formulas ?? {}) };
  if (formula) formulas[key] = formula;
  else delete formulas[key];
  return Object.keys(formulas).length ? { ...f, formulas } : withoutKey(f, 'formulas');
}
export function withDimensionFormula(sketch, id, formula) {
  return { ...sketch, constraints: sketch.constraints.map((c) => (c.id !== id ? c : formula ? { ...c, formula } : withoutKey(c, 'formula'))) };
}
/** A feature or a sketch without any formula: its numbers stand alone (a linked import's, which cannot be changed here). */
export function withoutFormulas(f) {
  let next = f.formulas ? withoutKey(f, 'formulas') : f;
  if (next.constraints?.some((c) => c.formula !== undefined)) next = { ...next, constraints: next.constraints.map((c) => withoutKey(c, 'formula')) };
  return next;
}

/** The document with number `name` made (or its value changed): a number or a formula. Throws a sentence. */
export function setNumber(doc, name, given) {
  const old = numberByName(doc, name);
  if (!old) {
    const why = nameProblem(doc, name);
    if (why) throw Error(why);
  }
  let value;
  if (typeof given === 'string') {
    const a = amountOf(doc, given, `The value of ${name}`);
    value = a.formula ?? a.value;
  } else value = amountOf(doc, given, `The value of ${name}`).value;
  const list = old ? numbersOf(doc).map((n) => (n.name === name ? { ...n, value } : n)) : [...numbersOf(doc), { name, value }];
  const next = withNumbers(doc, list),
    { problems } = numberValues(next);
  if (problems.length) throw Error(problems[0]);
  return next;
}

/** The document with number `name` given a description ("" or undefined: none). */
export function describeNumber(doc, name, text) {
  const why = descriptionProblem(text);
  if (why) throw Error(why);
  return withNumbers(
    doc,
    numbersOf(doc).map((n) => (n.name !== name ? n : text ? { ...n, description: text } : withoutKey(n, 'description')))
  );
}

/** The document with number `name` called `to`, and every formula that names it changed with it. */
export function renameNumber(doc, name, to) {
  if (to === name) return doc;
  const why = nameProblem(doc, to, name);
  if (why) throw Error(why);
  const map = new Map([[name, to]]),
    re = (formula) => renamedFormula(formula, map);
  const numbers = numbersOf(doc).map((n) => ({ ...n, ...(n.name === name ? { name: to } : {}), ...(typeof n.value === 'string' ? { value: re(n.value) } : {}) }));
  return { ...withNumbers(doc, numbers), ...renameFormulas(doc.features, doc.parts, re) };
}

function renamedFormula(formula, map) {
  const text = renameIn(formula, map);
  if (text.length > MAX_FORMULA) throw Error(`Renaming would make a formula longer than ${MAX_FORMULA} characters.`);
  return text;
}

function renameFormulas(features, parts, re) {
  const rename = (owner) => ({ ...owner, formulas: Object.fromEntries(Object.entries(owner.formulas).map(([k, v]) => [k, re(v)])) });
  return {
    parts: parts.map((p) => mapPartFormulas(p, rename)),
    features: features.map((f) => {
      let next = f.formulas ? rename(f) : f;
      if (f.type === 'sketch' && f.constraints?.some((c) => typeof c.formula === 'string'))
        next = { ...next, constraints: next.constraints.map((c) => (typeof c.formula === 'string' ? { ...c, formula: re(c.formula) } : c)) };
      return next;
    }),
  };
}

/** The document without number `name`. Throws, saying what uses it, while something does. */
export function removeNumber(doc, name) {
  const users = usersOfNumber(doc, name);
  if (users.length) throw Error(`${name} is used by ${users.map((u) => u.text).join(', ')}: give ${users.length > 1 ? 'them' : 'it'} a number or another formula first.`);
  return withNumbers(
    doc,
    numbersOf(doc).filter((n) => n.name !== name)
  );
}

/**
 * The named numbers of another project brought in with its features (doc/parts.js importParts): a number
 * of the same name and the same value is shared, one of the same name and another value comes in under a
 * new name (wall_2), and the formulas of what comes in are changed to match.
 * @returns {{ numbers: object[], features: object[], parts: object[] }}  the numbers to add, and the features with their formulas renamed
 */
export function numbersBroughtIn(doc, other, features, parts) {
  const theirs = numbersOf(other);
  if (!theirs.length) return { numbers: [], features: features.map(withoutFormulas), parts: parts.map(withoutPartFormulas) };
  const mine = numberValues(doc).values,
    yours = numberValues(other).values,
    map = new Map(),
    taken = new Set(numbersOf(doc).map((n) => n.name.toLowerCase())),
    added = [];
  for (const n of theirs) {
    const here = numberByName(doc, n.name);
    if (here && agrees(mine.get(n.name), yours.get(n.name))) continue;
    let to = n.name;
    for (let k = 2; taken.has(to.toLowerCase()); k++) to = `${n.name.slice(0, 36)}_${k}`;
    taken.add(to.toLowerCase());
    if (to !== n.name) map.set(n.name, to);
    added.push(n);
  }
  const re = (formula) => (map.size ? renamedFormula(formula, map) : formula);
  const numbers = added.map((n) => ({ ...n, name: map.get(n.name) ?? n.name, ...(typeof n.value === 'string' ? { value: re(n.value) } : {}) }));
  return { numbers, ...renameFormulas(features, parts, re) };
}
export const addNumbers = (doc, list) => (list.length ? withNumbers(doc, [...numbersOf(doc), ...list]) : doc);

/** What is wrong with the named numbers of a document and with the formulas that use them, as messages. */
export function validateNumbers(doc) {
  if (doc.numbers === undefined) {
    if (!formulaSites(doc).length) return [];
  } else if (!Array.isArray(doc.numbers)) return ['The named numbers are a list.'];
  const errors = [],
    seen = new Set();
  for (const n of numbersOf(doc)) {
    if (!n || typeof n !== 'object' || typeof n.name !== 'string' || !NAME.test(n.name) || RESERVED.has(n.name.toLowerCase())) {
      errors.push(`A named number needs a name of letters, digits and _ that begins with a letter or _: ${JSON.stringify(n?.name ?? n)} is not one.`);
      continue;
    }
    if (seen.has(n.name.toLowerCase())) errors.push(`Two numbers are named ${n.name}.`);
    seen.add(n.name.toLowerCase());
    if (!(Number.isFinite(n.value) || (typeof n.value === 'string' && n.value.trim() && n.value.length <= MAX_FORMULA)))
      errors.push(`${n.name}: its value is a number or a formula.`);
    if (descriptionProblem(n.description)) errors.push(`${n.name}: ${descriptionProblem(n.description)}`);
  }
  if (errors.length) return errors;
  const { values, problems } = numberValues(doc);
  errors.push(...problems);
  for (const s of formulaSites(doc)) {
    const where = s.part ? `${s.part.name}: ${s.key}` : s.dimension ? `${s.feature.name}: dimension ${s.key}` : `${s.feature.name}: the ${s.key}`;
    if (s.part && (!s.path || !Number.isFinite(s.value))) {
      errors.push(`${where} has no numeric field for a formula.`);
      continue;
    }
    if (!s.part && !s.dimension && !FORMULA_FIELDS[s.feature.type]?.[s.key]) {
      errors.push(`${s.feature.name}: a ${s.feature.type} has no ${s.key} to work out from named numbers.`);
      continue;
    }
    if (s.dimension) {
      const c = s.feature.constraints.find((x) => x.id === s.key);
      if (!DIMENSIONS.includes(c.type) || c.driven) {
        errors.push(`${where}: only a driving dimension is worked out from named numbers.`);
        continue;
      }
    }
    if (typeof s.formula !== 'string' || !s.formula.trim() || s.formula.length > MAX_FORMULA) {
      errors.push(`${where}: a formula is text.`);
      continue;
    }
    let v;
    try {
      v = formulaValue(s.formula, (n) => (numberByName(doc, n) ? values.get(n) ?? NaN : undefined));
    } catch (e) {
      errors.push(`${where} = ${s.formula}: ${e.message}`);
      continue;
    }
    if (Number.isFinite(v) && (!agrees(s.value, v) || (s.key === 'joint.follows.ratio' && v === 0))) errors.push(`${where} is ${s.value}, but ${s.formula} gives ${fmt(v)}.`);
  }
  return errors;
}

/** The named numbers as get_state gives them: name, value, the formula it is worked out from, what uses it. */
export function numberRows(doc) {
  const { values } = numberValues(doc);
  return numbersOf(doc).map((n) => {
    const users = usersOfNumber(doc, n.name);
    return {
      name: n.name,
      value: values.has(n.name) ? +values.get(n.name).toFixed(6) : null,
      ...(typeof n.value === 'string' ? { formula: n.value } : {}),
      ...(n.description ? { description: n.description } : {}),
      used_by: users.map((u) => u.text),
    };
  });
}
