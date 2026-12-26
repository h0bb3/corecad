// Pure mechanism animation stepping for joints, linked followers (`follows`) and closed loops (`pin`).
// Playback is a display preview: every step produces a new posed document without mutating `base`,
// touching Undo, or triggering OpenCascade kernel rebuilds.
import { partById } from './parts.js';
import { clampValue, jointRange } from './joints.js';
import { loopsThrough, moveJoint } from './loops.js';

export const ANIM_SPEEDS = [0.5, 1, 2];
export const DEFAULT_SPEED = 1;
/** Base rate for unbounded revolute joints (90°/s -> 4 s per full turn at 1×). */
export const REVOLUTE_DEG_PER_SEC = 90;
/** Base rate for unbounded loop-driven slider joints (mm/s at 1×). */
export const SLIDER_MM_PER_SEC = 30;
/** Minimum full ping-pong cycle duration (min -> max -> min) in seconds at 1×. */
export const PINGPONG_MIN_PERIOD = 3.6;
/** Maximum frame delta (seconds) so tab hiccups never cause giant jumps. */
export const MAX_DT = 0.05;

const EPS = 1e-9;
const MOVE_EPS = 1e-6;
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

/** Whether part `id` has a joint that can move (not locked to a single value by limits). */
export function canAnimateJoint(doc, id) {
  const p = partById(doc, id);
  if (!p?.joint) return false;
  const r = jointRange(doc, id);
  if (r.min !== undefined && r.max !== undefined && r.max - r.min <= EPS) return false;
  return true;
}

/** Parts with animatable joints, optionally restricted to `scopeIds` (Set or array). */
export function animatableJoints(doc, scopeIds = null) {
  const allow = scopeIds ? (scopeIds instanceof Set ? scopeIds : new Set(scopeIds)) : null;
  return doc.parts.filter((p) => (!allow || allow.has(p.id)) && canAnimateJoint(doc, p.id));
}

/**
 * Picks the best driver joint among `candidateIds` (e.g. Crankshaft in the example engine, or the root
 * gear in a gear train): prefers a free root joint (`!follows`), unpinned (`!pin`), unbounded revolute,
 * then bounded revolute, then bounded slider, then unbounded slider, preserving document order on ties.
 */
export function defaultAnimateJoint(doc, candidateIds) {
  const candidates = animatableJoints(doc, candidateIds);
  if (!candidates.length) return null;
  const rank = (p) => {
    const r = jointRange(doc, p.id);
    const bounded = r.min !== undefined && r.max !== undefined;
    if (!p.joint.follows && !p.pin) {
      if (p.joint.type === 'revolute' && !bounded) return 0;
      if (p.joint.type === 'revolute') return 1;
      if (bounded) return 2;
      return 3;
    }
    return p.pin ? 5 : 4;
  };
  let best = candidates[0],
    bestRank = rank(best);
  for (let i = 1; i < candidates.length; i++) {
    const k = rank(candidates[i]);
    if (k < bestRank) {
      best = candidates[i];
      bestRank = k;
    }
  }
  return best.id;
}

function pingPongSpec(type, min, max, v0) {
  const span = max - min,
    mid = (min + max) / 2,
    amp = span / 2,
    clamped = clamp(v0, min, max),
    phase = Math.acos(clamp((mid - clamped) / amp, -1, 1)),
    nominal = type === 'revolute' ? REVOLUTE_DEG_PER_SEC : 40,
    period = Math.max(PINGPONG_MIN_PERIOD, span / nominal),
    omega = (2 * Math.PI) / period;
  return { mode: 'pingpong', min, max, mid, amp, phase, omega, rate: 0, dir: 1 };
}

/** Creates an animation preview state for part `partId` starting at its current document pose. */
export function createAnimation(doc, partId, speed = DEFAULT_SPEED) {
  if (!canAnimateJoint(doc, partId)) return null;
  const p = partById(doc, partId),
    j = p.joint,
    range = jointRange(doc, partId),
    v0 = j.value,
    inLoop = loopsThrough(doc, partId).length > 0;
  let spec;
  if (range.min !== undefined && range.max !== undefined) {
    spec = pingPongSpec(j.type, range.min, range.max, v0);
  } else if (j.type === 'revolute') {
    if (range.min === undefined && range.max === undefined) {
      spec = { mode: 'loop', min: undefined, max: undefined, mid: 0, amp: 0, phase: 0, omega: 0, rate: REVOLUTE_DEG_PER_SEC, dir: 1 };
    } else if (range.min !== undefined) {
      spec = pingPongSpec('revolute', range.min, Math.max(range.min + 90, v0), v0);
    } else {
      spec = pingPongSpec('revolute', Math.min(range.max - 90, v0), range.max, v0);
    }
  } else if (inLoop) {
    // Slider constrained by a closed kinematic loop (e.g. engine Piston): walk linearly and bounce at loop stops.
    const dir = range.max !== undefined && v0 >= range.max - MOVE_EPS ? -1 : 1;
    spec = { mode: 'sweep', min: range.min, max: range.max, mid: 0, amp: 0, phase: 0, omega: 0, rate: SLIDER_MM_PER_SEC, dir };
  } else {
    const lo = range.min !== undefined ? range.min : range.max !== undefined ? Math.min(range.max - 20, v0) : v0 - 20;
    const hi = range.max !== undefined ? range.max : range.min !== undefined ? Math.max(range.min + 20, v0) : v0 + 20;
    spec = pingPongSpec('slider', lo, hi, v0);
  }
  return {
    partId,
    type: j.type,
    base: doc,
    doc,
    value0: v0,
    value: v0,
    range,
    ...spec,
    speed: ANIM_SPEEDS.includes(speed) ? speed : DEFAULT_SPEED,
    playing: false,
    moved: false,
    stalls: 0,
    problem: null,
  };
}

/**
 * Advances `state` by `dtSeconds` (clamped to `MAX_DT`) and solves linked followers & closed loops.
 * Never mutates `state.base`. Returns `{ state, moved, stopped }` (`stopped: true` when jammed in both ways).
 */
export function stepAnimation(state, dtSeconds) {
  const dt = clamp(Number.isFinite(dtSeconds) ? dtSeconds : 0, 0, MAX_DT);
  if (dt <= 0) return { state, moved: false, stopped: false };
  let nextVal = state.value,
    nextPhase = state.phase,
    nextDir = state.dir;
  if (state.mode === 'loop') {
    nextVal = state.value + state.dir * state.rate * dt * state.speed;
  } else if (state.mode === 'pingpong') {
    nextPhase = state.phase + state.dir * state.omega * dt * state.speed;
    nextVal = state.mid - state.amp * Math.cos(nextPhase);
  } else {
    const raw = state.value + state.dir * state.rate * dt * state.speed;
    if (state.max !== undefined && raw >= state.max) {
      nextVal = state.max;
      nextDir = -1;
    } else if (state.min !== undefined && raw <= state.min) {
      nextVal = state.min;
      nextDir = 1;
    } else {
      nextVal = raw;
    }
  }
  nextVal = clampValue(state.range, nextVal);
  const r = moveJoint(state.doc, state.partId, nextVal);
  const actual = partById(r.doc, state.partId)?.joint?.value ?? state.value;
  const progressed = Math.abs(actual - state.value) > MOVE_EPS;
  const moved = state.moved || Math.abs(actual - state.value0) > MOVE_EPS;

  if (!r.problem) {
    return {
      state: { ...state, doc: r.doc, value: actual, phase: nextPhase, dir: nextDir, moved, stalls: 0, problem: null },
      moved: progressed,
      stopped: false,
    };
  }

  // Hit a closed-loop stop or limit: bounce cleanly in the opposite direction.
  let bounceDir = -state.dir,
    bouncePhase = state.phase;
  if (state.mode === 'pingpong' && state.amp > EPS) {
    bouncePhase = Math.acos(clamp((state.mid - actual) / state.amp, -1, 1));
    bounceDir = nextVal >= state.value ? -1 : 1;
  }
  const stalls = progressed ? 0 : state.stalls + 1;
  const stopped = stalls >= 2;
  return {
    state: {
      ...state,
      doc: r.doc,
      value: actual,
      phase: bouncePhase,
      dir: bounceDir,
      moved,
      stalls,
      playing: stopped ? false : state.playing,
      problem: stopped ? r.problem : null,
    },
    moved: progressed,
    stopped,
  };
}

/** Compact live value readout for `#jointbar`. */
export function formatAnimValue(type, value, mode = 'pingpong', range = null) {
  if (!Number.isFinite(value)) return '';
  if (type === 'revolute') {
    if (mode === 'loop') {
      const deg = ((Math.round(value) % 360) + 360) % 360;
      return `${deg}°`;
    }
    const span = range?.min !== undefined && range?.max !== undefined ? range.max - range.min : 90;
    const n = span < 10 ? +value.toFixed(1) : Math.round(value);
    return `${Object.is(n, -0) ? 0 : n}°`;
  }
  const span = range?.min !== undefined && range?.max !== undefined ? range.max - range.min : 20;
  const n = +(span < 5 ? value.toFixed(2) : value.toFixed(1));
  return `${Object.is(n, -0) ? 0 : n} mm`;
}
