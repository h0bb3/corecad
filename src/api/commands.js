// The command set: everything a script or an agent can do to the model, by name,
// with plain JSON in and out. It is what window.corecad.run() calls, and its
// `tools` list (name, description, JSON Schema of the arguments) is made to be
// handed to an MCP server or to WebMCP unchanged.
//
// One way to do each thing: a command does one thing, and nothing that another
// command does is also an argument here. Making takes what the thing cannot be
// without; its name, its place and what goes into it have commands of their own.
//
// Commands do what the page's own controls do, through the same store: a change
// is one undo step, is autosaved, shows in the history and in the view. A solid
// feature is tried as a preview first, as the dialogs do, and is only made part
// of the document when the kernel could build it: a failed command changes nothing.
import { QUIET_MS } from './bridge.js';
import { addShapes, SHAPE_TYPES } from './shapes.js';
import { findBody, findFace, findEdges, describeFaces, describeEdges, sidesOf, SIDE_NAMES } from './select.js';
import { sketchContours, contoursToDXF, contoursToSVG } from '../export2d.js';
import { indexSketch, removeItems } from '../sketch/model.js';
import { solveSketch, tryAddConstraint, setDimensions, analyseSketch } from '../sketch/solver.js';
import { dimensionFrom } from '../sketch/measure.js';
import { DIMENSIONS, CONSTRAINTS } from '../sketch/catalogue.js';
import { findRegions, profileRefFrom, regionAt, pointInRegion, pointInLoop } from '../sketch/profiles.js';
import { chainOf } from '../sketch/path.js';
import { createDocument, makeFeature, addFeature, updateFeature, removeFeature, featureById, dependents } from '../doc/model.js';
import { validateFeature } from '../doc/features.js';
import { validateDocument, upgrade } from '../doc/schema.js';
import { gzipBytes } from '../core/pack.js';
import { stlBytes, STL_BYTES, STL_TRIANGLES } from '../core/stl.js';
import { libraryRefusal, importOf, unlinkImport, copyBeside } from '../doc/library.js';
import { SHARE_READS, createSharedCommands } from './shared.js';
import { partById, featuresOf, worldOf, makePart, addPart, updatePart, removePart, partDependents, setParent, copyPart, unlinkPart, importParts, sceneOf, contentOf, descendantsOf, ancestorsOf, childrenOf, setPartColor, paintFaces, appearanceOf } from '../doc/parts.js';
import { PALETTE, colorFrom } from './colors.js';
import * as Mat from '../core/mat.js';
import { sizeOf, between, total, axisOf } from './measure3d.js';
import { JOINT_TYPES, UNIT, addJoint, removeJoint, jointProblem, axisInSpace, valueText, rangeText, moveProblem, jointRange, jointSet, fitJointSets, followJoint, followProblem, followersOf } from '../doc/joints.js';
import { setPin, pinGap, pinHolds, loopOf, loopsThrough, moveJoint, closeLoops, closeFormulaLoops } from '../doc/loops.js';
import { descriptionProblem, MAX_DESCRIPTION } from '../doc/features.js';
import { amountOf, setNumber, describeNumber, renameNumber, removeNumber, numberByName, numbersOf, numberRows, applyNumbers, withFormula, withDimensionFormula, FORMULA_FIELDS } from '../doc/numbers.js';
import { faceRefFrom, edgeRefFrom, anyFaceRefFrom, topoOfBody } from '../doc/refs.js';
import { canonicalFrame, toLocal } from '../core/plane.js';
import { STANDARD } from '../view/camera-math.js';
import { analyzeSection, resolveSection, sectionText } from '../view/section.js';
import { MIN_WALL_MM, MAX_WALL_MM, DEFAULT_WALL_MM, analyzeThickness } from '../view/thickness.js';
import { MIN_DRAFT_ANGLE, MAX_DRAFT_ANGLE, DEFAULT_DRAFT_ANGLE, DEFAULT_DRAFT_AXIS, DRAFT_AXES, DRAFT_TIERS, isDraftAxis, normalizeDraftAxis, analyzeDraft } from '../view/draft.js';
import { MIN_OVERHANG_ANGLE, MAX_OVERHANG_ANGLE, DEFAULT_OVERHANG_ANGLE, rankOrientations } from '../view/overhang.js';
import { DEFAULT_CLEARANCE_MM, MIN_CLEARANCE_MM, MAX_CLEARANCE_MM, validClearance } from '../view/clearance.js';
import { analyzeHoles, holeText } from '../view/holes.js';
import { analyzeBalance } from '../view/com.js';
import { billOfMaterials } from '../doc/bom.js';
import { MATERIALS, materialFor, setPartMaterial } from '../doc/properties.js';
import * as Drawing from '../drawing/model.js';
import { measureOf, fittingScale, MARGIN, TITLE_BLOCK } from '../drawing/layout.js';
import { createDrawings, today } from '../drawing/make.js';
import { sheetToPDF } from '../drawing/pdf.js';
import { sheetToDXF } from '../drawing/dxf.js';
import { sheetToSVG } from '../drawing/svg.js';
import { notesOf, noteById, addNote, updateNote, removeNote, replyTo, setStatus, targetOf, whereNow, modelVersion, UNITS as NOTE_UNITS, MAX_NOTE } from '../doc/notes.js';

const round = (v, digits = 4) => (Array.isArray(v) ? v.map((x) => round(x, digits)) : +Number(v).toFixed(digits));
const positive = (v, what) => {
  if (!Number.isFinite(v) || v <= 1e-4) throw Error(`${what} must be a positive number of millimetres.`);
  return v;
};
const GEOMETRIC = CONSTRAINTS.filter((c) => !DIMENSIONS.includes(c));
const PLANES = ['XY', 'XZ', 'YZ'];
const VIEWS = Object.keys(STANDARD);

// ------------------------------------------------------------------ the list of tools
const str = (description, more = {}) => ({ type: 'string', description, ...more });
const numb = (description) => ({ type: 'number', description });
/** A size that may be worked out from named numbers. */
const amount = (description) => ({ type: ['number', 'string'], description: `${description} Or a formula of named numbers (set_number), such as "wall * 2": worked out again whenever they change.` });
const bool = (description) => ({ type: 'boolean', description });
const SECTION_ARGS = {
  plane: str('XY, XZ or YZ. Omit to use the active section.', { enum: PLANES }),
  at: numb('Position in mm along the remaining axis. Defaults to the middle when giving a plane.'),
  flip: bool('Keep the side above the plane instead of below. This matters at a face exactly on the plane.'),
};
const SKETCH_ARG = str('The sketch\'s feature id, such as "f1"; or "this": the sketch the person has selected, or the one behind the extrusion they selected or point at. Left out: the newest sketch.');
const BODY_ARG = str('The body\'s id (the id of the feature that made it). Left out: the body of the current part, or the only body.');
const PART_ARG = str('The part: its id, such as "o2", or its name; or "this": the part the person has selected, or else points at ("selected" and "pointed" say which of the two). Left out: the current part (get_state says which).');
const FACE_ARG = {
  description: `A flat face: "this" (the face the person has selected in the page, or else the one their mouse rests on; "selected" and "pointed" say which of the two); or a side name (${SIDE_NAMES.join(', ')}: the flat face furthest out that way, as the body stands in space); or { "face": index } with an index from list_faces, or { "side": name }, each of which may say whose with "part": id or name, or "body": id (left out: the body of the current part).`,
};
const EDGES_ARG = {
  description: 'Which edges: "this" (the edges the person has selected in the page, or else the one their mouse rests on; also "selected", "pointed"); or "all"; or an array of indices from list_edges; or an object whose conditions must all hold: { "part": id or name, "body": id, "indices": [..], "kind": "line" | "circle", "parallel": "x" | "y" | "z", "on": a face (as for sketching), "length": mm }. Example: { "parallel": "z" } is every straight vertical edge.',
};
const placementArg = (description) => ({ type: 'array', items: { type: ['number', 'string'] }, description: `${description} Each component may be a formula of named numbers (set_number). Unchanged numeric components keep their formulas.` });
const VEC = (description) => ({ type: 'array', items: { type: 'number' }, description });
const SHAPES_ARG = {
  type: 'array',
  description:
    'Use numbers for all sketch coordinates and sizes (mm). For formulas use set_dimension afterwards. Shapes: ' +
    '{ "type": "rectangle", "corner": [x, y] or "center": [x, y], "width", "height" }; ' +
    '{ "type": "circle", "center": [x, y], "diameter" or "radius" }; ' +
    '{ "type": "line", "from": [x, y], "to": [x, y] }; ' +
    '{ "type": "polyline", "points": [[x, y], ...], "closed": true }; ' +
    '{ "type": "arc", "center", "from", "to" } (counter-clockwise from "from" to "to"); ' +
    '{ "type": "point", "at": [x, y] }. ' +
    'Dimensions follow shape order. A rectangle adds width then height and a circle adds diameter or radius. A rectangle given by center stays centered as its sizes change. Each shape of type rectangle, circle or point then adds the nonzero X and Y distances of its corner, center or point from the origin, in that order. Distances are positive and keep their original side of the axis. A zero coordinate gets a constraint instead. Lines, polylines and arcs are pinned. Use "fix": false to leave those or a point free. Any shape may have "construction": true. Ends that meet are joined.',
  items: { type: 'object' },
};
const DESCRIPTION_ARG = (what) =>
  str(`What ${what} is, what it is for and why it is made so, in plain words, as a comment in code says it: for whoever works on the model next, a person or an agent (get_state gives it). At most ${MAX_DESCRIPTION} characters; "" takes it away.`);
const LIMIT_ARG = (which) => ({ type: ['number', 'string', 'null'], description: `Number or formula of named numbers (set_number). How far it may go ${which === 'min' ? 'the other way' : 'its own way'}: degrees for revolute, mm for slider, from where it stood when the joint was made (0). null: no limit. Left out: as it is (none, for a new joint).` });
const tool = (name, description, properties = {}, required = []) => ({
  name,
  description,
  input: { type: 'object', properties, required, additionalProperties: false },
});

/** The commands that look at the model, or change how it is shown, and never change the model itself. */
/** The longest STEP file that is taken, in characters. */
export const MAX_IMPORT = 20e6;
export const READS = new Set(['get_state', 'get_selection', 'list_notes', 'measure', 'check_interference', 'check_clearance', 'check_thickness', 'check_draft', 'recommend_orientation', 'inspect_holes', 'inspect_section', 'center_of_mass', 'get_bom', 'get_document', 'get_sketch', 'list_faces', 'list_edges', 'get_drawing', 'export', 'screenshot', 'set_view', 'set_section', 'set_xray', ...SHARE_READS]);

export const TOOLS = [
  tool('get_state', 'The model at a glance: the parts (each with its place, its parent, and its own history of features), features with status and main sizes (sketch dimension_formulas by id, see get_sketch for details), bodies with volume (mm³) and box [[xmin,ymin,zmin],[xmax,ymax,zmax]] in world mm, which part is current, and whether the page is in the middle of an edit. Start here.'),
  tool('get_selection', 'While away returns no live selection. What the person has clicked in the page and what their mouse last rested on: faces and edges with where they are in space, the part each is on, the point that was clicked ("point" in space, "at" in the face\'s own coordinates) and which features made a face. Call it when they say "this", "here" or "that" about the model. The word "this" can then be given wherever a command takes a face, edges, a part or a feature id. It also says how they are looking at the model ("looking"): which way the camera faces, whether the model is cut open and where (set_section), and whether it is drawn see-through (set_xray); "alone" is there when they have only one part in the view. What they point at may be inside the model.'),
  tool(
    'measure',
    'How big a face or an edge is, and how far apart or at what angle two of them are, where the parts stand. Nothing given: what the person has selected (one thing: its size; two: also what lies between them). "from" alone: its size. "from" and "to": between them. Round things are measured from their axis: two holes give the distance between their centres, a hole and a flat side the distance from the hole\'s centre to that side; two parallel faces give the thickness.',
    {
      from: { description: 'A face or an edge: "this", "selected" or "pointed" (the person\'s); a side name such as "top"; or { "face": index } or { "edge": index } from list_faces and list_edges, each of which may say whose with "part" or "body".' },
      to: { description: 'The other one, given the same way.' },
    }
  ),
  tool(
    'check_interference',
    'Checks whether any visible solids overlap each other at their true assembled placements (including current joint positions, independent of Explode). Returns every colliding pair with part ids, names, body ids, overlap volume in mm³ and world bounding box; ignores pure surface contact below 0.001 mm³. Never modifies the model.'
  ),
  tool(
    'check_clearance',
    'Finds visible solids closer to each other than min_mm, which fuse when 3D printed in place (hinges, lids, gears, shafts). Measures the least surface-to-surface distance at the assembled placements, on the true curved surfaces. Returns the pairs under the limit, tightest first, each with status "overlap" (solids intersect, with overlap_mm3), "touching" (contact) or "tight" (a gap), distance_mm, and the nearest points point_a and point_b in world mm. Never modifies the model.',
    { min_mm: numb(`Minimum clearance in mm (default ${DEFAULT_CLEARANCE_MM}; common for printing: 0.15, 0.2, 0.3 or 0.5; ${MIN_CLEARANCE_MM}–${MAX_CLEARANCE_MM}). Pairs at or above it are left out.`) }
  ),
  tool(
    'check_thickness',
    'Checks local wall thickness of visible solids for 3D printing by casting inward rays from each surface against the opposite wall of the same solid. Returns the minimum measured thickness in mm, thin surface area and share below min_mm (split into critical < 50% and warning), and per-part results. Optionally toggles Thin walls highlighting in the 3D view. Never modifies the model.',
    {
      min_mm: numb(`Minimum wall thickness threshold in mm (default ${DEFAULT_WALL_MM}; common printing limits: 0.8, 1.2, 1.6 or 2.0; must be ${MIN_WALL_MM}–${MAX_WALL_MM} mm when show is true).`),
      show: bool(`true: show Thin walls highlighting in the 3D view at this threshold (requires min_mm in ${MIN_WALL_MM}–${MAX_WALL_MM} mm). false: hide it. Left out: measure without changing the view.`),
    }
  ),
  tool(
    'check_draft',
    'Checks the draft angles of the visible solids for casting, injection moulding or vacuum forming: how far each surface leans away from the direction the part is pulled out of its mould. draft = asin(outward normal · pull) in degrees: 0 is a vertical wall, negative an undercut that locks the part in. Returns area and share of the side faces that are positive (at least min_angle_deg), insufficient (too steep, vertical ones among them) and undercut, the lowest angle, and the same for each part. Flat tops and bottoms are left out as neutral, also the ceiling of a pocket from below. For a two-part mould check each half with its own pull. The parts are measured where the project has them, not as a paused Animate shows them. Optionally shows the colours in the 3D view. Never modifies the model.',
    {
      axis: str(`The direction the part is pulled out of the mould, in space (default ${DEFAULT_DRAFT_AXIS}).`, { enum: [...DRAFT_AXES] }),
      min_angle_deg: numb(`The least draft a side wall must have, in degrees (default ${DEFAULT_DRAFT_ANGLE}; common: 1, 2, 3 or 5; above 0 and below 90, ${MIN_DRAFT_ANGLE}–${MAX_DRAFT_ANGLE} when show is true).`),
      show: bool('true: show Draft in the 3D view with this direction and angle. false: hide it. Left out: measure without changing the view.'),
    }
  ),
  tool(
    'recommend_orientation',
    'Compares the six ways to lay the visible solids on a 3D printer\'s build plate (+Z, -Z, +X, -X, +Y or -Y of the project pointing up) and ranks them, best first: least overhanging area, then most flat contact with the plate, then lowest. Areas within 5 mm² of the best one left, and heights within 0.05 mm, are ties. Each has overhang_area_mm2 (faces that lean out more than angle_deg from vertical, without those on the plate), overhang_share of all downward-facing area, plate_contact_mm2, height_mm and footprint_mm; fits_print_bed too while Print bed is open in the page. A geometric guide only: strength along the layers, surface finish and whether supports can be reached are not weighed. All visible solids are judged as one print, including faces between parts. If you have both an assembly and print copies, hide the assembly with edit_part before checking the copies. Keep the assembly hidden until you have exported the copies. The parts are measured where the project has them: a paused Animate does not count, a Move or dialog still open in the page does. Optionally shows the best direction in the 3D view. Never modifies or turns the model.',
    {
      angle_deg: numb(`The steepest overhang the printer makes without support, in degrees from vertical (default ${DEFAULT_OVERHANG_ANGLE}; ${MIN_OVERHANG_ANGLE}–${MAX_OVERHANG_ANGLE}).`),
      show: bool('true: show Overhangs in the 3D view along the best direction, with the list open (angle_deg in whole degrees). false: hide it. Left out: compare without changing the view.'),
    }
  ),
  tool(
    'inspect_holes',
    'Lists the cylindrical holes of the visible solids, for a drill table: through, blind, counterbore (one wider step where it opens), stepped and countersink. Each has diameter_mm (its narrowest step), depth_mm (the whole hole, without the point of a drill), axis (X, Y, Z or a vector), center halfway down its axis and entry where it opens (world mm), direction into the material, its steps from the entry, and body and faces to give to measure or list_faces. groups counts holes of the same size and kind; a depth they do not share is null there. reference is the nearest usual ISO metric tap drill (coarse) or clearance hole, M2 to M10: a hint from the diameter only, the model does not say which screw is meant. A modelled thread counts as one hole at its crests; slots, notches and rounded corners are left out. Never modifies the model.',
    {
      part: str('Only this part\'s own solids, or for a group those of everything in it: an id or a name, or "this". Left out: every visible part.'),
      show: bool('true: open Holes in the 3D view for the same parts. false: close it. Left out: list without changing the view.'),
    }
  ),
  tool(
    'center_of_mass',
    'Returns the center of mass (x, y, z in world mm), total_mass_g at 100% infill using each part’s material (default PLA while away), and static balance of the visible solids as one rigid assembly. The XY support polygon joins the lowest contacts at support_z. A positive margin_mm means balanced, zero is the tipping limit and negative is outside.',
    { show: bool('Show or hide the center, plumb line and support in the 3D view. Omit to measure without changing the view.') }
  ),
  tool('get_bom', 'Bill of materials for visible solids in tree order, including Show alone. Returns parts with group path, colors, material, local X/Y/Z size_mm, volume_cm3, area_cm2 and estimated mass_g at 100% infill, plus materials subtotals and total. Unassigned parts use the browser material (PLA while away).'),
  tool('get_document', 'The whole project as JSON: exactly what Save writes to a .corecad file.'),
  tool('load_document', 'Replaces the open project with a document in the .corecad format (as get_document returns). The history of undo steps starts over.', { document: { type: 'object', description: 'The project.' } }, ['document']),
  tool('new_document', 'Starts an empty project. The open one is replaced (it stays in the browser only if it was saved).', { name: str('The project\'s name.') }),
  tool(
    'edit_document',
    'Renames the open project, or gives it its description: what the model is, what it is for, how it is used and how its parts are organised. It is the first thing whoever works on the model next reads (get_state gives it), a person or an agent: as the comment at the top of a program is.',
    { name: str('A new name.'), description: DESCRIPTION_ARG('the project') }
  ),
  tool(
    'set_number',
    'Makes a named number of the project, or changes it: a size that others are worked out from, such as a wall thickness or a clearance. Its value is a number or a formula of other named numbers ("tail + 2 * clearance"). Sizes, placements, joint limits and couplings can use a formula instead of a number (set_dimension, add_dimension, extrude, revolve, fillet, chamfer, edit_feature, move_part, add_joint, edit_joint, follow_joint); changing a number then works out again everything that uses it, and is refused, with the reason, when the model cannot take it. get_state lists the numbers with what uses each.',
    {
      name: str('Its name: letters, digits and _, beginning with a letter or _, such as "wall" or "clearance".'),
      value: { type: ['number', 'string', 'null'], description: 'A number (mm, or degrees where it is used for an angle), or a formula of other named numbers with + - * / and brackets. null: deletes it (refused while something uses it). Left out: as it is.' },
      rename: str('A new name for it: every formula that names it is changed with it.'),
      description: DESCRIPTION_ARG('the number'),
    },
    ['name']
  ),
  tool('get_sketch', 'One sketch in full: its lines, circles, arcs and points with coordinates and the ids of their points, its dimensions and constraints with their ids, its local frame (origin, x, y, normal in part coordinates), degrees of freedom (0 = fully constrained) and closed regions (what extrude can use).', { sketch: SKETCH_ARG }),
  tool('list_faces', 'The faces of a body (or of every body): index, kind (plane, cylinder, …), centre, area, the outward normal of flat faces, radius of round ones, and which side of the body a flat face is ("top", …). Coordinates are in space, where the part stands.', { body: BODY_ARG, part: PART_ARG }),
  tool('list_edges', 'The edges of a body (or of every body) that can be filleted or chamfered: index, kind, end points, middle, length, the two faces it lies between. Optionally only those matching a description. Coordinates are in space.', { body: BODY_ARG, part: PART_ARG, edges: EDGES_ARG }),
  tool(
    'add_sketch',
    'Makes an empty sketch on an origin plane of a part or on a flat face of a body; add_to_sketch puts shapes into it. It becomes the next step of that part\'s history. The reply gives sketch.frame in part coordinates. A sketch point [u,v] is origin + u*x + v*y in mm, even on a face. On XY use [X,Y], XZ [X,Z], YZ [Y,Z]. list_faces uses world coordinates.',
    {
      plane: { description: `"XY" (the ground; default), "XZ", "YZ", or a flat face: ${FACE_ARG.description}` },
      part: str('For an origin plane: the part the sketch goes into, by id or name (add_part makes one). Left out: the current part.'),
      offset: amount('For an origin plane: how far it is moved along its normal, the way the sketch faces (XY: up; XZ: towards -y, the front; YZ: towards +x), in mm. The sections of a loft are sketches at different offsets.'),
    }
  ),
  tool('add_to_sketch', 'Adds one or more shapes to a sketch and rebuilds later features. Give numeric sizes and coordinates, even when using named numbers. To link a size, take its id from sketch.dimensions in this reply and call set_dimension with that id and the formula.', { sketch: SKETCH_ARG, shapes: SHAPES_ARG }, ['shapes']),
  tool(
    'set_dimension',
    'Changes the value of a driving dimension of a sketch; the sketch follows and everything built on it is rebuilt. Use the dimension id from add_to_sketch (sketch.dimensions) or get_sketch (dimensions). Give the sketch id too when working across sketches.',
    { sketch: SKETCH_ARG, dimension: str('The dimension\'s id, such as "c9"; or "this": the number the person has clicked on the model (see get_selection).'), value: amount('Millimetres, or degrees for an angle.') },
    ['dimension', 'value']
  ),
  tool(
    'add_dimension',
    'Adds a driving dimension to a sketch. What it measures follows from what is named: one line (its length), one circle or arc (radius; mode "diameter" for the diameter), two points (their distance), a point and a line (their distance), two lines (their angle).',
    {
      sketch: SKETCH_ARG,
      refs: { type: 'array', items: { type: 'string' }, description: 'One or two ids of entities or points of the sketch.' },
      value: amount('The size to drive it to. Left out: it keeps the size it has.'),
      mode: str('For distances: "h" (horizontal), "v" (vertical) or "aligned"; for a circle "diameter". Left out: the natural one.'),
    },
    ['refs']
  ),
  tool(
    'add_constraint',
    `Adds a geometric constraint to a sketch: ${GEOMETRIC.join(', ')}. It is refused, with the reason, if it conflicts with or merely repeats what is there.`,
    { sketch: SKETCH_ARG, type: str('The kind of constraint.', { enum: GEOMETRIC }), refs: { type: 'array', items: { type: 'string' }, description: 'The ids it relates: points ("p3", or "origin") and entities ("e2"), as the kind needs.' } },
    ['type', 'refs']
  ),
  tool('remove_from_sketch', 'Removes entities, dimensions or constraints from a sketch by id.', { sketch: SKETCH_ARG, ids: { type: 'array', items: { type: 'string' }, description: 'Ids from get_sketch.' } }, ['ids']),
  tool(
    'extrude',
    'Extrudes closed regions of a sketch into a solid: a new body, joined to the bodies it touches, cut out of them, or their intersection. (A hole is a circle in a sketch on the face, extruded as a cut.)',
    {
      sketch: SKETCH_ARG,
      profiles: { description: 'Which regions: "outer" (default: every outline with its holes left open), "all" (holes filled too), or an array of region indices from get_sketch or of points [x, y] inside the regions meant.' },
      distance: amount('How far, in mm, along the sketch plane\'s normal (a cut on a face goes into the body).'),
      through_all: bool('For cut and intersect instead of distance. Omit flip to go through the part on both sides of the sketch (symmetric). Set flip explicitly for one side only: false along the normal, true against it.'),
      operation: str('Default: "new" when the sketch\'s part has no body yet, otherwise "join". Only the bodies of that part are joined or cut: other parts are combined with combine.', { enum: ['new', 'join', 'cut', 'intersect'] }),
      distance2: amount('A second distance, against the direction (two-sided extrusion).'),
      flip: bool('true goes against sketch.frame.normal. For a finite distance, defaults to true for a cut on a face and false otherwise. With through_all, omitting flip cuts both ways.'),
    }
  ),
  tool(
    'revolve',
    'Turns closed regions of a sketch about a line of that sketch into a solid: a new body, joined to the bodies it touches, cut out of them, or their intersection. The regions must lie on one side of the line; they may touch it. With a rise the regions also move along the line as they turn: a thread, a spring, a screw.',
    {
      sketch: SKETCH_ARG,
      profiles: { description: 'Which regions, as for extrude: "outer" (default), "all", or an array of region indices or of points [x, y] inside them.' },
      axis: str('The line to turn about: the id of a line of the sketch (get_sketch lists them). A construction line is the usual choice; a side of the outline will do.'),
      angle: amount('Degrees: more than 0, at most 360; with a rise up to 36000, every 360 a turn. Left out: 360, all the way round. A turn that is not closed starts in the sketch plane and goes to the side the sketch faces.'),
      rise: amount('How far, in mm, the regions move along the axis in each full turn. Left out or 0: none, an ordinary revolve. With a rise they go along the axis the way the axis line runs from its first point to its second, and turn as a right-handed screw does. A thread is a tooth drawn beside the axis, with a rise greater than the tooth is long along the axis, and an angle of 360 for each turn. A tooth that is joined to a body or cut from one must cross that body\'s surface: draw it reaching a little past the surface (0.2 mm will do), with no side lying in the surface and no corner on it.'),
      left_handed: bool('With a rise: turn as a left-handed screw does.'),
      operation: str('Default: "new" when the sketch\'s part has no body yet, otherwise "join".', { enum: ['new', 'join', 'cut', 'intersect'] }),
      flip: bool('Turn the other way. With a rise: go the other way along the axis.'),
    },
    ['axis']
  ),
  tool(
    'sweep',
    'Carries closed regions of a sketch along a path into a solid: a pipe, a rail, a handle, a ring. The path is another sketch of the same part whose lines and arcs (not its construction lines) make one chain end to end, open or closed, or which is one circle. Draw the profile across the path where it begins, on a plane the path runs through (a path on XY, a profile on XZ or YZ); an open path is followed from its end nearest the profile. Sharp corners of the path are mitred. New body, joined, cut or intersect, as for extrude.',
    {
      sketch: str('The sketch of the profile: its feature id, or "this".'),
      profiles: { description: 'Which regions of it, as for extrude: "outer" (default), "all", or an array of region indices or of points [x, y] inside them.' },
      path: str('The sketch of the path: its feature id, or "this".'),
      operation: str('Default: "new" when the part has no body yet, otherwise "join".', { enum: ['new', 'join', 'cut', 'intersect'] }),
    },
    ['sketch', 'path']
  ),
  tool(
    'loft',
    'A solid through outlines, one in each of two or more sketches, in the order given: a square base that becomes a round neck, a funnel, a boat\'s hull. Each sketch has one outline, without holes; they lie on parallel planes as a rule (add_sketch with an offset puts an origin plane higher), but need not. Smooth through all of them, or ruled: flat from one to the next. New body, joined, cut or intersect, as for extrude.',
    {
      sketches: { type: 'array', items: { type: 'string' }, description: 'The sketches, in order: feature ids.' },
      ruled: bool('Flat from one outline to the next, instead of smooth through all.'),
      operation: str('Default: "new" when the part has no body yet, otherwise "join".', { enum: ['new', 'join', 'cut', 'intersect'] }),
    },
    ['sketches']
  ),
  tool(
    'import',
    'Brings a file into the open project; nothing that is open is replaced (that is load_document). "step": the solids of a STEP file become a new part of fixed geometry: it has no history, and can be measured, cut, joined, combined and built on like any part (its flat faces take sketches, its edges fillets). "stl" brings a closed mesh in as a faceted solid in mm. "corecad" with content: the parts of another CoreCAD project are added with their histories and stay editable; when it has several parts they come in a group named after it. "corecad" with a link to a shared file (where the page has shared folders): a linked import, a group of that file\'s parts as its newest version has them, which cannot be changed here and is brought to a newer version with update_import (unlink_part makes it the project\'s own). What comes in stands where it stood in its file: place it with move_part, name it with edit_part.',
    {
      format: str('What the content is.', { enum: ['step', 'stl', 'corecad'] }),
      content: { description: `For step give the STEP text (beginning ISO-10303-21;). For stl give ASCII STL text or binary STL as base64, up to ${STL_BYTES / 1e6} MB and ${STL_TRIANGLES} triangles. For corecad give the get_document object or its JSON text.` },
      link: str('corecad, instead of content: the link to a shared file (as list_shared gives it), for a linked import.'),
    },
    ['format']
  ),
  tool('fillet', 'Rounds edges of a body with a radius.', { edges: EDGES_ARG, radius: amount('Millimetres.') }, ['edges', 'radius']),
  tool('chamfer', 'Bevels edges by equal distances on both faces. For a 90° countersink on a bore perpendicular to a flat face, chamfer the circular rim by (head diameter - bore diameter) / 2. Check the rims with list_edges first and the result with inspect_holes.', { edges: EDGES_ARG, distance: amount('Millimetres.') }, ['edges', 'distance']),
  tool(
    'shell',
    'Hollows a body out: the faces named are opened (taken away), and every other face gets a wall of the thickness on its inside; the outside stays as it is. A box with its top opened is a tray, with its top and front opened a drawer. The inside of each face can be named later: list_faces shows the new faces, and a sketch, a fillet or a colour takes them like any other.',
    {
      faces: { description: 'The faces to open, all on one body: "this" (the faces the person has selected, or the one they point at); a side name such as "top"; { "face": index } from list_faces (any face, round ones too); or a list of these. Each may say whose with "part" or "body".' },
      thickness: amount('The wall, in mm.'),
    },
    ['faces', 'thickness']
  ),
  tool(
    'mirror',
    'Mirrors the bodies of a part in a plane: an origin plane of the part, or a flat face of its body. The image is joined to them, so that a half drawn on one side of the plane becomes the whole; with replace, the part becomes its own mirror image instead (a left-hand part made from a right-hand one: copy_part, then mirror the copy with replace). It is a step of the part\'s history: what comes before it is mirrored, and changes in it are mirrored with it.',
    {
      part: PART_ARG,
      plane: { description: `"XY", "XZ" or "YZ" (the part's own origin planes), or a flat face of the part's body: ${FACE_ARG.description}` },
      replace: bool('true: only the image is left. Left out: the image is joined to what it is the image of.'),
    },
    ['plane']
  ),
  tool(
    'edit_feature',
    'Changes a feature\'s parameters, name, description or suppression; the features after it are rebuilt (not for a name or a description alone). Extrude: distance, through_all, distance2, operation, flip. Revolve: angle, rise, left_handed, axis, operation, flip. Fillet: radius. Chamfer: distance. Sketch: offset (on an origin plane). Sweep: path, operation. Loft: sketches, ruled, operation. Shell: thickness, faces. Mirror: plane, replace. Combine: operation, with, keep. What a person made with the page\'s own tools is changed here too: a hole (diameter, depth, through_all, at), a box (size, origin), a cylinder (diameter, height, origin), a sphere (diameter, origin). (A sketch is changed with set_dimension, add_to_sketch and remove_from_sketch; where a part stands with move_part.)',
    {
      id: str('The feature\'s id, such as "f3"; or "this": the feature the person has selected in the history, or the one that made the face or edge they have selected or point at (the wall or the rim of a hole, say).'),
      name: str('A new name.'),
      description: DESCRIPTION_ARG('this step of the history (a sketch, an extrusion, a fillet, a combine)'),
      suppressed: bool('true: leave the feature out of the model without deleting it.'),
      distance: amount('mm. A symmetric extrusion uses half the distance on each side unless you also give distance2.'),
      through_all: bool('Go through the part. A symmetric extrusion stays symmetric. Other extrusions go through on one side.'),
      distance2: amount('mm in the other direction. To make a symmetric cut one-sided, give a finite distance and distance2: 0 together. You can then set through_all: true in a second edit.'),
      operation: str('new, join, cut or intersect', { enum: ['new', 'join', 'cut', 'intersect'] }), flip: bool('Reverse the direction. If get_state shows symmetric: true, changing flip alone has no effect on the geometry.'),
      angle: amount('a revolve: degrees, up to 360, or with a rise 360 for each turn.'), axis: str('a revolve: the id of a line of its sketch'),
      rise: amount('a revolve: mm along the axis in each turn; 0: none.'), left_handed: bool('a revolve with a rise: as a left-handed screw'),
      diameter: numb('mm'), depth: numb('mm'), at: { type: 'array', items: { type: 'number' }, description: '[x, y] on the face' }, radius: amount('mm.'),
      size: VEC('a box: [x, y, z] in mm'), height: numb('mm'), origin: str('base, center or corner'),
      with: { type: 'array', items: { type: 'string' }, description: 'a combine: the other parts, by id or name' }, keep: bool('a combine: leave the other parts as they are'),
      thickness: amount('a shell: its wall, in mm.'), faces: { description: 'a shell: the faces it opens, given as for shell.' },
      plane: { description: 'a mirror: the plane it mirrors in, given as for mirror.' }, replace: bool('a mirror: true, only the image; false, the image joined'),
      sketches: { type: 'array', items: { type: 'string' }, description: 'a loft: its sketches, in order' }, ruled: bool('a loft: flat from one outline to the next'),
      path: str('a sweep: the sketch of its path'), offset: amount('a sketch on an origin plane: how far the plane is moved along its normal, mm.'),
    },
    ['id']
  ),
  tool('add_part', 'A new, empty part: a place for sketches. It stands at the origin, under nothing, and becomes the current part. edit_part names it; move_part places it or puts it into a group.'),
  tool(
    'add_group',
    'A new, empty group: a container for parts. It has a name and a place and no shape of its own; what is in it moves, turns and hides with it, takes its colour where it has none, and is exported with it. It stands at the origin, under nothing. move_part puts a part into it ("parent") and takes one out; a group can hold groups. (delete_part deletes a group with everything in it: move out first what is to stay.)'
  ),
  tool(
    'combine',
    'Joins other parts to a part, cuts them out of it, or keeps only what it shares with them, where they stand. It is a step in the history of the part that is changed. The other parts become its tools: hidden, placed under it, and still there to edit or move (the result follows). A group or a linked copy can be taken too.',
    {
      part: str('The part that is changed, by id or name. Left out: the current part.'),
      with: { type: 'array', items: { type: 'string' }, description: 'The other parts, by id or name.' },
      operation: str('"join" (add them), "cut" (take them away) or "intersect" (keep the common volume).', { enum: ['join', 'cut', 'intersect'] }),
      keep: bool('true: the other parts stay as they are, visible and where they are in the tree.'),
    },
    ['with', 'operation']
  ),
  tool(
    'move_part',
    'Places a part: where it stands, how it is turned, what it stands under. Nothing is rebuilt unless a combine depends on it. What is left out stays as it is.',
    {
      part: PART_ARG,
      position: placementArg('Where the part\'s origin is: [x, y, z] in mm, in its parent\'s frame (in space when it has no parent).'),
      rotation: placementArg('How it is turned: [rx, ry, rz] in degrees, about the fixed X axis first, then Y, then Z, round the part\'s origin.'),
      parent: { description: 'Put it under another part or into a group (id or name), or null for none. It stays where it is in space unless position or rotation are given too.' },
    }
  ),
  tool(
    'add_joint',
    'Gives a part a joint: the one way it can move where it stands, as a piece of a mechanism does, relative to what it stands under (its parent; space when it has none). "revolute" turns it about an axis: a door on its hinge, a lid, a lever, a wheel. "slider" slides it along an axis: a button, a piston, a drawer. The axis is taken from the model: the axis of a hole, a pin or a circular edge; the line of a straight edge (the edge a door hangs on); the normal of a flat face through its middle (a button\'s top); or the part\'s own x, y or z through its origin. Where the part stands now is 0 of the joint, and stays its position and rotation: edit_joint moves it from there ("value") within its limits. A part has one joint; what stands under it moves with it, so a part that turns and slides turns in a group that slides. The person drags it in the page. Answers the part, with its joint (the axis in space, "along": the way that counts as positive).',
    {
      part: PART_ARG,
      type: str('"revolute" (turns about the axis, as a right-handed screw does with "along": a positive value turns it counter-clockwise seen with the axis coming towards you) or "slider" (moves along it).', { enum: JOINT_TYPES }),
      axis: {
        description:
          '"x", "y" or "z": the part\'s own axis through its origin (as its sketches are). Or a face or an edge: "this" (the one the person has selected, or else points at), { "face": index } or { "edge": index } from list_faces and list_edges, or a side name such as "top" (its flat face furthest that way): of the part itself, unless "part" or "body" says whose (the frame a door hangs on, the cylinder a piston runs in). A round face or a circular edge gives its axis, a straight edge its line (from its first end to its other), a flat face its outward normal through its middle.',
      },
      flip: bool('The other way along the axis counts as positive.'),
      min: LIMIT_ARG('min'),
      max: LIMIT_ARG('max'),
    },
    ['type', 'axis']
  ),
  tool(
    'edit_joint',
    'Moves a part on its joint ("value": it turns or slides, and what stands under it with it), or changes how far it may go. Joints that move with it (follow_joint) move too, each as far as its ratio says. Nothing is rebuilt unless a combine depends on where it stands. A value outside the limits is refused, with them: its own, and those of the joints that move with it.',
    {
      part: PART_ARG,
      value: numb('Where it stands on its joint: degrees for revolute, mm for slider, from where it stood when the joint was made (0); positive is the way get_state says ("along").'),
      min: LIMIT_ARG('min'),
      max: LIMIT_ARG('max'),
    }
  ),
  tool(
    'follow_joint',
    'Makes a part\'s joint move with another part\'s joint, as meshed gears, a rack and its pinion, or a screw in its nut do: when either is moved (edit_joint, or by hand), the other moves too, "ratio" times as far as the one it follows. Without offset, neither moves now. Every joint keeps its limits, and they hold for all that move together. A joint follows one other (following another takes its place); many can follow one, and one that follows can be followed in turn (a gear train). follows: null, and it moves on its own again. Answers the part, with its joint.',
    {
      part: PART_ARG,
      follows: { type: ['string', 'null'], description: 'The part whose joint it moves with: id or name. null: it moves on its own again.' },
      ratio: amount(
        'How far it moves for each degree or mm the other moves, in its own unit: degrees per degree for two that turn (meshed gears: minus the other\'s teeth over its own; a belt or a chain: plus), mm per degree for one that slides with one that turns (a rack with its pinion: the pitch diameter × π / 360; a screw turning in a fixed nut: its lead / 360), degrees per mm the other way round, mm per mm for two that slide. Negative: the other way. Not 0.'
      ),
      offset: amount('Follower value when the leader is at zero. Omit to keep both where they stand.'),
    },
    ['follows']
  ),
  tool(
    'pin_part',
    'Closes a loop, as the rod of an engine does between its piston and its crank, or the coupler of a four-bar linkage between its two cranks: a line of the part (the axis of the hole at the rod\'s free end) is held on a line of another part (the axis of the crank\'s pin), so that it turns about that line freely but stays on it. The part hangs on its own joint at its other end (the rod stands under the piston and turns on the wrist pin), so the pin closes a loop of joints, from each of the two parts up to the first part both stand under: whenever one of them is moved (edit_joint, or by hand), the others move to keep the loop closed, each the least it can, and a move is refused where the loop cannot close or a joint in it would pass its limits. Made, the joints in the loop move the least they can to close it; refused when they cannot. A part has one pin; pinning it again takes its place; on: null takes it off. The lines are taken from the model as it is now. Answers the part, with its pin, and the joints that moved.',
    {
      part: PART_ARG,
      axis: {
        description:
          'The line of the part itself that is held: as add_joint\'s axis ("x", "y" or "z" through its origin; or a face or an edge of its own: "this", { "face": index }, { "edge": index }, a side name). A round face or a circular edge gives its axis: the hole at a rod\'s end.',
      },
      on: {
        description:
          'The line of the other part it is held on: { "part": id or name, with "face", "edge" or "side" as for axis, or "axis": "x", "y" or "z" (its own) }: the crank\'s pin. Or "this": the face or edge the person has selected (whose part it is). null: the pin taken off.',
      },
    }
  ),
  tool('delete_joint', 'Takes a part\'s joint off. The part stays where it stands now: its position and rotation become those. Joints that followed it move on their own from then on.', { part: PART_ARG }),
  tool(
    'copy_part',
    'Copies a part with everything under it. A copy of its own has its own history, free to change. linked: true makes a linked copy instead: it shows the original in another place and changes with it (make as many as needed; unlink_part makes one independent). The copy stands where the original stands, under what it stands under, and becomes the current part: move_part places it.',
    { part: PART_ARG, linked: bool('A linked copy.') }
  ),
  tool(
    'set_color',
    `Gives a part a colour, or single faces a colour of their own. The view, 3MF and GLB show both part and face colours. STEP keeps part colours. Without "faces" the whole part is coloured.`,
    {
      color: { description: `"#rrggbb", or a name: ${PALETTE.map(([, n]) => n.toLowerCase()).join(', ')}. null takes the colour away.` },
      part: PART_ARG,
      faces: { description: 'The faces to colour instead of the whole part: "this" (the faces the person has selected, or the one they point at); a side name such as "top"; { "face": index } from list_faces (any face, round ones too); or a list of these. Each may say whose with "part" or "body".' },
    },
    ['color']
  ),
  tool('edit_part', 'Names, describes, hides or shows a part or group. Sets the material of an original part for mass estimates. Hidden parts are not exported.', {
    part: PART_ARG, name: str('A new name.'), description: DESCRIPTION_ARG('the part (or group)'), hidden: bool('true hides it, false shows it.'),
    material: { type: ['string', 'null'], enum: [...MATERIALS.map((m) => m.id), null], description: 'Preset for this part and its linked copies. null restores the default in Properties & mass.' },
  }),
  tool('unlink_part', 'Turns a linked copy into a part of its own, with its own history, in the same place. A linked import (import with a link): it becomes the project\'s own, to change, and no longer follows its file.', { part: PART_ARG }),
  tool('delete_part', 'Deletes a part with its history and everything under it. If linked copies or combine features elsewhere use it, say with_dependents to delete those too, or the command lists them and changes nothing.', { part: PART_ARG, with_dependents: bool('Also delete the linked copies and combine features that use it.') }),
  tool('delete_feature', 'Deletes a feature. If others are built on it they must go too: say so with with_dependents, or the command lists them and changes nothing.', { id: str('The feature\'s id; or "this", as for edit_feature.'), with_dependents: bool('Also delete what is built on it.') }, ['id']),
  tool('undo', 'Takes back the last change.'),
  tool('redo', 'Does again what undo took back.'),
  tool(
    'reload_app',
    'Reloads the CoreCAD tab so that it runs the newest CoreCAD (get_state says under "app" when a newer one is published; a tab that has been open for a while may be older). The project is kept: it is saved in the browser. Undo history is not. The tab is back, and connected again, within some seconds. Its commands may then be more than the tools you hold: an MCP client reads the list of tools again when the server is reconnected in it.'
  ),
  tool('cancel_edit', 'Closes a sketch or a feature dialog that is open in the page without keeping its changes. The commands that change the model need this to be closed.'),
  tool(
    'export',
    'The model, a drawing or a 2D profile as a file. For STL and 3MF prefer download: true. MCP refuses inline files over 64 KiB, including ZIPs. "3mf": for slicers (Bambu Studio, OrcaSlicer, PrusaSlicer, Cura): every part an object of its own, with its name, its colour and its painted faces, where it stands. "glb": binary glTF 2.0 for Blender and 3D viewers, one named node per visible part with part and face colours, in metres with Y up. "stl": a plain mesh; an STL file cannot tell objects apart, so everything is one mesh unless per_part is asked for. "step": exact geometry for other CAD, parts named and coloured. "pdf": a drawing (add_drawing), a page for each of its sheets at its true size, to print at 100 %. "dxf" and "svg" with "drawing": one sheet at paper size in mm with views at their stated scales, dimensions and title block. Without "drawing": 1:1 mm 2D contours (outer outline and inner holes) of a flat face, sketch or section for laser cutting, vinyl cutting, waterjet or 2.5D CNC (ASCII DXF R12 on OUTER and HOLES layers; SVG with true mm width/height/viewBox, hairline strokes, no background). Hidden parts are left out of 3D formats. Returned as text (step, dxf, svg) or base64 (3mf, glb, stl, pdf), or sent to the browser\'s downloads. (The project itself is get_document.)',
    {
      format: str('Default "step".', { enum: ['3mf', 'glb', 'step', 'stl', 'pdf', 'dxf', 'svg'] }),
      drawing: str('Drawing id such as "d1" or name. For "pdf" the default is the newest drawing. For "svg" or "dxf" supply this instead of face, sketch or section to export a drawing sheet.'),
      sheet: numb('With "drawing" for "svg" or "dxf": sheet number from 1. Defaults to the active sheet of that drawing, otherwise 1.'),
      part: str('Only this part and what stands under it (for 3mf, glb, stl, step): an id, a name, or "this" (the part the person has selected). Left out: everything that is to be seen.'),
      per_part: bool('For "stl" with several parts: a .zip with one STL file for each part, named after it.'),
      face: { description: `For "dxf" or "svg": a flat face of a solid to export at 1:1 mm scale. ${FACE_ARG.description}` },
      sketch: str('For "dxf" or "svg": a sketch to export at 1:1 mm scale, by feature id such as "f1", or "this" (the selected or currently open sketch).'),
      section: { type: 'object', properties: SECTION_ARGS, additionalProperties: false, description: 'For "dxf" or "svg", give { "plane": "XY", "at": 5 } or {} for the active cut. Same visible solids and curve approximations as inspect_section.' },
      download: bool('true requests a download in the connected browser and returns metadata only. Only while away, it returns a private fileId for GET at the same MCP endpoint with X-CoreCAD-File: <fileId>. Required over 64 KiB via MCP.'),
    }
  ),
  tool(
    'screenshot',
    'While away uses headless CoreCAD on the server. A picture of the 3D view as it stands, as a PNG data URL, to see what the model looks like (set_view turns the camera and fits the model); or, with "drawing", a picture of that drawing\'s sheet.',
    {
      max: numb('The longer side in pixels at most (default 1200).'),
      dimensions: bool('true: with the numbers that drive the model drawn on it, as the Dimensions view shows them.'),
      drawing: str('A drawing (by id or name): the picture is of its sheet, not of the 3D view.'),
      sheet: numb('With "drawing": which of its sheets. Left out: the first.'),
    }
  ),
  tool('set_view', 'Turns the camera to a standard view and fits the model in the picture.', { view: str('The view. Left out: the camera stays turned as it is.', { enum: VIEWS }), fit: bool('Fit the model (default true).') }),
  tool(
    'inspect_section',
    'Measure the cross section of visible solids without moving the cut. Give a plane or use the active section. Returns area_mm2, perimeter_mm including holes, loop counts (loops, outer, holes), width_mm and height_mm along the named axes, and parts. Solids count separately. Uses the displayed pose without Explode offsets. Circles and supported arcs use cylinder radii. Other curved cuts follow the mesh (approximate). Export with format "dxf" or "svg" and section.',
    SECTION_ARGS
  ),
  tool(
    'set_section',
    'Cuts the model open to look inside, along a plane square to an axis: what lies beyond the plane is not drawn, the cut through each solid is filled in, and the faces inside can be seen, pointed at and measured. It changes how the model is shown, in the page and in screenshot, never the model. The person has the same in the page (Section); get_selection says how they are looking.',
    {
      plane: { type: ['string', 'null'], enum: [...PLANES, null], description: 'The plane the cut lies along: "XY" (the cut moves along z), "XZ" (along y) or "YZ" (along x). null: the model whole again.' },
      at: numb('Where the cut is along that axis, in mm. Left out: through the middle of the model.'),
      flip: bool('false (default): what lies above "at" along the axis is taken away. true: what lies below it.'),
    },
    ['plane']
  ),
  tool('set_xray', 'Draws the solids see-through, with every edge showing, or solid again. Like set_section it changes how the model is shown, not the model.', { on: bool('true: see-through. false: solid.') }, ['on']),
  tool(
    'add_drawing',
    'Starts a drawing of a part for the workshop: an empty sheet of A4 (landscape), with a frame and a title block that names the part and the project, at the largest scale of ISO 5455 (5:1, 2:1, 1:1, 1:2, 1:5, …) at which the part\'s front view, its top view below it and its view from the left beside it fit with room for their sizes. add_view puts views of the part on it, add_drawing_dimension the sizes; edit_drawing changes the paper, the scale and how many sheets it has; export with format "pdf" gives it to print. A drawing is kept in the project and follows the model: change the part and the drawing shows it as it is. Returns the drawing as get_drawing does.',
    { part: PART_ARG }
  ),
  tool(
    'edit_drawing',
    'Changes a drawing: its name, the part it shows, the paper, the scale, how many sheets it has, and what its title block and notes say (drawing number, revision, date of issue, owner, who drew and who approved it, material, general tolerances, surface finish, notes). Views keep where their middles stand on the paper and grow or shrink round them with the scale; after a change of paper or scale, get_drawing says of each view what it reaches over ("crosses").',
    {
      drawing: str('The drawing: its id such as "d1", or its name. Left out: the newest drawing.'),
      name: str('Its name, in the title block.'),
      part: PART_ARG,
      sheet: str('The paper: A4 (297 × 210 mm), A3, A2, A1, A0, landscape; or "A4 portrait".', { enum: Object.keys(Drawing.SHEETS) }),
      scale: numb('How big the part is drawn: 1 is its true size, 0.5 is 1:2, 2 is 2:1. One scale for every view (a detail has its own); it is written in the title block. The scales of ISO 5455 are 50, 20, 10, 5, 2, 1, 0.5, 0.2, 0.1, 0.05, 0.02, 0.01.'),
      sheets: numb('How many sheets it has: each its own page, with its frame and title block (SHEET 2/3); the revision table and the notes are on the first. Fewer is refused while views stand on a sheet that would go.'),
      ...Object.fromEntries(Object.entries(Drawing.FIELDS).map(([k, label]) => [k, str(`${label}: text in the title block${k === 'notes' ? ' (the notes stand above it, numbered)' : ''}. "" takes it away.${k === 'date' ? ' It is the day the drawing was made until it is given.' : ''}`)])),
    }
  ),
  tool(
    'edit_drawing_dimension',
    'Changes a dimension of a drawing: its tolerance, written after its number ("±0.1", "+0.2/-0", or a fit such as "H7": Ø8H7; what has none falls under the general tolerances of the title block), and where its number stands: its dimension line then runs through there (a leader goes out to it, an angle\'s arc through it), and it goes with its view when the view moves.',
    {
      dimension: str('The dimension\'s id, such as "m5" (get_drawing).'),
      tolerance: { type: ['string', 'null'], description: 'The tolerance as it is to be written; null or "" takes it away.' },
      at: { type: ['array', 'null'], items: { type: 'number' }, description: 'Where its number is to stand: [x, y] on the paper, in mm from the lower left corner. null: back where the sheet puts it by itself.' },
    },
    ['dimension']
  ),
  tool('delete_drawing', 'Deletes a drawing with its views and dimensions. The model is not touched.', { drawing: str('The drawing: id or name.') }, ['drawing']),
  tool(
    'add_view',
    'Puts a view of the drawing\'s part on its sheet: the part as seen from one side, at the scale of the drawing, with the edges behind it dashed and centre lines through what is round; "iso" is a picture from the front, the right and above, without hidden edges. Views are placed by first angle projection (ISO, as in Europe): the top view below the front view, the view from the left to the right of it, the view from the right to its left, the view from below above it; each lined up with the front view. Answers where it stands on the paper and how big it is, so that the next one can be placed (get_drawing tells the same).',
    {
      drawing: str('The drawing: id or name. Left out: the newest drawing.'),
      look: str('Where the part is seen from: front (from -y, z up), back, left, right (from +x), top (from +z, y up), bottom, iso.', { enum: Drawing.LOOK_NAMES }),
      at: VEC('Where the middle of the view stands on the paper: [x, y] in mm from its lower left corner. The frame leaves 20 mm on the left and 10 mm on the other sides; the title block fills the lower right corner (get_drawing says where).'),
      sheet: numb('Which sheet it stands on (edit_drawing "sheets" gives a drawing more). Left out: the first.'),
    },
    ['look', 'at']
  ),
  tool(
    'add_section_view',
    'Puts a section on the drawing: the part cut along a straight line across a view (horizontal or vertical on the paper), seen square onto the cut, with what the cut goes through hatched at 45° and no hidden edges. The view it is cut from gets the cutting line, thick at its ends, with arrows the way the section looks and its letter (A, B, …); the section is named SECTION A-A under it. It looks from the side of the line the arrows start from: a horizontal cut of the front view from above (lined up as the top view is, below the front view), a vertical cut from the right (to the left of it, as the view from the right is); flip looks from the other side. Its sizes are added as in any view.',
    {
      view: str('The view it is cut from, such as "v2": a view from a side (not iso, not a section).'),
      cut: str('Which way the cutting line runs on that view.', { enum: ['horizontal', 'vertical'] }),
      through: numb('Where the plane lies, as a coordinate of space along the axis the line runs square to: for a horizontal cut of the front view, a height z; for a vertical one, an x. Through the centre of a hole is the usual place (list_faces gives it). Left out: through the middle of the part.'),
      flip: bool('true: seen from the other side of the line (the arrows turn).'),
      at: VEC('Where the middle of the section stands on the paper: [x, y] in mm from its lower left corner.'),
      sheet: numb('Which sheet it stands on. Left out: the sheet of the view it is cut from. On another sheet it is named SECTION A-A, CUT ON SHEET 1, and its cutting line says where it is.'),
    },
    ['view', 'cut', 'at']
  ),
  tool(
    'add_detail_view',
    'Puts a detail on the drawing: a round piece of a view drawn larger, to show and size what is small. The view it comes from gets a thin circle round that piece with a letter; the detail is the same piece inside a circle, named DETAIL B (5:1) under it, with its own scale. Sizes are added to it as to any view.',
    {
      view: str('The view it enlarges, such as "v2" (any view but a detail).'),
      around: VEC('The middle of the piece, on the paper: [x, y] in mm, inside that view (get_drawing gives its box).'),
      radius: numb('How far the piece reaches round that middle, in mm on the paper as the view is drawn now.'),
      scale: numb('The scale of the detail: 5 is 5:1. Left out: twice the scale of the view it comes from.'),
      at: VEC('Where the middle of the detail stands on the paper: [x, y] in mm.'),
      sheet: numb('Which sheet it stands on. Left out: the sheet of the view it enlarges.'),
    },
    ['view', 'around', 'radius', 'at']
  ),
  tool(
    'add_revision',
    'Adds a row to the revision table of a drawing (on its title block, the newest at the top): the next letter (A, then B, …), today\'s date, what changed and who changed it. The title block\'s REV is the newest letter.',
    { drawing: str('The drawing: id or name. Left out: the newest drawing.'), description: str('What changed, in a few words.'), by: str('Who changed it (initials).') },
    ['description']
  ),
  tool(
    'add_surface_symbol',
    'Puts a surface texture symbol (ISO 1302) on a flat face in a view where the face is seen from its side, as a line: standing on it when it faces up, else at the end of a leader from it. Its text says what the surface must be (Ra 1.6). A surface with no symbol of its own is as the title block\'s surface finish says.',
    {
      view: str('The view\'s id, such as "v2".'),
      face: { description: 'The face: "this", a side name such as "top", or { "face": index } from list_faces.' },
      value: str('What the surface must be, such as "Ra 1.6". Left out: the symbol alone.'),
      process: str('"any" (default): made in any way; "removal": material must be taken off (machined); "no_removal": it must not be.', { enum: ['any', 'removal', 'no_removal'] }),
    },
    ['view', 'face']
  ),
  tool(
    'move_view',
    'Moves a view on its sheet, or to another sheet of its drawing, with its dimensions and what else is on it. A view lined up with another (align_view) moves only along its line: the other coordinate is the one that lines it up. To another sheet, it is lined up with none, nor any with it.',
    { view: str('The view\'s id, such as "v2" (get_drawing).'), at: VEC('Where its middle stands on the paper: [x, y] in mm from the lower left corner.'), sheet: numb('To another sheet: its number. Left out: it stays on its sheet.') },
    ['view', 'at']
  ),
  tool(
    'align_view',
    'Lines a view up with another, as first angle projection has them: the top view under the front view with each point of the part at the same x, the views from the left and the right beside it at the same height (sections and the view from below the same way). It then moves only along that line (move_view keeps its other coordinate), goes with the other view when that one moves, and stays lined up when the model changes. Views that share neither direction on the paper (an iso view, a detail) are not lined up; nor are views on different sheets.',
    { view: str('The view to line up, such as "v3".'), with: { type: ['string', 'null'], description: 'The view it is lined up with, such as "v2"; null: with none, it stays where it is.' } },
    ['view', 'with']
  ),
  tool(
    'add_drawing_dimension',
    'Draws a size in a view of a drawing, with its number, measured from the model: between two things (two parallel faces, two holes, a hole and a face, two edges), or of one thing (a hole or a round edge: its diameter, an arc: its radius, a straight edge: its length). It is placed outside the view by itself, each new one further out. It must lie flat in that view, as a length does that is not seen shortened: the width of a plate in the front or the top view, the diameter of a hole in the view that looks into it. What it measures is kept, and the number follows the model when it changes. Refused, with the reason, when it cannot be drawn in that view.',
    {
      view: str('The view\'s id, such as "v2" (add_view, get_drawing).'),
      from: { description: 'A face or an edge of the drawing\'s part: "this", "selected" or "pointed" (the person\'s; two selected things are a distance between them); a side name such as "left"; or { "face": index } or { "edge": index } from list_faces and list_edges. Or a thread: { "thread": feature id } of a revolve with a rise; its size is written as ISO 965 names it, M30×3.5 (the major diameter × the pitch), -LH when it is left-handed, and its tolerance (edit_drawing_dimension, such as "6g") after a hyphen.' },
      to: { description: 'The other one, given the same way, for a distance between two things.' },
      along: str('For a distance that runs at a slant in the view: "horizontal" or "vertical" draws only that part of it. Left out: the distance as it is.', { enum: ['horizontal', 'vertical'] }),
    },
    ['view', 'from']
  ),
  tool(
    'add_datum',
    'Names a datum on a drawing (ISO 5459), for geometric tolerances to refer to: a face (a filled triangle on it, a line out to a square with the letter), or what a dimension sizes, the axis of a hole or a pin or the middle plane between two faces (the triangle in line with the dimension line). Letters go A, B, C, … (not I, O or Q).',
    {
      view: str('For a face: the view where it is seen from its side, as a line (its id, such as "v2").'),
      face: { description: 'The face: "this", a side name such as "bottom", or { "face": index } from list_faces. A round face seen from its side is its outline above its axis.' },
      dimension: str('Instead of a face: a dimension\'s id, such as "m5" (get_drawing).'),
      letter: str('Its letter. Left out: the first that is free.'),
    }
  ),
  tool(
    'add_geometric_tolerance',
    'Puts a geometric tolerance (ISO 1101) on a drawing: a frame with the symbol of its characteristic, the size of its tolerance zone and the datums it refers to (add_datum names them). On a face, with a leader whose arrow is on it: the surface itself is toleranced. On a dimension: what it sizes, the axis of a hole or the middle plane of a slot (the frame stands at the end of its dimension line, or after the number of a diameter). Form (straightness, flatness, circularity, cylindricity) refers to no datum; orientation (parallelism, perpendicularity, angularity), concentricity, symmetry and run-out refer to one at least; position and the profiles may.',
    {
      view: str('For a face: the view where it is seen from its side, as a line.'),
      face: { description: 'The face: "this", a side name such as "top", or { "face": index } from list_faces.' },
      dimension: str('Instead of a face: a dimension\'s id, such as "m5".'),
      characteristic: str('What is toleranced.', { enum: Drawing.CHARACTERISTIC_NAMES }),
      value: str('The tolerance as the frame writes it: "0.05", or "Ø0.1" for a round zone (the position of the axis of a hole).'),
      datums: { type: 'array', items: { type: 'string' }, description: 'The letters of the datums it refers to, the primary first: ["A", "B"]. Up to three.' },
    },
    ['characteristic', 'value']
  ),
  tool(
    'remove_from_drawing',
    'Takes views, dimensions, surface symbols, datums, geometric tolerances or rows of the revision table off their drawing, by id. A view takes with it what is in it, and the sections and details made from it; a dimension the datums and tolerances on it.',
    { ids: { type: 'array', items: { type: 'string' }, description: 'Ids of views ("v2"), dimensions ("m5"), symbols ("s7"), datums ("a8"), tolerances ("g9") and revisions ("r6").' } },
    ['ids']
  ),
  tool(
    'get_drawing',
    'A drawing as it stands: its paper, scale and sheets, where the frame and the title block are, each view with its sheet, where it stands, the box it fills on the paper (mm from the lower left corner) and what it reaches over (the frame, the title block, another view), and each dimension, symbol, datum and tolerance with what it shows, or why it cannot be drawn now. screenshot with "drawing" shows a sheet.',
    { drawing: str('The drawing: id or name. Left out: the newest drawing.') }
  ),
  tool(
    'list_notes',
    'The notes on the model: what the person (or an agent) marked and wrote, each a speech bubble in the page. Call it when they say "fix what I marked", "see my note" or "the notes". Each note says what it marks ("part", "face", "edge" or "point"), on which part, the point in space ("world", where it is now) and in the part\'s own frame ("local", as its sketches are), in mm; the face or edge as it is now, by its index for list_faces and list_edges (and "use", ready to give to a command that takes a face or edges); whether its part or what was marked on it is still there ("where": "ok"; "off": the face is there but no longer under the marked point, which is then its nearest point; "lost": the face or edge is gone; "part_gone": the part was deleted), whether the model has changed since it was made; its text, author, time, status ("open" or "resolved") and the replies in its thread. edit_note answers in the thread and marks a note resolved.',
    {
      id: str('One note, by its id, such as "n2"; or "this": the note the person has selected in the page. Left out: all of them.'),
      status: str('Only the notes that are "open" or "resolved". Left out: all.', { enum: ['open', 'resolved'] }),
    }
  ),
  tool(
    'add_note',
    'Puts a note on the model, as a speech bubble pinned where it says: to show the person something, or to ask about it there. It is kept in the project (and in a shared file, when it is saved), and the person sees it in the view and in the list of notes, where they answer it.',
    {
      text: str(`What the note says, at most ${MAX_NOTE} characters.`),
      at: {
        description:
          'What it marks. "this": what the person has clicked or points at (a face or an edge, at the point they clicked), else the part they selected. A face: a side name such as "top", or { "face": index } from list_faces (with "part" or "body" for whose), at its middle. An edge: { "edge": index } from list_edges, at its middle. A part: { "part": id or name }, at the middle of what it shows. A point: { "point": [x, y, z] } in space, in mm, with "part": the part it belongs to (left out: the current part).',
      },
      marks: str('What is marked, when it is not what "at" names: "point" marks the very point of a face or an edge, "part" the whole part it is on.', { enum: ['part', 'face', 'edge', 'point'] }),
      author: str('Who writes it, as the person sees it, such as "Claude". Left out: "agent".'),
    },
    ['text', 'at']
  ),
  tool(
    'edit_note',
    'Answers in a note\'s thread, marks it resolved (done) or open again, or changes its text. When you have done what a note asks, reply with what you did and resolve it: the person sees both.',
    {
      id: str('The note, such as "n2"; or "this": the note the person has selected.'),
      reply: str(`An answer in its thread, at most ${MAX_NOTE} characters.`),
      resolved: bool('true: done; false: open again.'),
      text: str('The note\'s own text, new.'),
      author: str('Who writes the reply or resolves it, such as "Claude". Left out: "agent".'),
    },
    ['id']
  ),
  tool('delete_note', 'Takes a note off the model, with its thread. To keep it as done, resolve it with edit_note instead.', { id: str('The note, such as "n2"; or "this": the note the person has selected.') }, ['id']),
];

// ------------------------------------------------------------------ the commands
/**
 * @param {object} app
 * @param {object} app.store     the document store (src/store.js)
 * @param {object} app.view      the viewport (src/view/viewport.js)
 * @param {() => boolean} app.editing     a sketch or a feature dialog is open in the page
 * @param {() => void} app.cancelEdit     closes it, discarding
 * @param {() => void} app.ready          called before a change: leave any look-back in the history
 * @param {(featureId: string | null, partId?: string | null) => void} app.shown   a command made or changed this: select it, fit the view
 * @param {() => string | null} app.currentPart   the part being worked on
 * @param {() => string | null} app.homePart      the part a new sketch goes into (never a linked copy or a group)
 * @param {string} [app.build]                    this tab's build (src/version.js)
 * @param {() => string | null} [app.newest]      the published build, when it is not this one (as last looked)
 * @param {() => Promise<string | null>} [app.checkUpdate]  looks what is published (at most once a minute)
 * @param {() => void} [app.reload]               reloads the page with all of the published version, a moment from now
 * @param {() => { selected: object[], pointed: object | null, part: string | null, feature: string | null }} app.chosen
 *   what the person has clicked and what their mouse last rested on. A pick is { kind: 'face' | 'edge', index,
 *   body, part, instance, matrix, point }: `body` a built body's id, `point` in its part's frame, `matrix` where
 *   it is shown (for a linked copy, where the copy shows it); `pointed` also has `ms` (how long ago) and `over`.
 *   Also `dimension`: the number on the model they clicked, { feature, key, value, text, what, unit, change }.
 * @param {(on: boolean) => boolean} app.showDimensions   draws the driving numbers on the model or not; answers what it was
 * @param {() => { camera: object, section: object | null, xray: boolean, alone?: { part: string, name: string } }} app.looking   how the person is looking at the model
 * @param {() => object[]} app.sectionSolids   visible solids at their assembled placements in the displayed pose
 * @param {(section: { plane: string, at?: number, flip?: boolean } | null) => object | null} app.setSection   cuts the model open (view/section.js)
 * @param {(on: boolean) => boolean} app.setXray   draws the solids see-through
 * @param {(blob: Blob, name: string) => void} app.download
 * @param {(doc: object) => string} app.filename
 * @param {ReturnType<typeof createDrawings>} [app.drawings]  the page's drawings (drawing/make.js), with what it has made of them
 * @param {(id: string) => number} [app.activeSheet]  current page of this drawing, or 1
 * @param {(id: string) => void} [app.drawingShown]  a command made or changed this drawing
 */
export function createCommands(app) {
  const { store, view } = app;
  const drawings = app.drawings ?? createDrawings(store.kernel);
  const doc = () => store.state.doc;
  const usedUp = () => new Map(Object.entries(store.state.build?.used ?? {}));
  /** The bar and both commands inspect the same pose, including a paused mechanism. */
  function sectionOf(args) {
    if (store.state.error) throw Error(store.state.error);
    if (!args || typeof args !== 'object' || Array.isArray(args) || Object.keys(args).some((k) => !Object.hasOwn(SECTION_ARGS, k)))
      throw Error('Give "section" as an object with optional "plane", "at" and "flip".');
    const active = args.plane === undefined ? app.looking().section : null;
    if (!active && args.plane === undefined) throw Error('No active section. Give "plane" or turn Section on.');
    const solids = app.sectionSolids(),
      section = resolveSection({ ...active, ...args }, solids),
      result = analyzeSection(solids, section);
    if (result.incomplete) throw Error('The section has an open contour. Move the cut slightly and try again.');
    return { section, ...result };
  }
  /** Every body the kernel built, with where its part stands; `away` when it is not in the picture (hidden, or used up as a tool). */
  function bodies() {
    const d = doc(),
      built = store.state.build?.bodies ?? [],
      world = worldOf(d),
      shown = new Set(sceneOf(d, built, usedUp()).filter((b) => !b.instance).map((b) => b.id));
    return built.map((b) => ({ ...b, matrix: world.get(b.part) ?? Mat.IDENTITY, ...(shown.has(b.id) ? {} : { away: true }) }));
  }
  /** A part by id or by name; nothing given: the current part. */
  function partOf(ref) {
    const d = doc();
    if (ref === undefined || ref === null) {
      const p = partById(d, app.currentPart());
      if (!p) throw Error('There is no part yet: make one with add_part.');
      return p;
    }
    const word = theirWord(ref);
    if (word) {
      // The part the person clicked (in the list or in the view), or the one their mouse rests on.
      const c = app.chosen(),
        p = partById(d, word === 'selected' ? c.part : word === 'pointed' ? c.pointed?.part : c.selected.length ? c.part : c.pointed?.part ?? c.part);
      if (!p)
        throw Error(
          word === 'pointed'
            ? 'The mouse has not come to rest on a part: ask the person to hold it on the part, or to click it.'
            : 'No part is selected: ask the person to click one, in the list or in the view.'
        );
      return p;
    }
    const text = String(ref),
      byId = partById(d, text);
    if (byId) return byId;
    const named = d.parts.filter((x) => x.name.toLowerCase() === text.toLowerCase());
    if (named.length === 1) return named[0];
    throw Error(
      named.length
        ? `${named.length} parts are named "${text}" (${named.map((x) => x.id).join(', ')}): use the id.`
        : `There is no part "${text}". Parts: ${d.parts.map((x) => `${x.id} "${x.name}"`).join(', ') || 'none'}.`
    );
  }
  const ctx = () => ({ current: app.currentPart() ?? undefined });

  // ---- what the person has clicked or points at: "selected", "pointed", and "this" for whichever there is
  const theirWord = (v) => (typeof v === 'string' && ['selected', 'pointed', 'this'].includes(v.toLowerCase()) ? v.toLowerCase() : null);
  /** The picks a word stands for; kind: 'face' or 'edge'. Throws a sentence to pass on when there are none. */
  function theirs(word, kind) {
    const c = app.chosen(),
      selected = c.selected.filter((h) => h.kind === kind),
      pointed = c.pointed?.kind === kind ? [c.pointed] : [],
      hits = word === 'selected' ? selected : word === 'pointed' ? pointed : selected.length ? selected : pointed;
    if (hits.length) return hits;
    const a = kind === 'edge' ? 'an edge' : 'a face',
      other = c.selected.length || c.pointed ? ' (get_selection shows what is.)' : '';
    throw Error(
      (word === 'selected'
        ? `No ${kind} is selected in the page: ask the person to click one (Shift-click adds more).`
        : word === 'pointed'
        ? `The mouse has not come to rest on ${a}: ask the person to hold it there, or to click.`
        : `No ${kind} is selected and the mouse has not come to rest on one: ask the person to click or point at ${a}.`) + other
    );
  }
  const LINKED_FACE = (h) =>
    `That is on ${partById(doc(), h.part)?.name ?? 'a linked copy'}, a linked copy with no history of its own: work on the original, or unlink_part first.`;
  /** The face a command means: the person's ("this"), with `hit` (where they clicked), or one described. */
  function faceFrom(sel) {
    const word = theirWord(sel);
    if (!word) return findFace(bodies(), described(sel), ctx());
    const hits = theirs(word, 'face');
    if (hits.length > 1) throw Error(`${hits.length} faces are selected (${hits.map((h) => `face ${h.index} of body ${h.body}`).join(', ')}): say which, as { "body": id, "face": index }.`);
    if (hits[0].instance) throw Error(LINKED_FACE(hits[0]));
    return { body: findBody(bodies(), hits[0].body), face: hits[0].index, hit: hits[0] };
  }
  /** The edges a command means: the person's, or those described. */
  function edgesFrom(sel, whose = {}) {
    const word = theirWord(sel);
    if (!word) return findEdges(bodies(), described(sel && typeof sel === 'object' && !Array.isArray(sel) ? { ...whose, ...sel } : Array.isArray(sel) ? { ...whose, indices: sel } : sel === 'all' ? { ...whose } : sel), ctx());
    const hits = theirs(word, 'edge');
    if (hits.some((h) => h.instance)) throw Error(LINKED_FACE(hits.find((h) => h.instance)));
    if (new Set(hits.map((h) => h.body)).size > 1) throw Error('The selected edges are on several bodies: one fillet or chamfer takes the edges of one body.');
    return findEdges(bodies(), { body: hits[0].body, indices: [...new Set(hits.map((h) => h.index))] });
  }
  /** The features whose work a face is, read from its labels. */
  function makers(labels) {
    const out = new Map();
    for (const label of labels) {
      const [id, ...as] = label.split('/'),
        f = featureById(doc(), id);
      if (f && !out.has(id)) out.set(id, { id, type: f.type, name: f.name, part: f.part, ...(f.sketch ? { sketch: f.sketch } : {}), as: as.join('/') });
    }
    return [...out.values()];
  }
  /** A feature by id, or the person's: the one selected in the history, or the one that made the face they chose. */
  function featureOf(ref) {
    const word = theirWord(ref);
    if (!word) {
      const f = featureById(doc(), ref);
      if (!f) throw Error(`There is no feature "${ref}".`);
      return f;
    }
    const c = app.chosen();
    if (word !== 'pointed' && c.dimension) return featureById(doc(), c.dimension.feature); // the number they clicked on the model
    if (word !== 'pointed' && c.feature) return featureById(doc(), c.feature);
    const pointed = c.pointed ? [c.pointed] : [],
      h = (word === 'selected' ? c.selected : word === 'pointed' ? pointed : c.selected.length ? c.selected : pointed).at(-1);
    if (!h)
      throw Error('No feature is selected in the history, and no face or edge is selected or pointed at to tell which feature is meant: ask the person to click the feature, or something it made.');
    const topo = topoOfBody(findBody(bodies(), h.body));
    let made = makers(h.kind === 'face' ? topo.faces[h.index].labels : topo.edges[h.index].faces.flatMap((i) => topo.faces[i].labels));
    if (h.kind === 'edge' && made.length > 1) {
      // An edge is where the newer of the features behind its two faces met the older one: the rim of a hole is the hole's.
      const order = doc().features.map((f) => f.id);
      made = [made.reduce((a, b) => (order.indexOf(b.id) > order.indexOf(a.id) ? b : a))];
    }
    if (made.length === 1) return featureById(doc(), made[0].id);
    throw Error(
      made.length
        ? `That ${h.kind} is the work of several features: ${made.map((m) => `${m.name} (${m.id})`).join(', ')}. Say which by its id.`
        : `It is not known which feature made that ${h.kind}: say which by its id.`
    );
  }
  /** The numbers behind a size, as a row carries them. */
  function sizeRow(body, kind, index) {
    const s = sizeOf(body, kind, index),
      out = { measures: s.text };
    for (const k of ['size', 'diameter', 'radius', 'length']) if (s[k] !== undefined) out[k] = round(s[k]);
    if (s.hole) out.hole = true;
    return out;
  }
  /** What lies between two picks, as a row. */
  function betweenRow(m) {
    return {
      what: m.what,
      measures: m.text,
      ...(m.distance !== undefined ? { distance: round(m.distance), from: round(m.from), to: round(m.to), delta: round(m.delta) } : {}),
      ...(m.angle !== undefined ? { angle: round(m.angle) } : {}),
    };
  }
  const asPick = (h) => ({ body: { ...findBody(bodies(), h.body), matrix: h.matrix }, kind: h.kind, index: h.index, point: Mat.point(h.matrix, h.point) });
  /** Faces or edges to measure: the person's ("this"), or one described by a side, { face: index } or { edge: index }. */
  function picksFrom(ref) {
    const word = theirWord(ref);
    if (word) {
      const c = app.chosen(),
        pointed = c.pointed ? [c.pointed] : [],
        hits = word === 'selected' ? c.selected : word === 'pointed' ? pointed : c.selected.length ? c.selected : pointed;
      if (!hits.length)
        throw Error(
          word === 'pointed'
            ? 'The mouse has not come to rest on a face or an edge: ask the person to hold it there, or to click.'
            : 'Nothing is selected in the page: ask the person to click a face or an edge (Shift-click a second one to measure between them; with a finger, Measure to another and a second tap), or say what to measure with "from" and "to".'
        );
      return hits.map(asPick);
    }
    if (ref && typeof ref === 'object' && !Array.isArray(ref) && ref.edge !== undefined) {
      const sel = described(ref),
        body = findBody(bodies(), sel.body, { ...ctx(), part: sel.part });
      if (!Number.isInteger(ref.edge) || !topoOfBody(body).edges[ref.edge]) throw Error(`Body ${body.id} has no edge ${ref.edge} (see list_edges).`);
      return [{ body, kind: 'edge', index: ref.edge }];
    }
    const { body, face } = findFace(bodies(), described(ref), ctx());
    return [{ body, kind: 'face', index: face }];
  }
  /** A driving number as a row: what it is, where, and how it is changed. */
  function dimensionRow(x) {
    const f = featureById(doc(), x.feature);
    return {
      feature: x.feature,
      feature_name: f?.name,
      part: f?.part,
      is: x.what,
      value: round(x.value),
      ...(x.formula ? { formula: x.formula } : {}),
      unit: x.unit,
      shown_as: x.text,
      ...(x.at ? { at: round(x.at) } : {}),
      ...(x.edit ?? x.change ? { change_with: (x.edit ?? x.change).command, arguments: x.edit ? x.edit.args(x.value) : x.change.args } : { measured: true }),
    };
  }
  /** A pick as a row to read: where it is in space, on what, made by what. */
  function hitRow(h) {
    const body = { ...findBody(bodies(), h.body), matrix: h.matrix },
      base = { kind: h.kind, part: h.part, part_name: partById(doc(), h.part)?.name, body: h.body, ...(h.instance ? { linked_copy: true } : {}) },
      point = round(Mat.point(h.matrix, h.point));
    if (h.kind === 'face') {
      const { face, kind, ...row } = describeFaces(body)[h.index],
        own = topoOfBody(body).faces[h.index];
      return {
        ...base,
        face,
        surface: kind,
        ...row,
        ...sizeRow(body, 'face', h.index),
        point,
        ...(own.plane ? { at: round(toLocal(canonicalFrame(own.plane.n, own.plane.d), h.point).slice(0, 2)) } : {}),
        made_by: makers(own.labels),
      };
    }
    const { edge, kind, ...row } = describeEdges(body).find((r) => r.edge === h.index) ?? { edge: h.index },
      faces = topoOfBody(body).faces;
    return { ...base, edge, curve: kind, ...row, ...sizeRow(body, 'edge', h.index), point, made_by: makers((row.faces ?? []).flatMap((i) => faces[i].labels)) };
  }
  function selectionInfo() {
    const c = app.chosen(),
      part = partById(doc(), c.part),
      f = featureById(doc(), c.feature);
    return {
      selected: c.selected.map(hitRow),
      pointed: c.pointed ? { ...hitRow(c.pointed), seconds_ago: round(c.pointed.ms / 1000, 1), mouse_in_view: c.pointed.over } : null,
      part: part ? { id: part.id, name: part.name, ...(part.description ? { description: part.description } : {}) } : null,
      feature: f ? { id: f.id, type: f.type, name: f.name, part: f.part, ...(f.description ? { description: f.description } : {}) } : null,
      ...(c.dimension ? { dimension: dimensionRow(c.dimension) } : {}),
      ...(noteById(doc(), app.selectedNote?.() ?? '') ? { note: noteRow(noteById(doc(), app.selectedNote())) } : {}),
    };
  }
  // ---- notes on the model (doc/notes.js)
  /** A note by id, or the one the person has selected ("this"). */
  function noteOf(ref) {
    if (theirWord(ref)) {
      const n = noteById(doc(), app.selectedNote?.() ?? '');
      if (!n) throw Error('No note is selected in the page: ask the person to click its bubble or its row in the list of notes, or give its id (list_notes).');
      return n;
    }
    const n = noteById(doc(), String(ref));
    if (!n) throw Error(`There is no note "${ref}". Notes: ${notesOf(doc()).map((x) => x.id).join(', ') || 'none'}.`);
    return n;
  }
  /** What the model is now, as a note is made on it: with the shared file it came from. */
  const versionNow = () => {
    const o = app.share?.opened?.();
    return modelVersion(doc(), o ? { name: o.name, version: o.base ?? o.version } : null);
  };
  /** A note as an agent reads it: where its mark is now, and what the model was when it was made. */
  function noteRow(n, list = bodies(), world = worldOf(doc()), version = versionNow()) {
    const t = n.target,
      now = whereNow(doc(), n, list, world),
      part = now.part ? partById(doc(), now.part) : null,
      there = now.status === 'ok' || now.status === 'off',
      // a linked copy shows its original's faces and edges: what is done to them is done to the original
      use = !there ? null : part?.link ? { part: part.id } : now.face !== undefined ? { face: now.face, body: now.body } : now.edge !== undefined ? { edges: { body: now.body, indices: [now.edge] } } : part ? { part: part.id } : null;
    return {
      id: n.id,
      status: n.status,
      text: n.text,
      author: n.author,
      created: n.created,
      ...(n.modified ? { modified: n.modified } : {}),
      ...(n.resolved ? { resolved: n.resolved } : {}),
      marks: t.kind,
      part: t.part,
      part_name: part?.name ?? t.part_name,
      ...(part && part.name !== t.part_name ? { part_name_then: t.part_name } : {}),
      where: now.status,
      ...(part?.link ? { linked_copy_of: part.link, linked: `a linked copy: its face or edge is the original's (${part.link}); change the original, or unlink_part first to change this one alone` } : {}),
      ...(now.face !== undefined ? { face: now.face, body: now.body } : {}),
      ...(now.edge !== undefined ? { edge: now.edge, body: now.body } : {}),
      ...(t.index !== undefined ? { index_then: t.index } : {}),
      units: NOTE_UNITS,
      world: round(now.world),
      local: round(now.local),
      ...(now.moved ? { world_then: round(t.world) } : {}),
      ...(use ? { use } : {}),
      ...(n.camera ? { camera: { target: round(n.camera.target), quat: round(n.camera.quat, 6), dist: round(n.camera.dist), projection: n.camera.ortho ? 'orthographic' : 'perspective' } } : {}),
      model: { ...n.model, changed_since: n.model.key !== version.key },
      replies: n.replies,
    };
  }
  /** Who an agent writes as. */
  const agentAuthor = (name) => {
    if (name !== undefined && (typeof name !== 'string' || !name.trim() || name.length > 80)) throw Error('"author" is a name of at most 80 characters.');
    return { kind: 'agent', name: name?.trim() || 'agent' };
  };
  const noteText = (v, what) => {
    if (typeof v !== 'string' || !v.trim()) throw Error(`${what} needs some text.`);
    if (v.length > MAX_NOTE) throw Error(`${what} is at most ${MAX_NOTE} characters.`);
    return v.trim();
  };
  /** What add_note's "at" means: a pick { kind, part, body, face?, edge?, local }. */
  function markFrom(at) {
    const d = doc(),
      list = bodies(),
      world = worldOf(d),
      inPart = (b, p) => Mat.point(Mat.invert(world.get(b.part) ?? Mat.IDENTITY), p);
    const word = theirWord(at);
    if (word) {
      const c = app.chosen(),
        pointed = c.pointed ? [c.pointed] : [],
        hits = word === 'selected' ? c.selected : word === 'pointed' ? pointed : c.selected.length ? c.selected : pointed;
      const h = hits.at(-1);
      if (h) {
        const body = findBody(list, h.body);
        return { kind: h.kind, part: h.part, body, [h.kind]: h.index, local: h.point, matrix: h.matrix };
      }
      if (word !== 'pointed' && c.part) return partMark(partById(d, c.part));
      throw Error('Nothing is selected or pointed at in the page: ask the person to click what they mean, or say what to mark.');
    }
    if (typeof at === 'string') at = { side: at };
    if (!at || typeof at !== 'object' || Array.isArray(at)) throw Error('Say what the note marks: "this", a side such as "top", { "face": index }, { "edge": index }, { "part": id } or { "point": [x, y, z] }.');
    if (at.point !== undefined) {
      if (!Array.isArray(at.point) || at.point.length !== 3 || !at.point.every(Number.isFinite)) throw Error('"point" is three numbers: x, y and z in space, in mm.');
      const p = at.part !== undefined ? partOf(at.part) : partOf(),
        m = world.get(p.id) ?? Mat.IDENTITY;
      return { kind: 'point', part: p.id, local: Mat.point(Mat.invert(m), at.point), matrix: m };
    }
    if (at.edge !== undefined) {
      const [e] = findEdges(list, described({ body: at.body, part: at.part, indices: [at.edge] }), ctx());
      return { kind: 'edge', part: e.body.part, body: e.body, edge: e.edge, local: topoOfBody(e.body).edges[e.edge].mid, matrix: e.body.matrix };
    }
    if (at.face !== undefined || at.side !== undefined) {
      const { body, face } = findFace(list, described(at), ctx());
      return { kind: 'face', part: body.part, body, face, local: topoOfBody(body).faces[face].center, matrix: body.matrix };
    }
    if (at.part !== undefined) return partMark(partOf(at.part));
    throw Error('Say what the note marks: "this", a side such as "top", { "face": index }, { "edge": index }, { "part": id } or { "point": [x, y, z] }.');
    function partMark(p) {
      const box = boxOf(d, p.id, list),
        m = world.get(p.id) ?? Mat.IDENTITY,
        mid = box ? box[0].map((v, i) => (v + box[1][i]) / 2) : Mat.point(m, [0, 0, 0]);
      return { kind: 'part', part: p.id, local: inPart({ part: p.id }, mid), matrix: m };
    }
  }
  /** Makes `next` the document: a change of notes only, which leaves the camera and what is selected as they are. */
  async function noteChange(next, label) {
    store.commit(next, label, source);
    const st = await settled();
    if (st.error) throw Error(st.error);
    app.notesChanged?.();
  }
  /** A face or edge description with its "part" (an id or a name) made an id. */
  const described = (s) => (s && typeof s === 'object' && !Array.isArray(s) && s.part !== undefined ? { ...s, part: partOf(s.part).id } : s);
  /** The bodies a listing is about: one by id, those of a part, or all that are in the picture. */
  function bodiesFor(a) {
    const list = bodies();
    if (a.body !== undefined) return [findBody(list, a.body)];
    if (a.part !== undefined) {
      const p = partOf(a.part),
        inside = p.group ? new Set(descendantsOf(doc(), p.id)) : null,
        own = list.filter((b) => (inside ? inside.has(b.part) && !b.away : b.part === p.id));
      if (!own.length)
        throw Error(`${p.name} (${p.id}) has no body${p.link ? ': it is a linked copy and shows the bodies of ' + p.link : p.group ? ': it is a group with nothing built in it' : ''}.`);
      return own;
    }
    return list.filter((b) => !b.away);
  }
  const vec3 = (v, what, fallback) => {
    if (v === undefined) return fallback;
    if (!Array.isArray(v) || v.length !== 3 || !v.every(Number.isFinite)) throw Error(`"${what}" must be three numbers.`);
    return [...v];
  };
  const parentFrom = (ref) => (ref === undefined || ref === null || ref === '' ? null : partOf(ref).id);
  /** A description as it is kept: text, or undefined for none. */
  function descriptionFrom(v) {
    if (v === null || v === '') return undefined;
    if (typeof v !== 'string') throw Error('"description" is text.');
    const why = descriptionProblem(v.trim());
    if (why) throw Error(why);
    return v.trim() || undefined;
  }
  const described_ = (x, v) => {
    const { description: _, ...rest } = x,
      text = descriptionFrom(v);
    return text ? { ...rest, description: text } : rest;
  };
  /** The line a joint of part `p` turns about or slides along, in the part's own frame: { at, axis, from }. */
  function jointAxis(p, ref) {
    if (typeof ref === 'string' && ['x', 'y', 'z'].includes(ref.toLowerCase())) {
      const k = 'xyz'.indexOf(ref.toLowerCase());
      return { at: [0, 0, 0], axis: [0, 1, 2].map((i) => +(i === k)), from: `its own ${ref.toUpperCase()} axis` };
    }
    const own = ref && typeof ref === 'object' && !Array.isArray(ref) && ref.part === undefined && ref.body === undefined;
    if (p.group && (own || (typeof ref === 'string' && SIDE_NAMES.includes(ref))))
      throw Error(`${p.name} is a group and has no faces of its own: say whose face or edge the axis is with "part" (a part in it, or the one it hangs on).`);
    const scoped = typeof ref === 'string' && !theirWord(ref) && SIDE_NAMES.includes(ref) ? { side: ref, part: p.id } : own ? { ...ref, part: p.id } : ref;
    if (scoped === undefined || scoped === null || (typeof scoped === 'string' && !theirWord(scoped)))
      throw Error('"axis" is "x", "y" or "z", or a face or an edge: "this", { "face": index }, { "edge": index }, or a side name such as "top".');
    const picks = picksFrom(scoped);
    if (picks.length !== 1) throw Error(`${picks.length} faces and edges are selected: the axis is one of them. Ask the person to select only the hole, the pin or the edge it turns about.`);
    const line = axisOf(picks[0]);
    if (!line) throw Error(`That ${picks[0].kind} gives no axis (it is neither round about one, nor straight, nor flat): choose a hole, a pin, a circular or straight edge, or a flat face.`);
    const inv = Mat.invert(worldOf(doc()).get(p.id));
    return { at: Mat.point(inv, line.p), axis: Mat.dir(inv, line.dir), from: line.from };
  }
  const limitsFrom = (joint, args) => {
    for (const k of ['min', 'max']) {
      if (args[k] === undefined) continue;
      const given = args[k] === null ? null : amountOf(doc(), args[k], k);
      joint = withFormula(joint, k, given?.formula);
      if (given) joint[k] = given.value;
      else delete joint[k];
    }
    return joint;
  };

  /** Resolves with the store's state once the kernel has answered the latest request. */
  function settled(timeout = 180000) {
    return new Promise((resolve, reject) => {
      let off = null,
        done = false;
      const timer = setTimeout(() => {
        done = true;
        off?.();
        reject(Error('The geometry kernel did not answer in time.'));
      }, timeout);
      off = store.subscribe((state) => {
        if (done || state.busy) return;
        done = true;
        clearTimeout(timer);
        queueMicrotask(() => off?.());
        resolve(state);
      });
    });
  }
  function free() {
    app.ready();
    if (app.editing())
      throw Error('A sketch or a feature dialog is open in the page. Finish or cancel it there, or call cancel_edit, before changing the model.');
  }
  function sketchOf(id) {
    if (theirWord(id)) {
      // The person's sketch: the one they selected, or the one behind the extrusion they selected or point at.
      const own = featureOf(id),
        sk = own.type === 'sketch' ? own : featureById(doc(), own.sketch);
      if (!sk) throw Error(`${own.name} (${own.id}) is ${own.type === 'extrude' ? 'an' : 'a'} ${own.type}: it was not made from a sketch.`);
      return sk;
    }
    const f = id === undefined ? [...doc().features].reverse().find((f) => f.type === 'sketch') : featureById(doc(), id);
    if (!f) throw Error(id === undefined ? 'There is no sketch yet: make one with add_sketch.' : `There is no feature "${id}".`);
    if (f.type !== 'sketch') throw Error(`${f.name} (${f.id}) is ${f.type === 'extrude' ? 'an' : 'a'} ${f.type}, not a sketch.`);
    return f;
  }
  const resultOf = (id) => store.state.build?.features.find((r) => r.id === id);
  const problems = () =>
    (store.state.build?.features ?? [])
      .filter((r) => r.status === 'warning' || r.status === 'error')
      .map((r) => ({ id: r.id, name: featureById(doc(), r.id)?.name, status: r.status, message: r.message }));
  const bodyRows = () =>
    bodies().map((b) => ({
      id: b.id,
      part: b.part,
      name: doc().bodies[b.id]?.name ?? 'Body ' + b.id.slice(1),
      volume: round(b.volume, 3),
      box: round(Mat.box(b.matrix, b.bbox)),
      lumps: b.lumps,
      faces: b.mesh.faces.length,
      ...(doc().bodies[b.id]?.hidden ? { hidden: true } : {}),
      ...(b.away ? { shown: false } : {}),
    }));
  /** The box in space round what a part shows (its own bodies and those under it), or null. */
  function boxOf(d, pid, list = bodies()) {
    const frame = worldOf(d).get(pid),
      boxes = contentOf(d, pid).flatMap((item) => list.filter((b) => b.part === item.from).map((b) => Mat.box(Mat.mul(frame, item.rel), b.bbox)));
    if (!boxes.length) return null;
    return [[0, 1, 2].map((i) => Math.min(...boxes.map((b) => b[0][i]))), [0, 1, 2].map((i) => Math.max(...boxes.map((b) => b[1][i])))];
  }
  function partRows() {
    const d = doc(),
      list = bodies(),
      used = usedUp();
    return d.parts.map((p) => {
      const fs = featuresOf(d, p.id),
        box = boxOf(d, p.id, list);
      return {
        id: p.id,
        name: p.name,
        ...(p.description ? { description: p.description } : {}),
        kind: p.source ? 'linked import' : p.group ? 'group' : p.link ? 'linked copy' : fs.length ? 'part' : 'empty',
        ...(p.link ? { copy_of: p.link } : {}),
        ...(p.source ? { from_file: shared?.sourceRow(p) ?? { file: p.source.name, version: p.source.version } } : {}),
        ...(!p.source && importOf(d, p.id) ? { in_import: importOf(d, p.id).id } : {}),
        ...(p.group ? { contains: childrenOf(d, p.id).map((x) => x.id) } : {}),
        parent: p.parent ?? null,
        position: round(p.pos),
        rotation: round(p.rot),
        ...(p.formulas ? { formulas: { ...p.formulas } } : {}),
        ...(p.joint ? { joint: jointRow(d, p) } : {}),
        ...(p.pin ? { pin: pinRow(d, p) } : {}),
        ...(p.hidden ? { hidden: true } : {}),
        ...(p.color ? { color: p.color } : {}),
        ...(p.material ? { material: p.material } : {}),
        ...(p.paint?.length ? { painted_faces: p.paint.length } : {}),
        ...(used.has(p.id) ? { tool_of: used.get(p.id) } : {}),
        features: fs.map((f) => f.id),
        bodies: list.filter((b) => b.part === p.id).map((b) => b.id),
        ...(box ? { box: round(box) } : {}),
      };
    });
  }
  /** A part's joint as get_state shows it: where its axis is in space, how far it has moved, and what moves with it. */
  function jointRow(d, p) {
    const j = p.joint,
      { through, along } = axisInSpace(d, p),
      leader = j.follows ? partById(d, j.follows.part) : null,
      followers = followersOf(d, p.id),
      together = jointSet(d, p.id).order.length > 1,
      range = together ? jointRange(d, p.id) : null;
    const said = [
      leader ? `it moves with ${leader.name} (${leader.id}), ${round(j.follows.ratio, 6)} times as far` : '',
      followers.length ? `${followers.map((x) => `${x.name} (${x.id})`).join(', ')} ${followers.length > 1 ? 'move' : 'moves'} with it` : '',
      together ? (rangeText(range) ? `with what moves with it, it can go ${rangeText(range)}` : 'nothing that moves with it has limits') : '',
      ...loopsThrough(d, p.id).map(
        (x) => `it is in the loop that the pin of ${x.name} (${x.id}) closes: moving it moves ${loopOf(d, x).filter((y) => y !== p.id).map((y) => partById(d, y).name).join(', ')} to keep the loop closed`
      ),
    ].filter(Boolean);
    return {
      type: j.type,
      value: round(j.value),
      unit: UNIT[j.type],
      ...(j.min !== undefined ? { min: round(j.min) } : {}),
      ...(j.max !== undefined ? { max: round(j.max) } : {}),
      through: round(through),
      along: round(along),
      ...(j.formulas ? { formulas: { ...j.formulas } } : {}),
      ...(j.follows ? { follows: { part: j.follows.part, ratio: round(j.follows.ratio, 6), offset: round(j.follows.offset), ...(j.follows.formulas ? { formulas: { ...j.follows.formulas } } : {}) } } : {}),
      ...(followers.length ? { followed_by: followers.map((x) => x.id) } : {}),
      moves: `${j.type === 'revolute' ? 'turns about' : 'slides along'} the line through "through" along "along"${rangeText(j) ? ', ' + rangeText(j) : ''}; at ${valueText(j)} now${said.length ? '; ' + said.join('; ') : ''}. position and rotation are where it stands at 0.`,
    };
  }
  /** A part's pin as get_state shows it: its line in space, what it is held on, whether it holds, the loop it closes. */
  function pinRow(d, p) {
    const g = pinGap(d, p),
      on = partById(d, p.pin.on.part),
      loop = loopOf(d, p);
    return {
      on: p.pin.on.part,
      through: round(g.through),
      along: round(g.along),
      holds: pinHolds(g),
      ...(pinHolds(g) ? {} : { gap: round(g.gap, 3), angle: round(g.angle, 3) }),
      loop,
      closes: `its line through "through" along "along" is held on a line of ${on.name}; the loop runs through the joints of ${
        loop.map((x) => partById(d, x).name).join(', ') || 'nothing (no joint can move it)'
      }, which move together to keep it closed.`,
    };
  }
  /** The joints whose values differ between two documents, but `except`'s: [{ part, value }]. */
  const movedJoints = (before, after, except) =>
    after.parts.filter((x) => x.joint && x.id !== except && Math.abs((partById(before, x.id)?.joint?.value ?? 0) - x.joint.value) > 1e-9).map((x) => ({ part: x.id, value: round(x.joint.value) }));
  const partOutcome = (pid, more = {}) => ({ part: partRows().find((x) => x.id === pid) ?? null, ...more, problems: problems(), bodies: bodyRows() });

  function sketchInfo(f) {
    // Use the plane when this sketch was built. A later cut can remove the face altogether.
    const frame = resultOf(f.id)?.frame,
      ix = indexSketch(f),
      at = (id) => {
        const p = ix.point(id);
        return [round(p.x), round(p.y)];
      };
    let regions = [];
    try {
      regions = findRegions(f);
    } catch {
      /* a sketch that cannot be arranged has no regions */
    }
    return {
      id: f.id,
      name: f.name,
      part: f.part,
      ...(frame ? { frame: { origin: round(frame.o, 6), x: round(frame.x, 6), y: round(frame.y, 6), normal: round(frame.n, 6) } } : {}),
      plane: f.plane.kind === 'base' ? f.plane.base : { face_of_body: f.plane.ref.body },
      ...(f.plane.offset ? { offset: round(f.plane.offset) } : {}),
      degrees_of_freedom: analyseSketch(f).dof,
      entities: f.entities.map((e) => {
        const base = { id: e.id, type: e.type, ...(e.construction ? { construction: true } : {}) };
        if (e.type === 'line') return { ...base, from: at(e.a), to: at(e.b), points: { from: e.a, to: e.b } };
        if (e.type === 'circle') return { ...base, center: at(e.c), radius: round(e.r), points: { center: e.c } };
        if (e.type === 'arc') return { ...base, center: at(e.c), from: at(e.a), to: at(e.b), points: { center: e.c, from: e.a, to: e.b } };
        return { ...base, at: at(e.p), points: { at: e.p } };
      }),
      dimensions: f.constraints
        .filter((c) => DIMENSIONS.includes(c.type))
        .map((c) => ({
          id: c.id,
          type: c.type === 'distance' ? { h: 'horizontal distance', v: 'vertical distance' }[c.mode] ?? 'distance' : c.type,
          refs: c.refs,
          value: round(c.value),
          ...(c.formula ? { formula: c.formula } : {}),
          ...(c.driven ? { reference: true } : {}),
        })),
      constraints: f.constraints.filter((c) => !DIMENSIONS.includes(c.type)).map((c) => ({ id: c.id, type: c.type, refs: c.refs })),
      regions: regions.map((r, i) => ({ region: i, area: round(r.area), inside: round(r.inside), holes: r.holes.length, outline: r.key.split(',') })),
    };
  }

  function summary(f) {
    if (f.type === 'sketch') {
      const formulas = f.constraints.filter((c) => c.formula).map((c) => [c.id, c.formula]);
      let regions = 0;
      try {
        regions = findRegions(f).length;
      } catch {
        /* none */
      }
      return {
        plane: f.plane.kind === 'base' ? f.plane.base : { face_of_body: f.plane.ref.body },
        ...(f.plane.offset ? { offset: f.plane.offset } : {}),
        ...(formulas.length ? { dimension_formulas: Object.fromEntries(formulas) } : {}),
        entities: f.entities.length,
        regions,
        degrees_of_freedom: analyseSketch(f).dof,
      };
    }
    if (f.type === 'extrude')
      return {
        sketch: f.sketch,
        operation: f.operation,
        ...(f.extent.distance === 'all' ? { through_all: true } : { distance: f.extent.distance }),
        ...(f.extent.type === 'symmetric' ? { symmetric: true } : {}),
        ...(f.extent.type === 'twoSides' ? { distance2: f.extent.distance2 } : {}),
        ...(f.flip ? { flip: true } : {}),
        profiles: f.profiles.length,
      };
    if (f.type === 'revolve') return { sketch: f.sketch, axis: f.axis, angle: f.angle, ...(f.rise > 0 ? { rise: f.rise, ...(f.left_handed ? { left_handed: true } : {}) } : {}), operation: f.operation, ...(f.flip ? { flip: true } : {}), profiles: f.profiles.length };
    if (f.type === 'import') return { format: f.format, bytes: f.bytes };
    if (f.type === 'hole') return { diameter: f.diameter, ...(f.depth === 'all' ? { through_all: true } : { depth: f.depth }), at: round(f.at), on_body: f.face?.body };
    if (f.type === 'fillet') return { radius: f.radius, edges: f.edges.length };
    if (f.type === 'chamfer') return { distance: f.distance, edges: f.edges.length };
    if (f.type === 'shell') return { thickness: f.thickness, opened: f.faces.length, body: f.faces[0]?.body };
    if (f.type === 'sweep') return { sketch: f.sketch, path: f.path, operation: f.operation, profiles: f.profiles.length };
    if (f.type === 'loft') return { sketches: f.sections.map((s) => s.sketch), ...(f.ruled ? { ruled: true } : {}), operation: f.operation };
    if (f.type === 'mirror') return { plane: f.plane.kind === 'base' ? f.plane.base : { face_of_body: f.plane.ref.body }, ...(f.replace ? { replace: true } : {}) };
    if (f.type === 'box') return { size: f.size, origin: f.origin };
    if (f.type === 'cylinder') return { diameter: f.diameter, height: f.height, origin: f.origin };
    if (f.type === 'sphere') return { diameter: f.diameter, origin: f.origin };
    if (f.type === 'combine') return { operation: f.operation, with: f.tools, ...(f.keep ? { keep: true } : {}) };
    return {};
  }

  /** Which CoreCAD this tab runs, and whether a newer one is published (as last looked). */
  const appInfo = () => {
    const newest = app.newest?.() ?? null;
    return { build: app.build ?? null, update_available: !!newest, ...(newest ? { newest, how: 'reload_app loads it' } : {}) };
  };
  function stateInfo() {
    const st = store.state;
    return {
      project: st.doc.meta.name,
      ...(st.doc.meta.description ? { description: st.doc.meta.description } : {}),
      app: appInfo(),
      units: 'mm',
      ...(numbersOf(st.doc).length ? { numbers: numberRows(st.doc) } : {}),
      parts: partRows(),
      current_part: app.currentPart() ?? null,
      features: st.doc.features.map((f) => {
        const r = resultOf(f.id);
        return { id: f.id, part: f.part, type: f.type, name: f.name, ...(f.description ? { description: f.description } : {}), status: r?.status ?? 'unknown', ...(r?.message ? { message: r.message } : {}), ...summary(f), ...(f.formulas ? { formulas: f.formulas } : {}) };
      }),
      bodies: bodyRows(),
      ...(notesOf(st.doc).length
        ? { notes: { open: notesOf(st.doc).filter((n) => n.status === 'open').length, resolved: notesOf(st.doc).filter((n) => n.status === 'resolved').length, read_with: 'list_notes' } }
        : {}),
      drawings: Drawing.drawingsOf(st.doc).map((d) => ({ id: d.id, name: d.name, part: d.part, sheet: d.sheet, scale: Drawing.scaleText(d.scale), ...(Drawing.sheetsOf(d) > 1 ? { sheets: Drawing.sheetsOf(d) } : {}), views: d.views.length, dimensions: d.dims.length })),
      editing: app.editing(),
      can_undo: store.history.canUndo,
      can_redo: store.history.canRedo,
      ...(st.error ? { error: st.error } : {}),
    };
  }

  /** What a command that changed feature `id` answers. */
  const outcome = (id, more = {}) => {
    const f = featureById(doc(), id),
      r = resultOf(id);
    return {
      id,
      part: f?.part,
      type: f?.type,
      name: f?.name,
      status: r?.status ?? 'unknown',
      ...(r?.message ? { message: r.message } : {}),
      ...more,
      problems: problems(),
      bodies: bodyRows(),
    };
  };

  // Shared folders and files, when the page has a store (app.share).
  const shared = app.share
    ? createSharedCommands({ doc, store, app, share: app.share, settled: (...x) => settled(...x), free: () => free(), commit: (...x) => commit(...x), partOf: (x) => partOf(x), partOutcome: (...x) => partOutcome(...x), stateInfo: () => stateInfo() })
    : null;
  const tools = shared ? [...TOOLS, ...shared.tools] : TOOLS;

  /** Makes `next` the document. A sketch-only change needs no trial: the solver has accepted it. */
  async function commit(next, label, id, partId = null) {
    const refused = libraryRefusal(doc(), next);
    if (refused) {
      store.cancelPreview(); // a feature tried first is not left showing
      await settled();
      throw Error(refused);
    }
    store.commit(next, label, source);
    const st = await settled();
    if (st.error) throw Error(st.error);
    app.shown(id ?? null, partId);
  }

  /** Makes `next` the document unless it breaks a feature that was whole (a move can pull a tool out of what it cuts). */
  async function partChange(next, label, pid, more) {
    if (next.features.some((f) => f.type === 'combine' && !f.suppressed)) await trial(next);
    await commit(next, label, null, pid);
    return partOutcome(pid, more);
  }

  /** The parts a combine of `target` is given, as ids. */
  function toolsFrom(list, target) {
    if (!Array.isArray(list) || !list.length) throw Error('"with" lists the other parts, by id or name.');
    const no = new Set([target.id, ...ancestorsOf(doc(), target.id)]);
    const ids = list.map((ref) => {
      const p = partOf(ref);
      if (p.id === target.id) throw Error(`${p.name} cannot be combined with itself.`);
      if (no.has(p.id)) throw Error(`${target.name} stands under ${p.name}, so it is part of it: it cannot be combined with it.`);
      return p.id;
    });
    return [...new Set(ids)];
  }
  /** The parts a combine uses up are put under the part it changes (they stay where they are in space). */
  function adopt(next, feature) {
    if (!feature.keep) for (const t of feature.tools) if (!ancestorsOf(next, t).includes(feature.part)) next = setParent(next, t, feature.part);
    return next;
  }

  /** Tries `next` (in which `feature` is new or changed) as a preview, and commits it only if that feature builds. */
  async function apply(next, feature, label) {
    const errors = validateFeature(feature);
    if (errors.length) throw Error(errors.join(' '));
    store.preview(next);
    const st = await settled();
    const r = st.build?.features.find((x) => x.id === feature.id);
    if (st.error || !r || r.status === 'error') {
      const why = st.error || (r ? [r.message, r.detail].filter(Boolean).join(' ') : 'The feature could not be built.');
      store.cancelPreview();
      await settled();
      throw Error(why);
    }
    await commit(next, label, feature.id);
    return outcome(feature.id);
  }

  /** The arguments with the sizes in `keys` worked out (a formula of named numbers gives its value), and the formulas given. */
  function amounts(a, keys) {
    const out = { ...a },
      formulas = {};
    for (const k of keys)
      if (a[k] !== undefined && a[k] !== null && a[k] !== 'all') {
        const n = amountOf(doc(), a[k], `"${k}"`);
        out[k] = n.value;
        if (n.formula) formulas[k] = n.formula;
      }
    return { a: out, formulas, given: keys.filter((k) => a[k] !== undefined) };
  }
  /** A feature with the formulas of the sizes given set: kept where one was given, let go of where a number was. */
  const formulated = (f, { formulas, given }) => given.filter((k) => FORMULA_FIELDS[f.type]?.[k]).reduce((x, k) => withFormula(x, k, formulas[k]), f);
  /** Tries `next` as a preview; refused, with the reason, when it breaks a feature that was whole. */
  async function trial(next) {
    const before = new Set(problems().filter((x) => x.status === 'error').map((x) => x.id));
    store.preview(next);
    const st = await settled(),
      broken = (st.build?.features ?? []).filter((r) => r.status === 'error' && !before.has(r.id));
    if (st.error || broken.length) {
      store.cancelPreview();
      await settled();
      throw Error(st.error || 'That would break ' + broken.map((r) => `${featureById(next, r.id)?.name} (${r.id}): ${r.message}`).join(' '));
    }
  }

  async function sketchChange(sk, sketch, label, more = {}) {
    await commit(updateFeature(doc(), sk.id, sketch), label, sk.id);
    return outcome(sk.id, { ...more, sketch: sketchInfo(featureById(doc(), sk.id)) });
  }

  /** The line of a sketch that a revolve turns about, by its id. */
  function axisFrom(sk, id) {
    const e = indexSketch(sk).entity(String(id));
    if (e?.type !== 'line') throw Error(`"axis" is the id of a line of ${sk.name}${e ? `: ${id} is ${e.type === 'arc' ? 'an' : 'a'} ${e.type}` : `, and it has no "${id}"`}. Its lines: ${sk.entities.filter((x) => x.type === 'line').map((x) => x.id).join(', ') || 'none'}.`);
    return e.id;
  }
  function regionsFor(sk, which = 'outer') {
    const regions = findRegions(sk);
    if (!regions.length) throw Error(`${sk.name} has no closed region: close its outline first.`);
    if (which === 'all') return regions;
    if (which === 'outer') {
      // Not lying in a hole of another region: the outlines, with their holes left open.
      const outer = regions.filter((r) => !regions.some((o) => o !== r && pointInLoop(r.inside, o.outer) && !pointInRegion(r.inside, o)));
      return outer.length ? outer : regions;
    }
    if (!Array.isArray(which) || !which.length) throw Error('"profiles" is "outer", "all", or a list of region indices or points.');
    return which.map((w) => {
      const r = Number.isInteger(w) ? regions[w] : Array.isArray(w) && w.length === 2 && w.every(Number.isFinite) ? regionAt(regions, w) : undefined;
      if (!r) throw Error(`No region ${JSON.stringify(w)} in ${sk.name} (it has ${regions.length}; see get_sketch).`);
      return r;
    });
  }

  /** The extent the arguments ask for; `base` is the extent being edited (what is not given stays as it is). */
  function extentFrom(a, operation, base = null) {
    const wasAll = base?.distance === 'all';
    if (a.through_all ?? (a.distance === undefined && wasAll)) {
      if (!['cut', 'intersect'].includes(operation)) throw Error('through_all is for cut and intersect; new and join need a distance.');
      // A new cut through everything with no direction asked for goes both ways, so it cannot miss the body.
      if (!base) return { type: a.flip === undefined ? 'symmetric' : 'oneSide', distance: 'all' };
      return { type: base.type === 'symmetric' ? 'symmetric' : 'oneSide', distance: 'all' };
    }
    const d = a.distance ?? (wasAll ? undefined : base?.distance);
    if (d === undefined) throw Error('Give a distance.');
    if (d < 0) throw Error('The distance is a positive number of millimetres: "flip" reverses the direction.');
    const distance = positive(d, 'The distance');
    // Half to each side is something a person chooses in the page: it stays so until a second distance is given.
    if (base?.type === 'symmetric' && a.distance2 === undefined) return { type: 'symmetric', distance };
    const distance2 = a.distance2 ?? (base?.type === 'twoSides' ? base.distance2 : undefined);
    if (distance2 !== undefined && distance2 !== 0) return { type: 'twoSides', distance, distance2: distance2 === 'all' ? 'all' : positive(distance2, 'The second distance') };
    return { type: 'oneSide', distance };
  }

  async function blend(type, a) {
    free();
    await settled();
    const key = type === 'fillet' ? 'radius' : 'distance',
      n = amounts(a, [key]);
    positive(n.a[key], type === 'fillet' ? 'The radius' : 'The distance');
    const hits = edgesFrom(a.edges);
    const made = makeFeature(doc(), type, { part: hits[0].body.part, [key]: n.a[key] });
    made.feature = formulated(made.feature, n);
    made.feature.edges = hits.map((h, i) => edgeRefFrom(h.body, h.edge, 'k' + (i + 1)));
    made.feature.kseq = hits.length;
    return apply(addFeature(made.doc, made.feature), made.feature, 'Apply ' + made.feature.name);
  }
  /** The faces a shell opens, as references: the person's, or described; all on one body. */
  function openedFaces(given) {
    const refs = Array.isArray(given) ? given : [given];
    if (!refs.length) throw Error('Name at least one face to open: a shell with nothing opened would be a hollow with no way in.');
    const picks = refs.flatMap((ref) => picksFrom(ref));
    if (picks.some((x) => x.kind !== 'face')) throw Error('A shell opens faces: what is selected or was named includes an edge.');
    const bodiesOf = [...new Set(picks.map((x) => x.body.id))];
    if (bodiesOf.length > 1) throw Error(`Those faces are on ${bodiesOf.length} bodies (${bodiesOf.join(', ')}): a shell hollows out one body.`);
    const b = picks[0].body;
    if (partById(doc(), b.part)?.link) throw Error(LINKED_FACE({ part: b.part }));
    const seen = new Set();
    return { part: b.part, refs: picks.filter((x) => !seen.has(x.index) && seen.add(x.index)).map((x) => anyFaceRefFrom(b, x.index)) };
  }
  async function shell(a) {
    free();
    await settled();
    const n = amounts(a, ['thickness']);
    positive(n.a.thickness, 'The wall thickness');
    const opened = openedFaces(a.faces);
    const made = makeFeature(doc(), 'shell', { part: opened.part, faces: opened.refs, thickness: n.a.thickness });
    made.feature = formulated(made.feature, n);
    return apply(addFeature(made.doc, made.feature), made.feature, 'Apply ' + made.feature.name);
  }
  /** The sections of a loft: for each sketch named, its one outline. All of one part (`part`, when it is known). */
  function sectionsOf(list, part = null) {
    if (!Array.isArray(list) || list.length < 2) throw Error('"sketches" lists two sketches or more, in order.');
    const sks = list.map((x) => sketchOf(x));
    if (new Set(sks.map((s) => s.id)).size !== sks.length) throw Error('Each sketch is a section once: a loft goes through each outline once.');
    const home = part ?? sks[0].part;
    const away = sks.find((s) => s.part !== home);
    if (away) throw Error(`${away.name} is in ${partById(doc(), away.part)?.name}: the sections of a loft are sketches of one part.`);
    return sks.map((s) => {
      let regions = [];
      try {
        regions = regionsFor(s, 'outer');
      } catch {
        throw Error(`${s.name} has no closed outline: each section of a loft is one.`);
      }
      if (regions.length !== 1) throw Error(`${s.name} has ${regions.length} outlines: a loft takes one from each sketch (draw each section in a sketch of its own).`);
      if (regions[0].holes.length) throw Error(`${s.name}: its outline has a hole. The sections of a loft are outlines without holes (cut the hole afterwards).`);
      return { sketch: s.id, profile: profileRefFrom(regions[0]) };
    });
  }
  async function loft(a) {
    free();
    await settled();
    const sections = sectionsOf(a.sketches),
      part = featureById(doc(), sections[0].sketch).part,
      operation = a.operation ?? (bodies().some((b) => b.part === part) ? 'join' : 'new');
    const made = makeFeature(doc(), 'loft', { part, sections, ...(a.ruled ? { ruled: true } : {}), operation });
    return apply(addFeature(made.doc, made.feature), made.feature, 'Apply ' + made.feature.name);
  }
  /** The sketch a sweep of profile sketch `sk` follows: another sketch of its part, whose curves make one chain. */
  function pathSketch(ref, sk) {
    const ps = sketchOf(ref);
    if (ps.id === sk.id) throw Error('The path is drawn in a sketch of its own: give the sketch of the profile as "sketch" and another as "path".');
    if (ps.part !== sk.part) throw Error(`${ps.name} is in ${partById(doc(), ps.part)?.name}: the path of a sweep is a sketch of the same part as its profile.`);
    const chain = chainOf(ps);
    if (chain.problem) throw Error(`${ps.name}: ${chain.problem}`);
    return ps;
  }
  async function sweep(a) {
    free();
    await settled();
    const sk = sketchOf(a.sketch),
      ps = pathSketch(a.path, sk),
      regions = regionsFor(sk, a.profiles),
      operation = a.operation ?? (bodies().some((b) => b.part === sk.part) ? 'join' : 'new');
    const made = makeFeature(doc(), 'sweep', { part: sk.part, sketch: sk.id, profiles: regions.map(profileRefFrom), path: ps.id, operation });
    return apply(addFeature(made.doc, made.feature), made.feature, 'Apply ' + made.feature.name);
  }
  /** The plane a mirror of part `p` is in: one of its origin planes, or a flat face of its own body. */
  function mirrorPlane(given, p) {
    if (typeof given === 'string' && PLANES.includes(given.toUpperCase())) return { kind: 'base', base: given.toUpperCase() };
    const scoped = given && typeof given === 'object' && !Array.isArray(given) && given.part === undefined && given.body === undefined ? { ...given, part: p.id } : typeof given === 'string' && !theirWord(given) ? { side: given, part: p.id } : given;
    const { body, face } = faceFrom(scoped);
    if (body.part !== p.id) throw Error(`That face is on ${partById(doc(), body.part)?.name}: a mirror is in a plane of its own part (${p.name}), an origin plane or a face of its body.`);
    if (!topoOfBody(body).faces[face]?.plane) throw Error('A mirror is in a flat face: that face is not flat.');
    return { kind: 'face', ref: faceRefFrom(body, face) };
  }
  async function mirror(a) {
    free();
    await settled();
    const p = partOf(a.part);
    if (p.group) throw Error(`${p.name} is a group and has no history of its own: mirror a part in it.`);
    if (p.link) throw Error(`${p.name} is a linked copy and has no history of its own: mirror the original (${p.link}), or unlink_part first.`);
    if (!bodies().some((b) => b.part === p.id)) throw Error(`${p.name} has no body to mirror yet.`);
    const made = makeFeature(doc(), 'mirror', { part: p.id, plane: mirrorPlane(a.plane, p), ...(a.replace ? { replace: true } : {}) });
    return apply(addFeature(made.doc, made.feature), made.feature, 'Apply ' + made.feature.name);
  }


  // ---- drawings
  function undrawn(pages) {
    const missing = pages.flatMap((p) => [...p.dims, ...p.symbols, ...p.datums, ...p.frames])
      .filter((x) => x.problem).map(({ id, problem }) => ({ id, problem }));
    return missing.length ? { not_drawn: missing } : {};
  }
  function exportText({ format, download }, filename, text, details) {
    const bytes = new TextEncoder().encode(text).length,
      meta = { format, filename, bytes, ...details };
    if (download) {
      const type = format === 'svg' ? 'image/svg+xml' : 'application/dxf';
      app.download(new Blob([text], { type }), filename);
      return { ...meta, downloaded: true };
    }
    if (bytes > 30e6) throw Error(`The file is ${Math.round(bytes / 1e6)} MB: too large to return; ask for download: true.`);
    return { ...meta, text };
  }
  /** A drawing by id or by name; nothing given: the newest. */
  function drawingOf(ref) {
    const list = Drawing.drawingsOf(doc());
    if (ref === undefined || ref === null) {
      if (!list.length) throw Error('There is no drawing yet: make one with add_drawing.');
      return list.at(-1);
    }
    const text = String(ref),
      found = Drawing.drawingById(doc(), text) ?? list.filter((d) => d.name.toLowerCase() === text.toLowerCase());
    if (!Array.isArray(found)) return found;
    if (found.length === 1) return found[0];
    throw Error(found.length ? `${found.length} drawings are named "${text}": use the id.` : `There is no drawing "${text}". Drawings: ${list.map((d) => `${d.id} "${d.name}"`).join(', ') || 'none'}.`);
  }
  function viewOf(id) {
    const hit = Drawing.itemById(doc(), String(id));
    if (!hit?.view) throw Error(`There is no view "${id}". Views: ${Drawing.drawingsOf(doc()).flatMap((d) => d.views.map((v) => `${v.id} (${v.look}, ${d.name})`)).join(', ') || 'none'}.`);
    return hit;
  }
  const sheetOf = async (d, page = 1) => drawings.sheet(doc(), store.state.build, d.id, page);
  /** Which sheet of a drawing a view, a section or a detail goes on: the one given, or else the fallback. */
  function sheetArg(d, n, fallback = 1) {
    if (n === undefined) return fallback;
    const k = Drawing.sheetsOf(d);
    if (!(Number.isInteger(n) && n >= 1 && n <= k)) throw Error(`${d.name} has ${k === 1 ? 'one sheet' : `sheets 1 to ${k}`}: there is no sheet ${n} (edit_drawing with "sheets" gives it more).`);
    return n;
  }
  /** Where a view stands on its sheet now (a view lined up with another where that puts it). */
  const standing = async (d, v) => (await sheetOf(d, Drawing.sheetOfView(v))).views.find((x) => x.id === v.id)?.at ?? v.at;
  /** A datum or a tolerance frame is on a face of a view, or on a dimension: what the command names. */
  function markOn(a, what) {
    if ((a.face === undefined) === (a.dimension === undefined)) throw Error(`A ${what} is on a face (give "view" and "face") or on a dimension (give "dimension"): one of them.`);
    if (a.dimension !== undefined) {
      const hit = Drawing.itemById(doc(), String(a.dimension));
      if (!hit?.dim) throw Error(`There is no dimension "${a.dimension}" on any drawing (get_drawing lists them).`);
      if (a.view !== undefined && String(a.view) !== hit.dim.view) throw Error(`Dimension ${hit.dim.id} is in view ${hit.dim.view}, not in ${a.view}.`);
      const v = hit.drawing.views.find((x) => x.id === hit.dim.view);
      return { d: hit.drawing, v, on: { dim: hit.dim.id } };
    }
    if (a.view === undefined) throw Error('Give "view": the view where the face is seen from its side, as a line.');
    const { drawing: d, view: v } = viewOf(a.view),
      picks = drawingPicks(d, a.face);
    if (picks.length !== 1 || picks[0].kind === 'thread') throw Error(`A ${what} is on one face (or on a dimension).`);
    return { d, v, on: Drawing.pickRefFrom(picks[0].body, picks[0].kind, picks[0].index) };
  }
  /** What the sheet makes of a new item before it is kept: refused with the reason when it cannot be drawn. */
  async function trialOf(next, d, v, list, id) {
    const row = (await drawings.sheet(next, store.state.build, d.id, Drawing.sheetOfView(v)))[list].find((x) => x.id === id);
    if (row?.problem) throw Error(row.problem);
  }
  /** A drawing as get_drawing tells it. */
  async function drawingInfo(d) {
    const pages = await drawings.sheets(doc(), store.state.build, d.id),
      sheet = pages[0],
      [w, h] = sheet.size,
      part = partById(doc(), d.part),
      all = (key) => pages.flatMap((p) => p[key] ?? []),
      on = (x) => (x.on.dim ? { dimension: x.on.dim } : { face: true });
    return {
      id: d.id,
      name: d.name,
      part: d.part,
      part_name: part?.name,
      sheet: d.sheet,
      paper: [w, h],
      scale: Drawing.scaleText(d.scale),
      scale_factor: d.scale,
      sheets: pages.length,
      fields: Object.fromEntries(Drawing.FIELD_NAMES.map((k) => [k, d.fields?.[k] ?? ''])),
      frame: [MARGIN.left, MARGIN.bottom, w - MARGIN.right, h - MARGIN.top],
      title_block: [round(Math.max(MARGIN.left, w - MARGIN.right - TITLE_BLOCK.width), 2), MARGIN.bottom, w - MARGIN.right, MARGIN.bottom + TITLE_BLOCK.height],
      views: d.views.map((v) => {
        const row = all('views').find((x) => x.id === v.id),
          box = row?.box;
        const how = v.align ? Drawing.alignmentOf(d, v, d.views.find((x) => x.id === v.align)) : null;
        return { id: v.id, look: v.look, ...(v.detail ? { detail: { letter: v.detail.letter, of: v.detail.of, scale: Drawing.scaleText(v.detail.scale) } } : {}), ...(v.section ? { section: { letter: v.section.letter, of: v.section.of, cut: v.section.cut, through: v.section.through, ...(v.section.flip ? { flip: true } : {}) } } : {}), sheet: Drawing.sheetOfView(v), at: round(row?.at ?? v.at, 3), ...(how ? { aligned: { with: v.align, same: how === 'across' ? 'x' : 'y' } } : {}), ...(box ? { box: round(box, 2), size: round([box[2] - box[0], box[3] - box[1]], 2) } : { empty: 'the part shows nothing from here' }), ...(row?.crosses ? { crosses: row.crosses } : {}) };
      }),
      dimensions: d.dims.map((m) => {
        const x = all('dims').find((y) => y.id === m.id);
        return { id: m.id, view: m.view, ...(m.along ? { along: m.along } : {}), ...(m.tolerance ? { tolerance: m.tolerance } : {}), ...(x?.problem ? { problem: x.problem } : { shows: x?.text, value: x?.value, at: x?.at && round(x.at, 2), ...(m.offset ? { placed: true } : {}) }) };
      }),
      revisions: (d.revisions ?? []).map((r) => ({ id: r.id, rev: r.rev, description: r.description, date: r.date, ...(r.by ? { by: r.by } : {}) })),
      symbols: (d.symbols ?? []).map((x) => {
        const row = all('symbols').find((y) => y.id === x.id);
        return { id: x.id, view: x.view, value: x.value, process: x.process, ...(row?.problem ? { problem: row.problem } : {}) };
      }),
      datums: (d.datums ?? []).map((x) => {
        const row = all('datums').find((y) => y.id === x.id);
        return { id: x.id, view: x.view, letter: x.letter, on: on(x), ...(row?.problem ? { problem: row.problem } : { box: round(row?.box ?? [], 2) }) };
      }),
      tolerances: (d.frames ?? []).map((x) => {
        const row = all('frames').find((y) => y.id === x.id);
        return { id: x.id, view: x.view, characteristic: x.characteristic, value: x.value, datums: x.datums, on: on(x), ...(row?.problem ? { problem: row.problem } : { box: round(row?.box ?? [], 2) }) };
      }),
      how: 'Paper coordinates are mm from the lower left corner, on each sheet. A dimension stands outside its view: leave about 25 mm round a view for them. A view that "crosses" the frame or the title block wants moving, or a smaller scale. screenshot with "drawing" shows a sheet; export with format "pdf" gives them to print.',
    };
  }
  async function drawingChange(next, label, d) {
    await commit(next, label, null, null);
    app.drawingShown?.(d.id);
    return drawingInfo(Drawing.drawingById(doc(), d.id));
  }
  /** The bodies of a drawing's part, as the picks of a dimension are looked for among them. */
  function drawingBodies(d) {
    const inside = new Set([d.part, ...descendantsOf(doc(), d.part)]);
    return bodies().filter((b) => inside.has(b.part) && !b.away);
  }
  /** What a dimension measures, as the agent named it: of the drawing's part. */
  function drawingPicks(d, ref) {
    if (ref && typeof ref === 'object' && !Array.isArray(ref) && ref.thread !== undefined) {
      const f = doc().features.find((x) => x.id === String(ref.thread));
      if (!f || f.type !== 'revolve' || !(f.rise > 0)) throw Error(`"${ref.thread}" is not a thread: a thread is a revolve with a rise (get_state lists the features).`);
      if (!new Set([d.part, ...descendantsOf(doc(), d.part)]).has(f.part)) throw Error(`That thread is on ${partById(doc(), f.part)?.name ?? 'another part'}, and ${d.name} shows ${partById(doc(), d.part)?.name}.`);
      return [{ kind: 'thread', feature: f.id }];
    }
    const scoped =
      typeof ref === 'string' && !theirWord(ref) && SIDE_NAMES.includes(ref)
        ? { side: ref, part: d.part }
        : ref && typeof ref === 'object' && !Array.isArray(ref) && ref.part === undefined && ref.body === undefined
        ? { ...ref, part: d.part }
        : ref;
    const picks = picksFrom(scoped),
      inside = new Set([d.part, ...descendantsOf(doc(), d.part)]),
      name = partById(doc(), d.part)?.name;
    for (const p of picks) {
      if (p.body.instance || String(p.body.id).includes('~')) throw Error(`That is on a linked copy: a dimension measures the part ${name} itself.`);
      if (!inside.has(p.body.part)) throw Error(`That is on ${partById(doc(), p.body.part)?.name ?? 'another part'}, and ${d.name} shows ${name}.`);
    }
    return picks;
  }

  const toBase64 = (bytes) => {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  };

  const impl = {
    async get_state() {
      await app.checkUpdate?.();
      await settled();
      return stateInfo();
    },
    async get_selection() {
      await settled();
      const l = app.looking();
      return {
        ...selectionInfo(),
        looking: { ...l, camera: { ...l.camera, towards: round(l.camera.towards), up: round(l.camera.up) } },
        how: 'Give "this" (or "selected", "pointed") wherever a command takes a face, edges, a part or a feature id. To draw where they clicked: add_sketch with "plane": "this", then shapes at "at", which is that point in the sketch\'s coordinates.',
      };
    },
    async measure(a) {
      await settled();
      if (a.to !== undefined && a.from === undefined) throw Error('Give "from" as well as "to".');
      const picks = a.from === undefined ? picksFrom('selected') : [...picksFrom(a.from), ...(a.to !== undefined ? picksFrom(a.to) : [])];
      if (a.to !== undefined && picks.length !== 2) throw Error('"from" and "to" are one face or edge each.');
      const row = (p) => ({ kind: p.kind, part: p.body.part, body: p.body.id, [p.kind]: p.index, ...sizeRow(p.body, p.kind, p.index) });
      return {
        of: picks.map(row),
        ...(picks.length === 2 ? { between: betweenRow(between(picks[0], picks[1])) } : picks.length > 2 ? { together: total(picks).text } : {}),
      };
    },
    async check_interference() {
      await settled();
      const res = await store.kernel.checkInterference(doc(), { mesh: false });
      return {
        count: res.pairs.length,
        total_volume: round(res.totalVolume, 4),
        checked_solids: res.checkedSolids,
        checked_pairs: res.checkedPairs,
        threshold_mm3: res.threshold,
        interferences: res.pairs.map((p) => ({
          parts: [p.partA, p.partB],
          names: [p.nameA, p.nameB],
          bodies: [p.bodyA, p.bodyB],
          volume: round(p.volume, 4),
          bbox: round(p.bbox, 4),
        })),
        unchecked: (res.unchecked ?? []).map((u) => ({
          parts: [u.partA, u.partB],
          names: [u.nameA, u.nameB],
          bodies: [u.bodyA, u.bodyB],
          error: u.error,
        })),
      };
    },
    async check_clearance(a) {
      const minMm = a.min_mm ?? DEFAULT_CLEARANCE_MM;
      if (!validClearance(minMm)) throw Error(`"min_mm" is a number from ${MIN_CLEARANCE_MM} to ${MAX_CLEARANCE_MM}.`);
      const state = await settled(),
        roll = state.roll ?? null,
        solids = app.clearanceSolids?.(),
        res = await store.kernel.checkClearance(doc(), { minMm, ...(solids ? { solids } : {}), ...(roll ? { roll } : {}) }),
        row = (p) => ({ parts: [p.partA, p.partB], names: [p.nameA, p.nameB], bodies: [p.bodyA, p.bodyB] });
      return {
        min_mm: minMm,
        count: res.pairs.length,
        checked_solids: res.checkedSolids,
        checked_pairs: res.checkedPairs,
        pairs: res.pairs.map((p) => ({
          ...row(p),
          status: p.status,
          distance_mm: round(p.distance, 6),
          point_a: round(p.pointA, 4),
          point_b: round(p.pointB, 4),
          ...(p.status === 'overlap' ? { overlap_mm3: round(p.volume, 4) } : {}),
          ...(p.approximate ? { approximate: true } : {}),
        })),
        unchecked: res.unchecked.map((u) => ({ ...row(u), error: u.error })),
      };
    },
    async get_bom() {
      const state = await settled();
      if (state.error) throw Error(state.error);
      return app.getBom ? app.getBom() : billOfMaterials(doc(), sceneOf(doc(), state.build?.bodies ?? [], usedUp()));
    },
    async center_of_mass(a) {
      if (a.show !== undefined && typeof a.show !== 'boolean') throw Error('"show" must be true or false.');
      await settled();
      const materialOf = materialFor(doc());
      const result = app.measureBalance
        ? app.measureBalance()
        : analyzeBalance(sceneOf(doc(), store.state.build?.bodies ?? [], usedUp()), (b) => materialOf(b).density);
      if (!result) throw Error('Center of mass requires visible solids with volume.');
      const { center, massG, balanced, marginMm, supportZ } = result,
        [x, y, z] = round(center, 8);
      return {
        x, y, z,
        total_mass_g: round(massG, 8),
        balanced,
        margin_mm: round(marginMm, 8),
        support_z: round(supportZ, 8),
        ...(a.show !== undefined ? { shown: !!app.setBalance?.(a.show ? result : null) } : {}),
      };
    },
    async check_thickness(a) {
      await settled();
      const minMm = a.min_mm === undefined ? DEFAULT_WALL_MM : positive(a.min_mm, 'min_mm');
      if (a.show !== undefined && typeof a.show !== 'boolean') throw Error('"show" must be true or false.');
      if (a.show === true && (minMm < MIN_WALL_MM || minMm > MAX_WALL_MM)) {
        throw Error(`Cannot show Thin walls for min_mm=${minMm}: the 3D view supports ${MIN_WALL_MM}–${MAX_WALL_MM} mm (omit "show" to check any positive threshold).`);
      }
      const d = doc(),
        visible = sceneOf(d, store.state.build?.bodies ?? [], usedUp()),
        res = analyzeThickness(visible, {
          minMm,
          partName: (pid) => partById(d, pid)?.name ?? pid,
        });
      let shown = false;
      if (a.show === true) shown = !!app.setThickness?.({ minMm });
      else if (a.show === false) app.setThickness?.(null);
      return {
        min_mm: round(res.minMm, 4),
        critical_mm: round(res.criticalMm, 4),
        thinnest_mm: res.thinnestMm === null ? null : round(res.thinnestMm, 4),
        has_thin_walls: res.thinTriangles > 0,
        thin_area_mm2: round(res.thinAreaMm2, 3),
        critical_area_mm2: round(res.criticalAreaMm2, 3),
        warning_area_mm2: round(res.warningAreaMm2, 3),
        total_area_mm2: round(res.totalAreaMm2, 3),
        thin_share: round(res.share, 4),
        thin_triangles: res.thinTriangles,
        critical_triangles: res.criticalTriangles,
        warning_triangles: res.warningTriangles,
        checked_solids: visible.length,
        affected_parts: res.affectedCount,
        coarse: res.coarse,
        sample_mm: round(res.sampleMm, 2),
        ...(a.show !== undefined ? { shown } : {}),
        parts: res.parts.map((p) => ({
          part: p.part,
          name: p.name,
          thin: p.thin,
          thinnest_mm: p.thinnestMm === null ? null : round(p.thinnestMm, 4),
          thin_area_mm2: round(p.thinAreaMm2, 3),
          critical_area_mm2: round(p.criticalAreaMm2, 3),
          warning_area_mm2: round(p.warningAreaMm2, 3),
          total_area_mm2: round(p.totalAreaMm2, 3),
          thin_share: round(p.share, 4),
          thin_triangles: p.thinTriangles,
          critical_triangles: p.criticalTriangles,
          warning_triangles: p.warningTriangles,
          coarse: p.coarse,
          sample_mm: round(p.sampleMm, 2),
        })),
      };
    },
    async check_draft(a) {
      await settled();
      const minAngle = a.min_angle_deg === undefined ? DEFAULT_DRAFT_ANGLE : positive(a.min_angle_deg, 'min_angle_deg');
      if (minAngle >= 90) throw Error('"min_angle_deg" must be below 90.');
      if (a.axis !== undefined && !isDraftAxis(a.axis)) throw Error(`"axis" is one of ${DRAFT_AXES.join(', ')}.`);
      if (a.show !== undefined && typeof a.show !== 'boolean') throw Error('"show" must be true or false.');
      if (a.show === true && (minAngle < MIN_DRAFT_ANGLE || minAngle > MAX_DRAFT_ANGLE)) {
        throw Error(`Cannot show Draft for min_angle_deg=${minAngle}: the 3D view supports ${MIN_DRAFT_ANGLE}–${MAX_DRAFT_ANGLE}° (omit "show" to check any angle).`);
      }
      const d = doc(),
        axis = normalizeDraftAxis(a.axis ?? DEFAULT_DRAFT_AXIS),
        visible = app.printedSolids?.() ?? sceneOf(d, store.state.build?.bodies ?? [], usedUp()),
        res = analyzeDraft(visible, { minAngle, axis, partName: (pid) => partById(d, pid)?.name ?? pid }),
        numbers = (x) => ({
          lowest_draft_deg: x.lowestDeg === null ? null : round(x.lowestDeg, 3),
          ...Object.fromEntries(DRAFT_TIERS.map((t) => [t, { area_mm2: round(x[t].areaMm2, 3), share: round(x[t].share, 4) }])),
          side_area_mm2: round(x.sideAreaMm2, 3),
          neutral_area_mm2: round(x.neutralAreaMm2, 3),
        });
      let shown = false;
      if (a.show === true) shown = !!app.setDraftAngle?.({ minAngle, axis });
      else if (a.show === false) app.setDraftAngle?.(null);
      return {
        axis,
        min_angle_deg: round(minAngle, 4),
        has_undercuts: res.undercut.areaMm2 > 0,
        has_insufficient_draft: res.insufficient.areaMm2 > 0,
        ...numbers(res),
        checked_solids: visible.length,
        ...(a.show !== undefined ? { shown } : {}),
        parts: res.parts.map((p) => ({ part: p.part, name: p.name, ...numbers(p) })),
      };
    },
    async recommend_orientation(a) {
      const angle = a.angle_deg ?? DEFAULT_OVERHANG_ANGLE;
      if (typeof angle !== 'number' || !(angle >= MIN_OVERHANG_ANGLE && angle <= MAX_OVERHANG_ANGLE)) throw Error(`"angle_deg" must be a number from ${MIN_OVERHANG_ANGLE} to ${MAX_OVERHANG_ANGLE}.`);
      if (a.show !== undefined && typeof a.show !== 'boolean') throw Error('"show" must be true or false.');
      if (a.show && !Number.isInteger(angle)) throw Error('The 3D view takes "angle_deg" in whole degrees (omit "show" to compare at any angle).');
      const state = await settled();
      if (state.error) throw Error(state.error);
      const visible = app.printedSolids?.() ?? sceneOf(doc(), state.build?.bodies ?? [], usedUp()),
        ranked = rankOrientations(visible, angle, { bed: app.printbedSize?.() ?? null }),
        axis = ranked[0]?.axis ?? null;
      let shown = false;
      if (a.show) shown = !!(axis && app.setOverhang?.({ angle, axis }, { list: true }));
      else if (a.show === false) app.setOverhang?.(null);
      return {
        recommended: axis,
        angle_deg: angle,
        basis: 'Geometric guide: least overhang, then most plate contact, then lowest.',
        checked_solids: visible.length,
        ...(a.show !== undefined ? { shown } : {}),
        orientations: ranked.map((r) => ({
          rank: r.rank,
          up: r.axis,
          overhang_area_mm2: round(r.overhangAreaMm2, 3),
          overhang_share: round(r.share, 4),
          plate_contact_mm2: round(r.contactAreaMm2, 3),
          height_mm: round(r.heightMm, 3),
          footprint_mm: round(r.footprintMm, 3),
          ...(r.fits === null ? {} : { fits_print_bed: r.fits }),
        })),
      };
    },
    async inspect_section(a) {
      await settled();
      const { contours, incomplete, parts, ...summary } = sectionOf(a);
      return { ...summary, parts: parts.map((p) => ({ ...p, name: partById(doc(), p.part)?.name ?? p.part })) };
    },
    async inspect_holes(a) {
      if (a.show !== undefined && typeof a.show !== 'boolean') throw Error('"show" must be true or false.');
      const state = await settled();
      if (state.error) throw Error(state.error);
      const d = doc(),
        part = a.part === undefined ? null : partOf(a.part),
        inside = part && new Set([part.id, ...(part.group ? descendantsOf(d, part.id) : [])]),
        solids = app.holeSolids?.(part?.id) ?? sceneOf(d, state.build?.bodies ?? [], usedUp()).filter((b) => !inside || inside.has(b.part)),
        res = analyzeHoles(solids, { partName: (pid) => partById(d, pid)?.name ?? pid }),
        size = (x) => ({ type: x.type, through: x.through, diameter_mm: x.diameter, depth_mm: x.depth }),
        more = (x) => ({
          ...(x.steps.length > 1 ? { steps: x.steps.map((s) => ({ diameter_mm: s.diameter, depth_mm: s.depth })) } : {}),
          ...(x.countersink ? { countersink: { diameter_mm: x.countersink.diameter, depth_mm: x.countersink.depth } } : {}),
          reference: x.reference,
        }),
        shown = a.show === undefined ? null : !!app.setHoles?.(a.show ? { part: part?.id } : null);
      return {
        count: res.holes.length,
        checked_solids: res.solids,
        ...(part ? { part: part.id } : {}),
        ...(shown === null ? {} : { shown }),
        groups: res.groups.map((g) => ({ text: g.text, count: g.count, ...size(g), ...more(g), holes: g.holes })),
        holes: res.holes.map((h) => ({ id: h.id, part: h.part, name: h.name, text: holeText(h), ...size(h), axis: h.axis, center: h.center, entry: h.entry, direction: h.direction, ...more(h), body: h.body, faces: h.faces })),
      };
    },
    async add_drawing(a) {
      free();
      await settled();
      const p = partOf(a.part);
      if (p.link) throw Error(`${p.name} is a linked copy: draw ${partById(doc(), p.link)?.name ?? 'the original'} instead.`);
      // the scale at which the part's three usual views fit the paper
      const inside = new Set([p.id, ...descendantsOf(doc(), p.id)]),
        boxes = bodies()
          .filter((b) => inside.has(b.part) && !b.away)
          .map((b) => Mat.box(b.matrix, b.bbox)),
        extent = [0, 1, 2].map((i) => (boxes.length ? Math.max(...boxes.map((b) => b[1][i])) - Math.min(...boxes.map((b) => b[0][i])) : 0)),
        { doc: next, drawing } = Drawing.addDrawing(doc(), p.id, today(), fittingScale(extent, 'A4'));
      return drawingChange(next, 'Add ' + drawing.name, drawing);
    },
    async edit_drawing(a) {
      free();
      await settled();
      const d = drawingOf(a.drawing),
        patch = {};
      if (a.name !== undefined) {
        if (typeof a.name !== 'string' || !a.name.trim()) throw Error('A drawing needs a name.');
        patch.name = a.name.trim();
      }
      if (a.part !== undefined) {
        const p = partOf(a.part);
        if (p.link) throw Error(`${p.name} is a linked copy: draw ${partById(doc(), p.link)?.name ?? 'the original'} instead.`);
        patch.part = p.id;
      }
      if (a.sheet !== undefined) {
        if (!Drawing.SHEETS[a.sheet]) throw Error(`"sheet" is one of ${Object.keys(Drawing.SHEETS).join(', ')}.`);
        patch.sheet = a.sheet;
      }
      if (a.scale !== undefined) {
        if (!(Number.isFinite(a.scale) && a.scale >= 0.001 && a.scale <= 1000)) throw Error('"scale" is a positive number: 1 for true size, 0.5 for 1:2, 2 for 2:1.');
        patch.scale = a.scale;
      }
      if (a.sheets !== undefined) {
        if (!(Number.isInteger(a.sheets) && a.sheets >= 1 && a.sheets <= 99)) throw Error('"sheets" is a whole number from 1 to 99.');
        const left = d.views.filter((v) => Drawing.sheetOfView(v) > a.sheets);
        if (left.length)
          throw Error(`${left.map((v) => `${v.id} (${Drawing.viewName(v)})`).join(', ')} ${left.length === 1 ? 'stands' : 'stand'} on sheet ${[...new Set(left.map(Drawing.sheetOfView))].join(', ')}: move ${left.length === 1 ? 'it' : 'them'} to another sheet (move_view with "sheet") or take ${left.length === 1 ? 'it' : 'them'} off first.`);
        patch.sheets = a.sheets;
      }
      for (const k of Drawing.FIELD_NAMES) {
        if (a[k] === undefined) continue;
        if (a[k] !== null && typeof a[k] !== 'string') throw Error(`"${k}" is a text.`);
        (patch.fields ??= {})[k] = (a[k] ?? '').trim();
      }
      if (!Object.keys(patch).length) throw Error(`Say what to change: name, part, sheet, scale, sheets, or ${Drawing.FIELD_NAMES.join(', ')}.`);
      let next = Drawing.editDrawing(doc(), d.id, patch);
      // a dimension of another part means nothing on this one
      if (patch.part && patch.part !== d.part) next = Drawing.removeItems(next, d.id, d.dims.map((m) => m.id));
      return drawingChange(next, 'Change ' + d.name, d);
    },
    async delete_drawing(a) {
      free();
      await settled();
      const d = drawingOf(a.drawing);
      await commit(Drawing.deleteDrawing(doc(), d.id), 'Delete ' + d.name, null, null);
      app.drawingShown?.(null);
      return { deleted: d.id, drawings: Drawing.drawingsOf(doc()).map((x) => ({ id: x.id, name: x.name })) };
    },
    async add_view(a) {
      free();
      await settled();
      const d = drawingOf(a.drawing);
      if (!Drawing.LOOKS[a.look]) throw Error(`"look" is one of ${Drawing.LOOK_NAMES.join(', ')}.`);
      if (!Array.isArray(a.at) || a.at.length !== 2 || !a.at.every(Number.isFinite)) throw Error('"at" is [x, y] on the paper, in mm from its lower left corner.');
      const { doc: next, view: v } = Drawing.addView(doc(), d.id, a.look, a.at, sheetArg(d, a.sheet)),
        info = await drawingChange(next, `Add a ${a.look} view to ${d.name}`, d);
      return { view: info.views.find((x) => x.id === v.id), drawing: info };
    },
    async add_section_view(a) {
      free();
      await settled();
      const { drawing: d, view: of } = viewOf(a.view);
      if (!['horizontal', 'vertical'].includes(a.cut)) throw Error('"cut" is "horizontal" or "vertical": the way the cutting line runs on the view.');
      if (of.look === 'iso' || of.look === 'section') throw Error(`A section is cut from a view from a side (front, top, …), not from ${of.look === 'iso' ? 'the iso view' : 'another section'}.`);
      if (!Array.isArray(a.at) || a.at.length !== 2 || !a.at.every(Number.isFinite)) throw Error('"at" is [x, y] on the paper, in mm from its lower left corner.');
      if (a.through !== undefined && !Number.isFinite(a.through)) throw Error('"through" is a number of millimetres.');
      const probe = { look: 'section', section: { of: of.id, cut: a.cut, through: 0, flip: !!a.flip, letter: 'A' } },
        { axis } = Drawing.planeOf(d, probe),
        boxes = drawingBodies(d).map((b) => Mat.box(b.matrix, b.bbox)),
        name = 'xyz'[axis];
      if (!boxes.length) throw Error(`${partById(doc(), d.part)?.name} shows no solid to cut.`);
      const lo = Math.min(...boxes.map((b) => b[0][axis])),
        hi = Math.max(...boxes.map((b) => b[1][axis])),
        through = a.through ?? (lo + hi) / 2;
      if (through <= lo + 1e-6 || through >= hi - 1e-6) throw Error(`A plane at ${name} = ${round(through, 3)} misses the part: it reaches from ${name} = ${round(lo, 3)} to ${round(hi, 3)}.`);
      const { doc: next, view: v } = Drawing.addSectionView(doc(), d.id, { of: of.id, cut: a.cut, through, flip: !!a.flip, at: a.at, sheet: sheetArg(d, a.sheet, Drawing.sheetOfView(of)) }),
        info = await drawingChange(next, `Add section ${v.section.letter}-${v.section.letter} to ${d.name}`, d);
      return { view: info.views.find((x) => x.id === v.id), plane: `${name} = ${round(through, 3)}`, drawing: info };
    },
    async add_detail_view(a) {
      free();
      await settled();
      const { drawing: d, view: of } = viewOf(a.view);
      if (of.look === 'detail') throw Error('A detail is made from a view that is not itself a detail.');
      const pair = (v) => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite);
      if (!pair(a.around) || !pair(a.at)) throw Error('"around" and "at" are [x, y] on the paper, in mm from its lower left corner.');
      if (!(a.radius > 0)) throw Error('"radius" is a positive number of mm on the paper.');
      if (a.scale !== undefined && !(Number.isFinite(a.scale) && a.scale > 0 && a.scale <= 1000)) throw Error('"scale" is a positive number: 5 for 5:1.');
      const page = sheetArg(d, a.sheet, Drawing.sheetOfView(of)),
        sheet = await sheetOf(d, Drawing.sheetOfView(of)),
        sv = sheet.views.find((x) => x.id === of.id);
      if (!sv?.box) throw Error(`The ${Drawing.viewName(of)} view shows nothing to enlarge.`);
      const [x0, y0, x1, y1] = sv.box;
      if (a.around[0] < x0 - 1 || a.around[0] > x1 + 1 || a.around[1] < y0 - 1 || a.around[1] > y1 + 1)
        throw Error(`[${a.around}] is not on the ${Drawing.viewName(of)} view: it fills [${round([x0, y0, x1, y1], 1)}] on the paper.`);
      const ownAt = sv.at,
        centre = [sv.centre[0] + (a.around[0] - ownAt[0]) / sv.scale, sv.centre[1] + (a.around[1] - ownAt[1]) / sv.scale],
        scale = a.scale ?? 2 * sv.scale,
        { doc: next, view: v } = Drawing.addDetailView(doc(), d.id, { of: of.id, centre: round(centre, 4), radius: round(a.radius / sv.scale, 4), scale, at: a.at, sheet: page }),
        info = await drawingChange(next, `Add detail ${v.detail.letter} to ${d.name}`, d);
      return { view: info.views.find((x) => x.id === v.id), drawing: info };
    },
    async add_revision(a) {
      free();
      await settled();
      const d = drawingOf(a.drawing);
      if (typeof a.description !== 'string' || !a.description.trim()) throw Error('Say in "description" what changed.');
      if (a.by !== undefined && typeof a.by !== 'string') throw Error('"by" is a text.');
      if ((d.revisions ?? []).at(-1)?.rev === 'Z') throw Error('The revision table has reached Z.');
      const { doc: next, revision } = Drawing.addRevision(doc(), d.id, { description: a.description.trim(), date: today(), by: (a.by ?? '').trim() }),
        info = await drawingChange(next, `Revision ${revision.rev} of ${d.name}`, d);
      return { revision: info.revisions.find((r) => r.id === revision.id), drawing: info };
    },
    async add_surface_symbol(a) {
      free();
      await settled();
      const { drawing: d, view: v } = viewOf(a.view);
      if (a.process !== undefined && !['any', 'removal', 'no_removal'].includes(a.process)) throw Error('"process" is "any", "removal" or "no_removal".');
      if (a.value !== undefined && typeof a.value !== 'string') throw Error('"value" is a text, such as "Ra 1.6".');
      const picks = drawingPicks(d, a.face);
      if (picks.length !== 1) throw Error('A surface symbol is on one face.');
      const ref = Drawing.pickRefFrom(picks[0].body, picks[0].kind, picks[0].index),
        { doc: next, symbol } = Drawing.addSymbol(doc(), d.id, { view: v.id, face: ref, value: (a.value ?? '').trim(), process: a.process ?? 'any' });
      await trialOf(next, d, v, 'symbols', symbol.id);
      const info = await drawingChange(next, `Surface symbol on ${d.name}`, d);
      return { symbol: info.symbols.find((x) => x.id === symbol.id), drawing: info };
    },
    async add_datum(a) {
      free();
      await settled();
      const { d, v, on } = markOn(a, 'datum');
      let letter = null;
      if (a.letter !== undefined) {
        letter = String(a.letter).trim().toUpperCase();
        if (letter.length !== 1 || !Drawing.DATUM_LETTERS.includes(letter)) throw Error('A datum\'s letter is one capital letter, not I, O or Q.');
      }
      const taken = new Set((d.datums ?? []).map((x) => x.letter));
      if (letter && taken.has(letter)) throw Error(`${d.name} has a datum ${letter} already.`);
      if (!letter && taken.size >= Drawing.DATUM_LETTERS.length) throw Error(`Every datum letter is taken on ${d.name}.`);
      const { doc: next, datum } = Drawing.addDatum(doc(), d.id, { view: v.id, on, letter });
      await trialOf(next, d, v, 'datums', datum.id);
      const info = await drawingChange(next, `Datum ${datum.letter} on ${d.name}`, d);
      return { datum: info.datums.find((x) => x.id === datum.id), drawing: info };
    },
    async add_geometric_tolerance(a) {
      free();
      await settled();
      const takes = Drawing.CHARACTERISTICS[a.characteristic];
      if (!takes) throw Error(`"characteristic" is one of ${Drawing.CHARACTERISTIC_NAMES.join(', ')}.`);
      if (typeof a.value !== 'string' || !a.value.trim()) throw Error('"value" is the tolerance as the frame writes it, such as "0.05" or "Ø0.1".');
      const value = a.value.trim().replace(/^(dia|⌀)\s*/i, 'Ø');
      if (value.length > 16) throw Error('That value is long for a tolerance frame: write the zone ("0.05", "Ø0.1"), and the rest in the notes.');
      if (a.datums !== undefined && (!Array.isArray(a.datums) || !a.datums.every((l) => typeof l === 'string'))) throw Error('"datums" lists letters, such as ["A", "B"].');
      const datums = (a.datums ?? []).map((l) => l.trim().toUpperCase()),
        name = a.characteristic.replace('_', ' ');
      if (datums.length > 3) throw Error('A tolerance refers to three datums at most.');
      if (new Set(datums).size !== datums.length) throw Error('Each datum once.');
      if (takes === 'never' && datums.length) throw Error(`The ${name} of a feature is of the feature alone: it refers to no datum.`);
      if (takes === 'must' && !datums.length) throw Error(`${name[0].toUpperCase() + name.slice(1)} is measured from a datum: give "datums" (add_datum names one).`);
      const { d, v, on } = markOn(a, 'tolerance'),
        letters = new Set((d.datums ?? []).map((x) => x.letter)),
        missing = datums.filter((l) => !letters.has(l));
      if (missing.length) throw Error(`There is no datum ${missing.join(', ')} on ${d.name}: add_datum names one.`);
      const { doc: next, frame } = Drawing.addFrame(doc(), d.id, { view: v.id, on, characteristic: a.characteristic, value, datums });
      await trialOf(next, d, v, 'frames', frame.id);
      const info = await drawingChange(next, `${name[0].toUpperCase() + name.slice(1)} on ${d.name}`, d);
      return { tolerance: info.tolerances.find((x) => x.id === frame.id), drawing: info };
    },
    async move_view(a) {
      free();
      await settled();
      const { drawing: d, view: v } = viewOf(a.view);
      if (!Array.isArray(a.at) || a.at.length !== 2 || !a.at.every(Number.isFinite)) throw Error('"at" is [x, y] on the paper, in mm from its lower left corner.');
      // a view lined up with another keeps the coordinate that lines it up: kept as it stands, so that it stays there when it is freed
      const at = [...a.at],
        how = v.align ? Drawing.alignmentOf(d, v, d.views.find((x) => x.id === v.align)) : null;
      if (how) at[how === 'across' ? 0 : 1] = (await standing(d, v))[how === 'across' ? 0 : 1];
      const info = await drawingChange(Drawing.moveView(doc(), v.id, at, sheetArg(d, a.sheet, Drawing.sheetOfView(v))), `Move the ${v.look} view of ${d.name}`, d);
      return { view: info.views.find((x) => x.id === v.id), drawing: info };
    },
    async add_drawing_dimension(a) {
      free();
      await settled();
      const { drawing: d, view: v } = viewOf(a.view);
      if (a.along !== undefined && !['horizontal', 'vertical'].includes(a.along)) throw Error('"along" is "horizontal" or "vertical".');
      const picks = [...drawingPicks(d, a.from), ...(a.to !== undefined ? drawingPicks(d, a.to) : [])];
      if (picks.length > 2) throw Error(`That is ${picks.length} things: a dimension is of one thing, or between two.`);
      const threaded = picks.some((p) => p.kind === 'thread');
      if (threaded && picks.length > 1) throw Error('The size of a thread is of the thread alone: give it without "to".');
      // the same test the sheet makes, now, so that what cannot be drawn is refused with its reason (a thread's needs the sheet's lines)
      if (!threaded) measureOf({ along: a.along ?? null }, picks, Drawing.viewAxes(d, v), Drawing.viewName(v));
      const refs = picks.map((p) => (p.kind === 'thread' ? p : Drawing.pickRefFrom(p.body, p.kind, p.index))),
        { doc: next, dim } = Drawing.addDim(doc(), d.id, { view: v.id, from: refs[0], to: refs[1] ?? null, along: a.along ?? null });
      if (threaded) await trialOf(next, d, v, 'dims', dim.id);
      const info = await drawingChange(next, `Add a dimension to ${d.name}`, d);
      return { dimension: info.dimensions.find((x) => x.id === dim.id) ?? { id: dim.id }, drawing: info };
    },
    async edit_drawing_dimension(a) {
      free();
      await settled();
      const hit = Drawing.itemById(doc(), String(a.dimension));
      if (!hit?.dim) throw Error(`There is no dimension "${a.dimension}" on any drawing (get_drawing lists them).`);
      if (a.tolerance === undefined && a.at === undefined) throw Error('Say what to change: "tolerance", or "at" (where its number stands).');
      let next = doc();
      if (a.tolerance !== undefined) {
        if (a.tolerance !== null && typeof a.tolerance !== 'string') throw Error('"tolerance" is a text, such as "±0.1" or "H7", or null.');
        const t = (a.tolerance ?? '').trim().replace(/^\+-/, '±');
        if (t.length > 24) throw Error('That tolerance is long for a dimension: put it in the notes (edit_drawing).');
        next = Drawing.editDim(next, hit.dim.id, t || null);
      }
      if (a.at !== undefined) {
        if (a.at !== null && !(Array.isArray(a.at) && a.at.length === 2 && a.at.every(Number.isFinite))) throw Error('"at" is [x, y] on the paper, in mm from its lower left corner, or null.');
        let offset = null;
        if (a.at) {
          // kept from the middle of its view, so that it goes with the view
          const v = hit.drawing.views.find((x) => x.id === hit.dim.view),
            sv = (await sheetOf(hit.drawing, Drawing.sheetOfView(v))).views.find((x) => x.id === v.id);
          offset = round([a.at[0] - sv.at[0], a.at[1] - sv.at[1]], 3);
        }
        next = Drawing.placeDim(next, hit.dim.id, offset);
      }
      const info = await drawingChange(next, `${a.at !== undefined ? 'Move' : 'Tolerance of'} ${hit.dim.id}`, hit.drawing);
      return { dimension: info.dimensions.find((x) => x.id === hit.dim.id), drawing: info };
    },
    async align_view(a) {
      free();
      await settled();
      const { drawing: d, view: v } = viewOf(a.view);
      if (a.with === null || a.with === undefined) {
        if (a.with === undefined) throw Error('Give "with": the view it is lined up with, or null for none.');
        // freed where it stands
        const at = round(await standing(d, v), 3),
          info = await drawingChange(Drawing.moveView(Drawing.alignView(doc(), v.id, null), v.id, at), `Free the ${Drawing.viewName(v)} view`, d);
        return { view: info.views.find((x) => x.id === v.id), drawing: info };
      }
      const other = d.views.find((x) => x.id === String(a.with));
      if (!other) throw Error(`There is no view "${a.with}" on ${d.name}. Views: ${d.views.map((x) => `${x.id} (${Drawing.viewName(x)})`).join(', ')}.`);
      const problem = Drawing.alignProblem(d, v, other);
      if (problem) throw Error(problem);
      const info = await drawingChange(Drawing.alignView(doc(), v.id, other.id), `Line up the ${Drawing.viewName(v)} view with the ${Drawing.viewName(other)} view`, d);
      return { view: info.views.find((x) => x.id === v.id), drawing: info };
    },
    async remove_from_drawing(a) {
      free();
      await settled();
      if (!Array.isArray(a.ids) || !a.ids.length) throw Error('"ids" lists views and dimensions, such as ["m5"].');
      const hits = a.ids.map((id) => {
        const hit = Drawing.itemById(doc(), String(id));
        if (!hit) throw Error(`There is nothing "${id}" on any drawing (get_drawing lists what is on one).`);
        return hit;
      });
      if (new Set(hits.map((h) => h.drawing.id)).size > 1) throw Error('Those are on several drawings: take them off one drawing at a time.');
      const d = hits[0].drawing;
      return drawingChange(Drawing.removeItems(doc(), d.id, a.ids.map(String)), `Remove from ${d.name}`, d);
    },
    async get_drawing(a) {
      await settled();
      return drawingInfo(drawingOf(a.drawing));
    },
    async reload_app() {
      app.ready();
      if (app.editing()) throw Error('A sketch or a feature dialog is open in the page: finish or cancel it there (or cancel_edit) first, or reloading would lose it.');
      await settled();
      if (!app.reload) throw Error('This page cannot be reloaded by command.');
      await app.checkUpdate?.();
      const info = appInfo();
      app.reload();
      return {
        reloading: true,
        was: info.build,
        ...(info.newest ? { loading: info.newest } : {}),
        note: 'The tab reloads now and connects again by itself within some seconds. If it then has commands that are not among your tools, the list of tools has to be read again: ask the person to reconnect CoreCAD in the client.',
      };
    },
    async get_document() {
      return structuredClone(doc());
    },
    async load_document(a) {
      free();
      const errors = validateDocument(a.document);
      if (errors.length) throw Error('Not a valid CoreCAD project: ' + errors.join(' '));
      store.open(upgrade(structuredClone(a.document)));
      await settled();
      app.shown(null);
      return stateInfo();
    },
    async edit_document(a) {
      free();
      await settled();
      if (a.name === undefined && a.description === undefined) throw Error('Give a name or a description.');
      let meta = { ...doc().meta };
      if (a.name !== undefined) {
        if (!String(a.name).trim()) throw Error('A project needs a name.');
        meta.name = String(a.name).trim();
      }
      if (a.description !== undefined) meta = described_(meta, a.description);
      await commit({ ...doc(), meta }, a.description !== undefined ? 'Describe the project' : 'Rename project', null, null);
      return { project: meta.name, ...(meta.description ? { description: meta.description } : {}) };
    },
    async set_number(a) {
      free();
      await settled();
      const before = doc(),
        name = typeof a.name === 'string' ? a.name.trim() : a.name,
        old = numberByName(before, name),
        known = () => (numbersOf(before).length ? ` The numbers: ${numbersOf(before).map((x) => x.name).join(', ')}.` : ' The project has no named numbers yet.');
      if (!old && a.value === undefined) throw Error(`There is no number named "${name}": give "value" to make it.${known()}`);
      if (!old && a.value === null) throw Error(`There is no number named "${name}".${known()}`);
      if (a.value === null) {
        if (a.rename !== undefined || a.description !== undefined) throw Error('A number that is deleted is not also renamed or described.');
        await commit(removeNumber(before, name), `Delete number ${name}`, null, null);
        return { deleted: name, numbers: numberRows(doc()) };
      }
      if (old && a.value === undefined && a.rename === undefined && a.description === undefined) throw Error('Give a value, a new name (rename) or a description.');
      let next = before,
        at = name;
      if (a.value !== undefined) next = setNumber(next, name, a.value);
      if (a.rename !== undefined) {
        at = typeof a.rename === 'string' ? a.rename.trim() : a.rename;
        next = renameNumber(next, name, at);
      }
      if (a.description !== undefined) next = describeNumber(next, at, descriptionFrom(a.description));
      const worked = applyNumbers(next);
      if (worked.problem) throw Error(`${at} cannot be ${typeof a.value === 'string' ? a.value.trim() : round(a.value, 6)}: ${worked.problem}`);
      next = worked.doc;
      if (worked.changed.length) await trial(next);
      const shown = numberRows(next).find((x) => x.name === at);
      const label = !old
        ? `New number ${at}`
        : a.rename !== undefined && a.value !== undefined
        ? `Rename ${name} to ${at} = ${shown.formula ?? shown.value}`
        : a.value !== undefined
        ? `Set ${at} = ${shown.formula ?? shown.value}`
        : a.rename !== undefined
        ? `Rename ${name} to ${at}`
        : `Describe ${at}`;
      await commit(next, label, null, null);
      return {
        number: numberRows(doc()).find((x) => x.name === at),
        changed: worked.changed.map((c) => {
          if (c.part) return { part: c.part, part_name: partById(doc(), c.part).name, field: c.key, value: round(c.value, 6), was: round(c.was, 6) };
          const f = featureById(doc(), c.feature);
          return { feature: c.feature, feature_name: f?.name, [f?.type === 'sketch' ? 'dimension' : 'size']: c.key, value: round(c.value, 6), was: typeof c.was === 'number' ? round(c.was, 6) : c.was };
        }),
        problems: problems(),
        bodies: bodyRows(),
      };
    },
    async new_document(a) {
      free();
      store.open(createDocument(a.name ? String(a.name) : 'Untitled'));
      await settled();
      app.shown(null);
      return stateInfo();
    },
    async get_sketch(a) {
      await settled();
      return sketchInfo(sketchOf(a.sketch));
    },
    async list_faces(a) {
      await settled();
      return bodiesFor(a).map((b) => {
        const look = appearanceOf(doc(), { id: b.id, part: b.part }, b.mesh.faces);
        return { body: b.id, part: b.part, ...(look.color ? { color: look.color } : {}), faces: describeFaces(b).map((f) => (look.faces.has(f.face) ? { ...f, color: look.faces.get(f.face) } : f)) };
      });
    },
    async list_edges(a) {
      await settled();
      if (a.edges !== undefined) {
        const hits = edgesFrom(a.edges, { ...(a.body !== undefined ? { body: a.body } : {}), ...(a.part !== undefined ? { part: a.part } : {}) });
        const rows = describeEdges(hits[0].body);
        return [{ body: hits[0].body.id, part: hits[0].body.part, edges: rows.filter((r) => hits.some((h) => h.edge === r.edge)) }];
      }
      return bodiesFor(a).map((b) => ({ body: b.id, part: b.part, edges: describeEdges(b) }));
    },
    async add_sketch(a) {
      free();
      await settled();
      const where = a.plane ?? 'XY';
      let plane, partId;
      const n = amounts(a, ['offset']);
      if (a.offset !== undefined && !(typeof where === 'string' && PLANES.includes(where.toUpperCase()))) throw Error('An offset is for an origin plane: a sketch on a face lies on the face.');
      if (typeof where === 'string' && PLANES.includes(where.toUpperCase())) {
        plane = { kind: 'base', base: where.toUpperCase(), ...(n.a.offset !== undefined ? { offset: n.a.offset } : {}) };
        const home = a.part === undefined ? partById(doc(), app.homePart()) : partOf(a.part);
        if (!home) throw Error(doc().parts.some((x) => !x.group && !x.link) ? 'The current part is a group: say with "part" which part the sketch goes into.' : 'There is no part to sketch in yet: make one with add_part.');
        if (home.group) throw Error(`${home.name} is a group and has no history of its own: sketch in a part (add_part makes one, move_part puts it into the group).`);
        if (home.link) throw Error(`${home.name} is a linked copy and has no history of its own: sketch in the original (${home.link}), or unlink_part first.`);
        partId = home.id;
      } else {
        const { body, face } = faceFrom(where);
        plane = { kind: 'face', ref: faceRefFrom(body, face) };
        partId = body.part;
        if (a.part !== undefined && partOf(a.part).id !== partId) throw Error(`That face belongs to part ${partId}: a sketch on a face is part of that part's history.`);
      }
      const made = makeFeature(doc(), 'sketch', { plane, part: partId });
      made.feature = formulated(made.feature, n);
      await commit(addFeature(made.doc, made.feature), 'Create ' + made.feature.name, made.feature.id);
      return outcome(made.feature.id, { sketch: sketchInfo(featureById(doc(), made.feature.id)) });
    },
    async add_to_sketch(a) {
      free();
      await settled();
      const sk = sketchOf(a.sketch),
        r = addShapes(sk, a.shapes);
      return sketchChange(sk, r.sketch, 'Edit ' + sk.name, { added: r.entities });
    },
    async set_dimension(a) {
      free();
      await settled();
      let sk, wanted = a.dimension;
      if (theirWord(a.dimension)) {
        // The number the person clicked on the model, if it is a sketch's.
        const own = app.chosen().dimension;
        if (!own) throw Error('No number is selected on the model: ask the person to turn on Dimensions and click the one they mean.');
        if (own.change?.command !== 'set_dimension')
          throw Error(`The number they clicked is the ${own.what} of ${featureById(doc(), own.feature)?.name} (${own.feature}), not a sketch dimension: change it with ${own.change ? `${own.change.command} ${JSON.stringify(own.change.args)}` : 'the feature that it measures'}.`);
        sk = featureById(doc(), own.feature);
        wanted = own.key;
      } else sk = sketchOf(a.sketch);
      const c = sk.constraints.find((c) => c.id === wanted);
      if (!c || !DIMENSIONS.includes(c.type)) throw Error(`${sk.name} has no dimension "${a.dimension}". Its dimensions: ${sk.constraints.filter((c) => DIMENSIONS.includes(c.type)).map((c) => `${c.id} = ${round(c.value)}`).join(', ') || 'none'}.`);
      if (c.driven) throw Error(`${c.id} is a reference dimension: it measures the sketch and is not set.`);
      const n = amountOf(doc(), a.value, 'The value');
      const r = setDimensions(sk, [{ id: c.id, value: n.value }]);
      if (!r.ok) throw Error(r.message + (r.reached ? ` (It could go ${Math.round(r.reached * 100)} % of the way.)` : ''));
      return sketchChange(sk, withDimensionFormula(r.sketch, c.id, n.formula), 'Change dimension');
    },
    async add_dimension(a) {
      free();
      await settled();
      const sk = sketchOf(a.sketch);
      const c = dimensionFrom(sk, a.refs, a.mode ?? 'auto');
      let r = tryAddConstraint(sk, c);
      if (!r.ok) throw Error(r.message);
      const id = r.id,
        n = a.value === undefined ? null : amountOf(doc(), a.value, 'The value');
      if (n && Math.abs(n.value - c.value) > 1e-9) {
        r = setDimensions(r.sketch, [{ id, value: n.value }]);
        if (!r.ok) throw Error(r.message);
      }
      return sketchChange(sk, withDimensionFormula(r.sketch, id, n?.formula), 'Add dimension', { dimension: id });
    },
    async add_constraint(a) {
      free();
      await settled();
      if (!GEOMETRIC.includes(a.type)) throw Error(`Unknown constraint "${a.type}". Known: ${GEOMETRIC.join(', ')}. (Sizes are added with add_dimension.)`);
      const sk = sketchOf(a.sketch),
        r = tryAddConstraint(sk, { type: a.type, refs: a.refs });
      if (!r.ok) throw Error(r.message);
      return sketchChange(sk, r.sketch, 'Add constraint', { constraint: r.id });
    },
    async remove_from_sketch(a) {
      free();
      await settled();
      const sk = sketchOf(a.sketch),
        known = new Set([...sk.entities, ...sk.constraints].map((x) => x.id));
      const missing = (a.ids ?? []).filter((id) => !known.has(id));
      if (!a.ids?.length || missing.length) throw Error(missing.length ? `${sk.name} has nothing called ${missing.join(', ')}.` : 'Give the ids to remove.');
      const r = solveSketch(removeItems(sk, a.ids));
      if (!r.ok) throw Error(r.message);
      return sketchChange(sk, r.sketch, 'Edit ' + sk.name);
    },
    async extrude(a) {
      free();
      await settled();
      const sk = sketchOf(a.sketch),
        regions = regionsFor(sk, a.profiles),
        operation = a.operation ?? (bodies().some((b) => b.part === sk.part) ? 'join' : 'new');
      if (!a.through_all && a.distance === undefined) throw Error('Give a distance (or through_all for a cut).');
      const n = amounts(a, ['distance', 'distance2']),
        extent = extentFrom(n.a, operation);
      // A cut drawn on a face goes into the body, against the face's outward normal, unless told otherwise.
      const flip = a.flip ?? (operation === 'cut' && sk.plane.kind === 'face');
      const made = makeFeature(doc(), 'extrude', { part: sk.part, sketch: sk.id, profiles: regions.map(profileRefFrom), operation, extent, flip });
      made.feature = formulated(made.feature, n);
      return apply(addFeature(made.doc, made.feature), made.feature, 'Apply ' + made.feature.name);
    },
    async revolve(a) {
      free();
      await settled();
      const sk = sketchOf(a.sketch),
        regions = regionsFor(sk, a.profiles),
        operation = a.operation ?? (bodies().some((b) => b.part === sk.part) ? 'join' : 'new'),
        n = amounts(a, ['angle', 'rise']);
      const made = makeFeature(doc(), 'revolve', {
        part: sk.part,
        sketch: sk.id,
        profiles: regions.map(profileRefFrom),
        axis: axisFrom(sk, a.axis),
        angle: n.a.angle ?? 360,
        rise: n.a.rise ?? 0,
        left_handed: !!a.left_handed,
        operation,
        flip: !!a.flip,
      });
      made.feature = formulated(made.feature, n);
      return apply(addFeature(made.doc, made.feature), made.feature, 'Apply ' + made.feature.name);
    },
    async import(a) {
      free();
      await settled();
      if (a.format === 'step' || a.format === 'stl') {
        if (a.link !== undefined) throw Error('A link is imported with format "corecad".');
        const before = doc(), file = typeof File !== 'undefined' && a.content instanceof File ? a.content : null;
        let data;
        if (a.format === 'stl') data = await stlBytes(a.content);
        else {
          data = file ? await file.text() : typeof a.content === 'string' ? a.content : '';
          if (!/^\s*ISO-10303-21\s*;/.test(data)) throw Error('"content" is not the text of a STEP file: one begins with ISO-10303-21;');
          if (data.length > MAX_IMPORT) throw Error(`This STEP file is ${(data.length / 1e6).toFixed(1)} MB. The most that is taken is ${MAX_IMPORT / 1e6} MB.`);
        }
        // The file picker names the part in the same undo step. There is no name argument for agents.
        const name = file?.name.replace(/\.[^.]+$/, '').trim(),
          part = makePart(before, { base: 'Imported' });
        if (name) part.part.name = name === part.part.id ? file.name : name;
        const placed = addPart(part.doc, part.part),
          made = makeFeature(placed, 'import', { part: part.part.id, format: a.format, data: { gzip: await gzipBytes(data) }, bytes: data.length });
        const unchanged = () => {
          if (doc() !== before) throw Error('The project changed during import. Try again.');
          free();
        };
        unchanged();
        // as any feature: built first, and kept only when it could be built
        const next = addFeature(made.doc, made.feature),
          errors = validateFeature(made.feature);
        if (errors.length) throw Error(errors.join(' '));
        store.preview(next);
        const st = await settled(),
          r = st.build?.features.find((x) => x.id === made.feature.id);
        unchanged();
        if (st.error || !r || r.status === 'error') {
          const why = st.error || (r ? [r.message, r.detail].filter(Boolean).join(' ') : 'What was imported could not be built.');
          store.cancelPreview();
          await settled();
          throw Error(why);
        }
        await commit(next, 'Import ' + placed.parts.at(-1).name, made.feature.id, part.part.id);
        return outcome(made.feature.id);
      }
      if (a.format === 'corecad' && a.link !== undefined) {
        if (a.content !== undefined) throw Error('Give "content" or "link", not both.');
        if (!shared) throw Error('This page has no shared folders: a link cannot be imported here.');
        return shared.importLink(a.link);
      }
      if (a.link !== undefined) throw Error('A link is imported with format "corecad".');
      if (a.content === undefined) throw Error('import needs "content".');
      if (a.format === 'corecad') {
        let other = a.content;
        if (typeof other === 'string') {
          try {
            other = JSON.parse(other);
          } catch {
            throw Error('"content" is not a CoreCAD project: it is not JSON.');
          }
        }
        const errors = validateDocument(other);
        if (errors.length) throw Error('Not a valid CoreCAD project: ' + errors.join(' '));
        other = upgrade(structuredClone(other));
        if (!other.parts.length) throw Error('That project has no parts: there is nothing to bring in.');
        const merged = importParts(doc(), other, other.meta?.name || 'Imported'),
          at = merged.group ?? merged.parts[0];
        await commit(merged.doc, 'Import ' + (other.meta?.name || 'a project'), null, at);
        return partOutcome(at, { parts: merged.parts, group: merged.group });
      }
      throw Error('"format" is "step", "stl" or "corecad".');
    },
    fillet: (a) => blend('fillet', a),
    chamfer: (a) => blend('chamfer', a),
    shell: (a) => shell(a),
    mirror: (a) => mirror(a),
    sweep: (a) => sweep(a),
    loft: (a) => loft(a),
    async edit_feature(a) {
      free();
      await settled();
      const f = featureOf(a.id);
      const allowed =
        {
          sketch: ['offset'],
          extrude: ['distance', 'through_all', 'distance2', 'operation', 'flip'],
          revolve: ['angle', 'rise', 'left_handed', 'axis', 'operation', 'flip'],
          hole: ['diameter', 'depth', 'through_all', 'at'],
          fillet: ['radius'],
          chamfer: ['distance'],
          shell: ['thickness', 'faces'],
          mirror: ['plane', 'replace'],
          sweep: ['path', 'operation'],
          loft: ['sketches', 'ruled', 'operation'],
          box: ['size', 'origin'],
          cylinder: ['diameter', 'height', 'origin'],
          sphere: ['diameter', 'origin'],
          combine: ['operation', 'with', 'keep'],
          import: [],
        }[f.type] ?? [];
      const given = Object.keys(a).filter((k) => !['id', 'name', 'suppressed', 'description'].includes(k));
      const wrong = given.filter((k) => !allowed.includes(k));
      if (wrong.length)
        throw Error(`${f.name} is ${f.type === 'extrude' ? 'an' : 'a'} ${f.type}: it has no ${wrong.join(', ')}. It has: ${['name', 'description', 'suppressed', ...allowed].join(', ')}.` + (f.type === 'sketch' ? ' Change a sketch with set_dimension, add_to_sketch or remove_from_sketch.' : ''));
      const fixed = given.find((k) => typeof a[k] === 'string' && !FORMULA_FIELDS[f.type]?.[k] && ['diameter', 'depth', 'height'].includes(k));
      if (fixed) throw Error(`The ${fixed} of a ${f.type} is a number: formulas of named numbers are for sketch dimensions and for the sizes of extrusions, revolves, fillets and chamfers.`);
      const n = amounts(a, Object.keys(FORMULA_FIELDS[f.type] ?? {}));
      a = n.a;
      let next = structuredClone(f);
      if (a.name !== undefined) next.name = String(a.name);
      if (a.description !== undefined) next = described_(next, a.description);
      if (!given.length && a.suppressed === undefined) {
        // a name or a description changes no geometry: nothing to try first, and a feature that is broken can be named too
        if (!next.name.trim()) throw Error('A feature needs a name.');
        await commit(updateFeature(doc(), f.id, () => next), (a.description !== undefined ? 'Describe ' : 'Rename ') + next.name, f.id);
        return outcome(f.id, next.description ? { description: next.description } : {});
      }
      if (a.suppressed === true) next.suppressed = true;
      if (a.suppressed === false) delete next.suppressed;
      if (f.type === 'extrude') {
        if (a.operation !== undefined) next.operation = a.operation;
        if (a.flip !== undefined) next.flip = !!a.flip;
        if (given.some((k) => ['distance', 'through_all', 'distance2'].includes(k))) next.extent = extentFrom(a, next.operation, f.extent);
      }
      if (f.type === 'revolve') {
        if (a.angle !== undefined) next.angle = a.angle;
        if (a.rise !== undefined) next.rise = a.rise;
        if (a.left_handed !== undefined) next.left_handed = !!a.left_handed;
        if (a.axis !== undefined) next.axis = axisFrom(featureById(doc(), f.sketch) ?? { name: 'its sketch', entities: [], points: [] }, a.axis);
        if (a.operation !== undefined) next.operation = a.operation;
        if (a.flip !== undefined) next.flip = !!a.flip;
      }
      if (f.type === 'hole') {
        if (a.diameter !== undefined) next.diameter = a.diameter;
        if (a.through_all) next.depth = 'all';
        else if (a.depth !== undefined) next.depth = a.depth;
        if (a.at !== undefined) next.at = a.at;
      }
      if (f.type === 'fillet' && a.radius !== undefined) next.radius = a.radius;
      if (f.type === 'chamfer' && a.distance !== undefined) next.distance = a.distance;
      if (f.type === 'sketch' && a.offset !== undefined) {
        if (f.plane.kind !== 'base') throw Error(`${f.name} lies on a face: it moves with the face. An offset is for a sketch on an origin plane.`);
        const { offset: _, ...plane } = next.plane;
        next.plane = a.offset !== null ? { ...plane, offset: a.offset } : plane;
      }
      if (f.type === 'loft') {
        if (a.sketches !== undefined) {
          const order = doc().features.map((x) => x.id),
            sections = sectionsOf(a.sketches, f.part),
            late = sections.find((s) => order.indexOf(s.sketch) > order.indexOf(f.id));
          if (late) throw Error(`${featureById(doc(), late.sketch).name} comes after ${f.name} in the history: the sections of a loft are sketches drawn before it.`);
          next.sections = sections;
        }
        if (a.ruled === true) next.ruled = true;
        if (a.ruled === false) delete next.ruled;
        if (a.operation !== undefined) next.operation = a.operation;
      }
      if (f.type === 'sweep') {
        if (a.path !== undefined) {
          const ps = pathSketch(a.path, featureById(doc(), f.sketch) ?? { id: f.sketch, part: f.part }),
            order = doc().features.map((x) => x.id);
          if (order.indexOf(ps.id) > order.indexOf(f.id)) throw Error(`${ps.name} comes after ${f.name} in the history: the path of a sweep is a sketch drawn before it.`);
          next.path = ps.id;
        }
        if (a.operation !== undefined) next.operation = a.operation;
      }
      if (f.type === 'mirror') {
        if (a.plane !== undefined) next.plane = mirrorPlane(a.plane, partById(doc(), f.part));
        if (a.replace === true) next.replace = true;
        if (a.replace === false) delete next.replace;
      }
      if (f.type === 'shell') {
        if (a.thickness !== undefined) next.thickness = positive(a.thickness, 'The wall thickness');
        if (a.faces !== undefined) {
          const opened = openedFaces(a.faces);
          if (opened.part !== f.part) throw Error(`Those faces are on ${partById(doc(), opened.part)?.name}: a shell opens faces of its own part (${partById(doc(), f.part)?.name}).`);
          next.faces = opened.refs;
        }
      }
      if (f.type === 'box' && a.size !== undefined) next.size = vec3(a.size, 'size');
      if (['cylinder', 'sphere'].includes(f.type) && a.diameter !== undefined) next.diameter = a.diameter;
      if (f.type === 'cylinder' && a.height !== undefined) next.height = a.height;
      if (['box', 'cylinder', 'sphere'].includes(f.type) && a.origin !== undefined) next.origin = a.origin;
      if (f.type === 'combine') {
        if (a.operation !== undefined) next.operation = a.operation;
        if (a.with !== undefined) next.tools = toolsFrom(a.with, partById(doc(), f.part));
        if (a.keep !== undefined) next.keep = !!a.keep;
        return apply(adopt(updateFeature(doc(), f.id, () => next), next), next, 'Edit ' + next.name);
      }
      next = formulated(next, n);
      if (f.type === 'extrude' && a.through_all) next = withFormula(next, 'distance', null);
      return apply(updateFeature(doc(), f.id, () => next), next, 'Edit ' + next.name);
    },
    async add_part() {
      free();
      await settled();
      const made = makePart(doc());
      await commit(addPart(made.doc, made.part), 'New part', null, made.part.id);
      return partOutcome(made.part.id);
    },
    async add_group() {
      free();
      await settled();
      const made = makePart(doc(), { base: 'Group', group: true });
      await commit(addPart(made.doc, made.part), 'New group', null, made.part.id);
      return partOutcome(made.part.id);
    },
    async combine(a) {
      free();
      await settled();
      const target = partOf(a.part);
      if (target.group) throw Error(`${target.name} is a group and has no shape of its own: name the part that is to be changed. (A group can be given in "with": everything in it is then joined or cut.)`);
      if (target.link) throw Error(`${target.name} is a linked copy: combine changes a part with a history. Use the original (${target.link}), or unlink_part first.`);
      if (!['join', 'cut', 'intersect'].includes(a.operation)) throw Error('"operation" is "join", "cut" or "intersect".');
      const made = makeFeature(doc(), 'combine', { part: target.id, operation: a.operation, tools: toolsFrom(a.with, target), keep: !!a.keep });
      const out = await apply(adopt(addFeature(made.doc, made.feature), made.feature), made.feature, 'Apply ' + made.feature.name);
      return { ...out, parts: partRows() };
    },
    async move_part(a) {
      free();
      await settled();
      const p = partOf(a.part);
      if (a.parent === undefined && a.position === undefined && a.rotation === undefined) throw Error('Say where: give position, rotation or parent.');
      let next = doc();
      if (a.parent !== undefined) next = setParent(next, p.id, parentFrom(a.parent)); // it stays where it is in space
      let placed = partById(next, p.id);
      for (const [arg, field, keys] of [['position', 'pos', ['x', 'y', 'z']], ['rotation', 'rot', ['rx', 'ry', 'rz']]]) {
        const v = a[arg];
        if (v === undefined) continue;
        if (!Array.isArray(v) || v.length !== 3) throw Error(`"${arg}" must be three numbers or formulas.`);
        const values = keys.map((key, i) => {
          const given = amountOf(next, v[i], key);
          // A client may send the other axes back exactly as get_state rounded them.
          const current = placed[field][i];
          if (placed.formulas?.[key] && typeof v[i] === 'number' && (v[i] === current || v[i] === round(current))) return current;
          placed = withFormula(placed, key, given.formula);
          return given.value;
        });
        placed = { ...placed, [field]: values };
      }
      next = updatePart(next, p.id, () => placed);
      // a part in a loop that is placed elsewhere: the joints in the loop close it again, or it is said that they cannot
      const closed = closeLoops(next),
        moved = closed.problem ? [] : movedJoints(next, closed.doc);
      return partChange(closed.doc, 'Move ' + p.name, p.id, closed.problem ? { loop_open: closed.problem } : moved.length ? { moved_with: moved } : undefined);
    },
    async add_joint(a) {
      free();
      await settled();
      const p = partOf(a.part);
      if (p.joint) throw Error(`${p.name} has a joint already (${p.joint.type}): edit_joint moves it and changes its limits; delete_joint takes it off, to give it another.`);
      if (!JOINT_TYPES.includes(a.type)) throw Error('"type" is "revolute" (it turns about the axis) or "slider" (it slides along it).');
      const { at, axis, from } = jointAxis(p, a.axis),
        joint = limitsFrom({ type: a.type, at, axis: a.flip ? axis.map((v) => -v) : axis, value: 0 }, a),
        { min, max } = joint;
      if ((min !== undefined && min > 1e-9) || (max !== undefined && max < -1e-9))
        throw Error(`Where ${p.name} stands now is 0 of its joint, and the limits must take it in: min at most 0, max at least 0 (a door that opens one way: min 0, max 110). To start it elsewhere, edit_joint moves it after.`);
      const why = jointProblem(joint, p.name);
      if (why) throw Error(why);
      return partChange(addJoint(doc(), p.id, joint), `Joint for ${p.name}`, p.id, { axis_from: from });
    },
    async edit_joint(a) {
      free();
      await settled();
      const p = partOf(a.part);
      if (!p.joint) throw Error(`${p.name} has no joint: add_joint gives it one.`);
      if (a.value === undefined && a.min === undefined && a.max === undefined) throw Error('Give a value (where it stands on its joint), min or max.');
      if (a.value !== undefined && !Number.isFinite(a.value)) throw Error('"value" is a number: degrees for revolute, mm for slider.');
      let next = doc();
      if (a.min !== undefined || a.max !== undefined) {
        const j = limitsFrom(p.joint, a);
        const why = jointProblem({ ...j, value: a.value ?? j.value }, p.name);
        if (why) throw Error(why + (a.value === undefined ? ' Give a value inside the new limits with them.' : ''));
        next = updatePart(next, p.id, { joint: j });
      }
      let more;
      if (a.value !== undefined) {
        const why = moveProblem(next, p.id, a.value);
        if (why) throw Error(why);
        const moved = moveJoint(next, p.id, a.value);
        if (moved.problem) throw Error(moved.problem);
        const others = movedJoints(next, moved.doc, p.id);
        next = moved.doc;
        if (others.length) more = { moved_with: others };
      }
      return partChange(next, a.value !== undefined ? `${p.joint.type === 'revolute' ? 'Turn' : 'Slide'} ${p.name} to ${valueText(p.joint, a.value)}` : `Limits of ${p.name}`, p.id, more);
    },
    async follow_joint(a) {
      free();
      await settled();
      const p = partOf(a.part);
      if (!p.joint) throw Error(`${p.name} has no joint: add_joint gives it one first.`);
      if (a.follows === undefined) throw Error('"follows" is the part whose joint it moves with, or null for none.');
      if (a.follows === null) {
        if (!p.joint.follows) throw Error(`${p.name} follows no other joint: it moves on its own already.`);
        return partChange(followJoint(doc(), p.id, null), `${p.name} moves on its own`, p.id);
      }
      const l = partOf(a.follows),
        why = followProblem(doc(), p.id, l.id);
      if (why) throw Error(why);
      const ratio = amountOf(doc(), a.ratio, 'The ratio'),
        offset = a.offset === undefined ? null : amountOf(doc(), a.offset, 'The offset');
      if (ratio.value === 0)
        throw Error(`"ratio" is how far ${p.name} moves for each ${l.joint.type === 'revolute' ? 'degree' : 'mm'} ${l.name} moves, in ${p.joint.type === 'revolute' ? 'degrees' : 'mm'}: a number other than 0 (negative: the other way).`);
      const { formulas } = withFormula(withFormula({}, 'ratio', ratio.formula), 'offset', offset?.formula);
      const linked = followJoint(doc(), p.id, l.id, ratio.value, offset?.value, formulas);
      if (!offset) {
        if (!Number.isFinite(partById(linked, p.id).joint.follows.offset)) throw Error('The computed joint offset is not finite.');
        return partChange(linked, `${p.name} follows ${l.name}`, p.id);
      }
      const fitted = fitJointSets(linked, [p.id]);
      if (fitted.problem) throw Error(fitted.problem);
      const closed = closeFormulaLoops(doc(), fitted.doc);
      if (closed.problem) throw Error(closed.problem);
      const others = movedJoints(doc(), closed.doc, p.id);
      return partChange(closed.doc, `${p.name} follows ${l.name}`, p.id, others.length ? { moved_with: others } : undefined);
    },
    async pin_part(a) {
      free();
      await settled();
      const p = partOf(a.part);
      if (a.on === undefined) throw Error('"on" is the line of the other part it is held on ({ "part": ..., "edge" or "face" ... }), or null to take the pin off.');
      if (a.on === null) {
        if (!p.pin) throw Error(`${p.name} has no pin.`);
        return partChange(setPin(doc(), p.id, null), `Unpin ${p.name}`, p.id);
      }
      if (a.axis === undefined) throw Error('"axis" is the line of the part itself that is held (the hole at a rod\'s free end): as add_joint\'s axis.');
      if (theirWord(a.axis) && theirWord(a.on)) throw Error('"axis" and "on" cannot both be what the person has selected: name one of them.');
      const own = jointAxis(p, a.axis);
      let q, line;
      if (theirWord(a.on)) {
        const picks = picksFrom(a.on);
        if (picks.length !== 1) throw Error(`${picks.length} faces and edges are selected: "on" is one of them.`);
        q = partById(doc(), picks[0].body.part);
        line = jointAxis(q, a.on);
      } else {
        if (!a.on || typeof a.on !== 'object' || Array.isArray(a.on) || a.on.part === undefined)
          throw Error('"on" says whose line it is held on: { "part": id or name, and "face", "edge", "side" or "axis" }.');
        q = partOf(a.on.part);
        const { part: _, axis, ...rest } = a.on;
        line = jointAxis(q, axis !== undefined ? axis : rest);
      }
      if (q.id === p.id) throw Error(`${p.name} cannot be pinned to itself: "on" is a line of another part.`);
      const pinned = setPin(doc(), p.id, { at: own.at, axis: own.axis, on: { part: q.id, at: line.at, axis: line.axis } }),
        closed = closeLoops(pinned);
      if (closed.problem) throw Error(closed.problem);
      const moved = movedJoints(pinned, closed.doc);
      return partChange(closed.doc, `Pin ${p.name} to ${q.name}`, p.id, { axis_from: own.from, on_from: line.from, ...(moved.length ? { moved_with: moved } : {}) });
    },
    async delete_joint(a) {
      free();
      await settled();
      const p = partOf(a.part);
      if (!p.joint) throw Error(`${p.name} has no joint.`);
      return partChange(removeJoint(doc(), p.id), `Take the joint off ${p.name}`, p.id);
    },
    async copy_part(a) {
      free();
      await settled();
      const p = partOf(a.part),
        c = copyBeside(doc(), p.id, { linked: !!a.linked });
      return partChange(c.doc, (a.linked ? 'Linked copy of ' : 'Copy of ') + p.name, c.id, { copy_of: p.id });
    },
    async set_color(a) {
      free();
      await settled();
      const color = colorFrom(a.color);
      if (a.faces === undefined) {
        const p = partOf(a.part);
        await commit(setPartColor(doc(), p.id, color), (color ? 'Colour ' : 'Clear the colour of ') + p.name, null, p.id);
        return partOutcome(p.id);
      }
      // Faces: the person's, or described; of any shape. Each is painted on the part it belongs to.
      const refs = Array.isArray(a.faces) ? a.faces : [a.faces],
        whose = a.part !== undefined ? { part: partOf(a.part).id } : {},
        picks = refs.flatMap((ref) => picksFrom(ref && typeof ref === 'object' && !Array.isArray(ref) ? { ...whose, ...ref } : typeof ref === 'string' && !theirWord(ref) && whose.part ? { ...whose, side: ref } : ref));
      const edges = picks.filter((x) => x.kind !== 'face');
      if (edges.length) throw Error('Only faces can be painted: what is selected or was named includes an edge.');
      let next = doc();
      for (const x of picks) next = paintFaces(next, x.body.part, [{ body: x.body.id, labels: topoOfBody(x.body).faces[x.index].labels }], color);
      const parts = [...new Set(picks.map((x) => x.body.part))];
      await commit(next, color ? 'Colour faces' : 'Clear the colour of faces', null, parts[0]);
      return { painted: picks.map((x) => ({ part: x.body.part, body: x.body.id, face: x.index })), color, ...partOutcome(parts[0]) };
    },
    async edit_part(a) {
      free();
      await settled();
      const p = partOf(a.part);
      if (a.name === undefined && a.hidden === undefined && a.description === undefined && a.material === undefined) throw Error('Give a name, a description, a material or hidden.');
      const d = a.material === undefined ? doc() : setPartMaterial(doc(), p, a.material);
      const next = updatePart(d, p.id, (x) => {
        const { hidden, ...rest } = x,
          hide = a.hidden === undefined ? !!hidden : !!a.hidden,
          out = { ...rest, ...(a.name !== undefined ? { name: String(a.name) } : {}), ...(hide ? { hidden: true } : {}) };
        return a.description === undefined ? out : described_(out, a.description);
      });
      if (!partById(next, p.id).name.trim()) throw Error('A part needs a name.');
      await commit(next, 'Edit ' + p.name, null, p.id);
      return partOutcome(p.id);
    },
    async unlink_part(a) {
      free();
      await settled();
      const p = partOf(a.part);
      if (p.source) {
        await commit(unlinkImport(doc(), p.id), 'Unlink ' + p.name, null, p.id);
        return partOutcome(p.id);
      }
      const g = importOf(doc(), p.id);
      if (g) throw Error(`${p.name} is part of "${g.name}", a linked import: unlink that (unlink_part with it), and all of it becomes the project's own.`);
      const u = unlinkPart(doc(), p.id);
      return partChange(u.doc, 'Unlink ' + p.name, u.id);
    },
    async delete_part(a) {
      free();
      await settled();
      const d = doc(),
        p = partOf(a.part),
        deps = partDependents(d, p.id),
        under = descendantsOf(d, p.id);
      if ((deps.links.length || deps.features.length) && !a.with_dependents)
        throw Error(
          `${[
            ...deps.links.map((l) => `the linked copy ${partById(d, l).name} (${l})`),
            ...deps.features.map((f) => `${featureById(d, f).name} (${f}) of part ${featureById(d, f).part}`),
          ].join(', ')} ${deps.links.length + deps.features.length > 1 ? 'use' : 'uses'} ${p.name}. Say with_dependents: true to delete ${deps.links.length + deps.features.length > 1 ? 'them' : 'it'} too.`
        );
      let next = removePart(d, p.id);
      for (const l of deps.links) next = removePart(next, l);
      for (const f of deps.features) next = removeFeature(next, f);
      await commit(next, 'Delete ' + p.name, null, null);
      return { deleted: { parts: [p.id, ...under, ...deps.links], features: [...d.features.filter((f) => !featureById(next, f.id)).map((f) => f.id)] }, parts: partRows(), problems: problems(), bodies: bodyRows() };
    },
    async delete_feature(a) {
      free();
      await settled();
      const f = featureOf(a.id);
      const also = dependents(doc(), f.id).map((id) => featureById(doc(), id));
      if (also.length && !a.with_dependents)
        throw Error(`${also.map((x) => `${x.name} (${x.id})`).join(', ')} ${also.length > 1 ? 'are' : 'is'} built on ${f.name}. Say with_dependents: true to delete ${also.length > 1 ? 'them' : 'it'} too.`);
      const ids = [f.id, ...also.map((x) => x.id)];
      await commit(ids.reduce(removeFeature, doc()), 'Delete ' + f.name, null);
      return { deleted: ids, problems: problems(), bodies: bodyRows() };
    },
    async undo() {
      free();
      if (!store.history.canUndo) throw Error('There is nothing to undo.');
      const label = store.history.undoLabel;
      store.undo(source);
      await settled();
      app.shown(null);
      return { undone: label, ...stateInfo() };
    },
    async redo() {
      free();
      if (!store.history.canRedo) throw Error('There is nothing to redo.');
      const label = store.history.redoLabel;
      store.redo(source);
      await settled();
      app.shown(null);
      return { redone: label, ...stateInfo() };
    },
    async cancel_edit() {
      const was = app.editing();
      if (was) app.cancelEdit();
      await settled();
      return { cancelled: was };
    },
    async export(a) {
      await settled();
      const format = a.format ?? 'step';
      if (!['3mf', 'glb', 'step', 'stl', 'pdf', 'dxf', 'svg'].includes(format))
        throw Error('"format" is "3mf", "glb", "step", "stl", "pdf", "dxf" or "svg". (The project itself is get_document.)');
      const vector = format === 'dxf' || format === 'svg',
        contour = a.face !== undefined || a.sketch !== undefined || a.section !== undefined;
      if (a.drawing !== undefined && contour) throw Error('Give "drawing" on its own, without "face", "sketch" or "section".');
      if (a.drawing !== undefined && !vector && format !== 'pdf') throw Error('"drawing" is for format "pdf", "svg" or "dxf".');
      if (a.sheet !== undefined && (!vector || a.drawing === undefined)) throw Error('Give "sheet" only with "drawing" for "svg" or "dxf". PDF includes all sheets.');
      if (contour && !vector) throw Error('"face", "sketch" and "section" are for 2D formats "dxf" and "svg".');
      if (vector) {
        if (a.part !== undefined || a.per_part !== undefined)
          throw Error('For 2D DXF/SVG export, give "drawing", "face", "sketch" or "section". Omit "part" and "per_part".');
        if (a.drawing !== undefined) {
          if (typeof a.drawing !== 'string' || !a.drawing.trim()) throw Error('Give the drawing id or name.');
          const d = drawingOf(a.drawing),
            page = sheetArg(d, a.sheet, app.activeSheet?.(d.id) ?? 1),
            name = app.filename({ meta: { name: `${doc().meta.name} - ${d.name}${Drawing.sheetsOf(d) > 1 ? ` - Sheet ${page}` : ''}` } }) + '.' + format,
            sheet = await sheetOf(d, page),
            text = format === 'svg' ? sheetToSVG(sheet) : sheetToDXF(sheet);
          return exportText(a, name, text, { drawing: d.id, sheet: page, width: sheet.size[0], height: sheet.size[1], ...undrawn([sheet]) });
        }
        if (a.face !== undefined && a.sketch !== undefined)
          throw Error('Give either "face" or "sketch" for 2D export, not both.');
        if (a.section !== undefined && (a.face !== undefined || a.sketch !== undefined))
          throw Error('Give only one of "section", "face" and "sketch" for 2D export.');
        let loops, title, name, sectionMeta;
        const openSk = app.openSketch?.() ?? null;
        const exportSketch = (sk) => {
          const live = openSk && openSk.id === sk.id ? openSk : sk;
          loops = sketchContours(live).loops;
          title = `${doc().meta.name} - ${live.name}`;
          name = app.filename({ meta: { name: title } }) + '.' + format;
        };
        const exportFace = async (body, face, matrix, partId) => {
          const fInfo = topoOfBody(body).faces[face];
          if (!fInfo?.plane)
            throw Error(`Face ${face} of body ${body.id} is a ${fInfo?.kind ?? 'curved'} face, not a flat face: 2D export requires a flat face or a sketch.`);
          const roll = store.state.roll ?? null,
            extracted = await store.kernel.faceContours(doc(), {
              body: body.id,
              face,
              matrix,
              key: body.key,
              ...(roll ? { roll } : {}),
            });
          loops = extracted.loops;
          const p = partById(doc(), partId ?? body.part),
            placed = matrix ? { ...body, matrix } : body,
            sideEntry = Object.entries(sidesOf(placed)).find(([, idx]) => idx === face),
            faceLabel = sideEntry ? sideEntry[0] : `Face ${face}`;
          title = `${doc().meta.name} - ${p?.name ?? body.id} - ${faceLabel}`;
          name = app.filename({ meta: { name: title } }) + '.' + format;
        };
        if (a.section !== undefined) {
          const { section, contours, approximate } = sectionOf(a.section);
          if (!contours.length) throw Error('No cut. Move the section through a solid to export it.');
          loops = contours;
          title = `${doc().meta.name} - Section ${section.plane} at ${section.at} mm`;
          name = `${app.filename(doc())}-section-${section.plane}-${section.at}mm.${format}`;
          sectionMeta = { section, approximate };
        } else if (a.sketch !== undefined) {
          const sk = theirWord(a.sketch) && openSk ? openSk : sketchOf(a.sketch);
          exportSketch(sk);
        } else if (a.face !== undefined) {
          const word = theirWord(a.face);
          if (word) {
            const hits = theirs(word, 'face');
            if (hits.length > 1)
              throw Error(`${hits.length} faces are selected (${hits.map((h) => `face ${h.index} of body ${h.body}`).join(', ')}): say which, as { "body": id, "face": index }.`);
            const h = hits[0];
            await exportFace(findBody(bodies(), h.body), h.index, h.matrix, h.part);
          } else {
            const found = findFace(bodies(), described(a.face), ctx());
            await exportFace(found.body, found.face, found.body.matrix, found.body.part);
          }
        } else if (openSk) {
          exportSketch(openSk);
        } else {
          const c = app.chosen(),
            selFeat = c.feature ? featureById(doc(), c.feature) : null;
          if (selFeat?.type === 'sketch') {
            exportSketch(selFeat);
          } else if (c.selected.length === 1 && c.selected[0].kind === 'face') {
            const h = c.selected[0];
            await exportFace(findBody(bodies(), h.body), h.index, h.matrix, h.part);
          } else {
            throw Error('For 2D DXF/SVG export, select a flat face or a sketch, or pass "face" (e.g. "top", "this", { "face": 0 }) or "sketch".');
          }
        }
        const out = format === 'dxf' ? contoursToDXF(loops) : contoursToSVG(loops, { title });
        return exportText(a, name, out.text, {
          width: round(out.width, 4), height: round(out.height, 4), outer: out.outer, holes: out.holes, ...sectionMeta,
        });
      }
      if (format === 'pdf') {
        if (a.part !== undefined || a.per_part !== undefined) throw Error('A PDF is of a drawing: give "drawing", not "part" or "per_part".');
        const d = drawingOf(a.drawing),
          pages = await drawings.sheets(doc(), store.state.build, d.id),
          bytes = sheetToPDF(pages, { title: `${partById(doc(), d.part)?.name ?? ''} - ${d.name}` }),
          name = app.filename({ meta: { name: `${doc().meta.name} - ${d.name}` } }) + '.pdf',
          meta = { format, filename: name, bytes: bytes.length, ...undrawn(pages) };
        if (a.download) {
          app.download(new Blob([bytes], { type: 'application/pdf' }), name);
          return { ...meta, downloaded: true };
        }
        return { ...meta, base64: toBase64(bytes) };
      }
      if (!bodies().length) throw Error('There is no body to export yet.');
      const only = a.part !== undefined ? partOf(a.part) : null,
        blob = await store.kernel.export(doc(), { format, split: !!a.per_part, ...(only ? { parts: [only.id] } : {}) }),
        // several parts as STL, one file each, come as a zip
        zipped = format === 'stl' && !!a.per_part && new Uint8Array(await blob.slice(0, 2).arrayBuffer()).join() === '80,75',
        name = app.filename(only ? { meta: { name: `${doc().meta.name} - ${only.name}` } } : doc()) + (zipped ? ' STL.zip' : '.' + format);
      if (a.download) {
        app.download(blob, name);
        return { format, filename: name, bytes: blob.size, downloaded: true };
      }
      if (blob.size > 30e6) throw Error(`The file is ${Math.round(blob.size / 1e6)} MB: too large to return; ask for download: true.`);
      return format === 'stl' || format === '3mf' || format === 'glb'
        ? { format, filename: name, bytes: blob.size, ...(zipped ? { zip: true } : {}), base64: toBase64(new Uint8Array(await blob.arrayBuffer())) }
        : { format, filename: name, bytes: blob.size, text: await blob.text() };
    },
    async screenshot(a) {
      await settled();
      if (a.drawing !== undefined) {
        if (a.dimensions !== undefined) throw Error('"dimensions" is for the 3D view; a drawing shows its own.');
        const d = drawingOf(a.drawing),
          sheet = await sheetOf(d, a.sheet ?? 1),
          img = new Image();
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(sheetToSVG(sheet));
        await img.decode();
        const k = Math.min(a.max ?? 1600, 4000) / Math.max(...sheet.size),
          out = document.createElement('canvas');
        out.width = Math.round(sheet.size[0] * k);
        out.height = Math.round(sheet.size[1] * k);
        out.getContext('2d').drawImage(img, 0, 0, out.width, out.height);
        return { png: out.toDataURL('image/png'), width: out.width, height: out.height, drawing: d.id, sheet: sheet.page };
      }
      if (view.startError) throw Error(view.startError);
      const numbers = a.dimensions === undefined ? null : app.showDimensions(a.dimensions),
        shot = view.snapshot();
      if (numbers !== null) app.showDimensions(numbers);
      const k = Math.min(1, (a.max ?? 1200) / Math.max(shot.width, shot.height));
      let out = shot;
      if (k < 1) {
        out = document.createElement('canvas');
        out.width = Math.round(shot.width * k);
        out.height = Math.round(shot.height * k);
        const g = out.getContext('2d');
        g.imageSmoothingQuality = 'high';
        g.drawImage(shot, 0, 0, out.width, out.height);
      }
      const { alone } = app.looking(); // the picture shows what the person sees
      return { png: out.toDataURL('image/png'), width: out.width, height: out.height, ...(alone ? { alone, note: `The person is looking at ${alone.name} alone, so the picture has no other part. "Back to model" in the page brings the others back.` } : {}) };
    },
    async set_view(a) {
      if (a.view !== undefined && !STANDARD[a.view]) throw Error(`Unknown view "${a.view}". Views: ${VIEWS.join(', ')}.`);
      if (a.view === undefined && a.fit === false) throw Error('Give a view, or leave "fit" on: otherwise there is nothing to do.');
      if (a.view !== undefined) view.standard(a.view);
      if (a.fit !== false) view.fit();
      return { ...(a.view !== undefined ? { view: a.view } : {}), fitted: a.fit !== false };
    },
    async set_section(a) {
      if (a.plane === null) {
        app.setSection(null);
        return { section: null };
      }
      await settled(); // "through the middle" is the middle of the model as it is now
      const s = app.setSection(a);
      return { section: { ...s, text: sectionText(s) } };
    },
    async set_xray(a) {
      if (typeof a.on !== 'boolean') throw Error('"on" is true or false.');
      return { xray: app.setXray(a.on) };
    },
    async list_notes(a) {
      await settled();
      if (a.status !== undefined && !['open', 'resolved'].includes(a.status)) throw Error('"status" is "open" or "resolved".');
      const list = bodies(),
        world = worldOf(doc()),
        version = versionNow();
      if (a.id !== undefined) return { note: noteRow(noteOf(a.id), list, world, version), model: version };
      const rows = notesOf(doc())
        .filter((n) => a.status === undefined || n.status === a.status)
        .map((n) => noteRow(n, list, world, version));
      return {
        notes: rows,
        open: notesOf(doc()).filter((n) => n.status === 'open').length,
        resolved: notesOf(doc()).filter((n) => n.status === 'resolved').length,
        model: version,
        units: NOTE_UNITS,
        ...(app.selectedNote?.() && noteById(doc(), app.selectedNote()) ? { selected: app.selectedNote() } : {}),
      };
    },
    async add_note(a) {
      free();
      await settled();
      const text = noteText(a.text, 'A note'),
        by = agentAuthor(a.author),
        mark = markFrom(a.at),
        part = partById(doc(), mark.part);
      if (a.marks !== undefined && !['part', 'face', 'edge', 'point'].includes(a.marks)) throw Error('"marks" is "part", "face", "edge" or "point".');
      if (a.marks === 'face' && mark.face === undefined) throw Error('"at" names no face: give a face, or leave "marks" out.');
      if (a.marks === 'edge' && mark.edge === undefined) throw Error('"at" names no edge: give an edge, or leave "marks" out.');
      const target = targetOf({ kind: a.marks ?? mark.kind, part: part.id, partName: part.name, body: mark.body ?? null, face: mark.face, edge: mark.edge, local: mark.local, matrix: mark.matrix });
      const v = view.view,
        now = new Date().toISOString(),
        made = addNote(doc(), {
          text,
          author: by,
          created: now,
          status: 'open',
          target,
          camera: { target: [...v.target], quat: [...v.quat], dist: v.dist, fov: v.fov, ortho: !!v.ortho },
          model: versionNow(),
          replies: [],
        });
      await noteChange(made.doc, 'Note');
      return { note: noteRow(noteById(doc(), made.id)) };
    },
    async edit_note(a) {
      free();
      await settled();
      const n = noteOf(a.id);
      if (a.reply === undefined && a.resolved === undefined && a.text === undefined) throw Error('Give a reply, resolved or a text.');
      if (a.resolved !== undefined && typeof a.resolved !== 'boolean') throw Error('"resolved" is true or false.');
      const by = agentAuthor(a.author),
        now = new Date().toISOString();
      let next = doc();
      if (a.text !== undefined) next = updateNote(next, n.id, { text: noteText(a.text, 'A note'), modified: now });
      if (a.reply !== undefined) next = replyTo(next, n.id, { author: by, text: noteText(a.reply, 'A reply'), at: now });
      if (a.resolved !== undefined && a.resolved !== (n.status === 'resolved')) next = setStatus(next, n.id, a.resolved, by, now);
      await noteChange(next, a.resolved === true ? 'Note resolved' : a.reply !== undefined ? 'Reply to a note' : 'Note');
      return { note: noteRow(noteById(doc(), n.id)) };
    },
    async delete_note(a) {
      free();
      await settled();
      const n = noteOf(a.id);
      await noteChange(removeNote(doc(), n.id), 'Delete note');
      return { deleted: n.id, notes: notesOf(doc()).length };
    },
    ...(shared ? shared.impl : {}),
  };

  // One command at a time, in the order they were asked: a preview of one must not meet the commit of another.
  // Only the two commit paths in this queue use source. A click in the page while
  // a command awaits the kernel still commits as the person.
  let queue = Promise.resolve(), source = 'user', lastSession, lastAnswer = 0;
  function run(name, args = {}, origin = {}) {
    const job = queue.then(async () => {
      const spec = tools.find((t) => t.name === name);
      if (!spec || !impl[name]) return { ok: false, error: `Unknown command "${name}". Commands: ${tools.map((t) => t.name).join(', ')}.` };
      try {
        if (args === null || typeof args !== 'object' || Array.isArray(args)) throw Error('The arguments must be an object.');
        const unknown = Object.keys(args).filter((k) => !(k in spec.input.properties));
        if (unknown.length) throw Error(`${name} has no argument ${unknown.map((k) => `"${k}"`).join(', ')}. It takes: ${Object.keys(spec.input.properties).join(', ') || 'nothing'}.`);
        const lacking = spec.input.required.filter((k) => args[k] === undefined);
        if (lacking.length) throw Error(`${name} needs ${lacking.map((k) => `"${k}"`).join(', ')}.`);
        source = origin.source === 'agent' ? 'agent' : 'user';
        if (source === 'agent') {
          if (lastSession !== origin.session || Date.now() - lastAnswer >= QUIET_MS) store.history.endBatch();
          lastSession = origin.session;
        }
        return { ok: true, result: await impl[name](args) };
      } catch (e) {
        return { ok: false, error: String(e?.message ?? e) };
      } finally {
        if (source === 'agent') lastAnswer = Date.now();
        source = 'user';
      }
    });
    queue = job;
    return job;
  }
  /** The same commands as functions that throw: corecad.commands.extrude({ distance: 10 }). */
  const commands = Object.fromEntries(
    tools.map((t) => [
      t.name,
      async (args) => {
        const r = await run(t.name, args);
        if (!r.ok) throw Error(r.error);
        return r.result;
      },
    ])
  );
  return { tools, run, commands, shapes: SHAPE_TYPES };
}
