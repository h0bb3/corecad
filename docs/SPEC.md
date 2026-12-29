# CoreCAD v0.1

This is the implementation specification for the first version in [BRIEF.md](BRIEF.md).
It consolidates the three scratch designs and the unfinished lead specification.
The takeover brief authorizes this implementation, staged commits and pushes to the
existing repository. The existing Claude session is not part of this work.

## Architecture

One static page, plain ES modules, no build, npm or server backend. Dependencies are
loaded from jsDelivr at the versions in the brief: three 0.187.0, replicad 1.2.1,
replicad-opencascadejs 1.2.1. All dimensions are millimetres; Z is up.
The stylesheet optionally loads DM Sans and Manrope from Google Fonts for the
workspace typography, with local system-font fallbacks. No additional runtime
JavaScript library or build dependency is used.

* `core/`: vectors, canonical plane frames, tolerances, numbers and errors.
* `sketch/`: pure data operations, constraint solver, snapping and profile detection.
* `doc/`: pure immutable documents, validation, history and topology references.
* `kernel/`: OpenCascade ownership, labelled operations, feature evaluation, worker
  scheduling, meshing and export. No DOM and no sketch solving in the worker.
* `store.js`, `persist.js`: document store, autosave and file handling.
* `view/`: camera mathematics, picking and three.js rendering.
* `app.js`, `ui.js`: controls, feature dialogs and application orchestration.
* `sketch/editor.js`: canvas sketch editor, snapping and tool state machines.

The tested L0 files are installed from `.scratch/lead/wave0`. Prototypes are a source
of tested algorithms, not an obligation to reproduce their proposed file count.
Related functions may share a module. Numerical solver internals may use a private
adapter; the saved sketch format is always the L0 `points/entities/constraints` format.

## Document and history

A `.corecad` project is JSON `{format:'corecad', version:1, meta, seq, features, bodies}`.
Features have stable `fN` ids, a name, type, optional suppression and UI visibility.
Only user decisions and solved sketch coordinates are stored. Bodies, meshes,
profiles, sketch frames and build statuses are derived. Unknown fields survive edits;
unsupported feature types report an error. Malformed or newer files are refused
without replacing the open document.

Each edit replaces the document. Undo/redo retains up to 200 document states. A drag,
dimension entry or confirmed feature dialog is one step. Preview documents are
separate from committed documents. Editing an earlier feature shows the model at
that point; accepting rebuilds the remainder. History supports edit, rename,
suppress, delete and roll back. Deleting dependencies requires an explicit choice.
Feature and entity counters never reuse ids within a live document, including
after undo followed by a new edit.

Autosave uses browser storage independently of explicit file saves. Save/open and
STL/STEP downloads work on ordinary static hosting. Export uses the committed
document and visible bodies, never an unconfirmed preview.

## Parts (0.2)

A project is made of parts. This section replaces the single project-wide
history of 0.1; everything else in this document holds per part.

The file is format 2: `{format:'corecad', version:2, meta, seq, pseq, parts,
features, bodies}`. A part is `{id:'oN', name, parent, pos, rot, hidden?,
link?, group?, joint?, description?, material?}`. Every feature has `part`: a part's history is the features with its
id, in document order, built from nothing. Feature ids stay unique in the
whole project, so face labels are too. A format 1 file is read as one part
(`doc/schema.js`, `upgrade`); files are always written in format 2.

An original part can store a `material` preset id from `doc/properties.js`.
Each visible placement of its solids, including in a linked copy, uses the
same density for mass estimates. The browser supplies the default density
when the field is absent. Groups have no solids of their own.

A placement is `pos` in millimetres and `rot` in degrees about the fixed X,
then Y, then Z axis, relative to the parent. Placements are rigid and are not
part of the geometry: bodies are built and referenced in their part's own
frame, and the view, the picking, the sketch plane and the export apply the
placement (`core/mat.js`, `doc/parts.js`). Moving a part rebuilds nothing.
A sketch on an origin plane lies on that plane of its part.

A joint moves a part from its placement: `{type:'revolute'|'slider', at, axis,
value, min?, max?}`, with `at` and `axis` (of length 1) in the part's own
frame, `value` in degrees about the axis (right-handed) or millimetres along
it. The part stands at `parent · placement · motion(value)`
(`doc/parts.js`, `localOf`); `pos` and `rot` are where it stands at 0, and the
axis is fixed in both frames. `min` and `max` bound the value
(`doc/joints.js`). A joint may follow another: `follows: {part, ratio, offset}`
keeps its value at `offset + ratio · value` of that part's joint. Moving any
of the joints that follow each other moves them all (`driveJoint`), within
all their limits (`jointRange`); a joint follows one other, never round in a
ring, and a project whose values do not agree with what they follow is
refused (`validateFollows`).

A part may be pinned to another: `pin: {at, axis, on: {part, at, axis}}`, a
line of its own (in its frame) held on a line of `on.part` (in that part's
frame). The pin closes a loop of joints (from each of the two parts up to
the first part both stand under, `loopOf`); moving a joint in it moves the
others the least they can to keep the pin on its line, in steps, numerically
(Levenberg-Marquardt over the values of the joints in the loop, each set of
joints that follow each other as one, `doc/loops.js`). The values are kept
in the project; a pin that does not hold is shown, not refused.

Named numbers: `numbers: [{name, value, description?}]` at the top of the
project, `value` a number or a formula (text) of other named numbers with
`+ - * /` and brackets. A sketch dimension worked out from them has
`formula` beside its `value`; a feature has `formulas: {field: formula}`
(extrude `distance`, `distance2`; revolve `angle`, `rise`; fillet `radius`;
chamfer `distance`). The value is always what the formula gives: a file in
which they disagree, a formula that names an unknown number, or a number
worked out from itself is refused (`doc/numbers.js`, `validateNumbers`).
Changing a number works the sizes out again and solves their sketches
(`applyNumbers`); a size given a number of its own lets go of its formula
when it is committed (`dropStale`, in the store). A formula is not part of a
feature's geometry key.

`meta.description`, a part's `description` and a feature's `description` are
plain text (at most 4000 characters): what it is, what it is for and why. A
feature's is not part of its geometry key: describing it rebuilds nothing.

A sketch on an origin plane may be moved along the plane's normal:
`plane: {kind: 'base', base, offset}`, `offset` in mm the way the sketch
faces (up for XY, -y for XZ, +x for YZ; `frameOfSketch`). It may be worked
out from named numbers (`formulas: {offset}` on the sketch).

`loft` makes a solid through outlines: `{sections: [{sketch, profile}],
ruled?, operation, targets}`, two or more, each the one outline (no holes) of
a sketch of its own, of the same part, before it
(`BRepOffsetAPI_ThruSections`, smooth, or ruled: flat from one to the next).
Faces: `<loft>/side/<sketch>/<entity>`, `<loft>/start` (the first outline),
`<loft>/end` (the last). `operation` and `targets` are those of an extrusion.

`sweep` carries closed areas of a sketch along a path: `{sketch, profiles,
path, operation, targets}`, `path` the id of another sketch of the same part,
before it, whose non-construction lines and arcs make one chain (open or
closed) or which is one circle (`sketch/path.js`, `chainOf`). An open path
is followed from its end nearest the profile; the profile is carried from
where it is drawn. Each loop of the profile is swept with right corners
(`BRepOffsetAPI_MakePipeShell`), holes cut out of the outline's sweep. Faces:
`<sweep>/side/<profile entity>` and `<sweep>/along/<path entity>`, and
`<sweep>/start`, `<sweep>/end` for an open path. `operation` and `targets` are
those of an extrusion.

`mirror` mirrors every body of its part: `{plane, replace?}`, `plane` as a
sketch's (`{kind: 'base', base}` or `{kind: 'face', ref}`, in the part's own
frame). Each body is joined with its image; with `replace: true` the image
takes the body's place (keeping its id). Each face of the image is labelled
`<mirror>/image/<label>` for each label of the face it is the image of. An
image that does not touch its body is a second lump, with a warning.
Placements stay rigid: a mirror is a feature, never a placement.

Notes: `notes: [{ id: 'nN', text, author, created, modified?, status, resolved?,
target, camera?, model, replies }]` and `nseq` (the last number given) at the
top of the project (`doc/notes.js`). A note marks something of a part:
`target: { kind: 'part' | 'face' | 'edge' | 'point', part, part_name, body?,
face?, edge?, index?, local, world }`, `local` the point in the part's own
frame and `world` where it stood in space when it was made, in mm; `face` is a
reference to any face (`anyFaceRefFrom`) and `edge` to an edge
(`edgeRefFrom`), so that the note finds them again after a rebuild (`index`
is their number then). Where a note is now is worked out, never kept
(`whereNow`): the part's place now times `local`, moved onto its face
or its edge (the nearest point of it) when that has moved; `off` when a flat face
no longer reaches under it (it is then the face's nearest point); `lost` when the face or edge is
gone, `part_gone` when the part is. `author` and each reply's author are
`{ kind: 'person' | 'agent', name }`, times are ISO 8601, `status` is `open`
or `resolved` (with `resolved: { by, at }`), `camera` is the view
(`{ target, quat, dist, fov, ortho }`) and `model: { key, features, shared? }`
the version of the model it was made on (`modelVersion`: a hash of the
features' geometry keys and the parts' places). Text is at most 4000
characters; a project keeps at most 500 notes of at most 200 replies. A
project without notes has neither field, and is written as before. A note is
no part of any geometry key: adding one rebuilds nothing.

`shell` hollows a body out: `{faces, thickness}`. `faces` are references to
any face (`{body, labels, of, hint: {center, area}}`, `refs.js`,
`anyFaceRefFrom`), all on one body, at least one: those faces are opened, and
every other face gets a wall `thickness` thick on its inside; the outside
stays. The inside of a face is labelled `<shell>/inner/<label>` for each of
that face's labels; what an opened face became (the rim, in its plane) keeps
its labels and gets `<shell>/rim`. A copy of a part renames the feature ids
inside such labels too. A wall that leaves nothing to take out is an error of
the feature.

`revolve` turns closed areas of a sketch about a line of the same sketch:
`{sketch, profiles, axis, angle, rise, left_handed, flip, operation, targets}`. `axis` is the id
of a line (a construction line, or a side of the outline); the areas lie on
one side of it and may touch it. `angle` is in degrees, more than 0 and at
most 360. A turn that is not closed starts in the sketch plane and goes to
the side the sketch faces, whichever way the line was drawn; `flip` turns it
the other way. Its faces are labelled `side/<entity>` for what each line or
arc of the outline sweeps, and `start` and `end` for the flat ends of a turn
that is not closed. `operation` and `targets` are those of an extrusion.

With a `rise` (millimetres along the axis in each full turn; 0 or left out:
none) the areas move along the axis as they turn: a thread. `angle` is then
360 for each turn, up to 36000. They go along the axis the way the axis line
runs from its first point to its second (`flip`: the other way) and turn as
a right-handed screw does (`left_handed`: as a left-handed one). The outline
must be shorter along the axis than the rise when there is more than a turn,
and may touch the axis at a corner only. Its faces are labelled as those of a
turn, with `start` (in the sketch plane) and `end` always there; each line of
the outline has a face for every half turn. A file without `rise` is read as
an ordinary revolve.

Features `box`, `cylinder` and `sphere` make a solid without a sketch, with
named faces. They begin a part of their own.

`combine` is a feature of the part that is changed: `{operation: join | cut |
intersect, tools: [part ids], keep?}`. The tools are taken where they stand
relative to that part. A tool's solids are its own bodies and those of the
parts under it that were not themselves used up as tools; a linked copy stands
for what it links to. Unless `keep`, the tools are used up: out of the picture
and the export, placed under the part (so they move with it), still editable.
Parts are built in an order that puts tools first; a part that would be built
from itself is an error of the feature, not of the file.

A part with `link` has no history. It shows the solids of another part (and
of what stands under that) in its own place and changes with it. A copy of
its own duplicates the part, what stands under it and all their features with
new ids, references included.

A part with `group: true` is a group: a container. It has a name, a
placement and children, and never features (a file in which a feature names a
group is refused). It is not a new kind of node: everything that walks the
tree (placement, visibility, what a combine or a linked copy takes, export of
one part, copies) treats it as a part that happens to have no solids. What it
adds is in the page: what is made there while it is selected is made in it, it
folds away in the list, and it can be taken away again (Ungroup) with its
children left where they stand. By command a group is made empty
(`add_group`), filled and emptied with `move_part`, and deleted with
`delete_part`. Groups are not scaled:
placements stay rigid.

A part may have `color` ('#rrggbb') and `paint`: faces with a colour of their
own, each named by its body and the labels it carried when it was painted, and
found again by those labels after a rebuild (a face that was split is painted
in all its pieces). Colours are not geometry. A linked copy shows its
original's colours unless it has a colour of its own. A part without a colour
takes the colour of the nearest part it stands under that has one: that is how
a group's colour reaches what is in it.

Export writes one object for every part that shows something, where it
stands, under the part's name: 3MF (the meshes welded so that each is one
closed surface, colours as `basematerials` with `pid`/`pindex` on an object
and `pid`/`p1` on a painted triangle), GLB (binary glTF 2.0 with a named
node per part and a material per colour, in metres with Y up), STL (one mesh,
or a zip of one file for each part), STEP (exact, named, coloured).

Looking back in history is per part: `roll: {part, count}` builds the first
`count` features of that part and every other part in full.

## Sketches and constraints

A sketch contains `points`, `entities`, `constraints`, `seq` and a plane reference.
Each curve owns its points; coincidence relates endpoints. The implicit `origin`
is fixed at (0,0). Shared points in imported JSON are supported. Entity types:
point, line (`a,b`), circle (`c,r`), counter-clockwise arc (`c,a,b`). Construction
geometry participates in solving but contributes no profile.

Constraints use `{id,type,refs,...}`: coincident, pointOnLine, pointOnCircle,
horizontal, vertical, parallel, perpendicular, tangent, equal, concentric, midpoint,
fix. Dimensions: aligned/horizontal/vertical point distance, line length,
point-line distance, radius, diameter and directed angle. Dimensions drive the
geometry; reference dimensions only measure it. Angles are degrees in the file.

The solver retains the prototype's weighted union-find reduction, exact derivatives,
minimum-movement Levenberg-Marquardt, continuation and QR rank analysis. It reports
degrees of freedom, determined entities and redundant/conflicting constraints.
An unsuccessful edit leaves the prior sketch intact and identifies the reason.
Degenerate lines, circles and arcs are refused. Dragging uses a temporary handle,
small motion steps and the same equations, committing only on release.

Drawing supports chained lines, two-corner rectangles, centre/rim circles,
centre/start/end arcs and points. Nearby points/origin, horizontal/vertical directions,
midpoints and curves snap with constraints; Ctrl disables inference. Typed rectangle
width/height, line length and circle/arc radius create dimensions in the same action.
Selection, construction toggle, deleting geometry/constraints and editing dimension
labels are available. Free geometry is blue; fully determined geometry is green;
explicitly fixed geometry is purple. The sketch status shows remaining degrees of freedom.

## Profiles

Analytic line/circle intersections split curves into a planar half-edge arrangement.
Endpoints weld at the shared tolerance. Half-edges sort by tangent and curvature;
clockwise successor walks find bounded faces. Bridges and dangling edges bound no
region. Disconnected nested loops form holes. Curves remain exact lines/arcs/circles
in the result; tessellation is only for display. Containment uses analytic ray crossings.

Every region has a counter-clockwise outer loop, clockwise holes, exact signed area,
an interior point, entity-id key and orientation signature. Profile selection stores
these identifiers, with the pick position as a fallback that produces a warning if
the outline was replaced. The kernel checks face validity and area independently;
it never trusts the wire builder to catch an open or incorrectly oriented hole.

## Solids and references

Extrude supports selected regions, one side, two sides and symmetric total length;
new body, join, cut, intersect; reversed direction; through-all cuts/intersections.
Through-all is recomputed from current body bounds. Quick Hole is a planar face,
position, diameter and blind/through depth. Fillet/chamfer use picked edges and
positive radius/distance. Every feature has a live worker preview; failed previews
show the preceding valid geometry and a useful error, with confirmation disabled.

Raw OpenCascade builders carry face labels through prism, boolean and blend history:
`feature/start`, `feature/end`, `feature/side/entity`, and `feature/edge-key`.
Edges are referenced by the labels of their adjacent faces. References never silently
fall back to unrelated geometry. Splits/merges resolve by shared labels; ambiguous
faces and partially lost edge sets produce visible warnings. A face sketch uses a
canonical frame of the plane alone, so changing a plate height moves the sketch
with the top face without moving its in-plane coordinates.

A body retains the id of its creating feature and may contain several solid lumps.
Joins retain the oldest participating body; a disconnected join creates a body with
a warning. Cuts that remove an entire target and empty intersections are rejected.
Features are atomic: failure preserves preceding state, and later features still
attempt to build. Kernel allocations have explicit owners and are deleted when
cache entries expire. A bounded prefix cache avoids repeating unchanged operations.
Worker requests have sequence numbers; superseded results never replace the view.
Stop/retry can restart a stuck worker without losing the document.

## Interaction

One screen with Model and Sketch modes, a feature browser, contextual toolbar,
viewport, floating forms and status line. Every control has hover help, including
disabled controls and form fields. The model stays usable while the worker builds.
Faces and edges highlight on hover/selection. Origin planes, standard views, fit,
orbit, pan and zoom are provided. Sketch mode is orthographic with a registered
canvas overlay (CSS pixel coordinates; no extra DOM per curve). Middle drag or
Shift+right drag pans; right drag orbits in model mode and pans in sketch mode;
wheel zooms at the cursor. Autosave uses localStorage with visible quota failures;
downloaded `.corecad` files are the durable, portable copy.

Shortcuts: S sketch, L line, R rectangle, C circle, A arc, D dimension, X construction,
E extrude, H hole (H/V in sketch), F fillet, Shift+F chamfer, F6 fit, Home home view,
Ctrl+Enter finish sketch, Ctrl+Z/Y undo/redo, Ctrl+S/O save/open. Escape cancels the
innermost action and never exits a sketch. Forms also work with mouse and keyboard.

## Verification and scope

Browser tests use the existing Python/Chrome harness. Pure tests cover document
validation/history, solver invariants and profiles (including nested and intersecting
curves). Real-worker tests verify measured volumes, label survival, failures and
STL/STEP. End-to-end tests use actual mouse/key events to sketch/dimension a plate,
extrude, cut on its top face, blend edges, edit history and export. Additional flows
exercise dragging, quick holes, planes, undo and persistence. Screenshots go in
`.scratch/`; no required source or test may depend on that ignored directory.

Import. The `import` feature makes fixed geometry from
`{format: 'step' | 'stl', data: {gzip}, bytes}`. The project stores the
original STEP text or STL bytes as gzip in base64 (`src/core/pack.js`).
The size counts STEP characters or STL bytes. `STEPControl_Reader` supplies
the STEP solids. For STL the worker checks the whole mesh and builds
solids from triangular faces with shared edges. See
[KERNEL_NOTES.md](KERNEL_NOTES.md#reading-stl) for limits and winding.
Several solids are one body. Labels `face/<n>` follow the kernel's stable
face order on rebuild. The parts of another project are put in by `importParts`
(`src/doc/parts.js`): new ids for every part and feature, with every id and
face label inside them renamed, as a copy of a part is made.

A second seat. Somebody may look at the model from somewhere else than the
tab's screen and point at it: a headset on the page itself (`src/view/xr.js`,
WebXR), or another page that watches the tab through the relay (`view.html`,
`src/viewer.js`, `src/api/mirror.js`). A seat points, chooses, cuts the model
open and sees through it; it does not model. It sends the camera it looks
with and the pixel it points at; the tab picks with that camera
(`view.pick(x, y, filter, hidden, cam)`), so a hand's ray in a headset, a
finger on a phone and the mouse all mean the same face. In a headset a hand's
ray is a camera that looks along it (`rayCamera`). The numbers drawn over the
model are also kept as points and lines of space (`view.labels`), which a
headset draws as plates that face the eye and a watching page draws with its
own camera. In a headset the model's root stands in the room: a millimetre
of the model is a millimetre of the room until it is sized by hand.

Deferred: the brief's “should” tools (2D corner operations, trim, offset, a mirror
in a sketch, projected geometry, a section tool), plus imports,
patterns, and mates between parts (parts are placed by
position and rotation; joints move them about or along an axis, each alone). Revolve and measuring were deferred at first
and are done since, and so are named numbers. Arithmetic without a name
in a number field is evaluated once. Desktop mouse/keyboard
is the primary target. Any remaining limitations belong in `docs/STATUS.md`.
