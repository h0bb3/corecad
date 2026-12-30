import { createStore } from './store.js';
import { createViewport } from './view/viewport.js';
import * as VM from './view/camera-math.js';
import { createEditor } from './sketch/editor.js';
import { findRegions, profileRefFrom, regionAt, resolveProfile } from './sketch/profiles.js';
import { polygonOf, curvesOf, curvePoint } from './sketch/geom2d.js';
import { measure } from './sketch/measure.js';
import { DIMENSIONS } from './sketch/catalogue.js';
import { solveSketch } from './sketch/solver.js';
import {
  createDocument,
  makeFeature,
  addFeature,
  updateFeature,
  removeFeature,
  featureById,
  setBodyProps,
  dependents,
} from './doc/model.js';
import { validateFeature } from './doc/features.js';
import {
  partById,
  featuresOf,
  treeOrder,
  worldOf,
  makePart,
  addPart,
  updatePart,
  removePart,
  partDependents,
  setParent,
  copyPart,
  unlinkPart,
  sceneOf,
  contentOf,
  descendantsOf,
  ancestorsOf,
  setPartColor,
  paintFaces,
  appearanceOf,
  childrenOf,
  ungroup,
  containerOf,
} from './doc/parts.js';
import { PALETTE } from './api/colors.js';
import * as Mat from './core/mat.js';
import { gizmoArrows, hitArrow, alongAxis, drawArrows, gizmoRings, hitRing, ringAngle, ringTangent, drawRings } from './view/gizmo.js';
import { JOINT_INK, jointHandle, handleAt, takeHold, dragValue, drawJointAxis, drawJointHandle } from './view/joint-handle.js';
import { sizeOf, spansOf, between, total, boxOf } from './api/measure3d.js';
import { sidesOf } from './api/select.js';
import { dimensionsOf } from './api/dimensions.js';
import { pill, pillWidth, line as inkLine, inBox, INK, kindOf, between2, beside } from './view/annotate.js';
import { analyzeSection, checkSection, resolveSection, halfSpace, sectionText, sectionAxis, reachAlong, SECTION_PLANES } from './view/section.js';
import { DEFAULT_EXPLODE, clampExplode, canExplode, explodeOffsets, applyExplode } from './view/explode.js';
import {
  MIN_OVERHANG_ANGLE,
  MAX_OVERHANG_ANGLE,
  DEFAULT_OVERHANG_ANGLE,
  DEFAULT_OVERHANG_AXIS,
  OVERHANG_AXES,
  PRINT_DIRECTIONS,
  clampOverhangAngle,
  normalizeOverhangAxis,
  analyzeOverhangs,
  formatOverhangSummary,
  rankOrientations,
} from './view/overhang.js';
import {
  MIN_WALL_MM,
  MAX_WALL_MM,
  DEFAULT_WALL_MM,
  WALL_STEP_MM,
  WALL_PRESETS,
  CRITICAL_RATIO,
  clampWallMm,
  formatWallMm,
  classifyWallThickness,
  analyzeThickness,
  probeThicknessAt,
  formatThicknessSummary,
} from './view/thickness.js';
import {
  MIN_DRAFT_ANGLE,
  MAX_DRAFT_ANGLE,
  DRAFT_STEP,
  DRAFT_PRESETS,
  DRAFT_AXES,
  DEFAULT_DRAFT_ANGLE,
  DEFAULT_DRAFT_AXIS,
  PULL_DIRECTIONS,
  clampDraftAngle,
  normalizeDraftAxis,
  analyzeDraft,
  probeDraftAt,
  formatDraftDeg,
  formatDraftLimit,
  formatDraftShare,
} from './view/draft.js';
import { PRINTERS, MIN_BED, MAX_BED, AXES, validBedSize, parsePrintbedPref, serializePrintbedPref, printbedFor } from './view/printbed.js';
import { analyzeBalance } from './view/com.js';
import { billOfMaterials, bomCSV } from './doc/bom.js';
import { bomTable } from './view/bom.js';
import { canCheckInterference, formatInterferenceVolume, pairLabel, padFocusBox } from './view/interference.js';
import { CLEARANCE_PRESETS, DEFAULT_CLEARANCE_MM, MIN_CLEARANCE_MM, MAX_CLEARANCE_MM, clearanceFocusBox, clearanceText, validClearance } from './view/clearance.js';
import { lookAcross } from './view/clearance-line.js';
import { analyzeHoles, holeFocusBox, holeText, holesCSV, placeText, sizeText, typeText } from './view/holes.js';
import { keptOf } from './view/hole-line.js';
import { faceRefFrom, edgeRefFrom, frameOfSketch, resolveEdgeRef } from './doc/refs.js';
import { canonicalFrame, basePlane, toWorld, toLocal } from './core/plane.js';
import { parseNumber, formatNumber as fmt } from './core/num.js';
import { numberRows, numberByName, amountOf, nameProblem, withFormula, dropStale } from './doc/numbers.js';
import { keepConflict, conflicts, restore, projectBlob, readProject, filename, download } from './persist.js';
import { escapeHTML as esc, icon, tool, field, selectField, check, head } from './ui.js';
import { createCommands, READS } from './api/commands.js';
import { createBridge, activity } from './api/bridge.js';
import { parse as parseDoc, serialize as serializeDoc } from './doc/schema.js';
import { gzipText, gunzipText } from './core/pack.js';
import { createMirror, checkInput } from './api/mirror.js';
import { BUILD, published, freshReload } from './update.js';
import { isOldAddress } from './origin.js';
import { ARRIVED } from './move.js';
import { HAS_DARK, toggleTheme, shade } from './theme.js';
import { createDrawings } from './drawing/make.js';
import { drawingsOf, drawingById, scaleText, SHEETS, SCALES, FIELDS, FIELD_NAMES, CHARACTERISTIC_NAMES, viewAxes, axesOf, planeOf, sheetsOf, sheetOfView, viewName, alignmentOf, alignProblem } from './drawing/model.js';
import { MARGIN } from './drawing/layout.js';
import { clickables, thingAt } from './drawing/pick.js';
import { sheetToSVG } from './drawing/svg.js';
import { createSharePage } from './share/page.js';
import { createExplorer } from './share/explorer.js';
import { importOf, copyBeside } from './doc/library.js';
import { driveJoint, clampValue, axisInSpace, valueText, rangeText, moveProblem, jointRange, jointSet, followersOf } from './doc/joints.js';
import { moveJoint, closeLoops, pinGap, pinHolds, loopsThrough, loopOf } from './doc/loops.js';
import { ANIM_SPEEDS, DEFAULT_SPEED, canAnimateJoint, defaultAnimateJoint, createAnimation, stepAnimation, formatAnimValue } from './doc/animate.js';
import { notesOf, noteById, addNote, updateNote, removeNote, replyTo, setStatus, targetOf, whereNow, modelVersion, MAX_NOTE } from './doc/notes.js';
import {
  MATERIALS,
  MIN_DENSITY,
  MAX_DENSITY,
  parseMaterialPref,
  serializeMaterialPref,
  resolveMaterial,
  parseDensity,
  bodyBox,
  sumVolume,
  materialFor,
  massSummary,
  setPartMaterial,
  partVisibleBodies,
  combinedBox,
  sceneProperties,
  formatVolumeCm3,
  formatVolumeMm3,
  formatAreaCm2,
  formatAreaMm2,
  formatDimMm,
  formatMass,
  formatDensity,
  formatBox,
  formatCenter,
} from './doc/properties.js';
import { BUBBLE, excerpt, layoutBubbles, bubbleWidth, drawBubble } from './view/bubbles.js';

const $ = (s) => document.querySelector(s),
  id = (s) => document.getElementById(s),
  store = createStore();
// Shared folders and files (src/share/), kept by the store at vibedit.app.
// SHARE_LIVE: the store is deployed there (since 2026-11-29). Set it to false and shared folders are
// only there with ?store=<a store on this computer> (development, tests): a store elsewhere is never
// taken from the address, for this page would send it the tokens of the links it knows.
const SHARE_LIVE = true;
const SHARE_STORE = (() => {
  const asked = new URLSearchParams(location.search).get('store');
  if (asked && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(asked)) return asked;
  return SHARE_LIVE ? 'https://vibedit.app/CoreCAD/store' : null;
})();
const share = SHARE_STORE
  ? createSharePage({
      base: SHARE_STORE,
      page: location.origin + location.pathname,
      keySuffix: (new URLSearchParams(location.search).has('test') ? '.test' : '') + (SHARE_LIVE && SHARE_STORE.startsWith('https://vibedit.app/') ? '' : '.dev'),
      doc: () => store.state.doc,
    })
  : null;
let editor = null,
  agentBusy = false,
  sketchSession = null,
  draft = null,
  selectedFeature = null,
  replaneId = null,
  selection = [],
  lastBuild = null,
  toastTimer,
  previewTimer,
  fitNext = store.state.doc.features.length > 0, // the project this browser kept is seen whole when the page opens
  rolled = false,
  modal = null,
  modelPress = null,
  selectedPart = null, // the part new sketches go into, and whose actions the browser shows
  mover = null, // { id, base, doc, drag, hot }: a part being placed
  jointDrag = null, // a part moved on its joint by hand, until it is let go: { id, kind, doc, value, value0, ... }
  jointHot = null, // the part whose joint's handle the mouse is on
  seatJointTimer = 0, // a joint a watching page drags is let go when it says nothing more for a while
  pointed = null, // the face or edge the mouse last rested on (a pick, with `when`): what "this" means to a command
  mouse = null, // where the mouse is over the view, or null when it is elsewhere
  restTimer = 0,
  dimLabels = [], // the numbers drawn on the model in the last frame: [{ box, d }]
  drawnNumbers = [], // every value drawn in the last frame: [{ text, kind }]
  dimEdit = null, // { d, input, ok, busy, dirty, refused }: a number being typed over
  dimPending = 0, // how many numbers typed on the model are being tried: the page takes nothing else meanwhile
  selectedDim = null, // { feature, key }: the number that was clicked
  numbersFor = null, // the feature that was clicked in the history: its numbers are shown on the model
  hotDim = null, // { feature, key }: the number the mouse is on
  colouring = false, // the Colour panel is open
  selectedNote = null, // the note whose bubble or row was clicked: "this" to edit_note
  noting = false, // Note was pressed: the next click on the model says where the note goes
  noteBoxes = [], // the bubbles drawn in the last frame: [{ id, box }]
  notesSeen = { doc: null, build: null, rows: [] }, // notesNow(), for the document and build it was worked out for
  quietShown = false; // a change made from the view itself: the camera stays as it is
// Whether sizes are shown where the mouse rests is kept between visits. Dimensions is not: its numbers
// take the clicks that land on them, and a view that was left that way would be a surprise the next day.
const PREF = (name) => 'corecad.' + name + (new URLSearchParams(location.search).has('test') ? '.test' : '');
function pref(name, fallback) {
  try {
    const v = localStorage.getItem(PREF(name));
    return v === null ? fallback : v === '1';
  } catch {
    return fallback;
  }
}
function setPref(name, on) {
  try {
    localStorage.setItem(PREF(name), on ? '1' : '0');
  } catch {
    /* it is only remembered when it can be */
  }
}
function readMaterialPref() {
  try {
    return parseMaterialPref(localStorage.getItem(PREF('material')));
  } catch {
    return parseMaterialPref(null);
  }
}
let materialPref = readMaterialPref();
const currentMaterial = () => resolveMaterial(materialPref);
const materialLabel = (m) => m ? `${m.name} (${formatDensity(m.density)} g/cm³)` : 'Mixed materials';
function setMaterialPref(next) {
  materialPref = parseMaterialPref(next);
  try {
    localStorage.setItem(PREF('material'), serializeMaterialPref(materialPref));
  } catch {
    /* it is only remembered when it can be */
  }
  renderMetrics();
  renderFeatureActions();
  if (balance) setBalance(measureBalance());
  if (modal?.properties) refreshPropertiesModal();
}
/** The bubbles of resolved notes are shown in the view too (Notes, ✓ in the list). */
let notesResolved = pref('notesResolved', false),
  noteDraft = null, // what was typed in an open note when Show was pressed: { id, text, reply }
  notesProject = 0; // store.state.opened when the notes and the folded parts were last looked at: another means another project
let showPlanes = true;
let measureOn = pref('measure', true), // sizes where the mouse rests or clicks
  dimsOn = false; // every driving number of the selected part
// Looking inside. Neither is part of the model, and neither is kept: a tab that is opened shows the model whole.
let section = null, // the model cut open: { plane: 'XY' | 'XZ' | 'YZ', at, flip } (view/section.js)
  xray = false, // the solids drawn see-through
  sectionDrag = null, // the arrow on the cut, while it is dragged: { s0, at0, anchor, dir, sign }
  sectionPointer = null, // keep the range fixed under this pointer until release
  sectionMeasuredAt = -Infinity,
  sectionHot = false, // the mouse is on that arrow
  alone = null, // one part shown by itself (setAlone): { part, opened, known, camera, section }
  aloneChanged = false, // another part is alone, or none, since the picture was last made
  explode = null, // exploded view amount 0..100 (null when off; never in document, Undo or CAD exports)
  explodeMap = new Map(), // partId -> [dx, dy, dz] world translation for the current scene
  overhang = null, // 3D print overhang analysis: { angle: 30..70, axis: one of OVERHANG_AXES } or null
  overhangResult = null, // last analyzeOverhangs() result for the visible un-exploded scene
  orientations = null, // Best orientation, the list under Overhangs: rankOrientations() of the same solids, or null while closed
  rankedAt = 0, // when that was
  orientationHeld = null, // a row is pressed, with the 'pointer' or the 'key': the rows stay where they are until it is let go of
  thickness = null, // 3D print wall thickness analysis: { minMm: 0.4..5.0 } or null
  thicknessResult = null, // last analyzeThickness() result for the visible un-exploded scene
  thicknessHover = null, // local thickness readout under cursor while Thin walls is active, or null
  draftAngle = null, // draft angle analysis for moulds: { minAngle: 0.5..10, axis: '+Z'|'-Z'|'+Y'|'+X' } or null (`draft` is the feature being edited)
  draftAngleResult = null, // last analyzeDraft() result for the visible un-exploded scene
  draftHover = null, // local draft angle readout under cursor while Draft is active, or null
  interference = null, // interference inspection mode (null when off; never in document, Undo or CAD exports)
  interferenceSeq = 0, // monotonic run id so superseded async kernel replies are ignored
  clearance = null, // clearance analysis: { minMm, status, pairs, unchecked, solids, activeIndex, error } (null when off; never in document, Undo or CAD exports)
  clearanceSeq = 0, // as interferenceSeq
  holes = null, // the holes of the visible solids: { part, active, res } (null when off; never in document, Undo or CAD exports)
  balance = null, // center of mass and support of the assembled visible solids, or null when off
  printbed = null, // print bed shown: what printbedFor() says of the visible scene (null when off; never in document, Undo or CAD exports)
  printbedPref = loadPrintbedPref(), // the printer it is for, { id, custom: [x, y, z] }: remembered in this browser
  barCamera = null, // { before, after, detail? }: the camera from before the model, or a hole (detail), was framed under the bars of the checks (keepClearOfBars)
  barsShown = '', // which bars that was last decided for
  printbedCamera = null; // { before, after }: the camera from before the bed was framed, for Off when it has not been moved since
function loadPrintbedPref() {
  try {
    return parsePrintbedPref(localStorage.getItem(PREF('printbed')));
  } catch {
    return parsePrintbedPref(null);
  }
}
const REST_MS = 300; // how long the mouse must stay on something for it to be what the person points at
const collapsed = new Set(); // the parts whose history is folded away in the browser
/** The parts with something to fold away: a history, or what is in a group. */
const foldable = (doc) => doc.parts.filter((p) => featuresOf(doc, p.id).length || (p.group && childrenOf(doc, p.id).length));
/** Whether a part stands inside a linked import, where the project may not change it. */
const lockedImport = (doc, pid) => {
  const g = importOf(doc, pid);
  return !!g && g.id !== pid;
};
/** Hidden parts and built bodies that this project may show (not inside a linked import). */
const hiddenIn = (doc, bodies = store.state.build?.bodies ?? []) => ({
  parts: doc.parts.filter((p) => p.hidden && !lockedImport(doc, p.id)),
  bodies: bodies.filter((b) => doc.bodies[b.id]?.hidden && !lockedImport(doc, b.part)),
});
const hiddenNoun = ({ parts, bodies }) =>
  parts.length && bodies.length ? 'parts and bodies' : parts.length ? 'parts' : 'bodies';
const PRIMITIVES = ['box', 'cylinder', 'sphere'];
/** The features that have a dialog in the page. The others (revolve) are made by command and changed by their numbers. */
const DIALOGS = ['extrude', 'hole', 'fillet', 'chamfer', 'box', 'cylinder', 'sphere', 'combine'];
const pickFilter = () =>
  ['hole', 'combine'].includes(draft?.feature.type)
    ? 'face'
    : ['fillet', 'chamfer'].includes(draft?.feature.type)
    ? 'edge'
    : 'all';
const constraintNames = {
  coincident: ['●', 'Coincident'],
  pointOnLine: ['•', 'On line'],
  pointOnCircle: ['•', 'On circle'],
  horizontal: ['H', 'Horizontal'],
  vertical: ['V', 'Vertical'],
  parallel: ['∥', 'Parallel'],
  perpendicular: ['⊥', 'Perpendicular'],
  tangent: ['T', 'Tangent'],
  equal: ['=', 'Equal'],
  concentric: ['◎', 'Concentric'],
  midpoint: ['M', 'Midpoint'],
  fix: ['▣', 'Fix'],
};
/** Sets an element's content only when it changes: a control that is replaced between the press and
 *  the release of a click (a build finishing just then) would lose that click. */
const htmlNow = new Map();
function setHTML(key, html) {
  if (htmlNow.get(key) === html) return;
  htmlNow.set(key, html);
  const list = key === 'browser-actions' ? id('browser-content') : null,
    outer = list?.parentElement,
    top = list?.scrollTop,
    outerTop = outer?.scrollTop;
  outer?.querySelector(':scope > .browser-room')?.remove();
  const tool = key === 'tools' && id(key).contains(document.activeElement) &&
    document.activeElement.matches(':focus-visible') && document.activeElement.dataset.action;
  id(key).innerHTML = html;
  if (tool) $(`#tools [data-action="${CSS.escape(tool)}"]`)?.focus();
  // The actions under the list are lower now. When .browser or the list was scrolled down, clamping
  // scrollTop would shift rows under the mouse (the second click of a double-click would land on the
  // row above): temporary room at the end holds scrollTop steady until the user scrolls back up.
  if (outer && html && outerTop > 0) {
    outer.scrollTop = outerTop;
    if (outer.scrollTop < outerTop) {
      const room = document.createElement('div');
      room.className = 'browser-room';
      room.style.flex = 'none';
      room.style.height = outerTop - outer.scrollTop + 'px';
      outer.append(room);
      outer.scrollTop = outerTop;
      if (outer.scrollTop < outerTop) {
        room.style.height = room.offsetHeight + (outerTop - outer.scrollTop) + 'px';
        outer.scrollTop = outerTop;
      }
    }
  }
  if (list) {
    list.scrollTop = top;
    if (list.scrollTop < top) {
      let room = list.querySelector('.list-room');
      if (!room) {
        room = document.createElement('div');
        room.className = 'list-room';
        list.append(room);
      }
      room.style.height = room.offsetHeight + (top - list.scrollTop) + 'px';
      list.scrollTop = top;
    }
  }
}
$('.browser').addEventListener('scroll', (e) => {
  const outer = e.currentTarget,
    room = outer.querySelector(':scope > .browser-room');
  if (!room) return;
  const excess = outer.scrollHeight - outer.clientHeight - outer.scrollTop;
  if (excess <= 0) return;
  const next = room.offsetHeight - excess;
  if (next <= 0) room.remove();
  else room.style.height = next + 'px';
});
window.addEventListener('resize', () => {
  $('.browser')?.querySelector(':scope > .browser-room')?.remove();
  if (interference) renderInterferenceBar();
  if (clearance) renderClearanceBar();
  if (holes) renderHolesBar();
});
function toast(message) {
  id('toast').textContent = message;
  id('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (id('toast').hidden = true), 7000);
}
/** A phone or a low window, where what lies over the model hides it (the same limits as in style.css). */
const smallView = matchMedia('(max-width: 760px), (max-height: 520px)');
/** What a check says when it is turned on: `short` where the model needs the room. */
const hint = (long, short) => toast(smallView.matches ? short : long);
let handCamera = null; // the camera as a hand last left it
let noHeadset = false; // wait for the browser to answer before saying so, even if Help is already open
const view = createViewport(id('viewport'), {
  // the view cube stands beside and over these, never under them (view/viewcube.js)
  over: () => [...id('viewport').querySelectorAll(':scope > :is(.viewbar, .sectionbar, .context-note, .panel, .example-note, .agent-line, .view-help, .sketch-numbers, .toast), :scope > .welcome > *, :scope > .welcome > .agent-only > *')],
  // turned, moved or zoomed by hand, the view cube included: the camera a phone's sheet leaves alone (keepClearOfPanel)
  camera: () => (handCamera = view.view),
  // a finger is the mouse in a sketch, while moving a part, and on a handle; elsewhere it turns the model
  touchDraws: (p) => !!(editor || mover || overJoint(p) || overSectionArrow(p)),
  down: (p, e) => {
    if (editor) editor.down(p, e);
    else if (mover) moveDown(p, e);
    else if (!grabJoint(p, e) && !grabSection(p, e)) modelPress = p;
  },
  move: (p, e) => {
    if (editor) editor.move(p, e);
    else if (mover) moveDrag(p, e);
    else {
      if (jointDrag) {
        clearSurfaceHover();
        dragJoint(p, e);
        return;
      }
      if (sectionDrag) {
        clearSurfaceHover();
        dragSection(p, e);
        return;
      }
      const onJoint = overJoint(p);
      if ((onJoint?.part ?? null) !== jointHot) {
        jointHot = onJoint?.part ?? null;
        view.dirty();
      }
      if (onJoint) {
        clearSurfaceHover();
        view.canvas.style.cursor = 'grab';
        return;
      }
      const onArrow = overSectionArrow(p);
      if (onArrow !== sectionHot) {
        sectionHot = onArrow;
        view.dirty();
      }
      if (!draft && !onArrow && noteAt(p)) {
        // a bubble is clicked to open its note, not what lies under it
        clearSurfaceHover();
        if (view.canvas.style.cursor !== 'pointer') view.canvas.style.cursor = 'pointer';
        view.hover(null);
        return;
      }
      // A number on the model is clicked, not what lies under it; the arrow on a cut is taken hold of.
      const label = draft || onArrow ? null : labelAt(p),
        hit = label || onArrow ? null : view.pick(...p, pickFilter(), e.altKey),
        cursor = onArrow ? 'grab' : label ? (label.d.edit ? 'pointer' : 'default') : '',
        hot = label ? { feature: label.d.feature, key: label.d.key } : null;
      if (view.canvas.style.cursor !== cursor) view.canvas.style.cursor = cursor;
      if (hot?.feature !== hotDim?.feature || hot?.key !== hotDim?.key) {
        hotDim = hot; // its line is drawn heavier and it says what it is
        view.dirty();
      }
      view.hover(hit);
      updateSurfaceHover(label || onArrow ? null : p, hit, e.altKey);
      // What the mouse comes to rest on is what the person points at; what it only passes over
      // on its way out of the view is not.
      mouse = p;
      clearTimeout(restTimer);
      if (!draft)
        restTimer = setTimeout(() => {
          // Picked again now, not as it was when the mouse stopped: the model may have been rebuilt since.
          const now = mouse && !draft && !mover && !editor ? view.pick(...mouse, pickFilter()) : null;
          if (now) point(now);
        }, REST_MS);
    }
  },
  leave: () => {
    mouse = null;
    clearTimeout(restTimer);
    clearSurfaceHover();
    // With an MCP client connected the thing pointed at stays marked; otherwise nothing is left lit.
    if (!editor && !mover && !draft) view.hover(bridgeOn() ? stillThere(pointed) : null);
  },
  up: (p, e) => {
    if (editor) editor.up();
    else if (mover) moveUp();
    else if (jointDrag) dropJoint();
    else if (sectionDrag) dropSection();
    else if (modelPress && Math.hypot(p[0] - modelPress[0], p[1] - modelPress[1]) < 5)
      modelClick(p, e);
    modelPress = null;
  },
  double: (p, e) => editor?.double(p, e),
  cancel: () => {
    dropSection();
    if (jointDrag) return cancelJoint();
    return editor ? editor.cancel() : mover && moveUp();
  },
  // a sketch, a drawing or a headset took the view from under the pointer: what it dragged is called off
  taken: () => {
    modelPress = null;
    dropSection();
    if (jointDrag?.kind === 'ring' || jointDrag?.kind === 'arrow') cancelJoint();
    else if (mover) moveUp();
    else if (editor && openSheet) editor.cancel();
  },
  error: toast,
  errorBox: id('view-error'),
  ready: () => {
    window.corecadReady = true;
    view.xr.mode().then((mode) => {
      id('xr').hidden = !mode; // only where there is a headset to show it in
      noHeadset = !mode;
      if (id('xr-help')) id('xr-help').hidden = !noHeadset;
    });
  },
  // a headset on this page: its hands point, choose and cut as a second seat does
  xrPoint: (cam) => seat.point(cam),
  xrClick: (cam, e) => seat.click(cam, e),
  xrSection: (s) => seat.section(s),
  // B or Y, or a switch of the plate under the model: what the same button of the view's bar does
  xrButton: (name) => {
    if (name === 'xray') return seat.xray();
    if (!['dimensions', 'measure', 'joints'].includes(name)) return;
    actions[name]();
    seatDone();
  },
  xrJoint: (part, value, done) => seat.joint(part, value, done),
  xrEnded: () => {
    id('xr').classList.remove('active');
    view.dirty();
  },
});
view.overlay((ctx) => {
  // A sketch or a saved camera can also change the projection.
  const projection = id('projection');
  if (projection.ariaPressed !== String(view.view.ortho)) {
    projection.ariaPressed = String(view.view.ortho);
    projection.textContent = view.view.ortho ? 'Ortho' : 'Perspective';
    projection.ariaLabel = view.view.ortho ? 'Orthographic projection' : 'Perspective projection';
  }
  checkMeasureNote();
  if (mirror.viewers.size) mirror.set('joints', jointsForSeat());
  if (view.xr.active) view.xr.joints(jointsShown()); // their handles in the room
  if (editor) editor.draw(ctx);
  else {
    drawProfiles(ctx);
    ctx.rec = []; // the numbers, as they are in space: for a headset and for a page that watches (api/mirror.js)
    drawNumbers(ctx);
    const rec = ctx.rec;
    delete ctx.rec;
    mirror.set('labels', rec);
    if (view.xr.active) view.labels(rec);
    if (mover) drawGizmo(ctx);
    else {
      if (!draft && bridgeOn()) drawPointed(ctx);
      drawSectionArrow(ctx);
      drawJoint(ctx);
      drawPins(ctx);
    }
    drawNotes(ctx);
  }
});
// ------------------------------------------------------------------ a second seat
// Somebody who looks at the model from somewhere else than this screen and points at it: a headset on
// this page (view/xr.js), or another page that watches this tab through the relay (view.html,
// api/mirror.js). It points, chooses, cuts the model open, sees through it and moves parts on their
// joints; it does not model. What it points at is picked here, with its camera, exactly as under the
// mouse: "this" is the same. Joints it drags with handles of its own (view/joint-handle.js).
let seatCam = null, // the camera of the seat whose click is being dealt with
  seatRest = 0;
/** After a seat did something: what is drawn over the model is made again now. A hidden tab, and a page
 *  in a headset, have no next frame of the screen to wait for. */
const seatDone = () => (view.xr.active || document.hidden ? view.redraw() : view.dirty());
const seat = {
  point(cam) {
    clearTimeout(seatRest);
    if (editor || draft || mover || modal) return;
    if (!cam) {
      view.hover(bridgeOn() ? stillThere(pointed) : null);
      return seatDone();
    }
    view.hover(view.pick(...cam.p, pickFilter(), false, cam));
    // what it comes to rest on is what is pointed at, as with the mouse
    seatRest = setTimeout(() => {
      const now = !draft && !mover && !editor ? view.pick(...cam.p, pickFilter(), false, cam) : null;
      if (now) point(now);
      seatDone();
    }, REST_MS);
    seatDone();
  },
  click(cam, e) {
    if (editor || draft || mover || modal || replaneId) return;
    seatCam = cam;
    try {
      modelClick(cam.p, { shiftKey: !!e?.shiftKey, altKey: false });
    } finally {
      seatCam = null;
    }
    seatDone();
  },
  section(s) {
    if (editor || draft || mover) return;
    setSection(s);
    seatDone();
  },
  xray(on) {
    if (editor || draft || mover) return;
    setXray(on ?? !xray);
    seatDone();
  },
  /** A part moved on its joint, to `value`; `done`: let go (one undo step, as by hand here). */
  joint(part, value, done) {
    if (editor || draft || mover || modal || openSheet) return;
    const p = partById(store.state.doc, part);
    if (!p?.joint || (jointDrag && (jointDrag.kind !== 'seat' || jointDrag.id !== part))) return; // a joint in hand here goes first
    if (anim) stopAnimation(false);
    if (!jointDrag) jointDrag = { id: part, kind: 'seat', base: store.state.doc, doc: store.state.doc, value: p.joint.value, value0: p.joint.value };
    clearTimeout(seatJointTimer);
    jointTo(value);
    if (done) dropJoint();
    else seatJointTimer = setTimeout(dropJoint, 5000); // the page went away mid-drag: where it got to is kept
    seatDone();
  },
};
/** The joints, as a watching page draws their handles: every one, and whether this tab shows it. */
function jointsForSeat() {
  const d = viewDoc(),
    here = new Set(jointsShown(d).map((j) => j.part)),
    r = (v) => v.map((x) => +x.toFixed(4));
  return jointsShown(d, true).map((j) => ({ ...j, at: r(j.at), along: r(j.along), value: +j.value.toFixed(4), own: j.part === selectedPart, shown: here.has(j.part) }));
}
/** What a page that watches this tab sent. */
function seatInput(from, data) {
  const d = checkInput(data);
  if (!d) return;
  if (d.kind === 'point') seat.point(d.cam);
  else if (d.kind === 'click') seat.click(d.cam, { shiftKey: d.shift });
  else if (d.kind === 'section') seat.section(d.section);
  else if (d.kind === 'xray') seat.xray(d.on);
  else if (d.kind === 'joint') seat.joint(d.part, d.value, d.done);
}
// ------------------------------------------------------------------ numbers on the model
const mm = (v) => fmt(v, Math.abs(v) >= 100 ? 1 : 2);
/** A pick as the measuring functions take it: the body as it is shown, and the clicked point in space. */
function asPick(hit) {
  const b = pickedBody(hit);
  return { body: b, kind: hit.type, index: hit.face ?? hit.edge, point: b.matrix ? Mat.point(b.matrix, hit.point) : hit.point };
}
/** A pick using the body's true assembled matrix (never Explode display shift), for real distances and document writes. */
function asTruePick(hit) {
  const b = pickedBody(hit),
    m = trueMatrix(b);
  return { body: trueBody(b), kind: hit.type, index: hit.face ?? hit.edge, point: Mat.point(m, hit.point) };
}
/** The numbers that drive the model and are to be seen: with Dimensions on, all of the selected part and
 *  its tools (of every part, when none is selected); otherwise those of the feature clicked in the history. */
function shownDimensions() {
  if (draft || mover || editor) return [];
  const d = store.state.doc,
    results = store.state.build?.features ?? [],
    built = (f) => ['ok', 'warning'].includes(results.find((r) => r.id === f.id)?.status);
  let features = [];
  if (dimsOn) {
    const used = usedParts(),
      own = partById(d, selectedPart),
      hidden = (pid) => outOfSight(d, pid),
      scope = new Set(
        own ? [own.id, ...descendantsOf(d, own.id).filter((x) => own.group || used.has(x))] : d.parts.filter((p) => !hidden(p.id)).map((p) => p.id)
      );
    features = d.features.filter((f) => scope.has(f.part) && !aside(f.part));
  } else if (numbersFor === selectedFeature) {
    // Only a feature the person clicked in the history: one that was just made is selected too, and its
    // numbers would lie over the very geometry that is clicked next.
    const f = featureById(d, selectedFeature);
    if (f && !aside(f.part)) features = ['extrude', 'revolve'].includes(f.type) ? [featureById(d, f.sketch), f].filter(Boolean) : [f];
  }
  return features.filter(built).flatMap((f) => {
    const sketch = f.type === 'sketch' ? f : ['extrude', 'revolve'].includes(f.type) ? featureById(d, f.sketch) : null;
    return dimensionsOf(f, { frame: sketch ? sketchFrame(sketch) : null, matrix: explodeMatrix(f.part, placementOf(f.part)), sketch });
  });
}
const labelAt = (p) => dimLabels.findLast((l) => inBox(l.box, p)) ?? null;
function drawNumbers(ctx) {
  dimLabels = [];
  drawnNumbers = [];
  if (draft || mover) return;
  // Lines first; the values are collected and drawn last, on top, moved off each other where they would overlap.
  const S = (p) => view.project(p),
    driving = [],
    measured = [],
    overall = [];
  const is = (which, d) => which?.feature === d.feature && which.key === d.key;
  // The lengths that numbers which drive the model stand for, as [from, to]: a measured number that says the same
  // (as long, along the same line or about the same middle) is left out. With Dimensions on, the 60 measured on a
  // chosen face stood beside the 60 that can be typed over, and looked like it (t1515).
  const driven = [],
    same = (a, b, part) =>
      driven.some(([p, q, of]) => {
        if (of !== part) return false; // another part's 40 is not this one's, however alike
        const u = VM.sub(b, a),
          v = VM.sub(q, p),
          lu = VM.len(u),
          lv = VM.len(v),
          near = 1e-6 * Math.max(1, lu);
        return lu > 1e-9 && Math.abs(lu - lv) <= near && (Math.abs(VM.dot(u, v)) >= lu * lv * (1 - 1e-9) || VM.len(VM.sub(VM.add(a, b), VM.add(p, q))) <= 2 * near);
      });
  for (const d of shownDimensions()) {
    if (d.edit && d.unit !== '°' && d.line.length >= 2)
      driven.push([...(d.line.length === 4 ? [d.line[1], d.line[2]] : [d.line[0], d.line[1]]), featureById(viewDoc(), d.feature)?.part]);
    const picked = is(selectedDim, d),
      hot = is(hotDim, d),
      style = d.edit ? INK.driving : INK.reference,
      pts = d.line.map(S);
    // The line a number is the length of; heavier, and named, for the one the mouse is on or that was clicked.
    inkLine(ctx, pts, picked || hot ? INK.measure : style, { ticks: pts.length === 4 ? [1, 2] : [0, 1], width: picked || hot ? 2.2 : 0.9 });
    driving.push({
      text: d.text,
      at: S(d.at),
      style: picked ? INK.chosen : style,
      d,
      caption: hot || picked ? `${d.what} · ${featureById(store.state.doc, d.feature)?.name ?? ''}` : '',
    });
  }
  if (dimsOn) drawOverall(ctx, overall);
  if (measureOn) drawMeasured(ctx, measured, same);
  /** What the surface pointed at measures, over the point, inside the picture. */
  const surfaceLabel = (world, text, style, kindOverride) => {
    const s = view.project(world),
      w = pillWidth(ctx, text),
      x = Math.max(w / 2 + 8, Math.min(view.vp.w - w / 2 - 8, s[0])),
      note = id('context-note'), // what a tap says of the face stands in the same place: under it then
      words = note.textContent ? note.getBoundingClientRect() : null,
      top = view.canvas.getBoundingClientRect();
    let y = Math.max(24, Math.min(view.vp.h - 24, s[1] - 24));
    if (words && x - w / 2 < words.right - top.left && x + w / 2 > words.left - top.left && y + 12 > words.top - top.top && y - 12 < words.bottom - top.top)
      y = Math.min(view.vp.h - 24, words.bottom - top.top + 14);
    measured.unshift({ text, at: [x, y], style, kindOverride });
  };
  if (thickness && thicknessHover && !editor) {
    const { mm: wall, tier, world } = thicknessHover,
      [says, style] = { critical: [' · critical', INK.critical], warning: [' · thin', INK.warning] }[tier] ?? ['', INK.measure];
    surfaceLabel(world, `Wall ${formatWallMm(wall)}${says}`, style, 'thickness');
  }
  if (draftAngle && draftHover && !editor) {
    const { deg, tier, world } = draftHover,
      [says, style] = { undercut: [' · undercut', INK.critical], insufficient: [' · steep', INK.warning], neutral: [' · flat', INK.reference] }[tier] ?? ['', INK.measure];
    surfaceLabel(world, `Draft ${formatDraftDeg(deg, draftAngle.minAngle)}${says}`, style, 'draft');
  }
  const placed = [],
    clash = (box) => placed.some((o) => box.x < o.x + o.w + 2 && o.x < box.x + box.w + 2 && box.y < o.y + o.h + 2 && o.y < box.y + box.h + 2);
  for (const l of [...measured, ...driving, ...overall]) {
    const w = pillWidth(ctx, l.text);
    let y = l.at[1];
    for (const dy of [0, 21, -21, 42, -42, 63, -63, 84]) {
      y = l.at[1] + dy;
      if (!clash({ x: l.at[0] - w / 2, y: y - 9, w, h: 18 })) break;
    }
    if (y !== l.at[1]) inkLine(ctx, [l.at, [l.at[0], y]], l.style === INK.chosen ? INK.driving : l.style, { width: 0.5 });
    const box = pill(ctx, l.text, l.at[0], y, l.style);
    if (l.at.w) ctx.rec?.push({ text: l.text, at: l.at.w, kind: kindOf(l.style) });
    placed.push(box);
    if (l.caption) {
      placed.push(pill(ctx, l.caption, l.at[0], y + 20, INK.reference));
      drawnNumbers.push({ text: l.caption, kind: 'caption' });
    }
    drawnNumbers.push({ text: l.text, kind: l.kindOverride ?? Object.keys(INK).find((k) => INK[k] === l.style) });
    if (l.d) dimLabels.push({ box, d: l.d });
  }
  followDimEdit();
}
/** The overall size of the selected part (of everything, when none is): three lines along the box round it. */
function drawOverall(ctx, labels) {
  const d = store.state.doc,
    own = partById(d, selectedPart),
    scope = own ? new Set([own.id, ...descendantsOf(d, own.id)]) : null,
    trueBox = boxOf(shownScene(store.state.build?.bodies ?? [], d).filter((b) => !scope || scope.has(b.part))),
    box = boxOf(sceneFor(store.state.build?.bodies).filter((b) => !scope || scope.has(b.part)));
  if (!trueBox || !box) return;
  const [lo, hi] = box,
    [tLo, tHi] = trueBox,
    S = (p) => view.project(p),
    c = S([0, 1, 2].map((i) => (lo[i] + hi[i]) / 2));
  for (let axis = 0; axis < 3; axis++) {
    const size = tHi[axis] - tLo[axis],
      [j, k] = [0, 1, 2].filter((i) => i !== axis);
    if (size < 1e-6) continue;
    // Of the four edges of the box along this axis: the highest on the screen for X and Y, the rightmost
    // for Z. The numbers that drive a part are mostly low and in front, where its sketches lie.
    let best = null;
    for (const vj of [lo[j], hi[j]])
      for (const vk of [lo[k], hi[k]]) {
        const a = [0, 0, 0],
          b = [0, 0, 0];
        a[axis] = lo[axis];
        b[axis] = hi[axis];
        a[j] = b[j] = vj;
        a[k] = b[k] = vk;
        const sa = S(a),
          sb = S(b),
          score = axis === 2 ? sa[0] + sb[0] : -(sa[1] + sb[1]);
        if (!best || score > best.score) best = { sa, sb, score };
      }
    const { sa, sb } = best,
      l = Math.hypot(sb[0] - sa[0], sb[1] - sa[1]);
    if (l < 26) continue; // seen end-on
    // Set off from the box, away from its middle.
    const mid = [(sa[0] + sb[0]) / 2, (sa[1] + sb[1]) / 2];
    let nx = -(sb[1] - sa[1]) / l,
      ny = (sb[0] - sa[0]) / l;
    if ((mid[0] - c[0]) * nx + (mid[1] - c[1]) * ny < 0) {
      nx = -nx;
      ny = -ny;
    }
    const off = (p, o) => [p[0] + nx * o, p[1] + ny * o];
    inkLine(ctx, [sa, off(sa, 29)], INK.reference, { width: 0.6 });
    inkLine(ctx, [sb, off(sb, 29)], INK.reference, { width: 0.6 });
    inkLine(ctx, [off(sa, 24), off(sb, 24)], INK.reference, { ticks: [0, 1] });
    labels.push({ text: `${'XYZ'[axis]} ${mm(size)}`, at: beside(between2(sa, sb), nx * 24, ny * 24), style: INK.reference });
    ctx.rec?.push({ line: [sa.w, sb.w], kind: 'reference', width: 0.9, dash: [] });
  }
}
/** How big what was clicked is, how far apart two clicked things are, and how big what the mouse rests on is.
 *  A size is drawn where it is: each number along the edge or the side it is the length of. */
function drawMeasured(ctx, labels, said = () => false) {
  const S = (p) => view.project(p),
    cam = VM.basis(view.view),
    sel = selection.filter(stillThere).map(asPick);
  /** The numbers of one thing, along its own edges; as one label at `at` when none of them can be seen as a line. */
  const sized = (p, style, at) => {
    let drawn = 0;
    for (const span of spansOf(p.body, p.kind, p.index, cam)) {
      if (said(span.a, span.b, p.body.part)) {
        drawn++; // a number that drives the model says it, where it can be changed
        continue;
      }
      const a = S(span.a),
        b = S(span.b);
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 14) continue; // seen end-on
      inkLine(ctx, [a, b], style, { width: 1.8, ticks: [0, 1] });
      labels.push({ text: span.text, at: between2(a, b), style });
      drawn++;
    }
    if (!drawn) labels.push({ text: sizeOf(p.body, p.kind, p.index).text, at, style });
  };
  if (sel.length === 2) {
    const selTrue = selection.filter(stillThere).map(asTruePick),
      m = between(selTrue[0], selTrue[1]),
      real = m.from && m.distance > 1e-7,
      off0 = explodeShift(sel[0].body.part),
      off1 = explodeShift(sel[1].body.part),
      pA = real ? (off0 ? VM.add(m.from, off0) : m.from) : sel[0].point,
      pB = real ? (off1 ? VM.add(m.to, off1) : m.to) : sel[1].point,
      split = (!!off0 || !!off1) && (!off0 || !off1 || Math.hypot(off0[0] - off1[0], off0[1] - off1[1], off0[2] - off1[2]) > 1e-6),
      a = S(pA),
      b = S(pB);
    inkLine(ctx, [a, b], INK.measure, real && !split ? { width: 1.6, ticks: [0, 1] } : { width: 1, dash: [4, 3] });
    labels.push({ text: m.text, at: between2(a, b), style: INK.measure });
    for (const p of sel) {
      const s = S(p.point);
      labels.push({ text: sizeOf(p.body, p.kind, p.index).text, at: beside(s, 0, -20), style: INK.measure });
    }
  } else if (sel.length === 1) {
    const s = S(sel[0].point);
    sized(sel[0], INK.measure, beside(s, 0, -20));
  }
  const at = stillThere(pointed),
    same = (h) => h.body === at.body && h.type === at.type && (h.face ?? h.edge) === (at.face ?? at.edge);
  if (at && (mouse || bridgeOn()) && !selection.some(same)) {
    const p = asPick(at),
      s = S(p.point);
    sized(p, INK.pointed, beside(s, 0, -22));
  }
}
/** Said of one face or edge that is chosen: where its sizes are changed (the Dimensions button of the view bar). */
const SIZES_IN = 'Dimensions changes sizes.';
/** What the line under the view bar says about the selection: its size, or what lies between two. */
function selectionNote() {
  const sel = selection.filter(stillThere).map(asTruePick);
  if (!sel.length) return '';
  if (sel.length === 1) {
    const p = sel[0],
      size = sizeOf(p.body, p.kind, p.index).text;
    // The sizes drawn on what is chosen look like fields, and a tap on one only chose the edge under it: the note says
    // where a size is changed, until Dimensions is on. A linked copy has no numbers of its own to change.
    const sizes = !dimsOn && !p.body.instance;
    // A finger has no Shift: the button in the note (showSelectionNote) is its way to the second thing.
    if (measureNote) return `${p.kind === 'edge' ? 'Edge · ' : p.body.mesh.faces[p.index].plane ? 'Flat face · ' : ''}${size}` + (measureNote.on ? ' · Tap another face or edge.' : sizes ? ` · ${SIZES_IN}` : '');
    return p.kind === 'edge'
      ? `Edge · ${size} · Shift-click more edges, then Fillet or Chamfer; a second one gives the distance between them.${sizes ? ' ' + SIZES_IN : ''}`
      : p.body.mesh.faces[p.index].plane
      ? `Flat face · ${size} · Sketch or Hole to continue; Shift-click another face or edge to measure between them.${sizes ? ' ' + SIZES_IN : ''}`
      : `${size} · Shift-click another face or edge to measure between them.${sizes ? ' ' + SIZES_IN : ''}`;
  }
  if (sel.length === 2) {
    const m = between(sel[0], sel[1]);
    return `Between them: ${m.text} (${m.what})` + (m.delta ? ` · ΔX ${mm(Math.abs(m.delta[0]))}  ΔY ${mm(Math.abs(m.delta[1]))}  ΔZ ${mm(Math.abs(m.delta[2]))}` : '');
  }
  return total(sel).text;
}
/** Whether the page was last touched with a finger, rather than clicked with a mouse or a pen. */
let byFinger = false;
document.addEventListener('pointerdown', (e) => (byFinger = e.pointerType === 'touch'), true);
/** The button in the note on what one tap chose: { selection, button, on }. `on`: the next tap adds to it. */
let measureNote = null;
/** Writes the note on the selection; after a tap on one thing, with the button that lets the next tap choose the
 *  second. on: that was asked for; button: there is one (it stays when the mouse presses it). */
function showSelectionNote(on = false, withButton = byFinger) {
  const note = id('context-note'),
    focused = !!measureNote && document.activeElement === measureNote.button;
  measureNote = null;
  if (withButton && selection.filter(stillThere).length === 1) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.action = 'measure-to';
    button.textContent = on ? 'Cancel' : 'Measure to another';
    measureNote = { selection, button, on };
  }
  note.textContent = selectionNote();
  if (measureNote) {
    note.append(measureNote.button);
    if (focused) measureNote.button.focus();
  }
  selectionSaid = note.textContent;
}
/** What the note last said of the selection. After the model is built again the note is written again, or taken away
 *  when what was chosen is no longer there: it kept the old size of a face after the part was changed (t1515). */
let selectionSaid = '';
function freshSelectionNote() {
  const note = id('context-note');
  if (!selectionSaid || note.textContent !== selectionSaid) return;
  if (selection.some(stillThere)) {
    if (note.textContent !== selectionNote() + (measureNote?.button.isConnected ? measureNote.button.textContent : '')) showSelectionNote(!!measureNote?.on, !!measureNote);
    return;
  }
  measureNote = null;
  note.textContent = selectionSaid = '';
}
/** The button goes with what it is about: when that is no longer chosen or there, or the note says something else. */
function checkMeasureNote() {
  if (!measureNote) return;
  const shown = measureNote.button.isConnected;
  if (shown && measureNote.selection === selection && selection.some(stillThere)) return;
  measureNote = null;
  if (shown) id('context-note').textContent = '';
}
/** A number on the model was clicked: it is the chosen one, and if it drives the model it can be typed over. */
function editDimension({ box, d }) {
  closeDimEdit();
  selectedDim = { feature: d.feature, key: d.key };
  view.dirty();
  if (!d.edit) {
    toast('This number is measured: it follows the model.');
    return;
  }
  const input = document.createElement('input');
  input.className = 'dim-input';
  input.id = 'dim-input';
  input.value = d.formula ?? fmt(d.value, 6);
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.title = `The ${d.what}, in ${d.unit === '°' ? 'degrees' : 'millimetres'}. Type a value or arithmetic, or a formula of the project's named numbers (wall * 2): Enter applies it, Esc leaves it.`;
  input.style.left = box.x + box.w / 2 + 'px';
  input.style.top = box.y + box.h / 2 + 'px';
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') applyDimEdit();
    else if (e.key === 'Escape') {
      closeDimEdit();
      view.canvas.focus();
    }
  });
  // A press beside the field keeps what was typed, as Enter does: a finger has no Enter in sight, and the number was
  // dropped (t1515). Not when the whole page lost the focus (another window): the field is still there on return.
  input.addEventListener('blur', () => {
    if (dimEdit?.input !== input || dimEdit.busy || !document.hasFocus()) return;
    if (input.value.trim()) applyDimEdit(true);
    else closeDimEdit();
  });
  // The button is Enter where no key for it is seen. It takes no focus: the field's blur would apply the value as well.
  const ok = document.createElement('button');
  ok.type = 'button';
  ok.className = 'dim-ok';
  ok.id = 'dim-ok';
  ok.textContent = '✓';
  ok.title = 'Apply this value · Enter';
  ok.setAttribute('aria-label', 'Apply this value');
  // Not a stop for Tab: Enter is this button, and leaving the field applies the value and takes the button away,
  // which left the focus on nothing.
  ok.tabIndex = -1;
  ok.style.left = input.style.left;
  ok.style.top = input.style.top;
  ok.classList.toggle('before', box.x + box.w / 2 + 96 > id('viewport').clientWidth);
  for (const type of ['pointerdown', 'mousedown', 'touchstart']) ok.addEventListener(type, (e) => (e.stopPropagation(), type !== 'touchstart' && e.preventDefault()));
  ok.addEventListener('click', (e) => {
    e.stopPropagation();
    if (dimEdit?.input === input && !dimEdit.busy) applyDimEdit();
  });
  id('viewport').append(input, ok);
  // typed in, cut or pasted: then it is the person's number. Until then the field follows the model (followDimEdit)
  input.addEventListener('input', () => dimEdit?.input === input && (dimEdit.dirty = true));
  dimEdit = { d, input, ok, busy: false, dirty: false };
  input.focus();
  input.select();
}
/**
 * The open number's field stays with its number as the model is drawn: where the number stands now, and, as long as
 * nothing was typed in it, saying what it is now. A field opened while the number before it was still tried stood
 * where its number had been, and one opened again on that very number showed the value of before; typed over with
 * the same, it was taken for unchanged (t1515).
 */
function followDimEdit() {
  const edit = dimEdit,
    l = edit && dimLabels.find((x) => x.d.feature === edit.d.feature && x.d.key === edit.d.key);
  if (!l) return;
  const { input, ok } = edit,
    left = l.box.x + l.box.w / 2 + 'px',
    top = l.box.y + l.box.h / 2 + 'px';
  if (input.style.left !== left || input.style.top !== top) {
    input.style.left = ok.style.left = left;
    input.style.top = ok.style.top = top;
    ok.classList.toggle('before', l.box.x + l.box.w / 2 + 96 > id('viewport').clientWidth);
  }
  if (edit.dirty || edit.busy) return;
  edit.d = l.d;
  const text = l.d.formula ?? fmt(l.d.value, 6);
  if (text === input.value) return;
  const whole = input.selectionStart === 0 && input.selectionEnd === input.value.length;
  input.value = text;
  if (whole) input.select();
}
function closeDimEdit() {
  const open = dimEdit;
  dimEdit = null;
  open?.input.remove();
  open?.ok?.remove();
}
/**
 * A number typed on the model is tried before it is kept, which takes a build (dimPending). Meanwhile the page takes
 * nothing else from the person. What was pressed then began from the project without the number and put that back
 * over it: Y typed straight after X, a Box, a Move, Undo, a part dragged in the list, a joint pulled (t1515). And the
 * press that leaves a changed number does that one thing: it keeps the number, and is not also a press on what lies
 * under it. Held and done afterwards, such a press was lost whenever what it was on had been drawn anew by then, and
 * it could meet another project; so nothing is held, and it is pressed again. A press that begins while the number is
 * tried is taken to its end too (dimTaken), though the build is done before it is let go. Two things are left: Stop,
 * which stops that very build, and another number on the model, which opens at once and can be typed in: that
 * changes nothing in the project, and its own trial stands after this one in the queue. So more than one number can
 * be tried at a time, and they are counted. The commands of an agent are not the person's hands: they stand in the same queue as the number
 * (lastCommand).
 */
// Whether a press is under way: what would move the page under it waits for its end (clearOfError). Set here, before
// the listeners below, which stop what comes after them.
let pressUnderWay = false;
window.addEventListener('pointerdown', () => (pressUnderWay = true), true);
for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, () => (pressUnderWay = false), true);
window.addEventListener('blur', (e) => e.target === window && (pressUnderWay = false)); // the window's own, not a field's
const dimTaken = new Map(); // pointerId → until when: the presses taken whole (Infinity while they are held)
/** While a number is tried, and, for what a pointer does, the moment after a taken press was let go (its click comes
 *  then). The keys are held up only while a number is tried: a key pressed straight after such a press is the
 *  person's (a D within that moment did nothing). A press still held when the trial is over holds nothing else up. */
const dimShield = (keys = false) => {
  const now = performance.now();
  let justLetGo = false;
  for (const [k, until] of dimTaken) {
    if (now >= until) dimTaken.delete(k);
    else if (until !== Infinity) justLetGo = true;
  }
  return dimPending > 0 || (justLetGo && !keys);
};
/** The presses whose release was never seen (it was lost, or the window was left) are over. */
const dimReleased = () => {
  for (const [k, until] of dimTaken) if (until === Infinity) dimTaken.delete(k);
};
// what a press is made of: these alone reach Stop, and with a few more the open number's own field
const DIM_PRESS = ['pointerdown', 'pointerup', 'pointercancel', 'mousedown', 'mouseup', 'click', 'touchstart', 'touchend'],
  DIM_OWN = [...DIM_PRESS, 'dblclick', 'keydown', 'beforeinput', 'contextmenu'],
  // the browser's own keys with Ctrl or Cmd (reload, zoom, tabs and windows, the address); every other is the page's
  BROWSER_KEYS = ['r', '+', '-', '=', '0', 'w', 't', 'n', 'l', 'tab', 'pageup', 'pagedown'];
for (const type of [...DIM_OWN, 'auxclick', 'dragstart', 'drop'])
  window.addEventListener(
    type,
    (e) => {
      const t = e.target,
        edit = dimEdit,
        stop = t instanceof Element && !!t.closest('#stop'),
        own = !!edit && !edit.busy && (t === edit.input || t === edit.ok); // the open number's own field and button
      if (type === 'pointerdown') {
        dimTaken.delete(e.pointerId); // a new press: the release of the one before, if it was never seen, is past
        const leaves = !!edit && !edit.busy && !!edit.dirty;
        if (!stop && !own && (leaves || dimPending)) {
          // This press leaves a number that was changed, or comes while one is tried: it is taken whole. On another
          // number it opens that one, which changes nothing by itself: what is typed there is tried after this one.
          dimTaken.set(e.pointerId, Infinity);
          const r = view.canvas.getBoundingClientRect(),
            next = t === view.canvas && !modal && !draft && !mover && !editor ? labelAt([e.clientX - r.left, e.clientY - r.top]) : null;
          // kept, as Enter does; one that was emptied, or was refused as it stands, is let go
          if (leaves && edit.input.value.trim() && edit.input.value !== edit.refused) applyDimEdit(true);
          else if (leaves) closeDimEdit();
          if (next) editDimension(next);
        }
      } else if ((type === 'pointerup' || type === 'pointercancel') && dimTaken.get(e.pointerId) === Infinity) {
        dimTaken.set(e.pointerId, performance.now() + 120); // the click a finger's tap is given afterwards comes within this
      }
      // the press that was taken just now is taken though nothing is tried (an emptied or refused number was left):
      // under it lies what it would have pressed, and the canvas, which takes the focus from the number it opened
      if (!(type === 'pointerdown' && dimTaken.has(e.pointerId)) && !dimShield(type === 'keydown' || type === 'beforeinput')) return;
      if (own && dimEdit === edit && DIM_OWN.includes(type)) return;
      // Stop is pressed, or chosen with Enter or Space: nothing else is let through there, no other key and no drop
      if (stop && (DIM_PRESS.includes(type) || (type === 'keydown' && ['Enter', ' ', 'Tab'].includes(e.key)))) return;
      e.stopImmediatePropagation();
      // a finger's own events are passive in the browser, and what they lead to (the click) is taken
      if (type.startsWith('touch') || !e.cancelable) return;
      if (type === 'keydown') {
        // Tab moves the focus and changes nothing, and the browser keeps its own keys. Every other key is without
        // effect, its own included: an arrow moves a slider, with Ctrl too, and that writes to the project.
        const k = e.key.toLowerCase(),
          mod = e.ctrlKey || e.metaKey;
        // (on a slider Page Up and Page Down move it, with Ctrl too, when the browser leaves them to the page)
        const slider = t instanceof HTMLInputElement && t.type === 'range' && k.startsWith('page');
        if ((k === 'tab' && !mod && !e.altKey) || (mod && !e.altKey && !slider && BROWSER_KEYS.includes(k)) || ['f5', 'f11', 'f12'].includes(k)) return;
      }
      e.preventDefault();
    },
    { capture: true, passive: type.startsWith('touch') }
  );
// a release that the page never saw (outside the window, or lost): a mouse that moves with no button down, another window
window.addEventListener('pointermove', (e) => !e.buttons && e.pointerType !== 'touch' && dimTaken.get(e.pointerId) === Infinity && dimTaken.delete(e.pointerId), true);
window.addEventListener('blur', dimReleased);
/** left: the field was left by a press beside it; what cannot be kept is then let go, with its reason. */
function applyDimEdit(left = false) {
  // counted, not one: the next number can be asked for while this one is tried, and may be done first (left as it stood)
  dimPending++;
  document.documentElement.classList.add('dim-wait');
  return tryDimEdit(left).finally(() => --dimPending || document.documentElement.classList.remove('dim-wait'));
}
async function tryDimEdit(left) {
  const edit = dimEdit,
    { d, input } = edit,
    text = input.value.trim(),
    value = parseNumber(text),
    opened = store.state.opened,
    open = () => dimEdit === edit; // not when another number was opened meanwhile: this one is tried all the same
  if (!text) {
    toast('Enter a number, arithmetic such as 60/2, or a formula of named numbers.');
    return;
  }
  // Nothing was typed: nothing is changed. The field shows six decimals, and a 100/3 only looked at was rounded to them.
  if (!edit.dirty) {
    closeDimEdit();
    return;
  }
  edit.busy = true;
  input.readOnly = true; // what is typed now would not be in the number that is tried
  // After the commands asked before this one, an agent's too: the number is read again when they are done.
  for (let last; last !== lastCommand; ) await (last = lastCommand);
  if (opened !== store.state.opened) return; // another project: its field went with the one before
  // The number as it is now. What was read when the field opened may be old: an agent, or the number typed just
  // before, has changed the feature since, and a box's size is written whole, so the old Y and Z would come back.
  const now = shownDimensions().find((x) => x.edit && x.feature === d.feature && x.key === d.key);
  if (!now) {
    toast('The model was changed meanwhile, and this number is no longer there: nothing was changed.');
    if (open()) closeDimEdit();
    return;
  }
  if (now.formula ? text === now.formula : value !== null && Math.abs(value - now.value) < 1e-9) {
    if (open()) closeDimEdit();
    return;
  }
  // Through the command set: tried first, kept only if the model can be built with it, one undo step.
  // What is not a number is a formula of named numbers, which the command works out.
  quietShown = true;
  const seen = modelInPicture();
  const r = await api.run(now.edit.command, now.edit.args(value ?? text));
  quietShown = false;
  if (r.ok) requestAnimationFrame(() => keepGrownInSight(seen));
  else toast(r.error);
  if (!open()) return;
  edit.busy = false;
  input.readOnly = false;
  if (r.ok) {
    closeDimEdit();
    if (!left) view.canvas.focus();
  } else if (left) closeDimEdit(); // the person is somewhere else by now: the field does not take them back
  else {
    edit.refused = input.value; // left as it stands by a press, it is not tried once more
    input.focus();
    input.select();
  }
}
/** The model's outline in the picture, and whether all of it is seen under the bars: asked before a number changes it. */
function modelInPicture() {
  const corners = cornersOf(shownBoxes());
  if (!corners.length) return null;
  const outline = outlineOf(corners, view.view);
  return { outline, whole: inRoom(outline, { left: 0, right: view.vp.w, top: freeOfBars().top - 6, bottom: overSheet() }), camera: view.view };
}
/**
 * A number changed on the model made the part larger: where all of it was seen before, it is seen after, with room
 * around it for its numbers. On a phone a box made 80 long had its height cut off at one edge and its Z at the other,
 * and it took Fit to read them (t1515). The camera goes no closer, and stays when the model was not whole in the
 * picture (a look at a detail), when it did not grow in the picture, or when the camera has been moved meanwhile.
 */
function keepGrownInSight(before) {
  const corners = cornersOf(shownBoxes());
  if (!before?.whole || before.camera !== view.view || !corners.length || editor || openSheet) return;
  const [[l0, r0], [t0, b0]] = before.outline,
    now = outlineOf(corners, view.view),
    [[l, r], [t, b]] = now,
    margin = Math.min(48, view.vp.w * 0.12),
    room = { left: margin, right: view.vp.w - margin, top: freeOfBars().top + 8, bottom: overSheet() - margin };
  if (!(l < l0 - 1 || r > r0 + 1 || t < t0 - 1 || b > b0 + 1) || inRoom(now, room) || room.bottom - room.top < 100) return;
  view.view = frameWithin(corners, room, view.view);
}
function viewToggle(name, on) {
  const button = id(name);
  button.classList.toggle('on', on);
  button.setAttribute('aria-pressed', String(on));
}
function renderToggles() {
  queueMicrotask(keepClearOfBars); // when the bars have been drawn too
  viewToggle('dimensions', dimsOn);
  viewToggle('measure', measureOn);
  viewToggle('section', !!section);
  viewToggle('xray', xray);
  viewToggle('explode', explode !== null);
  viewToggle('overhangs', !!overhang);
  viewToggle('thickness', !!thickness);
  viewToggle('draft', !!draftAngle);
  viewToggle('interference', !!interference);
  viewToggle('clearance', !!clearance);
  viewToggle('holes', !!holes);
  viewToggle('printbed', !!printbed);
  viewToggle('joints', jointsAll);
  // the same switches on the plate under the model in a headset (view/xr.js); Joints where there are joints
  view.xr.menu([
    { id: 'dimensions', label: 'Dimensions', on: dimsOn },
    { id: 'measure', label: 'Measure', on: measureOn },
    { id: 'section', label: 'Section', on: !!section },
    { id: 'xray', label: 'X-ray', on: xray },
    ...(store.state.doc.parts.some((p) => p.joint) ? [{ id: 'joints', label: 'Joints', on: jointsAll }] : []),
  ]);
}
// ------------------------------------------------------------------ looking inside
/** The boxes of what is in the picture, where it stands. */
const shownBoxes = () => view.pickBodies.map((b) => (b.matrix ? Mat.box(b.matrix, b.bbox) : b.bbox));
/** Whether a check is on: they colour or measure the model, so on a small screen it gets the room (`checking` in style.css). */
const checksOn = () => [overhang, thickness, draftAngle, interference, clearance, holes, balance, printbed].map((x) => (x ? 1 : 0)).join('');
/**
 * On a small screen, when a check or another bar is turned on or off while a check is on: the model is framed in what is
 * free under the bars, and the camera from before comes back with the last check, unless somebody has moved it since.
 */
function keepClearOfBars() {
  measureSectionBar(); // the first frame cannot wait for the ResizeObserver
  if (overhang) measureOverhangBars(); // another bar may have come or gone since: the camera needs them where they will stand
  const checks = checksOn(),
    any = checks.includes('1'),
    // a card is measured again when its first answer has made it taller, but not at every later one
    answered = !!(interference ?? clearance) && (barsShown.endsWith('answered') || (interference ?? clearance).status === 'ready'),
    now = any ? [checks, !!section, explode !== null, !id('jointbar').hidden, !!alone, !!orientations, answered ? 'answered' : ''].join() : '';
  id('viewport').classList.toggle('checking', any);
  // a bar that came or went (Section too, which is no check) changes the room over a phone's sheet
  if (now === barsShown) return keepClearOfPanel();
  barsShown = now;
  underSheet(() => {
    const back = barCamera && givenBack(view.view, barCamera);
    if (holes && barCamera?.detail && back) return; // a hole is looked at close: another bar does not take it away
    if (back) view.view = back;
    barCamera = null;
    if (!any || editor || openSheet || !smallView.matches) return;
    if (!printbed) frameUnderBars();
    else if (printbedCamera && view.view === printbedCamera.after) framePrintbed();
  });
}
/**
 * What a camera that was kept gives back, of { before, after }: `before` when the camera is still `after`; `before`
 * turned likewise when only the page has turned `after` since (a named view, Ortho), as a phone's sheet does it
 * (keepClearOfPanel); null when it was moved, by a hand or to another place: it stays then. The checks, the look at a
 * hole and Print bed ask it, so that a view chosen while Move and a hole of Holes were both open no longer leaves the
 * camera on the hole when both are closed (t1515).
 */
function givenBack(now, { before, after }) {
  if (now === after) return before;
  const alike = (k) => JSON.stringify(now[k]) === JSON.stringify(after[k]);
  return now !== handCamera && ['target', 'dist', 'fov'].every(alike) ? { ...before, quat: now.quat, ortho: now.ortho } : null;
}
/** The least room (px) beside a card in which the model is framed. */
const BESIDE = 200;
/** Where the picture is free of bars: under those that reach past its middle, and beside a card that does not. */
function freeOfBars() {
  const { w, h } = view.vp,
    ends = [...id('viewport').querySelectorAll(':scope > :is(.viewbar, .sectionbar)')]
      .filter((el) => el.offsetWidth)
      .map((el) => {
        const right = el.offsetLeft + el.offsetWidth,
          bottom = el.offsetTop + el.offsetHeight;
        // in a low window the card of Best orientation is a little past the middle, and so may Print bed be: there is room beside them
        return { right, top: el.offsetTop, bottom, beside: right <= w / 2 || (!!orientations && smallView.matches && w - right >= BESIDE) };
      }),
    // with the card and many bars the last of them stands at the lower edge
    low = (e) => !!orientations && !e.beside && e.top > h / 2 && h - e.bottom < 12;
  return {
    left: 6 + Math.max(0, ...ends.filter((e) => e.beside).map((e) => e.right)),
    right: w - 6,
    top: 6 + Math.max(0, ...ends.filter((e) => !e.beside && !low(e)).map((e) => e.bottom)),
    bottom: Math.min(h, ...ends.filter(low).map((e) => e.top)) - 6,
  };
}
const cornersOf = (boxes) => boxes.flatMap((b) => [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [b[i & 1][0], b[(i >> 1) & 1][1], b[i >> 2][2]]));
/** The outline of points in the picture: [[left, right], [top, bottom]]. */
function outlineOf(corners, v) {
  const at = corners.map((c) => VM.project(v, view.vp, c));
  return [0, 1].map((i) => [Math.min(...at.map((p) => p[i])), Math.max(...at.map((p) => p[i]))]);
}
/** The view with the points in the middle of a room of the picture, further away only as far as it takes. */
function frameWithin(corners, { left, right, top, bottom }, before) {
  let next = before;
  // a few rounds: in perspective the outline changes a little with the distance
  for (let i = 0; i < 4; i++) {
    const [[l, r], [t, b]] = outlineOf(corners, next);
    next = { ...next, dist: Math.max(before.dist, next.dist * Math.max((r - l) / (right - left), (b - t) / (bottom - top))) };
    const [[l2, r2], [t2, b2]] = outlineOf(corners, next);
    next = VM.pan(next, view.vp, (left + right - l2 - r2) / 2, (top + bottom - t2 - b2) / 2);
  }
  return next;
}
/** Moves the model out from under the bars, and further away only as far as it takes. Zoomed in on a detail, the camera stays. */
function frameUnderBars() {
  const { w, h } = view.vp,
    { left, right, top, bottom } = freeOfBars(),
    corners = cornersOf(shownBoxes());
  if (!corners.length || bottom - top < (orientations || section ? 70 : 100)) return;
  const before = view.view,
    [[x0, x1], [y0, y1]] = outlineOf(corners, before);
  if (x0 < 0 || x1 > w || y0 < 0 || y1 > h || (x0 >= left && y0 >= top && y1 <= bottom)) return;
  view.view = frameWithin(corners, { left, right, top, bottom }, before);
  barCamera = { before, after: view.view };
}
/** Where a tool's panel is a sheet along the lower edge: a phone held upright (the same limits in style.css). */
const sheetView = matchMedia('(max-width: 760px) and (min-height: 521px)');
let panelCamera = null; // { before, after, close, room }: the camera without the sheet and the one over it (keepClearOfPanel)
/** The room over the sheet, under the bars. */
function roomOverPanel(panel) {
  return { left: 6, right: view.vp.w - 6, top: freeOfBars().top, bottom: panel.offsetTop - 6 };
}
/** Where the model can reach down to in the picture: to a phone's open sheet, or the lower edge. */
const overSheet = () => (!id('panel').hidden && sheetView.matches && !editor && !openSheet ? id('panel').offsetTop : view.vp.h);
const inRoom = ([[x0, x1], [y0, y1]], r) => x0 >= r.left && x1 <= r.right && y0 >= r.top && y1 <= r.bottom;
/** What the sheet keeps in sight: the model, and with it the print bed while that is shown. */
const sheetBoxes = () => (printbed ? [[printbed.lo, printbed.hi], ...shownBoxes()] : shownBoxes());
/** Whether the camera is close on a detail: the model reaches out of the picture. */
function closeOn(camera) {
  const all = cornersOf(sheetBoxes());
  return all.length > 0 && !inRoom(outlineOf(all, camera), { left: 0, right: view.vp.w, top: 0, bottom: view.vp.h });
}
/** The camera `before`, with what the panel works on in the room over its sheet; null when it can stay as it is. */
function overPanel(before, room, close) {
  const all = cornersOf(sheetBoxes()),
    part = draft?.feature.part ?? mover?.id ?? null,
    own = part ? cornersOf(view.pickBodies.filter((b) => b.part === part).map((b) => (b.matrix ? Mat.box(b.matrix, b.bbox) : b.bbox))) : [],
    made = !!draft?.newPart && own.length > 0, // a part that this panel makes: nobody has chosen how it is looked at
    corners = close ? (made ? own : []) : all;
  if (!corners.length || room.bottom - room.top < 70) return null;
  let next = inRoom(outlineOf(corners, before), room) ? before : frameWithin(corners, room, before);
  // the arrows of Move are as long in the picture however far away the part is: they get room of their own
  for (let i = 0; mover && i < 2; i++) {
    const f = moveFrame(),
      tips = gizmoArrows(next, view.vp, f.anchor, f.axes).flatMap(({ a, b }) => [a, b]),
      reach = [0, 1].map((k) => [Math.min(...tips.map((p) => p[k])), Math.max(...tips.map((p) => p[k]))]);
    if (!tips.length || inRoom(reach, room)) break;
    const [[l, r], [t, b]] = outlineOf(corners, next),
      tight = { left: room.left + Math.max(0, l - reach[0][0]), right: room.right - Math.max(0, reach[0][1] - r), top: room.top + Math.max(0, t - reach[1][0]), bottom: room.bottom - Math.max(0, reach[1][1] - b) };
    if (tight.bottom - tight.top < 50 || tight.right - tight.left < 50) break;
    next = frameWithin(corners, tight, before);
  }
  return next === before ? null : next;
}
/**
 * On a phone a tool's panel lies along the lower edge, and what it works on is framed in the room over it: a form
 * that covered the model hid what was typed and what was to be pointed at. Called when the panel comes, goes or
 * changes height, when a tool's preview is drawn again, after the bars have placed the camera (underSheet), and
 * after each click, key and choice in a list, for what the page itself did to the camera then.
 *
 * `panelCamera` has the camera without the sheet (`before`) and the one over it (`after`). The one over it is always
 * made from `before`, so a preview that grows adds nothing up. Whether `before` is close on a detail is seen once,
 * when the sheet opens: such a camera is not taken further away for a part that was there already, and a part made
 * larger in the panel must not look like one. When the camera is no longer `after`:
 * - a hand has turned, moved or zoomed it (`handCamera`): it stays as it is, also when the sheet closes;
 * - the page has turned it (a named view, Ortho): `before` is turned likewise;
 * - the page has placed it (Show alone, a look at one thing): that is `before` now.
 * Move frames once for the room it has: the part is then moved in the picture, not the picture after the part, and
 * never while something on the model is held. `before` comes back when the panel closes.
 */
function keepClearOfPanel() {
  const panel = id('panel'),
    open = !panel.hidden && sheetView.matches && !editor && !openSheet,
    now = view.view,
    mine = !!panelCamera && now === panelCamera.after,
    alike = (k) => JSON.stringify(now[k]) === JSON.stringify(panelCamera.after[k]),
    turned = panelCamera && !mine && now !== handCamera && ['target', 'dist', 'fov'].every(alike) ? { ...panelCamera.before, quat: now.quat, ortho: now.ortho } : null;
  id('viewport').style.setProperty('--panel', open ? `${panel.offsetHeight + 8}px` : '0px');
  if (!open) {
    if (mine) view.view = panelCamera.before;
    else if (turned) view.view = turned;
    panelCamera = null;
    return;
  }
  if (panelCamera && !mine) {
    if (now === handCamera) return;
    panelCamera = turned ? { ...panelCamera, before: turned, after: now, room: '' } : null;
  }
  // a hand on the model (an arrow of Move, a joint): what it holds must not move under it
  if (mover?.drag || jointDrag) return;
  const room = roomOverPanel(panel),
    key = JSON.stringify(room);
  if (mover && panelCamera?.room === key) return;
  const before = panelCamera?.before ?? now,
    close = panelCamera?.close ?? closeOn(before),
    framed = overPanel(before, room, close) ?? before,
    same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
  // the same picture is the same camera: the bars know theirs by which one it is
  view.view = panelCamera && same(framed, panelCamera.after) ? panelCamera.after : framed;
  panelCamera = { before, after: view.view, close, room: key };
}
/** The camera as it would be with no sheet, for whoever keeps it to give it back later (Show alone). */
const cameraWithoutSheet = () => (panelCamera && view.view === panelCamera.after ? panelCamera.before : view.view);
/**
 * The bars of the checks, Print bed and Fit place the camera, and know by comparing whether it is still where they put
 * it. They do so with the sheet's framing taken off, and it is put on again over what they made of it: else each
 * would take the other's camera for one moved by hand, and bring back a camera from under the sheet.
 */
function underSheet(place) {
  const record = panelCamera,
    mine = !!record && view.view === record.after;
  if (mine) view.view = record.before;
  const was = view.view;
  try {
    return place();
  } finally {
    // placed anew: this is the camera without the sheet now. Whether it is close on a detail is as it was seen when
    // the sheet opened (a part made larger since reaches out of the camera that Print bed gives back), or as a look
    // at one hole has just made it
    if (view.view !== was) panelCamera = record ? { before: view.view, after: view.view, close: record.close || (!!barCamera?.detail && barCamera.after === view.view), room: '' } : null;
    else if (mine) view.view = record.after; // nothing was placed: as it was
    keepClearOfPanel();
  }
}
new ResizeObserver(() => requestAnimationFrame(keepClearOfPanel)).observe(id('panel'));
sheetView.addEventListener('change', keepClearOfPanel);
// what a button or a key made of the camera (a named view, Show alone, a look at one hole) is seen when it has been done
for (const type of ['click', 'keyup', 'change']) document.addEventListener(type, () => requestAnimationFrame(keepClearOfPanel), true);
/** A deliberate Fit, also when the example opens. With Section alone the starter note
 * stays visible. Fit between the two and let subsequent checks return to this camera. */
function fitModel() {
  view.fit();
  barCamera = null;
  panelCamera = null; // asked for: this is the camera now, and a phone's sheet frames the model over itself again
  if (smallView.matches && !openSheet) {
    if (checksOn().includes('1')) frameUnderBars();
    else if (section) {
      const room = freeOfBars(), note = id('example-note'), corners = cornersOf(shownBoxes());
      if (note.offsetHeight) room.bottom = Math.min(room.bottom, note.offsetTop - 6);
      if (corners.length && room.bottom - room.top >= 70 && room.right - room.left >= 70)
        view.view = frameWithin(corners, room, view.view);
    }
  }
  keepClearOfPanel();
}
/** The middle of what is in the picture. */
function shownCentre() {
  const boxes = shownBoxes();
  return boxes.length ? [0, 1, 2].map((i) => (Math.min(...boxes.map((b) => b[0][i])) + Math.max(...boxes.map((b) => b[1][i]))) / 2) : [0, 0, 0];
}
/**
 * Cuts the model open, moves the cut, or (null) puts the model back whole. It changes what is drawn and
 * what can be pointed at, not the model. `at` left out: through the middle of what is in the picture.
 * @param {{ plane: string, at?: number, flip?: boolean } | null} next
 */
function setSection(next) {
  section = next ? resolveSection(next, sectionSolids()) : null;
  if (!section) sectionPointer = null;
  sectionDrag = null;
  clearSurfaceHover(); // the surface it was read on may be the side that is cut away
  view.section(section ? halfSpace(section) : null);
  renderToggles();
  renderSectionBar();
  return section;
}
function setXray(on) {
  xray = !!on;
  view.xray(xray);
  renderToggles();
  return xray;
}
/** The true assembled world matrix of body `b` (never includes Explode display shift). */
const trueMatrix = (b) => b.baseMatrix ?? b.matrix ?? Mat.IDENTITY;
/** A body with its true assembled matrix, for CAD measurements, commands and document writes. */
const trueBody = (b) => (b.baseMatrix ? { ...b, matrix: b.baseMatrix } : b);
/** World translation [dx, dy, dz] applied to `pid` in the current exploded view, or null when unshifted. */
function explodeShift(pid) {
  const off = explode !== null && !editor ? explodeMap.get(pid) : null;
  return off && (off[0] !== 0 || off[1] !== 0 || off[2] !== 0) ? off : null;
}
/** Translates world matrix `m` by `pid`'s explode offset when Explode is active. */
function explodeMatrix(pid, m) {
  const off = explodeShift(pid);
  return off ? Mat.mul(Mat.shift(off), m) : m;
}
/** Clears exploded view state without refreshing the scene (caller refreshes). */
function clearExplodeState() {
  if (explode === null) return false;
  explode = null;
  explodeMap = new Map();
  renderToggles();
  renderExplodeBar();
  return true;
}
/**
 * Turns the exploded view on (0..100%), changes its amount, or (null) puts the parts back together.
 * Pure display setting: never saved in the project, never in Undo, never affects STL/STEP/3MF exports.
 */
function setExplode(next, { fit = false } = {}) {
  if (next === null || next === false) {
    if (!clearExplodeState()) return null;
    refreshScene();
    return null;
  }
  const d = viewDoc(),
    raw = shownScene(store.state.build?.bodies ?? [], d);
  if (alone || editor || !canExplode(d, raw)) return null;
  clearFitChecks();
  const was = explode;
  explode = Math.round(clampExplode(next));
  renderToggles();
  renderExplodeBar();
  refreshScene();
  if (fit && was === null) {
    // Frame for the full 100% reach so dragging the slider all the way to 100% keeps every part in view.
    const full = applyExplode(raw, explodeOffsets(d, raw, 100));
    view.fit(full.map((b) => (b.matrix ? Mat.box(b.matrix, b.bbox) : b.bbox)));
  }
  return explode;
}
/** Compact slider bar under the view bar (or under the cut bar) while Explode is on. */
function renderExplodeBar() {
  const bar = id('explodebar'),
    on = explode !== null && !editor;
  id('viewport').classList.toggle('exploding', on);
  bar.hidden = !on;
  if (!on) return;
  // Built once while open so dragging the slider never replaces it mid-drag.
  setHTML(
    'explodebar',
    `<span class="bar-group"><span class="bar-label">Explode</span><input id="explode-slider" type="range" min="0" max="100" step="1" aria-label="Explode amount" title="How far apart the parts are pulled, from 0% to 100%"><span id="explode-pct" class="bar-pct"></span></span><button data-action="explode-off" title="Put the parts back together">Whole</button>`
  );
  id('explode-slider').value = String(explode);
  id('explode-pct').textContent = `${explode}%`;
}
id('explodebar').addEventListener('input', (e) => {
  if (e.target.id === 'explode-slider' && explode !== null) setExplode(+e.target.value);
});
/** Clears overhang analysis state without refreshing the scene (caller refreshes or clears viewport). */
function clearOverhangState() {
  if (!overhang && !overhangResult) return false;
  overhang = null;
  overhangResult = orientations = null;
  view.overhangs(null);
  renderToggles();
  renderOverhangBar();
  return true;
}
/** The build volume of the printer chosen in Print bed, while that is open. */
const openBedSize = () => printbed?.volume ?? null;
/**
 * Classifies the solids in the picture (`raw`, where they truly stand), and ranks the directions while the list is open.
 * That is six times the work, so Animate has it done five times a second, and once more when it stops.
 */
function measureOverhangs(raw, { animating = false } = {}) {
  overhangResult = analyzeOverhangs(raw, overhang);
  view.overhangs(overhangResult.byBody);
  if (!orientations || (animating && performance.now() - rankedAt < 200)) return;
  orientations = rankOrientations(raw, overhang.angle, { bed: openBedSize() });
  rankedAt = performance.now();
}
/** Print bed changed (the list says which directions fit in it), or Animate stopped. */
function refreshOrientations() {
  if (!overhang || !orientations) return;
  measureOverhangs(shownScene(store.state.build?.bodies ?? [], viewDoc()));
  renderOverhangBar();
}
/**
 * Turns 3D print overhang analysis on (`{ angle, axis }`), updates its settings, or (`null`) turns it off.
 * `list` opens or closes Best orientation, the six directions compared; left out, it stays as it is.
 * Pure display mode: never saved in the project, never in Undo, never affects STL/STEP/3MF exports.
 */
function setOverhang(next, { list } = {}) {
  if (!next) {
    if (!clearOverhangState()) return null;
    return null;
  }
  const d = viewDoc(),
    raw = shownScene(store.state.build?.bodies ?? [], d);
  if (editor || openSheet || !raw.length) return null;
  clearDraftAngleState();
  overhang = {
    angle: Math.round(clampOverhangAngle(next.angle ?? overhang?.angle ?? DEFAULT_OVERHANG_ANGLE)),
    axis: normalizeOverhangAxis(next.axis ?? overhang?.axis ?? DEFAULT_OVERHANG_AXIS),
  };
  if (list !== undefined) orientations = list ? [] : null;
  measureOverhangs(raw);
  renderToggles();
  renderOverhangBar();
  return overhang;
}
/** Compact overhang analysis bar stacked cleanly below #sectionbar / #explodebar / #jointbar. */
function renderOverhangBar() {
  const bar = id('overhangbar'),
    on = !!overhang && !editor && !openSheet;
  bar.hidden = !on;
  if (!on) {
    renderOrientations();
    return;
  }
  // Built once while open so dragging the angle slider never replaces it mid-drag.
  setHTML(
    'overhangbar',
    `<span class="bar-group overhang-angle"><span class="bar-label">Overhang</span><input id="overhang-slider" type="range" min="${MIN_OVERHANG_ANGLE}" max="${MAX_OVERHANG_ANGLE}" step="1" aria-label="Overhang angle from vertical" title="Flag downward faces steeper than this angle from vertical (${MIN_OVERHANG_ANGLE}°–${MAX_OVERHANG_ANGLE}°)"><span id="overhang-angle" class="overhang-deg"></span><button id="orientation-toggle" class="orientation-toggle" data-action="orientations" aria-expanded="false" aria-controls="orientationbar" title="Compare the six print directions by overhang, contact with the build plate and height">Best orientation</button></span><span class="bar-group overhang-meta"><span class="overhang-dir" role="group" aria-label="Print direction">${OVERHANG_AXES.map(
      (ax) =>
        `<button data-overhang-axis="${ax}" aria-pressed="false" title="${esc(PRINT_DIRECTIONS[ax].hint)}">${esc(PRINT_DIRECTIONS[ax].label)}</button>`
    ).join('')}</span><span id="overhang-summary" class="overhang-summary"><i class="overhang-dot" aria-hidden="true"></i><span id="overhang-text"></span></span><button data-action="overhang-off" title="Hide overhang analysis">Off</button></span>`
  );
  id('overhang-slider').value = String(overhang.angle);
  id('overhang-angle').textContent = `${overhang.angle}°`;
  for (const btn of bar.querySelectorAll('[data-overhang-axis]')) {
    const active = btn.dataset.overhangAxis === overhang.axis;
    btn.classList.toggle('on', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  }
  const summaryEl = id('overhang-summary'),
    textEl = id('overhang-text'),
    dirLabel = PRINT_DIRECTIONS[overhang.axis]?.label ?? overhang.axis,
    summaryText = formatOverhangSummary(overhangResult),
    multiPart = new Set(shownScene(store.state.build?.bodies ?? [], viewDoc()).map((b) => b.part)).size > 1;
  if (textEl.textContent !== summaryText) textEl.textContent = summaryText;
  summaryEl.classList.toggle('clear', !(overhangResult?.overhangAreaMm2 > 0));
  summaryEl.title = multiPart
    ? `Overhanging area steeper than ${overhang.angle}° from vertical along ${dirLabel} across visible parts (share of downward-facing area; build-plate base excluded; includes downward faces between separate parts — use Show alone to inspect one part)`
    : `Overhanging area steeper than ${overhang.angle}° from vertical along ${dirLabel} (share of downward-facing area; flat build-plate base excluded)`;
  id('orientation-toggle').classList.toggle('on', !!orientations);
  id('orientation-toggle').setAttribute('aria-expanded', String(!!orientations));
  renderOrientations();
}
/** The room Overhangs takes: `--overhang-head` its bar, which the card of Best orientation stands under, and `--overhang` both. */
function measureOverhangBars() {
  const room = (name) => (id(name).offsetHeight ? id(name).offsetHeight + 8 : 0),
    el = id('viewport'),
    bar = id('overhangbar'),
    card = id('orientationbar'),
    note = id('example-note'),
    head = room('overhangbar'),
    toBed = el.clientHeight - bar.offsetTop - head - room('printbedbar'),
    free = toBed - room('thicknessbar') - room('combar'),
    noRoom = toBed < 38, // not even for a row
    over = free < 80,
    toggle = id('orientation-toggle');
  card.classList.toggle('no-room', noRoom);
  if (toggle) toggle.disabled = noRoom;
  // as wide as a phone it leaves the model room under it, and scrolls
  const right = card.offsetLeft + card.offsetWidth;
  el.style.setProperty('--orientation-room', el.clientWidth - right >= BESIDE ? '100%' : `${Math.max(76, free - 130)}px`);
  el.style.setProperty('--overhang-head', `${head}px`);
  // where there is no room for all the bars the card lies over those under it, as Clearance does, and only Print bed keeps clear of it, at the lower edge
  card.classList.toggle('over', over);
  el.classList.toggle('card-over', over && !!card.offsetHeight);
  card.classList.toggle('tight', toBed < 80); // only the rows, so that the printer can still be chosen
  el.style.setProperty('--overhang', `${head + (over ? 0 : room('orientationbar'))}px`);
  // in a window of middling height the starter note gives way to the card
  el.classList.remove('note-away');
  el.classList.toggle('note-away', !!(card.offsetHeight && note.offsetHeight) && card.offsetTop + card.offsetHeight + 8 > note.offsetTop);
}
/**
 * The card under the bar with the six directions, best first. Each keeps its button for as long as the list is open, and only what
 * differs is written: the list follows the slider and Animate, and a click or the focus must not lose its button.
 */
function renderOrientations() {
  const card = id('orientationbar');
  card.hidden = !orientations || id('overhangbar').hidden;
  if (card.hidden) {
    measureOverhangBars();
    return;
  }
  setHTML(
    'orientationbar',
    `<div class="orientation-head" aria-hidden="true"><span></span><span></span><span>Overhang</span><span>On plate</span><span>Height</span></div><div id="orientation-list" class="orientation-list" role="group" aria-label="Print directions, best first">${OVERHANG_AXES.map(
      (ax) =>
        `<button type="button" class="orientation-row" data-orientation="${ax}"><b>${esc(PRINT_DIRECTIONS[ax].label)}</b><span class="orientation-tags"><i class="orientation-best">Best</i><i class="orientation-big">Too big</i></span><span data-is="overhang"></span><span data-is="contact"></span><span data-is="height"></span></button>`
    ).join('')}</div><p class="orientation-note">Geometric guide: least overhang, most contact, lowest.</p>`
  );
  const list = id('orientation-list'),
    rowOf = (ax) => list.querySelector(`[data-orientation="${ax}"]`),
    put = (el, text) => el.textContent !== text && (el.textContent = text);
  if (!orientationHeld && orientations.some((r, i) => list.children[i] !== rowOf(r.axis))) {
    const focused = list.contains(document.activeElement) ? document.activeElement : null;
    list.append(...orientations.map((r) => rowOf(r.axis)));
    focused?.focus({ preventScroll: true });
  }
  for (const r of orientations) {
    const row = rowOf(r.axis),
      { label } = PRINT_DIRECTIONS[r.axis],
      over = formatOverhangSummary(r),
      contact = formatAreaCm2(r.contactAreaMm2),
      height = `${formatDimMm(r.heightMm)} mm`,
      active = r.axis === overhang.axis;
    put(row.querySelector('[data-is="overhang"]'), over);
    put(row.querySelector('[data-is="contact"]'), contact);
    put(row.querySelector('[data-is="height"]'), height);
    row.querySelector('.orientation-best').hidden = !r.best;
    row.querySelector('.orientation-big').hidden = r.fits !== false;
    row.classList.toggle('active', active);
    row.setAttribute('aria-pressed', String(active));
    const says = `${label} up${r.best ? ', best' : ''}: ${over} overhang, ${contact} flat on the build plate, ${height} high${r.fits === false ? `, too big for the print bed (${openBedSize().map(mm).join(' × ')} mm)` : ''}`;
    if (row.title !== says) {
      row.title = says;
      row.setAttribute('aria-label', says);
    }
  }
  measureOverhangBars();
}
id('orientationbar').addEventListener('click', (e) => {
  const row = e.target.closest('[data-orientation]');
  if (row && overhang) setOverhang({ ...overhang, axis: row.dataset.orientation });
});
// A row that is moved between press and release loses its click (or Space), so the order waits while Animate plays.
for (const [type, by] of [['pointerdown', 'pointer'], ['keydown', 'key']])
  id('orientationbar').addEventListener(type, (e) => {
    if (e.target.closest('[data-orientation]') && (by === 'pointer' || e.key === ' ')) orientationHeld ??= by;
  });
for (const [type, by] of [['pointerup', 'pointer'], ['pointercancel', 'pointer'], ['keyup', 'key'], ['blur', null]])
  window.addEventListener(type, (e) => {
    if (!orientationHeld || (by && by !== orientationHeld) || (by === 'key' && e.key !== ' ')) return;
    setTimeout(() => {
      orientationHeld = null; // after the click
      if (orientations) renderOverhangBar();
    });
  });
id('overhangbar').addEventListener('input', (e) => {
  if (e.target.id === 'overhang-slider' && overhang) setOverhang({ ...overhang, angle: +e.target.value });
});
id('overhangbar').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-overhang-axis]');
  if (btn && overhang) setOverhang({ ...overhang, axis: btn.dataset.overhangAxis });
});
/** Clears what Thin walls or Draft says of the surface pointed at, if shown. */
function clearSurfaceHover() {
  if (!thicknessHover && !draftHover) return;
  thicknessHover = draftHover = null;
  view.dirty();
}
/** Updates what Thin walls or Draft says of a hovered or tapped surface: its wall in mm, its draft angle. */
function updateSurfaceHover(p, hit, altKey = false, cam = null) {
  if (!(thickness || draftAngle) || editor || draft || mover || openSheet) {
    clearSurfaceHover();
    return;
  }
  const faceHit = hit?.type === 'face' ? hit : p ? view.pick(...p, 'face', altKey, cam) : null,
    body = faceHit ? pickedBody(faceHit) : null;
  if (!body) {
    clearSurfaceHover();
    return;
  }
  const at = { body: body.id, key: body.key, part: body.part, world: faceHit.world },
    wall = thickness ? probeThicknessAt(body.mesh, faceHit.point, faceHit.tri) : null,
    slope = draftAngle ? probeDraftAt(body.mesh, body.matrix, faceHit.point, faceHit.tri, draftAngle) : null,
    nextWall = wall ? { ...at, mm: wall.mm, tol: wall.tol, tier: classifyWallThickness(wall.mm, thickness.minMm, wall.tol) } : null,
    nextSlope = slope ? { ...at, ...slope, tri: faceHit.tri, point: faceHit.point } : null,
    same = (a, b, k) =>
      a?.body === b?.body &&
      a?.key === b?.key &&
      a?.tier === b?.tier &&
      Math.abs((a?.[k] ?? -1) - (b?.[k] ?? -1)) <= 1e-4 &&
      Math.hypot(...[0, 1, 2].map((i) => (a?.world?.[i] ?? 0) - (b?.world?.[i] ?? 0))) <= 1e-3;
  if (same(nextWall, thicknessHover, 'mm') && same(nextSlope, draftHover, 'deg')) return;
  thicknessHover = nextWall;
  draftHover = nextSlope;
  view.dirty();
}
/** Clears wall thickness analysis state without refreshing the scene. */
function clearThicknessState() {
  if (!thickness && !thicknessResult && !thicknessHover) return false;
  thickness = null;
  thicknessResult = null;
  thicknessHover = null;
  view.thickness(null);
  renderToggles();
  renderThicknessBar();
  return true;
}
/**
 * Turns 3D print wall thickness analysis on (`{ minMm }`), updates its threshold, or (`null`) turns it off.
 * Pure display mode: never saved in the project, never in Undo, never affects STL/STEP/3MF exports.
 */
function setThickness(next) {
  if (!next) {
    if (!clearThicknessState()) return null;
    return null;
  }
  const d = viewDoc(),
    raw = shownScene(store.state.build?.bodies ?? [], d);
  if (editor || openSheet || !raw.length) return null;
  clearDraftAngleState();
  const minMm = clampWallMm(next.minMm ?? next.min_mm ?? thickness?.minMm ?? DEFAULT_WALL_MM);
  thickness = { minMm };
  thicknessResult = analyzeThickness(raw, {
    minMm,
    partName: (pid) => partById(d, pid)?.name ?? pid,
  });
  if (thicknessHover) {
    thicknessHover = {
      ...thicknessHover,
      tier: classifyWallThickness(thicknessHover.mm, minMm, thicknessHover.tol),
    };
  }
  view.thickness(thicknessResult.byBody);
  renderToggles();
  renderThicknessBar();
  return thickness;
}
/** Compact wall thickness bar stacked cleanly below #overhangbar. */
function renderThicknessBar() {
  const bar = id('thicknessbar'),
    on = !!thickness && !editor && !openSheet;
  bar.hidden = !on;
  if (!on) {
    id('viewport').style.setProperty('--thickness', '0px');
    return;
  }
  // Built once while open so dragging the threshold slider never replaces it mid-drag.
  setHTML(
    'thicknessbar',
    `<span class="bar-group thickness-limit"><span class="bar-label">Thin walls</span><input id="thickness-slider" type="range" min="${MIN_WALL_MM}" max="${MAX_WALL_MM}" step="${WALL_STEP_MM}" aria-label="Minimum wall thickness in mm" title="Flag walls thinner than this threshold (${MIN_WALL_MM}–${MAX_WALL_MM} mm)"><span id="thickness-mm" class="thickness-mm"></span></span><span class="bar-group thickness-meta"><span class="thickness-presets" role="group" aria-label="Minimum wall thickness presets">${WALL_PRESETS.map(
      (v) =>
        `<button data-thickness-preset="${v.toFixed(1)}" aria-pressed="false" title="Set minimum wall thickness to ${v.toFixed(1)} mm">${v.toFixed(1)}</button>`
    ).join('')}</span><span id="thickness-summary" class="thickness-summary" role="status"><i class="thickness-dot" aria-hidden="true"></i><span id="thickness-text"></span></span><button class="thickness-off" data-action="thickness-off" title="Hide wall thickness analysis">Off</button></span>`
  );
  id('thickness-slider').value = String(thickness.minMm);
  id('thickness-mm').textContent = formatWallMm(thickness.minMm);
  for (const btn of bar.querySelectorAll('[data-thickness-preset]')) {
    const active = Math.abs(Number(btn.dataset.thicknessPreset) - thickness.minMm) < 1e-6;
    btn.classList.toggle('on', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  }
  const summaryEl = id('thickness-summary'),
    textEl = id('thickness-text'),
    res = thicknessResult,
    summaryText = formatThicknessSummary(res);
  if (textEl.textContent !== summaryText) textEl.textContent = summaryText;
  const hasCritical = (res?.criticalTriangles ?? 0) > 0,
    hasThin = (res?.thinTriangles ?? 0) > 0;
  summaryEl.classList.toggle('critical', hasCritical);
  summaryEl.classList.toggle('warning', !hasCritical && hasThin);
  summaryEl.classList.toggle('clear', !hasThin);
  const affectedList = (res?.parts ?? [])
    .filter((p) => p.thin)
    .map((p) => `${p.name} (${formatWallMm(p.thinnestMm)})`)
    .join(', ');
  summaryEl.title = hasThin
    ? `Walls under ${formatWallMm(thickness.minMm)} (critical < ${formatWallMm(thickness.minMm * CRITICAL_RATIO)}). Thinnest: ${formatWallMm(res.thinnestMm)}. Affected: ${affectedList}.${res?.coarse ? ` Sampling capped at ~${fmt(res.sampleMm, 1)} mm on large thin faces.` : ''} Hover or tap over the model for local wall thickness.`
    : res?.coarse
    ? `No walls under ${formatWallMm(thickness.minMm)} found at ~${fmt(res.sampleMm, 1)} mm sampling pitch (thinnest measured: ${formatWallMm(res?.thinnestMm)}). Smaller thin features may exist; hover or tap to probe exact local thickness.`
    : `All measured walls are at least ${formatWallMm(thickness.minMm)} (thinnest: ${formatWallMm(res?.thinnestMm)}). Hover or tap over the model for local wall thickness.`;
  id('viewport').style.setProperty('--thickness', `${bar.offsetHeight + 8}px`);
}
id('thicknessbar').addEventListener('input', (e) => {
  if (e.target.id === 'thickness-slider' && thickness) setThickness({ minMm: +e.target.value });
});
id('thicknessbar').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-thickness-preset]');
  if (btn && thickness) setThickness({ minMm: Number(btn.dataset.thicknessPreset) });
});
/** Clears draft angle analysis state without refreshing the scene. */
function clearDraftAngleState() {
  if (!draftAngle) return false;
  draftAngle = draftAngleResult = draftHover = null;
  view.draftAngles(null);
  renderToggles();
  renderDraftBar();
  return true;
}
/** Sorts the solids in the picture (`raw`, where they truly stand) by draft and colours them. */
function measureDraft(raw, d = viewDoc()) {
  draftAngleResult = analyzeDraft(raw, { ...draftAngle, partName: (pid) => partById(d, pid)?.name ?? pid });
  view.draftAngles(draftAngleResult.byBody);
  if (!draftHover) return;
  // The surface last pointed at is judged anew by the direction and the limit there are now.
  const b = view.pickBodies.find((x) => x.id === draftHover.body && x.key === draftHover.key),
    slope = b && probeDraftAt(b.mesh, b.matrix, draftHover.point, draftHover.tri, draftAngle);
  draftHover = slope ? { ...draftHover, ...slope, world: b.matrix ? Mat.point(b.matrix, draftHover.point) : draftHover.point } : null;
}
/**
 * Turns draft angle analysis on (`{ minAngle, axis }`), updates its settings, or (`null`) turns it off.
 * Pure display mode: never saved in the project, never in Undo, never affects STL/STEP/3MF exports.
 * It covers whole parts, in the colours the other checks warn with: Overhangs, Thin walls, Interference, Clearance
 * and Holes are put away, and it when one of them is opened.
 */
function setDraftAngle(next) {
  if (!next) {
    clearDraftAngleState();
    return null;
  }
  const raw = shownScene(store.state.build?.bodies ?? [], viewDoc());
  if (editor || openSheet || !raw.length) return null;
  clearOverhangState();
  clearThicknessState();
  clearFitChecks();
  clearHolesState();
  draftAngle = {
    minAngle: clampDraftAngle(next.minAngle ?? draftAngle?.minAngle ?? DEFAULT_DRAFT_ANGLE),
    axis: normalizeDraftAxis(next.axis ?? draftAngle?.axis ?? DEFAULT_DRAFT_AXIS),
  };
  measureDraft(raw);
  view.dirty();
  renderToggles();
  renderDraftBar();
  return draftAngle;
}
/** Compact draft angle bar stacked below the other analysis bars. */
function renderDraftBar() {
  const bar = id('draftbar'),
    on = !!draftAngle && !editor && !openSheet;
  bar.hidden = !on;
  if (!on) {
    id('viewport').style.setProperty('--draft', '0px');
    return;
  }
  // Built once while open so dragging the slider never replaces it mid-drag.
  setHTML(
    'draftbar',
    `<span class="bar-group thickness-limit"><span class="bar-label">Draft</span><input id="draft-slider" type="range" min="${MIN_DRAFT_ANGLE}" max="${MAX_DRAFT_ANGLE}" step="${DRAFT_STEP}" aria-label="Minimum draft angle in degrees" title="Least draft a side wall must have (${MIN_DRAFT_ANGLE}°–${MAX_DRAFT_ANGLE}°)"><span id="draft-deg" class="thickness-mm"></span></span><span class="bar-group draft-choices"><span class="thickness-presets" role="group" aria-label="Minimum draft angle presets">${DRAFT_PRESETS.map(
      (v) => `<button data-draft-preset="${v}" aria-pressed="false" title="Set minimum draft to ${v}°">${v}°</button>`
    ).join('')}</span><span class="thickness-presets draft-dir" role="group" aria-label="Pull direction">${DRAFT_AXES.map(
      (ax) => `<button data-draft-axis="${ax}" aria-pressed="false" title="${esc(PULL_DIRECTIONS[ax].hint)}">${esc(PULL_DIRECTIONS[ax].label)}</button>`
    ).join('')}</span></span><span class="bar-group draft-meta"><span id="draft-summary" class="draft-summary" role="status">${[
      ['undercut', 'Undercut'],
      ['insufficient', 'Steep'],
      ['positive', 'OK'],
    ]
      .map(([tier, label]) => `<span class="draft-tier ${tier}" data-draft-tier="${tier}"><i aria-hidden="true"></i>${label} <b></b></span>`)
      .join('')}</span><button class="thickness-off" data-action="draft-off" title="Hide draft angle analysis">Off</button></span>`
  );
  const { minAngle, axis } = draftAngle,
    limit = formatDraftLimit(minAngle),
    res = draftAngleResult,
    press = (btn, active) => {
      btn.classList.toggle('on', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    };
  id('draft-slider').value = String(minAngle);
  id('draft-deg').textContent = limit;
  for (const btn of bar.querySelectorAll('[data-draft-preset]')) press(btn, Math.abs(Number(btn.dataset.draftPreset) - minAngle) < 1e-6);
  for (const btn of bar.querySelectorAll('[data-draft-axis]')) press(btn, btn.dataset.draftAxis === axis);
  const means = {
    undercut: 'Faces that lean the wrong way and lock the part in the mould',
    insufficient: `Side walls with less than ${limit} draft, vertical ones among them`,
    positive: `Side walls with at least ${limit} draft`,
  };
  for (const el of bar.querySelectorAll('[data-draft-tier]')) {
    const tier = el.dataset.draftTier,
      { areaMm2, share } = res[tier],
      says = formatDraftShare(share),
      parts = res.parts.filter((p) => p[tier].areaMm2 > 0).map((p) => `${p.name} (${formatAreaCm2(p[tier].areaMm2)})`),
      text = el.querySelector('b');
    if (text.textContent !== says) text.textContent = says;
    el.classList.toggle('none', !(areaMm2 > 0));
    el.title = `${means[tier]}, pulled along ${PULL_DIRECTIONS[axis].label}: ${formatAreaCm2(areaMm2)}, ${says} of the side faces.${tier !== 'positive' && parts.length ? ` ${parts.join(', ')}.` : ''} Flat tops and bottoms are not counted.`;
  }
  id('viewport').style.setProperty('--draft', `${bar.offsetHeight + 8}px`);
}
id('draftbar').addEventListener('input', (e) => {
  if (e.target.id === 'draft-slider' && draftAngle) setDraftAngle({ minAngle: +e.target.value });
});
id('draftbar').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-draft-preset], [data-draft-axis]');
  if (!btn || !draftAngle) return;
  setDraftAngle(btn.dataset.draftAxis ? { axis: btn.dataset.draftAxis } : { minAngle: Number(btn.dataset.draftPreset) });
});
/** Clears interference inspection mode without refreshing the scene (caller refreshes if needed). */
function clearInterferenceState() {
  if (!interference) return false;
  interferenceSeq++;
  interference = null;
  view.interference(null);
  renderToggles();
  renderInterferenceBar();
  return true;
}
/** Drops stale 3D interference meshes during live drags/edits until the model settles. */
function markInterferenceStale() {
  if (!interference) return;
  interferenceSeq++;
  interference = { ...interference, status: 'stale', pairs: [], unchecked: [], activeIndex: null, error: '' };
  view.interference(null);
  renderInterferenceBar();
}
/** Runs an exact assembled-solid interference check in the kernel worker and highlights overlaps in 3D. */
async function runInterferenceCheck() {
  if (anim?.playing) pauseAnimation();
  const d = viewDoc(),
    raw = shownScene(store.state.build?.bodies ?? [], d);
  if (alone || editor || draft || openSheet || !canCheckInterference(raw)) {
    clearInterferenceState();
    return null;
  }
  const exploded = clearExplodeState();
  clearClearanceState();
  clearDraftAngleState();
  clearHolesState();
  const seq = ++interferenceSeq;
  interference = {
    status: 'checking',
    pairs: [],
    unchecked: [],
    totalVolume: 0,
    checkedSolids: raw.length,
    checkedPairs: 0,
    activeIndex: null,
    error: '',
    doc: d,
  };
  view.interference(null);
  renderToggles();
  renderInterferenceBar();
  if (exploded) refreshScene();
  try {
    const res = await store.kernel.checkInterference(d, { mesh: true, cancellable: true });
    if (seq !== interferenceSeq || !interference) return null;
    if (res?.status === 'superseded') {
      markInterferenceStale();
      return null;
    }
    const dNow = viewDoc(),
      rawNow = shownScene(store.state.build?.bodies ?? [], dNow);
    if (alone || editor || draft || openSheet || !canCheckInterference(rawNow)) {
      clearInterferenceState();
      return null;
    }
    interference = {
      status: 'ready',
      pairs: res.pairs,
      unchecked: res.unchecked ?? [],
      totalVolume: res.totalVolume,
      checkedSolids: res.checkedSolids,
      checkedPairs: res.checkedPairs,
      activeIndex: null,
      error: '',
      doc: dNow,
    };
    view.interference(res.pairs, null);
    renderToggles();
    renderInterferenceBar();
    return res;
  } catch (e) {
    if (seq !== interferenceSeq || !interference) return null;
    interference = {
      status: 'error',
      pairs: [],
      unchecked: [],
      totalVolume: 0,
      checkedSolids: 0,
      checkedPairs: 0,
      activeIndex: null,
      error: e?.message || 'Interference check failed.',
      doc: d,
    };
    view.interference(null);
    renderToggles();
    renderInterferenceBar();
    return null;
  }
}
/** Focuses a specific interference pair in the 3D view and frames its overlap volume. */
function focusInterference(idx) {
  if (!interference || interference.status !== 'ready') return;
  const hit = interference.pairs[idx];
  if (!hit) return;
  interference = { ...interference, activeIndex: idx };
  view.interference(interference.pairs, idx);
  view.fit([padFocusBox(hit.bbox)]);
  renderInterferenceBar();
}
/** Compact result card under the view bar (or under the cut/overhang bars) while Interference is open. */
function renderInterferenceBar() {
  const bar = id('interferencebar'),
    on = !!interference && !editor && !alone && !draft && !openSheet;
  id('viewport').classList.toggle('interfering', on);
  bar.hidden = !on;
  if (!on) {
    id('viewport').style.setProperty('--interference', '0px');
    return;
  }
  const activeEl = bar.contains(document.activeElement) ? document.activeElement : null,
    focusIdx = activeEl?.dataset?.interferenceIdx,
    focusAction = activeEl?.dataset?.action;
  const unchecked = interference.unchecked ?? [];
  let html;
  if (interference.status === 'checking') {
    html = `<div class="interference-head"><span class="interference-dot checking" aria-hidden="true"></span><span class="interference-title">Checking interference…</span><button class="interference-done" data-action="interference-off" title="Close interference check">Done</button></div>`;
  } else if (interference.status === 'stale') {
    const busyMove = !!(mover || jointDrag || anim?.playing);
    html = `<div class="interference-head"><span class="interference-dot checking" aria-hidden="true"></span><span class="interference-title">${busyMove ? 'Moving part…' : 'Model changed'}</span>${busyMove ? '' : '<button data-action="interference-recheck" title="Run interference check again">Re-check</button>'}<button class="interference-done" data-action="interference-off" title="Close interference check">Done</button></div>`;
  } else if (interference.status === 'error') {
    html = `<div class="interference-head"><span class="interference-dot hit" aria-hidden="true"></span><span class="interference-title">${esc(interference.error)}</span><button data-action="interference-recheck" title="Try interference check again">Retry</button><button class="interference-done" data-action="interference-off" title="Close interference check">Done</button></div>`;
  } else if (!interference.pairs.length && !unchecked.length) {
    html = `<div class="interference-head"><span class="interference-dot clear" aria-hidden="true"></span><span class="interference-title">No interferences found</span><button class="interference-done" data-action="interference-off" title="Close interference check">Done</button></div>`;
  } else if (!interference.pairs.length) {
    const u = unchecked.length,
      rows = unchecked
        .map((p) => `<div class="interference-warn-row"><span class="interference-pair">${esc(pairLabel(p))}</span><span class="interference-warn-tag">not checked</span></div>`)
        .join('');
    html = `<div class="interference-head"><span class="interference-dot checking" aria-hidden="true"></span><span class="interference-title">${u} ${u === 1 ? 'pair' : 'pairs'} could not be checked</span><button class="interference-done" data-action="interference-off" title="Close interference check">Done</button></div><div class="interference-list">${rows}</div>`;
  } else {
    const n = interference.pairs.length,
      u = unchecked.length,
      rows = interference.pairs
        .map((p, i) => {
          const active = interference.activeIndex === i;
          return `<button type="button" class="interference-row${active ? ' active' : ''}" data-interference-idx="${i}" aria-pressed="${active ? 'true' : 'false'}" title="Focus this interference in the 3D view"><span class="interference-pair">${esc(pairLabel(p))}</span><span class="interference-vol">${formatInterferenceVolume(p.volume)}</span></button>`;
        })
        .join(''),
      warn = u
        ? `<div class="interference-warn-note">${u} ${u === 1 ? 'pair' : 'pairs'} could not be checked</div>`
        : '';
    html = `<div class="interference-head"><span class="interference-dot hit" aria-hidden="true"></span><span class="interference-title"><b>${n} ${n === 1 ? 'interference' : 'interferences'}</b> · ${formatInterferenceVolume(interference.totalVolume)}</span><button class="interference-done" data-action="interference-off" title="Close interference check">Done</button></div><div class="interference-list">${rows}${warn}</div>`;
  }
  setHTML('interferencebar', html);
  if (activeEl) {
    const nextFocus =
      (focusIdx !== undefined && bar.querySelector(`[data-interference-idx="${CSS.escape(focusIdx)}"]`)) ||
      (focusAction && bar.querySelector(`[data-action="${CSS.escape(focusAction)}"]`)) ||
      bar.querySelector('.interference-done');
    nextFocus?.focus({ preventScroll: true });
  }
  const h = bar.offsetHeight;
  id('viewport').style.setProperty('--interference', h > 0 ? `${h + 8}px` : '0px');
}
id('interferencebar').addEventListener('click', (e) => {
  const row = e.target.closest('[data-interference-idx]');
  if (row) focusInterference(+row.dataset.interferenceIdx);
});
// Clearance: which of the visible solids are nearer to each other than a printer can keep apart, and where.
// A way of looking, like Interference, whose card it shares: only one of the two is open. Unlike it, it also
// looks at one part alone, and is offered for a single solid, to say that there is nothing to compare.
const canClearance = (raw) => !editor && !draft && !openSheet && raw.length > 0;
/** The solids for the kernel: which they are and where they stand; it has their shapes. */
const solidsToCompare = (raw) => raw.map(({ id, source, part, instance, matrix }) => ({ id, part, matrix, ...(instance ? { source, instance } : {}) }));
/** Closes Clearance without making the picture again (the caller does that where it is needed). */
function clearClearanceState() {
  if (!clearance) return false;
  clearanceSeq++;
  clearance = null;
  view.clearance(null);
  renderToggles();
  renderClearanceBar();
  return true;
}
/** Measures what is in the picture against the limit, and lists the pairs under it. */
async function runClearanceCheck(minMm = clearance?.minMm ?? DEFAULT_CLEARANCE_MM) {
  if (clearance && (mover || jointDrag)) {
    // another limit while a part is in the hand: kept, and measured when the part is let go of (recheckFit)
    clearance = { ...clearance, minMm };
    markClearanceStale();
    return;
  }
  if (anim?.playing) pauseAnimation();
  const d = viewDoc(),
    raw = shownScene(store.state.build?.bodies ?? [], d);
  if (!canClearance(raw)) {
    clearClearanceState();
    return;
  }
  const exploded = clearExplodeState();
  clearInterferenceState();
  clearDraftAngleState();
  clearHolesState();
  const seq = ++clearanceSeq,
    show = (next) => {
      clearance = { minMm, pairs: [], unchecked: [], solids: raw.length, activeIndex: null, error: '', ...next };
      view.clearance(null);
      renderToggles();
      renderClearanceBar();
    };
  show({ status: raw.length < 2 ? 'ready' : 'checking' });
  if (exploded) refreshScene();
  if (raw.length < 2) return;
  try {
    const roll = store.state.roll ?? null,
      res = await store.kernel.checkClearance(d, { minMm, solids: solidsToCompare(raw), cancellable: true, ...(roll ? { roll } : {}) });
    if (seq !== clearanceSeq) return;
    if (res.status === 'superseded') show({ status: 'stale' });
    else show({ status: 'ready', pairs: res.pairs, unchecked: res.unchecked });
  } catch (e) {
    if (seq === clearanceSeq) show({ status: 'error', error: e?.message || 'The clearances could not be measured.' });
  }
}
/** What was measured no longer holds: a part is being moved, or the model is being built again. */
function markClearanceStale() {
  if (!clearance) return;
  clearanceSeq++;
  clearance = { ...clearance, status: 'stale', pairs: [], unchecked: [], activeIndex: null, error: '' };
  view.clearance(null);
  renderClearanceBar();
}
/** Interference and Clearance follow the model together: closed, out of date, or measured again. */
function clearFitChecks() {
  clearInterferenceState();
  clearClearanceState();
}
function markFitStale() {
  markInterferenceStale();
  markClearanceStale();
}
function recheckFit() {
  if (store.state.busy || editor || draft) return;
  if (interference && !alone) runInterferenceCheck();
  if (clearance) runClearanceCheck();
}
/** Shows a pair of the list: the two parts coloured, the line between their nearest points, seen from the side. */
function focusClearance(index) {
  const hit = clearance?.pairs[index];
  if (!hit) return;
  clearance = { ...clearance, activeIndex: index };
  view.clearance(hit);
  renderClearanceBar();
  view.view = { ...view.view, quat: lookAcross(view.view.quat, hit) };
  view.fit([clearanceFocusBox(hit)]);
  besideCard('clearancebar');
}
/** Where a card lies over or close to the middle, what was just framed goes into the larger room under it or beside it. */
function besideCard(name) {
  const bar = id(name),
    { w, h } = view.vp,
    right = bar.offsetLeft + bar.offsetWidth,
    under = bar.offsetTop + bar.offsetHeight;
  if (right + 70 > w / 2 && under + 70 > h / 2) {
    if (w - right > 200) view.view = VM.pan(view.view, view.vp, right / 2, 0);
    else if (h - under > 100) view.view = VM.pan(view.view, view.vp, 0, under / 2);
  }
}
/** The card of Clearance: the limit, and the pairs under it, tightest first. The field is never replaced while it is typed in. */
function renderClearanceBar() {
  const bar = id('clearancebar'),
    on = !!clearance && !editor && !draft && !openSheet;
  bar.hidden = !on;
  if (!on) {
    id('viewport').style.setProperty('--clearance', '0px');
    return;
  }
  const { status, pairs, unchecked, solids, minMm, activeIndex } = clearance,
    n = pairs.length,
    u = unchecked.length,
    moving = !!(mover || jointDrag || anim?.playing),
    limit = `${fmt(minMm, 3)} mm`,
    uncheckedText = `${u} ${u === 1 ? 'pair' : 'pairs'} could not be measured`,
    title =
      status === 'checking'
        ? 'Measuring clearances…'
        : status === 'stale'
        ? moving
          ? 'Moving part…'
          : 'Model changed'
        : status === 'error'
        ? esc(clearance.error)
        : solids < 2
        ? 'Only one visible solid'
        : n
        ? `<b>${n} ${n === 1 ? 'pair' : 'pairs'}</b> under ${limit}`
        : u
        ? uncheckedText
        : `All parts clear ${limit}`;
  setHTML('clearance-title', title);
  id('clearance-title').title = id('clearance-title').textContent;
  id('clearance-dot').className = `interference-dot ${status === 'error' || n ? 'hit' : status === 'ready' && !u && solids > 1 ? 'clear' : 'checking'}`;
  id('clearance-recheck').hidden = !(status === 'error' || (status === 'stale' && !moving));
  setHTML('clearance-presets', CLEARANCE_PRESETS.map((v) => `<button data-clearance="${v}" title="Parts should be at least ${v} mm apart">${v}</button>`).join(''));
  for (const b of bar.querySelectorAll('[data-clearance]')) {
    b.classList.toggle('on', +b.dataset.clearance === minMm);
    b.setAttribute('aria-pressed', String(+b.dataset.clearance === minMm));
  }
  const field = id('clearance-mm');
  if (document.activeElement !== field) {
    field.value = fmt(minMm, 3);
    field.classList.remove('bad');
  }
  const list = id('clearance-list'),
    focused = list.contains(document.activeElement) ? document.activeElement.dataset.clearanceIdx : undefined,
    row = (p, i) => {
      const names = pairLabel(p).split(' ↔ '),
        label = names.length === 2 && p.partA !== p.partB ? `<span class="side-a">${esc(names[0])}</span> ↔ <span class="side-b">${esc(names[1])}</span>` : esc(pairLabel(p));
      return `<button type="button" class="interference-row clearance-row${i === activeIndex ? ' active' : ''}" data-clearance-idx="${i}" aria-pressed="${i === activeIndex}" title="Show where ${esc(pairLabel(p))} are nearest"><span class="interference-pair">${label}</span><span class="clearance-gap${p.status === 'tight' ? '' : ' contact'}">${clearanceText(p)}</span></button>`;
    };
  setHTML(
    'clearance-list',
    status !== 'ready'
      ? ''
      : solids < 2
      ? '<div class="clearance-note">Clearance compares parts with each other. Show at least two.</div>'
      : pairs.map(row).join('') +
        unchecked.map((p) => `<div class="interference-warn-row"><span class="interference-pair">${esc(pairLabel(p))}</span><span class="interference-warn-tag">not measured</span></div>`).join('')
  );
  list.hidden = !list.childElementCount;
  if (focused !== undefined) (list.querySelector(`[data-clearance-idx="${focused}"]`) ?? bar.querySelector('.interference-done')).focus({ preventScroll: true });
  id('viewport').style.setProperty('--clearance', `${bar.offsetHeight + 8}px`);
}
id('clearancebar').addEventListener('click', (e) => {
  const preset = e.target.closest('[data-clearance]'),
    row = e.target.closest('[data-clearance-idx]');
  if (preset && clearance) runClearanceCheck(+preset.dataset.clearance);
  else if (row) focusClearance(+row.dataset.clearanceIdx);
});
id('clearance-mm').addEventListener('input', (e) => e.target.classList.toggle('bad', !validClearance(parseNumber(e.target.value))));
id('clearance-mm').addEventListener('change', (e) => {
  const v = Math.round(parseNumber(e.target.value) * 1000) / 1000; // as it is written in the card
  if (!clearance) return;
  if (validClearance(v)) {
    if (v !== clearance.minMm) runClearanceCheck(v);
  } else {
    toast(`Enter a clearance from ${MIN_CLEARANCE_MM} to ${MAX_CLEARANCE_MM} mm.`);
    e.target.value = fmt(clearance.minMm, 3);
    e.target.classList.remove('bad');
  }
});
id('clearance-mm').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') e.target.blur();
});
// Holes: a table of the cylindrical holes in the picture, and where each is. A way of looking that shares the card of
// Interference and Clearance: one of the three is open. The numbers are of the pose the project has (printedScene), as
// inspect_holes gives them; the walls and axes are drawn where the picture has the parts.
/** Closes Holes without making the picture again: only the marks go. */
function clearHolesState() {
  if (!holes) return false;
  holes = null;
  holesMarked = { key: '', meshes: [] }; // holds on to no mesh of a project that is closed
  view.holes(null);
  renderToggles();
  renderHolesBar();
  return true;
}
/** The holes that are chosen: one, or those of a group. */
function chosenHoles() {
  const a = holes?.active;
  if (!a) return [];
  const ids = a.group ? holes.res.groups.find((g) => g.key === a.group)?.holes ?? [] : [a.hole];
  return holes.res.holes.filter((h) => ids.includes(h.id));
}
/** The solids Holes looks at: those in the picture, or of them the part (or what is in the group) it was opened for. */
function solidsWithHoles(part) {
  const raw = printedScene();
  if (!part) return raw;
  const d = printedDoc(),
    inside = new Set([part, ...(partById(d, part)?.group ? descendantsOf(d, part) : [])]);
  return raw.filter((b) => inside.has(b.part));
}
/** Lists the holes of what is in the picture now, keeps what was chosen if it is still there, and marks them in the model. */
function measureHoles() {
  const d = printedDoc(),
    was = chosenHoles()[0],
    part = holes.part && partById(d, holes.part) ? holes.part : null,
    res = analyzeHoles(solidsWithHoles(part), { partName: (pid) => partById(d, pid)?.name ?? pid });
  let active = holes.active;
  if (active?.group && !res.groups.some((g) => g.key === active.group)) active = null;
  if (active?.hole) {
    // faces are numbered anew when the solid is built again: then the hole is the one of that size in the same place
    // (never the one that has got its number, which may be another hole)
    // A part that is turned over may have the ends of a through hole change places: which is the first is a matter of up.
    const at = (p, q) => Math.hypot(...p.map((v, i) => v - q[i])) < 1e-3,
      now =
        was &&
        res.holes.find(
          (h) => h.body === was.body && Math.abs(h.diameter - was.diameter) < 1e-3 && (at(h.local.a, was.local.a) || (h.through && at(h.local.a, was.local.b) && at(h.local.b, was.local.a)))
        );
    active = now ? { hole: now.id } : null;
  }
  holes = { part, active, res };
  markHoles();
}
let holesMarked = { key: '', meshes: [] }; // what markHoles() last gave the view
function markHoles() {
  const chosen = chosenHoles(),
    solids = new Map(view.pickBodies.map((b) => [b.id, b])),
    marks = (chosen.length ? chosen : holes.res.holes).flatMap((h) => {
      const b = solids.get(h.body);
      return b ? [{ body: h.body, mesh: b.mesh, faces: h.marked, ...h.local, ...(chosen.length === 1 ? { text: sizeText(h) } : {}) }] : [];
    }),
    // the view keeps its buffers while the same walls of the same meshes are marked, as when a part is dragged; a
    // rebuild gives new meshes, also of solids it did not change
    key = JSON.stringify([!!chosen.length, marks.map(({ mesh, ...m }) => m)]),
    meshes = marks.map((m) => m.mesh);
  if (view.holesShown && key === holesMarked.key && meshes.every((m, i) => m === holesMarked.meshes[i])) return;
  holesMarked = { key, meshes };
  view.holes({ chosen: !!chosen.length, marks });
}
/** Opens Holes, for everything in the picture or for one part or group; null closes it. Answers whether it is open. */
function setHoles(next) {
  if (!next) {
    clearHolesState();
    return false;
  }
  if (!canClearance(shownScene(store.state.build?.bodies ?? [], viewDoc()))) return false;
  clearFitChecks();
  clearDraftAngleState();
  holes = { part: next.part ?? null, active: null, res: null };
  measureHoles();
  renderToggles();
  renderHolesBar();
  return true;
}
/** Chooses a hole or a group of the list: { hole } or { group }. */
function chooseHoles(active) {
  holes = { ...holes, active };
  markHoles();
  renderHolesBar();
  id('holes-list').querySelector('.active')?.scrollIntoView({ block: 'nearest' });
  frameHoles();
}
/** Frames what is chosen, where the picture has it (Explode, a paused Animate), a single hole seen from the side. */
function frameHoles() {
  const solids = new Map(view.pickBodies.map((b) => [b.id, b])),
    at = chosenHoles().flatMap((h) => {
      const b = solids.get(h.body),
        in3d = (p) => (b.matrix ? Mat.point(b.matrix, p) : p);
      return b ? [{ a: in3d(h.local.a), b: in3d(h.local.b), r: h.local.r }] : [];
    });
  if (!at.length) return;
  // it compares the camera with the one it left: with the sheet's framing taken off (underSheet)
  underSheet(() => {
    // on a small screen Done gives the camera from before back, also when opening the card did not move it
    const before = barCamera ? givenBack(view.view, barCamera) : smallView.matches ? view.view : null;
    if (section) {
      const left = at.filter(({ a, b }) => keptOf(a, b, halfSpace(section))).length;
      if (!left) {
        setSection(null);
        hint('Section is off: it had cut away what you chose.', 'Section is off');
      } else if (left < at.length) hint(`Section hides ${at.length - left} of these ${at.length} holes. Whole shows them all.`, `Section hides ${at.length - left} of ${at.length}: Whole shows all`);
    }
    if (at.length === 1) view.view = { ...view.view, quat: lookAcross(view.view.quat, { pointA: at[0].a, pointB: at[0].b, distance: 1 }) };
    const boxes = at.map(({ a, b, r }) => holeFocusBox(a, b, r)),
      corners = at.flatMap(({ a, b }) => [a, b]);
    view.fit(boxes);
    besideCard('holesbar');
    // the holes of a size may lie far apart: none of them stays behind the card
    const bar = id('holesbar'),
      w = view.vp.w,
      h = overSheet(), // a phone's open sheet is the lower edge
      right = bar.offsetLeft + bar.offsetWidth,
      under = bar.offsetTop + bar.offsetHeight,
      [[x0], [y0]] = outlineOf(corners, view.view);
    if (x0 < right + 16 && y0 < under + 16) {
      if (w - right > 200) view.view = frameWithin(corners, { left: right + 40, right: w - 40, top: bar.offsetTop + 30, bottom: h - 40 }, view.view);
      else if (h - under > 100) view.view = frameWithin(corners, { left: 40, right: w - 40, top: under + 30, bottom: h - 30 }, view.view);
    }
    // nor behind a phone's open sheet
    if (h < view.vp.h && h - under > 100 && outlineOf(corners, view.view)[1][1] > h - 20)
      view.view = frameWithin(corners, { left: 40, right: w - 40, top: under + 30, bottom: h - 30 }, view.view);
    if (before) barCamera = { before, after: view.view, detail: true };
  });
}
/** The card of Holes: each size once, and under the one that is chosen its holes. */
function renderHolesBar() {
  const bar = id('holesbar'),
    on = !!holes && !editor && !draft && !openSheet;
  bar.hidden = !on;
  if (!on) {
    id('viewport').style.setProperty('--holes', '0px');
    return;
  }
  const { res, active, part } = holes,
    n = res.holes.length,
    byId = new Map(res.holes.map((h) => [h.id, h])),
    of = part ? ` in ${esc(partById(printedDoc(), part)?.name ?? '')}` : '',
    list = id('holes-list'),
    focused = list.contains(document.activeElement) ? document.activeElement.dataset.holeRow : undefined,
    ref = (r) => (r ? `<span class="hole-ref" title="${r.use === 'tap' ? `Tap drill for ${r.thread}: Ø ${r.nominal_mm} mm` : `ISO 273 ${r.fit} clearance for ${r.thread}: Ø ${r.nominal_mm} mm`}${r.socket_head ? '. The counterbore takes a socket head cap screw (ISO 4762)' : ''}. Only a reference: the model does not say which screw is meant.">${esc(r.text)}</span>` : ''),
    row = (key, chosen, kind, title, main, sub, more = '') =>
      `<button type="button" class="interference-row hole-row ${kind}${chosen ? ' active' : ''}" data-hole-row="${esc(key)}" aria-pressed="${chosen}"${more} title="${esc(title)}"><span class="hole-main">${main}</span><span class="hole-sub">${sub}</span></button>`,
    single = (h, kind = '') =>
      kind
        ? row(`h ${h.id}`, active?.hole === h.id, kind, `Show this hole: ${holeText(h)}, its middle ${placeText(h)}`, `<span>${esc(h.name)}</span><span>${fmt(h.depth, 2)} mm deep</span>`, `<span>${esc(placeText(h))}</span>`)
        : row(`h ${h.id}`, active?.hole === h.id, '', `Show this hole: ${holeText(h)}, its middle ${placeText(h)}`, `<b>${esc(sizeText(h))}</b>${ref(h.reference)}`, `<span>${esc(typeText(h))}</span><span>${esc(`${h.name} ${placeText(h)}`)}</span>`);
  setHTML('holes-title', n ? `<b>${n} ${n === 1 ? 'hole' : 'holes'}</b>${res.groups.length > 1 ? ` · ${res.groups.length} sizes` : ''}${of}` : `No cylindrical holes in ${part ? of.slice(4) : 'visible parts'}`);
  id('holes-title').title = id('holes-title').textContent;
  id('holes-focus').hidden = !chosenHoles().length;
  id('holes-csv').hidden = !n;
  setHTML(
    'holes-list',
    res.groups
      .map((g) => {
        const mine = g.holes.map((x) => byId.get(x));
        if (g.count === 1) return single(mine[0]);
        const open = active?.group === g.key || g.holes.includes(active?.hole),
          names = [...new Set(mine.map((h) => h.name))];
        return (
          row(`g ${g.key}`, active?.group === g.key, 'group', `Show these ${g.count} holes`, `<b><i>${g.count}×</i> ${esc(sizeText(g))}</b>${ref(g.reference)}`, `<span>${esc(typeText(g))}</span><span>${esc(names.length > 2 ? `${names.length} parts` : names.join(', '))}</span>`, ` aria-expanded="${open}"`) +
          (open ? mine.map((h) => single(h, 'member')).join('') : '')
        );
      })
      .join('')
  );
  list.hidden = !n;
  if (focused !== undefined) ([...list.children].find((x) => x.dataset.holeRow === focused) ?? bar.querySelector('.interference-done')).focus({ preventScroll: true });
  id('viewport').style.setProperty('--holes', `${bar.offsetHeight + 8}px`);
}
id('holes-list').addEventListener('click', (e) => {
  const key = e.target.closest('[data-hole-row]')?.dataset.holeRow;
  if (key && holes) chooseHoles(key[0] === 'g' ? { group: key.slice(2) } : { hole: key.slice(2) });
});
/** The half that is nearer the eye is the one to take away: the cut then faces the person. */
function flipFor(plane) {
  return VM.basis(view.view).back[SECTION_PLANES[plane]] < 0;
}
/** The plane that is most square to the way the person looks; from a corner, the upright one across the view. */
function planeForView() {
  const back = VM.basis(view.view).back.map(Math.abs);
  let best = 'XZ';
  for (const plane of ['YZ', 'XY']) if (back[SECTION_PLANES[plane]] > back[SECTION_PLANES[best]] + 0.05) best = plane;
  return best;
}
// The reading and both commands use the same pose. Explode extends the slider's reach only.
const sectionSolids = () => shownScene(store.state.build?.bodies ?? [], viewDoc());
function measureSectionBar() {
  const bar = id('sectionbar'), h = bar.offsetHeight;
  id('viewport').style.setProperty('--section', h ? `${h + parseFloat(getComputedStyle(bar).marginBottom)}px` : '0px');
}

function renderSectionBar() {
  const bar = id('sectionbar');
  bar.hidden = !section || !!editor;
  if (bar.hidden) return;
  const solids = sectionSolids();
  // Keep the controls through drags and typed changes, even when the reach or the answer changes.
  setHTML(
    'sectionbar',
    `<span class="bar-group section-plane"><span class="bar-label">Cut along</span>${Object.keys(SECTION_PLANES)
      .map((p) => `<button data-action="section-${p}" data-on="${p}" title="Cut along the ${p} plane. The cut moves along ${'xyz'[SECTION_PLANES[p]]}.">${p}</button>`)
      .join('')}<input id="section-slider" type="range" aria-label="Cut position in mm" title="Drag here, or drag the arrow on the cut in the view."></span>
    <span class="bar-group section-position"><label class="bar-field"><span id="section-axis"></span><input id="section-at" inputmode="decimal" title="Position in mm. Type a number or arithmetic, then Enter."></label><button data-action="section-flip" data-on="flip" title="Show the other half">Flip</button><button data-action="section-off" title="Put the model back whole">Whole</button></span>
    <span class="section-result"><output id="section-summary" for="section-at section-slider"></output>
      <button data-action="section-dxf" title="Download the section as 1:1 mm DXF">2D DXF</button>
      <button data-action="section-svg" title="Download the section as 1:1 mm SVG">2D SVG</button></span>`
  );
  for (const b of bar.querySelectorAll('[data-on]')) {
    const on = b.dataset.on === 'flip' ? section.flip : b.dataset.on === section.plane;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  }
  id('section-axis').textContent = sectionAxis(section) + ' =';
  if (sectionPointer === null) {
    const boxes = solids.map((b) => Mat.box(b.matrix, b.bbox));
    if (explode !== null) boxes.push(...shownBoxes());
    const reach = reachAlong(section.plane, boxes) ?? [-50, 50],
      room = Math.max(1, (reach[1] - reach[0]) * 0.05),
      lo = Math.min(Math.floor(reach[0] - room), Math.floor(section.at)),
      hi = Math.max(Math.ceil(reach[1] + room), Math.ceil(section.at)),
      step = [0.01, 0.05, 0.1, 0.5, 1, 5, 10].find((s) => (hi - lo) / s <= 400) ?? 10;
    Object.assign(id('section-slider'), { min: lo, max: hi, step, value: section.at });
  }
  if (document.activeElement !== id('section-at')) id('section-at').value = fmt(section.at);
  renderSectionResult(solids);
}

function renderSectionResult(solids) {
  sectionMeasuredAt = performance.now();
  const r = analyzeSection(solids, section),
    summary = id('section-summary'),
    empty = r.incomplete || !r.loops;
  summary.setAttribute('aria-live', anim?.playing || sectionDrag || sectionPointer !== null ? 'off' : 'polite');
  for (const b of id('sectionbar').querySelectorAll('.section-result button')) b.disabled = empty;
  if (empty) {
    summary.textContent = r.incomplete ? 'Open contour' : 'No cut';
    summary.title = r.incomplete ? 'Move the cut slightly to get a closed contour.' : r.approximate
      ? 'No outline on the display mesh. Move slightly away from the tangent and try again.'
      : 'Move the cut through a solid to measure or export it.';
    return;
  }
  const value = (n) => (n > 0 && n < 0.005 ? '<0.005' : fmt(n, 2)),
    area = r.area_mm2 >= 10000 ? `${value(r.area_mm2 / 100)} cm²` : `${value(r.area_mm2)} mm²`,
    measures = `Area ${r.approximate ? '≈' : ''}${area} · Perimeter ${value(r.perimeter_mm)} mm`,
    size = `${r.loops} ${r.loops === 1 ? 'loop' : 'loops'} · ${value(r.width_mm)} × ${value(r.height_mm)} mm`;
  if (!summary.childElementCount) summary.replaceChildren(document.createElement('span'), document.createElement('span'));
  if (summary.firstChild.textContent !== measures) summary.firstChild.textContent = measures;
  if (summary.lastChild.textContent !== size) summary.lastChild.textContent = size;
  summary.title = `${fmt(r.area_mm2)} mm² (${fmt(r.area_mm2 / 100)} cm²) · ${r.outer} outer · ${r.holes} holes. Visible solids counted separately in the assembled pose.${r.approximate ? ' Curved cuts follow the display mesh.' : ''}`;
}
id('sectionbar').addEventListener('pointerdown', (e) => {
  if (e.target.id === 'section-slider' && e.button === 0 && e.isPrimary) sectionPointer = e.pointerId;
});
function releaseSectionSlider(e) {
  if (sectionPointer === null || (e.type !== 'blur' && e.pointerId !== sectionPointer)) return;
  sectionPointer = null;
  renderSectionBar();
}
window.addEventListener('pointerup', releaseSectionSlider, true);
window.addEventListener('pointercancel', releaseSectionSlider, true);
window.addEventListener('blur', releaseSectionSlider);
id('sectionbar').addEventListener('input', (e) => {
  if (e.target.id === 'section-slider' && section) setSection({ ...section, at: +e.target.value });
});
id('sectionbar').addEventListener('change', (e) => {
  if (e.target.id !== 'section-at' || !section) return;
  const v = parseNumber(e.target.value);
  if (v === null) toast('Enter a number or arithmetic, such as 60/2.');
  else setSection({ ...section, at: v });
});
id('sectionbar').addEventListener('keydown', (e) => {
  if (e.target.id === 'section-at' && e.key === 'Enter') e.target.blur();
});
/** The arrow on the cut: from the middle of the model in the plane of the cut, towards what is taken away. */
function sectionArrow() {
  if (!section || editor || draft || mover) return null;
  const half = halfSpace(section),
    c = shownCentre(),
    anchor = VM.sub(c, VM.mul(half.n, VM.dot(half.n, c) - half.d)),
    arrow = gizmoArrows(view.view, view.vp, anchor, [half.n])[0];
  return { ...arrow, axis: SECTION_PLANES[section.plane], anchor };
}
function overSectionArrow(p) {
  const arrow = sectionArrow();
  return !!arrow && hitArrow([arrow], p[0], p[1]) >= 0;
}
function grabSection(p, e) {
  if (e.button !== 0 || !overSectionArrow(p)) return false;
  const arrow = sectionArrow(),
    s0 = alongAxis(view.view, view.vp, arrow.anchor, arrow.dir, p[0], p[1]);
  if (s0 === null) return false;
  sectionDrag = { s0, at0: section.at, anchor: arrow.anchor, dir: arrow.dir, sign: section.flip ? -1 : 1 };
  return true;
}
/** The cut follows the mouse along its axis, in steps of 1 mm (Shift: 0.1 mm). */
function dragSection(p, e) {
  const g = sectionDrag,
    s = alongAxis(view.view, view.vp, g.anchor, g.dir, p[0], p[1]);
  if (s === null) return;
  const step = e.shiftKey ? 0.1 : 1,
    at = Math.round((g.at0 + (s - g.s0) * g.sign) / step) * step;
  if (Math.abs(at - section.at) < 1e-9) return;
  section = checkSection({ ...section, at });
  view.section(halfSpace(section));
  renderSectionBar();
}
function dropSection() {
  if (!sectionDrag) return;
  sectionDrag = null;
  renderSectionBar();
  view.dirty();
}
function drawSectionArrow(ctx) {
  const arrow = sectionArrow();
  if (!arrow) return;
  drawArrows(ctx, [arrow], sectionHot || sectionDrag ? arrow.axis : -1);
  if (sectionDrag) pill(ctx, `${sectionAxis(section)} = ${fmt(section.at)}`, arrow.b[0], arrow.b[1] - 22, INK.measure);
}
// One part by itself, to inspect it. Like a cut it is a way of looking and never part of the model: which parts
// are hidden is the document's, is not touched, and is what comes back.
/** What is shown while a part is: itself with its tools, or everything in a group. Null when no part is alone. */
function aloneScope(d = viewDoc()) {
  const p = alone && partById(d, alone.part),
    used = usedParts();
  return p ? new Set([p.id, ...descendantsOf(d, p.id).filter((x) => p.group || used.has(x))]) : null;
}
/** Another part is shown by itself, so this one is not. */
const aside = (pid, d = viewDoc()) => !(aloneScope(d)?.has(pid) ?? true);
/** The part shown by itself and what it stands in: hidden or used up, they are seen all the same. */
const seenAnyway = (d) => new Set(alone ? [alone.part, ...ancestorsOf(d, alone.part)] : []);
/** Whether a part is not in the picture because it, or what it stands in, is hidden, or because another is alone. */
function outOfSight(d, pid) {
  const anyway = seenAnyway(d);
  return aside(pid, d) || [pid, ...ancestorsOf(d, pid)].some((x) => partById(d, x)?.hidden && !anyway.has(x));
}
/** The solids in the picture, each where it stands (sceneOf); of one part only, while it is alone. */
function shownScene(bodies, d) {
  if (!alone) return sceneOf(d, bodies, usedParts());
  const scope = aloneScope(d),
    anyway = seenAnyway(d),
    parts = d.parts.map((p) => (p.hidden && anyway.has(p.id) ? { ...p, hidden: false } : p));
  return sceneOf({ ...d, parts }, bodies, new Map([...usedParts()].filter(([x]) => !anyway.has(x)))).filter((b) => scope?.has(b.part));
}
/** Shows a part by itself, and all of it in the view; or (null) what was shown before, seen from where it was seen. */
function setAlone(pid) {
  const was = alone,
    d = viewDoc();
  if (!pid) {
    if (!was) return;
    endAlone(!draft && !mover && !replaneId); // no jump in the middle of an edit of the part itself
    refreshScene();
    return;
  }
  alone = { part: pid, opened: store.state.opened, known: new Set(d.parts.map((p) => p.id)), camera: was?.camera ?? cameraWithoutSheet(), section: was?.section ?? null };
  if (!shownScene(store.state.build?.bodies ?? [], d).length) {
    alone = was;
    toast(store.state.busy ? 'The model is still being built.' : `${partById(d, pid)?.name ?? 'This part'} has no solid to show.`);
    return;
  }
  clearExplodeState();
  if (anim && !canAnimateJoint(d, anim.partId)) stopAnimation(false);
  else if (anim && !new Set([pid, ...descendantsOf(d, pid)]).has(anim.partId)) stopAnimation(false);
  clearInterferenceState();
  aloneChanged = true;
  view.hover(null);
  refreshScene();
  if (section && cutAway(halfSpace(section))) {
    // the cut would take away the whole of it: it waits until the others are back
    alone.section = section;
    setSection(null);
  }
  view.fit();
  renderAlone();
  renderBrowser();
}
/** Whether a cut takes away all there is in the picture. By the triangles: the box of a turned part is larger than it. */
const cutAway = ({ n, d }, bodies = view.pickBodies) =>
  !bodies.some((b) => {
    const P = b.mesh.positions,
      m = b.matrix ?? Mat.IDENTITY;
    for (let i = 0; i < P.length; i += 3) if (VM.dot(n, Mat.point(m, [P[i], P[i + 1], P[i + 2]])) < d - 1e-3) return true;
    return false;
  });
/** No part is alone any more. `back`: seen from where the model was seen, as the others may be far from the part;
 *  a sketch has a camera of its own. Whoever asks makes the picture again (refreshScene). */
function endAlone(back = true) {
  const was = alone;
  alone = null;
  aloneChanged = true;
  // the projection has a button of its own
  if (back && !editor && was.opened === store.state.opened) view.view = { ...was.camera, ortho: view.view.ortho };
  if (was.section && !section && was.opened === store.state.opened) setSection(was.section);
  renderAlone();
  renderBrowser();
}
/** What is chosen and no longer in the picture (a face of a part that is hidden, and was alone) is let go. */
function dropUnseen() {
  aloneChanged = false;
  pointed = stillThere(pointed);
  const kept = selection.filter(stillThere);
  if (kept.length < selection.length) {
    selection = kept;
    view.select(kept);
    id('context-note').textContent = '';
  }
  renderColourPanel();
}
/** This part is about to be changed: that is to be seen, also while another is alone. */
function showToo(pid) {
  if (!pid || !aside(pid)) return;
  endAlone();
  refreshScene();
}
/** The others come back by themselves when they are needed: the part is gone or in another project, a new part
 *  has come, or what is being worked on, or may be chosen for it, is not in the picture. */
function checkAlone() {
  if (!alone) return false;
  const d = viewDoc(),
    scope = aloneScope(d),
    at = draft?.feature.part ?? mover?.id ?? editor?.feature.part ?? jointDrag?.id ?? featureById(d, replaneId)?.part;
  if (
    scope &&
    alone.opened === store.state.opened &&
    d.parts.every((p) => alone.known.has(p.id) || scope.has(p.id)) &&
    (!at || scope.has(at)) &&
    draft?.feature.type !== 'combine'
  )
    return false;
  endAlone();
  return true;
}
/** Whether the print bed can be shown: in the 3D view, with a solid in the picture. */
const canPrintbed = (raw) => !editor && !openSheet && raw.length > 0;
/** The visible solids where the project has them: as they are exported, not as Explode or a playing mechanism shows them. */
const printedDoc = () => anim ? store.state.doc : viewDoc();
const printedScene = () => shownScene(store.state.build?.bodies ?? [], printedDoc());
const getBom = () => billOfMaterials(printedDoc(), printedScene(), materialPref);
function measureBalance() {
  const solids = printedScene(), materialOf = materialFor(printedDoc(), materialPref);
  return analyzeBalance(solids, (b) => materialOf(b).density);
}

/** The support and plumb line stay in the same pose as Print bed, even during playback. */
function setBalance(result) {
  const next = editor || openSheet ? null : result;
  if (!balance && !next) return false;
  balance = next;
  view.balance(next);
  viewToggle('com', !!next);
  const bar = id('combar');
  bar.hidden = !next;
  if (next) {
    const { center, massG, balanced, marginMm, supportZ } = next,
      { material } = massSummary(printedScene(), materialFor(printedDoc(), materialPref)),
      status = id('com-status'),
      distance = Math.abs(marginMm),
      margin = fmt(distance, distance < 0.001 ? 8 : distance < 0.1 ? 3 : 2);
    id('com-coords').textContent = formatCenter(center);
    id('com-mass').textContent = formatMass(massG);
    id('com-mass').title = `${materialLabel(material)}, 100% infill. Set materials in Parts list / BOM.`;
    status.classList.toggle('tips', !balanced);
    status.textContent = `${balanced ? 'Balanced' : 'Tips over'} · ${margin} mm ${marginMm < 0 ? 'outside support' : 'margin'}`;
    status.title = `Margin to the support edge at Z ${fmt(supportZ, 3)} mm. Zero is the tipping limit. Visible parts are treated as one rigid assembly in their print position.`;
  }
  id('viewport').style.setProperty('--com', next ? `${bar.offsetHeight + 8}px` : '0px');
  queueMicrotask(keepClearOfBars);
  return !!next;
}

/** Clears the print bed without refreshing the scene. */
function clearPrintbedState() {
  if (!printbed) return false;
  printbed = null;
  printbedCamera = null;
  view.bed(null);
  renderToggles();
  renderPrintbedBar();
  refreshOrientations();
  return true;
}
/** Puts the bed under the model as it is now, and says whether it fits. */
function updatePrintbed(raw = printedScene()) {
  printbed = printbedFor(combinedBox(raw), printbedPref);
  view.bed(printbed);
  renderPrintbedBar();
}
/** Frames the build volume together with the model. */
function framePrintbed() {
  const before = (printbedCamera && givenBack(view.view, printbedCamera)) ?? view.view;
  view.fit([[printbed.lo, printbed.hi], ...shownBoxes()]);
  const free = freeOfBars();
  if (smallView.matches && (orientations || section) && free.bottom - free.top >= 70) {
    view.view = frameWithin(cornersOf([[printbed.lo, printbed.hi], ...shownBoxes()]), free, view.view);
    printbedCamera = { before, after: view.view };
    return;
  }
  // On a phone the bars lie across the picture: the bed is framed in what is free under them.
  const bar = id('printbedbar'),
    { w, h } = view.vp,
    under = smallView.matches ? freeOfBars().top : bar.offsetWidth > w * 0.6 ? bar.offsetTop + bar.offsetHeight : 0;
  if (under && h - under > 100)
    view.view = VM.pan({ ...view.view, dist: view.view.dist * (Math.min(w, h) / Math.min(w, h - under)) }, view.vp, 0, under / 2);
  printbedCamera = { before, after: view.view };
}
/**
 * Shows the print bed for a printer ({ id, custom }), changes the printer, or (null) takes it away.
 * `frame: false` leaves the camera alone, as while a size is typed.
 * Pure display mode: never saved in the project, never in Undo, never affects STL/STEP/3MF exports.
 */
function setPrintbed(next, opts) {
  return underSheet(() => placePrintbed(next, opts));
}
function placePrintbed(next, { frame = true } = {}) {
  if (!next) {
    const back = printbedCamera && givenBack(view.view, printbedCamera);
    if (back) view.view = back;
    clearPrintbedState();
    return null;
  }
  const raw = printedScene();
  if (!canPrintbed(raw)) return null;
  printbedPref = parsePrintbedPref(next);
  try {
    localStorage.setItem(PREF('printbed'), serializePrintbedPref(printbedPref));
  } catch {
    /* it is only remembered when it can be */
  }
  updatePrintbed(raw);
  refreshOrientations();
  if (frame) framePrintbed();
  renderToggles();
  return printbed;
}
/** The bar of the print bed, last of those under the view bar: the printer, whether the model fits, and its size. */
function renderPrintbedBar() {
  const bar = id('printbedbar'),
    on = !!printbed && !editor && !openSheet;
  bar.hidden = !on;
  if (!on) {
    id('viewport').style.setProperty('--printbed', '0px');
    return;
  }
  // Built once while open, so that a size being typed is never replaced.
  setHTML(
    'printbedbar',
    `<label class="bar-group bed-printer"><span class="bar-label">Print bed</span><select id="printbed-printer" title="The printer's build volume, X × Y × Z in mm">${PRINTERS.map((p) => `<option value="${p.id}">${esc(p.label)} · ${esc(p.name)}</option>`).join('')}<option value="custom">Custom</option></select></label><span id="printbed-custom" class="bed-custom" role="group" aria-label="Custom build volume in mm">${AXES.map(
      (a, i) => `${i ? '<span aria-hidden="true">×</span>' : ''}<input data-bed-axis="${i}" inputmode="decimal" aria-label="Build volume ${a} in mm" title="Build volume along ${a}, ${MIN_BED}–${MAX_BED} mm">`
    ).join('')}<span>mm</span></span><span id="printbed-result" class="bed-result" role="status"><i class="bed-dot" aria-hidden="true"></i><b id="printbed-fit"></b><span id="printbed-size"></span></span><button class="bed-off" data-action="printbed-off" title="Hide the print bed">Off</button>`
  );
  const custom = printbedPref.id === 'custom',
    result = id('printbed-result'),
    put = (el, text) => el.textContent !== text && (el.textContent = text);
  id('printbed-printer').value = printbedPref.id;
  id('printbed-custom').hidden = !custom;
  for (const input of bar.querySelectorAll('[data-bed-axis]')) if (document.activeElement !== input) input.value = fmt(printbedPref.custom[+input.dataset.bedAxis]);
  put(id('printbed-fit'), printbed.text);
  put(id('printbed-size'), printbed.modelText);
  result.classList.toggle('over', !printbed.fits);
  result.title = `The visible model is ${printbed.modelText} as it stands; the build volume is ${printbed.volume.map(mm).join(' × ')} mm (${printbed.name}).${printbed.turned ? ' It fits when turned 90° on the plate.' : ''}`;
  id('viewport').style.setProperty('--printbed', `${bar.offsetHeight + 8}px`);
}
const withBedSize = (axis, v) => ({ id: 'custom', custom: printbedPref.custom.map((old, i) => (i === +axis ? v : old)) });
// The answer follows the typing. Were it changed first when the field is left, Off would move away under the click that leaves it.
id('printbedbar').addEventListener('input', (e) => {
  const axis = e.target.dataset.bedAxis,
    v = axis === undefined ? null : parseNumber(e.target.value);
  if (printbed && validBedSize(v)) setPrintbed(withBedSize(axis, v), { frame: false });
});
id('printbedbar').addEventListener('change', (e) => {
  if (!printbed) return;
  if (e.target.id === 'printbed-printer') return void setPrintbed({ ...printbedPref, id: e.target.value });
  const axis = e.target.dataset.bedAxis;
  if (axis === undefined) return;
  const v = parseNumber(e.target.value);
  if (validBedSize(v)) setPrintbed(withBedSize(axis, v));
  else toast(`Enter a size from ${MIN_BED} to ${MAX_BED} mm.`);
  e.target.value = fmt(printbedPref.custom[+axis]);
});
id('printbedbar').addEventListener('keydown', (e) => {
  if (e.target.dataset.bedAxis !== undefined && e.key === 'Enter') e.target.blur();
});
// These bars are as high as their content and the room make them: what stands under them follows.
// in the next frame: what it sets changes the height of what is observed
const overhangBars = new ResizeObserver(() => requestAnimationFrame(() => {
  measureSectionBar();
  measureOverhangBars();
}));
for (const name of ['viewport', 'sectionbar', 'overhangbar', 'orientationbar', 'thicknessbar', 'combar', 'printbedbar']) overhangBars.observe(id(name));
for (const name of ['thickness', 'draft', 'com', 'interference', 'clearance', 'holes', 'printbed'])
  new ResizeObserver(() => {
    const h = id(name + 'bar').offsetHeight;
    id('viewport').style.setProperty('--' + name, h ? `${h + 8}px` : '0px');
  }).observe(id(name + 'bar'));
function renderAlone() {
  const bar = id('alonebar');
  id('viewport').classList.toggle('one-alone', !!alone);
  bar.hidden = !alone;
  if (!alone) return;
  const name = partById(viewDoc(), alone.part)?.name ?? '';
  setHTML(
    'alonebar',
    `<span class="bar-label" title="Only ${esc(name)} is shown">Only <b>${esc(name)}</b></span><button data-action="alone-off" title="Show the parts that were shown before, from where you saw them. What was hidden stays hidden.">Back to model</button>`
  );
}
/** How the person is looking at the model, for an agent: the way the camera looks, a cut, see-through, a part alone. */
function looking() {
  const { back, up } = VM.basis(view.view),
    near = (a, b) => VM.dot(a, b) > 0.9995,
    named = Object.entries(VM.STANDARD).find(([, [b, u]]) => near(back, b) && (!u || near(up, u)))?.[0] ?? null;
  return {
    camera: { view: named, towards: back.map((v) => -v), up, projection: view.view.ortho ? 'orthographic' : 'perspective' },
    section: section && !editor ? { ...section, text: sectionText(section) } : null,
    xray: xray && !editor,
    ...(alone ? { alone: { part: alone.part, name: partById(viewDoc(), alone.part)?.name } } : {}),
    ...(explode !== null && !editor ? { explode } : {}),
    ...(overhang && !editor && !openSheet ? { overhang: { angle: overhang.angle, axis: overhang.axis } } : {}),
    ...(thickness && !editor && !openSheet ? { thickness: { min_mm: thickness.minMm } } : {}),
    ...(draftAngle && !editor && !openSheet ? { draft: { min_angle_deg: draftAngle.minAngle, axis: draftAngle.axis } } : {}),
    ...(clearance ? { clearance: { min_mm: clearance.minMm } } : {}),
    ...(holes
      ? { holes: { count: holes.res.holes.length, ...(holes.part ? { part: holes.part } : {}), ...(holes.active ? { chosen: chosenHoles().map((h) => ({ part: h.part, body: h.body, faces: h.faces, text: holeText(h), center: h.center })) } : {}) } }
      : {}),
    ...(balance ? { center_of_mass: true } : {}),
    ...(printbed && !editor && !openSheet ? { printbed: { volume: printbed.volume, model: printbed.model, fits: printbed.fits, over: printbed.over } } : {}),
  };
}
// ------------------------------------------------------------------ joints, moved by hand
// The joints of the part chosen and of the parts under it have handles in the view (view/joint-handle.js):
// a ring about the axis (revolute) or an arrow along it (slider); with Joints on, every joint has. Dragging
// one moves its part on its joint, within its limits, and letting go keeps it there (one undo step). The
// part's actions have the same as sliders and numbers. A page that watches this tab drags them too (seat.joint).
let jointsAll = false; // Joints: the handle of every joint, whatever is chosen
// ------------------------------------------------------------------ mechanism playback (Animate)
// Pure preview of joints, linked followers (`follows`) and closed loops (`moveJoint`). Never commits to
// Undo, never mutates `store.state.doc`, never triggers OpenCascade rebuilds, and never auto-starts.
const PLAY_ICON = '<svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M2.5 1.8L10.2 6 2.5 10.2z" fill="currentColor"/></svg>';
const PAUSE_ICON = '<svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><rect x="2.2" y="1.8" width="2.6" height="8.4" rx="0.6" fill="currentColor"/><rect x="7.2" y="1.8" width="2.6" height="8.4" rx="0.6" fill="currentColor"/></svg>';
const prefersReducedMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
let anim = null, // createAnimation(...) state while playing or paused with preview offset; null when idle
  animRaf = 0, // requestAnimationFrame handle while anim?.playing
  animLast = 0, // last RAF timestamp (ms)
  animOpened = 0, // store.state.opened when anim was created
  animSpeed = DEFAULT_SPEED,
  animSpeedChosen = false, // once the user picks a speed, keep it; before that, respect prefers-reduced-motion
  animChoice = null; // explicitly chosen joint part id in #jointbar

const currentAnimSpeed = () => (animSpeedChosen ? animSpeed : prefersReducedMotion() ? 0.5 : DEFAULT_SPEED);

/** Visible movable joints in the current scope (all when Joints is on, else selected part & descendants). */
function animCandidates(d = store.state.doc, includeActive = true) {
  if (editor || draft || mover || openSheet) return [];
  const visible = (p) => p && canAnimateJoint(d, p.id) && !outOfSight(d, p.id);
  if (jointsAll) return d.parts.filter(visible);
  const chosen = partById(d, selectedPart),
    scope = chosen ? [chosen.id, ...descendantsOf(d, chosen.id)].map((x) => partById(d, x)).filter(visible) : [];
  if (includeActive && anim) {
    const activePart = partById(d, anim.partId);
    if (visible(activePart) && !scope.some((p) => p.id === activePart.id)) scope.unshift(activePart);
  }
  return scope;
}

/** Which joint #jointbar currently targets, or null when #jointbar should be hidden. */
function animTargetId(d = store.state.doc, candidates = animCandidates(d)) {
  if (!candidates.length) return null;
  const ids = new Set(candidates.map((p) => p.id));
  if (anim && ids.has(anim.partId)) return anim.partId;
  if (selectedPart && ids.has(selectedPart)) return selectedPart;
  if (animChoice && ids.has(animChoice)) return animChoice;
  return defaultAnimateJoint(d, ids);
}

/** Keeps visible sidebar joint inputs synced with live animation values without rebuilding DOM. */
function syncJointRows(d) {
  for (const row of document.querySelectorAll('#browser-actions .joint-row')) {
    const p = partById(d, row.dataset.joint);
    if (!p?.joint) continue;
    const val = row.querySelector('.joint-value');
    if (val && document.activeElement !== val) val.value = fmt(p.joint.value, 4);
    const rng = row.querySelector('.joint-range');
    if (rng && document.activeElement !== rng) rng.value = String(p.joint.value);
  }
}

/** Updates only the lightweight dynamic controls in #jointbar (play button, readout, speeds, reset). */
function updateJointBarControls(targetId, d = viewDoc()) {
  const bar = id('jointbar');
  if (bar.hidden) return;
  const playing = !!anim?.playing,
    p = partById(d, targetId),
    j = p?.joint,
    speed = currentAnimSpeed();
  const playBtn = id('joint-play');
  if (playBtn) {
    const state = playing ? 'pause' : 'play';
    if (playBtn.dataset.state !== state) {
      playBtn.dataset.state = state;
      playBtn.classList.toggle('on', playing);
      playBtn.title = playing ? 'Pause mechanism playback' : 'Play mechanism preview (does not change Undo or the saved model)';
      playBtn.innerHTML = `${playing ? PAUSE_ICON : PLAY_ICON}<span>${playing ? 'Pause' : 'Play'}</span>`;
    }
  }
  const sel = id('joint-target');
  if (sel?.tagName === 'SELECT' && sel.value !== targetId) sel.value = targetId;
  const readout = id('joint-readout');
  if (readout && j) {
    const range = anim?.partId === targetId ? anim.range : jointRange(store.state.doc, targetId),
      mode = anim?.partId === targetId ? anim.mode : j.type === 'revolute' && range.min === undefined && range.max === undefined ? 'loop' : 'pingpong';
    readout.textContent = formatAnimValue(j.type, j.value, mode, range);
  }
  for (const b of bar.querySelectorAll('[data-anim-speed]')) {
    const on = Number(b.dataset.animSpeed) === speed;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  }
  const resetBtn = id('joint-reset');
  if (resetBtn) resetBtn.disabled = !anim?.moved;
}

/** Compact mechanism playback bar stacked cleanly below #sectionbar / #explodebar. */
function renderJointBar() {
  const bar = id('jointbar'),
    d = store.state.doc,
    candidates = animCandidates(d),
    targetId = animTargetId(d, candidates),
    on = !!targetId;
  id('viewport').classList.toggle('jointing', on);
  bar.hidden = !on;
  if (!on) return;
  const targetControl =
    candidates.length > 1
      ? `<select id="joint-target" class="joint-select" aria-label="Animated joint" title="Which joint drives the animation">${candidates
          .map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`)
          .join('')}</select>`
      : `<span id="joint-target" class="bar-label joint-target" title="${esc(candidates[0].name)}">${esc(candidates[0].name)}</span>`;
  // Built only when the candidate joints change, keeping focus steady across Play/Pause/Speed/Reset clicks.
  setHTML(
    'jointbar',
    `<span class="bar-group joint-main"><button id="joint-play" class="joint-play" data-action="joint-play"></button>${targetControl}<span id="joint-readout" class="bar-pct joint-readout"></span></span><span class="bar-group joint-controls"><span class="joint-speeds" role="group" aria-label="Playback speed">${ANIM_SPEEDS.map(
      (s) => `<button data-anim-speed="${s}" aria-pressed="false" title="${s === 0.5 ? 'Half' : s === 2 ? 'Double' : 'Normal'} speed (${s}×)">${s}×</button>`
    ).join('')}</span><button id="joint-reset" data-action="joint-reset" title="Return the mechanism to where it stood before playback">Reset</button></span>`
  );
  updateJointBarControls(targetId);
}

function animTick(now) {
  animRaf = 0;
  if (!anim?.playing) return;
  const dt = animLast ? (now - animLast) / 1000 : 0;
  animLast = now;
  const res = stepAnimation(anim, dt);
  anim = res.state;
  if (res.moved) {
    refreshScene({ animating: true });
    view.dirty();
    syncJointRows(anim.doc);
  }
  updateJointBarControls(anim.partId, anim.doc);
  if (res.stopped) {
    if (anim.problem) toast(anim.problem);
    if (section) renderSectionBar();
    refreshOrientations();
    return;
  }
  if (anim.playing) animRaf = requestAnimationFrame(animTick);
}

function playAnimation(targetId = animTargetId()) {
  if (!targetId || editor || draft || mover || openSheet || modal) return;
  if (jointDrag) return;
  const speed = currentAnimSpeed();
  if (!anim || anim.partId !== targetId || anim.base !== store.state.doc) {
    cancelAnimationFrame(animRaf);
    animRaf = 0;
    anim = createAnimation(store.state.doc, targetId, speed);
    if (!anim) return;
    animOpened = store.state.opened ?? 0;
  } else {
    anim = { ...anim, speed };
  }
  anim = { ...anim, playing: true, stalls: 0, problem: null };
  markFitStale();
  animLast = 0;
  if (!animRaf) animRaf = requestAnimationFrame(animTick);
  updateJointBarControls(anim.partId, anim.doc);
}

function pauseAnimation() {
  if (!anim?.playing) return false;
  cancelAnimationFrame(animRaf);
  animRaf = 0;
  animLast = 0;
  anim = { ...anim, playing: false };
  updateJointBarControls(anim.partId, anim.doc);
  if (section) renderSectionBar();
  refreshOrientations();
  if (interference) renderInterferenceBar();
  if (clearance) renderClearanceBar();
  return true;
}

/** Stops playback and clears the animation preview, returning joints to `store.state.doc`. */
function stopAnimation(refresh = true) {
  const had = !!anim;
  if (animRaf) {
    cancelAnimationFrame(animRaf);
    animRaf = 0;
  }
  animLast = 0;
  anim = null;
  if (had) syncJointRows(store.state.doc);
  if (refresh) {
    if (had) refreshScene();
    else renderJointBar();
    view.dirty();
    if (had) recheckFit();
  }
  return had;
}

/** Normalizes an unbounded standalone revolute joint into [0, 360) so multi-turn playback never commits thousands of degrees. */
function normalizeUnboundedTurns(doc, pid) {
  const p = partById(doc, pid);
  if (!p?.joint || p.joint.type !== 'revolute' || p.joint.min !== undefined || p.joint.max !== undefined) return doc;
  if (jointSet(doc, pid).order.length > 1) return doc; // followers may depend on unwrapped turns
  const v = ((p.joint.value % 360) + 360) % 360;
  if (Math.abs(v - p.joint.value) <= 1e-9) return doc;
  return { ...doc, parts: doc.parts.map((x) => (x.id === pid ? { ...x, joint: { ...x.joint, value: Object.is(v, -0) ? 0 : v } } : x)) };
}

/** Hands off an active animation pose to manual joint dragging without a visual jump. */
function detachAnimationForDrag(pid) {
  if (!anim) return { liveDoc: store.state.doc, resumeAnim: null };
  const resumeAnim = { ...anim, playing: false };
  const liveDoc = normalizeUnboundedTurns(anim.doc, pid);
  if (animRaf) {
    cancelAnimationFrame(animRaf);
    animRaf = 0;
  }
  animLast = 0;
  anim = null;
  return { liveDoc, resumeAnim };
}

id('jointbar').addEventListener('click', (e) => {
  const btn = e.target.closest?.('[data-anim-speed]');
  if (!btn) return;
  const s = Number(btn.dataset.animSpeed);
  if (!ANIM_SPEEDS.includes(s)) return;
  animSpeed = s;
  animSpeedChosen = true;
  if (anim) anim = { ...anim, speed: s };
  const target = animTargetId();
  if (target) updateJointBarControls(target);
});
id('jointbar').addEventListener('change', (e) => {
  if (e.target.id !== 'joint-target') return;
  const nextId = e.target.value;
  if (!canAnimateJoint(store.state.doc, nextId)) return;
  animChoice = nextId;
  if (anim && anim.partId !== nextId) stopAnimation(true);
  renderJointBar();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pauseAnimation();
});
window.matchMedia?.('(prefers-reduced-motion: reduce)')?.addEventListener?.('change', () => {
  if (!animSpeedChosen) {
    const speed = currentAnimSpeed();
    if (anim) anim = { ...anim, speed };
    const target = animTargetId();
    if (target) updateJointBarControls(target);
  }
});
/** The boxes of a part's (or group's) built bodies in world space, or of what is shown when it is alone. */
function partBoxes(pid, d = store.state.doc) {
  const bodies = store.state.build?.bodies ?? [];
  if (!bodies.length) return [];
  if (alone?.part === pid) return shownScene(bodies, d).map((b) => Mat.box(b.matrix, b.bbox));
  const W = placementOf(pid, d);
  return contentOf(d, pid).flatMap((item) => bodies.filter((b) => b.part === item.from).map((b) => Mat.box(Mat.mul(W, item.rel), b.bbox)));
}
/** The middle of what a part shows, in space, or null when it shows nothing. */
function shownMiddle(pid, d) {
  const boxes = partBoxes(pid, d);
  return boxes.length ? [0, 1, 2].map((i) => (Math.min(...boxes.map((b) => b[0][i])) + Math.max(...boxes.map((b) => b[1][i]))) / 2) : null;
}
/** A part's joint as it stands in space (view/joint-handle.js): its handle is a ring round the axis where it
 *  passes the part (revolute; it stays where it was taken hold of while it is dragged), or an arrow along the
 *  axis from the part's middle (slider), which goes with it as it slides. */
function jointInSpace(d, p, own) {
  const { through, along } = axisInSpace(d, p),
    off = explodeShift(p.id),
    t = off ? VM.add(through, off) : through,
    rawMid = shownMiddle(p.id, d),
    middle = (rawMid ? (off ? VM.add(rawMid, off) : rawMid) : null) ?? t,
    turn = p.joint.type === 'revolute',
    at = !turn ? middle : jointDrag?.id === p.id && jointDrag.at ? jointDrag.at : VM.add(t, VM.mul(along, VM.dot(VM.sub(middle, t), along)));
  return { part: p.id, name: p.name, type: p.joint.type, at, along, value: p.joint.value, own };
}
/** The joints whose handles are shown, the chosen part's own first: its and those of the parts under it,
 *  or (`all`) every one. Not those of hidden parts, nor while something else has the view. */
function jointsShown(d = viewDoc(), all = jointsAll) {
  if (editor || draft || mover || openSheet) return [];
  const shown = (p) => p?.joint && !outOfSight(d, p.id),
    chosen = partById(d, selectedPart),
    ids = all ? d.parts.filter(shown).map((p) => p.id) : chosen ? [chosen.id, ...descendantsOf(d, chosen.id)].filter((x) => shown(partById(d, x))) : [];
  ids.sort((a, b) => (b === selectedPart) - (a === selectedPart));
  return ids.map((x) => jointInSpace(d, partById(d, x), x === selectedPart));
}
const jointHandles = () => jointsShown().map((j) => jointHandle(view.view, view.vp, j));
/** The handle under a pixel, or null. */
const overJoint = (p) => handleAt(jointHandles(), ...p);
function grabJoint(p, e) {
  if (e.button !== 0) return false;
  const h = overJoint(p),
    hold = h && takeHold(view.view, view.vp, h, ...p),
    part = hold && partById(store.state.doc, h.part);
  if (!part?.joint) return false;
  const { liveDoc, resumeAnim } = detachAnimationForDrag(part.id),
    livePart = partById(liveDoc, part.id) ?? part;
  jointDrag = { ...hold, id: part.id, base: store.state.doc, doc: liveDoc, value: livePart.joint.value, value0: livePart.joint.value, baseValue: part.joint.value, resumeAnim };
  renderJointBar();
  view.canvas.style.cursor = 'grabbing';
  view.dirty();
  return true;
}
/** Shows the part at `value` on its joint (kept inside its limits, and those of the joints that move with
 *  it), with what moves with it, without keeping it yet. */
function jointTo(value) {
  const g = jointDrag;
  g.range ??= jointRange(g.base, g.id);
  g.loop ??= loopsThrough(g.base, g.id).length > 0;
  const v = clampValue(g.range, +clampValue(g.range, value).toFixed(4));
  if (g.loop) {
    // in a loop: closed again from where it stands on the screen, so that each joint keeps to the way it was
    // going; where the loop cannot close, it stops there
    const r = moveJoint(g.doc, g.id, v);
    g.doc = r.doc;
    g.value = r.problem ? partById(r.doc, g.id).joint.value : v;
    g.stopped = r.problem ?? null;
  } else {
    g.value = v;
    g.doc = driveJoint(g.base, g.id, g.value); // what is on screen until it is let go
  }
  markFitStale();
  refreshScene();
  view.dirty();
  // the kernel is asked only when a combine depends on where parts stand
  clearTimeout(previewTimer);
  if (g.doc.features.some((f) => f.type === 'combine' && !f.suppressed)) previewTimer = setTimeout(() => jointDrag && store.preview(jointDrag.doc, { tag: 'move' }), 130);
  const field = document.querySelector(`.joint-row[data-joint="${CSS.escape(g.id)}"] .joint-value`);
  if (field) field.value = fmt(g.value, 4);
}
function dragJoint(p, e) {
  if (jointDrag.kind !== 'ring' && jointDrag.kind !== 'arrow') return; // a slider or a watching page has it
  const v = dragValue(view.view, view.vp, jointDrag, ...p, e.ctrlKey);
  if (v !== null) jointTo(v);
}
/** Lets go: the part stays where it was moved to, as one undo step. */
function dropJoint() {
  const g = jointDrag;
  if (!g) return;
  if (g.base !== store.state.doc) {
    // an agent, or another project: the drag is of a model that is no longer there, and must not bring it back
    cancelJoint();
    toast('The model was changed meanwhile, so the joint was not moved.');
    return;
  }
  jointDrag = null;
  clearTimeout(previewTimer);
  clearTimeout(seatJointTimer);
  view.canvas.style.cursor = '';
  const base = g.base,
    p = partById(base, g.id);
  if (p && Math.abs(g.value - g.value0) > 1e-9 && Math.abs(g.value - (g.baseValue ?? g.value0)) > 1e-9) {
    const finalDoc = g.resumeAnim ? normalizeUnboundedTurns(g.doc, g.id) : g.doc,
      finalVal = partById(finalDoc, g.id)?.joint?.value ?? g.value;
    store.commit(finalDoc, `${p.joint.type === 'revolute' ? 'Turn' : 'Slide'} ${p.name} to ${valueText(p.joint, +finalVal.toFixed(4))}`);
  } else {
    store.cancelPreview();
    if (g.resumeAnim && g.resumeAnim.base === store.state.doc) anim = g.resumeAnim;
  }
  if (g.stopped) toast(g.stopped);
  refreshScene();
  renderBrowser();
  view.dirty();
  recheckFit();
}
function cancelJoint() {
  jointDrag = null;
  clearTimeout(previewTimer);
  clearTimeout(seatJointTimer);
  store.cancelPreview();
  refreshScene();
  renderBrowser();
  view.dirty();
  recheckFit();
  return true;
}
/** Where a joint stands, and how far it may go, as its handle says it. */
function jointLabel(d, pid) {
  const p = partById(d, pid),
    j = p.joint,
    held = jointDrag?.id === pid,
    range = jointSet(d, pid).order.length > 1 ? (held && jointDrag.range) || jointRange(d, pid) : j;
  return valueText(j, held ? jointDrag.value : j.value) + (rangeText(range) ? `  (${rangeText(range)})` : '');
}
function drawJoint(ctx) {
  const handles = jointHandles();
  if (!handles.length) return;
  const d = viewDoc(),
    rawLead = jointDrag?.id ?? jointHot ?? (handles[0].own ? handles[0].part : null),
    lead = rawLead && partById(d, rawLead)?.joint ? rawLead : null;
  // the axes of the joints that move with the one in hand (or the chosen part's), fainter
  if (lead)
    for (const x of jointSet(d, lead).order)
      if (!handles.some((h) => h.part === x)) {
        const j = jointInSpace(d, partById(d, x), false);
        drawJointAxis(ctx, view.view, view.vp, j.at, j.along, 66, 0.45);
      }
  // the chosen part's own last, on top
  for (const h of [...handles].reverse()) {
    const hot = jointDrag ? jointDrag.id === h.part : jointHot === h.part;
    drawJointHandle(ctx, view.view, view.vp, h, { hot, label: hot ? jointLabel(d, h.part) : '', drag: jointDrag?.id === h.part ? jointDrag : null });
  }
}
/** A slider and a number that move a part on its joint; `named`: in the actions of a part above it. */
function jointRow(d, p, named) {
  const j = p.joint,
    turn = j.type === 'revolute',
    range = j.follows || followersOf(d, p.id).length ? jointRange(d, p.id) : j,
    lo = range.min ?? (turn ? Math.min(-180, j.value) : null),
    hi = range.max ?? (turn ? Math.max(180, j.value) : null),
    what = `${named ? esc(p.name) + ': ' : ''}${turn ? 'Turns about its axis' : 'Slides along its axis'}${rangeText(range) ? ', ' + rangeText(range) : ''}`;
  return `<div class="joint-row" data-joint="${esc(p.id)}" title="${esc(what)}. Drag the ${turn ? 'ring' : 'arrow'} in the view, or this.">${
    named ? `<span class="joint-name">${turn ? '⟳' : '⇕'} ${esc(p.name)}</span>` : turn ? '⟳ Turned' : '⇕ Slid'
  }${
    lo !== null && hi !== null ? `<input type="range" class="joint-range" min="${lo}" max="${hi}" step="${turn ? 1 : 0.1}" value="${j.value}" title="${esc(what)}">` : '<span class="joint-free"></span>'
  }<input class="joint-value" value="${esc(fmt(j.value, 4))}" title="Where it stands on its joint, in ${turn ? 'degrees' : 'mm'}: Enter keeps it"><span>${turn ? '°' : 'mm'}</span></div>`;
}
/** The slider and the number in a jointed part's actions, and what moves with it. */
function jointControls(p) {
  const d = store.state.doc,
    j = p.joint,
    leader = j.follows ? partById(d, j.follows.part) : null,
    followers = followersOf(d, p.id),
    together = [
      leader ? `Moves with ${esc(leader.name)}, ${fmt(j.follows.ratio, 4)} × as far` : '',
      followers.length ? `${followers.map((x) => esc(x.name)).join(', ')} ${followers.length > 1 ? 'move' : 'moves'} with it` : '',
      ...loopsThrough(d, p.id).map((x) => {
        const others = loopOf(d, x).filter((y) => y !== p.id).map((y) => esc(partById(d, y).name));
        return `In the loop ${esc(x.name)}'s pin closes${others.length ? `: ${others.join(', ')} ${others.length > 1 ? 'move' : 'moves'} with it` : ''}`;
      }),
      pinText(d, p),
    ].filter(Boolean);
  return jointRow(d, p, false) + (together.length ? `<p class="joint-together">${together.join('. ')}.</p>` : '');
}
/** The joints of the parts under a part, each with its slider, in that part's actions. */
function jointsUnder(p) {
  const d = store.state.doc,
    under = descendantsOf(d, p.id)
      .map((x) => partById(d, x))
      .filter((x) => x?.joint);
  return under.length ? `<div class="joints-under"><p class="joint-together">Joints in it:</p>${under.map((x) => jointRow(d, x, true)).join('')}</div>` : '';
}
/** What a part's pin holds it on, and whether it holds, as a sentence (or ''). */
function pinText(d, p) {
  if (!p.pin) return '';
  const g = pinGap(d, p),
    on = partById(d, p.pin.on.part);
  return `Pinned to ${esc(on?.name ?? '?')}${g && !pinHolds(g) ? ` (${fmt(g.gap, 3)} mm off: the loop is open)` : ''}`;
}
/** The pins of the selected part and of the loops its joint is in: a ring where each is held, and its line. */
function drawPins(ctx) {
  if (editor || draft || mover || openSheet) return;
  const d = viewDoc(),
    p = partById(d, selectedPart);
  if (!p) return;
  const pins = [...(p.pin ? [p] : []), ...loopsThrough(d, p.id).filter((x) => x.id !== p.id)].filter((x) => !aside(x.id, d));
  ctx.save();
  ctx.strokeStyle = JOINT_INK;
  ctx.lineWidth = 1.5;
  for (const x of pins) {
    const g = pinGap(d, x);
    if (!g) continue;
    const off = explodeShift(x.id),
      through = off ? VM.add(g.through, off) : g.through,
      reach = 40 * view.mmPerPx,
      c = VM.project(view.view, view.vp, through),
      a = VM.project(view.view, view.vp, VM.add(through, VM.mul(g.along, -reach))),
      b = VM.project(view.view, view.vp, VM.add(through, VM.mul(g.along, reach)));
    ctx.globalAlpha = 0.9;
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(c[0], c[1], 6, 0, 2 * Math.PI);
    ctx.stroke();
    ctx.globalAlpha = 0.6;
    ctx.setLineDash([6, 3, 2, 3]);
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.stroke();
  }
  ctx.restore();
}
/** A slider in the actions is moved: the part is shown there, and kept when it is let go; or a number given. */
function jointInput(e) {
  const row = e.target.closest?.('.joint-row'),
    p = row && partById(store.state.doc, row.dataset.joint);
  if (!p?.joint) return;
  if (e.target.classList.contains('joint-range')) {
    if (!jointDrag) {
      const { liveDoc, resumeAnim } = detachAnimationForDrag(p.id),
        livePart = partById(liveDoc, p.id) ?? p;
      jointDrag = { id: p.id, kind: 'panel', base: store.state.doc, doc: liveDoc, value: livePart.joint.value, value0: livePart.joint.value, baseValue: p.joint.value, resumeAnim };
      renderJointBar();
    } else if (jointDrag.id !== p.id || jointDrag.kind !== 'panel') return; // a handle or a watching page has it
    jointTo(Number(e.target.value));
    if (e.type === 'change') dropJoint();
  } else if (e.target.classList.contains('joint-value') && e.type === 'change') {
    if (anim) stopAnimation(false);
    const v = parseNumber(e.target.value);
    const why = v === null ? 'Enter a number.' : moveProblem(store.state.doc, p.id, v);
    if (why) {
      toast(why);
      e.target.value = fmt(p.joint.value, 4);
      return;
    }
    if (Math.abs(v - p.joint.value) <= 1e-9) return;
    const r = moveJoint(store.state.doc, p.id, v);
    if (r.problem) {
      toast(r.problem);
      e.target.value = fmt(p.joint.value, 4);
      return;
    }
    showToo(p.id);
    store.commit(r.doc, `${p.joint.type === 'revolute' ? 'Turn' : 'Slide'} ${p.name} to ${valueText(p.joint, v)}`);
  }
}
id('browser-actions').addEventListener('input', jointInput);
id('browser-actions').addEventListener('change', jointInput);

// ------------------------------------------------------------------ what the person points at
const bridgeOn = () => {
  try {
    return bridge.state.status === 'on';
  } catch {
    return false; // asked before the bridge exists
  }
};
/** A pick, if the face or edge it names is still that one (the body has not been rebuilt or removed). */
function stillThere(hit) {
  if (!hit) return null;
  const b = pickedBody(hit);
  return b && b.key === hit.key ? hit : null;
}
function point(hit) {
  pointed = { ...hit, when: Date.now() };
  view.dirty();
}
/** A ring where the mouse last rested, while an MCP client can ask about it: "here". */
function drawPointed(ctx) {
  const hit = stillThere(pointed);
  if (!hit) return;
  const b = pickedBody(hit),
    s = view.project(b.matrix ? Mat.point(b.matrix, hit.point) : hit.point);
  ctx.beginPath();
  ctx.arc(s[0], s[1], 7, 0, 2 * Math.PI);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.strokeStyle = '#c9772d';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(s[0], s[1], 1.8, 0, 2 * Math.PI);
  ctx.fillStyle = '#c9772d';
  ctx.fill();
}
/** After a rebuild the numbers of faces and edges are new: what was pointed at is found again under the mouse, if it is still there. */
function repoint() {
  pointed = stillThere(pointed);
  if (!mouse || editor || draft || mover) return;
  const hit = view.pick(...mouse, pickFilter());
  view.hover(hit);
  if (hit) point(hit);
}
/** What the person has chosen, for the commands: picks that are still good, with the part each is on. */
function chosen() {
  const d = store.state.doc,
    row = (hit) => {
      const b = pickedBody(hit);
      return {
        kind: hit.type,
        index: hit.face ?? hit.edge,
        body: b.instance ? b.source : b.id,
        part: b.part,
        instance: !!b.instance,
        matrix: trueMatrix(b),
        point: hit.point,
      };
    },
    at = stillThere(pointed);
  return {
    selected: editor || draft || mover ? [] : selection.filter(stillThere).map(row),
    pointed: at && !editor && !draft && !mover ? { ...row(at), ms: Date.now() - at.when, over: !!mouse } : null,
    part: partById(d, selectedPart) ? selectedPart : null,
    feature: featureById(d, selectedFeature) ? selectedFeature : null,
    dimension: chosenDimension(),
  };
}
/** The number on the model that was clicked, if it is still shown: what it is and how it is changed. */
function chosenDimension() {
  if (!selectedDim) return null;
  const d = shownDimensions().find((x) => x.feature === selectedDim.feature && x.key === selectedDim.key);
  return d && { feature: d.feature, key: d.key, value: d.value, ...(d.formula ? { formula: d.formula } : {}), text: d.text, what: d.what, unit: d.unit, change: d.edit ? { command: d.edit.command, args: d.edit.args(d.formula ?? d.value) } : null };
}
/** The document that is on screen: with the feature, the sketch's new part or the placement being edited. */
function viewDoc() {
  return mover
    ? mover.doc
    : draft
    ? draftDoc()
    : sketchSession?.newPart
    ? addPart(sketchSession.base, sketchSession.newPart)
    : jointDrag
    ? jointDrag.doc
    : anim
    ? anim.doc
    : store.state.doc;
}
const usedParts = () => new Map(Object.entries(store.state.build?.used ?? {}));
/** What is drawn of `bodies`: each where it stands (shifted when Explode is on), the selected part marked when there are several. */
function sceneFor(bodies, d = viewDoc()) {
  const mark = !editor && !draft && d.parts.length > 1 && selectedPart !== alone?.part ? selectedPart : null,
    raw = shownScene(bodies ?? [], d),
    offsets = explode !== null && !editor ? explodeOffsets(d, raw, explode) : new Map(),
    restById = anim && d === anim.doc ? new Map(shownScene(bodies ?? [], store.state.doc).map((x) => [x.id, x.matrix ?? Mat.IDENTITY])) : null;
  return applyExplode(raw, offsets).map((b) => {
    const look = appearanceOf(d, b, b.mesh.faces),
      base = restById?.get(b.id);
    return { ...b, ...(base ? { baseMatrix: base } : {}), color: look.color, faceColors: look.faces, ...(b.part === mark ? { chosen: true } : {}) };
  });
}
const placementOf = (partId, d = viewDoc()) => worldOf(d).get(partId) ?? Mat.IDENTITY;
/** The body under a pick, as the view has it (the bodies of a linked copy have ids of their own). */
const pickedBody = (hit) => view.pickBodies.find((b) => b.id === hit.body);
const LINKED = 'This is a linked copy: work on the original, or make the copy independent with Unlink.';
/** A part that is being placed but is not in the picture (a tool that was used up, a hidden part): its solids, drawn faintly. */
function ghostsOf(d, pid, bodies) {
  const used = usedParts(),
    anyway = seenAnyway(d);
  if (![pid, ...ancestorsOf(d, pid)].some((x) => (partById(d, x)?.hidden || used.has(x)) && !anyway.has(x))) return [];
  const W = placementOf(pid, d);
  return contentOf(d, pid).flatMap((item) =>
    bodies.filter((b) => b.part === item.from).map((b) => ({ ...b, matrix: Mat.mul(W, item.rel) }))
  );
}
/** Hands the view what the kernel last built, placed by the document that is on screen. */
function refreshScene({ animating = false } = {}) {
  const b = store.state.build,
    d = viewDoc();
  if (animating) {
    const raw = shownScene(b?.bodies ?? [], d);
    explodeMap = explode !== null && !editor ? explodeOffsets(d, raw, explode) : new Map();
    const shown = sceneFor(b?.bodies, d),
      originM = selectedPart && !editor ? worldOf(d).get(selectedPart) : null;
    view.setBodies(shown, null, shown, []);
    // Sample the readout during playback. A drag, command or pause still measures the exact pose.
    if (section && performance.now() - sectionMeasuredAt >= 200) renderSectionResult(raw);
    if (overhang && !editor && !openSheet) {
      measureOverhangs(raw, { animating });
      renderOverhangBar();
    }
    if (draftAngle && !editor && !openSheet) {
      measureDraft(raw, d);
      renderDraftBar();
    }
    clearSurfaceHover();
    view.origin(originM ? explodeMatrix(selectedPart, originM) : null);
    return;
  }
  checkAlone();
  const changed = aloneChanged;
  const raw = shownScene(b?.bodies ?? [], d),
    can = !alone && !editor && canExplode(d, raw),
    canOverhang = !editor && !openSheet && raw.length > 0,
    canThickness = !editor && !openSheet && raw.length > 0,
    canInterfere = !alone && !editor && !draft && !openSheet && canCheckInterference(raw);
  if (explode !== null && !can) clearExplodeState();
  if (overhang && !canOverhang) clearOverhangState();
  if (thickness && !canThickness) clearThicknessState();
  if (draftAngle && !canThickness) clearDraftAngleState();
  if (interference && !canInterfere) clearInterferenceState();
  if (clearance && !canClearance(raw)) clearClearanceState();
  if (holes && !canClearance(raw)) clearHolesState();
  if (printbed && !canPrintbed(raw)) clearPrintbedState();
  explodeMap = explode !== null && !editor ? explodeOffsets(d, raw, explode) : new Map();
  if (id('explode').hidden !== !can) id('explode').hidden = !can;
  if (id('overhangs').hidden !== !canOverhang) id('overhangs').hidden = !canOverhang;
  if (id('thickness').hidden !== !canThickness) id('thickness').hidden = !canThickness;
  if (id('draft').hidden !== !canThickness) id('draft').hidden = !canThickness;
  if (id('interference').hidden !== !canInterfere) id('interference').hidden = !canInterfere;
  id('clearance').hidden = id('holes').hidden = !canClearance(raw);
  if (id('printbed').hidden !== !canPrintbed(raw)) id('printbed').hidden = !canPrintbed(raw);
  id('com').hidden = !canPrintbed(raw);
  const shown = sceneFor(b?.bodies, d),
    type = draft?.feature.type,
    originM = selectedPart && !editor ? worldOf(d).get(selectedPart) : null;
  view.setBodies(
    shown,
    ['extrude', 'combine'].includes(type) && b?.tool ? { ...b.tool, matrix: explodeMatrix(b.tool.part, placementOf(b.tool.part, d)) } : null,
    ['fillet', 'chamfer', 'hole'].includes(type) ? sceneFor(b?.before ?? b?.bodies, d) : shown,
    mover ? ghostsOf(d, mover.id, b?.bodies ?? []) : []
  );
  if (overhang && canOverhang) measureOverhangs(raw);
  else {
    overhangResult = null;
    view.overhangs(null);
  }
  if (thickness && canThickness) {
    if (thicknessHover && !shown.some((x) => x.id === thicknessHover.body && x.key === thicknessHover.key)) thicknessHover = null;
    thicknessResult = analyzeThickness(raw, {
      minMm: thickness.minMm,
      partName: (pid) => partById(d, pid)?.name ?? pid,
    });
    view.thickness(thicknessResult.byBody);
  } else {
    thicknessResult = null;
    thicknessHover = null;
    view.thickness(null);
  }
  if (draftAngle) measureDraft(raw, d);
  view.origin(originM ? explodeMatrix(selectedPart, originM) : null);
  renderSectionBar(); // the slider reaches over the model as it is now
  renderExplodeBar();
  renderJointBar();
  renderOverhangBar();
  renderThicknessBar();
  renderDraftBar();
  if (balance) setBalance(canPrintbed(raw) ? measureBalance() : null);
  renderInterferenceBar();
  if (clearance) renderClearanceBar();
  if (holes) {
    measureHoles();
    renderHolesBar();
  }
  if (printbed) updatePrintbed();
  renderMetrics();
  if (draft) keepClearOfPanel(); // what a tool makes is kept in sight over a phone's sheet as it grows
  if (changed) {
    dropUnseen();
    if (clearance) recheckFit(); // other solids are in the picture
  }
}
/** The part a new sketch goes into: the selected one, else the newest with a history; null when one must be made. */
function homePart(d = store.state.doc) {
  const p = partById(d, selectedPart);
  if (p?.group) return null; // a group is selected: what is made now is a new part in it
  if (p && !p.link) return p.id;
  return [...d.parts].reverse().find((x) => !x.link && !x.group)?.id ?? null;
}
/** The group a new part goes into: the selected group, or the one the selected part stands in; null for none. */
const container = (d = store.state.doc) => containerOf(d, selectedPart);
function partContextNote(p) {
  return p?.group
    ? 'A group · Move places everything in it; parts you make now go into it; drag parts onto it in the list.'
    : p?.link
    ? 'A linked copy: it follows its original. Move places it; Unlink makes it a part of its own.'
    : 'Part selected · Move places it, Combine joins or cuts other parts, new sketches go into it.';
}
function choosePart(pid) {
  selectPart(pid);
  id('context-note').textContent = partContextNote(partById(store.state.doc, pid));
}
function selectPart(pid) {
  selectedPart = pid;
  selectedFeature = null;
  selection = [];
  pointed = null; // a click in the list is newer than what the mouse rested on in the view: "this" is this part now
  view.hover(null);
  view.select([]);
  refreshScene();
  renderBrowser();
  renderColourPanel();
}
// ------------------------------------------------------------------ colours
/** What a colour would be given to: the faces that are selected, else the selected part. */
function colourTarget() {
  const d = store.state.doc,
    faces = selection.filter(stillThere).filter((h) => h.type === 'face'),
    p = partById(d, selectedPart);
  if (faces.length) {
    const owner = partById(d, pickedBody(faces[0]).part);
    return { faces, text: `${faces.length === 1 ? 'the selected face' : `the ${faces.length} selected faces`} of ${owner?.name ?? 'the part'}` };
  }
  return p ? { part: p, text: p.group ? `everything in ${p.name} that has no colour of its own` : `the whole of ${p.name}` } : { text: '' };
}
function renderColourPanel() {
  if (!colouring || editor || draft || mover) return;
  const t = colourTarget();
  let current = t.part?.color ?? '';
  if (t.faces) {
    const b = pickedBody(t.faces[0]);
    current = b.faceColors?.get(t.faces[0].face) ?? '';
  }
  id('panel').innerHTML =
    head('Colour') +
    `<div class="panel-body"><p id="colour-target">${
      t.text ? `For <b>${esc(t.text)}</b>.` : 'Select a part in the list, or click a face in the view.'
    }</p><div class="swatches">${PALETTE.map(
      ([hex, name]) => `<button class="swatch-button${current === hex ? ' on' : ''}" data-colour="${hex}" style="--c:${hex}" title="${name}"></button>`
    ).join('')}</div><label class="field"><span>Another colour</span><input type="color" id="colour-custom" value="${
      current || '#bac8ca'
    }" title="Any colour: choose it here"></label><button data-colour="" title="Take the colour away again">No colour</button><p>Click a face to give it a colour of its own (Shift-click for several); with no face selected the whole part is coloured. 3MF and GLB keep part and face colours. STEP keeps part colours.</p></div><div class="panel-actions"><button class="primary" data-action="close-panel" title="Close this panel · Esc">Done</button></div>`;
  id('panel').hidden = false;
  id('colour-custom').addEventListener('change', (e) => applyColour(e.target.value));
}
/** Gives the selected faces, or else the selected part, a colour; '' takes it away. */
function applyColour(hex) {
  showToo(selectedPart);
  const t = colourTarget(),
    d = store.state.doc;
  if (t.faces) {
    let next = d;
    for (const h of t.faces) {
      const b = pickedBody(h);
      if (b.instance) {
        toast('The faces of a linked copy are those of its original: colour them there. The copy as a whole can have a colour: select it in the list.');
        return;
      }
      next = paintFaces(next, b.part, [{ body: b.id, labels: b.mesh.faces[h.face].labels }], hex || null);
    }
    store.commit(next, hex ? 'Colour faces' : 'Clear the colour of faces');
  } else if (t.part) store.commit(setPartColor(d, t.part.id, hex || null), (hex ? 'Colour ' : 'Clear the colour of ') + t.part.name);
  else toast('Select a part in the list, or click a face in the view, to give it a colour.');
}
/** Looking back in a feature's own history, for the kernel. inclusive: the feature itself is built. */
function rollTo(d, fid, inclusive) {
  const f = featureById(d, fid);
  return { part: f.part, count: featuresOf(d, f.part).findIndex((x) => x.id === fid) + (inclusive ? 1 : 0) };
}
function activeSketch() {
  const sid = draft?.feature.type === 'extrude' ? draft.feature.sketch : selectedFeature;
  return featureById(store.state.doc, sid)?.type === 'sketch'
    ? featureById(store.state.doc, sid)
    : null;
}
function sketchFrame(f) {
  return (
    store.state.build?.features.find((r) => r.id === f.id)?.frame ??
    frameOfSketch(f, store.state.build?.bodies ?? []).frame
  );
}
/** A sketch's frame in space: its own frame, placed with its part (and shifted when Explode is on). */
function placedFrame(f) {
  const m = explodeMatrix(f.part, placementOf(f.part));
  return Mat.isIdentity(m) ? sketchFrame(f) : Mat.frame(m, sketchFrame(f));
}
function profileData() {
  const s = activeSketch();
  if (!s || aside(s.part)) return null;
  try {
    return { s, frame: placedFrame(s), regions: findRegions(s) };
  } catch {
    return null;
  }
}
function drawProfiles(ctx) {
  const data = profileData();
  if (!data) return;
  const { s, frame, regions } = data,
    project = (p) => view.project(toWorld(frame, p));
  for (const r of regions) {
    ctx.beginPath();
    for (const loop of [r.outer, ...r.holes]) {
      polygonOf(loop).forEach((p, i) => {
        const q = project(p);
        if (i) ctx.lineTo(q[0], q[1]);
        else ctx.moveTo(q[0], q[1]);
      });
      ctx.closePath();
    }
    const chosen = draft?.feature.profiles?.some(
      (ref) => resolveProfile(regions, ref)?.region === r
    );
    ctx.fillStyle = chosen ? shade('#1da57d39', '#39b78e5b') : shade('#2d9b8c15', '#34a09122');
    ctx.fill('evenodd');
  }
  ctx.strokeStyle = shade('#279680', '#4bb39c');
  ctx.lineWidth = 1.25;
  for (const c of curvesOf(s)) {
    ctx.beginPath();
    const n = c.kind === 'line' ? 1 : 96;
    for (let i = 0; i <= n; i++) {
      const q = project(curvePoint(c, i / n));
      if (i) ctx.lineTo(q[0], q[1]);
      else ctx.moveTo(q[0], q[1]);
    }
    ctx.stroke();
  }
}
function modelClick(p, e) {
  if (modal) return;
  checkMeasureNote();
  // "Measure to another" was pressed: this chooses the second thing, whatever is drawn over it.
  const second = !!measureNote?.on && !seatCam && !e.shiftKey;
  const bubble = second || draft || replaneId || seatCam ? null : noteAt(p);
  if (bubble) {
    noting = false;
    openNote(bubble.id);
    return;
  }
  if (noting && !draft && !replaneId) {
    const hit = view.pick(...p, pickFilter(), e.altKey, seatCam);
    if (!hit) {
      toast('Click or tap on the model, where the note goes. Esc stops.');
      return;
    }
    noting = false;
    renderTools();
    newNoteDialog(hit);
    return;
  }
  const label = second || draft || replaneId || seatCam ? null : labelAt(p);
  if (label) {
    editDimension(label);
    return;
  }
  selectedDim = null;
  if (replaneId) {
    const h = view.pick(...p, 'face');
    if (h) {
      try {
        const b = pickedBody(h);
        if (b.instance) throw Error(LINKED);
        if (b.part !== featureById(store.state.doc, replaneId)?.part)
          throw Error('Choose a face of the same part as the sketch.');
        changePlane({ kind: 'face', ref: faceRefFrom(b, h.face) });
      } catch (error) {
        toast(error.message);
      }
    }
    return;
  }
  if (draft?.feature.type === 'extrude') {
    const data = profileData(),
      uv = data && VM.planePoint(view.view, view.vp, ...p, data.frame),
      r = uv && regionAt(data.regions, uv);
    if (r) {
      toggleRegion(r);
      return;
    }
  }
  const hit = view.pick(...p, pickFilter(), e.altKey, seatCam);
  // the picture of the click, for what is later made where it was (holeAt): the camera may be turned, the phone too,
  // and Hole pressed with a mouse after a finger chose the face; a headset's seat has none of the page's
  if (hit) hit.cam = seatCam ? null : { view: view.view, vp: { ...view.vp }, finger: byFinger };
  if (draft && ['fillet', 'chamfer'].includes(draft.feature.type) && hit?.type === 'edge') {
    toggleEdge(hit);
    return;
  }
  if (draft?.feature.type === 'combine') {
    if (hit) toggleTool(pickedBody(hit).part);
    return;
  }
  if (draft?.feature.type === 'hole' && hit?.type === 'face') {
    setHoleFace(hit);
    return;
  }
  if (!hit && second) {
    toast('Tap a face or an edge of the model.'); // a finger misses easily: the first thing stays chosen
    return;
  }
  if (!hit) {
    clearSurfaceHover();
    if (selection.length) id('context-note').textContent = ''; // what it says is of what was chosen
    selection = [];
    pointed = null;
    view.select([]);
    // The cut surface of a part is not a face of it: the part is what is meant.
    const cutBody = draft ? null : view.pickBodies.find((b) => b.id === view.cutAt(...p, seatCam));
    if (cutBody) {
      if (cutBody.part !== selectedPart) selectPart(cutBody.part);
      id('context-note').textContent = `The cut through ${partById(store.state.doc, cutBody.part)?.name ?? 'a part'} · ${byFinger ? 'Tap a face inside to measure it.' : 'Click a face inside to measure it; Shift-click another for the distance between them.'}`;
    }
    renderFeatureActions();
    return;
  }
  const key = (h) => `${h.body}:${h.type}:${h.face ?? h.edge}`;
  if (second && selection.some((h) => key(h) === key(hit))) {
    toast('That one is chosen already: tap another face or edge.');
    return;
  }
  selection = second
    ? [...selection.filter(stillThere), hit]
    : e.shiftKey
    ? selection.some((h) => key(h) === key(hit))
      ? selection.filter((h) => key(h) !== key(hit))
      : [...selection, hit]
    : [hit];
  selectedFeature = null;
  const b = pickedBody(hit);
  if (!draft && b.part !== selectedPart) {
    selectedPart = b.part;
    refreshScene();
  }
  if (!draft) updateSurfaceHover(p, hit, e.altKey, seatCam);
  view.select(selection);
  view.dirty();
  renderBrowser();
  showSelectionNote();
  renderColourPanel();
}
function renderTools() {
  if (editor) {
    id('mode-pill').textContent = 'SKETCH';
    setHTML('tools',
      [
        ['select', 'Select', 'Select and drag geometry · Esc'],
        ['line', 'Line', 'Draw connected lines · L'],
        ['rectangle', 'Rectangle', 'Draw a rectangle with horizontal and vertical sides · R'],
        ['circle', 'Circle', 'Draw a circle by centre and radius · C'],
        ['arc', 'Arc', 'Draw a counter-clockwise arc: centre, start, end · A'],
        ['point', 'Point', 'Place a sketch point · P'],
      ]
        .map(([a, l, t]) => tool(a, l, t, editor.tool === a))
        .join('') +
      '<span class="tool-divider"></span>' +
      tool(
        'dimension',
        'Dimension',
        'Select geometry, then add a driving or reference dimension · D'
      ) +
      tool(
        'construction',
        'Construct',
        'Toggle construction geometry for selected curves or new geometry · X',
        editor.construction
      ) +
      '<button class="primary finish" data-action="finish" title="Finish this sketch and rebuild the model · Ctrl+Enter">✓ <span>Finish sketch</span></button>'
    );
  } else {
    id('mode-pill').textContent = 'MODEL';
    setHTML('tools',
      tool('sketch', 'Sketch', 'Draw on an origin plane or the selected flat face · S') +
      '<span class="tool-divider"></span>' +
      tool(
        'extrude',
        'Extrude',
        'Give closed sketch areas depth: new body, join, cut or intersect · E'
      ) +
      tool('hole', 'Hole', 'Drill a blind or through hole on a flat face · H') +
      '<span class="tool-divider"></span>' +
      tool('fillet', 'Fillet', 'Round the selected solid edges · F') +
      tool('chamfer', 'Chamfer', 'Bevel the selected solid edges · Shift+F') +
      '<span class="tool-divider"></span>' +
      tool('box', 'Box', 'A box as a new part, without a sketch · B') +
      tool('cylinder', 'Cylinder', 'A cylinder as a new part, without a sketch') +
      tool('sphere', 'Sphere', 'A sphere as a new part, without a sketch') +
      '<span class="tool-divider"></span>' +
      tool(
        'combine',
        'Combine',
        'Join other parts to the selected part, cut them out of it, or keep what they share'
      ) +
      tool(
        'move-part',
        'Move',
        'Place the selected part: drag it, type its position and rotation, choose its parent · M'
      ) +
      tool('colour', 'Colour', 'Give the selected faces, or the selected part, a colour') +
      tool('note', 'Note', 'Mark a part, a face, an edge or a point and write a note on it, as a speech bubble: an agent reads it with where it is · N', noting) +
      tool('new-part', 'Part', 'Start a new, empty part: the next sketch goes into it') +
      tool('new-group', 'Group', 'A group: a container for parts. It has a place and no shape; it moves, turns, hides and colours what is in it')
    );
  }
  id('undo').disabled = editor ? !editor.canUndo : !store.history.canUndo;
  id('redo').disabled = editor ? !editor.canRedo : !store.history.canRedo;
  renderAgentUndo();
}
function renderAgentUndo() {
  const button = id('undo-agent'), steps = store.history.agentUndoSteps;
  button.hidden = steps < 2 || !!(editor || draft || mover || replaneId);
  if (button.hidden) return;
  button.disabled = agentBusy || store.state.busy;
  const text = `Undo agent (${steps})`;
  if (button.textContent !== text) {
    button.textContent = text;
    button.title = `Undo ${steps} agent changes`;
    button.setAttribute('aria-label', button.title);
  }
}
let browserSignature = '';
/** The drawing shown over the model (the sheet), what it was last drawn from, and the newest drawing of it. */
let openSheet = null,
  sheetSeen = null,
  sheetTurn = 0;
/** Outer dimensions of a part or group along its own X, Y and Z axes, plus visible volume and estimated mass, or '' when it has no built solid. */
function partSize(p) {
  const d = store.state.doc,
    bodies = store.state.build?.bodies ?? [];
  if (!bodies.length) return '';
  let boxes;
  if (alone?.part === p.id) {
    const invW = Mat.invert(placementOf(p.id, d));
    boxes = shownScene(bodies, d).map((b) => bodyBox(Mat.mul(invW, b.matrix), b));
  } else {
    boxes = contentOf(d, p.id).flatMap((item) =>
      bodies.filter((b) => b.part === item.from).map((b) => bodyBox(item.rel, b))
    );
  }
  if (!boxes.length) return '';
  const dims = [0, 1, 2].map((i) => Math.max(...boxes.map((b) => b[1][i])) - Math.min(...boxes.map((b) => b[0][i])));
  if (!dims.every(Number.isFinite)) return '';
  const text = `${dims.map(mm).join(' × ')} mm`,
    sizeHtml = `<p class="part-size" title="${esc(`Outer size along ${p.name}'s X, Y and Z axes: ${text}`)}">${esc(text)}</p>`;
  const shown = shownScene(bodies, d),
    vis = alone?.part === p.id ? { own: shown, children: [], all: shown } : partVisibleBodies(d, shown, p.id);
  if (!vis.all.length) return sizeHtml;
  const { material: mat, massG } = massSummary(vis.all, materialFor(d, materialPref)),
    volMm3 = sumVolume(vis.all),
    volText = formatVolumeCm3(volMm3),
    massText = formatMass(massG),
    massLine = `${volText} · ${massText} (${mat?.name ?? 'Mixed'})`,
    scopeNote = !p.group && vis.children.length ? ' (including visible child parts)' : '',
    massTip = `Visible volume and estimated mass of ${p.name}${scopeNote} at 100% infill · ${materialLabel(mat)} · ${volText} (${formatVolumeMm3(volMm3)}), ${massText}`;
  return sizeHtml + `<p class="part-mass" title="${esc(massTip)}">${esc(massLine)}</p>`;
}
function export2dTarget() {
  if (editor) {
    return { kind: 'sketch', sketch: editor.feature, open: true, label: editor.feature.name };
  }
  const d = store.state.doc,
    f = selectedFeature ? featureById(d, selectedFeature) : null;
  if (f?.type === 'sketch') {
    return { kind: 'sketch', sketch: f, open: false, label: f.name };
  }
  const sel = draft || mover ? [] : selection.filter(stillThere);
  if (sel.length === 1) {
    const hit = sel[0],
      b = pickedBody(hit);
    if (hit.type === 'face' && b) {
      const fInfo = b.mesh.faces[hit.face];
      if (fInfo?.plane) {
        const p = partById(d, b.part),
          placed = { ...b, matrix: trueMatrix(b) },
          sideEntry = Object.entries(sidesOf(placed)).find(([, idx]) => idx === hit.face),
          faceLabel = sideEntry ? `${sideEntry[0][0].toUpperCase()}${sideEntry[0].slice(1)} face` : `Face ${hit.face}`;
        return {
          kind: 'face',
          bodyId: b.instance ? b.source : b.id,
          partId: b.part,
          face: hit.face,
          matrix: placed.matrix,
          label: `${faceLabel} of ${p?.name ?? b.id}`,
        };
      }
      return {
        kind: 'none',
        reason: 'The selected face is curved. Select a flat face on a solid or a sketch to export 1:1 mm DXF or SVG.',
      };
    }
    if (hit.type === 'edge') {
      return {
        kind: 'none',
        reason: 'An edge is selected. Select a flat face on a solid or a sketch to export 1:1 mm DXF or SVG.',
      };
    }
  }
  if (sel.length > 1) {
    return {
      kind: 'none',
      reason: 'Multiple items are selected. Select a single flat face or a sketch to export 1:1 mm DXF or SVG.',
    };
  }
  return {
    kind: 'none',
    reason: 'Select a flat face on the model or a sketch in the tree to export 1:1 mm DXF or SVG.',
  };
}
const export2dButtons = (what) =>
  `<button data-action="export-2d-dxf" title="Export ${esc(
    what
  )} as 1:1 mm 2D DXF (ASCII R12, OUTER and HOLES layers) for laser cutting or CNC">2D DXF</button><button data-action="export-2d-svg" title="Export ${esc(
    what
  )} as 1:1 mm 2D SVG (hairline strokes, no background) for laser cutting or Inkscape">2D SVG</button>`;
function renderFeatureActions() {
  if (jointDrag?.kind === 'panel') return;
  const f = featureById(store.state.doc, selectedFeature),
    p = f ? null : partById(store.state.doc, selectedPart),
    t2d = export2dTarget();
  const about = (x) =>
    x.description
      ? `<p class="described" data-action="${f ? 'rename-feature' : 'rename-part'}" title="What ${esc(x.name)} is and why: click to change it">${esc(x.description)}</p>`
      : '';
  if (p) {
    setHTML('browser-actions', about(p) + partSize(p) + (p.joint ? jointControls(p) : p.pin ? `<p class="joint-together">${pinText(store.state.doc, p)}.</p>` : '') + jointsUnder(p) + `<button data-action="move-part" title="Place ${esc(
      p.name
    )}: position, rotation and parent · M">Move</button>${
      alone?.part === p.id
        ? '<button data-action="alone-off" title="Show the parts that were shown before, from where you saw them. What was hidden stays hidden.">Back to model</button>'
        : `<button data-action="alone" title="Show only ${esc(p.name)}, and all of it in the view. Nothing in the project changes">Show alone</button>`
    }<button data-action="copy-part" title="A copy of its own, with its own history, free to change">Copy</button><button data-action="link-part" title="A linked copy: it shows this part in another place and changes with it">Linked copy</button>${
      p.link
        ? '<button data-action="unlink-part" title="Make this linked copy a part of its own, with its own history">Unlink</button>'
        : p.source
        ? `<button data-action="update-import" title="Bring it to the newest version of its file (${esc(p.source.name)})">Update</button><button data-action="unlink-part" title="Make it the project's own, to change: it no longer follows its file">Unlink</button>`
        : ''
    }<button data-action="rename-part" title="Its name, and what it is, what it is for and why it is made so: what an agent reads before it changes it">Describe</button>${
      p.link ? '' : '<button data-action="new-drawing" title="A drawing of this part for the workshop: views, sizes and a title block, to print as PDF">Drawing</button>'
    }<button data-action="export-part" title="Export this part alone, with what stands under it: 3MF, GLB, STL or STEP">Export</button>${
      t2d.kind === 'face' ? export2dButtons(t2d.label) : ''
    }${
      p.group ? '<button data-action="ungroup" title="Take the group away and leave what is in it where it is">Ungroup</button>' : ''
    }<button data-action="delete-part" title="Delete this part, its history and the parts under it">Delete</button>`);
    return;
  }
  setHTML('browser-actions', f
    ? about(f) + `<button data-action="edit-feature" title="Edit ${esc(
        f.name
      )}">Edit</button><button data-action="rename-feature" title="Its name, and what this step does and why: what an agent reads before it changes it">Describe</button>${
        f.type === 'sketch'
          ? '<button data-action="replane" title="Choose another origin plane or flat face for this sketch">Plane…</button>' +
            export2dButtons(f.name)
          : ''
      }<button data-action="suppress" title="${
        f.suppressed ? 'Enable' : 'Suppress'
      } this feature without deleting it">${
        f.suppressed ? 'Enable' : 'Suppress'
      }</button><button data-action="rollback" title="Show the model immediately after this feature">Roll here</button><button data-action="delete-feature" title="Delete this feature; references to it will be reported as lost">Delete</button>`
    : '');
}
function renderBrowser() {
  const doc = store.state.doc,
    box = id('browser-content');
  const signature = JSON.stringify(
    editor
      ? [editor.feature, editor.analysis.dof]
      : [
          doc,
          store.state.build?.features,
          store.state.build?.bodies.map((b) => b.id),
          store.state.build?.used,
          rolled,
          selectedPart,
          [...collapsed],
          alone?.part,
          openSheet,
          numberEdit ? [!!numberEdit.creating, !!numberEdit.renaming, numberEdit.name] : null,
          selectedNote,
          notesResolved,
        ]
  );
  if (signature === browserSignature) {
    if (editor) {
      for (const row of box.querySelectorAll('[data-cid]'))
        row.classList.toggle('selected', editor.selection.includes(row.dataset.cid));
      const note = box.querySelector('.browser-note');
      if (note)
        note.textContent = editor.selection.length
          ? editor.selection.join(', ') + ' selected'
          : 'Select points or curves. Shift-click adds to your selection.';
    } else {
      for (const row of box.querySelectorAll('[data-feature]'))
        row.classList.toggle('selected', selectedFeature === row.dataset.feature);
      for (const row of box.querySelectorAll('[data-part]'))
        row.classList.toggle('selected', !selectedFeature && selectedPart === row.dataset.part);
      renderFeatureActions();
    }
    return;
  }
  browserSignature = signature;
  if (editor) {
    if (numberEdit && !numberEdit.busy) numberEdit = null;
    const s = editor.feature,
      a = editor.analysis;
    box.innerHTML = `<div class="dof ${a.dof === 0 ? 'fully' : ''}"><strong>${
      a.dof === 0 ? '✓' : a.dof
    }</strong><span>${
      a.dof === 0 ? 'Fully constrained' : 'degrees of freedom'
    }</span></div><div class="legend"><span>Free</span><span>Constrained</span></div><div class="group-title">CONSTRAINTS <b>${
      s.constraints.length
    }</b></div><div class="constraint-grid">${Object.entries(constraintNames)
      .map(
        ([type, [symbol, name]]) =>
          `<button data-constraint="${type}" title="${esc(
            name
          )}: select compatible geometry with Shift-click, then apply"><b>${symbol}</b>${name}</button>`
      )
      .join('')}</div><div class="browser-note">${
      editor.selection.length
        ? esc(editor.selection.join(', ')) + ' selected'
        : 'Select points or curves. Shift-click adds to your selection.'
    }</div><div class="tree-section">${s.constraints
      .map(
        (c) =>
          `<div role="button" tabindex="0" class="constraint-row ${
            editor.selection.includes(c.id) ? 'selected' : ''
          }" data-cid="${c.id}" title="${
            DIMENSIONS.includes(c.type)
              ? 'Double-click to edit this dimension'
              : 'Select this constraint; Delete removes it'
          }"><span class="c-id">${c.id}</span><span class="c-name">${esc(
            constraintNames[c.type]?.[1] ??
              {
                distance: 'Distance',
                distancePL: 'Point–line',
                radius: 'Radius',
                diameter: 'Diameter',
                angle: 'Angle',
              }[c.type] ??
              c.type
          )}</span>${
            DIMENSIONS.includes(c.type)
              ? `<span class="c-value">${c.driven ? '(' : ''}${fmt(measure(s, c))}${
                  c.driven ? ')' : ''
                }${c.formula && !c.driven ? ' = ' + esc(c.formula) : ''}</span>`
              : ''
          }</div>`
      )
      .join('')}</div><div class="browser-note">${editor.regions.length} closed ${
      editor.regions.length === 1 ? 'area' : 'areas'
    } · ${s.entities.length} entities</div>`;
    setHTML('browser-actions',
      export2dButtons(s.name) +
      '<button data-action="delete-sketch" title="Delete the selected sketch geometry or constraints · Delete">Delete selected</button><button data-action="discard-sketch" title="Discard all changes made in this sketch session">Discard sketch</button>'
    );
    return;
  }
  const results = new Map(store.state.build?.features.map((r) => [r.id, r])),
    bodies = store.state.build?.bodies ?? [],
    used = usedParts(),
    symbols = { import: '⇩', sketch: '▱', extrude: '⬡', revolve: '◔', hole: '⊙', fillet: '◜', chamfer: '◩', shell: '◫', mirror: '◧', sweep: '⌇', loft: '⏢', box: '▣', cylinder: '◎', sphere: '●', combine: '◐' };
  const featureRow = (f, depth) => {
    const r = results.get(f.id);
    return `<button class="tree-row ${selectedFeature === f.id ? 'selected' : ''} ${
      r?.status ?? ''
    }" style="--depth:${depth}" data-feature="${f.id}" title="${esc(
      (r?.message ?? f.name + ' · Double-click to edit') + (f.description ? '\n\n' + f.description : '')
    )}"><span class="feature-symbol">${symbols[f.type] ?? '◇'}</span><span class="tree-name">${esc(
      f.name
    )}</span><span class="dot"></span></button>`;
  };
  // Only groups fold their children away. Count each feature at the outermost folded
  // group hiding it, or at its own part if just its history is folded.
  const foldedGroup = (id) => collapsed.has(id) && partById(doc, id)?.group,
    hiddenErrors = new Map();
  if (collapsed.size) {
    for (const f of doc.features) {
      if (results.get(f.id)?.status !== 'error') continue;
      const row = ancestorsOf(doc, f.part).findLast(foldedGroup) ?? f.part;
      if (collapsed.has(row)) hiddenErrors.set(row, (hiddenErrors.get(row) ?? 0) + 1);
    }
  }
  const partRows = treeOrder(doc)
    .filter(({ part: p }) => !ancestorsOf(doc, p.id).some(foldedGroup))
    .map(({ part: p, depth }) => {
      const fs = featuresOf(doc, p.id),
        own = bodies.filter((b) => b.part === p.id),
        open = !collapsed.has(p.id),
        source = p.link ? partById(doc, p.link) : null,
        inside = p.group ? childrenOf(doc, p.id).length : 0;
      const newer = p.source ? share?.newestOf(p.source.link) : undefined;
      const moved = p.joint ? `${p.joint.type === 'revolute' ? '⟳' : '⇕'} ${valueText(p.joint)}${p.joint.follows ? ' with ' + (partById(doc, p.joint.follows.part)?.name ?? '?') : ''}` : '';
      const said = p.source
        ? `v${p.source.version} of ${p.source.name}${newer > p.source.version ? ` · v${newer} is out` : ''}`
        : p.group
        ? inside
          ? `${inside} ${inside === 1 ? 'part' : 'parts'}`
          : 'empty'
        : used.has(p.id)
        ? used.get(p.id) === p.parent
          ? 'tool'
          : 'tool of ' + (partById(doc, used.get(p.id))?.name ?? 'a part')
        : p.link
        ? source
          ? 'copy of ' + source.name
          : 'original is gone'
        : '';
      const pinned = p.pin ? 'pinned to ' + (partById(doc, p.pin.on.part)?.name ?? '?') : '';
      const note = [said, moved, pinned].filter(Boolean).join(' · '),
        caption = `<span class="tree-name">${esc(p.name)}</span>${note ? `<span class="part-note">${esc(note)}</span>` : ''}`,
        errors = hiddenErrors.get(p.id),
        twist = `${open ? 'Fold away' : 'Show'} ${p.group ? 'what is in this group' : 'the history of this part'}`;
      return (
        `<div role="button" tabindex="0" aria-label="${esc([p.name, note, errors && `${errors} hidden error${errors === 1 ? '' : 's'}`].filter(Boolean).join(' · '))}" draggable="true" class="tree-row part-row ${
          !selectedFeature && selectedPart === p.id ? 'selected' : ''
        } ${used.has(p.id) ? 'used' : ''} ${p.hidden ? 'hidden-part' : ''} ${aside(p.id, doc) ? 'aside-part' : ''} ${p.group ? 'group-row' : ''}" style="--depth:${depth}" data-part="${
          p.id
        }" title="${esc(p.name)}${
          used.has(p.id) ? ' (tool of ' + esc(partById(doc, used.get(p.id))?.name ?? 'a part') + ')' : note ? ' (' + esc(note) + ')' : ''
        } · ${
          p.group ? 'A group: click to select, double-click to place it, drag parts onto it to put them in' : 'Click to select, double-click to place it, drag onto another part to put it under that'
        }${p.description ? esc('\n\n' + p.description) : ''}">${
          fs.length || inside
            ? `<button class="twist" data-twist="${p.id}" title="${twist}" aria-label="${twist}" aria-expanded="${open}"${
                errors ? ` aria-describedby="errors-${p.id}"` : ''
              }>${open ? '▾' : '▸'}</button>`
            : '<span class="twist"></span>'
        }<span class="feature-symbol">${p.source ? '⇲' : p.group ? '▤' : p.link ? '⧉' : fs.length ? '⬢' : '▢'}</span>${
          errors
            ? `<span class="part-problem"><span class="part-caption">${caption}</span><span class="hidden-errors" id="errors-${p.id}">${errors} hidden error${errors === 1 ? '' : 's'}</span></span>`
            : caption
        }<button class="swatch" aria-label="Change colour of ${esc(p.name)}" data-part-colour="${
          p.id
        }" style="--c:${p.color ?? 'transparent'}" title="The colour of this part: click to change it"></button><button class="eye" aria-label="${p.hidden ? 'Show' : 'Hide'} ${esc(p.name)}" data-part-eye="${
          p.id
        }" title="${p.hidden ? 'Show' : 'Hide'} this part and the parts under it">${
          p.hidden ? '○' : '◉'
        }</button></div>` +
        (open
          ? fs.map((f) => featureRow(f, depth + 1)).join('') +
            (own.length > 1 || own.some((b) => doc.bodies[b.id]?.hidden)
              ? own
                  .map(
                    (b, i) =>
                      `<div class="tree-row body-row" style="--depth:${
                        depth + 1
                      }"><span class="feature-symbol">⬡</span><button class="tree-name" data-body="${
                        b.id
                      }" title="Rename this body">${esc(
                        doc.bodies[b.id]?.name ?? 'Body ' + (i + 1)
                      )}</button><button class="eye" aria-label="${doc.bodies[b.id]?.hidden ? 'Show' : 'Hide'} ${esc(doc.bodies[b.id]?.name ?? 'Body ' + (i + 1))}" data-visible="${b.id}" title="${
                        doc.bodies[b.id]?.hidden ? 'Show' : 'Hide'
                      } this body">${doc.bodies[b.id]?.hidden ? '○' : '◉'}</button></div>`
                  )
                  .join('')
              : '')
          : '')
      );
    })
    .join('');
  const activeEl = document.activeElement,
    restoreRow = box.contains(activeEl) && activeEl.matches(':focus-visible') &&
      ['data-part', 'data-twist', 'data-feature', 'data-part-eye', 'data-part-colour', 'data-drawing'].find(a => activeEl.hasAttribute(a)),
    previousInput = activeEl?.closest?.('.number-editor')
      ? {
          id: activeEl.id || null,
          mode: activeEl.closest('.number-form') ? 'form' : 'inline',
          editing: activeEl.closest('[data-number]')?.dataset.number ?? (activeEl.closest('[data-number-new]') ? '' : null),
          start: typeof activeEl.selectionStart === 'number' ? activeEl.selectionStart : null,
          end: typeof activeEl.selectionEnd === 'number' ? activeEl.selectionEnd : null,
          dir: activeEl.selectionDirection ?? null,
        }
      : null,
    folds = foldable(doc),
    unfold = folds.every((p) => collapsed.has(p.id)), // while any is open, the button folds the rest too
    foldAll = unfold ? 'Open all parts' : 'Fold away all parts',
    hidden = hiddenIn(doc, bodies),
    showAll = hidden.parts.length || hidden.bodies.length ? 'Show all hidden ' + hiddenNoun(hidden) : '';
  box.innerHTML = `<div class="tree-section"><div class="group-title">ORIGIN <button class="eye" data-action="planes" aria-label="Origin planes" aria-pressed="${showPlanes}" title="Show or hide the three origin planes">◇</button></div>${[
    'XY',
    'XZ',
    'YZ',
  ]
    .map(
      (p) =>
        `<button class="tree-row" data-plane="${p}" title="Create a sketch on the ${p} plane"><span class="feature-symbol">▱</span><span class="tree-name">${p} plane</span></button>`
    )
    .join('')}</div>${numbersSection(doc)}${notesSection(doc)}<div class="group-title">PARTS <b>${
    doc.parts.length
  }</b><span class="title-buttons">${
    showAll
      ? `<button class="eye" data-action="show-all" title="${showAll}" aria-label="${showAll}">${icon('show-all')}</button>`
      : ''
  }${
    folds.length > 1
      ? `<button class="eye" data-twist-all title="${foldAll}" aria-label="${foldAll}">${icon(unfold ? 'unfold-all' : 'fold-all')}</button>`
      : ''
  }<button class="eye" data-action="new-part" aria-label="New part" title="Start a new, empty part: the next sketch goes into it">+</button></span></div><div class="tree-section">${
    partRows ||
    '<div class="empty-tree">Each part keeps its own<br>editable history.<br>Start with a sketch or a box.</div>'
  }</div>${
    drawingsOf(doc).length
      ? `<div class="group-title">DRAWINGS <b>${drawingsOf(doc).length}</b></div><div class="tree-section">${drawingsOf(doc)
          .map(
            (d) =>
              `<button class="tree-row drawing-row ${openSheet === d.id ? 'selected' : ''}" data-drawing="${d.id}" title="${esc(d.name)}: ${d.sheet}, ${scaleText(
                d.scale
              )} · Click to see the sheet, click again to go back to the model"><span class="feature-symbol">▭</span><span class="tree-name">${esc(
                d.name
              )}</span><span class="part-note">${esc(partById(doc, d.part)?.name ?? '')}</span></button>`
          )
          .join('')}</div>`
      : ''
  }${
    rolled
      ? '<div class="browser-note">History is rolled back.<br><button data-action="end-history" title="Rebuild through the last feature">Return to end</button></div>'
      : ''
  }`;
  if (numberEdit) wireNumberInput(previousInput);
  renderFeatureActions();
  // Selecting or folding a part recreates the row, sometimes again after a build.
  if (!numberEdit && restoreRow) {
    const value = CSS.escape(activeEl.getAttribute(restoreRow));
    box.querySelector(`[${restoreRow}="${value}"]`)?.focus();
  }
}
// ------------------------------------------------------------------ notes on the model
// A note marks a part, a face, an edge or a point of the model and says something about it (doc/notes.js):
// a speech bubble in the view, a row under NOTES in the list. Note (N) and a click on the model make one;
// its bubble or its row opens it, to answer, resolve or delete it. An agent reads them (list_notes) with
// the part, what is marked and the point, and answers in the same thread (edit_note).

/** Who writes a note in this page: the person signed in, by their name. */
const personAuthor = () => ({ kind: 'person', name: String(share?.signedIn()?.name ?? 'person').slice(0, 80) });
const shownVersion = () => {
  const o = share?.opened();
  return modelVersion(store.state.doc, o ? { name: o.name, version: o.base ?? o.version } : null);
};
/** Each note with where its mark is in the model as it is on screen now. */
function notesNow() {
  const d = viewDoc(),
    build = store.state.build;
  if (notesSeen.doc === d && notesSeen.build === build) return notesSeen.rows;
  const bodies = build?.bodies ?? [],
    world = worldOf(d);
  notesSeen = { doc: d, build, rows: notesOf(d).map((note) => ({ note, now: whereNow(d, note, bodies, world) })) };
  return notesSeen.rows;
}
const noteNumber = (n) => n.id.slice(1);
/** The bubbles, over everything else in the view. */
function drawNotes(ctx) {
  noteBoxes = [];
  if (editor || mover) return;
  const vp = view.vp,
    narrow = vp.w < 520,
    rows = notesNow().filter(({ note }) => (note.status === 'open' || notesResolved || note.id === selectedNote) && !aside(note.target.part));
  const items = rows.flatMap(({ note, now }) => {
    const off = explodeShift(note.target.part),
      s = view.project(off ? VM.add(now.world, off) : now.world);
    if (!Number.isFinite(s[0]) || !Number.isFinite(s[1])) return [];
    const words = excerpt(note.text, narrow ? 18 : 30);
    return [{ id: note.id, at: [s[0], s[1]], w: bubbleWidth(ctx, noteNumber(note), words), words, note, now }];
  });
  // the bar over the view (Isometric … X-ray) and the line under it are not for bubbles
  const bar = document.querySelector('.viewbar')?.getBoundingClientRect(),
    canvasTop = view.canvas.getBoundingClientRect().top,
    top = bar && bar.height ? bar.bottom - canvasTop + 26 : 0;
  const cube = view.cube.box,
    taken = cube ? [{ x: cube.x, y: cube.y, w: cube.size, h: cube.size }] : [];
  const drawn = layoutBubbles(items, { ...vp, top, taken }).map((placed) => {
    const it = items.find((x) => x.id === placed.id),
      gone = it.now.status !== 'ok',
      done = it.note.status === 'resolved';
    return {
      at: placed.at,
      box: placed.box,
      number: (gone ? '⚠ ' : done ? '✓ ' : '') + noteNumber(it.note),
      words: it.words,
      look: gone ? BUBBLE.lost() : done ? BUBBLE.resolved() : BUBBLE.open(),
      chosen: it.id === selectedNote,
      done,
      dashed: gone,
      id: it.id,
    };
  });
  // the lines and dots first, the bubbles over them: no line crosses the words of another bubble; the chosen one on top
  drawn.sort((a, b) => a.chosen - b.chosen);
  for (const b of drawn) drawBubble(ctx, b, 'line');
  for (const b of drawn) {
    drawBubble(ctx, b, 'bubble');
    noteBoxes.push({ id: b.id, box: b.box });
  }
}
const noteAt = (p) => noteBoxes.findLast((b) => inBox(b.box, p, 4)) ?? null;
/** What a note marks, in words: "face 3 of Plate", "the part Plate". */
function markText(note, now) {
  const t = note.target,
    name = partById(store.state.doc, t.part)?.name ?? t.part_name,
    which = now?.face ?? now?.edge ?? t.index;
  if (now?.status === 'part_gone') return `${t.kind === 'part' ? 'the part' : 'a ' + t.kind + ' of'} ${t.part_name}, which is gone`;
  return t.kind === 'part' ? `the part ${name}` : t.kind === 'point' ? `a point of ${name}` : `${t.kind} ${which ?? '?'} of ${name}`;
}
const xyz = (v) => '(' + v.map((x) => fmt(x, 2)).join(', ') + ') mm';
const when = (iso) => {
  const t = new Date(iso);
  return Number.isNaN(+t) ? '' : t.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
};
/** The camera as the note was made, or else turned to its point. */
function lookAtNote(nid) {
  const row = notesNow().find((r) => r.note.id === nid);
  if (!row) return;
  selectedNote = nid;
  if (aside(row.note.target.part)) {
    endAlone(false);
    refreshScene();
  }
  const off = explodeShift(row.note.target.part),
    target = off ? VM.add(row.now.world, off) : [...row.now.world],
    c = row.note.camera;
  if (c) view.view = { ...view.view, target, quat: [...c.quat], dist: c.dist, fov: c.fov ?? view.view.fov, ortho: !!c.ortho };
  else view.view = { ...view.view, target };
  renderBrowser();
  view.dirty();
}
/** A new note on what was clicked: what it marks (the face or edge, the very point, or the whole part) and what it says. */
function newNoteDialog(hit) {
  const b = pickedBody(hit);
  if (!b) return;
  const d = store.state.doc,
    part = partById(d, b.part),
    m = trueMatrix(b),
    kind = hit.type,
    index = hit.face ?? hit.edge,
    world = Mat.point(m, hit.point);
  const choices = [
    [kind, kind === 'face' ? `This face (face ${index})` : `This edge (edge ${index})`],
    ['point', 'This very point'],
    ['part', `The whole part, ${part?.name ?? b.part}`],
  ];
  showModal(
    'New note',
    `<label class="field note-field"><span>Note</span><span class="note-input"><textarea id="note-text" rows="5" maxlength="${MAX_NOTE}" placeholder="What should change here, or what you wonder about it" title="What the note says: an agent reads it, with where it is"></textarea></span></label>` +
      `<label class="field"><span>Marks</span><select id="note-marks" title="What the note is about">${choices.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('')}</select></label>` +
      `<p class="hint">On ${esc(part?.name ?? b.part)} at ${xyz(world)}. An agent reads the note with what it marks and where: “fix what I marked”.</p>`,
    cancelButton + '<button class="primary" data-modal="save" title="Save the note · Ctrl+Enter">Save</button>',
    (action) => {
      if (action === 'save') {
        const text = id('note-text').value.trim();
        if (!text) return toast('Write what the note says.');
        const marks = id('note-marks').value,
          v = view.view;
        try {
          const off = explodeShift(b.part),
            camTarget = off ? VM.sub(v.target, off) : [...v.target],
            target = targetOf({ kind: marks, part: b.part, partName: part?.name ?? b.part, body: { ...b, id: b.instance ? b.source : b.id }, face: hit.face, edge: hit.edge, local: hit.point, matrix: m });
          const made = addNote(store.state.doc, {
            text,
            author: personAuthor(),
            created: new Date().toISOString(),
            status: 'open',
            target,
            camera: { target: camTarget, quat: [...v.quat], dist: v.dist, fov: v.fov, ortho: !!v.ortho },
            model: shownVersion(),
            replies: [],
          });
          store.commit(made.doc, 'Note');
          selectedNote = made.id;
          selection = [];
          view.select([]);
          id('context-note').textContent = `Note ${noteNumber({ id: made.id })} saved · an agent reads it with list_notes`;
        } catch (error) {
          return toast(error.message);
        }
      }
      closeModal();
      renderBrowser();
      view.dirty();
    },
    true
  );
}
/** A note opened: its text, what it marks and where, its thread; to answer, resolve or reopen, or delete. */
function openNote(nid) {
  const row = notesNow().find((r) => r.note.id === nid);
  if (!row) return;
  selectedNote = nid;
  renderBrowser();
  view.dirty();
  const { note, now } = row,
    t = note.target,
    done = note.status === 'resolved',
    warn =
      now.status === 'part_gone'
        ? `<p class="note-warn">⚠ The part ${esc(t.part_name)} is gone: the note stays where it was.</p>`
        : now.status === 'lost'
        ? `<p class="note-warn">⚠ The ${t.kind === 'edge' ? 'edge' : 'face'} it marked is no longer there: the note stays where it was on ${esc(partById(store.state.doc, t.part)?.name ?? t.part_name)}.</p>`
        : now.status === 'off'
        ? `<p class="note-warn">⚠ Face ${now.face} is still there, but no longer where the note was made: the note is at the nearest point of it.</p>`
        : '',
    changed = note.model.key !== shownVersion().key ? '<span class="note-changed" title="The model has been changed since the note was made">model changed since</span>' : '',
    who = (a) => `<b>${esc(a.name)}</b>${a.kind === 'agent' && a.name.toLowerCase() !== 'agent' ? ' <span class="note-agent">agent</span>' : ''}`;
  showModal(
    `Note ${noteNumber(note)}`,
    `<p class="note-meta"><span class="note-status ${note.status}">${done ? '✓ Resolved' : 'Open'}</span> ${who(note.author)} · ${esc(when(note.created))} ${changed}</p>` +
      `<p class="note-mark">Marks ${esc(markText(note, now))}<br><span>at ${xyz(now.world)} in space · ${xyz(now.local)} in the part's frame</span></p>` +
      warn +
      `<label class="field note-field"><span>Note <span class="note-draft" role="status"></span></span><span class="note-input"><textarea id="note-text" rows="3" maxlength="${MAX_NOTE}" title="What the note says">${esc(note.text)}</textarea></span></label>` +
      (note.replies.length
        ? `<div class="note-thread">${note.replies
            .map((r) => `<div class="note-reply by-${r.author.kind}"><p class="note-meta">${who(r.author)} · ${esc(when(r.at))}</p><p>${esc(r.text)}</p></div>`)
            .join('')}</div>`
        : '') +
      (note.resolved ? `<p class="hint">Resolved by ${esc(note.resolved.by.name)} · ${esc(when(note.resolved.at))}</p>` : '') +
      `<label class="field note-field"><span>Reply <span class="note-draft" role="status"></span></span><span class="note-input"><textarea id="note-reply" rows="2" maxlength="${MAX_NOTE}" placeholder="Reply in this note’s thread…" title="Reply to this note"></textarea></span></label>`,
    `<button data-modal="delete" class="danger" title="Take the note off the model, with its thread">Delete</button><button data-modal="look" title="Turn the camera to the note, as it was seen when it was made">Show</button><button data-modal="resolve" title="${
      done ? 'Open it again' : 'Mark it done'
    }">${done ? 'Reopen' : 'Resolve'}</button>` +
      cancelButton +
      '<button class="primary" data-modal="save" title="Save the text and the reply · Ctrl+Enter">Save</button>',
    (action) => {
      if (action !== 'cancel' && !noteById(store.state.doc, nid)) {
        closeModal();
        return toast('That note is no longer in the project.');
      }
      if (action === 'look') {
        // what was typed waits for the note to be opened again
        noteDraft = { id: nid, text: id('note-text').value, reply: id('note-reply').value };
        closeModal();
        lookAtNote(nid);
        return;
      }
      noteDraft = null;
      if (action === 'delete') {
        store.commit(removeNote(store.state.doc, nid), 'Delete note');
        selectedNote = null;
      } else if (action === 'save' || action === 'resolve') {
        const text = id('note-text').value.trim(),
          reply = id('note-reply').value.trim(),
          by = personAuthor(),
          at = new Date().toISOString();
        if (!text) return toast('A note needs some text; Delete takes it away.');
        let next = store.state.doc;
        if (text !== note.text) next = updateNote(next, nid, { text, modified: at });
        if (reply) next = replyTo(next, nid, { author: by, text: reply, at });
        if (action === 'resolve') next = setStatus(next, nid, !done, by, at);
        if (next !== store.state.doc) store.commit(next, action === 'resolve' ? (done ? 'Reopen note' : 'Note resolved') : reply ? 'Reply to a note' : 'Note');
      }
      closeModal();
      renderBrowser();
      view.dirty();
    },
    true
  );
  if (noteDraft?.id === nid) {
    id('note-text').value = noteDraft.text;
    id('note-reply').value = noteDraft.reply;
  }
  noteDraft = null;
  // Compare what Save would keep, both after Show and as the person types.
  for (const [field, saved] of [[id('note-text'), note.text], [id('note-reply'), '']]) {
    const status = field.closest('label').querySelector('.note-draft');
    const markDraft = () => {
      const message = field.value.trim() === saved ? '' : 'Unsaved draft';
      if (status.textContent !== message) status.textContent = message;
    };
    field.addEventListener('input', markDraft);
    markDraft();
  }
  modal.note = nid;
}
/** The notes in the list: each with its number, the start of its text and its part; open ones first. */
function notesSection(doc) {
  const rows = notesNow();
  // as the named numbers: no section until there is a note (the Note tool makes the first)
  if (editor || !rows.length) return '';
  const open = rows.filter((r) => r.note.status === 'open'),
    resolved = rows.length - open.length,
    list = [...open, ...rows.filter((r) => r.note.status === 'resolved')];
  return `<div class="group-title">NOTES <b>${open.length}${resolved ? ' · ✓' + resolved : ''}</b>${
    resolved ? `<button class="eye ${notesResolved ? 'on' : ''}" data-action="notes-resolved" aria-label="Resolved notes" aria-pressed="${notesResolved}" title="${notesResolved ? 'Hide' : 'Show'} the bubbles of resolved notes in the view">✓</button>` : ''
  }<button class="eye" data-action="note" aria-label="New note" title="A new note: click where it goes on the model · N">+</button></div><div class="tree-section">${
    list
          .map(({ note, now }) => {
            const gone = now.status !== 'ok',
              name = partById(doc, note.target.part)?.name ?? note.target.part_name;
            return `<button class="tree-row note-row ${note.status} ${gone ? 'gone' : ''} ${selectedNote === note.id ? 'selected' : ''}" data-note="${note.id}" title="${esc(
              `${note.text}\n\n${note.author.name} · ${when(note.created)} · marks ${markText(note, now)}${note.replies.length ? ` · ${note.replies.length} ${note.replies.length === 1 ? 'reply' : 'replies'}` : ''}\nClick to see it and answer`
            )}"><span class="note-badge">${gone ? '⚠' : note.status === 'resolved' ? '✓' : noteNumber(note)}</span><span class="tree-name">${esc(excerpt(note.text, 40))}</span><span class="part-note">${esc(name)}${
              note.replies.length ? ' · ' + note.replies.length + ' ↩' : ''
            }</span></button>`;
          })
          .join('')
  }</div>`;
}
// ------------------------------------------------------------------ named numbers in the list
/** The named number being created or edited in the list:
 *  { creating?, name, newName, text, initialText, description, descDirty?, renaming?, busy }. */
let numberEdit = null,
  numberCloseAfterPointer = null;
// Keep the editor and rows under the pointer until the click lands. Blurring on mousedown would
// close the editor or list of uses and shift rows or actions inside .browser between press and
// release. Draggable rows (parts) must not preventDefault on mousedown, so presses elsewhere in
// .browser defer closing until after mouseup/click (or drop/dragend); clicks outside .browser
// close immediately so a 3D viewport pick never re-focuses the form on re-render.
document.addEventListener('mousedown', (e) => {
  if (!numberEdit) return;
  if (!e.target.closest?.('.browser')) {
    if (!numberEdit.busy) closeNumberEdit();
    return;
  }
  if (
    (e.target.closest('.number-editor') && !e.target.closest('input, textarea, select')) ||
    e.target.closest('button[data-number], [data-twist-all], [data-action="show-all"], [data-action="new-number"], [data-action="new-part"]')
  ) {
    e.preventDefault();
    return;
  }
  if (e.button === 0 && !e.target.closest('.number-editor')) {
    const held = numberEdit;
    numberCloseAfterPointer = held;
    const finish = () => {
      window.removeEventListener('mouseup', finish, true);
      window.removeEventListener('drop', finish, true);
      window.removeEventListener('dragend', finish, true);
      window.removeEventListener('dragstart', onDrag, true);
      setTimeout(() => {
        if (numberCloseAfterPointer !== held) return;
        numberCloseAfterPointer = null;
        if (numberEdit === held && !numberEdit.busy) closeNumberEdit();
      });
    };
    const onDrag = () => {
      // Wait for drop or dragend so rows stay steady during the drag.
      window.removeEventListener('mouseup', finish, true);
    };
    window.addEventListener('mouseup', finish, true);
    window.addEventListener('drop', finish, true);
    window.addEventListener('dragend', finish, true);
    window.addEventListener('dragstart', onDrag, true);
  }
});
const numberFormHTML = (submitLabel, usesHTML = '') =>
  `<div class="number-form-row"><label class="number-field"><span>Name</span><input id="number-name-input" class="number-input" autocomplete="off" spellcheck="false" placeholder="e.g. wall"${
    usesHTML ? ' aria-describedby="number-uses"' : ''
  } title="Letters, digits and _, beginning with a letter or _ · Enter applies, Esc cancels"></label><label class="number-field"><span>Value or formula</span><input id="number-input" class="number-input" autocomplete="off" spellcheck="false" placeholder="e.g. 2.4 or wall * 2"${
    usesHTML ? ' aria-describedby="number-uses"' : ''
  } title="A number, or a formula of the other named numbers (+ - * / and brackets) · Enter applies, Esc cancels"></label><label class="number-field"><span>Description <small>(optional)</small></span><textarea id="number-desc-input" class="number-input" rows="1" autocomplete="off" placeholder="What this controls" title="Optional note about what this number controls · Enter applies, Shift+Enter for a new line"></textarea></label><div class="number-form-actions"><button type="button" class="primary" data-action="save-number">${submitLabel}</button><button type="button" data-action="cancel-number">Cancel</button></div></div>${usesHTML}`;
/** The project's named numbers, each with its value and the formula it is worked out from; numbers may be added, typed over or renamed. */
function numbersSection(doc) {
  const rows = numberRows(doc),
    creating = !!numberEdit?.creating,
    empty = !rows.length && !creating,
    head = `<div class="group-title${empty ? ' numbers-empty' : ''}">NUMBERS <b>${rows.length}</b><span class="title-buttons"><button class="eye" data-action="new-number" title="Add a named number for dimensions and formulas" aria-label="Add a named number">+</button></span></div>`;
  if (empty) return head;
  const createRow = creating ? `<div class="number-editor number-form" data-number-new>${numberFormHTML('Add')}</div>` : '';
  return `${head}<div class="tree-section">${createRow}${rows
    .map((n) => {
      const value = n.value === null ? '?' : fmt(n.value, 4),
        title =
          `${n.name} = ${n.formula ? `${n.formula} = ` : ''}${value}` +
          (n.used_by.length ? `\nUsed by ${n.used_by.join(', ')}` : '\nNot used yet.') +
          '\nClick to change it: type a number, or a formula of the other numbers' +
          (n.description ? '\n\n' + n.description : ''),
        row = `class="tree-row number-row" data-number="${esc(n.name)}" title="${esc(title)}"`,
        name = `<span class="feature-symbol" aria-hidden="true">#</span><span class="tree-name">${esc(n.name)}</span>`;
      if (numberEdit && !creating && numberEdit.name === n.name) {
        const uses = `<div id="number-uses">${
          n.used_by.length
            ? `<strong>Used by</strong><ul>${n.used_by.map((use) => `<li>${esc(use)}</li>`).join('')}</ul>`
            : 'Not used yet.'
        }</div>`;
        if (numberEdit.renaming)
          return `<div class="number-editor number-form" data-number="${esc(n.name)}">${numberFormHTML('Apply', uses)}</div>`;
        const renameBtn = `<span class="feature-symbol" aria-hidden="true">#</span><button type="button" class="tree-name number-rename-btn" data-action="rename-number" title="Rename ${esc(
          n.name
        )}" aria-label="Rename ${esc(n.name)}">${esc(
          n.name
        )}<svg class="rename-icon" aria-hidden="true" viewBox="0 0 12 12"><path d="M8.5 1.8l1.7 1.7L4 9.7 1.8 10.2l.5-2.2z"/></svg></button>`;
        return `<div class="number-editor"><div ${row}>${renameBtn}<input id="number-input" class="number-input" aria-label="Value or formula for ${esc(
          n.name
        )}" aria-describedby="number-uses" autocomplete="off" spellcheck="false" title="A number, or a formula of the other named numbers (+ - * / and brackets) · Enter applies it, Esc leaves it"></div>${uses}</div>`;
      }
      return `<button ${row}>${name}${
        n.formula ? `<span class="part-note">= ${esc(n.formula)}</span>` : ''
      }<span class="number-value">${value}</span></button>`;
    })
    .join('')}</div>`;
}
function wireNumberInput(previous) {
  const ed = $('#browser-content .number-editor');
  if (!ed) {
    if (!numberEdit?.busy) numberEdit = null;
    return;
  }
  const nameInput = id('number-name-input'),
    valInput = id('number-input'),
    descInput = id('number-desc-input'),
    cancelTarget = () => (numberEdit?.creating ? { action: 'new-number' } : numberEdit?.name ?? null);
  const wireField = (el, prop, dirtyProp = null) => {
    if (!el) return;
    el.value = numberEdit[prop] ?? '';
    el.addEventListener('input', () => {
      if (!numberEdit) return;
      numberEdit[prop] = el.value;
      if (dirtyProp) numberEdit[dirtyProp] = true;
    });
    el.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && !(el.tagName === 'TEXTAREA' && e.shiftKey)) {
        e.preventDefault(); // do not also activate the button that gets focus back
        if (!numberEdit.busy) applyNumberEdit();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        closeNumberEdit(cancelTarget());
      }
    });
  };
  wireField(nameInput, 'newName');
  wireField(valInput, 'text');
  wireField(descInput, 'description', 'descDirty');
  if (descInput) {
    const fitDesc = () => (descInput.rows = Math.min(3, Math.max(1, (descInput.value.match(/\n/g)?.length ?? 0) + 1)));
    fitDesc();
    descInput.addEventListener('input', fitDesc);
  }
  ed.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      e.preventDefault();
      closeNumberEdit(cancelTarget());
    }
  });
  ed.addEventListener('focusout', () => {
    const held = numberEdit;
    setTimeout(() => {
      if (!ed.isConnected || !numberEdit || numberEdit !== held || numberEdit.busy || ed.contains(document.activeElement)) return;
      if (numberCloseAfterPointer === held) return;
      closeNumberEdit();
    });
  });
  if (numberCloseAfterPointer === numberEdit) return;
  // A build can redraw the list in the middle of typing. Preserve active field and caret then;
  // select everything only on first opening or when switching into rename/create mode.
  const key = numberEdit.creating ? '' : numberEdit.name,
    mode = numberEdit.creating || numberEdit.renaming ? 'form' : 'inline',
    restore = previous?.editing === key && previous.mode === mode && previous.id ? id(previous.id) : null;
  if (restore && ed.contains(restore)) {
    restore.focus({ preventScroll: true });
    if (previous.start !== null) restore.setSelectionRange(previous.start, previous.end, previous.dir);
  } else {
    const first = numberEdit.creating || numberEdit.renaming ? nameInput : valInput;
    first?.focus();
    if (first?.value) first.select();
    ed.scrollIntoView({ block: 'nearest' });
  }
}
function closeNumberEdit(focusTarget = null, scroll = false) {
  let target = typeof focusTarget === 'string' ? { number: focusTarget } : focusTarget;
  if (!target) {
    const active = document.activeElement;
    if (active?.closest('[data-number]')) target = { number: active.closest('[data-number]').dataset.number };
    else if (active?.closest('[data-number-new]')) target = { action: 'new-number' };
    else if (active?.closest('#browser-content [data-action]'))
      target = { action: active.closest('#browser-content [data-action]').dataset.action };
    else if (active?.closest('#browser-content [data-twist-all]')) target = { sel: '[data-twist-all]' };
    else if (active?.closest('#browser-content [data-part]'))
      target = { part: active.closest('#browser-content [data-part]').dataset.part };
    else if (active?.closest('#browser-content [data-note]'))
      target = { note: active.closest('#browser-content [data-note]').dataset.note };
  }
  numberEdit = null;
  numberCloseAfterPointer = null;
  renderBrowser();
  const el = target?.number
    ? $(`[data-number="${CSS.escape(target.number)}"]`)
    : target?.action
    ? $(`#browser-content [data-action="${CSS.escape(target.action)}"]`)
    : target?.sel
    ? $(`#browser-content ${target.sel}`)
    : target?.part
    ? $(`#browser-content [data-part="${CSS.escape(target.part)}"]`)
    : target?.note
    ? $(`#browser-content [data-note="${CSS.escape(target.note)}"]`)
    : null;
  if (el) {
    if (scroll) el.scrollIntoView({ block: 'nearest' });
    el.focus({ preventScroll: !scroll });
  }
}
async function applyNumberEdit() {
  const edit = numberEdit;
  if (!edit) return;
  const text = (id('number-input')?.value ?? '').trim();
  if (edit.creating) {
    const newName = (id('number-name-input')?.value ?? '').trim(),
      desc = (id('number-desc-input')?.value ?? '').trim();
    if (!newName) {
      toast('Type a name (letters, digits and _, such as "wall").');
      id('number-name-input')?.focus();
      return;
    }
    const badName = nameProblem(store.state.doc, newName);
    if (badName) {
      toast(badName);
      id('number-name-input')?.focus();
      return;
    }
    if (!text) {
      toast('Type a number, or a formula of the other named numbers.');
      id('number-input')?.focus();
      return;
    }
    const value = parseNumber(text) ?? text,
      args = { name: newName, value, ...(desc ? { description: desc } : {}) };
    edit.busy = true;
    const r = await api.run('set_number', args);
    if (numberEdit !== edit) return;
    edit.busy = false;
    if (r.ok) closeNumberEdit(newName, true);
    else {
      toast(r.error);
      (nameProblem(store.state.doc, newName) ? id('number-name-input') : id('number-input'))?.focus();
    }
    return;
  }
  const { name } = edit,
    n = numberByName(store.state.doc, name);
  if (!n) {
    closeNumberEdit();
    return;
  }
  const newName = edit.renaming ? (id('number-name-input')?.value ?? '').trim() : name,
    desc = edit.renaming ? (id('number-desc-input')?.value ?? '').trim() : n.description ?? '';
  if (edit.renaming) {
    if (!newName) {
      toast('Type a name (letters, digits and _, such as "wall").');
      id('number-name-input')?.focus();
      return;
    }
    const badName = newName !== name ? nameProblem(store.state.doc, newName, name) : null;
    if (badName) {
      toast(badName);
      id('number-name-input')?.focus();
      return;
    }
  }
  if (!text) {
    toast('Type a number, or a formula of the other named numbers.');
    id('number-input')?.focus();
    return;
  }
  const textChanged = text !== (edit.initialText ?? '').trim(),
    value = textChanged ? parseNumber(text) ?? text : n.value,
    renameChanged = edit.renaming && newName !== name,
    valueChanged = textChanged && value !== n.value,
    descChanged = edit.renaming && !!edit.descDirty && desc !== (n.description ?? '');
  if (!renameChanged && !valueChanged && !descChanged) {
    closeNumberEdit(name);
    return;
  }
  const args = { name };
  if (renameChanged) args.rename = newName;
  if (valueChanged) args.value = value;
  if (descChanged) args.description = desc;
  // Through the command set: tried first, kept only if the model can take it, one undo step.
  edit.busy = true;
  const r = await api.run('set_number', args);
  if (numberEdit !== edit) return;
  edit.busy = false;
  if (r.ok) closeNumberEdit(renameChanged ? newName : name);
  else {
    toast(r.error);
    (renameChanged && nameProblem(store.state.doc, newName, name) ? id('number-name-input') : id('number-input'))?.focus();
  }
}
let shownError = '',
  shownRefusal = 0;
/** Where the project is kept: in this browser, or a shared file it came from. */
function renderSaveState(state) {
  const from = share?.opened();
  const shown = asItCame(state);
  id('save-state').textContent = state.saveError
    ? 'Autosave unavailable · Download a copy'
    : from
    ? `Shared file ${from.name} · v${from.base}`
    : shown
    ? 'An example'
    : state.saved
    ? 'Saved in this browser'
    : 'Local project';
  id('save-state').title =
    state.saveError ||
    (from
      ? `The project came from the shared file ${from.name}, version ${from.version}. Shared saves it there as a new version.`
      : shown
      ? 'The example CoreCAD opens with. Change it and it is your project, kept in this browser; New starts an empty one.'
      : 'Use Save to keep a portable copy of your project.');
}
// the page's own title (for search engines and bookmarks) until the project has a name of its own
const PAGE_TITLE = document.title;
let startAway = false, // the start screen is put away: by its ×, or because an agent came
  startDoc = null;
// A browser that kept no project opens with one to look at: an engine an agent made with the commands, cut open
// (assets/engine.corecad). New offers it too. It is a project like any other: the person turns it, changes it,
// asks an agent about it. But nothing in it is theirs until it is changed: the browser keeps no project until
// then (the next visit has the newest example), and New leaves it without asking. A test starts from the empty
// project.
const EXAMPLE = new URL('../assets/engine.corecad', import.meta.url);
let example = null, // the example's project as it came, once it is open
  exampleComing = store.fresh && !new URLSearchParams(location.search).has('test') && !new URLSearchParams(location.hash.slice(1)).has('shared'),
  exampleCut = false, // it was opened cut, and is still the project
  exampleAway = false; // its note is put away (its ×)
/** Whether the open project is the example as it came: there is nothing of the person's in it. */
const asItCame = (state = store.state) => !!example && state.doc === example;
/** An MCP client has come to this tab: it listed the tools, or called one. */
const agentHere = (b) => b.status === 'on' && !!(b.seenAt || b.last);
/** The start screen shows on an empty project, while nothing is being drawn, until it is put away. A new
 *  project brings it back, unless an agent is at work (renderStart puts it away again then). */
function renderWelcome(state = store.state) {
  if (state.doc.meta.id !== startDoc) {
    startDoc = state.doc.meta.id;
    startAway = false;
  }
  const working = !!(editor || draft || mover);
  // A script can also work on an empty project (numbers or a name) without connecting.
  id('welcome').hidden = !!(exampleComing || startAway || working || state.doc.features.length || state.doc.parts.length || store.history.agentUndoSteps >= 2);
  // the example says what it is, until it is changed or the note is put away
  id('example-note').hidden = !asItCame(state) || exampleAway || working;
}
/** How many solids are in the picture, and their combined volume and estimated mass. */
function renderMetrics(state = store.state) {
  const el = id('metrics'),
    solids = state.build && !editor ? shownScene(state.build.bodies, viewDoc()) : null;
  if (!solids) {
    el.hidden = true;
    el.textContent = '';
    return;
  }
  const volMm3 = sumVolume(solids),
    count = `${solids.length} ${solids.length === 1 ? 'body' : 'bodies'}`;
  el.hidden = false;
  if (!solids.length) {
    el.textContent = `${count} · 0 cm³`;
    el.title = `Properties & mass · ${materialLabel(currentMaterial())} · Click to change the default material`;
    return;
  }
  const { material, massG } = massSummary(solids, materialFor(viewDoc(), materialPref));
  el.textContent = `${count} · ${formatVolumeCm3(volMm3)} · ${formatMass(massG)}`;
  el.title = `Properties & mass · ${materialLabel(material)} at 100% infill · Click for volume, surface area, bounding box and breakdown by part`;
}
store.subscribe((state) => {
  id('project-name').textContent = state.doc.meta.name;
  id('project-name').title = (state.doc.meta.description ? state.doc.meta.description + '\n\n' : '') + 'Click to rename this project and say what it is';
  document.title = state.doc.meta.name === 'Untitled' || asItCame(state) ? PAGE_TITLE : state.doc.meta.name + ' — CoreCAD';
  renderSaveState(state);
  // Export's name is the project's: it follows a name given meanwhile (by an agent), unless it was typed over there.
  const exportName = id('export-name');
  if (exportName && exportName.value === exportName.defaultValue && exportName.defaultValue !== state.doc.meta.name) exportName.value = exportName.defaultValue = state.doc.meta.name;
  if (exampleCut && state.doc.meta.id !== example.meta.id) {
    // the example was opened cut: the project that comes after it is whole
    exampleCut = false;
    if (section) setSection(null);
  }
  if (selectedPart && !partById(viewDoc(), selectedPart)) selectedPart = null;
  if (notesProject !== (state.opened ?? 0)) {
    // another project: no note of the last one is chosen, being placed or open
    notesProject = state.opened ?? 0;
    closeDimEdit(); // its number is of the project before
    if (modal && $('#modal-root .export-formats')) closeModal(); // and so is what Export offers, and its name
    selectedNote = null;
    numberEdit = null;
    numberCloseAfterPointer = null;
    collapsed.clear(); // its parts may have the ids of those folded away in the last one
    noteDraft = null;
    if (noting) {
      noting = false;
      renderTools();
      id('context-note').textContent = '';
    }
    if (modal?.note || modal?.bom) closeModal();
    if (clearExplodeState()) refreshScene();
    if (clearOverhangState()) refreshScene();
    if (clearThicknessState()) refreshScene();
    if (clearDraftAngleState()) refreshScene();
    setBalance(null);
    clearPrintbedState();
    clearFitChecks();
    clearHolesState();
    jointHot = null;
    animChoice = null;
    if (anim) stopAnimation(true);
  } else {
    if (selectedNote && !noteById(state.doc, selectedNote)) selectedNote = null;
    // Undo can remove the note and let the next one reuse its id.
    if (noteDraft && !noteById(state.doc, noteDraft.id)) noteDraft = null;
    if (anim && state.doc !== anim.base) stopAnimation(true);
  }
  if (checkAlone()) refreshScene();
  else if (alone) renderAlone(); // its name may be another
  renderWelcome(state);
  // the step in the panel is not counted while it waits for its pick (a hole with no face yet): the panel says so
  const waiting = draft && waitingFor(draft.feature) ? draft.feature.id : null,
    failed = state.build?.features.filter((f) => f.status === 'error' && f.id !== waiting).length ?? 0;
  id('status-dot').className = 'status-dot' + (state.busy ? ' busy' : state.error || failed ? ' error' : '');
  id('stop').hidden = !state.busy || !state.kernelReady;
  id('retry').hidden = state.kernelReady && !state.error;
  id('status').textContent = state.busy
    ? state.progress
      ? `Building ${
          featureById(state.doc, state.progress.featureId)?.name ??
          draft?.feature.name ??
          state.progress.featureId
        }…`
      : 'Loading geometry…'
    : state.error
    ? 'Geometry unavailable · ' + state.error
    : failed
    ? `${failed} ${failed === 1 ? 'feature needs' : 'features need'} attention`
    : editor
    ? editor.instruction
    : 'Ready';
  renderMetrics(state);
  if (modal?.properties) refreshPropertiesModal();
  if (modal?.bom) refreshBom();
  const error = state.error || state.saveError;
  if (error && error !== shownError) {
    shownError = error;
    toast(error);
  }
  if (state.refused && state.refused.n !== shownRefusal) {
    shownRefusal = state.refused.n;
    toast(state.refused.message);
  }
  if (state.build !== lastBuild) {
    lastBuild = state.build;
    const b = state.build;
    refreshScene();
    repoint();
    if (fitNext && !state.busy && b?.bodies.length) {
      fitModel();
      fitNext = false;
    }
    if (draft && ['fillet', 'chamfer'].includes(draft.feature.type))
      view.select(
        draft.feature.edges.flatMap((ref) =>
          resolveEdgeRef(ref, view.pickBodies).hits.map((h) => ({
            type: 'edge',
            body: h.body.id,
            edge: h.edge,
          }))
        )
      );
    else view.select(selection);
    if (!editor && !draft && !mover) freshSelectionNote();
    refreshFeatureLists();
    if (!jointDrag && !mover) recheckFit();
  }
  renderBrowser();
  renderTools();
  renderJointBar();
  updatePreviewState();
  renderColourPanel();
});
function enterSketch(plane, existing = null) {
  if (editor || draft || mover) return;
  if (anim) stopAnimation(true); // first: it draws the scene again, which offers the checks hidden below
  colouring = false;
  if (explode !== null) setExplode(null);
  if (overhang) setOverhang(null);
  id('overhangs').hidden = true;
  if (thickness) setThickness(null);
  id('thickness').hidden = true;
  setDraftAngle(null);
  id('draft').hidden = true;
  clearFitChecks();
  clearHolesState();
  id('interference').hidden = id('clearance').hidden = id('holes').hidden = true;
  clearPrintbedState();
  id('printbed').hidden = true;
  setBalance(null);
  id('com').hidden = true;
  let doc = store.state.doc,
    feature,
    index,
    partId,
    newPart = null;
  const isNew = !existing;
  if (existing) {
    feature = structuredClone(existing);
    partId = existing.part;
    index = featuresOf(doc, partId).findIndex((f) => f.id === existing.id);
  } else {
    // On a face: the part that face belongs to. On an origin plane: the selected part, or a first part.
    partId = plane.kind === 'face' ? featureById(doc, plane.ref.body)?.part : homePart(doc);
    if (!partId) {
      const made = makePart(doc, { parent: container(doc) });
      doc = made.doc;
      newPart = made.part;
      partId = newPart.id;
    }
    feature = makeFeature(doc, 'sketch', { plane, part: partId }).feature;
    index = featuresOf(doc, partId).length;
  }
  const local = existing
      ? sketchFrame(feature)
      : frameOfSketch(feature, store.state.build?.bodies ?? []).frame,
    frame = Mat.frame(placementOf(partId, newPart ? addPart(doc, newPart) : store.state.doc), local);
  sketchSession = { base: doc, index, isNew, newPart };
  if (!newPart) selectedPart = partId;
  selectedFeature = feature.id;
  selection = [];
  view.select([]);
  view.hover(null);
  rolled = false;
  editor = createEditor(feature, view, {
    change: () => {
      renderTools();
      renderBrowser();
      renderNumbers();
      id('context-note').textContent = editor.instruction;
      id('status').textContent = editor.instruction;
    },
    error: toast,
    dimension: dimensionDialog,
    clearNumbers: () => {
      const a = id('draw-a'),
        b = id('draw-b');
      if (a) a.value = '';
      if (b) b.value = '';
    },
    coordinates: (p) => (id('coordinates').textContent = `X ${fmt(p[0], 2)}   Y ${fmt(p[1], 2)}`),
  });
  view.setFrame(frame, editor.box());
  renderSectionBar(); // a sketch shows the model whole
  view.planes(false);
  view.dirty();
  renderWelcome();
  id('panel').hidden = true;
  id('context-note').textContent = editor.instruction;
  id('view-help').textContent =
    'Middle / right drag to pan · Scroll to zoom · Ctrl disables snapping';
  renderTools();
  renderBrowser();
  renderNumbers();
  store.preview(store.state.doc, { roll: { part: partId, count: index } });
}
function finishSketch(discard = false) {
  if (!editor) return;
  const { base, isNew, newPart } = sketchSession,
    feature = editor.feature;
  editor = null;
  sketchSession = null;
  view.setFrame(null);
  view.standard('home');
  id('sketch-numbers').hidden = true;
  id('coordinates').textContent = '';
  id('context-note').textContent = '';
  id('view-help').innerHTML =
    'Right drag <b>orbit</b><span>·</span>Middle drag <b>pan</b><span>·</span>Scroll <b>zoom</b>';
  if (modal) closeModal();
  if (discard) {
    selectedFeature = null;
    store.cancelPreview();
  } else {
    const doc = isNew
      ? addFeature(newPart ? addPart(base, newPart) : base, feature)
      : updateFeature(base, feature.id, feature);
    selectedFeature = feature.id;
    selectedPart = feature.part;
    fitNext = true;
    store.commit(doc, (isNew ? 'Create ' : 'Edit ') + feature.name);
  }
  refreshScene();
  renderTools();
  renderBrowser();
  view.dirty();
}
let numbersKind = '';
function renderNumbers() {
  if (!editor) return;
  const show = editor.stage > 0 && ['rectangle', 'circle', 'line', 'arc'].includes(editor.tool);
  id('sketch-numbers').hidden = !show;
  if (!show) {
    numbersKind = '';
    return;
  }
  if (numbersKind === editor.tool) return;
  numbersKind = editor.tool;
  const a = editor.tool === 'rectangle' ? 'Width' : editor.tool === 'line' ? 'Length' : 'Radius',
    b = editor.tool === 'rectangle' ? 'Height' : editor.tool === 'line' ? 'Angle' : null;
  id(
    'sketch-numbers'
  ).innerHTML = `<label>${a}<input id="draw-a" title="${a} in millimetres. Type arithmetic, then Enter to place geometry." placeholder="${a}" autocomplete="off"></label>${
    b
      ? `<label>${b}<input id="draw-b" title="${
          b === 'Angle' ? 'Angle in degrees' : 'Height in millimetres'
        }. Tab switches fields; Enter places geometry." placeholder="${b}" autocomplete="off"></label>`
      : ''
  }<small>Tab to switch · Enter to place</small>`;
  for (const input of id('sketch-numbers').querySelectorAll('input'))
    input.oninput = () => editor?.setNumbers(id('draw-a').value, id('draw-b')?.value ?? '');
}
function closeModal() {
  const opener = modal?.opener;
  document.getElementById('qr-big')?.remove(); // the watching page's code, made big from the Connect dialog, goes with it
  id('modal-root').innerHTML = '';
  modal = null;
  // Saving can rebuild the list after the handler closes the dialog.
  queueMicrotask(() => {
    if (modal) return;
    let target = opener;
    if (opener?.dataset.note) {
      target = id('tree-toggle').getClientRects().length && !document.body.classList.contains('tree-open')
        ? id('tree-toggle')
        : $(`[data-note="${CSS.escape(opener.dataset.note)}"]`);
    }
    target?.focus({ preventScroll: true });
    if (document.activeElement === document.body) view.canvas.focus();
  });
}
// Re-read the controls on each Tab. Folders and Connect can change while open.
function modalTab(backwards) {
  const controls = [...id('modal-root').querySelectorAll('button, input, select, textarea, a[href], [tabindex]')]
    .filter((e) => e.tabIndex >= 0 && !e.matches(':disabled') && e.getClientRects().length && getComputedStyle(e).visibility === 'visible');
  const index = controls.indexOf(document.activeElement);
  if (backwards) (controls[index - 1] ?? controls.at(-1))?.focus();
  else (controls[index + 1] ?? controls[0])?.focus();
}
/** Keeps a keyboard-focused control in a horizontally scrollable bar clear of its edge shadows (t1145). */
function keepBarFocusInSight(control) {
  if (!(control instanceof HTMLElement) || !control.matches(':focus-visible')) return;
  const bar = control.closest('.app-actions, .toolbar, .viewbar');
  if (!bar || bar.scrollWidth <= bar.clientWidth + 1) return;
  const pad = 24;
  const br = bar.getBoundingClientRect(), cr = control.getBoundingClientRect();
  const max = bar.scrollWidth - bar.clientWidth;
  let next = bar.scrollLeft;
  if (cr.right > br.right - pad) next += cr.right - (br.right - pad);
  if (cr.left - (next - bar.scrollLeft) < br.left + pad) next -= (br.left + pad) - (cr.left - (next - bar.scrollLeft));
  bar.scrollLeft = Math.max(0, Math.min(max, next));
}
document.addEventListener('focusin', (e) => {
  if (modal && !id('modal-root').contains(e.target)) { modalTab(false); return; }
  keepBarFocusInSight(e.target);
});
// A size field that is entered by a press has its value selected, so that typing replaces it, as it does after Tab. A
// finger had no quick way to make a 5 a 10: a tap puts the caret, and a double tap selects nothing of a single digit.
// It is selected when the press ends (the click), and only if the press itself selected nothing: selecting at the
// focus would make a drag over a part of the value a drag of the whole text. A press in a field that has the focus
// already puts the caret as usual.
let freshField = null,
  wholeField = null, // the field whose value the last click selected
  tappedWhole = null; // { field, when }: the same, for a finger's second tap (below)
const sizeField = (el) => (el instanceof HTMLInputElement && el.matches('.input-unit > input') && !el.readOnly ? el : null);
document.addEventListener('pointerdown', (e) => (freshField = document.activeElement === e.target ? null : sizeField(e.target)), true);
// the second press of a double click selects a word, which a press on selected text does not do: it would drag the text
document.addEventListener(
  'mousedown',
  (e) => {
    if (e.detail > 1 && wholeField && wholeField === e.target) wholeField.setSelectionRange(0, 0);
    wholeField = null;
  },
  true,
);
document.addEventListener('keydown', () => (freshField = null), true);
document.addEventListener(
  'click',
  (e) => {
    const field = freshField;
    freshField = null;
    if (field && field === e.target && document.activeElement === field && field.selectionStart === field.selectionEnd) {
      field.select();
      wholeField = field;
      tappedWhole = { field, when: e.timeStamp };
    } else if (tappedWhole?.field === e.target && (e.pointerType ? e.pointerType === 'touch' : byFinger) && e.timeStamp - tappedWhole.when < 300 && e.target.selectionStart === e.target.selectionEnd) {
      // A finger's double tap: its second tap put the caret, and of a single digit a double tap selects nothing, so
      // a 10 typed over a 5 became 105 (t1515). The value stays selected; a later, single tap puts the caret.
      e.target.select();
      tappedWhole = null;
    } else tappedWhole = null;
  },
  true,
);
// A phone can pan the visual viewport as well as shrink it when the keyboard opens.
function fitNoteDialog() {
  const field = id('note-text'), viewport = window.visualViewport;
  if (!field || !viewport) return;
  const backdrop = field.closest('.modal-backdrop');
  Object.assign(backdrop.style, {
    top: viewport.offsetTop + 'px',
    left: viewport.offsetLeft + 'px',
    width: viewport.width + 'px',
    height: viewport.height + 'px',
  });
  const active = document.activeElement;
  if (backdrop.contains(active) && active.matches('textarea, select')) {
    active.closest('.field').scrollIntoView({ block: 'nearest' });
  }
}
window.visualViewport?.addEventListener('resize', fitNoteDialog);
window.visualViewport?.addEventListener('scroll', fitNoteDialog);
// A tap opens the note on pointerup. Do not send a second, compatibility
// click to the field or button that just appeared under the finger. The same
// for the button in the note on what the tap chose.
view.canvas.addEventListener('touchend', (e) => {
  if ((id('note-text') || measureNote) && e.cancelable) e.preventDefault();
}, { passive: false });
function showModal(title, body, buttons, handler, wide = false) {
  pauseAnimation();
  const opener = modal?.opener ?? document.activeElement;
  const previous = modal && document.activeElement.dataset.modal;
  // the same dialog drawn again (news from the connection, a section opened): it stays where it was scrolled to
  const scrolled = modal?.title === title ? $('#modal-root .panel-body')?.scrollTop ?? 0 : 0;
  modal = { handler, opener, title };
  id(
    'modal-root'
  ).innerHTML = `<div class="modal-backdrop"><section role="dialog" aria-modal="true" aria-label="${esc(
    title
  )}" class="modal ${wide === true ? 'wide' : wide || ''}">${head(
    title
  )}<div class="panel-body">${body}</div><div class="panel-actions">${buttons}</div></section></div>`;
  fitNoteDialog();
  if (scrolled) $('#modal-root .panel-body').scrollTop = scrolled;
  const current = modal;
  queueMicrotask(() => {
    if (modal !== current) return;
    const same = previous && $(`#modal-root [data-modal="${CSS.escape(previous)}"]`);
    const note = id('note-reply') ?? id('note-text');
    const input = $('#modal-root input:not([type=checkbox]):enabled');
    const first = $('#modal-root [data-first]'); // where a field with the focus would raise a phone's keyboard over the dialog
    if (same) same.focus({ preventScroll: true });
    else if (first) first.focus({ preventScroll: true });
    else if (scrolled && input) input.focus({ preventScroll: true }); // not back to the top of a dialog read further down
    else if (note) note.focus({ preventScroll: window.visualViewport?.height >= 470 });
    else if (input) {
      input.focus();
      input.select();
    } else modalTab(false);
  });
}
const cancelButton =
  '<button data-modal="cancel" title="Cancel and close this dialog · Esc">Cancel</button>';
/** A dialog for a name; with `description` (text, or '' for none) also for what the thing is and why. */
function textDialog(title, value, onSave, description) {
  const about = description !== undefined;
  showModal(
    title,
    `<label class="field"><span>Name</span><input id="name-value" title="Enter a name" value="${esc(value)}"></label>${
      about
        ? `<label class="field description-field"><span>Description</span><textarea id="description-value" rows="6" maxlength="4000" placeholder="What it is, what it is for, why it is made so" title="What it is, what it is for and why it is made so, as a comment in code: whoever works on the model next reads it, a person or an agent">${esc(
            description
          )}</textarea></label><p class="hint">Like a comment in code: what it is, what it is for, and why it is made this way. An agent reads it before it changes the model.</p>`
        : ''
    }`,
    cancelButton + '<button class="primary" data-modal="save" title="Save · Enter in the name">Save</button>',
    (action) => {
      if (action === 'save') {
        const value = id('name-value').value.trim();
        if (!value) {
          toast('Enter a name.');
          return;
        }
        onSave(value, about ? id('description-value').value.trim() : undefined);
      }
      closeModal();
    }
  );
}
/** `x` with this description, or without one when it is empty. */
const withDescription = (x, text) => {
  const { description: _, ...rest } = x;
  return text ? { ...rest, description: text } : rest;
};
function dimensionDialog(source) {
  if (!editor) return;
  let c = structuredClone(source),
    choices =
      c.type === 'distance'
        ? [
            ['h', 'Horizontal'],
            ['v', 'Vertical'],
            ['aligned', 'Aligned'],
          ]
        : ['radius', 'diameter'].includes(c.type)
        ? [
            ['radius', 'Radius'],
            ['diameter', 'Diameter'],
          ]
        : null;
  showModal(
    c.id ? 'Edit dimension' : 'Add dimension',
    `${
      choices
        ? selectField(
            'dim-mode',
            'Measure',
            choices,
            c.mode ?? c.type,
            'Choose the direction or type of this dimension'
          )
        : ''
    }${field(
      'dim-value',
      'Value',
      c.formula ?? fmt(c.value, 6),
      'Driving size: a number, arithmetic such as 60/2, or a formula of the project\'s named numbers such as wall * 2 (it then follows them).',
      c.type === 'angle' ? '°' : 'mm'
    )}${check(
      'dim-driven',
      'Reference dimension (measured)',
      !!c.driven,
      'A reference dimension displays the measurement without constraining geometry.'
    )}<p>Driving dimensions move the sketch. Existing constraints are preserved.</p>`,
    cancelButton +
      '<button class="primary" data-modal="save" title="Apply this dimension · Enter">Apply</button>',
    (action) => {
      if (action === 'cancel') {
        closeModal();
        return;
      }
      const driven = id('dim-driven').checked;
      let given;
      try {
        given = driven ? { value: measure(editor.feature, c) } : amountOf(store.state.doc, id('dim-value').value, 'The value');
      } catch (err) {
        toast(err.message);
        return;
      }
      if (!driven && given.value <= 1e-6) {
        toast('A size is more than 0.');
        return;
      }
      // worked out from named numbers: the formula goes with it; a number of its own: it stands alone
      if (given.formula) c.formula = given.formula;
      else delete c.formula;
      if (editor.saveDimension(c, given.value, driven))
        closeModal();
    }
  );
  id('dim-mode')?.addEventListener('change', () => {
    const v = id('dim-mode').value;
    if (c.type === 'distance') {
      c.mode = v;
      const ix = new Map(editor.feature.points.map((p) => [p.id, p]));
      ix.set('origin', { x: 0, y: 0 });
      const a = ix.get(c.refs[0]),
        b = ix.get(c.refs[1]);
      c.dir = (v === 'v' ? b.y - a.y : b.x - a.x) >= 0 ? 1 : -1;
      c.label = v === 'v' ? [8, 0] : [0, -8];
    } else c.type = v;
    c.value = measure(editor.feature, c);
    id('dim-value').value = fmt(c.value, 6);
  });
  id('dim-driven').onchange = () => {
    id('dim-value').disabled = id('dim-driven').checked;
  };
  id('dim-value').disabled = !!c.driven;
}
function startSketch() {
  if (editor || draft || mover) return;
  pauseAnimation();
  colouring = false;
  const h = selection.find((h) => h.type === 'face');
  if (h) {
    try {
      const b = pickedBody(h);
      if (b.instance) throw Error(LINKED);
      enterSketch({ kind: 'face', ref: faceRefFrom(b, h.face) });
    } catch (e) {
      toast(e.message);
    }
    return;
  }
  id('panel').hidden = false;
  id('panel').innerHTML =
    head('Choose a sketch plane') +
    `<div class="panel-body"><p>Choose an origin plane, or close this panel and select a flat face on your part.</p><p>${
      partById(store.state.doc, homePart())
        ? `The sketch goes into <b>${esc(partById(store.state.doc, homePart()).name)}</b>, on its own origin planes.`
        : partById(store.state.doc, container())
        ? `The sketch starts a new part in <b>${esc(partById(store.state.doc, container()).name)}</b>.`
        : 'This starts a new part.'
    }</p>` +
    ['XY', 'XZ', 'YZ']
      .map(
        (p) =>
          `<button class="tree-row" data-plane="${p}" title="Sketch on the ${p} plane">▱ &nbsp; ${p} plane</button>`
      )
      .join('') +
    '</div><div class="panel-actions"><button data-action="close-panel" title="Close plane selection · Esc">Cancel</button></div>';
}
function changePlane(plane) {
  const fid = replaneId;
  replaneId = null;
  id('panel').hidden = true;
  id('context-note').textContent = '';
  rolled = false;
  store.commit(updateFeature(store.state.doc, fid, { plane }), 'Redefine sketch plane');
}
function draftDoc() {
  const { base, feature, isNew, newPart } = draft,
    d = newPart ? addPart(base, newPart) : base;
  return isNew ? addFeature(d, feature) : updateFeature(d, feature.id, feature);
}
/** The sketches an extrusion may use: those before it in its part; a new one may take any sketch (and joins its part). */
function sketchChoices() {
  const { base, feature, isNew } = draft;
  if (isNew) return base.features.filter((s) => s.type === 'sketch');
  const own = featuresOf(base, feature.part);
  return own.slice(0, own.findIndex((f) => f.id === feature.id)).filter((s) => s.type === 'sketch');
}
/** The parts a combine feature may take: not its own part, not what that stands under, not what another feature used up. */
function toolChoices(d, feature) {
  const no = new Set([feature.part, ...ancestorsOf(d, feature.part)]);
  for (const f of d.features)
    if (f.type === 'combine' && !f.suppressed && !f.keep && f.id !== feature.id) for (const t of f.tools ?? []) no.add(t);
  return d.parts.filter((p) => !no.has(p.id)).map((p) => p.id);
}
/** What the note over the model says while a step is edited that others come after: the preview stops at the step
 *  (schedulePreview's roll), so the hole in a box is away while the box is edited, and nothing said that it comes
 *  back (t1515). Sketches are left out: they are not seen in the solid. */
let laterNote = '';
function laterSteps(doc, f) {
  const own = featuresOf(doc, f.part),
    later = own.slice(own.findIndex((x) => x.id === f.id) + 1).filter((x) => !x.suppressed && x.type !== 'sketch'),
    names = later.map((x) => x.name);
  if (!later.length) return '';
  if (later.length === 1) return `${names[0]} comes after ${f.name} and is not shown while ${f.name} is edited: it comes back with Apply or Cancel.`;
  const listed = later.length <= 3 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : `${later.length} steps (${names.slice(0, 2).join(', ')} …)`;
  return `${listed} come after ${f.name} and are not shown while ${f.name} is edited: they come back with Apply or Cancel.`;
}
function beginFeature(type, existing = null) {
  if (editor || draft || mover) return;
  colouring = false;
  if (anim) stopAnimation(true);
  clearFitChecks();
  clearHolesState();
  if (rolled) {
    store.cancelPreview();
    rolled = false;
  }
  let base = store.state.doc,
    newPart = null,
    feature;
  const bodyOf = (h) => {
    const b = pickedBody(h);
    if (b?.instance) throw Error(LINKED);
    return b;
  };
  if (existing) feature = structuredClone(existing);
  else if (PRIMITIVES.includes(type)) {
    // A primitive starts a part of its own, named as any new part is: the part "Box 1" over its step "Box1" read as
    // the same thing twice (t1515).
    const made = makePart(base, { parent: container(base) });
    base = made.doc;
    newPart = made.part;
    feature = makeFeature(base, type, { part: newPart.id }).feature;
  } else feature = makeFeature(base, type).feature;
  if (!existing && type === 'extrude') {
    const usable = (f) => f.type === 'sketch' && !f.suppressed;
    const s =
      activeSketch() ??
      [...featuresOf(base, homePart(base))].reverse().find(usable) ??
      [...base.features].reverse().find(usable);
    if (!s) {
      toast('Create a sketch with a closed area first.');
      return;
    }
    const regions = findRegions(s);
    if (!regions.length) {
      toast('This sketch has no closed areas. Close its outline before extruding.');
      selectedFeature = s.id;
      renderBrowser();
      return;
    }
    feature.sketch = s.id;
    feature.part = s.part;
    feature.profiles = [profileRefFrom(regions[0])];
    if (featuresOf(base, s.part).some((f) => f.type !== 'sketch')) feature.operation = 'join';
  }
  if (!existing && type === 'hole') {
    const h = selection.find((h) => h.type === 'face');
    if (h) {
      try {
        const b = bodyOf(h);
        feature.face = faceRefFrom(b, h.face);
        feature.part = b.part;
        feature.at = holeAt(b, h, canonicalFrame(feature.face.hint.n, feature.face.hint.d));
      } catch (e) {
        toast(e.message);
        return;
      }
    }
  }
  if (!existing && ['fillet', 'chamfer'].includes(type)) {
    for (const h of selection.filter((h) => h.type === 'edge')) {
      try {
        const b = bodyOf(h);
        if (feature.part && b.part !== feature.part)
          throw Error('The edges of one fillet or chamfer are all on one part.');
        const ref = edgeRefFrom(b, h.edge, 'k' + (feature.kseq + 1));
        feature.kseq++;
        feature.part = b.part;
        feature.edges.push(ref);
      } catch (e) {
        toast(e.message);
      }
    }
  }
  if (!existing && type === 'combine') {
    // The part picked first is the one that is changed; the others picked with it are what it is combined with.
    const picked = [...new Set(selection.map((h) => pickedBody(h)?.part).filter(Boolean))],
      target = partById(base, picked[0]) ?? partById(base, selectedPart) ?? partById(base, homePart(base));
    if (!target || target.link || target.group || base.parts.length < 2) {
      toast(
        target?.link
          ? LINKED
          : target?.group
          ? 'A group has no shape of its own to change: select the part that the others are to be joined to or cut out of.'
          : 'Combine needs two parts: one to change, and another to join to it or cut out of it. Make one with Box, Cylinder or Sphere.'
      );
      return;
    }
    feature.part = target.id;
    feature.tools = picked.slice(1).filter((t) => toolChoices(base, feature).includes(t));
  }
  draft = { base, feature, isNew: !existing, valid: false, paramError: '', newPart };
  selectedFeature = existing?.id ?? feature.sketch ?? null;
  selection = [];
  view.select([]);
  view.hover(null);
  id('context-note').textContent = laterNote = existing ? laterSteps(base, existing) : '';
  renderWelcome();
  renderFeaturePanel();
  renderAgentUndo();
  schedulePreview(0);
  renderBrowser();
  refreshScene();
  view.dirty();
}
function renderFeaturePanel() {
  if (!draft) return;
  const f = draft.feature;
  let body = '';
  if (f.type === 'extrude') {
    body =
      selectField(
        'feature-sketch',
        'Sketch',
        sketchChoices().map((s) => [
          s.id,
          draft.isNew && draft.base.parts.length > 1 ? `${partById(draft.base, s.part)?.name ?? ''} · ${s.name}` : s.name,
        ]),
        f.sketch,
        'Choose the sketch to extrude'
      ) +
      '<h3>CLOSED AREAS</h3><div id="profile-list" class="profile-list"></div>' +
      selectField(
        'feature-operation',
        'Operation',
        [
          ['new', 'New body'],
          ['join', 'Join'],
          ['cut', 'Cut'],
          ['intersect', 'Intersect'],
        ],
        f.operation,
        'New body creates a solid. Join adds material; Cut removes it; Intersect keeps common volume.'
      ) +
      selectField(
        'feature-extent',
        'Direction',
        [
          ['oneSide', 'One side'],
          ['symmetric', 'Symmetric (total)'],
          ['twoSides', 'Two sides'],
        ],
        f.extent.type,
        'Symmetric distance is the total thickness, centred on the sketch plane.'
      ) +
      field(
        'feature-distance',
        'Distance',
        f.extent.distance === 'all' ? '10' : f.extent.distance,
        'Extrusion depth in millimetres; arithmetic is supported.'
      ) +
      `<div id="second-distance" ${f.extent.type !== 'twoSides' ? 'hidden' : ''}>${field(
        'feature-distance2',
        'Opposite distance',
        f.extent.distance2 === 'all' ? '10' : f.extent.distance2 ?? 10,
        'Extrusion depth on the other side of the sketch.'
      )}${check(
        'feature-all2',
        'Through all on opposite side',
        f.extent.distance2 === 'all',
        'Extend past every target in the opposite direction.'
      )}</div>` +
      check(
        'feature-all',
        'Through all',
        f.extent.distance === 'all',
        'For cuts and intersections: extend beyond all target bodies.'
      ) +
      check(
        'feature-flip',
        'Reverse direction',
        f.flip,
        'Reverse the sketch normal. Face cuts usually go into the face.'
      ) +
      '<div id="targets"></div>';
  }
  if (f.type === 'hole')
    body = `<p id="face-prompt">${f.face ? HOLE_MOVES : 'Click a flat face where the hole should start. Click near its middle to centre it.'}</p><div class="fields">${field(
      'hole-x',
      'Centre X',
      fmt(f.at[0], 4),
      'Horizontal coordinate in the selected face plane.'
    )}${field(
      'hole-y',
      'Centre Y',
      fmt(f.at[1], 4),
      'Vertical coordinate in the selected face plane.'
    )}</div>${field(
      'hole-diameter',
      'Diameter',
      f.diameter,
      'Hole diameter in millimetres.'
    )}${field(
      'hole-depth',
      'Depth',
      f.depth === 'all' ? 10 : f.depth,
      'Blind hole depth into the selected face.'
    )}${check(
      'hole-all',
      'Through all',
      f.depth === 'all',
      'Drill through the entire body, including future upstream size changes.'
    )}`;
  if (['fillet', 'chamfer'].includes(f.type))
    body = `<p>Click edges to add or remove them. Orbit to reach the other side. The preview keeps the original edges available.</p><div id="edge-list" class="edge-list"></div>${field(
      'blend-size',
      f.type === 'fillet' ? 'Radius' : 'Distance',
      f.radius ?? f.distance,
      'Positive size in millimetres. A failed preview keeps the preceding valid solid.'
    )}<button data-action="clear-edges" title="Remove all edges from this feature">Clear edges</button>`;
  if (PRIMITIVES.includes(f.type)) {
    const origin = (options) =>
      selectField(
        'prim-origin',
        'Origin at',
        options,
        f.origin,
        'Which point of the solid is the origin of its part: the point its position places.'
      );
    body =
      f.type === 'box'
        ? `<div class="fields">${field('box-x', 'Width X', fmt(f.size[0], 4), 'Size along X in millimetres.')}${field(
            'box-y',
            'Depth Y',
            fmt(f.size[1], 4),
            'Size along Y in millimetres.'
          )}${field('box-z', 'Height Z', fmt(f.size[2], 4), 'Size along Z in millimetres.')}</div>${origin([
            ['base', 'Middle of the bottom'],
            ['center', 'Centre'],
            ['corner', 'Lowest corner'],
          ])}`
        : f.type === 'cylinder'
        ? `<div class="fields">${field('cyl-d', 'Diameter', fmt(f.diameter, 4), 'Diameter in millimetres.')}${field(
            'cyl-h',
            'Height',
            fmt(f.height, 4),
            'Height along Z in millimetres.'
          )}</div>${origin([
            ['base', 'Middle of the bottom'],
            ['center', 'Centre'],
          ])}`
        : `${field('sph-d', 'Diameter', fmt(f.diameter, 4), 'Diameter in millimetres.')}${origin([
            ['base', 'Lowest point'],
            ['center', 'Centre'],
          ])}`;
    if (draft.newPart)
      body += `<h3>POSITION</h3><div class="fields">${['X', 'Y', 'Z']
        .map((a, i) =>
          field('prim-p' + a.toLowerCase(), a, fmt(draft.newPart.pos[i], 4), `Where the origin of the new part is placed, along ${a}.`)
        )
        .join('')}</div><p>It becomes a part of its own. Turn it, move it under another part or copy it with Move; join it to another part or cut it out of one with Combine.</p>`;
    else body += '<p>Place this part with Move.</p>';
  }
  if (f.type === 'combine')
    body = `<p><b>${esc(
      partById(draft.base, f.part)?.name ?? 'This part'
    )}</b> is changed. Click the other parts in the view, or tick them here.</p>${selectField(
      'combine-op',
      'Operation',
      [
        ['join', 'Join: add them'],
        ['cut', 'Cut: take them away'],
        ['intersect', 'Intersect: keep what they share'],
      ],
      f.operation,
      'Join adds the other parts to this one; Cut removes them from it; Intersect keeps the common volume.'
    )}<h3>WITH</h3><div id="tool-list" class="tool-list"></div>${check(
      'combine-keep',
      'Keep the other parts as they are',
      !!f.keep,
      'Otherwise they become tools of this part: hidden, placed under it, and still there to edit or move.'
    )}`;
  id('panel').innerHTML =
    head(f.name, draft.isNew ? 'NEW' : 'EDIT') +
    `<div class="panel-body">${body}<div id="preview-state" class="preview-state">Preparing preview…</div><div id="preview-error" class="panel-error" role="alert" hidden></div></div><div class="panel-actions"><button data-action="cancel-feature" title="Discard this feature edit · Esc">Cancel</button><button id="apply-feature" class="primary" data-action="apply-feature" title="Apply this feature and rebuild later history" disabled>Apply</button></div>`;
  id('panel').hidden = false;
  for (const input of id('panel').querySelectorAll('input,select'))
    input.addEventListener(
      input.tagName === 'SELECT' || input.type === 'checkbox' ? 'change' : 'input',
      readFeatureForm
    );
  // the field is left: what is wrong with its value is said now
  id('panel').querySelector('.panel-body').addEventListener('focusout', () => {
    if (!draft?.typed) return;
    draft.typed = null;
    updatePreviewState();
  });
  refreshFeatureLists();
  updateFields();
}
function refreshFeatureLists() {
  if (!draft) return;
  const f = draft.feature;
  if (f.type === 'extrude') {
    const s = featureById(draft.base, f.sketch),
      rs = s ? findRegions(s) : [];
    id('profile-list').innerHTML = rs
      .map(
        (r, i) =>
          `<button data-region="${i}" class="${
            f.profiles.some((ref) => resolveProfile(rs, ref)?.region === r) ? 'active' : ''
          }" title="Toggle this closed sketch area">${
            f.profiles.some((ref) => resolveProfile(rs, ref)?.region === r) ? '✓' : '○'
          } &nbsp; Area ${i + 1} <span style="float:right">${fmt(r.area, 1)} mm²</span></button>`
      )
      .join('');
    const bs = (store.state.build?.before ?? store.state.build?.bodies ?? []).filter((b) => b.part === f.part);
    id('targets').innerHTML =
      f.operation === 'new'
        ? ''
        : `<h3>TARGET BODIES</h3>${check(
            'targets-all',
            'All bodies',
            f.targets === null,
            'Affect every body reached by this feature.'
          )}${bs
            .map((b, i) =>
              check(
                'target-' + b.id,
                draft.base.bodies[b.id]?.name ?? 'Body ' + (i + 1),
                f.targets === null || f.targets.includes(b.id),
                'Include this body in the extrusion operation.'
              )
            )
            .join('')}`;
    id('targets-all')?.addEventListener('change', () => {
      f.targets = id('targets-all').checked ? null : [];
      refreshFeatureLists();
      schedulePreview();
    });
    bs.forEach((b) =>
      id('target-' + b.id)?.addEventListener('change', () => {
        f.targets = bs.filter((x) => id('target-' + x.id)?.checked).map((x) => x.id);
        id('targets-all').checked = false;
        schedulePreview();
      })
    );
  }
  if (f.type === 'combine') {
    const choices = toolChoices(draft.base, f);
    id('tool-list').innerHTML = choices.length
      ? choices
          .map((t) => check('tool-' + t, partById(draft.base, t).name, f.tools.includes(t), 'Combine with this part.'))
          .join('')
      : '<p>There is no other part to combine with.</p>';
    for (const t of choices) id('tool-' + t).addEventListener('change', () => toggleTool(t, id('tool-' + t).checked));
  }
  if (['fillet', 'chamfer'].includes(f.type))
    id('edge-list').innerHTML = f.edges.length
      ? f.edges
          .map(
            (ref, i) =>
              `<button data-remove-edge="${esc(ref.k)}" title="Remove edge ${
                i + 1
              } from this feature"><span>Edge ${i + 1} · ${
                esc(ref.hint.kind)
              }</span><span>×</span></button>`
          )
          .join('')
      : '<p>No edges selected.</p>';
}
function updateFields() {
  if (!draft) return;
  const f = draft.feature;
  if (f.type === 'extrude') {
    const allAllowed = ['cut', 'intersect'].includes(f.operation);
    id('feature-all').disabled = !allAllowed;
    id('feature-all2').disabled = !allAllowed;
    unused('feature-distance', f.extent.distance === 'all');
    unused('feature-distance2', f.extent.distance2 === 'all');
    id('second-distance').hidden = f.extent.type !== 'twoSides';
  }
  if (f.type === 'hole') unused('hole-depth', f.depth === 'all');
}
/** A size that "Through all" replaces is put away with its label: a depth left on show read as the depth of the cut. */
function unused(key, off) {
  id(key).disabled = off;
  id(key).closest('.field').hidden = off;
}
function readFeatureForm(e) {
  if (!draft) return;
  const f = draft.feature;
  draft.paramError = '';
  // a value on its way: what is wrong with it is said when the typing rests (updatePreviewState)
  draft.typed = e?.type === 'input' ? { at: Date.now(), field: e.target } : null;
  const number = (key) => {
    const v = parseNumber(id(key).value);
    if (v === null) draft.paramError = NO_NUMBER;
    return v;
  };
  if (f.type === 'extrude') {
    if (f.sketch !== id('feature-sketch').value) {
      f.sketch = id('feature-sketch').value;
      f.part = featureById(draft.base, f.sketch).part;
      f.profiles = findRegions(featureById(draft.base, f.sketch)).slice(0, 1).map(profileRefFrom);
    }
    f.operation = id('feature-operation').value;
    f.flip = id('feature-flip').checked;
    const allowed = ['cut', 'intersect'].includes(f.operation);
    if (!allowed) {
      id('feature-all').checked = false;
      id('feature-all2').checked = false;
    }
    f.extent = {
      type: id('feature-extent').value,
      distance: id('feature-all').checked ? 'all' : number('feature-distance'),
    };
    if (f.extent.type === 'twoSides')
      f.extent.distance2 = id('feature-all2').checked ? 'all' : number('feature-distance2');
  }
  if (f.type === 'hole') {
    f.at = [number('hole-x'), number('hole-y')];
    f.diameter = number('hole-diameter');
    f.depth = id('hole-all').checked ? 'all' : number('hole-depth');
  }
  if (['fillet', 'chamfer'].includes(f.type))
    f[f.type === 'fillet' ? 'radius' : 'distance'] = number('blend-size');
  if (f.type === 'box') f.size = [number('box-x'), number('box-y'), number('box-z')];
  if (f.type === 'cylinder') {
    f.diameter = number('cyl-d');
    f.height = number('cyl-h');
  }
  if (f.type === 'sphere') f.diameter = number('sph-d');
  if (PRIMITIVES.includes(f.type)) {
    f.origin = id('prim-origin').value;
    if (draft.newPart) {
      const pos = ['prim-px', 'prim-py', 'prim-pz'].map((k) => parseNumber(id(k).value));
      if (!pos.includes(null)) draft.newPart = { ...draft.newPart, pos }; // one that is no number: unreadPlace()
    }
  }
  if (f.type === 'combine') {
    f.operation = id('combine-op').value;
    f.keep = id('combine-keep').checked;
  }
  updateFields();
  if (e?.target?.tagName === 'SELECT') refreshFeatureLists();
  schedulePreview();
  view.dirty();
}
/** What a step still waits for before anything can be wrong with it: a hole has no face yet, a fillet no edge. Said
 *  calmly in the panel, and not counted as a feature that needs attention (t1515). */
function waitingFor(f) {
  return f.type === 'hole' && !f.face
    ? 'Waiting for a flat face.'
    : ['fillet', 'chamfer'].includes(f.type) && !f.edges?.length
    ? 'Waiting for an edge.'
    : f.type === 'extrude' && !f.profiles?.length
    ? 'Waiting for a closed area.'
    : f.type === 'combine' && !f.tools?.length
    ? 'Waiting for another part.'
    : '';
}
const NO_NUMBER = 'Enter a finite number or arithmetic expression.';
/** The fields of a new part's place that hold no number. The feature does not hold the place, so validateFeature
 *  cannot refuse it: Apply kept the place of before without a word. Read from the fields each time: they are also
 *  written by the arrows on the model. */
const unreadPlace = () => (draft?.newPart ? ['prim-px', 'prim-py', 'prim-pz'].map((k) => id(k)).filter((el) => el && parseNumber(el.value) === null) : []);
/** How long after a key a value counts as still being typed: a warning in the middle of a number is no help. */
const TYPING_MS = 1500;
let typingTimer = null;
function schedulePreview(delay = 130) {
  clearTimeout(previewTimer);
  if (!draft) return;
  draft.paramError = validateFeature(draft.feature)[0] || (unreadPlace().length ? NO_NUMBER : '');
  draft.valid = false;
  updatePreviewState();
  // A size that cannot be (an empty field, a 0 on the way to 0.5): the picture stays as it was, and the panel says
  // what is wrong. Building it would take the model away in the middle of a number.
  if (draft.paramError && !waitingFor(draft.feature)) return;
  previewTimer = setTimeout(() => {
    if (!draft) return;
    const own = featuresOf(draft.base, draft.feature.part),
      at = draft.isNew ? own.length : own.findIndex((f) => f.id === draft.feature.id);
    store.preview(draftDoc(), {
      roll: { part: draft.feature.part, count: at + 1 },
      before: true,
      tool: true,
      tag: JSON.stringify(draft.feature),
    });
  }, delay);
}
/**
 * On the phone's sheet what is wrong stands at the lower edge of the form (sticky), over what lies there: the field
 * it is about (aria-invalid), and the one being typed in, are brought clear of it. Under it the field could not be
 * read, and a tap on it met the words instead (t1515).
 */
let errorTimer = 0;
function clearOfError() {
  let tries = 0;
  clearTimeout(errorTimer);
  // Not in the middle of a press. The words come when a field is left, which is the press on the next one: moved
  // between its down and its click, the form took the click somewhere else, and a 60 typed over a 40 was 4060. A
  // finger's tap gives its mouse events and click in one go, so the turn after it is past them; a mouse is waited for.
  errorTimer = setTimeout(function later() {
    const said = id('preview-error'),
      body = said?.parentElement;
    if (!said) return;
    if (pressUnderWay && tries++ < 100) return void (errorTimer = setTimeout(later, 60));
    said.style.pointerEvents = ''; // the press it came up under is over: it is pressed like anything else again
    if (said.hidden || getComputedStyle(said).position !== 'sticky') return;
    // which fields: read now, not when it was asked for, since asking again (the focus moves) is one and the same wish
    const focused = body.contains(document.activeElement) && document.activeElement.matches('input, select, textarea') ? document.activeElement : null,
      edge = said.getBoundingClientRect().top,
      under = (el) => (el.closest('.field') ?? el).getBoundingClientRect().bottom + 6 - edge,
      over = Math.max(0, ...[...body.querySelectorAll('[aria-invalid]'), focused].filter(Boolean).map(under)),
      // not so far that the field being typed in leaves at the upper edge
      room = focused ? Math.max(under(focused), focused.getBoundingClientRect().top - body.getBoundingClientRect().top) : Infinity;
    if (over > 0) body.scrollTop += Math.min(over, room);
  }, 0);
}
document.addEventListener('focusin', (e) => e.target instanceof Element && e.target.closest('#panel .panel-body') && clearOfError());
function updatePreviewState() {
  if (!draft || !id('apply-feature')) return;
  const fresh = store.state.build?.tag === JSON.stringify(draft.feature),
    r = fresh ? store.state.build?.features.find((f) => f.id === draft.feature.id) : null,
    busy = store.state.busy;
  const wrong = draft.paramError || (r?.status === 'error' ? r.message : ''),
    waits = wrong ? waitingFor(draft.feature) : '',
    // still being typed: the field has the focus and a key came a moment ago. Only what the form itself refuses is
    // held back: a preview that was built and failed has changed the picture, and is said with it
    left = draft.paramError && !waits && draft.typed && document.activeElement === draft.typed.field ? draft.typed.at + TYPING_MS - Date.now() : 0,
    message = waits || left > 0 ? '' : wrong;
  clearTimeout(typingTimer);
  if (left > 0) typingTimer = setTimeout(updatePreviewState, left + 20);
  draft.valid = fresh && !busy && !wrong && ['ok', 'warning'].includes(r?.status);
  id('apply-feature').disabled = !draft.valid;
  // Said where a screen reader hears it (role="alert"), once: the same words are not written, and read out, again.
  // The fields they are about are marked where that is known: those that hold no number. A 0 is a number, refused as
  // a size by the feature, which does not say of which field: the words then stand alone, rather than on a guess.
  const said = id('preview-error'),
    about =
      message && draft.paramError
        ? [...id('panel').querySelectorAll('.input-unit > input:not([readonly]):not(:disabled)')].filter((el) => el.offsetParent && parseNumber(el.value) === null)
        : [];
  const news = !!message && (said.hidden || said.textContent !== message);
  said.hidden = !message;
  if (said.textContent !== message) said.textContent = message;
  if (news) {
    // It may come up under a press, between its down and its release (a field was left by it), and over the field
    // that is pressed: that press is still on the field. Afterwards a press on the words is on the words, and not on
    // what is hidden under them (a checkbox there was cleared by it).
    said.style.pointerEvents = 'none';
    clearOfError();
  }
  for (const el of id('panel').querySelectorAll('[aria-invalid]'))
    if (!about.includes(el)) {
      el.removeAttribute('aria-invalid');
      el.removeAttribute('aria-errormessage');
    }
  for (const el of about)
    if (!el.hasAttribute('aria-invalid')) {
      el.setAttribute('aria-invalid', 'true');
      el.setAttribute('aria-errormessage', 'preview-error');
    }
  id('preview-state').textContent = waits
    ? waits
    : left > 0
    ? 'Waiting for the value…'
    : busy || (!fresh && !wrong)
    ? 'Building preview…'
    : r?.status === 'warning'
    ? r.message
    : draft.valid
    ? '✓ Preview ready'
    : 'Choose geometry and valid parameters.';
}
function toggleRegion(r) {
  const rs = findRegions(featureById(draft.base, draft.feature.sketch)),
    i = draft.feature.profiles.findIndex(
      (ref) =>
        resolveProfile(rs, ref)?.region.sides === r.sides &&
        resolveProfile(rs, ref)?.region.key === r.key
    );
  if (i < 0) draft.feature.profiles.push(profileRefFrom(r));
  else draft.feature.profiles.splice(i, 1);
  draft.paramError = '';
  refreshFeatureLists();
  schedulePreview();
  view.dirty();
}
function toggleTool(t, on = !draft.feature.tools.includes(t)) {
  const f = draft.feature;
  if (!toolChoices(draft.base, f).includes(t)) {
    if (t !== f.part) toast('That part cannot be combined with this one.');
    return;
  }
  f.tools = on ? [...new Set([...f.tools, t])] : f.tools.filter((x) => x !== t);
  draft.paramError = '';
  refreshFeatureLists();
  schedulePreview();
}
function toggleEdge(hit) {
  const f = draft.feature,
    b = pickedBody(hit);
  let ref;
  try {
    if (b.instance) throw Error(LINKED);
    if (f.part && b.part !== f.part && (f.edges.length || !draft.isNew))
      throw Error('The edges of one fillet or chamfer are all on one part.');
    ref = edgeRefFrom(b, hit.edge, 'k' + (f.kseq + 1));
  } catch (e) {
    toast(e.message);
    return;
  }
  const i = f.edges.findIndex((ref) =>
    resolveEdgeRef(ref, view.pickBodies).hits.some(
      (h) => h.body.id === hit.body && h.edge === hit.edge
    )
  );
  if (i >= 0) f.edges.splice(i, 1);
  else {
    f.kseq++;
    f.edges.push(ref);
    f.part = b.part;
  }
  draft.paramError = '';
  refreshFeatureLists();
  schedulePreview();
}
const HOLE_MOVES = 'Flat face selected. Click another position to move the hole: close to the middle of a face it goes to the middle.';
/** The steps (mm) a hole's place is rounded to: the largest that is no more than a few pixels of the picture. */
const HOLE_STEPS = [10, 5, 1, 0.5, 0.1, 0.05, 0.01, 0.005, 0.001];
/** Whether a point in the plane of a flat face is on the face as it is drawn: its middle may lie in a hole through it. */
function onDrawnFace(mesh, face, p) {
  const P = mesh.positions,
    I = mesh.indices,
    start = mesh.faceTris[2 * face],
    end = start + mesh.faceTris[2 * face + 1],
    from = (i, o) => [P[3 * i] - o[0], P[3 * i + 1] - o[1], P[3 * i + 2] - o[2]],
    dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  for (let k = start; k + 2 < end; k += 3) {
    const a = from(I[k], [0, 0, 0]),
      u = from(I[k + 1], a),
      v = from(I[k + 2], a),
      w = [p[0] - a[0], p[1] - a[1], p[2] - a[2]],
      uu = dot(u, u),
      uv = dot(u, v),
      vv = dot(v, v),
      det = uu * vv - uv * uv;
    if (det <= 0) continue;
    const s = (vv * dot(w, u) - uv * dot(w, v)) / det,
      t = (uu * dot(w, v) - uv * dot(w, u)) / det;
    if (s >= -1e-6 && t >= -1e-6 && s + t <= 1 + 1e-6) return true;
  }
  return false;
}
/**
 * Where a hole goes for a click on a flat face, in the face's frame: [u, v]. A hand is no more exact than a few pixels,
 * so the place is a round number of what those pixels are in mm (0.1175 said nothing), and a click close to the middle
 * of the face is the middle, where the middle is on the face (not in a hole through it, or beside an L). The pixels
 * are those of the picture the click was made in (`hit.cam`, modelClick: its camera, its size, and whether it was a
 * finger), which may all be other when Hole is pressed. A click from a headset's seat has no such camera and stays where it was, and a hole without a click (a
 * face chosen by an agent) is in the middle. Typing in the fields is still exact.
 */
function holeAt(b, hit, frame) {
  const middle = b.mesh.faces[hit.face].center,
    cam = hit.cam,
    local = (p, step = 0.0001) => toLocal(frame, p).slice(0, 2).map((v) => +(Math.round(v / step) * step).toFixed(4) || 0);
  if (!hit.point) return local(middle);
  if (!cam) return local(hit.point);
  const px = (p) => VM.project(cam.view, cam.vp, b.matrix ? Mat.point(b.matrix, p) : p),
    apart = (p, q) => Math.hypot(px(p)[0] - px(q)[0], px(p)[1] - px(q)[1]),
    along = (axis) => hit.point.map((c, i) => c + axis[i]);
  if (apart(hit.point, middle) <= (cam.finger ? 22 : 12) && onDrawnFace(b.mesh, hit.face, middle)) return local(middle);
  // how many pixels a millimetre is along the face, where it is seen at its largest
  const perMm = Math.max(apart(hit.point, along(frame.x)), apart(hit.point, along(frame.y)));
  return local(hit.point, HOLE_STEPS.find((s) => s * perMm <= 4));
}
function setHoleFace(hit) {
  try {
    const f = draft.feature,
      b = pickedBody(hit);
    if (b.instance) throw Error(LINKED);
    if (!draft.isNew && b.part !== f.part) throw Error('This hole belongs to another part. Make a new hole there.');
    f.face = faceRefFrom(b, hit.face);
    f.part = b.part;
    f.at = holeAt(b, hit, canonicalFrame(f.face.hint.n, f.face.hint.d));
    draft.paramError = '';
    id('hole-x').value = fmt(f.at[0], 4);
    id('hole-y').value = fmt(f.at[1], 4);
    id('face-prompt').textContent = HOLE_MOVES;
    schedulePreview();
  } catch (e) {
    toast(e.message);
  }
}
function endFeature(apply = false) {
  if (!draft) return;
  if (apply && !draft.valid) return;
  clearTimeout(previewTimer);
  const feature = draft.feature,
    label = feature.name;
  let next = apply ? draftDoc() : null;
  // The parts a combine uses up become its tools: from then on they stand under the part and move with it.
  if (next && feature.type === 'combine' && !feature.keep)
    for (const t of feature.tools)
      if (!ancestorsOf(next, t).includes(feature.part)) next = setParent(next, t, feature.part);
  selectedFeature = apply ? feature.id : null;
  if (apply) selectedPart = feature.part;
  draft = null;
  id('panel').hidden = true;
  view.hover(null);
  if (laterNote && id('context-note').textContent === laterNote) id('context-note').textContent = '';
  laterNote = '';
  if (apply) {
    fitNext = true;
    store.commit(next, 'Apply ' + label);
  } else store.cancelPreview();
  view.dirty();
  renderBrowser();
}
function editFeature() {
  const f = featureById(store.state.doc, selectedFeature);
  if (!f) return;
  if (f.type === 'sketch') enterSketch(f.plane, f);
  else if (!DIALOGS.includes(f.type)) {
    // Made and changed by command; a person changes its numbers where they stand on the model.
    numbersFor = f.id;
    view.dirty();
    toast(
      ['mirror', 'sweep', 'loft', 'combine', 'import'].includes(f.type)
        ? `${f.name} has no dialog and no numbers: suppress or delete it here; an agent changes it.`
        : `${f.name} has no dialog. Its numbers are on the model: click one to change it.`
    );
  } else beginFeature(f.type, f);
}
/** Saves the open drawing sheet or the current 3D view as a sharp PNG image, through commands.js screenshot(). */
async function exportPng() {
  try {
    const d = store.state.doc,
      drawing = openSheet ? drawingById(d, openSheet) : null,
      page = drawing ? Math.min(Math.max(1, sheetPage), sheetsOf(drawing)) : null;
    toast('Preparing PNG…');
    const args = drawing
      ? { drawing: drawing.id, sheet: page, max: Math.min(4000, Math.round(Math.max(...(SHEETS[drawing.sheet] ?? SHEETS.A4)) * 8)) }
      : { max: Math.max(view.canvas.width, view.canvas.height, 1) };
    const r = await api.run('screenshot', args);
    if (!r.ok) throw Error(r.error);
    const data = r.result.png,
      raw = atob(data.slice(data.indexOf(',') + 1)),
      bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    const blob = new Blob([bytes], { type: 'image/png' }),
      name =
        filename(
          drawing
            ? { meta: { name: `${d.meta.name} - ${drawing.name}${sheetsOf(drawing) > 1 ? ` - Sheet ${page}` : ''}` } }
            : d
        ) + '.png';
    download(blob, name);
    toast(
      drawing
        ? `Drawing PNG saved (${drawing.name}${sheetsOf(drawing) > 1 ? `, sheet ${page}` : ''}).`
        : alone
        ? `PNG image saved (${partById(d, alone.part)?.name ?? 'one part'} shown alone).`
        : 'PNG image saved.'
    );
    window.__lastExport = { format: 'png', size: blob.size, name, width: r.result.width, height: r.result.height };
  } catch (e) {
    toast(String(e?.message ?? e));
  }
}
/** Saves a section, planar face or sketch as 1:1 mm DXF or SVG through the export command. */
async function export2d(format, target = export2dTarget()) {
  if (target.kind === 'none') {
    toast(target.reason);
    return;
  }
  try {
    toast(`Preparing 2D ${format.toUpperCase()}…`);
    const source = target.kind === 'section' ? { section: target.section }
      : target.kind === 'sketch' ? { sketch: target.open ? 'this' : target.sketch.id }
      : { face: 'this' };
    const r = await api.run('export', { format, ...source, download: true });
    if (!r.ok) throw Error(r.error);
    const res = r.result,
      holeText = res.holes ? `, ${res.holes} ${res.holes === 1 ? 'hole' : 'holes'}` : '';
    toast(`2D ${format.toUpperCase()} saved (${fmt(res.width)} × ${fmt(res.height)} mm${holeText}).`);
    window.__lastExport = {
      format,
      size: res.bytes,
      name: res.filename,
      width: res.width,
      height: res.height,
      outer: res.outer,
      holes: res.holes,
    };
  } catch (e) {
    toast(String(e?.message ?? e));
  }
}
/** only: the id of the one part to export (with what stands under it), or nothing for everything. */
async function exportFile(format, only = null) {
  if (format === 'png') return exportPng();
  if (format === 'dxf' || format === 'svg') return export2d(format);
  if (editor || draft || mover) {
    toast('Finish the current edit before exporting.');
    return;
  }
  try {
    toast('Preparing ' + format.toUpperCase() + '…');
    const d = store.state.doc,
      part = only ? partById(d, only) : null,
      blob = await store.kernel.export(d, { format, split: true, ...(part ? { parts: [part.id] } : {}) }),
      // several parts as STL come as a zip of one file each
      zipped = format === 'stl' && new Uint8Array(await blob.slice(0, 2).arrayBuffer()).join() === '80,75',
      name = filename(part ? { meta: { name: `${d.meta.name} - ${part.name}` } } : d) + (zipped ? ' STL.zip' : '.' + format);
    download(blob, name);
    toast(zipped ? 'One STL for each part, in a .zip. For one file with every part as its own object, use 3MF.' : format.toUpperCase() + ' exported.');
    window.__lastExport = { format, size: blob.size, name };
  } catch (e) {
    toast(e.message);
  }
}
/** A file brought into the open project: a STEP or STL part, or the parts of another project. */
async function importFile(file) {
  if (!file) return;
  if (editor || draft || mover) return toast('Finish or cancel the current edit before importing.');
  const stl = /\.stl$/i.test(file.name);
  if (!stl && file.size > 20 * 1024 * 1024) return toast('This file is more than 20 MB: too large to import.');
  const format = stl ? 'stl'
    : /\.(step|stp)$/i.test(file.name) || /^\s*ISO-10303-21\s*;/.test(await file.slice(0, 256).text()) ? 'step' : 'corecad';
  toast(`Importing ${file.name}…`);
  const r = await api.run('import', { format, content: format === 'corecad' ? await file.text() : file });
  const units = format === 'stl' ? ' in millimetres' : '';
  toast(r.ok ? `Imported ${file.name}${units}. It stands where it stood in its file. Move places it.` : `${file.name} could not be imported: ${r.error}`);
  if (r.ok) view.fit();
}
async function openFile(file) {
  if (!file) return;
  if (editor || draft || mover) {
    toast('Finish or cancel the current edit before opening another project.');
    return;
  }
  try {
    showProject(await readProject(file));
    toast('Opened ' + store.state.doc.meta.name);
  } catch (e) {
    toast(e.message);
  }
  id('file-input').value = '';
}
/** Makes a project that was read the open one, seen from the home corner. `keep` false: see store.open. */
function showProject(doc, keep = true) {
  for (const s of doc.features.filter((f) => f.type === 'sketch')) {
    const solved = solveSketch(s);
    if (!solved.ok) throw Error(`${s.name}: ${solved.message}`);
    Object.assign(s, solved.sketch);
  }
  store.open(doc, keep);
  selectedFeature = null;
  selectedPart = null;
  selection = [];
  fitNext = true;
  view.setFrame(null);
  view.standard('home');
}
/** Opens the example: chosen at New, or `first`, where the browser kept no project and nothing was begun while
 *  the example came. */
async function openExample(first = false) {
  const before = store.state.doc,
    was = example;
  try {
    const r = await fetch(EXAMPLE);
    if (!r.ok) throw Error(r.statusText || 'it is not there');
    const doc = parseDoc(await r.text());
    doc.meta.id = crypto.randomUUID(); // each person's is a project of its own
    if (first && restore()) return location.reload(); // a project was kept meanwhile, in another window: not to be let go
    if (!editor && !draft && !mover && (!first || store.state.doc === before)) {
      example = doc; // before it is opened: what the page says of the project asks asItCame()
      showProject(doc, false);
      view.select([]);
      exampleAway = false;
      exampleCut = !!setSection({ plane: 'XZ', at: 0, flip: true });
    }
  } catch (e) {
    // without it (the browser is offline) a first visit starts as it does on an empty project
    if (store.state.doc !== example) example = was;
    if (!first) toast('The example could not be opened: ' + e.message);
  }
  exampleComing = false;
  renderWelcome();
  renderSaveState(store.state);
}
// ------------------------------------------------------------------ placing a part
function startMove(pid) {
  if (editor || draft || mover) return;
  colouring = false;
  clearExplodeState();
  if (anim) stopAnimation(false);
  markFitStale();
  const d = store.state.doc,
    p = partById(d, pid);
  if (!p) {
    toast('Select a part to move: click it in the list or in the view.');
    return;
  }
  if (rolled) {
    store.cancelPreview();
    rolled = false;
  }
  if (narrow.matches) setTree(false); // leave the Move panel and its inputs within reach
  mover = { id: p.id, base: d, doc: d, drag: null, hot: null, angle: 90 };
  selectedPart = p.id;
  selectedFeature = null;
  selection = [];
  view.select([]);
  view.hover(null);
  renderWelcome();
  renderMovePanel();
  renderAgentUndo();
  refreshScene();
  renderBrowser();
}
// The gizmo can change one component without touching the others. Only show
// formulas that still describe the draft, even before the store commits it.
function movingPart() {
  const part = partById(mover.doc, mover.id);
  if (!part.formulas) return part;
  return dropStale({ numbers: mover.doc.numbers, parts: [part], features: [] }).parts[0];
}
function renderMovePanel() {
  const d = mover.doc,
    p = movingPart(),
    parent = partById(d, p.parent),
    under = new Set([p.id, ...descendantsOf(d, p.id)]);
  id('panel').innerHTML =
    head(p.name, 'MOVE') +
    `<div class="panel-body"><p>Drag an arrow to move it, a ring to turn it. It moves in steps of 1 mm and turns in steps of 15°; Shift turns by single degrees, Ctrl lets go of the steps.</p><h3>POSITION${
      parent ? ' IN ' + esc(parent.name.toUpperCase()) : ''
    }</h3><div class="move-position">${['x', 'y', 'z']
      .map((a, i) => field('move-' + a, a.toUpperCase(), p.formulas?.[a] ?? fmt(p.pos[i], 4), `Number or formula of named numbers. Where the origin of the part is, along ${a.toUpperCase()}${parent ? ' of its parent' : ''}.`))
      .join('')}</div><div class="panel-error" id="move-error" role="alert" hidden></div><h3>TURN</h3><div class="turn-row">${field(
      'move-angle',
      'By',
      fmt(mover.angle, 4),
      'How far the three buttons turn the part, in degrees. A negative angle turns the other way.',
      '°'
    )}<div class="turns">${['X', 'Y', 'Z']
      .map((a, i) => `<button data-turn="${i}" title="Turn the part by this angle about ${a}, round its middle: it turns on the spot">about ${a}</button>`)
      .join('')}</div></div><p class="turned"><span id="move-rot" title="How the part is turned now, as angles about X, then Y, then Z. Turn it with the rings or the buttons: each always turns about its own axis.">${turnedText(
      p.rot
    )}</span><button data-action="upright" title="Take every turn away again: the part stands as it was made, in the same place">Upright</button></p>${selectField(
      'move-parent',
      'Parent',
      [['', 'None: it stands on its own'], ...d.parts.filter((x) => !under.has(x.id)).map((x) => [x.id, x.name])],
      p.parent ?? '',
      'The part this one stands under and moves with. Changing it leaves the part where it is.'
    )}</div><div class="panel-actions"><button data-action="cancel-move" title="Put the part back · Esc">Cancel</button><button id="apply-move" class="primary" data-action="apply-move" title="Keep this placement">Apply</button></div>`;
  id('panel').hidden = false;
  for (const k of MOVE_FIELDS) {
    id(k).inputMode = 'text';
    id(k).setAttribute('aria-describedby', 'move-error');
  }
  for (const input of id('panel').querySelectorAll('input,select'))
    input.addEventListener(input.tagName === 'SELECT' ? 'change' : 'input', readMoveForm);
}
const MOVE_FIELDS = ['move-x', 'move-y', 'move-z'];
const turnedText = (rot) => (rot.some((v) => Math.abs(v) > 1e-9) ? `Turned X ${fmt(rot[0], 2)}° · Y ${fmt(rot[1], 2)}° · Z ${fmt(rot[2], 2)}°` : 'Not turned');
function fillMoveForm() {
  const p = movingPart();
  MOVE_FIELDS.forEach((k, i) => {
    id(k).value = p.formulas?.[k.at(-1)] ?? fmt(p.pos[i], 4);
    id(k).setCustomValidity('');
    id(k).removeAttribute('aria-invalid');
  });
  id('move-error').hidden = true;
  id('move-error').textContent = '';
  id('move-rot').textContent = turnedText(p.rot);
  id('apply-move').disabled = false;
}
function readMoveForm(e) {
  if (!mover) return;
  if (e?.target?.id === 'move-parent') {
    try {
      mover.doc = setParent(mover.doc, mover.id, id('move-parent').value || null);
    } catch (error) {
      toast(error.message);
    }
    renderMovePanel(); // the numbers are now given in the new parent
  } else if (e?.target?.id === 'move-angle') {
    const angle = parseNumber(id('move-angle').value);
    if (angle !== null) mover.angle = angle; // how far the buttons turn; nothing moves yet
    return;
  } else {
    // Never round untouched axes by parsing their displayed values again.
    const input = e.target, i = MOVE_FIELDS.indexOf(input.id), key = input.id.at(-1);
    try {
      const given = amountOf(mover.doc, input.value, key.toUpperCase());
      mover.doc = updatePart(mover.doc, mover.id, (p) => {
        const pos = [...p.pos];
        pos[i] = given.value;
        return withFormula({ ...p, pos }, key, given.formula);
      });
      input.setCustomValidity('');
    } catch (error) {
      input.setCustomValidity(error.message);
    }
    input.setAttribute('aria-invalid', String(!input.validity.valid));
    const problem = MOVE_FIELDS.map((k) => id(k).validationMessage).find(Boolean);
    id('move-error').hidden = !problem;
    id('move-error').textContent = problem ?? '';
    id('apply-move').disabled = !!problem;
    if (problem) return;
  }
  moved();
}
/** The placement being edited changed: show it at once. The kernel is asked only when a combine depends on where parts stand. */
function moved() {
  refreshScene();
  view.dirty();
  clearTimeout(previewTimer);
  if (mover.doc.features.some((f) => f.type === 'combine' && !f.suppressed))
    previewTimer = setTimeout(() => mover && store.preview(mover.doc, { tag: 'move' }), 130);
}
/** The middle of what the part being placed shows (its origin when it shows nothing), and the axes of its parent.
 *  While a ring is dragged the middle is where it was when the drag began: that is what the part turns about. */
function moveFrame() {
  const d = mover.doc,
    p = partById(d, mover.id),
    W = placementOf(p.id, d),
    parentW = p.parent ? placementOf(p.parent, d) : Mat.IDENTITY,
    bodies = store.state.build?.bodies ?? [];
  const boxesOf = (pid) => contentOf(d, pid).flatMap((item) => bodies.filter((b) => b.part === item.from).map((b) => Mat.box(Mat.mul(W, item.rel), b.bbox)));
  // alone, the arrows stand at what is seen of it, without what stands under it
  let boxes = alone?.part === p.id ? shownScene(bodies, d).map((b) => Mat.box(b.matrix, b.bbox)) : boxesOf(p.id);
  // A copy that the kernel has not built yet has the shape of its original: the arrows and rings
  // stand where they will stand, and do not jump when the copy arrives.
  if (!boxes.length && mover.like) boxes = boxesOf(mover.like);
  const anchor =
    mover.drag?.kind === 'ring'
      ? mover.drag.anchor
      : boxes.length
      ? [0, 1, 2].map((i) => (Math.min(...boxes.map((b) => b[0][i])) + Math.max(...boxes.map((b) => b[1][i]))) / 2)
      : Mat.point(W, [0, 0, 0]);
  return { anchor, parentW, axes: [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((a) => Mat.dir(parentW, a)) };
}
function moveArrows() {
  const f = moveFrame();
  return gizmoArrows(view.view, view.vp, f.anchor, f.axes);
}
function moveRings() {
  const f = moveFrame();
  return gizmoRings(view.view, view.vp, f.anchor, f.axes);
}
/** The arrows and the rings, the one in hand heavier; a turn in progress says how far it has gone. */
function drawGizmo(ctx) {
  const hot = mover.drag ?? mover.hot,
    g = mover.drag?.kind === 'ring' ? mover.drag : null;
  drawRings(ctx, moveRings(), hot?.kind === 'ring' ? hot.axis : -1, g ? { axis: g.axis, from: g.grab, to: g.grab + (g.degrees * Math.PI) / 180 } : null);
  drawArrows(ctx, moveArrows(), hot?.kind === 'arrow' ? hot.axis : -1);
  if (g) pill(ctx, `${fmt(g.degrees, 1)}°`, g.at[0], g.at[1] - 26, INK.measure);
}
/** What of the gizmo is under a pixel: an arrow before a ring. */
function gizmoAt(p) {
  const axis = hitArrow(moveArrows(), p[0], p[1]);
  if (axis >= 0) return { kind: 'arrow', axis };
  const ring = hitRing(moveRings(), p[0], p[1]);
  return ring ? { kind: 'ring', axis: ring.axis, t: ring.t } : null;
}
function moveDown(p, e) {
  if (e.button !== 0) return;
  const f = moveFrame(),
    hit = gizmoAt(p),
    part = partById(mover.doc, mover.id);
  if (!hit) return;
  if (hit.kind === 'arrow') {
    const s0 = alongAxis(view.view, view.vp, f.anchor, f.axes[hit.axis], p[0], p[1]);
    if (s0 !== null) mover.drag = { kind: 'arrow', axis: hit.axis, s0, anchor: f.anchor, dir: f.axes[hit.axis], pos: [...part.pos] };
    return;
  }
  // A ring: the part turns about that axis of its parent, round its middle. Where the ring is seen
  // squarely the turn follows the mouse round it; seen edge-on, it follows the mouse along it.
  const ring = gizmoRings(view.view, view.vp, f.anchor, f.axes)[hit.axis],
    a0 = ringAngle(view.view, view.vp, ring, f.anchor, p[0], p[1]);
  mover.drag = {
    kind: 'ring',
    axis: hit.axis,
    ring,
    anchor: f.anchor,
    grab: hit.t,
    last: a0,
    tangent: a0 === null ? ringTangent(view.view, view.vp, ring, f.anchor, hit.t) : null,
    radiusPx: ring.radius / view.mmPerPx,
    down: p,
    at: p,
    turned: 0,
    degrees: 0,
    local: Mat.fromPlacement(part.pos, part.rot),
    pivot: Mat.point(Mat.invert(f.parentW), f.anchor),
  };
  view.dirty();
}
function moveDrag(p, e) {
  const g = mover.drag;
  if (!g) {
    const hot = gizmoAt(p);
    if (hot?.kind !== mover.hot?.kind || hot?.axis !== mover.hot?.axis) {
      mover.hot = hot;
      view.canvas.style.cursor = hot ? 'grab' : '';
      view.dirty();
    }
    return;
  }
  if (g.kind === 'arrow') {
    const s = alongAxis(view.view, view.vp, g.anchor, g.dir, p[0], p[1]);
    if (s === null) return;
    const next = [...g.pos],
      value = g.pos[g.axis] + s - g.s0;
    next[g.axis] = e.ctrlKey ? +value.toFixed(3) : Math.round(value);
    mover.doc = updatePart(mover.doc, mover.id, { pos: next });
  } else {
    if (g.tangent) g.turned = ((p[0] - g.down[0]) * g.tangent[0] + (p[1] - g.down[1]) * g.tangent[1]) / g.radiusPx;
    else {
      const a = ringAngle(view.view, view.vp, g.ring, g.anchor, p[0], p[1]);
      if (a === null) return;
      let d = a - g.last;
      d -= 2 * Math.PI * Math.round(d / (2 * Math.PI)); // the short way round, so that a turn can go past half a circle
      g.turned += d;
      g.last = a;
    }
    const step = e.ctrlKey ? 0.1 : e.shiftKey ? 1 : 15;
    g.degrees = +(Math.round(((g.turned * 180) / Math.PI) / step) * step).toFixed(1);
    g.at = p;
    // always from where the part stood when the ring was taken hold of: nothing adds up
    mover.doc = updatePart(mover.doc, mover.id, Mat.toPlacement(Mat.mul(Mat.turn([0, 1, 2].map((i) => +(i === g.axis)), g.degrees, g.pivot), g.local)));
  }
  fillMoveForm();
  moved();
}
function moveUp() {
  if (!mover) return;
  mover.drag = null;
  view.dirty();
}
/** A turn about an axis of the parent, through the middle of the part (so it turns on the spot). */
function turnBy(axis, degrees) {
  const p = partById(mover.doc, mover.id),
    f = moveFrame(),
    pivot = Mat.point(Mat.invert(f.parentW), f.anchor),
    local = Mat.mul(Mat.turn([0, 1, 2].map((i) => +(i === axis)), degrees, pivot), Mat.fromPlacement(p.pos, p.rot));
  mover.doc = updatePart(mover.doc, mover.id, Mat.toPlacement(local));
  fillMoveForm();
  moved();
}
/** Takes every turn away: the part stands as it was made, with its middle where it is. */
function upright() {
  const p = partById(mover.doc, mover.id),
    f = moveFrame(),
    local = Mat.fromPlacement(p.pos, p.rot),
    middle = Mat.point(Mat.invert(f.parentW), f.anchor), // in the parent
    own = Mat.point(Mat.invert(local), middle); // the same point in the part itself
  mover.doc = updatePart(mover.doc, mover.id, Mat.toPlacement(Mat.shift([middle[0] - own[0], middle[1] - own[1], middle[2] - own[2]])));
  fillMoveForm();
  moved();
}
function endMove(apply) {
  if (!mover || (apply && id('apply-move').disabled)) return;
  clearTimeout(previewTimer);
  const { base, doc: next, id: pid } = mover,
    name = partById(next, pid)?.name ?? 'part';
  mover = null;
  id('panel').hidden = true;
  view.canvas.style.cursor = '';
  if (apply && next !== base) {
    const closed = closeLoops(next);
    store.commit(closed.doc, 'Move ' + name);
    if (closed.problem) toast(closed.problem);
  } else store.cancelPreview();
  refreshScene();
  view.dirty();
  renderBrowser();
  recheckFit();
}
function duplicatePart(linked) {
  const p = partById(store.state.doc, selectedPart);
  if (!p) return;
  try {
    const c = copyBeside(store.state.doc, p.id, { linked });
    selectedFeature = null;
    selectedPart = c.id;
    store.commit(c.doc, (linked ? 'Linked copy of ' : 'Copy of ') + p.name);
    startMove(c.id); // it stands where the original stands: the next thing is to move it away
    if (mover && !linked) mover.like = p.id;
    toast(
      linked
        ? 'A linked copy: it changes with the original. Drag an arrow to move it away, then Apply.'
        : 'A copy of its own. Drag an arrow to move it away, then Apply.'
    );
  } catch (e) {
    toast(e.message);
  }
}
const actions = {
  connect: openConnect,
  // on a phone the tree of parts is a drawer (style.css, under 760 px)
  'toggle-tree': () => setTree(!document.body.classList.contains('tree-open')),
  // the start screen of an empty project offers the connection first (renderStart)
  'start-connect': () => bridge.connect(),
  // copying connects the tab too: the address works while it is connected
  'start-copy': () => {
    if (bridge.state.status === 'off') bridge.connect();
    copyAddress(true);
  },
  // the start screen put away by hand (its ×); Connect in the bar still has the connection
  'close-start': () => {
    startAway = true;
    renderWelcome();
  },
  'close-example': () => {
    exampleAway = true;
    renderWelcome();
  },
  'start-copy-address': () => {
    if (bridge.state.status === 'off') bridge.connect();
    copyAddress();
  },
  note: () => {
    if (editor || draft || mover) return toast('Finish or cancel the current edit first.');
    if (openSheet) return toast('Notes go on the model: close the drawing first.');
    const hit = selection.filter(stillThere).at(-1);
    if (hit) return newNoteDialog(hit);
    if (document.body.classList.contains('tree-open')) setTree(false); // on a phone: the model, to tap where it goes
    noting = !noting;
    renderTools();
    id('context-note').textContent = noting ? 'Click or tap where the note goes: a face, an edge or a point of the model · Esc stops' : '';
  },
  'notes-resolved': () => {
    notesResolved = !notesResolved;
    setPref('notesResolved', notesResolved);
    if (!notesResolved && noteById(store.state.doc, selectedNote)?.status === 'resolved') selectedNote = null;
    renderBrowser();
    view.dirty();
  },
  colour: () => {
    showToo(selectedPart);
    colouring = true;
    renderColourPanel();
  },
  dimensions: () => {
    // the note on what is chosen says where sizes are changed only while Dimensions is off
    const said = !measureNote && !!selection.length && id('context-note').textContent === selectionNote();
    dimsOn = !dimsOn;
    renderToggles();
    view.dirty();
    if (measureNote) showSelectionNote(measureNote.on, true);
    else if (said) id('context-note').textContent = selectionSaid = selectionNote();
    if (dimsOn)
      toast(
        partById(store.state.doc, selectedPart)
          ? `The numbers that drive ${partById(store.state.doc, selectedPart).name}. Click one to change it.`
          : 'The numbers that drive the model. Click one to change it.'
      );
  },
  measure: () => {
    measureOn = !measureOn;
    setPref('measure', measureOn);
    renderToggles();
    view.dirty();
  },
  'measure-to': () => {
    checkMeasureNote();
    if (measureNote) showSelectionNote(!measureNote.on, true);
  },
  section: () => {
    if (section) setSection(null);
    else {
      const plane = planeForView();
      setSection({ plane, flip: flipFor(plane) });
      toast('The model is cut open. Drag the arrow on the cut, or the slider. Faces inside can be clicked and measured.');
    }
  },
  'section-XY': () => setSection({ plane: 'XY', flip: flipFor('XY') }),
  'section-XZ': () => setSection({ plane: 'XZ', flip: flipFor('XZ') }),
  'section-YZ': () => setSection({ plane: 'YZ', flip: flipFor('YZ') }),
  'section-flip': () => section && setSection({ ...section, flip: !section.flip }),
  'section-off': () => setSection(null),
  'section-dxf': () => section && export2d('dxf', { kind: 'section', section }),
  'section-svg': () => section && export2d('svg', { kind: 'section', section }),
  alone: () => {
    if (!partById(store.state.doc, selectedPart)) return;
    if (openSheet) showSheet(null);
    const keyed = id('browser-actions').contains(document.activeElement);
    setAlone(selectedPart);
    if (alone?.part !== selectedPart) return;
    setTree(false); // on a phone the list lies over the view
    if (keyed) $('#alonebar button').focus({ preventScroll: true }); // its button is another one now
  },
  'alone-off': () => {
    setAlone(null);
    setTree(false);
    view.canvas.focus({ preventScroll: true });
  },
  joints: () => {
    jointsAll = !jointsAll;
    if (!jointsAll && anim && !animCandidates(store.state.doc, false).length) stopAnimation(true);
    else renderJointBar();
    renderToggles();
    view.dirty();
    if (jointsAll) toast('Every joint shows its handle: drag one or press Play to animate.');
  },
  'joint-play': () => {
    if (anim?.playing) pauseAnimation();
    else playAnimation();
  },
  'joint-reset': () => {
    const keyed = id('jointbar').contains(document.activeElement);
    stopAnimation(true);
    if (keyed && id('jointbar').hidden) view.canvas.focus({ preventScroll: true });
    else if (keyed && !id('jointbar').hidden) id('joint-play')?.focus({ preventScroll: true });
  },
  xray: () => {
    setXray(!xray);
    if (xray) toast('See-through. Every edge shows and can be ' + (byFinger ? 'tapped.' : 'clicked; Shift-click a second one for the distance between them.'));
  },
  explode: () => {
    if (explode !== null) setExplode(null);
    else {
      if (openSheet) showSheet(null);
      if (setExplode(DEFAULT_EXPLODE, { fit: true }) !== null) {
        toast('Exploded view. Drag the slider to pull parts apart; nothing in the model or exports changes.');
      }
    }
  },
  'explode-off': () => {
    setExplode(null);
    view.canvas.focus({ preventScroll: true });
  },
  overhangs: () => {
    if (overhang) setOverhang(null);
    else {
      if (openSheet) showSheet(null);
      if (setOverhang({ angle: DEFAULT_OVERHANG_ANGLE, axis: DEFAULT_OVERHANG_AXIS })) {
        hint(
          'Overhang analysis. Downward faces steeper than 45° from vertical are highlighted (build-plate base excluded).',
          'Red: steeper than the limit, facing down.'
        );
      }
    }
  },
  orientations: () => {
    if (!overhang) return;
    setOverhang(overhang, { list: !orientations });
    if (orientations && smallView.matches) id('toast').hidden = true; // it lies where the card is now
  },
  'overhang-off': () => {
    setOverhang(null);
    view.canvas.focus({ preventScroll: true });
  },
  thickness: () => {
    if (thickness) setThickness(null);
    else {
      if (openSheet) showSheet(null);
      if (setThickness({ minMm: DEFAULT_WALL_MM })) {
        hint(
          'Wall thickness analysis. Thin walls are highlighted (amber near limit, crimson critical); ' +
            (byFinger ? 'tap a surface for local mm.' : 'hover over the model for local mm.'),
          `Amber: thin. Red: critical. ${byFinger ? 'Tap' : 'Hover'} for mm.`
        );
      }
    }
  },
  draft: () => {
    if (draftAngle) setDraftAngle(null);
    else {
      if (openSheet) showSheet(null);
      if (setDraftAngle({ minAngle: DEFAULT_DRAFT_ANGLE, axis: DEFAULT_DRAFT_AXIS })) {
        hint(
          `Draft angles for a mould. Green has enough draft, amber is too steep, red is an undercut; ${byFinger ? 'tap a surface' : 'hover over the model'} for degrees.`,
          `${byFinger ? 'Tap' : 'Hover over'} a surface for its degrees.`
        );
      }
    }
  },
  'draft-off': () => {
    setDraftAngle(null);
    view.canvas.focus({ preventScroll: true });
  },
  'thickness-off': () => {
    setThickness(null);
    view.canvas.focus({ preventScroll: true });
  },
  interference: () => {
    if (interference) {
      clearInterferenceState();
      view.canvas.focus({ preventScroll: true });
    } else {
      if (openSheet) showSheet(null);
      runInterferenceCheck();
    }
  },
  'interference-recheck': () => {
    if (interference) runInterferenceCheck();
  },
  printbed: () => {
    if (printbed) setPrintbed(null);
    else {
      if (openSheet) showSheet(null);
      setPrintbed(printbedPref);
    }
  },
  'printbed-off': () => {
    setPrintbed(null);
    view.canvas.focus({ preventScroll: true });
  },
  com: () => {
    if (balance) setBalance(null);
    else if (!setBalance(measureBalance())) toast('Center of mass requires visible solids with volume.');
  },
  'com-off': () => {
    setBalance(null);
    view.canvas.focus({ preventScroll: true });
  },
  'interference-off': () => {
    clearInterferenceState();
    view.canvas.focus({ preventScroll: true });
  },
  clearance: () => {
    if (clearance) {
      clearClearanceState();
      view.canvas.focus({ preventScroll: true });
    } else {
      if (openSheet) showSheet(null);
      runClearanceCheck();
    }
  },
  'clearance-recheck': () => {
    if (clearance) runClearanceCheck();
  },
  'clearance-off': () => {
    clearClearanceState();
    view.canvas.focus({ preventScroll: true });
  },
  holes: () => {
    if (holes) {
      setHoles(null);
      view.canvas.focus({ preventScroll: true });
    } else {
      if (openSheet) showSheet(null);
      setHoles({});
    }
  },
  'holes-focus': () => {
    if (holes) frameHoles();
  },
  'holes-csv': () => {
    if (!holes?.res.holes.length) return;
    if (store.state.busy) return toast('The model is being built. Export the holes when it is ready.');
    download(new Blob(['\uFEFF', holesCSV(holes.res)], { type: 'text/csv;charset=utf-8' }), filename(store.state.doc) + '-holes.csv');
  },
  'holes-off': () => {
    setHoles(null);
    view.canvas.focus({ preventScroll: true });
  },
  xr: () => {
    if (view.xr.active) return view.xr.exit();
    if (editor || draft || mover) return toast('Finish what is open first: the headset shows the model, it does not edit it.');
    view.xr.enter().then(
      () => {
        id('xr').classList.add('active');
        view.redraw();
      },
      (e) => toast('The headset could not be started: ' + e.message)
    );
  },
  box: () => beginFeature('box'),
  cylinder: () => beginFeature('cylinder'),
  sphere: () => beginFeature('sphere'),
  combine: () => beginFeature('combine'),
  'show-all': () => {
    const doc = store.state.doc,
      hidden = hiddenIn(doc);
    if (!hidden.parts.length && !hidden.bodies.length) return;
    const focused = document.activeElement?.matches?.('[data-action="show-all"]'),
      partIds = new Set(hidden.parts.map((p) => p.id)),
      nextParts = partIds.size
        ? doc.parts.map((p) => {
            if (!partIds.has(p.id)) return p;
            const { hidden: _, ...rest } = p;
            return rest;
          })
        : doc.parts,
      nextBodies = hidden.bodies.length ? { ...doc.bodies } : doc.bodies;
    for (const b of hidden.bodies) {
      const { hidden: _, ...rest } = nextBodies[b.id] ?? {};
      if (Object.keys(rest).length) nextBodies[b.id] = rest;
      else delete nextBodies[b.id];
    }
    const stillAside =
      alone &&
      hidden.parts.every((p) => aside(p.id, doc) || seenAnyway(doc).has(p.id)) &&
      hidden.bodies.every((b) => aside(b.part, doc));
    if (!store.commit({ ...doc, parts: nextParts, bodies: nextBodies }, 'Show all hidden')) return;
    if (stillAside) toast(`All hidden ${hiddenNoun(hidden)} will be shown when you go back to the model.`);
    if (focused && !numberEdit)
      ($('[data-twist-all]') ?? $('.group-title [data-action="new-part"]'))?.focus({ preventScroll: true });
  },
  'new-number': () => {
    if (numberEdit?.busy) return;
    if (numberEdit?.creating) {
      id('number-name-input')?.focus();
      return;
    }
    numberCloseAfterPointer = null;
    numberEdit = { creating: true, name: '', newName: '', text: '', initialText: '', description: '', descDirty: false, renaming: false, busy: false };
    renderBrowser();
  },
  'rename-number': () => {
    if (!numberEdit || numberEdit.creating || numberEdit.busy) return;
    numberEdit.renaming = true;
    renderBrowser();
  },
  'save-number': () => {
    if (numberEdit && !numberEdit.busy) applyNumberEdit();
  },
  'cancel-number': () => {
    if (!numberEdit || numberEdit.busy) return;
    closeNumberEdit(numberEdit.creating ? { action: 'new-number' } : numberEdit.name);
  },
  'new-part': () => {
    const made = makePart(store.state.doc, { parent: container() });
    selectedFeature = null;
    selectedPart = made.part.id;
    store.commit(addPart(made.doc, made.part), 'New part');
    toast(`${made.part.name} is empty. Sketch on a plane to give it a shape.`);
  },
  'new-group': () => {
    const made = makePart(store.state.doc, { base: 'Group', group: true, parent: container() });
    selectedFeature = null;
    selectedPart = made.part.id;
    store.commit(addPart(made.doc, made.part), 'New group');
    toast(`${made.part.name} is empty. Drag parts onto it in the list; what you make while it is selected goes into it.`);
  },
  ungroup: () => {
    const g = partById(store.state.doc, selectedPart);
    if (!g?.group) return;
    let next;
    try {
      next = ungroup(store.state.doc, g.id);
    } catch (error) {
      toast(error.message);
      return;
    }
    selectedPart = null;
    store.commit(next, 'Ungroup ' + g.name);
  },
  'move-part': () => startMove(selectedPart ?? homePart()),
  'copy-part': () => duplicatePart(false),
  'link-part': () => duplicatePart(true),
  'unlink-part': async () => {
    const p = partById(store.state.doc, selectedPart);
    if (p?.source) {
      const r = await api.run('unlink_part', { part: p.id });
      toast(r.ok ? `${p.name} is the project's own now: it no longer follows its file.` : r.error);
      return;
    }
    if (!p?.link) return;
    try {
      const u = unlinkPart(store.state.doc, p.id);
      selectedPart = u.id;
      store.commit(u.doc, 'Unlink ' + p.name);
    } catch (e) {
      toast(e.message);
    }
  },
  'rename-part': () => {
    const p = partById(store.state.doc, selectedPart);
    if (p)
      textDialog(
        'Describe ' + (p.group ? 'the group' : 'the part'),
        p.name,
        (name, text) => store.commit(updatePart(store.state.doc, p.id, (x) => withDescription({ ...x, name }, text)), text !== (p.description ?? '') ? 'Describe ' + name : 'Rename part'),
        p.description ?? ''
      );
  },
  'delete-part': () => {
    const d = store.state.doc,
      p = partById(d, selectedPart);
    if (!p) return;
    const under = descendantsOf(d, p.id).length,
      deps = partDependents(d, p.id),
      count = (n, one, many) => `${n} ${n === 1 ? one : many}`,
      hanging = [
        deps.links.length ? count(deps.links.length, 'linked copy', 'linked copies') : '',
        deps.features.length ? count(deps.features.length, 'combine feature', 'combine features') : '',
      ].filter(Boolean);
    showModal(
      'Delete ' + p.name,
      `<p>Delete this part${featuresOf(d, p.id).length ? ' and its history' : ''}${
        under ? `, and the ${count(under, 'part', 'parts')} under it` : ''
      }? You can restore it with Undo.</p>${
        hanging.length
          ? `<p>${hanging.join(' and ')} elsewhere ${
              deps.links.length + deps.features.length === 1 ? 'uses' : 'use'
            } it. They will be reported as lost, or can be deleted too.</p>`
          : ''
      }`,
      cancelButton +
        (hanging.length
          ? '<button data-modal="all" title="Delete this part and what depends on it">Delete dependents</button>'
          : '') +
        '<button class="primary" data-modal="delete" title="Delete this part and what is under it">Delete</button>',
      (a) => {
        if (a !== 'cancel') {
          let next = removePart(d, p.id);
          if (a === 'all') {
            for (const l of deps.links) next = removePart(next, l);
            for (const f of deps.features) next = removeFeature(next, f);
          }
          selectedPart = null;
          selectedFeature = null;
          store.commit(next, 'Delete ' + p.name);
        }
        closeModal();
      }
    );
  },
  upright: () => mover && upright(),
  update: () => {
    if (editor || draft || mover) toast('Finish or cancel what is open first: reloading would lose it.');
    else reloadApp();
  },
  'cancel-move': () => endMove(false),
  'apply-move': () => endMove(true),
  sketch: startSketch,
  extrude: () => beginFeature('extrude'),
  hole: () => beginFeature('hole'),
  fillet: () => beginFeature('fillet'),
  chamfer: () => beginFeature('chamfer'),
  select: () => editor?.setTool('select'),
  line: () => editor?.setTool('line'),
  rectangle: () => editor?.setTool('rectangle'),
  circle: () => editor?.setTool('circle'),
  arc: () => editor?.setTool('arc'),
  point: () => editor?.setTool('point'),
  dimension: () => editor?.dimension(),
  construction: () => editor?.toggleConstruction(),
  finish: () => finishSketch(),
  'delete-sketch': () => editor?.delete(),
  'discard-sketch': () => finishSketch(true),
  undo: () => {
    if (draft) endFeature();
    else if (mover) endMove(false);
    else if (editor) editor.undo();
    else store.undo();
  },
  'undo-agent': () => {
    if (editor || draft || mover || jointDrag || agentBusy || store.state.busy) return;
    const focused = document.activeElement === id('undo-agent') && id('undo-agent').matches(':focus-visible');
    rolled = false;
    store.undoBatch();
    if (focused && id('undo-agent').hidden) id('redo').focus();
  },
  redo: () => (editor ? editor.redo() : !draft && !mover && store.redo()),
  'rename-project': () =>
    textDialog(
      'Describe the project',
      store.state.doc.meta.name,
      (name, text) =>
        store.commit({ ...store.state.doc, meta: withDescription({ ...store.state.doc.meta, name }, text) }, text !== (store.state.doc.meta.description ?? '') ? 'Describe the project' : 'Rename project'),
      store.state.doc.meta.description ?? ''
    ),
  new: () => {
    if (editor || draft || mover) {
      toast('Finish or cancel the current edit first.');
      return;
    }
    const empty = () => {
      store.open(createDocument());
      selectedFeature = null;
      selectedPart = null;
      selection = [];
      view.select([]);
      view.standard('home');
      view.fit();
    };
    if (asItCame()) return empty(); // nothing of the person's is in the example: there is nothing to ask about
    showModal(
      'New project',
      '<p>Your current project is saved in this browser. Starting a new one replaces that autosave. Download a copy to keep it.</p><p>The example is the engine a first visit opens with: an agent made it, and it is there to look at, turn and change.</p>',
      cancelButton +
        '<button data-modal="save" title="Download this project, then start a new one">Save & new</button><button data-modal="example" title="Open the example in place of this project: an engine an agent made">The example</button><button class="primary" data-modal="new" title="Start a blank project">New project</button>',
      (a) => {
        if (a === 'cancel') {
          closeModal();
          return;
        }
        if (a === 'example') {
          closeModal();
          openExample();
          return;
        }
        if (a === 'save')
          download(projectBlob(store.state.doc), filename(store.state.doc) + '.corecad');
        empty();
        closeModal();
      },
      true // room for its four buttons in a row
    );
  },
  save: () => {
    if (editor || draft) {
      toast('Finish the current edit to include it in the saved project.');
      return;
    }
    download(projectBlob(store.state.doc), filename(store.state.doc) + '.corecad');
    toast('Project downloaded.');
  },
  open: () => id('file-input').click(),
  import: () => id('import-input').click(),
  shared: () => shareDialog?.open(),
  'update-import': async () => {
    const g = importOf(store.state.doc, selectedPart);
    if (!g) return;
    const r = await api.run('update_import', { part: g.id });
    toast(r.ok ? r.result.note ?? `${g.name} now shows version ${r.result.version} of its file (${r.result.kept} parts kept, ${r.result.added} new, ${r.result.removed} gone).` : r.error);
  },
  properties: () => openPropertiesModal(),
  'export-2d-dxf': () => export2d('dxf'),
  'export-2d-svg': () => export2d('svg'),
  'export-part': () => actions['export-menu'](true),
  'export-menu': (onlySelected = false) => {
    const d = store.state.doc,
      drawing = openSheet ? drawingById(d, openSheet) : null,
      p = partById(d, selectedPart),
      aloneName = alone ? partById(d, alone.part)?.name ?? 'one part' : null,
      page = drawing ? Math.min(Math.max(1, sheetPage), sheetsOf(drawing)) : null,
      sheetLabel = drawing ? `${drawing.name}${sheetsOf(drawing) > 1 ? `, sheet ${page}` : ''}` : null,
      drawingFiles = drawing ? `<div class="export-2d export-drawing">
        <div class="export-2d-head">Workshop drawing · ${esc(sheetLabel)}</div>
        <p class="export-2d-status">PDF saves all sheets. SVG and DXF save this sheet at paper size.</p>
        <div class="export-2d-actions">
          <button data-modal="sheet-pdf" title="All sheets as PDF for printing at 100%">PDF</button>
          <button data-modal="sheet-svg" title="This sheet as SVG with a white background">SVG</button>
          <button data-modal="sheet-dxf" title="This sheet as ASCII DXF R12 with separate layers for lines, dimensions and frame">DXF</button>
        </div></div>` : '',
      t2d = export2dTarget(),
      can2d = t2d.kind !== 'none',
      dxfTip = can2d
        ? `Export ${t2d.label} as 1:1 mm ASCII DXF R12 (OUTER and HOLES layers)`
        : t2d.reason,
      svgTip = can2d
        ? `Export ${t2d.label} as 1:1 mm SVG (hairline strokes, no background)`
        : t2d.reason,
      section2d =
        `<div class="export-2d">` +
        `<div class="export-2d-head">2D laser &amp; CNC (1:1 mm)</div>` +
        `<p id="export-2d-status" class="export-2d-status${can2d ? '' : ' export-2d-hint'}">${
          can2d
            ? `<b>${esc(t2d.label)}</b> — outer outline and inner holes in true millimetres (DXF R12 on OUTER &amp; HOLES layers, or hairline SVG).`
            : esc(t2d.reason)
        }</p>` +
        `<div class="export-2d-actions">` +
        `<button data-modal="dxf"${can2d ? '' : ' disabled'} title="${esc(dxfTip)}">2D DXF</button>` +
        `<button data-modal="svg"${can2d ? '' : ' disabled'} title="${esc(svgTip)}">2D SVG</button>` +
        `</div></div>`;
    // Each format's button stands with what is said of it: the STL button was in a row at the foot, far from the
    // words about STL (t1515). And the files' name is asked for here: it is the project's, so naming it here renames
    // the project (one name, one step for Undo). A phone has the project's name nowhere else on screen.
    const format = (key, cls, tip, words) => `<div class="export-format"><button${cls ? ` class="${cls}"` : ''} data-modal="${key}"${key === '3mf' && byFinger ? ' data-first' : ''} title="${tip}">${key.toUpperCase()}</button><p>${words}</p></div>`,
      naming = !(editor || draft || mover), // renaming is a change to the project: not in the middle of another
      nameField = naming
        ? `<label class="field export-name"><span>Project name, which names the files</span><input id="export-name" maxlength="120" autocomplete="off" spellcheck="false" value="${esc(d.meta.name)}" title="The files are named after the project. A name typed here renames the project: Undo takes it back."></label>`
        : `<p>The files are named after the project: <b>${esc(d.meta.name)}</b>.</p>`;
    showModal(
      'Export',
      drawingFiles + nameField + '<p class="export-how">Choose a format to save the file:</p><div class="export-formats">' +
        format('3mf', 'primary', 'For slicers: every part an object of its own, with its name and colours', 'For printing: every part is an object of its own, with its name and colours. Bambu Studio, OrcaSlicer, PrusaSlicer and Cura open it.') +
        format('stl', '', 'A binary STL mesh; with several parts, one for each in a .zip', 'A plain triangle mesh, for any slicer. Several parts come as a .zip with one STL for each.') +
        format('step', '', 'Exact solids as STEP, named and coloured', 'Exact solids, named and coloured, for other CAD programs.') +
        format('glb', '', 'Binary glTF 2.0 with named parts and painted faces, in metres with Y up', 'Names, colours and painted faces for Blender and 3D viewers.') +
        format(
          'png',
          '',
          sheetLabel ? `Save ${esc(sheetLabel)} as a PNG image` : 'Save the current 3D view as a PNG image (camera, theme, Section, X-ray, Show alone and Dimensions)',
          sheetLabel
            ? `The whole sheet of the open drawing (${esc(sheetLabel)}) as an image.`
            : `The current 3D view${aloneName ? ` (${esc(aloneName)} alone)` : ''} as an image, as it stands on screen.`
        ) +
        '</div><p>Hidden parts are left out of 3MF, GLB, STL and STEP.' +
        (aloneName ? ` That only ${esc(aloneName)} is shown now leaves nothing out of them.` : '') +
        '</p>' +
        (editor || draft || mover ? '' : `<div class="export-bom">
          <button data-modal="bom" title="Inspect visible parts, assign materials and download CSV">Parts list / BOM</button>
          <span>Visible parts, dimensions and mass · CSV</span>
        </div>`) + section2d,
      cancelButton,
      (a) => {
        // Only a name changed here renames the project. Left as it stood it is not written: the dialog would put the
        // name it opened with back over one an agent has given since (t1515).
        const field = id('export-name'),
          name = field?.value.trim(),
          doc = store.state.doc;
        if (a !== 'cancel' && name && field.value !== field.defaultValue && name !== doc.meta.name) store.commit({ ...doc, meta: { ...doc.meta, name } }, 'Rename project');
        if (a === 'bom') return openBom();
        const only = id('export-only')?.checked ? id('export-only').value : null;
        closeModal();
        if (drawing && a.startsWith('sheet-')) return exportDrawing(a.slice(6), drawing.id, page);
        if (a !== 'cancel') exportFile(a, only);
      },
      true
    );
    // One part only, when one is selected: asked for here, or beforehand with the part's own Export button.
    if (p && !editor) {
      $('#modal-root .export-bom, #modal-root .export-2d:not(.export-drawing)').insertAdjacentHTML(
        'beforebegin',
        check(
          'export-only',
          `Only the selected part: ${p.name} (3MF, GLB, STL, STEP)`,
          onlySelected,
          'Export this part and what stands under it as 3MF, GLB, STL or STEP. PNG always saves the current view.'
        )
      );
      id('export-only').value = p.id;
    }
  },
  fit: () => {
    if (editor) return view.fitSketch(editor.box());
    fitModel();
  },
  projection: () => {
    view.toggleProjection();
  },
  'edit-feature': editFeature,
  'rename-feature': () => {
    const f = featureById(store.state.doc, selectedFeature);
    if (f)
      textDialog(
        'Describe ' + f.name,
        f.name,
        (name, text) => store.commit(updateFeature(store.state.doc, f.id, (x) => withDescription({ ...x, name }, text)), text !== (f.description ?? '') ? 'Describe ' + name : 'Rename feature'),
        f.description ?? ''
      );
  },
  replane: () => {
    const f = featureById(store.state.doc, selectedFeature);
    if (!f || f.type !== 'sketch') return;
    replaneId = f.id;
    store.preview(store.state.doc, { roll: rollTo(store.state.doc, f.id, false) });
    id('panel').hidden = false;
    id('panel').innerHTML =
      head('Redefine sketch plane') +
      '<div class="panel-body"><p>Choose an origin plane or click a flat face from earlier history. Sketch coordinates and constraints are preserved.</p>' +
      ['XY', 'XZ', 'YZ']
        .map(
          (p) =>
            `<button class="tree-row" data-plane="${p}" title="Move this sketch to the ${p} plane">▱ &nbsp; ${p} plane</button>`
        )
        .join('') +
      '</div><div class="panel-actions"><button data-action="close-panel" title="Keep the existing sketch plane">Cancel</button></div>';
  },
  suppress: () => {
    const f = featureById(store.state.doc, selectedFeature);
    if (f)
      store.commit(
        updateFeature(store.state.doc, f.id, { suppressed: !f.suppressed }),
        f.suppressed ? 'Enable feature' : 'Suppress feature'
      );
  },
  'delete-feature': () => {
    const f = featureById(store.state.doc, selectedFeature);
    if (!f) return;
    const deps = dependents(store.state.doc, f.id);
    showModal(
      'Delete ' + f.name,
      `<p>${
        deps.length
          ? `${deps.length} later feature(s) refer to this feature. Deleting it will leave those references lost. You can delete dependents too, or restore everything with Undo.`
          : 'Delete this feature? You can restore it with Undo.'
      }</p>`,
      cancelButton +
        (deps.length
          ? '<button data-modal="all" title="Delete this feature and every dependent feature">Delete dependents</button>'
          : '') +
        '<button class="primary" data-modal="delete" title="Delete only this feature">Delete</button>',
      (a) => {
        if (a !== 'cancel') {
          let doc = store.state.doc;
          for (const fid of [f.id, ...(a === 'all' ? deps : [])]) doc = removeFeature(doc, fid);
          selectedFeature = null;
          store.commit(doc, 'Delete ' + f.name);
        }
        closeModal();
      }
    );
  },
  rollback: () => {
    if (featureById(store.state.doc, selectedFeature)) {
      rolled = true;
      store.preview(store.state.doc, { roll: rollTo(store.state.doc, selectedFeature, true) });
    }
  },
  'end-history': () => {
    rolled = false;
    store.cancelPreview();
  },
  'cancel-feature': () => endFeature(false),
  'apply-feature': () => endFeature(true),
  'clear-edges': () => {
    if (draft) {
      draft.feature.edges = [];
      draft.paramError = '';
      refreshFeatureLists();
      schedulePreview();
    }
  },
  'close-panel': () => {
    id('panel').hidden = true;
    colouring = false;
    if (replaneId) {
      replaneId = null;
      store.cancelPreview();
    }
  },
  stop: () => store.kernel.stop(),
  retry: () => {
    store.clearError();
    store.kernel.retry();
  },
  planes: () => {
    showPlanes = !showPlanes;
    view.planes(showPlanes);
    $('.eye[data-action="planes"]')?.setAttribute('aria-pressed', String(showPlanes));
  },
  theme: () => void toggleTheme(),
  help: () =>
    showModal(
      'Your parametric workshop',
      '<p><b>CoreCAD works best with an agent.</b> <b>Connect</b> (in the bar above) lets an AI agent (Claude, ChatGPT, Cursor, Codex and others that speak MCP) work in this tab: you describe the part, it builds it here, and you watch, point at things (&ldquo;this&rdquo;), measure and undo. Everything can also be done by hand:</p>' +
        '<p>Sketch on a plane, add constraints and dimensions, finish the sketch, then extrude a closed area. Select a flat face for another sketch or a quick hole. Select edges for fillets and chamfers.</p>' +
        `<p id="xr-help"${noHeadset ? '' : ' hidden'}><b>Headset view</b> is unavailable here. Open CoreCAD in a headset browser with WebXR support.</p>` +
        '<table>' +
        [
          ['S / E / H', 'Sketch / Extrude / Hole'],
          ['F / Shift+F', 'Fillet / Chamfer'],
          ['B / M', 'Box as a new part / Move the selected part'],
          ['D', 'Dimensions: the numbers that drive the model, to click and change'],
          ['N', 'Note: mark a part, a face, an edge or a point and write on it; an agent reads it'],
          ['L / R / C / A / P', 'Line / Rectangle / Circle / Arc / Point'],
          ['D / X', 'Dimension / Construction'],
          ['Shift-click', 'Add or remove a selection'],
          ['H / V in sketch', 'Horizontal / Vertical constraint'],
          ['Delete', 'Delete selected sketch items'],
          ['Ctrl+Enter', 'Finish sketch'],
          ['Ctrl+Z / Ctrl+Y', 'Undo / Redo'],
          ['Ctrl+S / Ctrl+O', 'Save / Open'],
          ['F6 / Home', 'Fit / Isometric view'],
          ['Right drag', 'Orbit (pan in sketch)'],
          ['View cube', 'Click a side, an edge or a corner to look from there; drag it to orbit'],
          ['Middle / Shift-right drag', 'Pan'],
          ['Scroll', 'Zoom at cursor'],
          ['Esc', 'Cancel tool or dialog'],
        ]
          .map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`)
          .join('') +
        '</table><p>Number fields accept arithmetic, decimals with a dot or comma, and a trailing mm. A dimension or a size of a feature also takes a formula of the project&#39;s named numbers (NUMBERS, above the parts), and then follows them. Blue geometry can move; green geometry is constrained. Dimensions in parentheses are measurements. Double-click history entries to edit them.</p><p>A project is made of parts. Each part has its own history and its own place: select one in the list or in the view, and Move places it (arrows to move it, rings to turn it), Copy and Linked copy repeat it, Combine joins another part to it or cuts one out of it. Show alone leaves only that part in the view; Back to model brings back what was shown. Box, Cylinder and Sphere start a part without a sketch. A Group is a container: it has a place but no shape, and moves, turns, hides and colours the parts in it; drag parts onto it in the list.</p><p>Rest the mouse on a face or an edge to see how big it is; click one and Shift-click another for the distance or the angle between them. Dimensions (D) shows the numbers that drive the selected part where they are: click one, type, Enter.</p>',
      '<button class="primary" data-modal="close" title="Close help">Got it</button>',
      closeModal,
      true
    ),
};
function openBom() {
  showModal(
    'Parts list / BOM',
    '<div id="bom"></div>',
    '<button data-modal="close" title="Close · Esc">Close</button>' +
      '<button class="primary" data-modal="csv" title="Download the visible parts, material subtotals and total">Download CSV</button>',
    (action) => {
      if (action === 'cancel' || action === 'close') return closeModal();
      if (!modal.bom || store.state.busy || store.state.error) return;
      if (action === 'materials') {
        modal.editMaterials = !modal.editMaterials;
        refreshBom();
      } else if (action === 'csv') {
        const csv = new Blob(['\uFEFF', bomCSV(modal.bom)], { type: 'text/csv;charset=utf-8' });
        download(csv, filename(store.state.doc) + '-bom.csv');
      } else if (action.startsWith('pick-')) {
        const pid = action.slice(5);
        if (!partById(store.state.doc, pid)) return;
        for (const ancestor of ancestorsOf(store.state.doc, pid)) collapsed.delete(ancestor);
        modal.opener = view.canvas;
        closeModal();
        if (openSheet) showSheet(null);
        if (narrow.matches) setTree(false);
        choosePart(pid);
        const bodies = view.pickBodies.filter((b) => b.part === pid);
        if (section && cutAway(halfSpace(section), bodies)) setSection(null);
        view.fit(bodies.map((b) => bodyBox(b.matrix, b)));
        $(`.part-row[data-part="${pid}"]`)?.scrollIntoView({ block: 'nearest' });
      }
    },
    'bom-dialog'
  );
  const box = id('bom');
  // The select sits in an otherwise clickable row. Enter belongs to the select, too.
  box.onclick = (e) => { if (e.target.closest('select')) e.stopPropagation(); };
  box.onkeydown = (e) => { if (e.key === 'Enter' && e.target.matches('select')) e.stopPropagation(); };
  box.onchange = (e) => {
    const p = partById(store.state.doc, e.target.dataset.material);
    if (!p || lockedImport(store.state.doc, p.id) || rolled) return;
    store.commit(setPartMaterial(store.state.doc, p, e.target.value || null), 'Set material for ' + p.name);
  };
  modal.editMaterials = false;
  refreshBom();
}

function refreshBom() {
  const { doc, busy, error } = store.state, box = id('bom');
  const csv = $('#modal-root [data-modal="csv"]');
  csv.disabled = true;
  if (busy && modal.bom) return; // keep the focused control while the project rebuilds
  modal.bom = getBom();
  const editable = new Map();
  for (const row of modal.bom.parts) {
    const p = partById(doc, row.part);
    if (!rolled && p && !p.link && !lockedImport(doc, p.id)) editable.set(row.part, p);
  }
  csv.disabled = busy || !!error || !modal.bom.parts.length;
  const next = busy ? '<p role="status">Building the model…</p>' :
    error ? '<p role="alert">Geometry unavailable. Retry the build to see the parts list.</p>' :
    bomTable(modal.bom, { editing: modal.editMaterials, editable, fallback: currentMaterial(), selected: selectedPart });
  if (modal.summaryHTML === next) return;
  const focused = box.contains(document.activeElement) && document.activeElement.id;
  modal.summaryHTML = next;
  box.innerHTML = next;
  if (focused) (id(focused) ?? $('#modal-root [data-modal="close"]')).focus({ preventScroll: true });
}

function propertiesSummaryHTML() {
  const d = anim ? store.state.doc : viewDoc(),
    bodies = store.state.build?.bodies ?? [],
    solids = printedScene(),
    summary = sceneProperties(d, solids, materialPref),
    mat = summary.material,
    hidden = hiddenIn(d, bodies),
    aloneName = alone ? partById(d, alone.part)?.name ?? 'one part' : null,
    note = aloneName
      ? `Showing visible solids for <b>${esc(aloneName)}</b> alone.`
      : hidden.parts.length || hidden.bodies.length
      ? 'Calculated from visible solids (hidden parts excluded).'
      : '';
  const noteHtml = note ? `<p class="props-note">${note}</p>` : '';
  if (!summary.bodyCount) {
    return `${noteHtml}<p class="props-empty">No visible solids in the model yet. Create or unhide a part to see volume, surface area and estimated mass.</p>`;
  }
  const counts =
    summary.partCount > 1
      ? `${summary.bodyCount} ${summary.bodyCount === 1 ? 'body' : 'bodies'} · ${summary.partCount} parts`
      : `${summary.bodyCount} ${summary.bodyCount === 1 ? 'body' : 'bodies'}`;
  const cards = `<div class="props-grid">
    <div class="props-card">
      <span class="props-label">Volume</span>
      <strong class="props-value" data-prop="volume-cm3">${esc(formatVolumeCm3(summary.volumeMm3))}</strong>
      <span class="props-sub" data-prop="volume-mm3">${esc(formatVolumeMm3(summary.volumeMm3))}</span>
    </div>
    <div class="props-card">
      <span class="props-label">Surface area</span>
      <strong class="props-value" data-prop="area-cm2">${esc(formatAreaCm2(summary.areaMm2))}</strong>
      <span class="props-sub" data-prop="area-mm2">${esc(formatAreaMm2(summary.areaMm2))}</span>
    </div>
    <div class="props-card">
      <span class="props-label">Estimated mass</span>
      <strong class="props-value" data-prop="mass">${esc(formatMass(summary.massG))}</strong>
      <span class="props-sub" data-prop="mass-note">100% infill · ${esc(materialLabel(mat))}</span>
    </div>
    <div class="props-card">
      <span class="props-label">Bounding box</span>
      <strong class="props-value props-box" data-prop="bbox">${esc(formatBox(summary.bbox?.size))}</strong>
      <span class="props-sub" data-prop="counts">${esc(counts)}</span>
    </div>
    <div class="props-card props-center">
      <span class="props-label">Center of mass</span>
      <strong class="props-value props-box" data-prop="center-of-mass">${esc(formatCenter(summary.center))}</strong>
    </div>
  </div>`;
  if (summary.partCount <= 1) return noteHtml + cards;
  const hasPartHierarchy = summary.rows.some((r) => !r.group && r.hasChildren);
  const rowsHtml = summary.rows
    .map((r) => {
      const sel = !selectedFeature && selectedPart === r.id,
        cls = `${r.group ? 'props-group-row' : ''}${sel ? ' props-selected' : ''}`.trim(),
        tip = r.group
          ? `Select group ${r.name} in the project tree (subtotal of visible parts inside)`
          : r.hasChildren
          ? `Select ${r.name} in the project tree (own solids only; child parts listed below)`
          : `Select ${r.name} in the project tree`,
        dot = r.color ? `<span class="props-dot" style="background:${esc(r.color)}"></span>` : '',
        badge = r.group ? '<span class="props-group-tag">group</span>' : '';
      return `<tr${cls ? ` class="${cls}"` : ''} data-prop-part="${esc(r.id)}">
        <td style="--depth:${r.depth}"><button type="button" class="props-part-btn" data-modal="pick-${esc(r.id)}" title="${esc(tip)}">${dot}<span class="props-part-name">${esc(r.name)}</span>${badge}</button></td>
        <td class="props-num">${esc(formatVolumeCm3(r.volumeMm3))}</td>
        <td class="props-num">${esc(formatAreaCm2(r.areaMm2))}</td>
        <td class="props-num">${esc(formatMass(r.massG))}</td>
      </tr>`;
    })
    .join('');
  return `${noteHtml}${cards}<div class="props-subhead"><span>BY PART</span><span>${summary.partCount} parts${hasPartHierarchy ? ' · own solids' : ''}</span></div>
  <div class="props-table-wrap"><table class="props-table">
    <thead><tr><th>Part</th><th class="props-num">Volume</th><th class="props-num">Area</th><th class="props-num">Mass</th></tr></thead>
    <tbody>${rowsHtml}</tbody>
  </table></div>`;
}
function refreshPropertiesModal() {
  const box = id('prop-summary');
  if (!box || !modal?.properties) return;
  const next = propertiesSummaryHTML();
  if (next === modal.summaryHTML) return;
  const focused = box.contains(document.activeElement) ? document.activeElement.dataset.modal : null;
  modal.summaryHTML = next;
  box.innerHTML = next;
  if (focused) box.querySelector(`[data-modal="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
}
function openPropertiesModal() {
  if (editor) return;
  const options = [
    ...MATERIALS.map((m) => [m.id, `${m.name} — ${m.density.toFixed(2)} g/cm³`]),
    ['custom', 'Custom density…'],
  ];
  const isCustom = materialPref.id === 'custom',
    initialSummary = propertiesSummaryHTML();
  showModal(
    'Properties & mass',
    `<div class="props-material">
      ${selectField('prop-material', 'Default material', options, materialPref.id, 'Used for parts without a material in Parts list / BOM (100% infill)')}
      <div id="prop-density-wrap" class="props-density"${isCustom ? '' : ' hidden'}>
        ${field('prop-density', 'Density', formatDensity(materialPref.custom), 'Custom solid density in g/cm³', 'g/cm³')}
        <span id="prop-density-error" class="props-error" role="alert" hidden></span>
      </div>
    </div>
    <div id="prop-summary">${initialSummary}</div>`,
    '<button class="primary" data-modal="close" title="Close · Esc">Close</button>',
    (action) => {
      if (action.startsWith('pick-')) {
        const pid = action.slice(5);
        if (editor || draft || mover) {
          toast('Finish or cancel the current edit first.');
          return;
        }
        const d = store.state.doc;
        if (!partById(d, pid)) return closeModal();
        for (const anc of ancestorsOf(d, pid)) collapsed.delete(anc);
        modal.opener = null;
        closeModal();
        choosePart(pid);
        if (narrow.matches) setTree(true);
        queueMicrotask(() => {
          const row = $(`.part-row[data-part="${CSS.escape(pid)}"]`);
          row?.scrollIntoView({ block: 'nearest' });
          row?.focus?.({ preventScroll: true });
        });
        return;
      }
      closeModal();
    },
    true
  );
  modal.properties = true;
  modal.summaryHTML = initialSummary;
  const sel = id('prop-material'),
    wrap = id('prop-density-wrap'),
    input = id('prop-density'),
    err = id('prop-density-error');
  if (!isCustom && input) input.disabled = true;
  const syncCustom = (commitFormat = false) => {
    const v = parseDensity(input.value);
    if (v === null) {
      err.textContent = `Enter a density between ${MIN_DENSITY} and ${MAX_DENSITY} g/cm³ (e.g. 1.24).`;
      err.hidden = false;
      return;
    }
    err.hidden = true;
    err.textContent = '';
    if (commitFormat) input.value = formatDensity(v);
    setMaterialPref({ id: 'custom', custom: v });
  };
  sel?.addEventListener('change', () => {
    const nextId = sel.value;
    if (nextId === 'custom') {
      wrap.hidden = false;
      input.disabled = false;
      input.value = formatDensity(materialPref.custom);
      err.hidden = true;
      setMaterialPref({ id: 'custom', custom: materialPref.custom });
      input.focus();
      input.select();
    } else {
      wrap.hidden = true;
      input.disabled = true;
      err.hidden = true;
      setMaterialPref({ id: nextId, custom: materialPref.custom });
    }
  });
  input?.addEventListener('input', () => syncCustom(false));
  input?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      e.stopPropagation();
      syncCustom(true);
    }
  });
}
let lastAgentClick = -Infinity;
document.addEventListener('click', (e) => {
  const target = e.target.closest(
    '[data-action],[data-plane],[data-view],[data-feature],[data-cid],[data-constraint],[data-modal],[data-region],[data-remove-edge],[data-visible],[data-body],[data-part-eye],[data-part-colour],[data-colour],[data-twist],[data-twist-all],[data-turn],[data-part],[data-drawing],[data-number],[data-note]'
  );
  if (!target || target.disabled) return;
  const d = target.dataset;
  if (d.modal) {
    modal?.handler(d.modal);
    return;
  }
  if (modal) return;
  if (d.turn !== undefined) {
    if (mover) {
      const angle = parseNumber(id('move-angle').value);
      if (angle === null) toast('Enter the angle to turn by, in degrees.');
      else turnBy(Number(d.turn), angle);
    }
    return;
  }
  const busy = editor || draft || mover;
  if (d.colour !== undefined) {
    if (!busy) applyColour(d.colour);
    return;
  }
  if (d.partColour) {
    if (busy) toast('Finish or cancel the current edit first.');
    else {
      selectPart(d.partColour);
      actions.colour();
    }
    return;
  }
  if (d.partEye) {
    if (busy) toast('Finish or cancel the current edit first.');
    else {
      store.commit(
        updatePart(store.state.doc, d.partEye, (p) => {
          const { hidden, ...rest } = p;
          return hidden ? rest : { ...rest, hidden: true };
        }),
        'Part visibility'
      );
      // while a part is alone the eyes say what comes back, and nothing is seen to happen
      const p = partById(store.state.doc, d.partEye);
      if (p && (aside(p.id) || seenAnyway(store.state.doc).has(p.id))) toast(`${p.name} will be ${p.hidden ? 'hidden' : 'shown'} when you go back to the model.`);
    }
    return;
  }
  if (d.drawing) {
    showSheet(openSheet === d.drawing ? null : d.drawing);
    return;
  }
  if (d.note) {
    if (busy) return toast('Finish or cancel the current edit first.');
    if (openSheet) showSheet(null);
    lookAtNote(d.note);
    if (document.body.classList.contains('tree-open')) setTree(false); // on a phone the list lies over the view
    openNote(d.note);
    if (modal?.note) modal.opener = target;
    return;
  }
  if (d.number !== undefined) {
    if ((!numberEdit?.creating && numberEdit?.name === d.number) || numberEdit?.busy) return;
    const n = numberByName(store.state.doc, d.number);
    if (!n) return;
    const initialText = typeof n.value === 'string' ? n.value : fmt(n.value, 6);
    numberCloseAfterPointer = null;
    numberEdit = {
      name: n.name,
      newName: n.name,
      text: initialText,
      initialText,
      description: n.description ?? '',
      descDirty: false,
      renaming: false,
      busy: false,
    };
    renderBrowser();
    return;
  }
  if (d.twist) {
    if (!collapsed.delete(d.twist)) collapsed.add(d.twist);
    renderBrowser();
    return;
  }
  if (d.twistAll !== undefined) {
    const folds = foldable(store.state.doc),
      focused = document.activeElement === target,
      fold = folds.some((p) => !collapsed.has(p.id));
    if (fold) for (const p of folds) collapsed.add(p.id);
    else collapsed.clear();
    renderBrowser();
    if (fold && !numberEdit) {
      // The actions of a selected part take room under the list: scroll no more than shows the last part.
      const box = id('browser-content'),
        title = $('[data-twist-all]').closest('.group-title'),
        edge = box.getBoundingClientRect(),
        over = title.nextElementSibling.getBoundingClientRect().bottom - edge.bottom;
      if (over > 0) box.scrollTop += Math.min(Math.ceil(over), title.getBoundingClientRect().top - edge.top);
    }
    if (focused) $('[data-twist-all]')?.focus({ preventScroll: true });
    return;
  }
  if (d.part) {
    if (busy) return;
    choosePart(d.part);
    return;
  }
  if (d.action) {
    if (
      mover &&
      !['apply-move', 'cancel-move', 'cancel-number', 'upright', 'fit', 'projection', 'planes', 'help', 'theme', 'undo', 'connect', 'dimensions', 'measure', 'xray', 'alone-off', 'thickness', 'thickness-off', 'draft', 'draft-off', 'interference-off', 'clearance-off', 'holes', 'holes-focus', 'holes-csv', 'holes-off', 'printbed', 'printbed-off', 'com', 'com-off'].includes(d.action) &&
      !d.action.startsWith('section')
    ) {
      toast('Apply or cancel the move first.');
      return;
    }
    if (
      (editor || draft) &&
      [
        'rename-feature',
        'suppress',
        'rollback',
        'delete-feature',
        'edit-feature',
        'rename-project',
        'replane',
        'show-all',
        'new-number',
        'new-part',
        'move-part',
        'copy-part',
        'link-part',
        'unlink-part',
        'rename-part',
        'delete-part',
        'export-part',
        'alone',
        'colour',
        'new-group',
        'ungroup',
      ].includes(d.action)
    ) {
      toast('Finish or cancel the current edit first.');
      return;
    }
    if (replaneId && !['close-panel', 'fit', 'projection', 'planes', 'theme', 'alone-off'].includes(d.action)) {
      toast('Choose a new sketch plane or cancel the plane change first.');
      return;
    }
    if (['suppress', 'rollback', 'delete-feature'].includes(d.action)) showToo(featureById(store.state.doc, selectedFeature)?.part);
    // On a small model the next batch can be ready before a double-click
    // lands. Touch browsers may report both taps as single clicks.
    const batchClick = d.action === 'undo-agent' && e.detail;
    if (batchClick && (e.detail > 1 || e.timeStamp - lastAgentClick < 400)) return;
    actions[d.action]?.();
    if (batchClick && !target.hidden) lastAgentClick = e.timeStamp;
    return;
  }
  if (d.plane) {
    if (replaneId) changePlane({ kind: 'base', base: d.plane });
    else enterSketch({ kind: 'base', base: d.plane });
    return;
  }
  if (d.view) {
    if (editor) {
      toast('Finish the sketch to change to a model view.');
      return;
    }
    view.standard(d.view);
    return;
  }
  if (d.feature) {
    if (editor || draft || mover) return;
    selectedFeature = d.feature;
    numbersFor = d.feature;
    selectedPart = featureById(store.state.doc, d.feature)?.part ?? selectedPart;
    selection = [];
    pointed = null;
    view.hover(null);
    view.select([]);
    refreshScene();
    renderBrowser();
    view.dirty();
    const r = store.state.build?.features.find((f) => f.id === d.feature),
      kind = featureById(store.state.doc, d.feature)?.type;
    id('context-note').textContent =
      r?.message ?? (DIALOGS.includes(kind) || kind === 'sketch' ? 'Double-click this feature to edit its parameters.' : 'Its numbers are on the model: click one to change it.');
    return;
  }
  if (d.cid) {
    editor?.select(d.cid, e.shiftKey);
    return;
  }
  if (d.constraint) {
    editor?.constrain(d.constraint);
    return;
  }
  if (d.region) {
    const rs = findRegions(featureById(draft.base, draft.feature.sketch));
    toggleRegion(rs[Number(d.region)]);
    return;
  }
  if (d.removeEdge) {
    draft.feature.edges = draft.feature.edges.filter((ref) => ref.k !== d.removeEdge);
    draft.paramError = '';
    refreshFeatureLists();
    schedulePreview();
    return;
  }
  if (d.visible) {
    store.commit(
      setBodyProps(store.state.doc, d.visible, {
        hidden: !store.state.doc.bodies[d.visible]?.hidden,
      }),
      'Body visibility'
    );
    return;
  }
  if (d.body)
    textDialog('Rename body', store.state.doc.bodies[d.body]?.name ?? 'Body', (name) =>
      store.commit(setBodyProps(store.state.doc, d.body, { name }), 'Rename body')
    );
});
document.addEventListener('dblclick', (e) => {
  const f = e.target.closest('[data-feature]'),
    c = e.target.closest('[data-cid]'),
    part = e.target.closest('[data-part-eye],[data-twist]') ? null : e.target.closest('[data-part]');
  if (f && !editor && !draft && !mover) {
    selectedFeature = f.dataset.feature;
    editFeature();
  }
  if (part && !editor && !draft && !mover) startMove(part.dataset.part);
  if (c && editor) {
    const con = editor.feature.constraints.find((x) => x.id === c.dataset.cid);
    if (DIMENSIONS.includes(con.type)) dimensionDialog(con);
  }
});
id('theme-button').hidden = !HAS_DARK; // a browser without light-dark() stays light (theme-first.js)
id('more-views').onchange = (e) => {
  if (!editor && e.target.value) view.standard(e.target.value);
  e.target.value = '';
};
id('file-input').onchange = (e) => openFile(e.target.files[0]);
id('import-input').onchange = (e) => {
  importFile(e.target.files[0]);
  e.target.value = ''; // the same file may be brought in again
};
// A part dragged onto another in the list goes under it; dropped on the list's heading or its
// empty space it stands on its own again. It stays where it is in space either way.
let dragPart = null;
/** Where a dragged part would go: a part's id, null for the top level, undefined for nowhere. */
function dropParent(e) {
  if (!dragPart || !e.target.closest) return undefined;
  const d = store.state.doc,
    row = e.target.closest('[data-part]');
  if (row) {
    const to = row.dataset.part;
    return to === dragPart || descendantsOf(d, dragPart).includes(to) ? undefined : to;
  }
  return e.target.closest('#browser-content') ? null : undefined;
}
const clearDrop = () => document.querySelectorAll('.drop').forEach((x) => x.classList.remove('drop'));
document.addEventListener('dragstart', (e) => {
  const row = e.target.closest?.('[data-part]');
  if (!row) return;
  if (editor || draft || mover) {
    e.preventDefault();
    return;
  }
  dragPart = row.dataset.part;
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', dragPart);
});
document.addEventListener('dragend', () => {
  dragPart = null;
  clearDrop();
});
document.addEventListener('dragover', (e) => {
  if (e.dataTransfer.types.includes('Files')) e.preventDefault();
  if (!dragPart) return;
  const to = dropParent(e);
  clearDrop();
  if (to === undefined) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  (to ? document.querySelector(`[data-part="${to}"]`) : id('browser-content'))?.classList.add('drop');
});
document.addEventListener('drop', (e) => {
  if (dragPart) {
    const to = dropParent(e),
      pid = dragPart,
      d = store.state.doc;
    dragPart = null;
    clearDrop();
    e.preventDefault();
    if (to === undefined || (partById(d, pid)?.parent ?? null) === to) return;
    try {
      selectedFeature = null;
      selectedPart = pid;
      store.commit(setParent(d, pid, to), to ? `Put ${partById(d, pid).name} under ${partById(d, to).name}` : `Take ${partById(d, pid).name} out`);
    } catch (error) {
      toast(error.message);
    }
    return;
  }
  if (e.dataTransfer.files.length) {
    e.preventDefault();
    openFile(e.dataTransfer.files[0]);
  }
});
document.addEventListener('keydown', (e) => {
  const input = e.target.matches('input,select,textarea'),
    key = e.key.toLowerCase(),
    ctrl = e.ctrlKey || e.metaKey;
  if (modal) {
    if (key === 'tab' && !ctrl && !e.altKey) {
      e.preventDefault();
      modalTab(e.shiftKey);
    } else if (key === 'escape') {
      e.preventDefault();
      modal.handler('cancel');
    } else if (key === 'enter' && (ctrl || !e.target.matches('button, textarea, select, a[href], input[type=checkbox], input[type=radio]'))) {
      e.preventDefault();
      const b = $('#modal-root .primary');
      if (b) modal.handler(b.dataset.modal);
    }
    return;
  }
  if (e.target.matches('[role="button"]:is([data-part], [data-cid])') && !ctrl && !e.altKey && (key === 'enter' || key === ' ')) {
    e.preventDefault();
    e.target.click();
    return;
  }
  if (openSheet && (!input || key === 'escape') && sheetKey(key)) {
    e.preventDefault();
    return;
  }
  if (ctrl && ['s', 'o', 'z', 'y'].includes(key)) {
    if (input && ['z', 'y'].includes(key)) return;
    e.preventDefault();
    actions[
      key === 's' ? 'save' : key === 'o' ? 'open' : key === 'y' || e.shiftKey ? 'redo' : 'undo'
    ]();
    return;
  }
  if (ctrl && key === 'enter' && editor) {
    e.preventDefault();
    finishSketch();
    return;
  }
  if (key === 'escape') {
    e.preventDefault();
    if (jointDrag) cancelJoint();
    else if (draft) endFeature();
    else if (mover) endMove(false);
    else if (editor) {
      editor.escape();
      view.canvas.focus();
    } else {
      actions['close-panel']();
      if (noting) {
        noting = false;
        renderTools();
        id('context-note').textContent = '';
      }
      if (selection.length) id('context-note').textContent = '';
      selection = [];
      pointed = null;
      selectedDim = null;
      view.select([]);
      view.hover(null);
      renderFeatureActions();
    }
    return;
  }
  if (key === 'enter' && editor && editor.stage) {
    e.preventDefault();
    editor.enter();
    view.canvas.focus();
    return;
  }
  if (input) return;
  if (key === 'f6') {
    e.preventDefault();
    actions.fit();
    return;
  }
  if (key === 'home' && !editor) {
    e.preventDefault();
    view.standard('home');
    return;
  }
  if (draft || replaneId || mover) return;
  if (editor) {
    if (/^[0-9.,]$/.test(e.key) && editor.stage && id('draw-a')) {
      e.preventDefault();
      id('draw-a').focus();
      id('draw-a').value = e.key;
      editor.setNumbers(e.key, id('draw-b')?.value ?? '');
      return;
    }
    const action = {
      l: 'line',
      r: 'rectangle',
      c: 'circle',
      a: 'arc',
      p: 'point',
      d: 'dimension',
      x: 'construction',
      delete: 'delete-sketch',
      backspace: 'delete-sketch',
    }[key];
    if (action) {
      e.preventDefault();
      actions[action]();
    }
    if (key === 'h' || key === 'v') {
      e.preventDefault();
      editor.constrain(key === 'h' ? 'horizontal' : 'vertical');
    }
  } else {
    const action = {
      s: 'sketch',
      e: 'extrude',
      h: 'hole',
      f: e.shiftKey ? 'chamfer' : 'fillet',
      b: 'box',
      m: 'move-part',
      d: 'dimensions',
      n: 'note',
    }[key];
    if (action) {
      e.preventDefault();
      actions[action]();
    }
  }
});
// ------------------------------------------------------------------ drawings
// A drawing (src/drawing) is shown over the model, as it will print: the list of drawings opens one, a
// command that changes one shows it, Close or Esc goes back to the model. It follows the model as it is built.
// The person makes it here as an agent does, through the same commands: a view is placed with a click on
// the paper and dragged elsewhere; a size is one or two clicks on lines of a view; the Sheet dialog sets the
// paper, the scale and the title block; a view or a size is clicked to change or delete it.
const drawingsMaker = createDrawings(store.kernel);
/** The names of the characteristics of ISO 1101, as the page offers them. */
const CHARACTERISTIC_LABELS = {
  straightness: 'Straightness',
  flatness: 'Flatness',
  circularity: 'Circularity (roundness)',
  cylindricity: 'Cylindricity',
  line_profile: 'Profile of a line',
  surface_profile: 'Profile of a surface',
  parallelism: 'Parallelism',
  perpendicularity: 'Perpendicularity',
  angularity: 'Angularity',
  position: 'Position',
  concentricity: 'Concentricity (coaxiality)',
  symmetry: 'Symmetry',
  circular_runout: 'Circular run-out',
  total_runout: 'Total run-out',
};
/**
 * What the person is doing on the sheet: { kind: 'place', look }, { kind: 'size', first }, …; what is selected;
 * the sheet drawn; which sheet of the drawing is shown; where the pointer is on the paper, for what is being placed.
 */
let sheetMode = null,
  sheetPick = null,
  sheetNow = null,
  sheetDrag = null,
  sheetPage = 1,
  sheetHover = null,
  lastCharacteristic = 'flatness',
  // the part of the paper shown, [x, y, w, h] as the SVG has it (y down), when zoomed in; and a pan under way
  sheetZoom = null,
  sheetPan = null;
function showSheet(drawingId) {
  const next = drawingId && drawingById(store.state.doc, drawingId) ? drawingId : null;
  if (next && anim) stopAnimation(false);
  if (next && overhang) clearOverhangState();
  if (next && thickness) clearThicknessState();
  if (next) clearDraftAngleState();
  if (next) clearFitChecks();
  if (next) clearHolesState();
  if (next) clearPrintbedState();
  if (next) setBalance(null);
  if (next !== openSheet) {
    sheetMode = null;
    sheetPick = null;
    sheetPage = 1;
    sheetZoom = null;
  }
  openSheet = next;
  sheetSeen = null;
  const rawSheet = shownScene(store.state.build?.bodies ?? [], viewDoc()),
    canOverhang = !editor && !openSheet && rawSheet.length > 0,
    canThickness = !editor && !openSheet && rawSheet.length > 0,
    canInterfere = !alone && !editor && !draft && !openSheet && canCheckInterference(rawSheet);
  if (id('overhangs').hidden !== !canOverhang) id('overhangs').hidden = !canOverhang;
  if (id('thickness').hidden !== !canThickness) id('thickness').hidden = !canThickness;
  if (id('draft').hidden !== !canThickness) id('draft').hidden = !canThickness;
  if (id('interference').hidden !== !canInterfere) id('interference').hidden = !canInterfere;
  id('clearance').hidden = id('holes').hidden = !canClearance(rawSheet);
  if (id('printbed').hidden !== !canPrintbed(rawSheet)) id('printbed').hidden = !canPrintbed(rawSheet);
  id('com').hidden = !canPrintbed(rawSheet);
  renderSheet();
  renderJointBar();
  renderOverhangBar();
  renderThicknessBar();
  renderDraftBar();
  renderBrowser();
}
/** Runs a command for the person; says why when it is refused. */
async function sheetCommand(name, args) {
  const r = await api.run(name, args);
  if (!r.ok) toast(r.error);
  return r.ok ? r.result : null;
}
/** How big what is being placed stands on the paper: a view's box ({ w, h }) or a detail's circle ({ r }), from the boxes of the part's bodies. */
function ghostSize() {
  const m = sheetMode,
    d = sheetNow?.drawing;
  if (!m || !d) return null;
  if (m.kind === 'detail' && m.radius) return { r: m.radius * 2 };
  let ax;
  if (m.kind === 'place') ax = axesOf(m.look);
  else if (m.kind === 'section' && m.line) ax = viewAxes(d, { look: 'section', section: { of: m.of, cut: m.cut, through: m.through, flip: false, letter: 'A' } });
  else return null;
  const boxes = drawingsMaker.bodiesOf(store.state.doc, store.state.build, d.part).map((b) => Mat.box(b.matrix, b.bbox));
  if (!boxes.length) return null;
  let x0 = Infinity,
    x1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity;
  for (const [lo, hi] of boxes)
    for (let i = 0; i < 8; i++) {
      const p = [i & 1 ? hi[0] : lo[0], i & 2 ? hi[1] : lo[1], i & 4 ? hi[2] : lo[2]],
        x = p[0] * ax.x[0] + p[1] * ax.x[1] + p[2] * ax.x[2],
        y = p[0] * ax.y[0] + p[1] * ax.y[1] + p[2] * ax.y[2];
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
  return { w: (x1 - x0) * d.scale, h: (y1 - y0) * d.scale, c: [(x0 + x1) / 2, (y0 + y1) / 2] };
}
/**
 * Where a view would stand lined up with another: when `at` is within 6 mm of the line on which a view of the sheet
 * lines it up (alignmentOf), on that line. `probe` is the view (or what it would be), `c` its middle in its own mm.
 */
function snapTo(d, probe, c, at) {
  let best = null;
  for (const sv of sheetNow.sheet.views) {
    const w = sv.box && sv.id !== probe.id ? d.views.find((x) => x.id === sv.id) : null,
      how = w ? alignmentOf(d, probe, w) : null;
    if (!how || (probe.id !== '+' && alignProblem(d, probe, w))) continue;
    const k = how === 'across' ? 0 : 1,
      line = sv.at[k] + d.scale * (c[k] - sv.centre[k]),
      off = Math.abs(at[k] - line);
    if (off <= 6 && (!best || off < best.off)) best = { off, k, line, with: sv.id };
  }
  if (!best) return { at };
  const out = [...at];
  out[best.k] = best.line;
  return { at: out, with: best.with };
}
/** Where what is being placed would stand: at the pointer, or lined up with a view (snapTo). */
function snapped(at) {
  const m = sheetMode,
    d = sheetNow?.drawing;
  if (!d || !(m?.kind === 'place' || (m?.kind === 'section' && m.line))) return { at };
  const g = ghostSize();
  if (!g?.c) return { at };
  const probe = m.kind === 'place' ? { id: '+', look: m.look } : { id: '+', look: 'section', section: { of: m.of, cut: m.cut, through: m.through, flip: false, letter: 'A' } };
  return snapTo(d, probe, g.c, at);
}
/** The room inside the frame of the paper, in mm. */
const frameRoom = () => [sheetNow.sheet.size[0] - MARGIN.left - MARGIN.right, sheetNow.sheet.size[1] - MARGIN.top - MARGIN.bottom];
function sheetHint() {
  if (sheetMode?.kind === 'place') {
    const g = ghostSize(),
      [fw, fh] = frameRoom(),
      big = g && (g.w > fw || g.h > fh);
    return `Click where the middle of the ${sheetMode.look} view is to stand${g ? `: it is ${Math.round(g.w)} × ${Math.round(g.h)} mm at ${scaleText(sheetNow.drawing.scale)}` : ''}.${
      big ? ` That is more than the frame holds (${fw} × ${fh} mm): a smaller scale in the bar above makes every view smaller.` : ''
    } Esc stops.`;
  }
  if (sheetMode?.kind === 'section')
    return sheetMode.line
      ? 'Click where the section is to stand (a horizontal cut is seen from above: below the view; a vertical one from the right: to its left). Esc stops.'
      : `Click on a view where the ${sheetMode.cut === 'horizontal' ? 'horizontal' : 'vertical'} cut is to go: it is drawn through the centre of a hole when the click is near one. Esc stops.`;
  if (sheetMode?.kind === 'detail')
    return !sheetMode.centre
      ? 'Click on a view at the middle of what the detail is to show larger. Esc stops.'
      : !sheetMode.radius
      ? 'Click how far round it the detail reaches. Esc stops.'
      : 'Click where the detail is to stand (it is drawn twice the size of its view). Esc stops.';
  if (sheetMode?.kind === 'surface')
    return sheetMode.face ? '' : 'Click a flat face seen from its side, as a line, for its surface symbol. Esc stops.';
  if (sheetMode?.kind === 'datum') return 'Click a face seen from its side (a line of a view), or the number of a size (the axis or middle of what it sizes), to name it a datum: A, B, … Esc stops.';
  if (sheetMode?.kind === 'gdt')
    return sheetMode.target ? '' : 'Click a face seen from its side (a line of a view), or the number of a size (the axis or middle of what it sizes), for a geometric tolerance. Esc stops.';
  if (sheetMode?.kind === 'size')
    return sheetMode.first
      ? 'Click a second line of the same view for the distance between them, or Enter (or the same line again) for the size of this one. Esc stops.'
      : 'Click a line of a view: an edge, a face seen from its side, a hole. Two of them give the distance between them. Esc stops.';
  return '';
}
async function renderSheet() {
  const box = id('sheet'),
    st = store.state;
  if (openSheet && !drawingById(st.doc, openSheet)) openSheet = null;
  // The sheet covers the model. Tool panels and input prompts are above it.
  if (box.hidden !== !openSheet) {
    for (const child of box.parentElement.children)
      if (!child.matches('#sheet, #panel, #sketch-numbers, #toast, .fx-menu')) child.inert = !!openSheet;
    if (!openSheet && box.contains(document.activeElement)) view.canvas.focus();
  }
  box.hidden = !openSheet;
  view.cube.away = !!openSheet;
  if (!openSheet) {
    box.innerHTML = '';
    sheetNow = null;
    return;
  }
  if (st.busy || !st.build) return; // shown when the model is built
  const d = drawingById(st.doc, openSheet);
  sheetPage = Math.min(Math.max(1, sheetPage), sheetsOf(d));
  const seen = [st.doc, st.build, openSheet, sheetPage];
  if (sheetSeen && seen.every((x, i) => x === sheetSeen[i])) return;
  sheetSeen = seen;
  const turn = ++sheetTurn;
  let sheet, problem = '';
  try {
    sheet = await drawingsMaker.sheet(st.doc, st.build, d.id, sheetPage);
  } catch (e) {
    problem = String(e?.message ?? e);
  }
  if (turn !== sheetTurn || !openSheet) return;
  sheetNow = sheet ? { sheet, drawing: d, things: null } : null;
  if (sheetPick && !({ view: d.views, dim: d.dims, symbol: d.symbols ?? [], datum: d.datums ?? [], frame: d.frames ?? [] }[sheetPick.kind] ?? []).some((x) => x.id === sheetPick.id)) sheetPick = null;
  const missing = sheet ? [...sheet.dims, ...sheet.symbols, ...sheet.datums, ...sheet.frames].filter((x) => x.problem) : [],
    over = sheet ? sheet.views.filter((x) => x.crosses?.some((c) => c === 'frame' || c === 'title block')) : [],
    pages = sheetsOf(d),
    scales = [...new Set([...SCALES, d.scale])].sort((a, b) => b - a),
    options = (list, value) => list.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(value) ? ' selected' : ''}>${esc(t)}</option>`).join('');
  const previous = box.contains(document.activeElement) ? document.activeElement : null;
  box.innerHTML = `<div class="sheet-bar"><strong>${esc(d.name)}</strong><span>${esc(partById(st.doc, d.part)?.name ?? '')}</span><select id="sheet-paper-bar" aria-label="Paper size" title="The size of the paper">${options(
    Object.keys(SHEETS).map((k) => [k, k === 'A4 portrait' ? 'A4 upright' : k]),
    d.sheet
  )}</select><select id="sheet-scale-bar" aria-label="Drawing scale" title="How big the part is drawn: one scale for every view (a detail has its own). A smaller scale makes the views smaller, round where they stand">${options(
    scales.map((s) => [s, scaleText(s)]),
    d.scale
  )}</select><select id="sheet-page" aria-label="Sheet" title="Which sheet is shown: a drawing can have more than one">${options(
    [
      ...Array.from({ length: pages }, (_, i) => [i + 1, `Sheet ${i + 1} of ${pages}`]),
      ['add', 'Add a sheet'],
      ...(pages > 1 && !d.views.some((v) => sheetOfView(v) === pages) ? [['drop', `Take off sheet ${pages}`]] : []),
    ],
    sheetPage
  )}</select>${
    missing.length
      ? `<span class="sheet-note" title="${esc(missing.map((x) => `${x.id}: ${x.problem}`).join('\n'))}">${missing.length} not drawn</span>`
      : ''
  }${
    over.length
      ? `<span class="sheet-note" title="A smaller scale makes every view smaller; or drag the view">${over.length === 1 ? 'A view does' : `${over.length} views do`} not fit the frame</span>`
      : ''
  }<span class="grow"></span><select id="sheet-view" aria-label="Add view" title="Put a view of the part on the sheet: choose where it is seen from, then click where it is to stand"><option value="">Add view</option>${[
    ['front', 'Front'],
    ['top', 'Top'],
    ['left', 'Left'],
    ['right', 'Right'],
    ['back', 'Back'],
    ['bottom', 'Bottom'],
    ['iso', 'Isometric'],
    ['section:horizontal', 'Section, horizontal cut'],
    ['section:vertical', 'Section, vertical cut'],
    ['detail', 'Detail, larger'],
  ]
    .map(([v, t]) => `<option value="${v}">${t}</option>`)
    .join('')}</select><button data-action="sheet-size" class="${sheetMode?.kind === 'size' ? 'active' : ''}" title="Draw a size: click one or two lines of a view">Size</button><button data-action="sheet-surface" class="${sheetMode?.kind === 'surface' ? 'active' : ''}" title="A surface symbol (Ra) on a face: click a face seen as a line">Surface</button><button data-action="sheet-datum" class="${
      sheetMode?.kind === 'datum' ? 'active' : ''
    }" title="A datum (A, B, …) for tolerances to refer to: click a face seen as a line, or the number of a size">Datum</button><button data-action="sheet-gdt" class="${
      sheetMode?.kind === 'gdt' ? 'active' : ''
    }" title="A geometric tolerance (flatness, position, …) in its frame: click a face seen as a line, or the number of a size">Tolerance</button><button data-action="sheet-setup" title="What the title block and the notes say, and the revisions">Sheet…</button><button data-action="sheet-fit" title="The whole sheet again (scroll zooms; drag the paper, or with the right or middle button, to move it)"${sheetZoom ? '' : ' hidden'}>Whole sheet</button><button data-action="sheet-delete" title="Delete this drawing (Undo brings it back)">Delete drawing</button><span class="bar-gap"></span><button data-action="sheet-pdf" title="The drawing as a PDF, to print at 100 %: it is then at its scale">PDF</button><button data-action="sheet-close" title="Back to the model · Esc">Close</button></div><div class="sheet-help-slot"><div class="sheet-help" id="sheet-help"${sheetHint() || sheetPick ? '' : ' hidden'}></div></div><div class="sheet-paper" title="Scroll to zoom; drag the paper (or with the right or middle button) to move it">${sheet ? sheetToSVG(sheet).replace(/ width="[\d.]+mm" height="[\d.]+mm"/, '') : `<p class="sheet-problem">${esc(problem)}</p>`}</div>`;
  for (const mode of ['size', 'surface', 'datum', 'gdt'])
    box.querySelector(`[data-action="sheet-${mode}"]`).setAttribute('aria-pressed', String(sheetMode?.kind === mode));
  applyZoom();
  renderSheetMarks();
  if (previous) {
    const next = previous.id ? id(previous.id) : box.querySelector(`[data-action="${previous.dataset.action}"]`);
    (next ?? id('sheet-paper-bar')).focus();
  }
}
/** The help line, and the marks over the sheet: what is selected, the first line of a size. */
function renderSheetMarks() {
  const help = id('sheet-help'),
    svg = $('#sheet .sheet-paper svg');
  if (!help || !svg || !sheetNow) return;
  const [, h] = sheetNow.sheet.size,
    d = sheetNow.drawing;
  let marks = svg.querySelector('#sheet-marks');
  if (!marks) {
    marks = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    marks.id = 'sheet-marks';
    svg.append(marks);
  }
  const P = (p) => `${p[0].toFixed(2)} ${(h - p[1]).toFixed(2)}`,
    out = [];
  let more = '';
  if (sheetMode?.kind === 'section' && sheetMode.line) out.push(`<path d="M${P(sheetMode.line[0])}L${P(sheetMode.line[1])}" class="mark"/>`);
  const first = sheetMode?.kind === 'size' ? sheetMode.first : null;
  if (first) {
    const t = first.thing;
    out.push(
      t.circle
        ? `<circle cx="${t.circle.c[0]}" cy="${h - t.circle.c[1]}" r="${t.circle.r}" class="mark"/>`
        : `<path d="M${P(t.pts[0])}L${P(t.pts[1])}" class="mark"/>`
    );
  }
  let text = sheetHint();
  if (sheetPick?.kind === 'view') {
    const v = sheetNow.sheet.views.find((x) => x.id === sheetPick.id),
      own = d.views.find((x) => x.id === sheetPick.id);
    if (v?.box) {
      const [x0, y0, x1, y1] = v.box,
        dx = sheetDrag?.kind === 'view' ? sheetDrag.dx : 0,
        dy = sheetDrag?.kind === 'view' ? sheetDrag.dy : 0;
      out.push(`<rect x="${x0 - 3 + dx}" y="${h - y1 - 3 - dy}" width="${x1 - x0 + 6}" height="${y1 - y0 + 6}" class="mark-box"/>`);
      // what it is lined up with, or will be when it is dropped here
      const w = sheetNow.sheet.views.find((x) => x.id === (sheetDrag?.with ?? own?.align));
      if (w) out.push(`<path d="M${P(w.at)}L${P([v.at[0] + dx, v.at[1] + dy])}" class="guide"/>`);
    }
    const how = own?.align ? alignmentOf(d, own, d.views.find((x) => x.id === own.align)) : null;
    text ||= `The ${own ? viewName(own) : ''} view (${sheetPick.id}): drag it to move it${how ? ` (along its line: it is lined up with ${own.align})` : ', near the line of another view and it is lined up with it'}.`;
    const pages = sheetsOf(d),
      partners = own ? d.views.filter((w) => !alignProblem(d, own, w)) : [];
    if (own && !sheetMode && (partners.length || own.align))
      more += ` <label>Lined up with <select id="sheet-align"><option value="">nothing</option>${partners
        .map((w) => `<option value="${w.id}"${w.id === own.align ? ' selected' : ''}>the ${esc(viewName(w))} view (${w.id})</option>`)
        .join('')}</select></label>`;
    if (pages > 1 && !sheetMode)
      more += ` <label>Move to <select id="sheet-move-to">${Array.from({ length: pages }, (_, i) => `<option value="${i + 1}"${i + 1 === sheetPage ? ' selected' : ''}>sheet ${i + 1}</option>`).join('')}</select></label>`;
  }
  if (sheetPick?.kind === 'datum' || sheetPick?.kind === 'frame') {
    const row = (sheetPick.kind === 'datum' ? sheetNow.sheet.datums : sheetNow.sheet.frames).find((x) => x.id === sheetPick.id);
    if (row?.box) out.push(`<rect x="${row.box[0] - 1}" y="${h - row.box[3] - 1}" width="${row.box[2] - row.box[0] + 2}" height="${row.box[3] - row.box[1] + 2}" class="mark-box"/>`);
    const what = sheetPick.kind === 'datum' ? `Datum ${row?.letter ?? ''}` : `${CHARACTERISTIC_LABELS[row?.characteristic] ?? 'Tolerance'} ${row?.value ?? ''}${row?.datums?.length ? ' to ' + row.datums.join(', ') : ''}`;
    text ||= `${what} (${sheetPick.id})${row?.problem ? ': ' + row.problem : ''}.`;
  }
  let tolerance = null;
  if (sheetPick?.kind === 'dim') {
    const m = sheetNow.sheet.dims.find((x) => x.id === sheetPick.id),
      own = d.dims.find((x) => x.id === sheetPick.id);
    if (m?.at) {
      const x = m.at[0] + (sheetDrag?.kind === 'dim' ? sheetDrag.dx : 0),
        y = m.at[1] + (sheetDrag?.kind === 'dim' ? sheetDrag.dy : 0);
      out.push(`<rect x="${x - m.width / 2 - 1}" y="${h - y - 4}" width="${m.width + 2}" height="5" class="mark-box" transform="rotate(${-m.angle} ${x} ${h - y})"/>`);
    }
    text ||= `${m?.text ?? sheetPick.id}${m?.problem ? ': ' + m.problem : ''}${m?.at ? '. Drag the number to move it' : ''}.`;
    tolerance = own?.tolerance ?? '';
    if (own?.offset) more += ` <button data-action="sheet-put-back" title="Back where the sheet puts it by itself">Put back</button>`;
  }
  if (sheetPick?.kind === 'symbol') {
    const sym = sheetNow.sheet.symbols.find((x) => x.id === sheetPick.id);
    if (sym?.at) out.push(`<rect x="${sym.at[0] - 9}" y="${h - sym.at[1] - 10}" width="18" height="12" class="mark-box"/>`);
    text ||= `Surface symbol ${sym?.text ?? ''}${sym?.problem ? ': ' + sym.problem : ''}.`;
  }
  if (sheetMode?.kind === 'detail' && sheetMode.centre) {
    const C = sheetMode.centre.paper,
      r = sheetMode.radius ?? 2;
    out.push(`<circle cx="${C[0]}" cy="${h - C[1]}" r="${r}" class="mark"/>`);
  }
  let surface = '';
  if (sheetMode?.kind === 'surface' && sheetMode.face) {
    const t = sheetMode.face.thing;
    out.push(`<path d="M${P(t.pts[0])}L${P(t.pts[1])}" class="mark"/>`);
    surface = `The surface of this face must be <input id="sheet-surface-value" value="${esc(sheetMode.value ?? '')}" placeholder="Ra 1.6" autocomplete="off" spellcheck="false" title="Such as Ra 1.6; empty: the symbol alone"> made <select id="sheet-surface-process"><option value="any">in any way</option><option value="removal">by taking material off</option><option value="no_removal">without taking material off</option></select> <button data-action="sheet-surface-put">Put it there</button> (Enter). Esc stops.`;
  }
  if (sheetMode?.kind === 'gdt' && sheetMode.target) {
    const t = sheetMode.target;
    if (t.thing) out.push(`<path d="M${P(t.thing.pts[0])}L${P(t.thing.pts[1])}" class="mark"/>`);
    const kind = sheetMode.characteristic ?? lastCharacteristic;
    surface = `${t.dimension ? `On what ${esc(t.label)} sizes:` : 'On this face:'} <select id="sheet-gdt-kind" aria-label="Geometric characteristic">${CHARACTERISTIC_NAMES.map(
      (k) => `<option value="${k}"${k === kind ? ' selected' : ''}>${esc(CHARACTERISTIC_LABELS[k])}</option>`
    ).join('')}</select> <input id="sheet-gdt-value" value="${esc(sheetMode.value ?? '')}" placeholder="0.05, Ø0.1" autocomplete="off" spellcheck="false" title="The size of the tolerance zone, as the frame writes it"> to datums <input id="sheet-gdt-datums" value="${esc(
      sheetMode.datums ?? ''
    )}" placeholder="A B" autocomplete="off" spellcheck="false" title="The letters of the datums it refers to, the primary first; none for form (flatness, straightness, roundness, cylindricity)"> <button data-action="sheet-gdt-put">Put it there</button> (Enter). Esc stops.`;
  }
  // whatever is selected can be taken off (Delete does the same)
  if (sheetPick && !sheetMode) more += ` <button data-action="sheet-take-off" title="Take it off the drawing · Delete">Take off</button>`;
  marks.innerHTML = out.join('');
  renderGhost();
  help.hidden = !text && !surface;
  if (surface) {
    help.innerHTML = surface;
    (id('sheet-surface-value') ?? id('sheet-gdt-value')).focus();
    return;
  }
  help.innerHTML =
    esc(text) +
    (tolerance !== null ? ` <label>Tolerance <input id="sheet-tolerance" value="${esc(tolerance)}" placeholder="±0.1, H7, 6g" title="Written after the number: ±0.1, +0.2/-0, a fit such as H7, or a thread's class such as 6g. Enter applies it; empty takes it away." autocomplete="off" spellcheck="false"></label>` : '') +
    more;
}
/** The part of the paper shown: all of it, or what is zoomed in on. */
function applyZoom() {
  const svg = $('#sheet .sheet-paper svg');
  if (!svg || !sheetNow) return;
  const [w, h] = sheetNow.sheet.size;
  svg.setAttribute('viewBox', (sheetZoom ?? [0, 0, w, h]).map((x) => +x.toFixed(3)).join(' '));
  const fit = $('#sheet [data-action="sheet-fit"]');
  if (fit) fit.hidden = !sheetZoom;
}
/** The outline of what is being placed, where the pointer is: red where it would reach past the frame. */
function renderGhost() {
  const svg = $('#sheet .sheet-paper svg');
  if (!svg || !sheetNow) return;
  let g = svg.querySelector('#sheet-ghost');
  if (!g) {
    g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.id = 'sheet-ghost';
    svg.append(g);
  }
  const size = sheetHover ? ghostSize() : null,
    [w, h] = sheetNow.sheet.size;
  if (!size) return void (g.innerHTML = '');
  if (size.r) return void (g.innerHTML = `<circle cx="${sheetHover[0]}" cy="${h - sheetHover[1]}" r="${size.r}" class="ghost"/>`);
  const s = snapped(sheetHover),
    [x, y] = s.at,
    inside = x - size.w / 2 >= MARGIN.left && x + size.w / 2 <= w - MARGIN.right && y - size.h / 2 >= MARGIN.bottom && y + size.h / 2 <= h - MARGIN.top,
    other = s.with ? sheetNow.sheet.views.find((v) => v.id === s.with) : null;
  g.innerHTML =
    `<rect x="${x - size.w / 2}" y="${h - y - size.h / 2}" width="${size.w}" height="${size.h}" class="ghost${inside ? '' : ' bad'}"/>` +
    (other ? `<path d="M${other.at[0]} ${h - other.at[1]}L${x} ${h - y}" class="guide"/>` : '');
}
/** A point of the pointer on the paper, in mm from its lower left corner, and how many mm a few pixels are. */
function paperPoint(e) {
  const svg = $('#sheet .sheet-paper svg');
  if (!svg || !sheetNow) return null;
  const m = svg.getScreenCTM();
  if (!m) return null;
  const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
  return { at: [q.x, sheetNow.sheet.size[1] - q.y], mm: 6 / m.a };
}
/** The clickable lines of every view, made once for each sheet drawn. */
function sheetThings() {
  if (sheetNow.things) return sheetNow.things;
  const { sheet, drawing } = sheetNow,
    bodies = drawingsMaker.bodiesOf(store.state.doc, store.state.build, drawing.part);
  sheetNow.things = drawing.views.flatMap((v) => {
    const sv = sheet.views.find((x) => x.id === v.id);
    if (!sv?.box) return [];
    const ax = viewAxes(drawing, v),
      cut = v.look === 'section' ? planeOf(drawing, v) : null,
      toPaper = (p) => [sv.at[0] + sv.scale * (p[0] * ax.x[0] + p[1] * ax.x[1] + p[2] * ax.x[2] - sv.centre[0]), sv.at[1] + sv.scale * (p[0] * ax.y[0] + p[1] * ax.y[1] + p[2] * ax.y[2] - sv.centre[1])];
    return clickables(bodies, ax, toPaper, cut).map((t) => ({ ...t, view: v.id }));
  });
  // a thread: its lines at the crests and the roots, before the faces near them
  for (const t of sheet.threads ?? [])
    for (const g of [...(t.lines ?? []).map((pts) => ({ pts })), ...(t.circles ?? []).map((circle) => ({ circle }))]) sheetNow.things.push({ kind: 'thread', feature: t.feature, view: t.view, rank: -1, depth: 0, ...g });
  return sheetNow.things;
}
const refOf = (t) => (t.kind === 'thread' ? { thread: t.feature } : { [t.kind]: t.index, body: t.body }),
  sameThing = (a, b) => a.kind === b.kind && (a.kind === 'thread' ? a.feature === b.feature : a.body === b.body && a.index === b.index);
/** The number of a size at a point of the paper, or nothing. */
function dimAt(q) {
  return sheetNow.sheet.dims.find((m) => {
    if (!m.at) return false;
    const a = (-m.angle * Math.PI) / 180,
      dx = q[0] - m.at[0],
      dy = q[1] - m.at[1] - 1.2,
      u = dx * Math.cos(a) - dy * Math.sin(a),
      v = dx * Math.sin(a) + dy * Math.cos(a);
    return Math.abs(u) <= m.width / 2 + 1 && Math.abs(v) <= 2.5;
  });
}
async function sizeFrom(first, second = null) {
  sheetMode = { kind: 'size', first: null };
  await sheetCommand('add_drawing_dimension', { view: first.view, from: refOf(first.thing), ...(second ? { to: refOf(second.thing) } : {}) });
  renderSheetMarks();
}
/** Starts moving the paper under the pointer. */
function startPan(e) {
  const svg = $('#sheet .sheet-paper svg'),
    m = svg?.getScreenCTM();
  if (!m) return;
  const [w, h] = sheetNow.sheet.size;
  sheetPan = { x: e.clientX, y: e.clientY, from: sheetZoom ?? [0, 0, w, h], k: m.a, moved: false };
  e.target.setPointerCapture?.(e.pointerId);
}
id('sheet').addEventListener('contextmenu', (e) => {
  if (e.target.closest('.sheet-paper')) e.preventDefault();
});
id('sheet').addEventListener(
  'wheel',
  (e) => {
    const svg = e.target.closest('.sheet-paper') && $('#sheet .sheet-paper svg');
    if (!svg || !sheetNow) return;
    e.preventDefault();
    // about the point under the pointer; out to the whole sheet at most, in to a twentieth of it
    const [W, H] = sheetNow.sheet.size,
      z = sheetZoom ?? [0, 0, W, H],
      q = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse()),
      w = Math.min(W, Math.max(W / 20, z[2] * Math.exp(e.deltaY * 0.0015))),
      f = w / z[2];
    sheetZoom = w >= W - 1e-6 ? null : [q.x - (q.x - z[0]) * f, q.y - (q.y - z[1]) * f, w, z[3] * f];
    applyZoom();
  },
  { passive: false }
);
id('sheet').addEventListener('pointerdown', async (e) => {
  if (!e.target.closest('.sheet-paper') || !sheetNow) return;
  if (e.button === 1 || e.button === 2) {
    e.preventDefault();
    return startPan(e);
  }
  if (e.button !== 0) return;
  const q = paperPoint(e);
  if (!q) return;
  const d = sheetNow.drawing;
  if (sheetMode?.kind === 'place') {
    const look = sheetMode.look,
      s = snapped(q.at);
    sheetMode = null;
    const r = await sheetCommand('add_view', { drawing: d.id, look, at: s.at.map((x) => Math.round(x)), sheet: sheetPage });
    if (r) {
      sheetPick = { kind: 'view', id: r.view.id };
      if (s.with) await sheetCommand('align_view', { view: r.view.id, with: s.with });
    }
    renderSheetMarks();
    return;
  }
  if (sheetMode?.kind === 'detail') {
    if (!sheetMode.centre) {
      const sv = sheetNow.sheet.views.find((v) => v.box && v.look !== 'detail' && q.at[0] >= v.box[0] && q.at[0] <= v.box[2] && q.at[1] >= v.box[1] && q.at[1] <= v.box[3]);
      if (!sv) return toast('Click on a view (not on a detail): the middle of what is to be shown larger.');
      sheetMode = { kind: 'detail', centre: { view: sv.id, paper: q.at } };
    } else if (!sheetMode.radius) {
      const C = sheetMode.centre.paper,
        r = Math.hypot(q.at[0] - C[0], q.at[1] - C[1]);
      if (r < 1) return;
      sheetMode = { ...sheetMode, radius: +r.toFixed(2) };
    } else {
      const { centre, radius } = sheetMode;
      sheetMode = null;
      const r = await sheetCommand('add_detail_view', { view: centre.view, around: centre.paper.map((x) => +x.toFixed(2)), radius, at: q.at.map((x) => Math.round(x)), sheet: sheetPage });
      if (r) sheetPick = { kind: 'view', id: r.view.id };
    }
    renderSheetMarks();
    return;
  }
  if (sheetMode?.kind === 'surface') {
    const thing = thingAt(
      sheetThings().filter((t) => t.kind === 'face' && t.pts),
      q.at,
      q.mm
    );
    if (!thing) return toast('There is no flat face seen from its side there: click on a line of a view that is a face.');
    sheetMode = { kind: 'surface', face: { view: thing.view, thing } };
    renderSheetMarks();
    return;
  }
  if (sheetMode?.kind === 'datum' || sheetMode?.kind === 'gdt') {
    // on the number of a size (what it sizes), or on a face seen as a line
    const dim = dimAt(q.at),
      thing = dim ? null : thingAt(sheetThings().filter((t) => (t.kind === 'face' || t.kind === 'edge') && t.pts), q.at, q.mm),
      target = dim ? { dimension: dim.id, label: dim.text } : thing ? { view: thing.view, face: refOf(thing), thing } : null;
    if (!target) return toast('Click a face seen from its side (a line of a view), or the number of a size.');
    if (sheetMode.kind === 'datum') await sheetCommand('add_datum', target.dimension ? { dimension: target.dimension } : { view: target.view, face: target.face });
    else sheetMode = { ...sheetMode, target, characteristic: sheetMode.characteristic ?? (target.dimension ? 'position' : lastCharacteristic) };
    renderSheetMarks();
    return;
  }
  if (sheetMode?.kind === 'section') {
    if (sheetMode.line) {
      const { of, through } = sheetMode,
        s = snapped(q.at);
      const r = await sheetCommand('add_section_view', { view: of, cut: sheetMode.cut, through, at: s.at.map((x) => Math.round(x)), sheet: sheetPage });
      sheetMode = null;
      if (r) {
        sheetPick = { kind: 'view', id: r.view.id };
        if (s.with) await sheetCommand('align_view', { view: r.view.id, with: s.with });
      }
      renderSheetMarks();
      return;
    }
    // the cut: on which view, and where along it; near a hole, through its centre
    const sv = sheetNow.sheet.views.find((v) => v.box && v.look !== 'iso' && v.look !== 'section' && q.at[0] >= v.box[0] - 2 && q.at[0] <= v.box[2] + 2 && q.at[1] >= v.box[1] - 2 && q.at[1] <= v.box[3] + 2);
    if (!sv) return toast('Click on a view from a side (front, top, …): a section is cut from one of those.');
    const k = sheetMode.cut === 'horizontal' ? 1 : 0,
      v = d.views.find((x) => x.id === sv.id),
      centres = sheetThings().filter((t) => t.view === sv.id && t.circle).map((t) => t.circle.c[k]),
      near = centres.reduce((b, c) => (Math.abs(c - q.at[k]) < Math.abs(b - q.at[k]) ? c : b), Infinity),
      on = Math.abs(near - q.at[k]) <= 2.5 ? near : q.at[k],
      ax = viewAxes(d, v),
      m = k === 1 ? ax.y : ax.x,
      axis = m.findIndex((x) => Math.abs(x) > 0.5),
      through = +((sv.centre[k] + (on - sv.at[k]) / sv.scale) / m[axis]).toFixed(3);
    sheetMode = {
      ...sheetMode,
      of: sv.id,
      through,
      line: k === 1 ? [[sv.box[0] - 6, on], [sv.box[2] + 6, on]] : [[on, sv.box[1] - 6], [on, sv.box[3] + 6]],
    };
    renderSheetMarks();
    return;
  }
  if (sheetMode?.kind === 'size') {
    const thing = thingAt(sheetThings(), q.at, q.mm);
    if (!thing) return toast('There is no line of a view there: click on an edge, a face seen from its side, or a hole.');
    const first = sheetMode.first;
    if (!first) {
      sheetMode = { kind: 'size', first: { view: thing.view, thing } };
      renderSheetMarks();
    } else if (sameThing(first.thing, thing)) await sizeFrom(first);
    else if (thing.view !== first.view) toast('Both lines of a size are in the same view.');
    else await sizeFrom(first, { view: thing.view, thing });
    return;
  }
  // nothing being made: a size's number, a symbol, a datum, a tolerance or a view is selected (and a view dragged)
  const dim = dimAt(q.at);
  if (dim) {
    sheetPick = { kind: 'dim', id: dim.id };
    sheetDrag = { kind: 'dim', id: dim.id, from: q.at, dx: 0, dy: 0 };
    e.target.setPointerCapture?.(e.pointerId);
    renderSheetMarks();
    return;
  }
  const sym = (sheetNow.sheet.symbols ?? []).find((x) => x.at && Math.abs(q.at[0] - x.at[0]) <= 9 && q.at[1] - x.at[1] >= -2 && q.at[1] - x.at[1] <= 10);
  if (sym) {
    sheetPick = { kind: 'symbol', id: sym.id };
    renderSheetMarks();
    return;
  }
  const inBox = (b) => b && q.at[0] >= b[0] - 1 && q.at[0] <= b[2] + 1 && q.at[1] >= b[1] - 1 && q.at[1] <= b[3] + 1,
    datum = (sheetNow.sheet.datums ?? []).find((x) => inBox(x.box)),
    frame = datum ? null : (sheetNow.sheet.frames ?? []).find((x) => inBox(x.box));
  if (datum || frame) {
    sheetPick = { kind: datum ? 'datum' : 'frame', id: (datum ?? frame).id };
    renderSheetMarks();
    return;
  }
  const view = sheetNow.sheet.views.find((v) => v.box && q.at[0] >= v.box[0] - 3 && q.at[0] <= v.box[2] + 3 && q.at[1] >= v.box[1] - 3 && q.at[1] <= v.box[3] + 3);
  sheetPick = view ? { kind: 'view', id: view.id } : null;
  if (view) {
    sheetDrag = { kind: 'view', id: view.id, from: q.at, dx: 0, dy: 0 };
    e.target.setPointerCapture?.(e.pointerId);
  } else startPan(e); // the paper itself: a drag moves it
  renderSheetMarks();
});
id('sheet').addEventListener('pointermove', (e) => {
  if (sheetPan) {
    const dx = (e.clientX - sheetPan.x) / sheetPan.k,
      dy = (e.clientY - sheetPan.y) / sheetPan.k;
    if (!sheetPan.moved && Math.hypot(dx, dy) * sheetPan.k < 4) return;
    sheetPan.moved = true;
    const z = sheetPan.from;
    sheetZoom = [z[0] - dx, z[1] - dy, z[2], z[3]];
    return applyZoom();
  }
  if (!sheetDrag) {
    // the outline of what is being placed follows the pointer
    if (!['place', 'section', 'detail'].includes(sheetMode?.kind)) return;
    sheetHover = e.target.closest('.sheet-paper') ? paperPoint(e)?.at ?? null : null;
    return renderGhost();
  }
  const q = paperPoint(e);
  if (!q) return;
  let dx = q.at[0] - sheetDrag.from[0],
    dy = q.at[1] - sheetDrag.from[1];
  sheetDrag.with = null;
  if (sheetDrag.kind === 'view') {
    const d = sheetNow.drawing,
      own = d.views.find((x) => x.id === sheetDrag.id),
      sv = sheetNow.sheet.views.find((x) => x.id === sheetDrag.id),
      how = own?.align ? alignmentOf(d, own, d.views.find((x) => x.id === own.align)) : null;
    if (how === 'across') dx = 0; // a view lined up moves along its line only
    else if (how === 'up') dy = 0;
    else if (own && sv) {
      // near the line of another view: lined up with it when dropped
      const s = snapTo(d, own, sv.centre, [sv.at[0] + dx, sv.at[1] + dy]);
      if (s.with) {
        dx = s.at[0] - sv.at[0];
        dy = s.at[1] - sv.at[1];
        sheetDrag.with = s.with;
      }
    }
  }
  sheetDrag.dx = dx;
  sheetDrag.dy = dy;
  renderSheetMarks();
});
id('sheet').addEventListener('pointerup', async () => {
  const pan = sheetPan;
  sheetPan = null;
  if (pan) return;
  const drag = sheetDrag;
  sheetDrag = null;
  if (!drag) return;
  if (Math.hypot(drag.dx, drag.dy) < 1) return renderSheetMarks();
  if (drag.kind === 'dim') {
    const m = sheetNow?.sheet.dims.find((x) => x.id === drag.id);
    if (m?.at) await sheetCommand('edit_drawing_dimension', { dimension: m.id, at: [+(m.at[0] + drag.dx).toFixed(1), +(m.at[1] + drag.dy).toFixed(1)] });
    return;
  }
  const sv = sheetNow?.sheet.views.find((x) => x.id === drag.id);
  if (!sv) return;
  const r = await sheetCommand('move_view', { view: sv.id, at: [Math.round(sv.at[0] + drag.dx), Math.round(sv.at[1] + drag.dy)] });
  if (r && drag.with) await sheetCommand('align_view', { view: sv.id, with: drag.with });
});
id('sheet').addEventListener('change', async (e) => {
  const d = drawingById(store.state.doc, openSheet);
  if (!d) return;
  // the paper, the scale and the sheet shown, in the bar
  if (e.target.id === 'sheet-paper-bar') return sheetCommand('edit_drawing', { drawing: d.id, sheet: e.target.value });
  if (e.target.id === 'sheet-scale-bar') return sheetCommand('edit_drawing', { drawing: d.id, scale: Number(e.target.value) });
  if (e.target.id === 'sheet-page') {
    const v = e.target.value,
      n = v === 'add' ? sheetsOf(d) + 1 : v === 'drop' ? sheetsOf(d) - 1 : Number(v);
    if ((v === 'add' || v === 'drop') && !(await sheetCommand('edit_drawing', { drawing: d.id, sheets: n }))) return renderSheet();
    sheetPage = v === 'drop' ? Math.min(sheetPage, n) : n;
    sheetMode = null;
    sheetPick = null;
    sheetSeen = null;
    return renderSheet();
  }
  if (e.target.id === 'sheet-align' && sheetPick?.kind === 'view') return sheetCommand('align_view', { view: sheetPick.id, with: e.target.value || null });
  if (e.target.id === 'sheet-move-to' && sheetPick?.kind === 'view') {
    const v = d.views.find((x) => x.id === sheetPick.id),
      n = Number(e.target.value);
    if (!v || n === sheetOfView(v)) return;
    if (await sheetCommand('move_view', { view: v.id, at: v.at, sheet: n })) {
      sheetPage = n;
      sheetSeen = null;
      renderSheet();
    }
    return;
  }
  if (e.target.id !== 'sheet-view' || !e.target.value) return;
  sheetPan = null;
  const [look, cut] = e.target.value.split(':');
  sheetMode = look === 'section' ? { kind: 'section', cut } : look === 'detail' ? { kind: 'detail' } : { kind: 'place', look };
  sheetPick = null;
  e.target.value = '';
  renderSheetMarks();
});
id('sheet').addEventListener('pointerleave', () => {
  sheetHover = null;
  renderGhost();
});
id('sheet').addEventListener('keydown', async (e) => {
  if (e.target.id === 'sheet-surface-value' && e.key === 'Enter') {
    e.preventDefault();
    e.stopPropagation();
    return actions['sheet-surface-put']();
  }
  if ((e.target.id === 'sheet-gdt-value' || e.target.id === 'sheet-gdt-datums') && e.key === 'Enter') {
    e.preventDefault();
    e.stopPropagation();
    return actions['sheet-gdt-put']();
  }
  if (e.target.id !== 'sheet-tolerance' || e.key !== 'Enter') return;
  e.preventDefault();
  e.stopPropagation();
  await sheetCommand('edit_drawing_dimension', { dimension: sheetPick.id, tolerance: e.target.value });
});
/** Keys on the sheet: Esc stops what is being made (or closes), Enter makes a size of one thing, Delete takes off what is selected. */
function sheetKey(key) {
  if (key === 'escape') {
    if (sheetMode || sheetPick) {
      sheetMode = null;
      sheetPick = null;
      sheetSeen = null;
      renderSheet();
    } else showSheet(null);
    return true;
  }
  if (key === 'enter' && sheetMode?.kind === 'size' && sheetMode.first) {
    sizeFrom(sheetMode.first);
    return true;
  }
  if ((key === 'delete' || key === 'backspace') && sheetPick) {
    const ids = [sheetPick.id];
    sheetPick = null;
    sheetCommand('remove_from_drawing', { ids });
    return true;
  }
  return false;
}
store.subscribe(() => openSheet && renderSheet());
actions['sheet-close'] = () => showSheet(null);
actions['sheet-size'] = () => {
  sheetMode = sheetMode?.kind === 'size' ? null : { kind: 'size', first: null };
  sheetPick = null;
  sheetSeen = null;
  renderSheet();
};
actions['sheet-surface'] = () => {
  sheetMode = sheetMode?.kind === 'surface' ? null : { kind: 'surface' };
  sheetPick = null;
  sheetSeen = null;
  renderSheet();
};
actions['sheet-surface-put'] = async () => {
  const face = sheetMode?.kind === 'surface' ? sheetMode.face : null;
  if (!face) return;
  const value = id('sheet-surface-value')?.value ?? '',
    process = id('sheet-surface-process')?.value ?? 'any';
  sheetMode = { kind: 'surface' };
  await sheetCommand('add_surface_symbol', { view: face.view, face: refOf(face.thing), value, process });
  renderSheetMarks();
};
actions['sheet-fit'] = () => {
  sheetZoom = null;
  applyZoom();
};
actions['sheet-take-off'] = () => {
  if (!sheetPick) return;
  const ids = [sheetPick.id];
  sheetPick = null;
  sheetCommand('remove_from_drawing', { ids });
};
actions['sheet-put-back'] = () => sheetPick?.kind === 'dim' && sheetCommand('edit_drawing_dimension', { dimension: sheetPick.id, at: null });
actions['sheet-datum'] = () => {
  sheetMode = sheetMode?.kind === 'datum' ? null : { kind: 'datum' };
  sheetPick = null;
  sheetSeen = null;
  renderSheet();
};
actions['sheet-gdt'] = () => {
  sheetMode = sheetMode?.kind === 'gdt' ? null : { kind: 'gdt' };
  sheetPick = null;
  sheetSeen = null;
  renderSheet();
};
actions['sheet-gdt-put'] = async () => {
  const t = sheetMode?.kind === 'gdt' ? sheetMode.target : null;
  if (!t) return;
  const characteristic = id('sheet-gdt-kind').value,
    value = id('sheet-gdt-value').value.trim(),
    letters = id('sheet-gdt-datums').value.trim();
  lastCharacteristic = characteristic;
  // kept as typed until it is put there, so that a refusal loses nothing
  sheetMode = { ...sheetMode, characteristic, value, datums: letters };
  const datums = letters.split(/[\s,|]+/).filter(Boolean),
    r = await sheetCommand('add_geometric_tolerance', { ...(t.dimension ? { dimension: t.dimension } : { view: t.view, face: t.face }), characteristic, value, ...(datums.length ? { datums } : {}) });
  if (r) sheetMode = { kind: 'gdt' };
  renderSheetMarks();
};
actions['sheet-delete'] = async () => {
  const d = drawingById(store.state.doc, openSheet);
  if (d && (await sheetCommand('delete_drawing', { drawing: d.id }))) toast(`${d.name} is deleted. Undo brings it back.`);
};
actions['new-drawing'] = () => sheetCommand('add_drawing', { part: selectedPart ?? homePart() });
actions['sheet-setup'] = () => {
  const d = drawingById(store.state.doc, openSheet);
  if (!d) return;
  const f = d.fields ?? {},
    text = (k, label, value, tip) =>
      `<label class="field"><span>${esc(label)}</span><input id="sheet-${k}" value="${esc(value)}" autocomplete="off" spellcheck="false" title="${esc(tip)}"></label>`;
  showModal(
    'Sheet',
    `<div class="sheet-form">${text('name', 'Name', d.name, 'What the drawing is called in the list and in the name of its PDF')}${Object.entries(FIELDS)
      .filter(([k]) => k !== 'notes')
      .map(([k, label]) => text(k, label, f[k] ?? '', label))
      .join('')}<label class="field wide"><span>${esc(FIELDS.notes)}</span><textarea id="sheet-notes" rows="4" spellcheck="false">${esc(f.notes ?? '')}</textarea></label>${(d.revisions ?? [])
      .map((r) => `<label class="check wide"><input type="checkbox" class="sheet-rev-off" value="${r.id}"> Take off revision ${esc(r.rev)}: ${esc(r.description)} (${esc(r.date)})</label>`)
      .join('')}${text('rev-what', 'New revision: what changed', '', 'A row of the revision table, with the next letter and today\'s date')}${text('rev-by', 'New revision: by', '', 'Who changed it (initials)')}</div>`,
    cancelButton + '<button class="primary" data-modal="apply">Apply</button>',
    async (a) => {
      if (a !== 'apply') return closeModal();
      const args = { drawing: d.id },
        name = id('sheet-name').value.trim();
      if (name && name !== d.name) args.name = name;
      for (const k of FIELD_NAMES) {
        const v = id('sheet-' + k).value.trim();
        if (v !== (f[k] ?? '')) args[k] = v;
      }
      const off = [...document.querySelectorAll('.sheet-rev-off:checked')].map((x) => x.value),
        what = id('sheet-rev-what').value.trim(),
        by = id('sheet-rev-by').value.trim();
      closeModal();
      if (Object.keys(args).length > 1) await sheetCommand('edit_drawing', args);
      if (off.length) await sheetCommand('remove_from_drawing', { ids: off });
      if (what) await sheetCommand('add_revision', { drawing: d.id, description: what, ...(by ? { by } : {}) });
    },
    true
  );
};
async function exportDrawing(format, drawing, page) {
  const r = await api.run('export', { format, drawing, download: true, ...(format === 'pdf' ? {} : { sheet: page }) });
  if (!r.ok) return toast(r.error);
  const { filename, bytes, not_drawn } = r.result;
  window.__lastExport = { format, size: bytes, name: filename };
  if (not_drawn) return toast(`${filename} saved. ${not_drawn.length} not drawn. Check the drawing before use.`);
  toast(format === 'pdf' ? 'PDF saved. Print at 100 % (actual size) for the scale to hold.' : `${filename} saved at paper size.`);
}
actions['sheet-pdf'] = () => exportDrawing('pdf', openSheet);
renderTools();
renderBrowser();
renderToggles();
// The command set for scripts and agents (src/api/commands.js): it changes the model through
// the same store as the controls above, so what it does is undoable, autosaved and shown.
const api = createCommands({
  share,
  store,
  view,
  editing: () => !!(editor || draft || mover),
  openSketch: () => editor?.feature ?? null,
  /** The part the last command or click worked on (null when there is none), and the part a new sketch would go into. */
  currentPart: () => (partById(store.state.doc, selectedPart) ? selectedPart : homePart()),
  /** What the person has clicked, and what their mouse last rested on. */
  chosen,
  /** The note the person has selected (its bubble or its row), or null. */
  selectedNote: () => (noteById(store.state.doc, selectedNote) ? selectedNote : null),
  /** A command changed the notes: their bubbles and the list are drawn again. */
  notesChanged: () => {
    renderBrowser();
    view.dirty();
  },
  /** How the person is looking at the model, and the two ways of looking inside. */
  looking,
  setSection,
  sectionSolids,
  setXray,
  setThickness,
  setDraftAngle,
  setOverhang,
  printbedSize: openBedSize,
  /** The solids in the picture where the project has them, for check_draft and recommend_orientation: Show alone limits it to that part. */
  printedSolids: () => printedScene(),
  /** The solids in the picture where the project has them, for check_clearance. With a dialog open the picture is of
   *  what is not made yet: then none, and the kernel takes the visible ones of the project. */
  clearanceSolids: () => (draft || sketchSession ? undefined : solidsToCompare(printedScene())),
  /** The solids whose holes inspect_holes lists: those in the picture, or of them a part's or a group's. */
  holeSolids: solidsWithHoles,
  setHoles,
  getBom,
  measureBalance,
  setBalance,
  /** Shows or hides the numbers that drive the model (for a picture); answers what it was. */
  showDimensions: (on) => {
    const was = dimsOn;
    dimsOn = !!on;
    renderToggles();
    view.dirty();
    return was;
  },
  homePart: () => homePart(),
  /** This tab's build, the published build when that is another, and the way to get it. */
  build: BUILD,
  newest: () => updateReady,
  checkUpdate: () => checkUpdate(),
  reload: () => setTimeout(reloadApp, 400), // after the answer to the command has gone out
  cancelEdit: () => {
    if (editor) finishSketch(true);
    if (draft) endFeature(false);
    if (mover) endMove(false);
  },
  ready: () => {
    if (rolled && !editor && !draft) {
      store.cancelPreview();
      rolled = false;
    }
  },
  shown: (fid, pid = null) => {
    if (quietShown) {
      // A number typed over in the view: what is selected and where the camera looks stay as they are.
      refreshScene();
      renderBrowser();
      return;
    }
    const on = featureById(store.state.doc, fid)?.part ?? pid;
    if (on && aside(on)) endAlone(false); // what was changed is to be seen
    selectedFeature = fid;
    selectedPart = on ?? (partById(store.state.doc, selectedPart) ? selectedPart : null);
    selection = [];
    view.select([]);
    refreshScene();
    view.fit();
    renderBrowser();
  },
  download,
  filename,
  drawings: drawingsMaker,
  activeSheet: (id) => id === openSheet ? sheetPage : 1,
  drawingShown: (drawingId) => showSheet(drawingId),
});
// The command asked last, the page's or an agent's, by run or as a function of commands. A number typed on the model
// waits for it, and is read again when it is done (tryDimEdit): worked out before, it would write over what that
// command changed.
let lastCommand = Promise.resolve();
{
  const run = api.run;
  api.run = (...a) => (lastCommand = run(...a));
  for (const [name, command] of Object.entries(api.commands))
    api.commands[name] = (...a) => {
      const done = command(...a);
      lastCommand = done.then(
        () => {},
        () => {}
      );
      return done;
    };
}
// The bridge to an MCP client (src/api/bridge.js). It connects only when the person chooses to.
// BRIDGE_LIVE: the relay at vibedit.app is deployed (since 2026-11-25). Set it to false if the relay
// is ever taken down: the Connect button is then only shown with ?connect in the address (or ?bridge=
// for a relay on localhost), so nobody meets a dead button.
const BRIDGE_LIVE = true;
// What this tab shows goes to the pages that watch it (api/mirror.js): whatever the view is given, as it is given it.
const mirror = createMirror((data, to) => bridge.show(data, to));
for (const [method, kind, what] of [
  ['setBodies', 'bodies', (bs) => bs],
  ['select', 'select', (hs) => hs],
  ['section', 'section', (half) => half ?? null],
  ['xray', 'xray', (on) => !!on],
]) {
  const own = view[method];
  view[method] = (...args) => {
    own.apply(view, args);
    mirror.set(kind, what(...args));
    // a hidden tab draws nothing by itself: the numbers on the model are made again for who watches
    if (mirror.viewers.size && document.hidden) queueMicrotask(() => view.redraw());
  };
}
const bridgeAsked = ['connect', 'bridge'].some((k) => new URLSearchParams(location.search).has(k));
const bridge = createBridge({
  run: api.run,
  tools: api.tools,
  keySuffix: new URLSearchParams(location.search).has('test') ? '.test' : '',
  onChange: renderBridge,
  doc: () => store.state.doc,
  pack: (d) => gzipText(serializeDoc(d)),
  onCloud: cloudWork,
  context: () => {
    const o = share?.opened();
    return {
      scene: { camera: view.view, section, xray },
      opened: o ? { id: o.id, docId: o.docId, version: o.version, base: o.base } : null,
    };
  },
  auth: () => share?.cloudToken() ?? null,
  onViewer: (viewer, on) => {
    if (!on) return mirror.leave(viewer);
    // everything as it is now, through the view: that is where the mirror hears of it
    mirror.set('name', store.state.doc.meta.name);
    refreshScene();
    view.select(selection);
    view.section(section && !editor ? halfSpace(section) : null);
    view.xray(xray);
    view.redraw();
    mirror.join(viewer);
  },
  onInput: seatInput,
});
store.subscribe(() => bridge.docChanged());
// Joints, where there are joints: in the view's bar, and on the plate in a headset
store.subscribe((state) => {
  const none = !state.doc.parts.some((p) => p.joint);
  if (none === id('joints').hidden) return;
  id('joints').hidden = none;
  renderToggles();
});
// the cloud stands in for a signed-in person only: a sign-in or a sign-out is told to the relay
let cloudToken = share?.cloudToken() ?? null;
share?.on(() => {
  const t = share.cloudToken();
  if (t === cloudToken) return;
  cloudToken = t;
  bridge.relink();
});
/** The agent worked on in the cloud while this tab was away: its project, as one step that Undo takes back. */
async function cloudWork({ doc, calls, base, opened }) {
  try {
    const next = parseDoc(await gunzipText(doc));
    if (editor || draft || mover) throw Error('Finish your edit and reconnect to sync.');
    const before = store.state.doc;
    const local = await gzipText(serializeDoc(before));
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(local));
    const hash = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
    if (before !== store.state.doc) throw Error('The local project changed. Reconnect to sync.');
    // the same work again (the connection broke before the relay heard that it came in): only the time it came differs
    const content = (d) => {
      const x = JSON.parse(serializeDoc(d));
      delete x.meta.modified;
      return JSON.stringify(x);
    };
    const same = local === doc || content(next) === content(before);
    const conflict = !same && hash !== base;
    if (conflict) keepConflict(hash, local);
    if (!same && !store.commit(next, 'The agent, in the cloud')) {
      keepConflict(hash, local);
      store.open(next);
    }
    if (same) store.save(); // the relay lets go of its copy once this returns true: this browser is to have it now
    if (store.state.saveError) throw Error(store.state.saveError);
    const previous = share?.opened();
    if (opened && previous?.id === opened.id) share.setOpened({ ...previous, version: opened.version, base: opened.base });
    toast(conflict ? 'Both copies changed. Cloud work is open. Download your previous local copy under Connect.'
      : `While this tab was away, your agent worked on in the cloud: ${calls} ${calls === 1 ? 'command' : 'commands'}.${same ? '' : ' Undo takes it back.'}`);
    return true;
  } catch (e) {
    toast('Cloud sync paused. Both copies are kept. ' + e.message);
    return false;
  }
}
const clock = (d) => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const clockS = (d) => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
/** The last commands an agent gave, newest first: "21:14:05 extrude", "21:14:09 fillet (refused)". */
const recentLines = (b, most = 8) => [...b.recent].reverse().slice(0, most).map((c) => ({ ok: c.ok, text: `${clockS(c.at)}  ${c.name}${c.ok ? '' : '  (refused)'}` }));
function bridgeStatus(b) {
  if (b.status === 'on' && b.away) return 'Connected. Your agent is working in the cloud; this tab gets the work when it is done.';
  if (b.status === 'on')
    return b.last
      ? `Connected. Last command: ${b.last.name} at ${clock(b.last.at)} (${b.calls} so far).`
      : b.seenAt
      ? `Connected. An MCP client looked at ${clock(b.seenAt)}.`
      : 'Connected. Waiting for an MCP client.';
  if (b.status === 'connecting') return 'Connecting…';
  if (b.status === 'retrying') return b.note;
  return b.note || 'Not connected.';
}
/** The address of the page that watches this tab: for a headset or a phone. The code is behind the #, which is
 *  not sent to the server the page comes from. A relay on this machine (development) goes along. */
function secondAddress(b) {
  const u = new URL('view.html', location.href),
    own = new URLSearchParams(location.search).get('bridge');
  u.search = own ? '?bridge=' + encodeURIComponent(own) : '';
  u.hash = b.code;
  return u.href;
}
/** Draws a QR code of a text on a canvas; false when the code that makes them could not be had. */
async function drawQR(canvas, text) {
  try {
    const { default: qrcode } = await import('https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/+esm');
    const qr = qrcode(0, 'L'); // the fewest squares: a headset's camera sees it small
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount(),
      quiet = 3,
      g = canvas.getContext('2d');
    canvas.width = canvas.height = n + 2 * quiet;
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.fillStyle = '#10292c';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) g.fillRect(c + quiet, r + quiet, 1, 1);
    canvas.dataset.text = text;
    return true;
  } catch {
    canvas.hidden = true;
    return false;
  }
}
/** In the Connect dialog: how another device comes to see this model. */
function secondSeat(b) {
  if (b.status !== 'on') return '';
  if (!b.viewing) return '<p class="bridge-note">A headset or a phone cannot watch this tab yet: the relay it is connected to is an older one.</p>';
  const viewers = `<p id="bridge-viewers">${b.viewers ? `${b.viewers} ${b.viewers === 1 ? 'device is' : 'devices are'} watching.` : 'Nobody is watching.'}</p>`;
  // The code holds this tab's address: a screen shared, a photo or a look over the shoulder would be enough to
  // use it. It is drawn only when the person asks for it, and hidden again when the dialog closes.
  if (!qrShown)
    return `<div class="bridge-second"><p><b>See it on another device</b>: a headset or a phone shows this model as it is here. It needs a code that holds this tab's address, so show the code only where nobody else can see it. <button class="start-link" data-modal="show-qr" title="Show the QR code and address of the watching page. They are hidden again when this dialog closes.">Show code for the watching page</button></p>${viewers}</div>`;
  const address = secondAddress(b);
  return `<div class="bridge-second"><canvas id="bridge-qr" width="1" height="1" title="Scan this with the headset or a phone. Click to make it big: a headset's camera needs that."></canvas><div>
    <p><b>See it on another device</b>: a headset or a phone opens this address and shows this model as it is here, at its real size in a headset. It can point, measure and cut the model open; it cannot change it.</p>
    <input id="bridge-second" readonly value="${esc(address)}" title="The address of the page that watches this tab. Treat it like a password: it holds the same code." />
    <p><span id="bridge-qr-help">Click the code to show it over the whole screen: a headset's camera reads it best that way.</span> <button class="start-link" data-modal="hide-qr" title="Hide the code and the address of the watching page">Hide code</button></p>
    ${viewers}</div></div>`;
}
/** In the Connect dialog: a deletion of a cloud copy that the server has not taken yet (src/api/bridge.js). */
function forgetLine(b) {
  if (!b.forgetting) return '';
  const others = b.forgetting - (b.forgettingThis ? 1 : 0),
    what =
      b.forgettingThis && !others ? 'The cloud copy of this address'
      : b.forgettingThis ? `The cloud copies of this address and ${others} earlier ${others === 1 ? 'one' : 'ones'}`
      : others === 1 ? 'The cloud copy of the old address'
      : `The cloud copies of ${others} earlier addresses`,
    are = b.forgetting === 1 ? 'is' : 'are';
  if (b.forgetBusy && !b.forgetWhy) return `<p class="bridge-note bridge-forget" role="status">${what}: deleting…</p>`;
  const why =
    b.forgetWhy === 'signin'
      ? 'Sign in under Folders as the account that used it. The copy may still be accessible at that address.'
      : b.forgetWhy === 'refused'
      ? 'The server refused the request. The address may still work.'
      : b.forgetWhy === 'later'
      ? "The server's cloud is off just now, so it cannot be deleted yet. It is deleted as soon as the cloud is back."
      : b.forgetWhy === 'unsynced'
      ? "The cloud worked on this project while the tab was away, and that work could not be brought in here, so nothing is deleted yet. Finish any edit, then try again."
      : 'This tab will retry when it reaches the server. The address may still work.';
  return `<p class="bridge-note bridge-forget" role="status"><b>${what} ${are} not deleted yet.</b> ${why} <button class="start-link" data-modal="forget-retry" title="Try to reach the server and delete it now">Try again</button></p>`;
}
/** The cloud stands in for this tab when it is away: offered by the relay, signed in, and not turned off. */
const cloudOn = (b) => (b.offered || b.status !== 'on') && b.cloud && !!share?.signedIn(); // not connected: whether the relay has one is not known
/** In the Connect dialog, where the relay has a cloud: whether it stands in for this tab when the tab is away. */
function cloudChoice(b) {
  if (!b.offered) return '';
  if (!share?.signedIn())
    return `<p class="bridge-cloud-offer"><b>Keep working when this tab is away</b>: signed in, your agent works on in the cloud when this tab is closed, asleep or in the background on a phone, and this tab gets the work when it is back. <button class="start-link" data-modal="signin" title="Sign in through vibedit.app: the same sign-in as your folders">Sign in</button></p>`;
  return `<label class="bridge-cloud" title="Your agent works on when this tab is closed, asleep or in the background: on the server, on a copy of this project"><input type="checkbox" data-modal="cloud" ${b.cloud ? 'checked' : ''} title="Let the cloud stand in for this tab" />
    <span><b>Keep working when this tab is away</b>: The server can read your model and links given to the agent. It stores your model and private cloud exports unencrypted. Changes sync when you return. If both copies changed, the cloud version opens and you can download the local copy.</span></label>${
    b.status === 'on' && b.cloud && !b.standIn ? '<p class="bridge-note">The server did not take your sign-in for this: sign out and in again under Folders.</p>' : ''
  }<p class="bridge-note">This tab requests deletion when you turn this off, sign out or choose Disconnect or New address. If the server's cloud is off, the deletion waits until it is back. Another tab that still has this address can upload its local project under it again. Check for copies from lost addresses under <button class="start-link" data-modal="copies" title="List the cloud copies kept for your sign-in: download, open or delete them, also those of addresses this browser no longer has">Your cloud copies</button>.</p>`;
}
function connectBody(b) {
  const cloud = cloudOn(b);
  return `<p id="bridge-status" class="bridge-status ${b.status}"><i></i>${esc(bridgeStatus(b))}</p>
    ${forgetLine(b)}
    <label class="bridge-address" title="Private address for your MCP client.${cloud ? ' With the cloud on, it also works while this tab is away.' : ''}">The address of this tab
      <input id="bridge-address" readonly value="${esc(b.address)}" title="The address of this tab for an agent. Treat it like a password." /></label>
    <ol>
      <li>Choose <b>${b.status === 'off' ? 'Connect' : 'Copy address'}</b> below. Keep this tab open${cloud ? ', or let the cloud work on while it is away' : ' while you work'}.</li>
      <li>Give the address to your agent: <button class="start-link" data-modal="agent-copy" title="Copies the address with a note that says what it is: an agent that can add an MCP server adds it, one that cannot says where it goes">Copy for your agent</button> and paste it into its chat. An agent that can add an MCP server itself does; in a chat app it says where to put the address.</li>
      <li>Ask the agent to build or change something in CoreCAD. You see every change here, and Undo takes it back.</li>
      <li>Say <b>this</b> or <b>here</b>: the agent can see what you have clicked, and what your mouse last rested on (it is marked with a ring).</li>
    </ol>
    ${
      b.recent.length
        ? `<p>What the agent did last, newest first:</p><ul class="bridge-recent">${recentLines(b)
            .map((c) => `<li class="${c.ok ? '' : 'refused'}">${esc(c.text)}</li>`)
            .join('')}</ul>`
        : ''
    }
    ${cloudChoice(b)}
    ${conflicts().map((key, i) => `<p class="bridge-note">Earlier local copy ${i + 1} · <button class="start-link" data-modal="recover-${key}">Download</button> · <button class="start-link" data-modal="discard-${key}">Delete</button></p>`).join('')}
    ${secondSeat(b)}
    <p class="bridge-note">To watch a tab that is open on another computer from this device, open <a href="view.html" title="The page that watches a CoreCAD tab: it reads the code of that tab's Connect dialog through a camera, or takes its address">the watching page</a>.</p>
    <p class="bridge-note">Whoever has this address can read and change this model${cloud ? ', also while this tab is closed, because the cloud is on' : ' while this tab is connected'}. Commands pass through vibedit.app, and the agent (and whoever runs it) sees the model.${b.forgetting ? '' : ' Choose <b>New address</b> to stop using this one in this tab.'}</p>`;
}
function openConnect() {
  const b = bridge.state,
    on = b.status !== 'off';
  // a fresh dialog, or a new address: the code of the watching page is hidden again
  if (modal?.kind !== 'connect' || qrFor !== b.code) {
    qrShown = false;
    id('qr-big')?.remove();
    if (qrFor !== b.code) qrMade.clear(); // the code of an old address is not kept drawn
  }
  // a new address, or a deletion that has to wait: shown from the top, where the warning stands
  if (qrFor !== b.code || (b.forgetting && !forgetSeen)) modal && (modal.title = null);
  forgetSeen = !!b.forgetting;
  qrFor = b.code;
  showModal(
    'Connect an agent',
    connectBody(b),
    `<button data-modal="renew" title="Give this tab a new address${cloudOn(b) ? '. The old address may still work if a cloud copy remains or returns' : ''}">New address</button><button data-modal="copy" title="Copy the address to the clipboard">Copy address</button><button data-modal="toggle" class="${on ? '' : 'primary'}" title="${
      on ? 'Stop letting an MCP client use this tab' : 'Connect this tab to the bridge, so an MCP client with the address can use it'
    }">${on ? 'Disconnect' : 'Connect'}</button><button data-modal="close" class="${on ? 'primary' : ''}" title="Close this dialog · Esc">Close</button>`,
    (action) => {
      if (action === 'toggle') bridge.state.status === 'off' ? bridge.connect() : bridge.disconnect();
      else if (action === 'renew') bridge.renew();
      else if (action === 'copy') copyAddress();
      else if (action === 'agent-copy') copyAddress(true);
      else if (action.startsWith('recover-') || action.startsWith('discard-')) {
        const key = action.slice(8);
        if (!conflicts().includes(key)) return;
        if (action.startsWith('recover-')) gunzipText(localStorage.getItem(key)).then((text) => {
          const d = parseDoc(text);
          download(projectBlob(d), filename(d) + ' (earlier copy).corecad');
        });
        else if (confirm('Delete this saved local copy permanently?')) {
          localStorage.removeItem(key);
          openConnect();
        }
      }
      else if (action === 'cloud') bridge.setCloud(!bridge.state.cloud);
      else if (action === 'show-qr' || action === 'hide-qr') {
        qrShown = action === 'show-qr';
        if (!qrShown) id('qr-big')?.remove();
        openConnect();
        setTimeout(() => {
          $(`#modal-root [data-modal="${qrShown ? 'hide-qr' : 'show-qr'}"]`)?.focus({ preventScroll: true });
          $('#modal-root .bridge-second')?.scrollIntoView({ block: qrShown ? 'start' : 'nearest' });
        });
      } else if (action === 'forget-retry') bridge.retryForget();
      else if (action === 'signin') share?.signIn();
      else if (action === 'copies') openCopies();
      else closeModal();
    },
    true
  );
  modal.kind = 'connect';
  // the QR code is made once for an address: the dialog is drawn again whenever the connection has news
  const slot = id('bridge-qr');
  if (slot) {
    const text = secondAddress(b),
      have = qrMade.get(text);
    if (have) slot.replaceWith(have);
    else
      drawQR(slot, text).then((ok) => {
        if (ok) return qrMade.set(text, slot);
        const help = id('bridge-qr-help');
        if (help) help.textContent = 'The QR code could not be made here: copy the address above instead.';
      });
    // a headset's camera needs it big: a click shows it over the whole page, and another takes it away
    id('bridge-qr').onclick = () => {
      const big = document.createElement('div'),
        copy = document.createElement('canvas'),
        from = id('bridge-qr');
      big.id = 'qr-big';
      big.className = 'qr-big';
      big.title = 'Look at this with the headset or a phone. Click to make it small again.';
      copy.width = from.width;
      copy.height = from.height;
      copy.getContext('2d').drawImage(from, 0, 0);
      big.append(copy);
      big.onclick = () => big.remove();
      document.body.append(big);
    };
  }
}
const qrMade = new Map();
/** The signed-in person's cloud copies (t551): each address they used with the cloud, also ones this browser has
 *  lost. Download it, open it here (one undo step), or request deletion of the stored copy. */
async function openCopies(list = null, error = '') {
  const show = (body) =>
    showModal(
      'Your cloud copies',
      body,
      '<button data-modal="back" title="Back to the connection">Back</button><button data-modal="close" class="primary" title="Close this dialog · Esc">Close</button>',
      copiesAction,
      true
    );
  if (!list && !error) {
    show('<p class="bridge-status connecting" role="status"><i></i>Asking the server…</p>');
    modal.kind = 'copies';
    try {
      const [answer, mine] = await Promise.all([bridge.copies('list'), bridge.copyId()]);
      list = (answer.copies ?? []).map((c) => ({ ...c, mine: c.id === mine }));
      list.restDays = Math.round((answer.dormantAfterMs ?? 0) / 86400000);
    } catch (e) {
      error = e.message;
    }
    if (modal?.kind !== 'copies') return; // closed meanwhile
  }
  copiesShown = list ?? [];
  const day = (t) => new Date(t).toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' });
  const rows = (list ?? [])
    .filter((c) => /^[0-9a-f]{32}$/.test(c.id))
    .map((c) => {
      const exports = Number(c.exports) || 0;
      const notes = [
        c.mine ? 'this address' : '',
        c.connected ? 'a tab is connected' : '',
        c.resting ? 'resting: its address does nothing until its tab connects again' : '',
        c.fresh ? 'has cloud work no tab has yet' : '',
      ].filter(Boolean);
      return `<li class="cloud-copy"><b>${esc(c.name || 'Untitled')}</b> · last used ${esc(day(c.at))} · ${Math.max(1, Math.round(c.bytes / 1024))} KB${exports ? ` · ${exports} ${exports === 1 ? 'export' : 'exports'}` : ''}${
        notes.length ? `<span class="hint">${esc(notes.join(' · '))}</span>` : ''
      }<span class="copy-actions"><button class="start-link" data-modal="copy-get-${c.id}" title="Download this project as a .corecad file">Download</button><button class="start-link" data-modal="copy-open-${c.id}" title="Open this project here, in place of the one open now (Undo takes it back). Save it under Folders to keep it there.">Open here</button>${
        c.mine
          ? '</span><span class="hint">To request deletion of this copy, go Back and uncheck "Keep working when this tab is away".</span>'
          : `<button class="start-link copy-delete" data-modal="copy-delete-${c.id}" title="Delete this copy and its exports. Its address is not used again: a tab that still has it keeps its local project and gets a new address.">Delete</button></span>`
      }</li>`;
    })
    .join('');
  show(
    error
      ? `<p class="bridge-note" role="alert">${esc(error)}</p>`
      : `<p class="copies-intro">This list includes copies for addresses you may have lost. Download a project before deleting it if you want to keep it. A deleted copy's address is not used again: a tab that still has it keeps its local project and gets a new address.${
          list.restDays ? ` After ${list.restDays} days of inactivity, the address rests until its tab reconnects. The server keeps the project.` : ''
        }</p>${rows ? `<ul class="bridge-recent cloud-copies">${rows}</ul>` : '<p class="hint">None.</p>'}`
  );
  modal.kind = 'copies';
}
let copiesShown = [];
async function copiesAction(action) {
  if (action === 'back') return closeModal(), openConnect();
  const m = /^copy-(get|open|delete)-([0-9a-f]{32})$/.exec(action);
  if (!m) return closeModal();
  const [, op, id] = m,
    c = copiesShown.find((x) => x.id === id);
  if (!c) return;
  try {
    if (op === 'delete') {
      const also = [
        c.fresh ? 'It has cloud work that no tab has yet: that work is lost too.' : '',
        c.connected ? 'A tab is connected to it: that tab is disconnected and gets a new address.' : '',
      ].filter(Boolean);
      if (!confirm(`Delete the cloud copy "${c.name || 'Untitled'}" and its exports? Download the project first if you want to keep it. Its address is not used again: a tab that still has it keeps its local project and gets a new address.${also.length ? '\n\n' + also.join('\n') : ''}`)) return;
      await bridge.copies('delete', id);
      toast('The server reports deletion. A tab that still has its address keeps its local project and gets a new address.');
      return openCopies();
    }
    const { doc, name } = await bridge.copies('get', id);
    const d = parseDoc(await gunzipText(doc));
    if (op === 'get') return download(projectBlob(d), filename(d) + ' (cloud copy).corecad');
    if (editor || draft || mover) return toast('Finish your edit first.');
    if (!confirm(`Open "${name || 'Untitled'}" here, in place of the project open now? Undo takes it back.`)) return;
    if (!store.commit(d, 'A cloud copy, opened')) {
      // it cannot be an undo step: the project open now is kept under Connect for download, as with cloud sync
      if (!confirm('This project cannot be opened as an undo step. Open it anyway? The project open now is kept under Connect, to download.')) return;
      const local = await gzipText(serializeDoc(store.state.doc));
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(local));
      keepConflict(Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join(''), local);
      store.open(d);
    }
    closeModal();
    toast('The cloud copy is open. Save it under Folders to keep it there.');
  } catch (e) {
    toast('Could not do it: ' + e.message);
    if (modal?.kind === 'copies') openCopies(); // the list as it is now
  }
}
let forgetSeen = false; // the Connect dialog has shown a waiting deletion: from then on it keeps its scroll
let qrShown = false, // the person asked to see the watching page's code in this dialog
  qrFor = ''; // for this code
/** What is pasted into an agent's chat: the address and what it is, so that the agent adds it itself or, where
 *  it cannot, says where it goes. No list of agents and their menus here, to go out of date. */
const agentMessage = (b) =>
  `Connect to my CoreCAD tab (a CAD program open in my browser), so that you can build and change 3D parts in it while I watch. It is a remote MCP server: Streamable HTTP, no sign-in, at\n\n${b.address}\n\nIf you can add an MCP server yourself (a command such as "mcp add", or your MCP settings), add it under the name "corecad" and use its tools. If you cannot, tell me in a few words where to add it as a custom connector in the app I am using you in. It works while that tab is connected${
    b.standIn ? ', and goes on in the cloud when the tab is away' : ''
  }.`;
/** Copies this tab's address, or with `forAgent` the message for an agent's chat that holds it. */
function copyAddress(forAgent = false) {
  const b = bridge.state,
    text = forAgent ? agentMessage(b) : b.address;
  if (!navigator.clipboard) return toast('Could not copy: select the address and copy it yourself.');
  navigator.clipboard.writeText(text).then(
    () => toast(forAgent ? 'Copied, with a note that tells the agent what it is: paste it into its chat.' : 'The address of this tab is copied.'),
    () => toast('Could not copy: select the address and copy it yourself.')
  );
}
const narrow = matchMedia('(max-width: 760px)'); // where style.css makes the tree a drawer
/** Opens or closes the tree of parts where it is a drawer (a phone). Closed it is inert, at once and not when
 *  it has slid out: Tab passes it, and the button that opens it takes the focus that was in it. */
function setTree(open) {
  const tree = $('.browser'),
    toggle = id('tree-toggle'),
    away = narrow.matches && !open;
  document.body.classList.toggle('tree-open', open);
  toggle.setAttribute('aria-expanded', String(open));
  if (away && tree.contains(document.activeElement)) toggle.focus({ preventScroll: true });
  tree.inert = away;
}
// The window became narrow or wide. A number being typed in the tree stays in sight: a lost focus would drop it.
narrow.addEventListener('change', () =>
  setTree(document.body.classList.contains('tree-open') || (narrow.matches && !!document.activeElement?.closest?.('.number-editor')))
);
setTree(false);
// Tabbing into the view (in either direction) must not leave the drawer over the focus.
id('viewport').addEventListener('keyup', (e) => {
  if (e.key === 'Tab' && narrow.matches && document.body.classList.contains('tree-open')) setTree(false);
});
// a finger or a click on the model closes the drawer
document.addEventListener('pointerdown', (e) => {
  if (document.body.classList.contains('tree-open') && e.target.closest?.('#viewport')) setTree(false);
});
let startShown = '';
/** The start screen of an empty project. CoreCAD works best with an agent at the controls, so connecting
 *  one comes first there: three steps, with this tab's own address once it is connected. A person who
 *  draws by hand has the planes under them. Where no relay is offered, only the planes are shown. */
function renderStart(b) {
  const box = id('agent-start'),
    offered = BRIDGE_LIVE || bridgeAsked || b.wanted;
  id('welcome').classList.toggle('no-agent', !offered);
  if (!box || !offered) return;
  // an agent has come: the steps to bring one are done, and the model is what matters now
  if (!startAway && agentHere(b)) {
    startAway = true;
    const shown = !id('welcome').hidden;
    renderWelcome();
    if (shown) toast('Your agent is connected: ask it for a part.');
  }
  const off = b.status === 'off',
    on = b.status === 'on',
    said = off ? b.note || 'Not connected yet: copying connects it.' : bridgeStatus(b),
    key = [b.status, b.address, said].join('|');
  if (key === startShown) return; // drawn again only when it changes: an address being selected stays selected
  startShown = key;
  box.innerHTML = `<button class="start-close" data-action="close-start" aria-label="Close" title="Put the start screen away. Connect in the bar has the connection; the toolbar has everything to start by hand.">×</button><ol>
    <li class="${on ? 'done' : 'now'}"><b>Copy the address of this tab</b>, and keep the tab open while you work.
      <span class="start-address"><input id="start-address" readonly value="${esc(b.address)}" title="The address of this tab for an agent. Treat it like a password: whoever has it can change the model in this tab while it is connected." /><button class="primary" data-action="start-copy" title="Copies the address with a note that tells the agent what it is${
        off ? ', and connects this tab so that the address works' : ''
      }">Copy for your agent</button></span>
      <span class="bridge-status ${b.status}"><i></i>${esc(said)}${
        off ? ' <button class="start-link" data-action="start-connect" title="Your agent has this address already: connect without copying">Connect only</button>' : ''
      }</span></li>
    <li class="${on ? 'now' : ''}"><b>Paste it into your agent's chat</b>: Claude, ChatGPT, Cursor, Codex, or any other that speaks MCP. One that can add an MCP server itself does so; in a chat app it tells you where the address goes <span class="nowrap">(<button class="start-link" data-action="start-copy-address" title="Copy only the address, for a connector's address field">copy the address only</button>).</span></li>
    <li><b>Ask for a part</b>: “a wall hook for a 12 mm rod, with two screw holes”. Click a face and say <b>this</b>. Undo takes back any step.</li>
  </ol>`;
}
let agentTimer = null;
/** Says when an agent is at work in the model: a frame round the view, a line that says what it does
 *  (and, held over, what it did last), and the Connect button. It stays for a while after a command:
 *  an agent thinks between commands. */
function renderAgent(b) {
  const a = activity(b, READS),
    pill = id('agent');
  agentBusy = b.busy > 0;
  renderAgentUndo();
  clearTimeout(agentTimer);
  id('viewport').classList.toggle('agent-active', !!a);
  pill.hidden = !a;
  if (!a) return null;
  pill.className = 'agent' + (a.busy ? ' busy' : '');
  pill.lastChild.textContent = a.text;
  pill.title = `An agent is at work in this model. What it did last, newest first:\n${recentLines(b).map((c) => c.text).join('\n')}\nClick for the connection.`;
  // When nothing more is asked, the line goes away by itself.
  if (a.until) agentTimer = setTimeout(() => renderBridge(bridge.state), Math.max(50, a.until - Date.now() + 30));
  return a;
}
function renderBridge(b) {
  const button = id('connect-button'),
    working = renderAgent(b);
  if (button) {
    button.hidden = !(BRIDGE_LIVE || bridgeAsked || b.wanted);
    button.className = 'connect-button ' + b.status + (working ? ' working' : '');
    button.lastChild.textContent = working ? 'Agent working' : b.status === 'on' ? 'Connected' : 'Connect';
  }
  renderStart(b);
  if (modal?.kind === 'connect') openConnect();
  view.dirty(); // the ring on what is pointed at is drawn while connected
}
renderBridge(bridge.state);
bridge.resume();

// ---- a newer CoreCAD is published: say so, and get all of it (src/update.js)
let updateReady = null, // the published build, when it is not the one this tab runs
  updateChecked = 0;
/** Looks what is published. `read`: where its version.js comes from (tests); without it, at most once a minute. */
async function checkUpdate(read) {
  if (!read && Date.now() - updateChecked < 60000) return updateReady;
  updateChecked = Date.now();
  const stamp = await published(read);
  if (stamp) {
    updateReady = stamp.build !== BUILD ? stamp.build : null;
    id('update-button').hidden = !updateReady;
  }
  return updateReady;
}
function reloadApp() {
  id('update-button').disabled = true;
  toast('Getting the newest CoreCAD…');
  return freshReload();
}
if (!new URLSearchParams(location.search).has('test')) {
  // A tab that stays open for days, and one reloaded while the browser still kept older files.
  setTimeout(checkUpdate, 4000);
  setInterval(() => document.visibilityState === 'visible' && checkUpdate(), 180000);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && checkUpdate());
}
// Inspection and coordinate helpers for browser automation, and the commands. The modelling
// tests in tools/e2e.py edit with actual pointer/key events; tools/e2e_api.py uses the commands.
// Folders (the explorer of shared folders and files), and a link to a shared folder or file that the
// page was opened with (#shared=...).
const shareDialog = share
  ? createExplorer(share, {
      showModal,
      closeModal,
      toast,
      run: api.run,
      setKind: (k) => modal && (modal.kind = k),
      projectEmpty: () => asItCame() || (!store.state.doc.parts.length && !store.state.doc.features.length),
    })
  : null;
if (share) {
  id('shared-button').hidden = false;
  share.on(() => {
    renderBrowser();
    renderSaveState(store.state);
  });
  // which versions the linked imports show, and whether a newer one is out
  let checking = null;
  const links = () => store.state.doc.parts.filter((p) => p.source).map((p) => p.source.link);
  store.subscribe(() => {
    clearTimeout(checking);
    checking = setTimeout(() => share.check(links()), 500);
  });
  setInterval(() => document.hidden || share.check(links()), 120_000);
  // a link opened in this tab: when the page loads with it, or put into the address of a tab that is open
  const arrived = () => {
    const link = new URLSearchParams(location.hash.slice(1)).get('shared');
    if (!link) return;
    // the link is not left in the address bar, nor in the history of this tab
    history.replaceState(null, '', location.pathname + location.search);
    if (modal && modal.kind !== 'shared') closeModal();
    shareDialog.open(link);
  };
  if (!isOldAddress()) {
    window.addEventListener('hashchange', arrived);
    arrived();
  }
}
if (exampleComing) openExample(true);
// At the old address, in a browser that still keeps work there: only the move to the new one is offered.
if (isOldAddress())
  import('./moved.js').then(({ moveAway }) =>
    moveAway({ projectText: () => (store.state.saveError ? serializeDoc(store.state.doc) : null), bridge, esc, download })
  );
// Work moved here from the old address (src/move-in.js, another window): a tab with nothing of its own opens it.
// In another one it is under Connect, also when this tab saves over it.
window.addEventListener('storage', (e) => {
  if (e.key !== ARRIVED || !e.newValue) return;
  if (!editor && !draft && !mover && (asItCame() || (!store.state.doc.parts.length && !store.state.doc.features.length))) location.reload();
  else toast('Your work from the old address is here, under Connect: Earlier local copy.');
});
window.corecad = {
  /** This tab's build (src/version.js). checkUpdate(read) looks what is published: the newer build, or null. */
  version: BUILD,
  checkUpdate: (read) => checkUpdate(read ?? (() => fetch(new URL('./version.js', import.meta.url), { cache: 'no-store' }).then((r) => r.text()))),
  commands: api.commands,
  tools: api.tools,
  run: api.run,
  get bridge() {
    return bridge.state;
  },
  get doc() {
    return structuredClone(store.state.doc);
  },
  get build() {
    return store.state.build;
  },
  get sketch() {
    return editor?.feature ?? null;
  },
  get dof() {
    return editor?.analysis.dof;
  },
  get editing() {
    return !!(editor || draft || mover);
  },
  get parts() {
    return structuredClone(store.state.doc.parts);
  },
  get selectedPart() {
    return selectedPart;
  },
  /** The joint handles shown, the chosen part's own first, where to take hold of each on the page:
   *  [{ part, kind, own, x, y, ahead, value }]: `ahead` is 40° further round (a ring: the way a positive turn
   *  goes) or 10 mm further along (an arrow). */
  get jointHandles() {
    const r = view.canvas.getBoundingClientRect();
    return jointHandles().map((h) => {
      const n = h.kind === 'ring' ? Math.round((h.ring.points.length - 1) * 0.12) : 0,
        at = h.kind === 'ring' ? h.ring.points[n] : [(h.arrow.a[0] + 3 * h.arrow.b[0]) / 4, (h.arrow.a[1] + 3 * h.arrow.b[1]) / 4],
        ahead = h.kind === 'ring' ? h.ring.points[n + 8] : VM.project(view.view, view.vp, VM.add(h.at, VM.mul(h.along, 10 + (3 / 4) * (h.own ? 70 : 52) * view.mmPerPx)));
      return { part: h.part, kind: h.kind, own: h.own, x: at[0] + r.left, y: at[1] + r.top, ahead: [ahead[0] + r.left, ahead[1] + r.top], value: jointDrag?.id === h.part ? jointDrag.value : h.value };
    });
  },
  /** The chosen part's own joint handle (as in jointHandles), or null. */
  get jointHandle() {
    const h = this.jointHandles[0];
    return h?.own ? h : null;
  },
  /** The numbers drawn on the model, with where each is on the page: [{ feature, key, text, value, what, x, y, editable }]. */
  get dimensions() {
    view.snapshot(); // drawn now, so that the list is of this moment
    const r = view.canvas.getBoundingClientRect();
    return dimLabels.map(({ box, d }) => ({ feature: d.feature, key: d.key, text: d.text, value: d.value, what: d.what, x: box.x + box.w / 2 + r.left, y: box.y + box.h / 2 + r.top, editable: !!d.edit }));
  },
  /** What the line under the view bar says about the selection. */
  get measured() {
    return selectionNote();
  },
  /** Every value drawn on the model right now: [{ text, kind }], kind 'driving', 'reference', 'measure', 'pointed' or
   *  'chosen'; and 'caption': what the number under the mouse is. */
  get numbers() {
    view.snapshot();
    return structuredClone(drawnNumbers);
  },
  /** The face or edge the mouse last rested on, if it is still there: { type, body, face | edge, point, world, when }. */
  get pointed() {
    return structuredClone(stillThere(pointed));
  },
  /** The part being placed, as it would be kept; null when none is. */
  get moving() {
    return mover ? structuredClone(partById(mover.doc, mover.id)) : null;
  },
  /** The rings of the part being placed: [{ axis, facing, points: [[x, y, angle], ...] }], in page coordinates;
   *  angle in radians, growing the way a turn about that axis goes. */
  get rings() {
    if (!mover) return null;
    const r = view.canvas.getBoundingClientRect();
    return moveRings().map(({ axis, facing, points }) => ({ axis, facing, points: points.map(([x, y, t]) => [x + r.left, y + r.top, t]) }));
  },
  /** The arrows of the part being placed, in page coordinates: [{ axis, a, b }]. */
  get arrows() {
    if (!mover) return null;
    const r = view.canvas.getBoundingClientRect();
    return moveArrows().map(({ axis, a, b }) => ({ axis, a: [a[0] + r.left, a[1] + r.top], b: [b[0] + r.left, b[1] + r.top] }));
  },
  /** What is drawn: every body with the part it shows and where it stands (twelve numbers, row order). */
  get scene() {
    return sceneFor(store.state.build?.bodies).map(({ mesh, faceColors, ...b }) => ({ ...b, colors: [...faceColors] }));
  },
  get busy() {
    return store.state.busy;
  },
  get settled() {
    return !store.state.busy && !previewTimerPending();
  },
  get selection() {
    return structuredClone(editor?.selection ?? selection);
  },
  screen(p) {
    const r = view.canvas.getBoundingClientRect(),
      q = editor ? view.screen(p) : view.project(p);
    return [q[0] + r.left, q[1] + r.top];
  },
  get viewport() {
    return view.view;
  },
  /** The view cube: { box: { x, y, size }, hot, turning } in page coordinates, or null while it is away; and
   *  viewCubeAt(id), the point of the page on a side, edge or corner of it ('top', 'top-front', 'home'). */
  get viewCube() {
    const r = view.canvas.getBoundingClientRect(),
      { box, hot, turning } = view.cube;
    return box && { box: { ...box, x: box.x + r.left, y: box.y + r.top }, hot, turning };
  },
  viewCubeAt(name) {
    const r = view.canvas.getBoundingClientRect(),
      p = view.cube.at(name);
    return p && [p[0] + r.left, p[1] + r.top];
  },
  /** How the model is looked at: { camera, section, xray }. */
  /** The headset on this page, for the tests: whether it is on, how big the model stands, and where in the room a
   *  hand has to point at the plate's switches and the joints' handles (view/xr.js, room). */
  get headset() {
    return { on: view.xr.active, scale: view.xr.scale, ...view.xr.room };
  },
  get looking() {
    return structuredClone(looking());
  },
  /** Current interference inspection state (null when off). */
  get interference() {
    if (!interference) return null;
    return {
      status: interference.status,
      count: interference.pairs.length,
      unchecked: structuredClone(interference.unchecked ?? []),
      totalVolume: interference.totalVolume,
      checkedSolids: interference.checkedSolids,
      checkedPairs: interference.checkedPairs,
      activeIndex: interference.activeIndex,
      pairs: interference.pairs.map(({ mesh, ...p }) => structuredClone(p)),
    };
  },
  /** Current clearance analysis state (null when off). */
  get clearance() {
    return clearance && structuredClone({ ...clearance, count: clearance.pairs.length });
  },
  /** What Holes lists and what is chosen in it (null when off). */
  get holes() {
    return holes && structuredClone({ part: holes.part, active: holes.active, chosen: chosenHoles().map((h) => h.id), ...holes.res });
  },
  /** The arrow on the cut, in page coordinates: { a, b }; null when the model is whole. */
  get sectionArrow() {
    const arrow = sectionArrow();
    if (!arrow) return null;
    const r = view.canvas.getBoundingClientRect();
    return { a: [arrow.a[0] + r.left, arrow.a[1] + r.top], b: [arrow.b[0] + r.left, arrow.b[1] + r.top] };
  },
  /** The id of the body whose cut surface is at a point of the page, or null. */
  cutAt(p) {
    const r = view.canvas.getBoundingClientRect();
    return view.cutAt(p[0] - r.left, p[1] - r.top);
  },
  get draft() {
    return draft?.feature ?? null;
  },
  /** The bubbles of the notes in the view as last drawn, in page coordinates: [{ id, x, y, w, h }]; and the note selected. */
  get bubbles() {
    const r = view.canvas.getBoundingClientRect();
    return noteBoxes.map((b) => ({ id: b.id, x: b.box.x + r.left, y: b.box.y + r.top, w: b.box.w, h: b.box.h }));
  },
  get selectedNote() {
    return selectedNote;
  },
  get noting() {
    return noting;
  },
  /** Live mechanism playback preview state, or null when idle. */
  get animation() {
    if (!anim) return null;
    return {
      part: anim.partId,
      playing: anim.playing,
      speed: anim.speed,
      mode: anim.mode,
      value: anim.value,
      value0: anim.value0,
      moved: anim.moved,
    };
  },
  /** Live 3D print overhang analysis summary, or null when off. */
  get overhang() {
    if (!overhang || !overhangResult) return null;
    const { byBody, ...summary } = overhangResult;
    return { ...summary, bodyCount: byBody.size, orientations: structuredClone(orientations) };
  },
  /** Live 3D print wall thickness analysis summary, or null when off. */
  get thickness() {
    if (!thickness || !thicknessResult) return null;
    const { byBody, ...summary } = thicknessResult;
    return { ...structuredClone(summary), bodyCount: byBody.size };
  },
  /** Live local wall thickness under the pointer while Thin walls is active, or null. */
  get thicknessHover() {
    return structuredClone(thicknessHover);
  },
  /** Live draft angle analysis summary, or null when off. */
  get draftAngle() {
    if (!draftAngle || !draftAngleResult) return null;
    const { byBody, ...summary } = draftAngleResult;
    return { ...structuredClone(summary), bodyCount: byBody.size };
  },
  /** The draft angle under the pointer while Draft is active, or null. */
  get draftHover() {
    return structuredClone(draftHover);
  },
  /** The print bed as it is shown, or null when off. */
  get printbed() {
    return structuredClone(printbed);
  },
  get pickBodies() {
    return view.pickBodies;
  },
  pick(p, filter = 'all') {
    const r = view.canvas.getBoundingClientRect();
    return view.pick(p[0] - r.left, p[1] - r.top, filter);
  },
  get errors() {
    return store.state.error;
  },
};
function previewTimerPending() {
  return !!draft && !draft.valid && !draft.paramError;
}
