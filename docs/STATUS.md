# CoreCAD status — 2026-11-26

This page begins with where the project stands, what is decided, what is
open and what comes next. [The log](#the-log) under that is how it got there,
in the order the work was done.

## Where it stands

CoreCAD is live at [corecad.vibedit.app](https://corecad.vibedit.app/)
(since 2026-12-23; before that at h0bb3.github.io/corecad):
`main` is what is published. The page is build `3d14d110e3`
(`src/version.js` names the build).

What it does:

- **Sketches** on origin planes and flat faces, with constraints and driving
  dimensions, solved by CoreCAD's own solver.
- **Named numbers**: sizes of the project with a name (a wall, a clearance),
  each a number or a formula of the others. Sketch dimensions, feature
  sizes, placements, joint limits and couplings follow when they change.
- **Solids**: extrude and revolve (new body, join, cut, intersect), fillet
  and chamfer, shell (a body hollowed out, faces opened), mirror (a half
  made whole, or a left hand from a right), sweep (a profile along a path:
  a pipe, a rail, a ring), loft (through outlines at several heights), in
  an editable history with undo and redo. A sketch on an origin plane can
  be moved along its normal. A revolve with a
  rise climbs its axis as it turns: a thread, a spring or a screw is one
  feature.
- **Parts**: each with its own history and its own place; groups; copies and
  linked copies; combine (join, cut, intersect) of parts where they stand;
  arrows and rings to move and turn them.
- **Mechanisms**: a part can have a joint, turning about an axis (a door, a
  lid, a wheel) or sliding along one (a button, a piston, a drawer) where it
  stands under its parent, the axis taken from a hole, a pin, an edge or a
  face, with limits; moved by command or dragged in the view. Joints that
  move together at a ratio (gears, a rack and its pinion, a screw), from any
  of them; loops that close (an engine's crank, rod and piston, four bars),
  a pin holding a part's free end on another.
- **Descriptions**: the project, every part and group and every feature says
  what it is, what it is for and why it is made so, as comments do in code;
  agents are told to read them first and to write them.
- **Sizes on the model**: where the mouse rests, between two clicked things,
  and the Dimensions view, where a number is clicked and typed over.
- **Looking inside**: Section cuts the model open along a plane, with the
  cuts filled in, and X-ray draws it see-through; what is inside is pointed
  at and measured like the outside. Section measures the cut and saves it
  at 1:1 as DXF or SVG. An agent uses [`inspect_section`](COMMANDS.md#looking-inside)
  and `export` with `section`.
- **Light or dark**: as the device asks, or as chosen with the button in the
  top bar (2026-12-05).
- **An example to open with** (2026-12-05): a browser that keeps no project
  opens with an engine an agent made, cut open, to look at, turn and change.
  **New** starts the person's own project, and offers the example again.
- **Import** brings in STEP solids, a closed STL mesh as a faceted solid in
  mm, or the parts of another CoreCAD project with their histories.
- **Shared folders** (live at vibedit.app since 2026-11-29): projects kept by link.
  The browser encrypts shared versions. While the tab is away, the cloud host
  sees the project and the supplied link and encrypts the version itself.
  View, edit and owner links can be revoked. The store keeps every version
  and refuses to overwrite a newer one. It also supports a bin and linked
  imports from a library that stay as their file has them until updated. **Folders**, a
  file explorer for them, with signing in so that a person's folders are
  on every device (2026-12-03).
- **Notes on the model** (2026-12-15): the person marks a part, a face, an
  edge or a point and writes on it, a speech bubble in the view and a row
  under NOTES; an agent reads them (`list_notes`: the part, what is marked,
  the point in space and in the part's frame), answers in the thread and
  resolves them (`edit_note`), so "fix what I marked" says exactly where.
  They follow their part and face when the model changes, say when what they
  marked is gone, and are kept in the project and in shared files.
- **Colours** for parts and for single faces. **Export** as 3MF (an object
  for each part), GLB for 3D viewers, STL and STEP, of everything or of one part. Project files,
  and an autosave in the browser.
- **Drawings** for the workshop: views of a part on a sheet at a scale,
  hidden edges and centre lines, sizes measured from the model that follow
  it with their tolerances, angles, sections, details, threads as ISO 6410
  draws and ISO 965 names them (M30×3.5), surface symbols, datums and
  geometric tolerances, a revision table, a title block by ISO 7200 and
  notes, on one sheet or several, at a scale that fits; as PDF to print at
  true size. **Export** also saves one sheet as SVG or DXF in paper mm.
  Made by an agent or by hand on the sheet.
- **Center of mass** shows the balance of visible solids, the plumb line
  and the support polygon. **Properties & mass** gives the coordinates.
  An agent can check the same assembly with [`center_of_mass`](COMMANDS.md#center-of-mass-and-balance).
- **Clearance** lists the visible parts closer to each other than a printing
  gap (0.2 mm unless chosen), and shows where. An agent asks with
  [`check_clearance`](COMMANDS.md#the-commands).
- **Draft** colours every surface by its draft angle against a pull direction,
  for casting, injection moulding and vacuum forming. An agent asks with
  [`check_draft`](COMMANDS.md#draft-angles-for-a-mould).
- **Holes** lists the cylindrical holes of the visible parts with diameter,
  depth, axis and position, and the metric screw each is near, as a table and
  as CSV. An agent asks with [`inspect_holes`](COMMANDS.md#the-holes-of-a-part).
- **Parts list / BOM** under **Export** gives the visible parts, local
  dimensions, colours, volume, area and mass. Each material has a subtotal.
  The list is available as CSV and through [`get_bom`](COMMANDS.md#parts-list-and-materials).
- **Best orientation** under **Overhangs** ranks the six ways to lay the model
  on a printer's plate by overhang, contact with the plate and height. An agent
  asks with [`recommend_orientation`](COMMANDS.md#the-best-way-to-lay-a-print).
- **For an agent**: 80 commands behind `window.corecad.run`, 88 where the page has a store
  (the public page has, since 2026-11-29) ([COMMANDS.md](COMMANDS.md)), and the same list over MCP through a relay
  ([bridge/README.md](../bridge/README.md)): 89 tools with the relay's own.
  "This", "selected" and "pointed" mean what the person has clicked or rests
  the mouse on, and `get_selection` says how they are looking at the model.
  While an agent is at work the page says so: a frame round the view, a line
  with what it does, the Connect button. An empty project opens on the
  connection (since 2026-12-03): CoreCAD works best with an agent.
- **In a headset, and on another device**: the Headset button shows the
  model in the room at its real size (WebXR); a headset or a phone that scans
  the QR code of the Connect dialog watches the tab's model live and points
  at it. In the headset the switches of the view's bar stand on a plate
  under the model, and joints are moved by their handles there (since
  2026-12-05; no headset has seen that yet). The owner has tried the rest
  in the headset: see below. Since the
  headset's system was updated (2026-11-29) the watching page reads the QR
  code there itself, by the owner's word.
- A tab notices a newer published build and reloads into it (the **Update**
  button, `reload_app`).

Verified on this build, 2026-11-26:

- `python tools/run_tests.py`: 252 tests in 35 pages (2026-12-15); the kernel pages run
  the real OpenCascade worker.
- The end-to-end scripts in headless Chrome, all passing: `tools/e2e.py`,
  `e2e_more.py`, `e2e_parts.py` and `e2e_export.py` (real mouse and key
  events), `e2e_api.py` (every command with expected volumes; the list of
  commands is asserted exactly), `e2e_bridge.py` (MCP over HTTP through a
  local relay into the page) and `e2e_view.py` (a tab and a page that watches
  it, through a local relay), `e2e_notes.py` (notes by hand at 1440 and 390 px,
  by the agent, and in a shared folder). `npm test` in `bridge/`: 12 tests of the relay.
- On the public site: `e2e_api.py` against the published page, and
  `e2e_bridge.py --live` through the public relay. The relay there is 0.3.0
  since 2026-11-29 (0.2.0 from 2026-11-26): a tab on the public page and a page that watches it,
  through it (the QR code is drawn, the same triangles arrive, a click there
  is the selection here, a cut made there is the cut here, the tab going
  away is said). In the first minutes
  after this build was published the live bridge check failed twice at the
  same place (a `get_state` soon after `reload_app`: "The CoreCAD tab
  disconnected before it answered"), and passed three times after that with
  nothing changed. Why is not known; it has not been seen with the local
  relay.

Used for a real thing (the owner, 2026-11-26): a wall-mounted tablet holder
with dovetails was designed in CoreCAD in three variations and printed, and
it works quite well. So the whole way from the commands to a printed part
that does its job has been gone once. The project files are not in this
repository, and which export format and which slicer were used is not
written down here.

**Firefox and WebKit (2026-12-30).** Playwright 1.66.1 on Linux, Firefox
162.0.1 and WebKit 27.2, at 390 × 844 with touch and 1440 × 900 with a
mouse, passed the [browser smoke test](#firefox-and-webkit-2026-12-30).
This covers the public page and its MCP relay. Neither browser offered an
immersive WebXR session.

Not verified:

- **By hand, feature by feature.** What the owner has reported from use is
  the holder above and what is in the log (turning parts, which led to the
  rings; a 3MF opened in Bambu Studio). There is no report from use yet of
  Section, X-ray or the signs of an agent at work: they rest on the scripts.
- **A headset, in detail.** No test here has a headset: a headless Chrome
  has no WebXR, and `src/view/xr.js` runs in the tests against stand-ins for
  the session, the poses and the buttons; since 2026-12-05 the whole page
  does too (`test/headset-standin.js`, `tools/e2e_headset.py`), drawn with
  one eye to its own canvas. The owner tried it in a Quest 3 on
  2026-11-26 and reported: "the controls work I think". It was the Headset
  button on the page itself, with a box made there: so the kernel runs in
  the Quest's browser, for a box at least. What of it was tried (holding,
  sizing, pointing, the cut, see-through, the numbers) is not written down;
  nor how fast it is or whether the cut surfaces are filled there.
  The watching page was tried the same evening with a real model from the
  owner's tab (the address was sent to the headset over USB: this Quest has
  no QR scanner). Three screenshots from the headset show it: the room is
  seen round the model, the model stands upright on a table in front of the
  person, with its edges and its painted faces, and an edge under the hand's
  ray is lit with the ray's dot on it. Not seen in them: a number on the
  model, a cut, see-through, or how big the model stood against its real
  size. The ray is thin and hard to see. How big the model stands
  ("1 : 4") is on the plate under it since 2026-12-05.
- **A printed thread.** Bolt and nut come out of the kernel as valid solids
  with the volumes they must have. Whether a thread made this way screws
  together when printed, and with what clearance, nobody has tried.
- **A slicer, in detail.** Bambu Studio opened a 3MF from CoreCAD with the
  message "The 3mf file has invalid config, load geometry data only"; the
  geometry was right. What causes the message was not found, and whether the
  parts arrive as separate named objects with their colours is not
  confirmed.
- **Claude's own connector.** The relay has been used by the test clients
  and by an agent of the owner's. Adding it in Claude as a custom connector
  has not been reported.
- **Safari on an iPhone.** Playwright WebKit runs a different browser shell.
  The iOS keyboard, Files picker, downloads and memory limits need a real device.

## Decided

- **One way to do each thing; primitives, not conveniences** (the owner,
  2026-11-25). How the rule is applied is in
  [COMMANDS.md](COMMANDS.md#one-way-to-do-each-thing). Before a command or an
  argument is added: if what is there can already do it, it is not added.
- **The shapes of a sketch stay** (`rectangle`, `circle` and `polyline`
  beside `line`): saving calls is worth something too, and a rectangle and a
  circle bring the dimensions a person changes them by (the owner,
  2026-11-25). This settles the shapes that are there. It does not open the
  door to new shortcuts: ask first.
- **An agent is the main user; a person inspects and directs.** A new
  operation needs a command, a row in the history and readable numbers on
  the model. A dialog and a toolbar button are not required (revolve has
  neither).
- **Groups are not scaled.** Placements are rigid everywhere.
- **Nothing to install for a user.** The bridge is a hosted relay, not a
  helper program on the user's machine.
- **A static site with no build step**, tested in a real browser.

## Open, for the owner

1. **The page's own shortcuts.** Box, Cylinder, Sphere, Hole, Ungroup, the
   symmetric tick of the extrude dialog and making things inside the selected
   group are still in the page for a person, and the document still has the
   features `box`, `cylinder`, `sphere` and `hole`. Take them out as well, or
   leave them?
2. **Bambu Studio.** Do the parts of a 3MF arrive as separate objects, named
   and coloured? A file that shows the message above would help to find its
   cause.
3. **Sizes where the mouse rests** are on from the start (Measure turns them
   off). They cost nothing to see, but they appear every time the mouse
   stops. Right as the default?
4. **In the Dimensions view a number takes the click**, not the model under
   it. Right, or should the model win unless the number is hit exactly?
5. **The Dimensions view shows the selected part** (and its tools), not
   everything at once. Right?
6. **The rings turn about the parent's axes.** Is a way to turn about the
   part's own axes wanted?
7. **A client is not told when the list of tools changes**: it reconnects to
   read it again. Telling it needs a new version of the relay on its host.
   Worth doing?

## Next

Operations that the others cannot make up: **shell**, **mirror**,
**sweep** and **loft**, all done 2026-11-29 in the owner's order (the log,
"Shell", "Mirror", "Sweep", "Loft"). STL import was added on 2026-12-28.
Undo agent followed on 2026-12-29. One idea from 2026-11-26 remains open,
a sketch that refers to the body it sits on.

Each of the four was tried in a spike page of its own first
(`test/spike-shell.test.html`, `spike-mirror`, `spike-sweep`, `spike-loft`)
and what the kernel did is in [KERNEL_NOTES.md](KERNEL_NOTES.md); a new
operation is best begun the same way.

Also raised on 2026-11-26, when the owner asked what is missing. None of it
is decided or ordered, and it was reasoned from the command list and from a
description of the tablet holder, not from the holder's files:

- **Numbers with a name, shared between sketches, with arithmetic**: done
  2026-11-29 (the log, "Named numbers"). Placements and joints followed
  on 2026-12-29.
- **Import** of STL was added on 2026-12-28 (see "STL as a solid" below).
  STEP and CoreCAD projects have been imported since 2026-11-27.
- **A sketch that refers to the body it sits on.** A hole "5 mm from the
  edge" is a number from the origin, and stays where it is when the plate
  grows.
- **An agent's work as one thing** was added on 2026-12-29 (see “Undo agent” below).
- **A thread** was on this list and is done: `revolve` with a `rise`
  (the log, "A thread is one feature").

What a new operation touches (revolve, commit `65a526a`, is the pattern):

- `src/kernel/shapes.js` (the solid, with a label on every face) and
  `src/kernel/features.js` (building the feature in a history).
- `src/doc/model.js`, `src/doc/features.js`, `src/types.js` (the feature, its
  defaults and what makes it valid).
- `src/api/commands.js` (the command and its schema, what `edit_feature` may
  change, its numbers in `get_state`), `src/api/bridge.js` (the instructions
  an MCP client reads).
- `src/api/dimensions.js` (its numbers on the model) and `src/app.js` (its
  row in the history).
- Tests: a `test/kernel-<name>.test.html` with exact volumes, and
  `tools/e2e_api.py`, whose `COMMANDS` list must name the new command.
- `docs/COMMANDS.md`, `docs/SPEC.md`, `docs/KERNEL_NOTES.md`, this page.
- `python tools/stamp.py`, then every test (see Development in the README).

## The log

Each section from here on was written when its work was done and is left as
it was. Counts of commands and of tests are those of that day, and some
commands that are named no longer exist: `add_box`, `add_cylinder`,
`add_sphere`, `hole`, `ungroup`, `list_dimensions`, `list_commands` and
`run_command`. The present is the top of this page and
[COMMANDS.md](COMMANDS.md).

## v0.1

The takeover implementation is complete. The required first-version workflow is
implemented in the existing static site: constrained sketches on origin planes
and planar faces; dimensions and dragging; closed profiles with holes; new/join/
cut/intersect extrusions; quick holes; fillets and chamfers; editable history,
suppression/deletion/rename/rollback; undo/redo; project files, autosave and STL/STEP.
Plane redefinition and body visibility are included. Controls have hover help.

The specification is in `docs/SPEC.md`. Tested foundations and prototype algorithms
were promoted into `src/`; runtime and tests have no dependency on `.scratch/`.
Work was committed and pushed in stages to the existing `main` branch. The existing
Claude/psmux session was not touched. No repositories or releases were created.
The live site is [h0bb3.github.io/corecad](https://h0bb3.github.io/corecad/).
The verified application revision is `5afb7b3`.

## Verification

- `python tools/run_tests.py`: **57 tests passed**, including the real OpenCascade
  worker, all constraint derivatives and solve/drag cases, randomized analytic
  profile arrangements, document validation, safe rendering of imported names and undo id watermarks.
- `python tools/e2e.py`: passed using actual mouse/key events. A fully constrained
  60 × 40 plate is extruded 10 mm, cut by an 8 mm face circle, and given four
  R4 vertical fillets. Expected volume: 23,360 mm³. Changing upstream height to
  20 mm preserves references and gives 46,720 mm³. Undo/redo, exports and autosave
  reload also pass.
- `python tools/e2e_more.py`: passed. Covers XZ sketches, constrained dragging,
  redundant-constraint rejection, fixed arcs/points, typed sizes, dimension and
  history double-click editing, blind holes, chamfers, lost references, invalid
  preview cancellation, actual project download/reopen, YZ plane redefinition,
  body visibility, rollback and hover-help coverage.
- Kernel tests also check joins, intersections, nested and arc profiles, symmetric
  and two-sided extents, atomic failures, binary STL/STEP output, superseded requests,
  Stop/Retry recovery and ownership bounds after 125 parameter edits.
- Screenshots were visually reviewed. The original v0.1 checks used desktop
  Chrome on Windows. See the later [Firefox and WebKit checks](#firefox-and-webkit-2026-12-30).
  Very large models remain unverified.
- The deployed JavaScript was checked against the local source, and the primary
  end-to-end workflow passed again against the public GitHub Pages URL.

## Remaining limits

This is a small desktop modeller. Topological references use feature labels and
geometric hints; major topology changes can still lose a reference and are reported
in history. Sketches can be moved to another plane; edge selections can be re-picked.
Kernel operation failures keep the prior valid solid. Stop restarts the worker and
skips the stopped operation until its parameters change or Retry is used.

CDN access is needed for the geometry/view libraries. Autosave is one committed
project in localStorage, subject to browser quota and clearing; Save downloads the
portable copy. Number expressions are evaluated once, not retained as named formulas.

Deferred as specified: 2D fillet/chamfer, trim, offset, mirror, extra constraints,
named parameters, projected geometry, dedicated measurement/section tools, imports,
revolve, sweep, loft, shell, patterns and assemblies. No required work is blocked.

## After v0.1: commands for scripts and agents (2026-11-25)

`window.corecad.run(name, args)` exposes 25 commands (`docs/COMMANDS.md`):
reading the model, making and editing sketches from shapes, extrude, hole,
fillet, chamfer, editing and deleting features, undo/redo, export and a
screenshot. They go through the same store as the controls; solid features
are previewed before they are committed, so a refused command leaves the
document unchanged. `corecad.tools` describes each command with a JSON Schema,
ready to be exposed by an MCP server, which does not exist yet.

Verification: `test/api-shapes.test.html` (16 tests of the pure shape,
selection and bridge helpers; 73 tests in all) and `python tools/e2e_api.py`, which runs
every command against the real kernel with expected volumes (plate 24,000;
through hole 23,497.35; four R4 fillets 23,360; width 60 to 80 gives 31,360
with references kept), refused commands, an open dialog blocking changes,
exports, a screenshot and a project round trip. `tools/e2e.py` and
`tools/e2e_more.py` still pass unchanged.

Limits: commands are reached from inside the page only. Sketch shapes are
rectangle, circle, line, polyline, arc and point; lines, polylines and arcs
are pinned with `fix` rather than dimensioned. Edges are chosen within one
body per command.

## The MCP bridge (2026-11-25)

`bridge/relay.js` relays MCP tool calls between an MCP client and a CoreCAD tab
that named the same code; `src/api/bridge.js` and the Connect dialog are the
tab's end. Verified locally: `npm test` in `bridge/` (9 tests with the MCP
SDK's own client) and `python tools/e2e_bridge.py` (the Connect dialog, then
MCP over HTTP through the relay into the real page and kernel: a plate with a
hole and four fillets at 23,360 mm3, refusals, a screenshot as a picture,
disconnect, new address, reload). The same chain also passed through the relay
as mounted in the vibedit server, run locally.

The relay was deployed at vibedit.app/CoreCAD on 2026-11-25 and the Connect
button is shown to everyone. `python tools/e2e_bridge.py --live` runs the same
chain against the public page and the public relay, through Cloudflare, and
passed that day.

Not yet verified: Claude's own connector. Only the MCP SDK's client and the
test's hand-written one have spoken to it. One thing seen on the way:
Cloudflare refused requests with Python's default user agent (error 1010), so
if a client cannot reach `/CoreCAD/mcp`, the zone's bot rules are the first
place to look.

## 0.2: parts (2026-11-25)

A project is now made of parts. Each part has its own feature history and its
own place, may stand under another part, and can be copied or linked.

- **Per-part history.** The browser lists the parts as a tree with each
  part's features under it. A sketch goes into the selected part (or the part
  of the face it is drawn on); Roll here looks back in one part only.
- **Placing.** Move (M, or double-click a part): drag one of three arrows in
  1 mm steps, type position and rotation, turn a quarter on the spot, choose a
  parent. Dragging a part onto another in the list puts it under that.
  Placements are not geometry: moving rebuilds nothing unless a combine
  depends on it.
- **Copies.** Copy makes a part with its own history; Linked copy shows the
  original in another place and follows it; Unlink makes a link independent.
- **Primitives.** Box, Cylinder and Sphere start a part without a sketch.
- **Combine.** Join, cut or intersect a part with other parts where they
  stand. The others become tools under it and stay editable.
- Files are format 2; format 1 files and autosaves open as one part.
- The command set has ten more commands (35 in all): `add_box`,
  `add_cylinder`, `add_sphere`, `add_part`, `combine`, `move_part`,
  `copy_part`, `edit_part`, `unlink_part`, `delete_part`. Faces, edges and
  boxes are reported where the part stands.

Verification, all run on this state:

- `python tools/run_tests.py`: 92 tests passed. New: `test/parts.test.html`
  (11: placements, format upgrade, hierarchy, copies, what is shown) and
  `test/kernel-parts.test.html` (8, real kernel: primitive volumes and face
  names, a cut by a placed and turned tool with a chamfer on the hole it
  made, join and intersect, linked and grouped tools, cycles, looking back
  per part, STL bounds of placed, linked and hidden parts).
- `python tools/e2e_parts.py`: passed, with real mouse and key events: box
  and cylinder, combine, dragging a move arrow, typed placement, quarter
  turn, copy and linked copy, a face sketch on a moved part, a new part,
  hide, delete with dependents, drag and drop in the list, a turned part
  (view, picking and sketch plane agree), reload, opening a format 1 file.
- `python tools/e2e_api.py`: passed, including the new commands with
  expected volumes and boxes in space.
- `tools/e2e.py`, `tools/e2e_more.py` and `tools/e2e_bridge.py` pass (the
  second with body visibility replaced by part visibility; the third with
  the tool count taken from the page). The first two now begin with a new
  project instead of assuming an empty browser.
- On the public site, after the deploy of `4736b29`: `tools/e2e_parts.py`
  and `tools/e2e.py` passed against <https://h0bb3.github.io/corecad/>, and
  `tools/e2e_bridge.py --live` passed through the relay at vibedit.app with
  the 36 tools.

Limits of this version:

- Parts are placed by numbers and arrows. There are no joints, mates or
  snapping of one part to another's faces.
- The move arrows translate; rotation is typed or by quarter turns.
- A linked copy is the whole original: it cannot have features of its own.
- Sketches do not show or snap to other parts' geometry.
- A combine that has nothing to cut is kept with a warning, and its tools
  are still hidden; a tool that is used by two combines is hidden by both.
- Primitives always start a part; to add one to an existing part, combine it.
- Not tried by a person yet: everything above was driven by scripts.

## Pointing: "this" for an agent (2026-11-25)

So that someone can say "a hole on this face" to Claude: the page tracks what
is selected (clicked faces and edges, the part, the feature) and what the
mouse last rested on, and the commands take the words `"this"`, `"selected"`
and `"pointed"` for a face, edges, a part, a feature or a sketch
(`docs/COMMANDS.md`). A hole on a face that was chosen this way goes where it
was clicked. `get_selection` (command 36) reports it all, with the features
that made each face. While an MCP client is connected, a ring marks where the
mouse last rested.

Verification: `python tools/e2e_api.py` clicks and rests the real mouse on
faces, edges and a linked copy and checks what the commands then do (a hole at
the clicked point, a hole after pointing, the same again after a rebuild
without moving the mouse, the clicked hole made wider through
`edit_feature id: "this"`, two clicked edges filleted, a clicked part moved,
refusals when nothing is chosen). `python tools/e2e_bridge.py` does the first
of these over MCP through the relay.

Limits: only faces and edges of solids are pointed at, not sketch geometry or
empty space. Resting takes a third of a second; a mouse that is moved away
quickly keeps the earlier thing. Nothing tells the agent when the selection
changes: it asks. Not tried with Claude itself.

## Measurements and dimensions on the model (2026-11-25)

A first proposal for seeing sizes quickly; it is there to be discussed.

- **Where the mouse rests**: the sizes of the face or edge are drawn on it,
  each number along the side it is the length of: on a flat face one along
  its longer side and one along its shorter (of each pair of sides the one
  nearer to the eye); on a hole or a boss the diameter across the rim and the
  length along the wall; on a fillet its radius and its length; on an edge
  its length. The Measure button in the view bar turns it off. A clicked
  thing shows the same and keeps it.
- **Between two**: click one thing and Shift-click another. A line with the
  value is drawn between them and the note under the view bar gives the
  distance, what it is (between centres, between parallel faces, hole axis to
  face) and the differences along X, Y and Z. Faces that are not parallel
  give their angle. Three or more give the total length and area.
- **Dimensions (D)**: the numbers that drive the selected part are drawn
  where they are: sketch dimensions in their planes, extrusion distances,
  hole diameters and depths, fillet radii, box and cylinder sizes; and in
  grey the overall size along X, Y and Z. Click a number, type, Enter: it
  goes through the command set, so a value that cannot be built is refused
  and nothing changes. Labels that would overlap are moved apart. Each number
  has the line it is the length of (an extrusion's runs up an edge it made,
  from a corner of its outline); with the mouse on a number its line is
  drawn heavier and it says what it is (`extrusion distance · Extrude1`).
- With Dimensions off, a feature clicked in the history shows its own
  numbers the same way (an extrusion with those of its sketch). A feature
  that was just made does not: its numbers would lie over what is clicked
  next.
- For an agent: `measure`, `list_dimensions`, sizes in `get_selection`, the
  clicked number as `"this"`, and `screenshot { dimensions: true }` (38
  commands now).
- The kernel reports the axis and radius of cylindrical faces (and whether
  one is a hole or a boss), the centre and radius of spheres, and the circle
  of arcs as well as of full circles.

Verification: `test/measure.test.html` (7 tests on a model built by the real
kernel: sizes of flat and round faces, edges, where each number lies, thirteen
cases of what lies between two, placed parts); `python tools/e2e_api.py` (measure by
description; the label where the mouse rests; two clicked holes 30 mm apart
for the person and for the agent; `list_dimensions` and changing one through
its command; in the Dimensions view clicking a number and typing, a refused
value, the clicked number as "this"). 99 page tests in all.

Limits: points cannot be picked, only faces and edges, so a distance is
between those (round ones by their axis). Dimension labels are placed by
simple rules and can still crowd on a busy part. The numbers of a sketch are
drawn in the sketch's plane, which may be under the solid. Overall sizes
follow the axes of space, not of a turned part. Not tried by a person yet.

## Objects in the slicer, and colours (2026-11-25)

An exported STL arrived in Bambu Studio as one object, because an STL file is
one mesh: it has no objects in it. Three changes:

- **3MF export.** Every part that is to be seen is an object of its own, with
  the part's name, where it stands. Meshes are welded into closed surfaces.
  This is the format to print from.
- **STL.** With several parts the Export dialog gives a .zip with one STL for
  each part, named after it; one part is a plain .stl as before. The command
  keeps one mesh unless `per_part` is asked for.
- **Colours.** A part can have a colour and single faces a colour of their
  own: the Colour tool (swatches, any colour, none), the dot beside a part in
  the list, and `set_color`. They are shown in the view, kept in the project,
  and written to 3MF (the object's colour, and painted triangles) and to STEP
  (per part).

Verification: `test/export.test.html` (5 tests: the zip writer against a known
checksum; welding and the closed-surface check; colours in the document; a 3MF
from the real kernel read back, with names, colours, closed meshes, volumes,
boxes and the painted triangles of a plate and of its linked copy; STL for
each part; STEP names and the colour that was chosen). `python
tools/e2e_export.py`: colours by mouse and by command, then the exported files
read with Python's own zip and XML readers (checksums, three named and
coloured objects, each closed, right volumes and places, painted triangles),
the STL zip, STEP, the Export dialog, a reload. 104 page tests in all.

**Not verified: any slicer.** None is installed on the machine this was built
on. How Bambu Studio reads a 3MF that is not its own was taken from its source
(`bbs_3mf.cpp`: object names, one object for each build item, `basematerials`
colours on objects and triangles); recent versions ask "Standard 3MF Import
color" when such a file is opened. Whether an older version shows the colours
is not known; the objects and their names do not depend on it.

Limits: colours are plain, one for a part or a face; no textures, no
transparency. A part with several bodies is one object. In STEP only the
part's colour is written, not painted faces. The kernel writes STEP colours
after converting them, so the conversion is undone first; a colour comes back
within about 1/255 of what was chosen.

**One part alone.** The selected part can be exported by itself, with what
stands under it: its own Export button under the list, a tick in the Export
dialog, or `export { part }`. The file is named after the project and the
part. A part that shows nothing (empty, hidden, or used up as a tool) is
refused with that reason. Verified in `test/export.test.html` (6 tests now)
and `tools/e2e_export.py`.

## Turning a part: rings (2026-11-25)

The Move panel had three fields for the angles about X, Y and Z. Those are
applied one after another, so with the middle one at 90° the first and the
last turn about the same line (gimbal lock): X and Z did the same thing.

- The gizmo now has three **rings** besides the arrows. Dragging a ring turns
  the part about that axis of its parent, round the middle of the part, from
  where it stood when the ring was taken hold of. Steps of 15°; Shift single
  degrees; Ctrl freely. A ring that is seen squarely is followed round with
  the mouse; one seen edge-on is dragged along. The angle is shown while
  dragging.
- The panel has **Turn by** an angle **about X / Y / Z** (the same turn, by a
  typed amount; negative turns back) and **Upright** (no turn at all, the
  middle staying where it is). The three angle fields are gone; how the part
  is turned is shown as text.
- The placement is still stored as three angles: any way a part can stand can
  be written so. It was only editing them one by one that was the trouble.

Verification: `python tools/e2e_parts.py` drags the Z ring with the mouse (45°
in steps, 5° not yet a step, a degree at a time with Shift), a ring seen
edge-on from above, Upright, and checks that at a quarter turn about Y a turn
about X and a turn about Z are two different turns, each the one asked for.

Limits: the rings turn about the parent's axes (the axes of space for a part
that stands on its own), not about the part's own axes once it is turned.

## Groups (2026-11-25)

Asked for: something in the tree that only organises, a container that can be
moved and turned, so that not everything has to be a part with a shape.

- A **group** is a part marked `group: true`: a name, a place, children, and
  never a history. The toolbar has **Group**; `add_group` is the command.
- Parts go into it by dragging them onto it in the list, by `add_group` with
  `parts` (they stay where they are in space; the group takes the place of
  the first of them in the list), or by being made while the group, or a
  part in it, is selected: Box, Cylinder, Sphere, Part, and a sketch on an
  origin plane, which then lies on that plane of the group.
- What a group does to what is in it: Move (arrows and rings round the middle
  of everything in it), hide and show, Copy (a group with copies), Linked
  copy, Export of it alone, and colour (the colour of the parts in it that
  have none of their own). It folds away in the list and says how many parts
  it holds. Combine takes a group as a tool (everything in it) but never as
  the part that is changed.
- **Ungroup** takes the group away and leaves its parts where they are. It is
  refused while a linked copy or a combine uses the group as a whole.
- Not done, on purpose: scaling a group. Placements are rigid everywhere, and
  a scaled group would make every measure in it mean two things.

Verification: `test/parts.test.html` (the model: grouping keeps places, no
features on a group, the colour rules, ungroup, groups in groups, copies);
`tools/e2e_parts.py` with the mouse (the toolbar button, dragging parts in,
folding, moving, a box and a sketch made in it, colour, hide, copy, Ungroup,
undo); `tools/e2e_api.py` (`add_group`, `ungroup`, new parts in the current
group, a group as a combine tool, refusals); `tools/e2e_export.py` (a group
exported as its parts, with its colour where they have none).

Limits: a group is selected in the list, not in the view (a click in the view
selects the part that was hit). Parts cannot be reordered in the list by
dragging, only put under one another.

Also fixed here: after Copy, the arrows and rings stood at the copy's origin
until the kernel had built it and then jumped to its middle, so a quick press
could take hold of the wrong arrow. Until the copy is built the gizmo uses the
shape of the original. `tools/e2e_parts.py` checks that it does not move.

## Updates, and tools a client does not see (2026-11-25)

Reported: after the group commands were published, an agent connected through
the bridge did not see them.

What was checked: a fresh tab and a fresh client see every tool
(`python tools/e2e_bridge.py --live`). So the list was an old one, and there
are two places it can be old: the tab (it runs the files it loaded and names
the commands of that version) and the client (it keeps the list of tools it
read when it connected).

- `src/version.js`, written by `tools/stamp.py`, names the build and lists
  its files. `tools/run_tests.py` fails when it is not current.
- The page compares its build with the published one (four seconds after
  loading, every three minutes while visible, when the tab is shown again,
  and when `get_state` is asked, at most once a minute). A newer one shows an
  **Update** button and `app.update_available` in `get_state`.
- **Update** and the command `reload_app` fetch every file of the published
  version past the browser's cache and then reload. The project comes back
  from the browser's save; the bridge connects again under the same address.
  Both are refused while a sketch or a dialog is open.
- `list_commands` and `run_command` reach every command of the tab from a
  client whose list of tools is older.

Verification: `test/update.test.html`; `tools/e2e_api.py` (a newer build
seen, the button, the refusal, the reload by command and by button, the
project the same after it); `tools/e2e_bridge.py` (`reload_app` over MCP: the
tab is back under the same address, `tools/list` complete).

Not done: the relay telling a client that the list changed. It answers each
request on its own and holds no connection to the client; announcing a change
needs a stream that stays open (and a client that listens to it), and a new
version of the relay on its host.

Limits: a tab that loaded a mix of old and new files whose `version.js` is the
new one does not know it is mixed; `reload_app` and **Update** still fix it,
because they fetch everything.

## One way to do each thing (2026-11-25)

A rule for the command set, from its owner: there is only one way to do a
thing; an agent is given primitives, not conveniences.

- Removed the same day they were added: `list_commands` and `run_command`.
  They were a second way to list and to call every command. A client whose
  list of tools is old reads it again (reconnect the server); `reload_app`
  and `get_state` under `app` stay, as the only way to see and to load a
  newer CoreCAD from a command.
- The older overlaps were listed here for a decision. The decision was to
  take out everything that can go: see "The command set, cut down" below.

## Revolve (2026-11-25)

The first of the operations that the others cannot make up: closed areas of
a sketch turned about a line of that sketch.

- Kernel: `revolved` in `src/kernel/shapes.js`; feature `revolve` (see
  `docs/SPEC.md`). One way to say each thing: the axis is a line of the
  sketch, by its id; the angle is positive and at most 360; `flip` is the
  only way to turn the other way; a name is given with `edit_feature`.
- Command: `revolve`; `edit_feature` changes angle, axis, operation, flip;
  `get_state` shows it.
- Page: a row in the history; its angle on the model (click it and type). No
  dialog and no toolbar button: it is made by command.

Verification: `test/kernel-revolve.test.html` (a ring with exact volume and a
named face for each line; a quarter and a half turn, to the side the sketch
faces and the other way, whichever way the axis was drawn; a ball from a half
disc on its axis; a groove cut and a collar joined on a cylinder; a profile
across the axis, a lost axis and bad angles refused); `tools/e2e_api.py` (the
command, its refusals, the angle typed over on the model).

Limits: the axis is a straight line of the same sketch (not an edge of a
body, not an axis of the part). Cones and tori that a revolve makes are
measured as plain faces: `measure` does not give their radii.

Next of the same kind, not started: shell, mirror, sweep, loft.

## The command set, cut down (2026-11-25)

The owner's answer to the list of overlaps: trim everything that can go.
43 commands became 37, and what is left takes fewer arguments. The rule, as
it is now written at the top of `src/api/commands.js` and in
`docs/COMMANDS.md`: a command does one thing, and nothing that another
command does is also an argument of it; making something takes only what the
thing cannot be without.

Commands taken out, and what does their work:

- `add_box`, `add_cylinder`, `add_sphere`: `add_part`, `add_sketch`,
  `add_to_sketch`, then `extrude` or `revolve`.
- `hole`: a circle in a sketch on the face, `extrude` as a cut.
- `ungroup`: `move_part` with a parent for each part, then `delete_part`.
- `list_dimensions`: `get_state` has the numbers of the features,
  `get_sketch` those of a sketch.

Arguments taken out:

- `name` wherever something is made (`extrude`, `fillet`, `chamfer`,
  `combine`, `add_sketch`, `add_part`, `add_group`, `copy_part`): a name is
  given with `edit_part` or `edit_feature`. (`new_document` keeps its name:
  nothing else names a project.)
- `position`, `rotation`, `parent` of `add_part`, `add_group`, `copy_part`,
  and `by`: a part is placed with `move_part`. A new part or group stands at
  the origin under nothing, whatever is selected in the page; a copy stands
  where its original stands.
- `by` and `turn` of `move_part`: it takes `position`, `rotation`, `parent`.
- `parts` of `add_group`: `move_part` with a parent.
- `shapes` of `add_sketch`, and its `part: "new"`: `add_sketch` makes an
  empty sketch in a part that is there; `add_to_sketch` fills it; `add_part`
  makes a part. A first part is no longer made by the way.
- `symmetric` of `extrude` and `edit_feature`, and a negative `distance`:
  `distance2` is the other way (0 for none), `flip` reverses.
- `view` and `fit` of `screenshot`: `set_view` (whose `view` may now be left
  out, to fit only).
- The format `corecad` of `export`: `get_document`.
- `selection` in what `get_state` answers, and `between` in what
  `get_selection` answers: `get_selection` and `measure`.

What was left, and why:

- The page. Box, Cylinder, Sphere, Hole, Ungroup, the symmetric tick of the
  extrude dialog and making things inside the selected group are a person's
  tools, and the document still has the features `box`, `cylinder`, `sphere`
  and `hole`: files that have them open as before, and `edit_feature`
  changes them (test: a box and a hole made in the page, changed by
  command).
- Ways of saying which thing is meant: a part by id or by name, a face by
  side, index or "this", edges by index or by description, regions as
  "outer", "all", indices or points. They are how something is pointed at,
  not ways of doing something.
- The shapes of `add_to_sketch`: `rectangle` and `polyline` are made of
  lines, and a `line` is a polyline of two points. A rectangle and a circle
  come with the dimensions a person changes them by, which lines would need
  about eight more commands for. Decided the same day: they stay, because
  saving calls is worth something too.
- `add_dimension` keeps `value` (it is what the dimension is), and
  `list_edges` its `edges` (what a description means, before it is used).

A note for a client that still holds the older list of tools: the relay
answers for a tool it was not told of (`CoreCAD has no tool "add_box"`)
before the tab is asked, so a sentence in the tab about what replaced a
command would not reach it; none is kept. The client reads the list again
when the server is reconnected in it.

Verification: `tools/e2e_api.py` was rewritten for the smaller set (the list
of commands is asserted exactly, and that only `new_document`,
`edit_feature` and `edit_part` take a name, only `move_part` a position,
only `add_to_sketch` shapes); `tools/e2e_export.py` and `tools/e2e_bridge.py`
build their models from the primitives.

## Looking inside: Section and X-ray (2026-11-26)

Asked for: a way to inspect the inside of a model that is complicated
inside, an X-ray or a cross section along the axis planes; to mark and
measure things there; and for an agent to know what the owner is looking at.

- **Section** (view bar). The model is cut open along a plane square to an
  axis: XY, XZ or YZ, at a place along that axis. What lies beyond the plane
  is not drawn; the cut through each solid is filled in with the part's
  colour, darker, and outlined. Turned on, it takes the upright plane across
  the view and takes away the half nearer the eye. A bar under the view bar
  has the plane, a slider over the reach of the model, the number, Flip and
  Whole; an arrow on the cut drags it in steps of 1 mm (Shift: 0.1 mm).
- **X-ray** (view bar). The solids are drawn see-through with every edge
  showing, and every edge can then be clicked.
- **Measuring inside.** Pointing is exact about what is drawn: a ray is cut
  to the half that is left, a ray that comes into it inside a solid meets
  the cut (which is not a face: a click on it means the part), and an edge
  in the half that is gone cannot be taken. So the faces that a cut shows
  are rested on, clicked and measured as the outside is.
- **For an agent.** `get_selection` has `looking`: the camera (the standard
  view it stands in, the way it looks), the section and whether the model is
  see-through. `set_section` and `set_xray` do what the two buttons do, so an
  agent can look inside by `screenshot`. 39 commands.
- Neither is part of the model: no undo step, nothing saved, whole again in
  a tab that is opened. While a sketch is drawn the model is shown whole.

How: three.js clipping planes; the cut surfaces by the stencil buffer (for
each closed solid, the faces turned away from the eye are counted up and
those turned towards it down, and a sheet in the plane is drawn where the
count is not nothing); the outline from the triangles that cross the plane.
`src/view/section.js` is the pure part (the half of space that stays, the
stretch of a ray in it, the outline); `countHits` in `src/view/pick3d.js`
tells whether a ray comes in inside a solid.

**A cut that lies on a face** (2026-12-06; the owner, in the headset: there
is z-fighting when a surface is in the plane of the cut). A cut moves in
whole millimetres and models are made in them, so a face often lies exactly
in the plane. Whether a point in the plane is drawn was then left to the
last bit of the graphics card's sum, pixel by pixel: the face was speckled
with the cut surface and with what lies behind it, and a solid that only
touched the plane left a film. Now a surface is where its solid is:

- *Drawn* (`sharp` in `src/view/viewport.js`, a few lines put into three.js's
  shaders). The plane is asked about a hair away from the point: for a
  face, the material just under it (against its normal, a hundred
  thousandth of how far away the eye is: far less than a pixel). A face in
  the plane stays whole when its solid lies in the half that stays, and
  goes with a solid that is taken away. The faces that are counted for the
  cut surfaces are asked the same way, so no cut is filled in over a face
  that stays. Edges in the plane are not drawn as edges; the outline has
  those that stay. And the question is asked inside what a face covers of a
  pixel (`centroid`): with the middle of a partly covered pixel, which may
  lie past the face's edge, a face that ended on the plane left a thin
  dotted line.
- *The outline* (`cutOutline`): where a triangle goes through the plane, the
  side in the plane of a triangle that comes up to it from the half that
  stays, and the rim of every face that lies in the plane and stays. A
  solid that touches the plane from the half that is taken away leaves no
  line.
- *Pointed at* (`SKIN` in `src/view/pick3d.js`): a ray meets a face a
  thousandth of a micrometre further on where it goes into the solid, and
  as much sooner where it comes out, so a face in the plane is in the half
  its solid is in for the mouse and for a hand too. An edge in the plane
  that is not part of the outline is gone with its solid (`edgesGone`): it
  is not drawn when it is chosen, and cannot be pointed at.

Looked at before and after in nine pictures of a block with a block and a
pin on it, cut along each of their faces; two more tests in
`test/section.test.html` (the outline and the ray for a box in the plane
from either side, and a step cut at the height of its tread), and in
`tools/e2e_api.py` the colours and the faces under the mouse for the
housing cut along its top and along the floor of its pocket, both halves.
**Not verified in a headset**: it has another graphics card than the one
this was looked at with; the rule does not depend on the card, but the
pictures are from a desktop one.

Verification: `test/section.test.html` (8 tests of the pure part);
`tools/e2e_api.py` with the real mouse: the Section button, the colours of
the cuts in the picture, a wall inside saying its size, the depth of a pocket
between two clicked faces, a click on a cut, the arrow dragged, a typed
place, the other planes, Flip, Whole; X-ray and a hidden edge clicked; the
two commands and their refusals; a sketch suspending the cut; the model
unchanged by all of it.

Limits:

- The cut is square to an axis of space, not to a face or to a turned part.
- One cut at a time, through every part alike.
- The outline of a cut is drawn but cannot be clicked: sizes are taken from
  the faces the cut shows, not from the cut itself.
- A cut surface has one plain colour, without hatching.
- In X-ray a click takes the nearest edge, or else the face in front: faces
  behind are reached by cutting the model open.
- Not tried by a person yet.

## An agent at work is seen (2026-11-26)

Asked for: a status or indicator that an agent is working in the model.

- The bridge (`src/api/bridge.js`) now knows what is asked of the tab and not
  answered yet (`busy`, `running`) and keeps the last dozen commands
  (`recent`: name, refused or not, when, how long).
- `activity()` there turns that into what the person is told: while a
  command runs, "An agent is changing the model · extrude" (or "is looking at
  the model" for the commands in `READS` of `src/api/commands.js`, which
  never change it); after it, "An agent is at work · last: extrude", with
  "(refused)" when it was; nothing once twenty seconds have passed without a
  command, or when the tab is not connected.
- The page shows it three ways: an orange frame round the view, a line at
  the lower left of the view (a button: it opens the Connect dialog), and the
  Connect button reading "Agent working". The Connect dialog lists the last
  eight commands, newest first.

Verification: `test/api-shapes.test.html` (the sentences and their timing; a
bridge on a stand-in socket: two commands asked at once, the first being
done, then the list; a tool that was not announced). `tools/e2e_bridge.py`
with a real relay and MCP client: the line and the frame after commands,
"(refused)", the sentence caught while the whole model is built again by
`load_document`, the list in the dialog, the line opening the dialog, gone
after twenty seconds, gone at once on Disconnect.

Limits: only commands that come through the bridge count. A script in the
tab that calls `corecad.run` itself, or an agent that drives the page with
mouse and keys, is not seen as one. The page does not stop the person from
working while an agent does.

## A thread is one feature: revolve with a rise (2026-11-26)

Why: the owner's agent, asked for a cube with a large threaded bolt through
it, built the thread as a stair of wedges, about 36 to a turn. It worked and
was very slow (the owner). There was no other way: a thread is a helix, and
nothing in the toolbox made one.

- **`revolve` has a `rise`**: how far the outline moves along the axis in
  each full turn. 0 or left out is the revolve there was. With a rise,
  `angle` is 360 for each turn, up to 36000; the outline goes along the axis
  the way the axis line runs from its first point to its second (`flip`: the
  other way) and turns as a right-handed screw does (`left_handed`: as a
  left-handed one). It is the same command, so there is still one way to
  turn a sketch about a line. `edit_feature` changes the three numbers,
  `get_state` shows them, and the rise stands on the model, drawn on the
  axis, where it is clicked and typed over. No dialog and no button, as for
  the revolve.
- **What a client is told** (the bridge's instructions and the `rise`
  argument): a thread is one tooth revolved with a rise, never a stack of
  slices; the tooth reaches a little into the body.
- **What is refused, with the reason**: more than a turn without a rise;
  an outline as long along the axis as the rise, when there is more than a
  turn (the turns would run into each other); a side of the outline on the
  axis; `left_handed` without a rise; more than 100 turns. A tooth that only
  stands on the body is not joined: the answer says that it must cross the
  body's surface.
- **The kernel** (`screwed` in `src/kernel/shapes.js`): the axis carries
  the outline and a helix guides the turning, half a turn at a time. Why
  half a turn, and the other dangers, is in
  [KERNEL_NOTES.md](KERNEL_NOTES.md): with longer pieces the kernel cut and
  joined these solids wrongly and said nothing (a cut that removed nothing,
  a join 51 mm3 short, a body that vanished). Every solid `screwed` makes is
  checked against the volume it must have. A cut or a join that did nothing
  is tried once more with the solid made from its far end.
- The join of a tool with a body is now worked out once, not twice
  (`applyTool`): it was tried to see whether the two touch, and then done
  again.
- A file from before has no `rise`: it is read as an ordinary revolve.

Verification: `test/kernel-revolve.test.html` (14 tests, 9 of them new):
the volume against its formula at four turns, at ten odd angles and at sixty
turns; which way it goes for flip, left_handed and an axis line drawn
downwards; a bolt and its nut with exact volumes; a hollow coil and a
spring; the joins and cuts the kernel got wrong with longer pieces (7, 10
and 12 turns on a rod with two depths of tooth, a thread that runs out of
the end of its rod; one groove in holes made either way up, right- and
left-handed); every refusal. `tools/e2e_api.py` as an agent does it: a bolt
on an extruded rod, turns, rise and hand changed, the rise typed over on the
model, a nut with a hole made by an extruded cut, the refusals, the tooth
that only stands. Pictures: `.scratch/e2e_api_thread.png` and
`e2e_api_thread_section.png`.

Limits:

- **The kernel is not to be trusted with these solids beyond what was
  tried.** The solid a revolve with a rise makes is checked against its
  formula. What a join or a cut makes of it cannot be checked that way.
  It came out right in every case tried with half turns (the tests above,
  and 28 joins and cuts at kernel level); before that, with longer pieces,
  wrong results came with valid shapes and no error. A thread on a body of
  another kind (a cone, a curved wall, another thread) has not been tried.
  After a thread is cut or joined, look at the volume in the answer and at
  the picture.
- The tooth is the agent's to draw: there is no table of standard threads
  and nothing works out a clearance.
- The ends of a thread are blunt. A thread that tapers out needs something
  the toolbox does not have.
- Time: joined to a rod, 7 turns about 2 s, 17 turns about 4 s, 30 turns
  about 9 s, and each rebuild of what comes after it in the history costs
  that again.
- Each line of the outline has a face for every half turn, so a long thread
  has hundreds of faces. Picking and measuring work on each as on any face.

## A second seat: the headset, and a page that watches (2026-11-26)

Asked for: CoreCAD on the Quest 3, as the part that shows: looking, marking,
measuring, exploring; the agent models. And a QR code to connect by.

- **The headset** (`src/view/xr.js`, WebXR through three.js). The model's
  root is stood in the room: its middle 45 cm ahead and 30 cm below the
  eyes, upright, its front towards the person, a millimetre a millimetre.
  With passthrough (`immersive-ar`) the room is seen round it. Grip: hold;
  both grips: size and turn, and within 4 % of its real size it is taken to
  it; stick: bigger and smaller, pressed: in front again; trigger: point and
  choose, the other trigger held: one more (the distance between two); A or
  X held: the cut follows the hand, along the origin plane the hand's flat
  is nearest to, with the head's side taken away, tapped: whole again; B or
  Y: see-through. A light from above stands in the room. The numbers on the
  model are plates that face the eye, as big to the eye wherever they stand.
- **One way to pick.** A hand's ray is a camera that looks along it
  (`rayCamera` in `camera-math.js`), and `view.pick` takes a camera: the
  page picks what a hand points at with the code that picks under the
  mouse, so edges, cut surfaces and see-through behave the same.
- **A seat** (`seat` in `src/app.js`): what somebody may do who is not at
  the tab's screen: point, choose, cut, see through. The headset's hands and
  a watching page both go through it, so "this" for an agent is what was
  pointed at wherever the person is.
- **A page that watches** (`view.html`, `src/viewer.js`): no model and no
  kernel. The tab shows it the triangles (once for each body as built),
  where they stand, colours, the selection, the cut, see-through and the
  numbers in space (`src/api/mirror.js`); it sends back the camera it looks
  with and the pixel pointed at. Dragging turns the model there. It has the
  same Headset button.
- **The relay** 0.2.0 (`bridge/relay.js`): `watch`, `show`, `input`,
  `viewer`, `host`. It reads none of what passes. Four viewers a code.
- **The Connect dialog** shows a QR code of the watching page's address
  (made in the page by `qrcode-generator` 1.4.4 from the CDN; the address
  goes nowhere), the address, and how many devices watch.

Verification: `test/seat.test.html` (8 tests: numbers through JSON, what a
viewer may send, what the tab sends and when, the camera of a ray, numbers
in space, the cut of a hand, two hands and standing, and a whole session in
the headset with stand-ins). `bridge/test/relay.test.js` (3 new of 12).
`tools/e2e_view.py`: a tab and a watching page in two tabs of one browser
through a local relay: the same triangles, a click there is the selection
here and "this" in `get_selection`, sizes and a distance come back as
numbers in space, resting is pointing, a cut and see-through made there are
the tab's, garbage is ignored, the model changing here is followed there,
reloads and a tab that goes and comes.

Not verified, and it is most of what matters: **anything in a headset**. To
try it before the relay is deployed, open the public page in the headset's
browser, make a box (Box, OK) and press Headset: that needs no relay.

Limits:

- The watching page holds the tab's own code. A code that can only watch
  would be a weaker key to hand to a second device; there is none.
- A headset without controllers (hands only) can point and choose by
  pinching; it cannot hold, size or cut: those are on the grips and buttons.
- The hand's cut is along the three origin planes, as every cut is.
- The numbers a watching page shows are those the tab draws for its own
  camera: a size that the tab sees end-on is one number, not a line.
- A watching page does not zoom by pinching: wheel, or the headset.
- A body of more than about 6 MB of triangles is not sent to a viewer.

## A steady hand in the headset (2026-11-26)

Why: the owner, after trying it: placing the model exactly is hard, the hand
trembles and it always ends up a little off; perhaps a button that makes the
movement smaller.

Three things, all in `src/view/xr.js`, and all three are what is usually
done about it:

- **What is held is carried by a smoothed hand** (the "1 euro filter" of
  Casiez, Roussel and Vogel, 2012: `oneEuro` for where the hand is,
  `quatEuro` for how it is turned). The slower the hand, the more it is
  smoothed: a tremble of 2 mm at 8 times a second moves the model 0.4 mm,
  and at half a metre a second the model is less than 15 mm behind.
- **Fine**: with the trigger of a hand that holds, the model moves and turns
  a fifth as far as the hand (`FINE`), with two hands the sizing too. That
  trigger chooses nothing then. Holding is now worked out step by step
  (`oneHandStep`, `twoHandsStep`), so the model does not jump when fine
  begins or ends.
- **Letting go does not move it**: the finger that lets go of the grip moves
  the hand. The model is put back where it was 110 ms before (`REWIND_MS`):
  where it was being held still.

Verification: `test/seat.test.html` (9 tests; the new one for the filters and
the steps, and the session with stand-ins now has a hand that trembles, a
fine hold, a jerk before letting go and a squeeze that lasts no time).

Not verified: in a headset. The numbers (how smooth, how fine, how long
before) are first guesses; whether 110 ms is the jerk of a real finger and a
fifth is fine enough is for a hand to say.

## The watching page reads the QR code itself (2026-11-26)

Why: the owner's Quest has no way to scan a QR code, so the code in the
Connect dialog was of no use to it (the address was sent over USB instead).
Asked for: scanning in CoreCAD itself.

- `view.html` opened without a code asks which tab. **Scan the code** opens
  a camera of the device (`getUserMedia`), shows its picture so that the
  person can aim, and reads it frame by frame (`src/view/scan.js`: the
  browser's own `BarcodeDetector` where it reads QR codes, else `jsQR` 1.4.0
  from the CDN). A code of a CoreCAD tab in it is taken, anything else is
  said to be something else, and nothing that is read is ever opened as an
  address. **Another camera** goes on to the next camera: a headset has one
  that shows the person's avatar.
- An address can be pasted instead: the one of the watching page or the one
  for Claude.
- The page remembers the tab it watched last (in the browser's storage), so
  the bare page can be a bookmark.
- In the Connect dialog a click on the code shows it over the whole page:
  a headset's camera sees a small code as a few pixels. The code has fewer
  squares than before (error correction L: 33 a side for the public address).
  The dialog also has a link to the watching page.

Verification: `test/seat.test.html` (10 tests; the new one reads the code
from addresses and from pictures of the QR code, four pixels a square and
turned). `tools/e2e_view.py`: the bare page watches the tab it watched last;
with nothing remembered it asks; a refused camera is said; a camera that
looks at the code (a canvas played as a camera) is read and the page watches
that tab; a pasted address does the same; the code is made big by a click.

Not verified: **whether the Quest's browser gives a page its real cameras.**
Meta documents a "headset camera" permission for web pages; people report
that it is not there for everyone. If it is not, the page says that the
browser did not let it use a camera, and the address has to come another way
(paste, a bookmark, USB).

## Import: a STEP file, and the parts of another project (2026-11-27)

Asked for: to be able to import into the model, another CoreCAD file or a
STEP.

- **`import { format: "step", content }`**: the solids of a STEP file become
  a new part with one feature, the import. No history: nothing in it has a
  number to change. It is a part like any other for everything else, and
  that is the point of it: a bought component, or a part from another
  program, to measure against, build on and cut out of. The file's text is
  kept in the project, gzipped (a seventh of its size or less), and read by
  the kernel when the feature is built (`stepSolids` in
  `src/kernel/shapes.js`; the engine unpacks the text first). Faces are
  named by their number in the file.
- **`import { format: "corecad", content }`**: the parts of another project
  with their histories (`importParts` in `src/doc/parts.js`, which renames
  as `copyPart` does). Several parts come in a group named after their
  project; a taken name gets a number.
- **One way**: the command takes no name (names are given with `edit_part`)
  and no place (`move_part`). The Import button of the page names a part
  from a STEP file after the file, with `edit_part`.
- 40 commands now.

Verification: `test/kernel-import.test.html` (5 tests: the packing; a STEP
file read back as the same solid with a label on every face, the same in a
kernel that has just started; a sketch and a boss on an imported face, an
imported edge rounded, the imported part cut out of another; two solids in
one file, and what is not STEP or cannot be unpacked; the parts of another
project with new ids, a sketch on a face, a linked copy and a combine that
all still point at what came with them, names, the group, twice over).
`tools/e2e_api.py`: the command with both formats, what is refused, the
part moved, built on, rounded and measured against another, a history
changed after it came in, undo, and the Import button with files from the
disk.

Limits:

- Only STEP files written by CoreCAD's own kernel have been read here. A
  file from another CAD program, an assembly, a file in inches or one of
  many megabytes has not been tried.
- The colours and names inside a STEP file are not read: its solids come as
  one part in the plain colour.
- A STEP file of up to 20 MB of text is taken. The project is autosaved in
  the browser's storage, which holds a few megabytes: a project with a big
  import may not be autosaved (the page says so), and is kept by Save.
- STL followed on 2026-12-28.

## Drawings for the workshop (2026-11-28)

Asked for: drawing views ("ritningsvyer"). The owner chose, when asked: a
workshop drawing to print, as PDF, with the sizes placed by the agent.

- **What a drawing is**: `doc.drawings`, each a part, a paper, one scale,
  views (where each looks from and where it stands on the paper) and
  dimensions (a view, and the faces or edges they measure, kept by their
  labels as a fillet keeps its edges). The lines are not kept: they are made
  from the model when the sheet is drawn, so a drawing follows the part.
  `doc.dseq` counts their ids (`d1`, `v2`, `m3`). A drawing goes with its
  part (`removePart`).
- **The views** come from OpenCascade's hidden-line removal
  (`HLRBRep_Algo`, already in the kernel build; tried first in a spike, from
  1 to 15 ms for a plate, about 250 ms for a plate with 40 holes and
  rounded corners): sharp edges and outlines that are seen, smooth edges
  (thin), and what is behind (dashed). The worker answers a `views` request
  (`engine.views`); the page keeps the lines until the model changes
  (`src/drawing/make.js`).
- **The sheet** (`src/drawing/layout.js`): views at the scale round where
  they stand; centre lines through circles seen round and along holes and
  pins seen from the side; dimensions with extension lines, arrows and the
  number, outside the view, each further out than the last on its side; a
  leader with Ø or R for what is seen round; a frame with a 20 mm margin for
  filing, and a title block with part, project, drawing, scale, sheet,
  units, date and the first angle symbol. Helvetica throughout, with its
  widths in `font.js`, so that the PDF and the page place text the same way.
- **PDF** written by CoreCAD itself (`src/drawing/pdf.js`, no library): one
  page at its true size in points, lines and text (WinAnsi, so Ø and ° are
  there), not a picture. **SVG** for the page and for `screenshot`.
- **Eight commands**: `add_drawing`, `edit_drawing`, `delete_drawing`,
  `add_view`, `move_view`, `add_drawing_dimension`, `remove_from_drawing`,
  `get_drawing`; `export` takes `format: "pdf"` with `drawing`, and
  `screenshot` takes `drawing`. 48 commands now. One way: a drawing is made
  of a part and nothing else, named with `edit_drawing`; a view takes where
  it looks from and where it stands; a dimension what it measures.
- **In the page**: **Drawings** in the list under the parts; a click shows
  the sheet over the model, with **PDF** and **Close** (Esc). A command that
  changes a drawing shows it. A person cannot yet make or change a drawing
  in the page: that is for the agent, as asked (see the question below).

Verification: `test/drawing.test.html` (7 tests, with the kernel: the
directions of the views; a drawing in the project, checked, and gone with
its part; the views of a plate with a hole from the kernel, the hole's rim
as one closed line of the right length in the right place; what a dimension
measures in each view and what it refuses; the sheet at 2:1 with its numbers,
frame, title block, arrows, centre and hidden lines, and a dimension whose
faces are gone; the PDF's objects where its table says, its size in points,
Ø in WinAnsi, and the SVG drawn as a picture). `tools/e2e_api.py`: every
command, the numbers following a thicker plate, the sheet shown in the page,
Esc and the list, the picture and the PDF, undo, and the drawing going with
its part.

Not verified: a printed PDF measured with a ruler; a large or complicated
part (an imported one, a thread: a thread's helix is drawn as the many edges
it has, and may be slow to project).

## Shared folders and linked imports (2026-11-28)

The owner proposed keeping and sharing models the way the bridge shares a
tab: folders with random ids, holding files and folders, browsed downwards,
with names people read and that never open anything; and, with it, a linked
read-only import to make a library of. Agreed on, with what was proposed to
them: links of three kinds that can be taken off, every version kept and a
save over a newer one refused, everything sealed in the browser so that the
store (on the owner's own server) cannot read it, and a top folder only for
someone signed in there, with a quota, against the store being used as free
space.

- **The store** (`bridge/store.js`, 0.1.0; for vibedit.app as a copy, as the
  relay is): folders and files as nodes with random ids, each with its sealed
  name, its key sealed with its folder's key, its links (the hash of a token,
  the kind, the folder's key sealed for that link, a sealed note, and which
  link made it), and for a file its versions as sealed bytes. A request names
  a link and its token; the store checks that what it asks for is at or under
  that link's folder, and what the kind allows. A top folder takes a ticket,
  which only a signed-in vibedit identity gets (10 minutes, once); the
  folders and bytes under it count for that identity (200 MB, 5000 things, 20
  top folders), and it can delete one for good from the folders page. The bin
  is emptied after 30 days.
- **The seals** (`src/share/crypto.js`): a 32-byte key for each folder and
  file, AES-GCM with a label that names what was sealed and for which id
  (a name, a key, a link, a note, a version of a file); a link's 16-byte
  secret gives by HKDF the token for the store and the key its folder's key is
  sealed with. The client (`src/share/client.js`) unseals down the path from
  the link's folder to what was asked for, in one request.
- **Linked imports** (`src/doc/library.js`): a group with a `source` (the
  file's view link, name and version, and which of the file's ids are which
  here). The store's commit refuses any change inside one while it stays the
  same version of the same file (`libraryRefusal`, also for the page's own
  buttons); an update replaces what is in it and keeps the ids of what is
  still there, and is refused while something outside uses a part the new
  version no longer has. A copy of the group is an import too.
- **Commands** (`src/api/shared.js`, only where the page has a store):
  `add_shared_folder`, `list_shared`, `open_shared`, `save_shared`,
  `edit_shared`, `share_link`, `remove_link`, `update_import`; `import` takes
  a `link`, and `unlink_part` a linked import. 64 commands then: the relay
  took 64 tools at most, so it is 0.3.0 now and takes 128.
- **By hand**: the Shared button and dialog; Update and Unlink for a selected
  linked import, whose row says "v3 of Bolts · v4 is out"; the bar says
  "Shared file Plate · v2" for a project from the store. A `#shared=` address
  opens the dialog there (also put into an open tab) and is taken out of the
  address bar. The page looks for newer versions of its linked imports when
  the project changes and every two minutes.
- **Live since 2026-11-29**: the store is at vibedit.app (pull request #3 in
  vibedit: the store's copy, its mount at `/CoreCAD/store`, the page
  `/CoreCAD/folders` where a signed-in person makes tickets and sees their
  space, relay 0.3.0), and `SHARE_LIVE` in `src/app.js` is true. With it
  false the page has shared folders only with `?store=` naming a store on
  the same computer (never another host: the page would send it the tokens
  of the links it knows).

Verification: `bridge/test/store.test.js` (9 tests, through the page's own
client: tickets, folders, files and versions, a stale save refused, what a
view, an edit and an owner link may do, links made through a link going
with it, the last owner link kept, the bin, quotas, the bin emptied after
30 days, no name, model, note or secret in the store's files, a name moved to
another folder refused by the page, CORS). `test/share.test.html` (6 tests:
links, seals, a linked import made, kept from changes, updated with its ids
and back, a source checked). `tools/e2e_share.py`: the whole way in the page
with a store on this computer, commands and the dialog by hand. vibedit's own
test of the mount (4 tests: tickets need a sign-in, a 3 MB file through its
JSON parser, where the files are, who may call it from a browser).

Not verified: a top folder made with a ticket from the live folders page (it
takes a person signed in at vibedit); a ticket coming from
the folders page to the CoreCAD tab that opened it (the page posts it to
h0bb3.github.io; when the window went through the Google sign-in it may not
know its opener any more, and then the ticket is pasted); two people saving
the same file in the same second; a project near 16 MB.

## Joints and descriptions (2026-11-28)

The owner asked for simple mechanics in a model (a door that opens, a button
that is pressed, a piston that moves in and out), and for text in the model
that tells an agent what it is, what it is for and why it is made so,
throughout its hierarchy and its history, as comments do in code.

- **A joint** is a part's own: the one way it moves where it stands, relative
  to what it stands under. `revolute` turns it about an axis, `slider` slides
  it along one (`src/doc/joints.js`). It is applied where every placement is
  made (`localOf` in `doc/parts.js`), so the view, picking, measuring,
  combines, export and drawings all see the part where its joint has it, and
  what stands under it goes with it. `pos` and `rot` stay where it stands at
  0; the axis is kept in the part's own frame, so it goes with the part when
  it is placed. A part that turns and slides is a part that turns in a group
  that slides: one joint for each part keeps one way to say each motion.
- **The axis is taken from the model**, as faces and edges are chosen for
  everything else: a round face or a circular edge gives its axis, a straight
  edge its line, a flat face its normal through its middle; or the part's own
  x, y or z (`axisOf` in `api/measure3d.js`). Of the part itself, unless it
  says whose: the frame a door hangs on.
- Commands: `add_joint` (type, axis, flip, min, max), `edit_joint` (value,
  min, max), `delete_joint` (the part stays where it stands). A value outside
  the limits is refused with them; limits must take in 0 when a joint is made.
- **In a linked import** a part can be moved on its joint (the door of a
  library cabinet opened): `libraryRefusal` compares parts without their
  joint's value, and `updateImport` keeps the values, inside the new limits.
- **By hand**: the selected part's joint shows its axis as a chain line and a
  handle (a ring about it, an arrow along it) that is dragged, and a slider in
  the part's actions; each move is one undo step. The list shows ⟳ 90° or
  ⇕ -3 mm. Making a joint by hand has no dialog: an agent makes them.
- **Descriptions**: `meta.description`, and `description` on parts and
  features, plain text up to 4000 characters. Given where names are given
  (`edit_document`, new, for the project's name and description; `edit_part`;
  `edit_feature`, which commits a name or a description without trying the
  feature first, so a broken feature can be described). Not part of a
  feature's geometry key: nothing is rebuilt for them. `get_state` and
  `get_selection` give them; the instructions an MCP client reads tell it to
  read them before changing a model, to write one for each thing it makes,
  and to keep them true. In the page: over the actions of the selected part or
  feature, in the tips of the list, and the **Describe** dialog (it replaced
  Rename; the project's name opens it too).
- 60 commands (68 with shared folders). The public relay was 0.2.0 and took
  64: enough while shared folders were off; the pull request in vibedit
  that brought the store brought 0.3.0, which takes 128 (live 2026-11-29).
- Tests: `test/joints.test.html` (7), `tools/e2e_joints.py` (a cabinet door
  turned on the line of its edge to 90°, its box checked; a button pressed
  3 mm along the normal of its top face; a pin that slides out of the hole it
  cuts, the plate's volume following; taken off and undone; descriptions of
  the project, a part and a feature; by hand: the slider, the ring dragged
  40° to exactly 85°, the button's arrow stopped at its limit, the Describe
  dialog; saved and opened again).

Not done: constraints that pull parts together (a face onto a face), joints
that move together (gears, a crank and its rod), a ball joint, a button that
springs back when let go, an animation of a joint through its range, moving
a joint in the headset.

## Linked joints (2026-11-29)

The owner asked to go on with joints that move together.

- **`follow_joint`** makes a part's joint follow another's: `follows:
  {part, ratio, offset}` on the joint keeps its value at offset + ratio × the
  other's (`src/doc/joints.js`, "joints that move together"). The offset is
  taken when they are linked, so nothing moves then. Fusion calls this a
  motion link; one ratio covers meshed gears, a belt, a rack and its pinion
  and a screw in its nut.
- **Moved from any of them**: `driveJoint` moves the whole set, those it
  follows and those that follow it, all the way, so a gear train turns from
  any gear, by command and by hand. Every joint keeps its own limits, and
  `jointRange` gives how far one may go with all of theirs taken in, and
  whose limit it is; `moveProblem` says it in words. A follower follows one
  joint, never round in a ring; `validateFollows` refuses a project whose
  values do not agree with what they follow.
- **What goes**: a follower whose joint or part is gone moves on its own
  (`dropLoose` in `removePart`, `removeJoint`, `ungroup`). A copy of a
  group copies what follows what inside it (ids are renamed with it); a copy
  of one follower follows what it followed. `unlink_part` hands the link's
  followers to the copy it becomes. In a linked import the links are the
  file's; an update settles the followers (`settleFollowers`), and is refused
  when it drops a part that a joint outside the import follows.
- **In the page**: the drag and the slider take the range of the set; the
  axes of the others are drawn fainter; the actions say what it moves with;
  the list says `with Gear`.
- 61 commands (69 with shared folders, which the public page has since
  2026-11-29: the store and relay 0.3.0 are deployed, `SHARE_LIVE` is true).
- Tests: `test/joints.test.html` (11: a gear train from either end and a
  rack; limits of the set, whose they are; rings refused, wrong values
  refused, followers freed; copies, unlinking and an import update),
  `tools/e2e_joints.py` (a gear, a pinion and a rack by command, from the
  gear and from the rack, refused past the rack's end with the reason; the
  pinion's ring dragged 40° by hand with the others following, one undo
  step; saved and read).

Not done then: loops that close (a crank and its rod, four bars), where one
joint is not a fixed ratio of another. Done the same day: below.

## Loops that close (2026-11-29)

The crank and its rod, which `follow_joint` cannot do: how far the piston
goes is not a fixed ratio of how far the crank turns.

- **`pin_part`** holds a line of a part (the hole at a rod's free end) on a
  line of another (the crank's pin): `pin: {at, axis, on: {part, at, axis}}`
  (`src/doc/loops.js`). The part hangs on its own joint at its other end, so
  a pin closes a loop of joints: from each of the two parts up to the first
  part both stand under (`loopOf`). One more joint kind was not needed: the
  pin is the second hinge of the rod, and the joints are the unknowns.
- **Solved numerically** (`moveJoint`): the driven joint (and what follows
  it) is set, then Levenberg-Marquardt moves the other joints in the loops
  (each set of joints that follow each other as one unknown, by its first)
  the least it can until every pin holds (the point off the other line, and
  the turn between the lines, weighed 1 radian as 50 mm). It goes in steps
  of 2° or 1 mm from where it stands, so each joint keeps to its branch: the
  rod stays on its side of the crank, a crank pushed from its piston goes on
  round. Where it cannot close or a joint in the loop would pass its limits,
  it halves the last step to say how far it goes. One turn of a crank on a
  model of 44 parts: 0.4 s; a drag step 0.3 ms.
- **When a part in a loop is placed** (`move_part`, or by hand), the loop is
  closed again, the least the joints can (`closeLoops`); when it cannot be,
  the move is kept and said (`loop_open`), and the pin shows `holds: false`.
- **What goes**: a pin on a part that goes is taken off (`dropLoose`, which
  also frees followers). A copy of a group keeps its pins inside it; a part
  copied alone is pinned to nothing; `unlink_part` re-pins what was pinned
  to the link onto the copy it becomes. An import update is refused when it
  drops a part a pin outside it holds on to.
- **In the page**: the drag closes the loop at every step from where it
  stands on the screen, and stops where it cannot go on (the reason as a
  toast when it is let go); the pins show as small rings on their lines; the
  actions say which loop a joint is in and what moves with it.
- 62 commands (70 with shared folders).
- Tests: `test/loops.test.html` (6: a crank turned all the way round with the
  piston where the rod reaches; pushed from the piston past and up to its
  furthest; a limit in the loop, said with how far it goes; a pin made on an
  open loop, a loop with nothing to move, crossed lines; checked, saved,
  copied with its engine, let go, unlinked; a gear that drives the crank, two
  turns timed). `tools/e2e_joints.py`: an engine made by command (a crank with
  a hole, a piston, a rod with two holes), pinned, turned to 90° and 180°,
  refused at the piston's limit, pushed from the piston, its crank moved and
  the loop closed again, refused pins; by hand, the crank's ring dragged 40°
  with the piston and rod following, one undo step; saved and read.

Not done: a part held at two points without a joint of its own (it hangs on
one), ball joints, cams, a joint driven through time (an animation).

## Named numbers (2026-11-29)

The owner chose the order: named numbers first, then shell, mirror, sweep
and loft. Why named numbers: a variation of a part was every affected
dimension changed one by one, and a socket could not follow its tail with a
clearance.

- **`set_number`** makes a named number of the project, changes it, renames
  it (`rename`, every formula with it), describes it and deletes it
  (`value: null`, refused while something uses it). A value is a number or a
  formula of other named numbers: `+ - * /` and brackets, no functions
  (`src/core/num.js` reads them; `parseNumber` keeps reading plain
  arithmetic for the page's fields). Kept as `numbers: [{name, value,
  description?}]` in the project (`src/doc/numbers.js`).
- **Sizes worked out from them**: wherever a command takes a size, a formula
  may be given instead (`set_dimension`, `add_dimension`, `extrude`,
  `revolve`, `fillet`, `chamfer`, `edit_feature`); it is kept beside the
  number (`formula` on a sketch's dimension, `formulas` on a feature).
  Arithmetic without a name is worked out once, as before.
- **A number changed** works out every size again (`applyNumbers`): the
  sketches are solved with their new dimensions, the features given their
  new numbers, and the whole is built as a preview first; it is refused,
  with the reason, when a size would be 0 or less, a sketch cannot take it,
  or a feature that was whole would break. One undo step.
- **A size given a number of its own** (by a command, by a person typing
  over it, a cut made through everything) lets go of its formula: the store
  does that for every commit (`dropStale`), so that no edit of the page can
  leave a formula that disagrees with its number. A file in which they
  disagree is refused when it is read.
- **Brought in**: `import` of a project brings its numbers, sharing one of
  the same name and value and renaming another (`tail_2`). A linked import
  keeps its sizes without formulas: it is not changed here.
- **In the page**: NUMBERS above the parts, each with its value and formula
  (and what uses it, and its description, on hover); click one and type a
  number or a formula. The Dimensions view shows a size's formula
  (`24 = socket`) and takes one when it is typed over; so does a sketch's
  dimension dialog, and the sketch shows it beside the number. Making and
  naming them is done by an agent.
- Found on the way, and mended: with the list of parts scrolled to its end,
  a click on a row made the actions under the list lower, the list moved
  down a row, and the second click of a double-click landed on the row
  above (a double-click on a sketch opened Move for its part). Room is now
  made at the end of the list instead (`setHTML`).
- 63 commands (71 with shared folders).
- Tests: `test/numbers.test.html` (7: formulas and what they say when they
  are wrong; the fields' arithmetic as before; numbers made, chained,
  renamed, deleted; a sketch and an extrusion that follow; a size typed over,
  a file that disagrees; imports and linked imports; a value given as a
  formula). `tools/e2e_numbers.py`: a tablet's tail and its holder made from
  five numbers by command (sketches, an extrusion, a cut, a fillet), the
  tail made longer and both parts following, undone; refused numbers (a
  size below 0, a fillet broken, a number from itself, unknown names, names
  in capitals); renamed, deleted, a size typed over; by hand: the list typed
  over, a number on the model given a formula, a sketch's dimension given
  one in its dialog; saved and read; brought into another project.

Later additions include making a number by hand in NUMBERS and using it
for placements, joint limits and couplings (see below). The current joint
value is still numeric. Formulas use arithmetic only.

## Shell (2026-11-29)

The first of the operations the others cannot make up, in the owner's
order: shell, mirror, sweep, loft.

- **Tried first** (`test/spike-shell.test.html`, KERNEL_NOTES "Shell"):
  `BRepOffsetAPI_MakeThickSolid` by join, with a list of faces to open,
  makes exact walls (a tray of 11712 mm³ to the last digit), round faces
  and holes too. In this build a list of shapes is
  `NCollection_List_TopoDS_Shape`. Its history: every face that stays
  generates its inside; an opened face becomes the rim. Outward it rounds
  every outer edge, and a wall thicker than the solid gives the solid back
  unchanged without a word.
- **`shell`** takes the faces to open (as `set_color` takes faces: "this",
  a side, `{ face }`, a list; all on one body) and the wall's `thickness`
  (a number or a formula of named numbers). The outside stays; the wall
  goes inward only. `{faces, thickness}` in the project; the faces are
  references to any face (`anyFaceRefFrom`, `resolveAnyFaceRef` in
  `src/doc/refs.js`), found again by their labels after a rebuild.
- **The inside is named**: `fid/inner/<label>` for each label of the face
  it is the inside of, so a sketch on the floor inside holds when the block
  or the wall changes; the rim keeps the opened face's labels and gets
  `fid/rim`. A copy of a part renames the ids inside such labels too
  (`renameRefs`), and leaves formulas alone (a number named `f1` is not a
  feature).
- A wall that leaves nothing to take out is said (`shell-too-thick`); faces
  on two bodies, an edge among them, a wall the kernel cannot make, are
  refused with the reason.
- `edit_feature` changes its thickness and its faces; its wall is a number
  on the model (in the middle of the first opening), typed over there; no
  dialog.
- 64 commands (72 with shared folders).
- Tests: `test/kernel-shell.test.html` (4: a tray, exact, its inside and rim
  named; a drawer, a thicker wall, the box made longer; too thick, said; a
  post sketched on the floor inside, and a copy of the part).
  `test/spike-shell.test.html` (4: what the kernel does). `tools/e2e_api.py`:
  a tray and a drawer by command, a post on the floor inside, the wall from
  a named number and typed over on the model, what is refused.

Not done: a wall that grows outward, walls of different thicknesses, a
closed hollow with no opening.

## Mirror (2026-11-29)

The second of the operations the others cannot make up.

- **Tried first** (`test/spike-mirror.test.html`, KERNEL_NOTES "Mirror"):
  `BRepBuilderAPI_Transform` with a mirror `gp_Trsf` gives a valid image,
  exactly as big, every face turned outward; each face maps to one image
  face. A half joined to its image is one solid, the seam gone.
- **`mirror`** takes a part and a plane: one of its own origin planes, or a
  flat face of its body. The image is joined to the bodies (a half made
  whole); `replace: true` leaves only the image (a left hand, from a copy of
  a right one). `{plane, replace?}` in the project, the plane as a sketch's.
  It is a step of the history: what comes before it is mirrored with it.
  It is a feature, not a placement: placements stay rigid.
- **The image is named**: `fid/image/<label>` for each label of the face it
  is the image of, so a hole drilled in the far end stays there when the
  half grows; a copy of the part renames the ids in those labels.
- An image that does not touch its body is a second lump, with a warning;
  a part with no body, a face of another part or a round face are refused.
- In the page: a row in the history; no dialog and no numbers (a feature
  without numbers now says that when it is double-clicked, instead of
  pointing at numbers on the model).
- 65 commands (73 with shared folders).
- Tests: `test/kernel-mirror.test.html` (3: a half joined into the whole,
  seam gone, image named; replace, in a face of the body, an image apart
  said; the half changed and both sides with it, a hole in the image's end
  held, a copy of the part). `test/spike-mirror.test.html` (4: what the
  kernel does). `tools/e2e_api.py`: a bracket made whole, changed, replaced
  and joined again; a block mirrored in its own face; what is refused.

Not done: mirroring single features or bodies (a mirror takes the part's
bodies as they stand), mirroring in a sketch.

## Sweep (2026-11-29)

The third of the operations the others cannot make up, and the first that
takes two sketches.

- **Tried first** (`test/spike-sweep.test.html`, KERNEL_NOTES "Sweep"):
  `MakePipe` is exact on smooth paths but gives an invalid solid of half the
  volume round a sharp corner; `MakePipeShell` with right corners is exact
  on both, mitred at the corner, and closes round a circle. Its history
  gives the face each edge of the profile makes along each piece of the
  path, in order, and the two ends.
- **`sweep`** takes the profile's sketch (and which regions) and the path's
  sketch: another sketch of the same part whose lines and arcs make one
  chain, open or closed, or one circle (`src/sketch/path.js`, `chainOf`,
  which says where a path branches or falls apart). An open path is followed
  from its end nearest the profile, which is carried from where it is drawn.
  Holes in the profile are swept and cut out: a tube. New, join, cut,
  intersect, as for extrude.
- **Faces named** `fid/side/<profile entity>` and `fid/along/<path
  entity>`; an open path's ends `fid/start` and `fid/end`.
- `edit_feature` changes its path and its operation. In the page: a row in
  the history, no dialog and no numbers.
- 66 commands (74 with shared folders).
- Tests: `test/kernel-sweep.test.html` (4: the chain of a path, from its
  end nearest the profile, and what is not a path; a bent pipe, exact, its
  faces named; mitred round a corner, a ring, a tube; the path made longer,
  a branched path said, a copy of the part). `test/spike-sweep.test.html`
  (4: what the kernel does). `tools/e2e_api.py`: a bent pipe, another path
  given to it (mitred), a groove cut along a plate, what is refused.

Not done: a twist along the way, a path that is not in one plane (it is a
sketch), a profile that changes along the way (a loft, next).

## Loft (2026-11-29)

The last of the four operations, and with it sketches above the ground.

- **Tried first** (`test/spike-loft.test.html`, KERNEL_NOTES "Loft"):
  `BRepOffsetAPI_ThruSections` is exact for frusta of pyramids and cones,
  ruled or smooth, valid from a square to a circle, for a twist and between
  planes that are not parallel. Its history gives the side faces of each
  edge of each outline, and the two ends.
- **Sections at heights**: a loft needs outlines on parallel planes, and a
  sketch could only lie on an origin plane or on a face of a body. So
  `add_sketch` takes an `offset` for an origin plane: the plane moved along
  its normal, the way the sketch faces (a number, or a formula of named
  numbers; `edit_feature` changes it).
- **`loft`** takes two or more sketches, in order, each with one outline
  and no hole, and `ruled` for flat sides. Faces named
  `fid/side/<sketch>/<entity>`, `fid/start`, `fid/end`. A loft whose
  outlines run against their order comes out inside out in the kernel: it
  is built again from the other end. New, join, cut, intersect.
- `edit_feature` changes its sketches, `ruled` and its operation. In the
  page: a row in the history, no dialog and no numbers.
- 67 commands (75 with shared folders).
- Tests: `test/kernel-loft.test.html` (4: the frame of a moved plane; a
  frustum exact, ruled and smooth, its faces named; round outlines, three
  outlines, listed from the top down, a square to a circle; an outline
  moved up, a section with a hole said, a copy of the part).
  `test/spike-loft.test.html` (3: what the kernel does). `tools/e2e_api.py`:
  a vase through three sketches at offsets from a named number, smooth and
  ruled, made twice as high by its number; what is refused.

Not done: a loft along guide curves, sections with holes, an offset for a
sketch on a face.

## Notes on the model (2026-12-15)

Asked for by the owner: "mark things and put a note or a speech bubble on
them, which the agent can then read with the part that is marked and the
coordinate of the mark".

- **By hand**: **Note** (N) in the toolbar, then a click or a tap on a face or
  an edge (what is selected already is taken at once), a few words and what
  the note marks: that face or edge, the very point, or the whole part. The
  bubble stands up and to the right of the point with its number and its
  first words, never on another bubble, inside the view; its line and dot
  show the point. A click on a bubble, or on its row under NOTES in the list,
  opens the note: what it marks and where (in space and in the part's frame),
  its thread, a reply, Resolve or Reopen, Show (the camera as it was when the
  note was made), Delete. Resolved notes are struck through in the list and
  their bubbles hidden (✓ in the list shows them). On a phone the same with
  taps; a row in the drawer closes it and opens the note.
- **For an agent**: `list_notes`, `add_note`, `edit_note`, `delete_note`
  ([COMMANDS.md](COMMANDS.md#notes-what-the-person-marked-and-what-they-wrote)).
  A row says what is marked now (the face's or edge's index for list_faces /
  list_edges, and `use` to hand to a command), the point in space and in the
  part's frame, `where` (`ok`, `lost`, `part_gone`) and whether the model has
  changed since. `get_state` counts the open ones, `get_selection` has the
  one the person selected, and `"this"` is that note. The MCP instructions
  tell an agent to read them when it is asked to "fix what I marked", and to
  reply and resolve when it is done.
- **Kept** in the project (`notes`, `nseq`; SPEC.md), so Save, the autosave,
  undo, the cloud tab and shared folders carry them; no relay change was
  needed: the tools come from the tab. A note follows its part by id and its
  face or edge by the labels of the features that made it (the refs of
  doc/refs.js): a part moved or turned takes it along, a plate made thicker
  takes its point up with its face.
- Tests: `test/notes.test.html` (targets, serialising and checking, following
  a part, a face, an edge and a linked copy, the version of the model, where
  the bubbles go) and `tools/e2e_notes.py` (by hand at 1440 px, the agent's
  commands, a face and a part that are gone, undo, the file and the
  autosave, a phone at 390 px with touch, and with Node a shared folder read
  and answered from another tab). `tools/browser.py` takes `CHROME_FLAGS`
  (SwiftShader where headless Chrome gets no WebGL).
- A real round (on the published page, through the public relay): a separate
  Claude agent, told only "In CoreCAD, fix what I marked.", called
  get_state, list_notes, edit_feature (the shelf board 4 → 6 mm), edit_part
  (its description), screenshot and edit_note (a reply, resolved), in 19 s;
  the brackets, and a resolved note on one, untouched.
- A review by another model family (Codex) at 390 and 1440 px, light and
  dark, found: a point on a round edge went to the edge's middle; a point
  left in the air when its face was made smaller; an open note written into
  the next project after load_document; a linked copy's `use` acting on the
  original, and unlink_part losing the note. All fixed the same day (`off`,
  `linked_copy_of`, notes moved with unlink_part, the page forgetting its
  notes when another project is opened), and bubbles keep off the bar over
  the view, a reply typed before Show is kept, + in the drawer closes it.

## The bar and the joints, in the headset (2026-12-05)

The owner, of the engine in the headset: it would be good to have the view
menu there, to choose Joints and the rest. And then: how is the cut
controlled there, its plane and its depth; some help in the interface is
probably needed too. And, having tried it in the headset: it works well in
general, but choosing the plane of the cut is not intuitive and awkward to
control; do it some other way. And of the way that came then: better, but
the big arrow hides much of the picture, and things are hard to see. And
the day after: could we not just use the thumbstick, back and forth? And:
there should be a quick reset of the size in the menu, too.

- **The plate.** Under the model, on the side of the head and facing it,
  stands a plate with the switches of the view's bar and, at its end, the
  headset's own two: **?** (the help, below) and **1 : 1**. On the page
  itself: Dimensions, Measure,
  Section, X-ray and, where the model has joints, Joints. On the watching
  page: Section, X-ray, Joints, as its bar has. A hand's ray that meets the
  plate ends there with its dot, the switch under it is lit, and the trigger
  sets it: the model behind is neither pointed at nor chosen. A switch is
  the button of the bar (`xrButton(id)` runs the same action), so the plate
  and the bar always agree, and B or Y and the plate's X-ray are one
  switch. Section cuts the model through its middle along the origin plane
  most square to the way it is looked at, the head's side away
  (`cutThrough`), and makes it whole again; A or X is the same switch. The
  plate goes with the model, gently, and is as big to the eye wherever the
  model stands: 20 mm high at half a metre.
- **1 : 1** (2026-12-06, asked for by the owner: a quick reset of the size
  in the menu). The switch is set while the model stands at its real size.
  While it does not, the size it has is said beside the switch ("2.5 : 1"),
  and the switch puts the model back at its real size where it stands: its
  middle stays, and the way it is turned (`standReal`). The stick pressed
  does more: real size, and in front of the head again. A hand that holds
  the model keeps it as it is. The page is not told: the size is the
  headset's.
- **The joints.** The joints whose handles the page shows (those of the
  chosen part, or all with Joints) have them in the room: a ring round the
  axis, 35 mm in radius, or an arrow along it, 60 mm long, the chosen
  part's own a third bigger; the same size whatever size the model stands
  at, and drawn over the model. A ray within 14 mm of one ends on it, the
  handle is lit and a small plate says where the joint stands. With the
  trigger held the part goes with the ray: round a ring by the angle the
  ray goes round the axis, in whole degrees (seen from the side: pulled
  along the ring, its radius a radian), along an arrow in tenths of a
  millimetre. That is `view/joint-hand.js`, which is for a ray what
  `view/joint-handle.js` is for a pixel: the same turn for the same rays
  (tested). The value goes the way a drag on the watching page goes
  (`seat.joint`, or the `joint` input through the relay), so limits, loops
  and the one undo step are the tab's. The ray ends where the handle was
  taken hold of, moved as far as the part really went. A grip (the model is
  taken hold of) lets go of the joint.
- **Which comes first** for a ray: the plate or a joint's handle, whichever
  it comes to first; then the model.
- **The cut.** At first the hand was a knife (A or X held: the palm chose
  the origin plane, the hand's place the depth), and after the owner's
  second question the hand said where it cut. In the headset that was not
  intuitive, and awkward to control. The knife is gone; a cut is placed as
  on the screen, and in one way only:
  - *Its plane.* While the model is cut open the plate has a second row
    under the switches, as the bar on the screen has: "Cut along", **XY**,
    **XZ**, **YZ** (the one it lies along is set) and **Flip**, the other
    half. A plane set there cuts through the middle again, the head's side
    away, as the bar's does. The row comes and goes with the cut; the
    switches above it do not move.
  - *Its depth.* The stick, pushed sideways: the cut goes along its axis
    in whole millimetres, inside the model, as fast in the room whatever
    size the model stands at: 80 mm a second with the stick all the way,
    slowly near its rest (the square of how far it is pushed), nothing
    within 0.3 of the middle (`stickSpeed`). Up and down the stick sizes
    the model, as before; whichever way it is pushed more is what it does.
    Which way a push to the right takes the cut is settled when the push
    begins (`stickWay`): to the right in the room where the cut's axis
    goes across as the head sees it, else away from the head, deeper into
    what is looked at. While it moves, and a second after, the cut says
    where it is ("y = 30 mm") beside the model, in its own plane
    (`besideCut`: to the right as the head sees it, or above the model
    when the cut is seen from its edge). Nothing stands on the cut.
    Two ways came before this one. An arrow on the cut, in the middle of
    the model where the screen has its arrow, taken hold of with the
    trigger, the cut going as far as the hand: better than the knife, the
    owner found in the headset, but the arrow hid much of what the cut
    shows. The same arrow, smaller, beside the model: and then the owner
    asked whether the stick could not simply do it. Back and forth it
    sizes the model, so the owner chose sideways, and the arrow went: one
    way to place a cut.
  - A or X cuts the model open through its middle and makes it whole
    again, at once (it was held for the knife, and tapped for whole).
  - The view tells the headset the cut it shows (`view.section` hands the
    half on, `sectionOf` reads the section back from it), so a cut made on
    the screen, by an agent or in the tab a page watches has its row and
    its arrow too. What a hand does comes back as `xrSection`, as before.
- **Help.** The plate's last switch, **?**, is the headset's own, not the
  page's. Under the switches it lists what the hands do: trigger, grip,
  grip and trigger, stick, A or X, B or Y, the plate, a cut, a joint. It
  is there
  the first time; put away, it stays away in that browser
  (`corecad.xr.help`). The list has an × in its corner that puts it away
  (the owner: one should be able to close the help too; ? did it, and
  nothing showed that), and ? brings it back. The switches stand where they
  stood when it comes or
  goes; a ray ends on the list too, and chooses nothing through it. The
  words are written once (`HANDS` in `src/view/xr.js`): the watching page's
  list, read before the headset shows the model, is made from them.
- `view.xr.menu(items)` and `view.xr.joints(list)` say what the headset has
  besides the model; `xrButton(id)` and `xrJoint(part, value, done)` come
  back. `corecad.headset` (and `corecadView.view.xr.room`) say where in the
  room a hand has to point, for the tests.
- **A headset that is not there** (`test/headset-standin.js`): enough of
  WebXR for three.js to hold a session on the real page of a headless
  browser and to draw it, with one eye, to the page's canvas; the head, the
  hands, the triggers and the buttons are played. `tools/e2e_headset.py`
  opens the page as a visitor does (the engine), enters the headset, puts
  the help away and brings it back, sets Joints on the plate, turns the
  crank a quarter turn by its ring (the rod and the piston follow), pulls
  the piston 10 mm by its arrow (the crank follows), undoes both, makes the
  model whole and cuts it again with A, sets the cut's plane and Flip on
  the plate (the bar on the screen follows), moves the cut 16 mm with the
  stick, back a little, and then to the end of the model, sets every
  other switch, sizes the model with the stick and puts it back with 1 : 1.
  `tools/e2e_view.py`
  does the same on a watching page, through the relay: Joints, the flap
  turned in the tab, X-ray, Section, the cut's plane and the stick. Unit
  tests: two new in `test/seat.test.html` (the mathematics of a hand on a
  handle against the screen's; a played session with the plate, its help,
  the cut's row and the stick, a ring and an arrow), and `cutThrough`,
  `stickSpeed`, `stickWay`, `besideCut` and `sectionOf` on their own.
- Looked at in the stand-in's pictures: the plate reads the right way
  round, its lit and set switches, the rings and the arrow on the engine,
  the dot and the value at the hand's ray, the help under the switches, the
  cut's row, and what the cut says beside the model while the stick moves
  it, on each of the three planes.
- **In a headset.** The owner tried it in one (2026-12-05, with the plate,
  the help and the knife as they then were): it works well in general;
  choosing the plane of a cut did not (above).
  What that try said nothing of: whether the help's letters are big enough
  (6.5 mm at half a metre, the smallest there), whether the help is in the
  way, whether 14 mm is the right reach for a ring, whether a joint that
  is held follows the hand steadily enough (it is not smoothed as a held
  model is).
- **The stick for the cut and 1 : 1, in a headset** (2026-12-06): it works
  quite well, the owner finds. What that said nothing of, one by one:
  whether 80 mm a second and the slow start suit a thumb, whether a push
  to the right goes the way one expects for a cut that faces the person
  (deeper), whether a stick pushed for the size strays into the cut or the
  other way, and whether 1 : 1 should leave the model where it stands (as
  it does) or bring it in front of the head, as the stick pressed does.
  What was seen there: a face that lies in the plane of the cut flickered
  ("Looking inside", "A cut that lies on a face").
- Not done: the numbers on the model cannot be changed from the headset
  (Dimensions shows them); Fit and the standard views have no meaning
  there. Hands without controllers pinch for a trigger, so the plate and
  the handles should answer to a pinch; they have no grip, A or B, and
  nothing of it is tried.

## An engine to open with (2026-12-05)

The owner: it would be fun to show the engine example at once, as what the
page opens with, so that there is something fine to look at.

- **What opens.** A browser that keeps no project (nothing under
  `corecad.autosave.v1`) fetches `assets/engine.corecad` and opens it: the
  single-cylinder engine of the film, eight parts, its crankshaft, rod and
  piston a loop of joints, the crank turned 50°. It is shown cut open along
  XZ, from the home corner. Until now such a browser opened on the empty
  project and its start screen; that is one **New** away.
- **It is a project like any other**, not a picture: the person turns it
  (Joints), closes the cut, changes a size, exports it, asks an agent about
  it. But nothing in it is theirs until it is changed (`asItCame` in
  `src/app.js`), and while that is so:
  - the browser keeps no project (`store.open(doc, false)`), so the next
    visit has the newest example, and "An example" stands where "Saved in
    this browser" does;
  - **New** leaves it without the dialog that asks about the autosave, and
    Folders opens a shared file over it without asking;
  - a note in the corner of the view says what it is, how to close the cut
    and turn it, and that New starts one's own project (its × puts it away);
  - the tab keeps the page's own title, for a search engine.
  Changed, it is the person's project: kept, named in the tab's title, asked
  about before it is replaced.
- **The cut goes with it**: the project that comes after the example (New,
  a file opened, an agent's `new_document`) is whole.
- **New offers it too** (the owner, the same day: to be able to choose it at
  New as well). The dialog of New has a fourth button, **The example**: it
  opens the example as a first visit does, in place of the open project.
  What the browser kept of that project is forgotten then, as the dialog
  says of a new project: a reload has the example again. Where the file
  cannot be fetched the project stays, and the page says so. It is a button
  of the page, not a command: an agent has `load_document`.
- **An agent** reads in `get_state` what it is: the project's description
  says that it is the example CoreCAD opens with, not the user's own work,
  and that `new_document` starts an empty project; each part says what it
  is. The instructions the tab sends to a client could not say it too: they
  are 3952 characters, and the relay keeps 4000.
- **Where it does not come**: with `?test` in the address (the tests start
  from the empty project), with a link to a shared file (`#shared=`), where
  a kept project could not be read, and where the file cannot be fetched
  (offline): the page then starts as it did.
- **The file** was made with the commands, as an agent makes a model (the
  script of the film, 116 commands with the descriptions), and written with
  the page's own `serialize`. It is 75 kB. To change it: open it in CoreCAD,
  change it, Save, and put the file back. Each person's copy gets an id of
  its own when it opens.
- **A kept project is seen whole when the page opens.** It was shown at the
  size of the empty view until the first change (an engine filled the view
  with one corner of its crankcase); `fitNext` now starts true where the
  browser kept something.
- It builds in about 2 s on the development computer (4 cores), after
  the kernel has loaded; the view is empty until then.
- Tests: `test/example.test.html` (the file is a project that says what it
  is, its sketches solve, its loop is closed, the kernel builds every part);
  `tools/e2e_example.py` (the page as a visitor opens it: the engine, the
  cut, the note, nothing kept; New without asking; the example chosen at
  New, from the empty project and from a kept one; changed and kept, and
  seen whole after a reload; an agent's `new_document`; no example in a
  test, with a link, or without the file). Looked at by eye: light and dark,
  a phone's width, a laptop's height, the dialog of New.
- Not looked at: a real phone (how long the engine takes to build there).

## Light or dark (2026-12-05)

The owner: a dark mode would not be a bad idea. CoreCAD now has one, on all
three pages (the tab, the page that watches, the page after signing in).

- **Which one shows.** Dark where the device asks for it
  (`prefers-color-scheme`), light elsewhere, until the person chooses with
  the half-filled circle in the top bar (`data-action="theme"`, a switch of
  the page like the origin planes: not a command). The choice is kept in the
  browser as `corecad.theme`, for every page; choosing what the device has
  takes the choice away again, so that the page follows the device. Another
  tab follows at once.
- **The styles.** Every colour in `style.css`, `view.html` and
  `signed-in.html` is a pair: `light-dark(light, dark)`. The light colours
  are the ones that were there: the light page is the same picture as
  before, compared pixel by pixel on seven screens. `tools/pair_colours.py`
  made the dark ones and makes them for a new colour: the same hue with the
  lightness turned over (paper near black, ink near white, what lies between
  at its distance from the paper), a colour that signals kept bright, a
  shadow kept a shadow and made stronger, the greys given a little of the
  page's teal. A few were then set by hand (the backdrop of a dialog, the
  light in the middle of the view). `tools/run_tests.py` refuses a colour
  that stands alone. `--white` is now `--surface`.
- **What a script draws.** `src/theme.js`: `shade(light, dark)` is asked
  while drawing, `onTheme` draws the view again at a change. The grid and
  the origin planes, the sketch's inks, the plates of the numbers
  (`annotate.js`: `tones`, read while drawing, so that a plate is still the
  same object and `kindOf` finds its name), the edges of a see-through body
  (light on the dark page). The solids keep their colours and their light.
- **Left light on purpose.** A drawing: the sheet is paper, as it will
  print (`.sheet-paper { color-scheme: light }`), and what is exported does
  not know of the theme. The QR code.
- **A picture of the view** (`screenshot`, what an agent looks at) is as
  the person sees it: on the dark page it is dark.
- **A browser without `light-dark()`** (Safari before 17.5, Chrome before
  123) would drop every colour. `src/theme-first.js`, a plain script in the
  head of each page, gives it the styles again with the light colour of each
  pair; it stays light and has no button. The same script says the theme
  before the page is first drawn, so a chosen theme does not flash.
- Tests: `test/theme.test.html` (the choice and what is kept, a style and a
  drawn ink changing together, another tab, the first script with and
  without `light-dark()`). Looked at in dark by eye: the start, a sketch
  being drawn, a feature's panel, sizes, help, export, colour, a drawing,
  Connect, Folders, a section and X-ray of the film's engine, a phone's
  width, the watching page.
- Not done: a dark sheet for drawings on screen (by choice). Not looked at:
  a headset (its browser may ask for dark: the marks then take their dark
  inks), Safari, a real phone.

## Joints from higher up, every joint at once, joints from the watching page; dialogs on a phone (2026-12-04)

The owner, after trying the cloud: joints should show when a part higher in
the tree is chosen, perhaps with a way to show all of them to move them
easily; the page that watches the tab should move joints too; some dialogs
need fitting to a phone (Folders, in a picture), and all are to be gone
through.

- A part chosen shows the handles of its own joint and of every joint under
  it (smaller, fainter until the mouse is on one), and its actions have a
  slider and a number for each of those (`Joints in it`). **Joints** in the
  view's bar (there only where the model has joints) shows every handle,
  whatever is chosen. The handles of hidden parts are not shown.
- The handles are `src/view/joint-handle.js`, used by the tab and by
  `view.html` alike. The tab sends a watching page every joint as it stands
  in space and whether it shows it (`joints`, api/mirror.js); the page draws
  those the tab shows, or all with its own Joints, and a drag there sends
  `joint` { part, value, done } as it goes and when it is let go. The tab
  moves the part as under its own mouse, inside its limits, and keeps it as
  one undo step; a joint in hand in the tab goes first, and one whose page
  goes away mid-drag is kept where it got to after 5 s. Not in a headset:
  its view has no handles.
- Dialogs on a phone, all ten looked at, at 390 x 844: Folders is one
  column below 980 px wide (the bar stays on top with the path on a line of
  its own, Close stays at the foot; at Home the sign-in and Paste a link come
  first; under the list, what is chosen: its versions, its links, making a
  link, which a narrow window did not show at all before), and fills a
  phone. The name gets the room in its rows. A tap on a chosen row opens it
  on a touch screen (there is no double click there). A box to tick in a
  dialog is as big as it is (it was as wide as the dialog in Export). A
  dialog's buttons fill their rows on a phone.
- Tests: `tools/e2e_joints.py` (the frame chosen: the door's and the
  button's handles, the door dragged and stopped at its limit, its slider in
  the frame's actions; Joints with a part with no joint chosen),
  `tools/e2e_view.py` (a flap's ring dragged on the watching page turns it
  40° in the tab, one undo step; Joints there).

## The work goes on in the cloud when the tab is away (2026-12-03)

**Since relay 0.6.0.** The 24-hour limit below was part of
the original design. The host now keeps the model and private cloud exports
unencrypted until deletion. A resting address retains its copy. The tab requests
deletion of its copy when you disconnect, get a new address, turn off cloud
work or sign out. Since relay 0.6.1 a request made while the cloud service
is off waits until it is back, and a copy deleted under Your cloud copies
takes its address with it, so a tab that missed the deletion cannot make
it again (t603, t604).
See [the bridge](../bridge/README.md) for the current protocol.

The owner: when the tab is closed or loses contact (out of focus, the
computer asleep, a phone running another app), the agent's modelling should
go on on the server; perhaps with the kernel rewritten in Rust. Not
rewritten: the kernel is OpenCascade compiled to WebAssembly already, and
the owner chose a Node service with CoreCAD's own code over a headless
browser and over a rewrite; open to anyone with an address, as CoreCAD is;
the project kept at most 24 hours after the tab.

- The cloud tab (`bridge/cloud/`): `src/store.js`, `src/api/commands.js` and
  the kernel worker run unchanged in Node (a Worker on worker_threads, the
  CDN's packages from `node_modules` at the same pinned versions, an
  in-memory localStorage). The kernel loads in 0.3 s; a plate made with four
  commands came out at 28,800 mm3, as in the page.
- Relay 0.4.0: `took`, `doc` (and `doc` with an answer), `hidden`, `back`,
  `forget` from the tab; `away` and `cloud` to it; `ready` says whether the
  relay has a cloud. Handover and giving back as in `bridge/README.md`, "The
  cloud".
- The page: on unless turned off, in the Connect dialog (which says what the
  server then keeps). Disconnect and New address request deletion. The
  work from the cloud comes as one undo step with a note.
- The same day, before it went live, the owner: for signed-in people only
  ("a premium feature"), with the model kept on the server so that a
  process can stop sooner and start again from it. So: the tab sends its
  sign-in in the hello and the host says who it is (`options.identify`);
  the relay writes each kept project to a file named by the SHA-256 of the
  code (`options.keepDir`) and reads them back at the start; 10 projects
  and 32 MB a person; a process idle 2 minutes stops. Not signed in, the
  Connect dialog offers the sign-in instead of the choice.
- Found when vibedit.app took relay 0.4.0 (with the cloud off; its Node is
  18): on a Node without the permission model the pool ran its processes
  without it. Now it refuses (throws at the start), and `CORECAD_NODE` may
  name a newer Node for the processes alone. A test checks that a process
  can read the checkout, nothing outside it, and start no process.
- Tests: `bridge/test/cloud.test.js` (eight: a closed tab, a tab that does
  not take a call, a hidden tab that took one and froze, forget, the copy
  expiring, no sign-in or a forged one, a restart from disk with no code in
  the file, the oldest of a person's projects going), `bridge/test/cloud-tab.test.js` (the real cloud tab), and
  `tools/e2e_bridge.py` with the local relay's cloud: the tab closed, an
  agent adds a part, the tab reopened has it as one undo step (signed in
  with a dev sign-in; before that, the dialog offers the sign-in); the tab
  frozen by Chrome (`Page.setWebLifecycleState`), the cloud takes the
  command and the woken tab gets it; turned off, the agent waits for the tab.
- Not done: the cloud tab draws nothing, so a headset or phone watching the
  tab sees nothing of the cloud's work until the tab is back; and a change by
  hand in the second before a tab freezes may not have been sent (it is in
  the tab's undo history after the cloud's work comes back).
- Live only when vibedit.app runs relay 0.4.0 with a cloud: until then the
  page sends nothing (the relay does not offer it) and the dialog does not
  show the choice.

## The start screen goes when the agent comes (2026-12-03)

The owner: the connection steps should go away once an agent has actually
connected, and be closable by hand. The start screen is now put away when
an MCP client comes to the tab (the relay's `seen` after tools/list, or a
first command), with a note "Your agent is connected: ask it for a part.";
and by its × (Connect in the bar keeps the connection, the toolbar the
tools). A new project brings it back, unless an agent is at work.
`tools/e2e_bridge.py`: the × puts it away, a new project brings it back,
and it goes once the client has listed the tools.

## On a phone (2026-12-03)

The owner, from a phone: not a target, but it should not look wonky. The
bar of the page's actions made the page wider than the screen, so a phone
showed it zoomed out with an empty strip at the right, and the address box
on the start screen was squeezed to nothing. Under 760 pixels the bar of
actions and the view bar now scroll sideways (every button is still
there), the address and its button wrap, and an empty project leaves the
tree out (it comes back with the first part), so the start screen has the
width. Checked in a 400-pixel window: the page is as wide as the window.

The same evening, from the phone again: an agent can do the CAD from a
phone, but the tree took nearly the whole screen and the model could not be
turned. So:
- **Fingers** (`src/view/viewport.js`): one finger turns the model, two
  pinch to zoom and move it, a tap is a click where the finger went down
  (it chooses, and points). In a sketch, while moving a part and on a
  joint's handle or a cut's arrow (`touchDraws`), one finger is the mouse,
  as before.
- **The tree is a drawer** under 760 pixels: put away, opened by the ☰
  button at the left of the bar, over the view; a touch on the model closes
  it. The view has the whole width.
- **Connect first** in the bar on a phone, where an agent matters most.
- `tools/e2e.py` ends on a phone (390 by 844, touch): the page as wide as
  the screen, the drawer opened and closed, one finger turning the model,
  two zooming it, a tap choosing a face.

Not checked on a phone itself: whether a phone's browser keeps the tab
connected while the agent's app is in front.

## Found and shared (2026-12-03)

The owner: make the pages friendly to search engines and to links shared.
`index.html` says what CoreCAD is now (CAD an agent drives over MCP) in its
title and description, has a canonical address, Open Graph and Twitter
cards with a picture (`assets/og.jpg`, 1200 by 630, made from a screenshot)
and a schema.org WebApplication. The tab's title stays the page's own while
the project is Untitled (a crawler sees that), and is the project's name
after. `view.html` (it needs a tab's code) is noindex, as `signed-in.html`
was. The robots.txt and the sitemap of the project pages are at the root
site (`h0bb3.github.io`), with the log's own sitemap.

## Any agent, and the address with Copy (2026-12-03)

The owner: the start screen should take in other agents, and it was not
clear what the address of the tab is: a Copy button. A first try listed the
agents with each one's menus and commands; the owner: those go out of date
at once, let the agent work it out. So:

- The start screen shows the address from the first moment (it is made in
  the browser before any connection). **Copy for your agent** copies it
  with a note: a CoreCAD tab, a remote MCP server (Streamable HTTP, no
  sign-in) at the address; add it as "corecad" if you can, else say where
  it goes in the app you run in; it works while the tab is connected.
  Copying connects the tab (**Connect only** for an agent that has the
  address already); **copy the address only** for a connector's field.
- The Connect dialog has the same Copy for your agent; the wording says "the
  agent" where it said Claude. No agent's menus or commands are named on the
  page.
- `tools/e2e_bridge.py`: the address before connecting; what is copied (the
  address, and that it is an MCP server); copying connects; the address only.

A GET of the address still answers 405 (`relay.js`, as the MCP
specification has it), so an agent given the bare address and nothing else
learns nothing from opening it. Not changed: the note copied with it says
what it is.

## Folders: a file explorer, and signing in (2026-12-03)

The owner: shared folders need a proper interface, a file explorer, there
when signed in. Asked before it was made, and decided by the owner:
signing in gives the page a key for the store only (a pull request in
vibedit), and the links a person keeps are kept on the store **where the
server can read them** (chosen over a passphrase, a QR pairing of devices,
or this browser only), so that signing in anywhere has everything.

- **Folders** (the bar's Shared button, renamed; `src/share/explorer.js`,
  replacing the Shared dialog): a file explorer in a large window. Left:
  the account (Sign in, who, the space used, Sign out), Home, My folders
  (owner links), Shared with me, a field for a link. Middle: back, forward,
  up, the path, a filter; the buttons for here and for what is chosen; the
  list (name, version, changed; at Home access and where kept); the bin
  shown or not. Right: what is chosen, with its versions, its links (made
  with a note, taken off after a second click) and where it is kept. Double
  click and Enter open, Backspace goes up, F2 renames (in the row), Delete
  puts into the bin, a right click gives the same buttons as a menu. Forms
  in place for New folder, Save project here, New top folder. Opening a file
  over a project that has something in it asks a second click. Several
  links to one folder are one place, with the link that does most; Forget
  forgets them all. Everything still goes through the commands.
- **Signing in** (`src/share/page.js`): Sign in opens
  vibedit.app/CoreCAD/folders?signin=<state>; after the person's click
  there, vibedit sends a token for the store only (aud `corecad-store`, 30
  days) to `signed-in.html`, which keeps it only when the state is the one
  this browser made, and the tab hears of it (a storage event). Signed in,
  the page reads the person's places from the store, gives it the ones of
  this browser it lacks, and keeps new ones there as they come.
- **The store** 0.2.0 (`bridge/store.js`): `places`, `places-add`,
  `places-remove` for a signed-in person; a top folder deleted for good
  takes its places along. The relay's host (vibedit, pull request #4):
  `POST /CoreCAD/signin`, the sign-in question on the folders page, and
  `tokens.verify` refusing a token with an `aud`, so the CoreCAD key reaches
  nothing else of the account. Merged and deployed the same day (store
  0.2.0 live, its tests 84 of 84 on the server); Folders offers Sign in only
  when the store says 0.2.0 or later.
- **Commands**: `list_shared` without a link lists the places and who is
  signed in; `add_shared_folder` without `in` makes a top folder for the
  person signed in. No new commands; signing in is the person's alone.
- Tests: `bridge/test/store.test.js` (22: places kept, brought up to date,
  forgotten, theirs alone, refused unsigned, taken along with a deleted top
  folder). `tools/e2e_share.py`: Folders by hand (a folder by the keys, the
  project saved there by the form, imported, a view link with a note, F2,
  Delete, the bin, the menu of a right click, Restore, a double click, a
  file opened over a project asking twice, a page opened with a link), and
  signed in (`signed-in.html` refusing a state it did not make, places kept
  for the person and readable in the store, a top folder without a ticket,
  the same places in a browser that had none, a top folder made in Folders,
  signed out). vibedit: `test/corecad-store.test.js` (the key works on the
  store, not on `/api/me` nor for another sign-in).

Not verified: a whole sign-in through the real vibedit.app and Google (it
needs a person's account); a window that went through the Google sign-in
closing by itself.
The key and the links sit in this page's storage, where the page's other
scripts (its CDNs, the page counter) could read them, as the links in this
browser could before.

## The agent first (2026-12-03)

The owner: the agent connection should be the first thing met on opening
CoreCAD, and say that CoreCAD works best with one.

- **The start screen** of an empty project (`#welcome`) leads with it:
  "Say what you need. Watch it take shape.", a line saying CoreCAD works
  best with an AI agent at the controls, and the three steps in a box:
  **Connect** this tab (the button connects at once; the status under it
  says what the relay answered), add it to Claude (the address of the tab
  with **Copy** once connected, and **Copy the command** for Claude Code:
  `claude mcp add --transport http corecad <address>`), ask for a part. The
  planes are still there, smaller, under "Or start by hand". Nothing
  connects by itself: as before, only the person's click does.
  (`renderStart` in `src/app.js`, drawn again only when the status or the
  address changes.)
- Where no relay is offered (`BRIDGE_LIVE` false and no `?connect`), the
  start screen is the old one, with the planes only.
- **The Connect button** in the bar stands out while the tab is not
  connected (the accent colour); connected, it is as before.
- The Connect dialog and the help (?) name Claude Code, and the help begins
  with "CoreCAD works best with an agent".
- A short window (under 820 px high) gets a tighter start screen.
- Tests: `tools/e2e_bridge.py`, a new first step: an empty project offers the
  connection, no address before the click, the address after it is the
  tab's, every control has a title; the start screen gives way when the
  agent makes a part.

## Views lined up, sizes moved, the sheet zoomed (2026-11-28)

The owner: views must be lined up with each other; sizes moved and taken off
by hand; zoom and pan on the sheet. (The scale in the bar answered "a way to
make it fit": they had not seen it.)

- **Lined up** (`align_view`, `align` on a view): a view lined up with
  another that shares its across direction (the top view under the front
  view) or its up direction (the side views beside it) takes the coordinate
  that puts each point of the part on the same line, from the middles of the
  two views' lines (`atOf` in `layout.js`), and keeps its own the other way.
  So it goes with the other view, and stays lined up when the model changes.
  `move_view` keeps the lined-up coordinate as it stands, and freeing keeps
  the view where it stands. By hand: a view placed (its outline under the
  pointer) or dragged within 6 mm of such a line snaps to it, with a dashed
  guide, and is lined up when dropped (two commands, two undo steps); *Lined
  up with* in the help line of a selected view. A view moved to another
  sheet is freed, and those lined up with it; a view taken off frees those
  lined up with it.
- **Sizes moved** (`edit_drawing_dimension { at }`, `offset` on a size, kept
  from the middle of its view): the dimension line runs under the number,
  and on under it past an end; a leader goes out to it; an angle's arc
  through it. A moved size still takes its level, so the others do not jump.
  By hand: the number is dragged; *Put back*; *Take off* in the help line
  for anything selected (Delete did it before, but nothing on the page said
  so); the bar's Delete is now **Delete drawing**.
- **Zoom and pan**: the wheel zooms about the pointer (to a twentieth of the
  sheet at most), a drag on empty paper or with the right or middle button
  moves it, **Whole sheet** shows all of it. Clicks find the same things
  zoomed. The help line now lies over the top of the paper instead of
  pushing it down: it moved the paper under a drag that started by selecting
  something.
- 56 commands (`align_view`).

Verification: `test/drawing.test.html` (20 tests; new: lined up and going
with the other view, what cannot be lined up, freed when the other goes or
moves to another sheet; a size put by hand with its line under it, a leader
out to it, going with its view). `tools/e2e_api.py`: by command (lined up,
moved along its line only, refused for an iso view and for a loop) and by
hand (a view placed near the line, a view dragged near it, a number dragged
12 mm, *Take off*), the wheel about the pointer, panning both ways, a click
on a view when zoomed. Screenshots looked at.

Not verified: a touch screen (pinch to zoom is not there), lining up a
section by hand when its cut part is narrower than the part (the outline
under the pointer is the whole part's).

## Drawings that fit, thread sizes, datums and tolerances, sheets (2026-11-28)

The owner answered question 8: all of them, and no more questions of the
kind "what next, in what order": do them. And, placing views by hand: there
must be a way to make a view fit.

- **Fitting.** `add_drawing` starts at the largest scale of ISO 5455 at which
  the front view, the top view below it and the view from the left beside it
  fit A4 with room for sizes, the top view clear of the title block
  (`fittingScale` in `layout.js`): 1:1 for a plate of 60 × 40 × 10, 1:2 for
  a beam of 300. The paper and the scale are now in the bar of the sheet (out
  of the Sheet… dialog, so there is one place for each); a smaller scale
  shrinks every view round where it stands. While a view is being placed its
  outline follows the pointer (from the boxes of the part's bodies), red when
  it would reach past the frame, and the help line says its size at this
  scale and that a smaller scale makes it fit. The bar says when a view does
  not fit the frame; `get_drawing` gives each view `crosses`: the frame, the
  title block, another view.
- **Thread sizes.** A pick of its own, `{ thread: "f7" }` (the revolve with a
  rise), sized across its major diameter from the side or with a leader along
  its axis, written M30×3.5 (ISO 965), its tolerance class after a hyphen
  (M30×3.5-6g), -LH when left-handed. By hand: **Size** on the thread's
  lines (they come before the faces near them), then Enter. The kernel's
  drawing build now says which feature a thread is, its pitch and its hand.
- **Datums** (ISO 5459, `add_datum`) and **geometric tolerances** (ISO 1101,
  `add_geometric_tolerance`), on a face seen as a line or on a dimension
  (the axis or middle plane of what it sizes). The fourteen characteristics
  each have their symbol drawn as lines (Helvetica has none of them); which
  refer to datums is checked (form never; orientation, location but
  position, and run-out always). On a face they stand out past the sizes on
  that side; on a dimension in line with an end of its line (a datum at the
  start, a frame at the far end, past the number when it stands there), or
  after the number of a diameter. By hand: **Datum** and **Tolerance** in
  the bar; a click on a face line or on a size's number. A round face seen
  from its side now counts as a line (its upper outline), for surface
  symbols too. They are placed after every view of the sheet is drawn: each
  steps further out (or, on a size, to the other end of its line) until it
  is clear of the sizes and their lines, the symbols, the other views, the
  title block and what is placed already; when nothing is clear, the least
  crowded place. Sizes on a side a cutting line runs out to now start a step
  further out, past its letter (they stood on it).
- **Sheets.** `sheets` on a drawing and `sheet` on a view (left out: one,
  the first). Each sheet its own page with its frame and title block (SHEET
  2/3); the revision table and the notes on the first; a section or a detail
  on another sheet than its view says CUT ON SHEET 1 / FROM SHEET 1, and the
  cutting line SHEET 2. The PDF has a page for each; `screenshot` takes a
  `sheet`. By hand: the sheet box in the bar (*Add a sheet*, *Take off sheet
  3* when it is empty), *Move to* for a selected view.
- 55 commands (`add_datum`, `add_geometric_tolerance`).

Verification: `test/drawing.test.html` (18 tests; new: the fitting scale,
two sheets with a section across them and a PDF of two pages whose
cross-reference table is right, what views cross, thread sizes and their
text, datums and frames on faces and on sizes with where they stand and
none on another, what is refused, what goes with a removed size or view). `tools/e2e_api.py`: by
command and by hand for each (the outline red at 1:1 for the beam, gone at
1:2; M30×3.5 by a click on the crest; a datum and a parallelism to it by
clicks and typing; a view placed on sheet 2 and moved to sheet 1; a sheet
added and taken off). Screenshots looked at: the frames, the datums and the
thread sizes stand where they should.

Not verified: frames and datums on slanted faces (they stand 10 mm out,
along the normal, then further), a sheet so full that nothing is clear, a
printed PDF of two pages.

## Details, angles, revisions, surface symbols, threads (2026-11-28)

The owner said to go on, in the order given: detail views, angles, a
revision table, surface symbols on single faces, threads drawn the standard
way.

- **Details** (`add_detail_view`): a view `look: "detail"` that shows the
  lines of the view it enlarges, clipped to a circle, at a scale of its own
  (`clipped` in `layout.js`); DETAIL B (5:1) under it; a thin circle and the
  letter on that view. A section can be enlarged too (its hatching is
  clipped with it). Letters are shared with sections.
- **Angles**: `add_drawing_dimension` between two lines of a view that are
  not parallel draws the angle with an arc round their corner, arrows and
  degrees (from the corner towards the middle of each line: a bevel of 45°
  on a block reads 135° to its top, the angle inside the part). Before, two
  faces at an angle were refused.
- **Revisions** (`add_revision`): a table on the title block, heads at the
  bottom and the newest row at the top; REV in the title block is the
  newest letter.
- **Surface symbols** (`add_surface_symbol`, ISO 1302): on a face seen as a
  line; on the face when it looks up, else at the end of a leader; a bar for
  material to be removed, a circle for none.
- **Threads** (ISO 6410): for a drawing the kernel builds a revolve with a
  rise otherwise (`threadForDrawing` in `features.js`, cached apart): joined,
  the band the thread fills, turned once (a plain cylinder at the crests);
  cut, nothing (the hole stays at the minor diameter). It reports where the
  thread is; the sheet draws thin lines at the root along it and three
  quarters of a thin circle seen from its end. A bolt of seven turns in two
  views takes 0.2 s instead of the helix's hundreds of edges.
- In the page: *Detail* in Add view (three clicks), **Surface** (a click on
  a face, its Ra, Enter), revisions in the Sheet dialog. 53 commands now.

Verification: `test/drawing.test.html` (13 tests: also clipping to a circle,
a detail at 5:1 with nothing drawn outside it and a size in it, a detail of a
detail refused, the angle at a corner, the revision table and REV, three
surface symbols of which one is on a face not seen as a line).
`tools/e2e_api.py`: a block with a bevel and a small hole: 135° twice, an
angle refused in the top view, a detail at 5:1 with Ø4 in it, two
revisions, a surface symbol, a symbol refused; by hand a symbol, a revision
added and one taken off in the Sheet dialog, a detail in three clicks; a
bolt drawn with its thread's outline at 30 mm and thin lines at ±12.3.

Not verified: a nut's thread on a drawing (built the same way: nothing is
added for a cut, and lines at the major diameter are drawn), and how the
thin lines look in a section through a thread.

## Section views (2026-11-28)

The owner said go for section views, the first of what professional
drawings have that these did not.

- **`add_section_view`**: a section is a view of the drawing
  (`look: "section"`, with the view it is cut from, `cut` horizontal or
  vertical on the paper, `through` a coordinate of space, `flip`, and its
  letter). Its directions follow from its parent's (`viewAxes` in
  `src/drawing/model.js`): a horizontal cut of the front view is seen as the
  top view sees, a vertical one as the right view sees; the plane is square
  to an axis of space (`planeOf`).
- **The kernel** cuts the part's solids with a half-space (a box of 100 m
  on the eye's side of the plane) before the hidden-line removal, draws no
  hidden lines for it, and gives the edges of the faces the plane made, in
  the view's own mm (`engine.views`, a look with `cut`).
- **The sheet**: the cut faces hatched at 45°, 2.5 mm apart, by crossings
  (`hatched` in `layout.js`: the outlines need not be joined or in order);
  SECTION A-A under it; on the parent view the cutting line, thin chain
  line with thick ends, arrows the way it looks, the letter at each end;
  centre lines only of what the cut kept. Letters by ISO 128-50 (no I, O, Q).
- **By hand**: Add view, *Section, horizontal cut* or *vertical cut*, a
  click on the view (near a hole the cut goes through its centre), a click
  where the section stands.
- What a click in a section can measure leaves out what the cut took away.
  A view taken off takes its sections with it. 50 commands now.

Verification: `test/drawing.test.html` (11 tests: also hatching inside
outlines and not in their holes, at 45°; a section of the plate through its
hole from above and through its centre from the right, their sizes, letters,
the cutting line, no hatching in the hole, a size in a section, a section of
a section refused). `tools/e2e_api.py`: a block with a blind hole, the
section by command with the hole's diameter and depth sized in it, a cut
that misses and a section of a section refused, a second section by hand
with the mouse, and the view taken off with its sections.

## Drawings by hand, and what a professional drawing says (2026-11-28)

Asked for, after the first drawings: "would be good for a human to decide
what to include in a drawing", and that a drawing "should contain what
professional drawings contain".

- **By hand**, through the same commands as an agent (so it is one undo step
  each, and refused with the same reasons): **Drawing** under a selected
  part; on the sheet **Add view** then a click where it is to stand, a view
  dragged to move it, **Size** then one or two clicks on lines of a view
  (`src/drawing/pick.js`: the faces and edges of the part as lines and
  circles on the paper; a face seen from its side before the edges along it,
  and of two in one place the one nearer the eye), a click on a number for
  its tolerance, Delete, **Sheet…** for paper, scale and title block, and
  **Delete** for the drawing.
- **The title block** has the fields of ISO 7200 now: title, drawing number,
  revision, date of issue, owner, drawn by, approved by, plus material,
  general tolerances, surface finish, project, scale, size, units, sheet
  1/1 and the projection symbol. The date is the day the drawing was made,
  kept, until it is given. **Notes** stand numbered above it. Empty fields
  are printed empty, for a pen: nothing is filled in by guessing (the
  general tolerance in particular is the owner's to state).
- **Tolerances** on single sizes: `edit_drawing_dimension` (±0.1,
  +0.2/-0, a fit such as H7 written Ø8H7). One way: a dimension is made by
  what it measures, its tolerance is given after.
- 49 commands now (`edit_drawing_dimension`; `edit_drawing` takes the
  fields).

Verification: `test/drawing.test.html` (9 tests: also the fields, empty
ones taken out, the notes numbered and broken into lines, tolerances
written after their numbers, and what a click in a view means: the side of
the plate rather than its edges, the top, the outline of a hole from its
side, the hole seen round). `tools/e2e_api.py`: the fields and tolerances
by command, and a drawing made entirely by hand with the mouse and the keys.

Not done: section views, detail views, angles, a revision table, surface
symbols on single faces, threads drawn the standard way (question 8).

## The scanner on the Quest: no camera, first try (2026-11-27)

The owner tried Scan the code in the Quest's browser: "This browser has no
camera that a page may use" (the browser answered NotFoundError or
OverconstrainedError to the one request the page made). What others write of
this browser: a page gets the passthrough cameras by plain `getUserMedia`
since Browser 40.1, but only with the site's "Headset cameras" permission
(the lock at the left of the address bar; or Settings, Privacy and safety,
App permissions, Headset cameras); without it only the camera that shows the
avatar is listed, and a request for a camera that looks outward is refused.
None of this has been seen here.

So the scanner (`src/view/scan.js`) now asks in every way: for a camera that
looks outward, then for any camera, then for each camera the browser lists
by name; a "no" from the person is not asked again. When the camera it was
given is the avatar's and another is named like one that sees the room, it
goes over to that one. And when there is none, it says what the browser
answered, which cameras it lists, and what to allow in a Quest, with a Try
again button.

Verification: `tools/e2e_view.py` with a stand-in for such a browser (the
outward request refused, any camera gives a blank picture, the camera that
sees the room only by name): the code is read. `test/seat.test.html`: the
sentences.

Not verified: on the Quest. The owner's headset turned out to be on Horizon
OS v74 with Browser 38.2 (its updates had been off), which is older than the
Browser that gives a page the headset's cameras (40.1 by what is written),
and its Software update page crashes. Until it is updated the scanner cannot
work there; the page that watches still does, from a bookmark.

Later, 2026-11-29: the owner updated the headset's system, and reports that
the QR code is read in the headset now.

## An address of its own (2026-12-23)

h0bb3.github.io is one origin for all the account's Pages sites, so a script
on any of them could read what CoreCAD kept in the browser: the tab's MCP code,
the sign-in, the links to shared folders and the project. CoreCAD now lives at
https://corecad.vibedit.app/, which no other site shares.

The old address sends a browser with nothing kept straight on, links and all.
One that has work there is asked to move it: a window at the new address shows
the names of what it is offered, and keeps it when the person says yes. The
project comes with what the cloud did while the tab was away. The MCP code and
the sign-in do not come along, since others may have read them. The cloud copy
under the old MCP address is deleted, and that address then does nothing. If
the copy cannot be fetched first, the person is asked, and it stays until they
delete it under **Your cloud copies**; the old MCP address works on it until
then. Nothing is removed at the old address before it has arrived, nor if it
was changed meanwhile.

Also: the pages have a Content-Security-Policy, and the visitor counter is
loaded at one version with its checksum. Relay 0.6.3 and store 0.2.1 refuse
values that are not text and malformed frames without ending the process, and
a save whose body the host has read already.

Verification: `test/move.test.html`; `tools/e2e_move.py`, both origins in one
browser with the relay and its cloud; the relay's tests, of which the new ones
fail on 0.6.2.

## Small faults of looks (2026-12-24)

- On a phone the bar of a cut ran out of the screen, with the number, **Flip**
  and **Whole** out of reach. It wraps to two rows now.
- A long tree pressed the row with PROJECT and mm flat against the toolbar.
  It keeps its height, and the tree scrolls.
- The watching page said that the Connect dialog shows a code. It says now
  that the tab must be connected and **Show code for the watching page** chosen.

Verification: `tools/e2e_example.py`, at 320, 390 and 700 px and on desktop.

## Tab passes the closed tree (2026-12-25)

In a narrow window Tab went into the tree of parts while it was put away, on
to buttons outside the screen. The closed drawer takes no focus now. Open, or
beside the model in a wide window, it is reached as before. When it is put
away with the focus in it, the **Parts** button gets the focus. A window made
narrow while a number is typed in the tree opens the drawer and keeps the text.

Verification: `tools/e2e_example.py`, with Tab and Shift+Tab at 700 × 820 and
390 × 844, also while the drawer slides, and a window made narrow with the
focus in the tree; `tools/e2e_numbers.py`, the same with a number half typed.

## Measuring between two things with a finger (2026-12-25)

A finger has no Shift, so on a phone there was no way to the second thing.
After a tap on a face or an edge the note under the view bar now has a button,
**Measure to another**. The next tap adds what it hits, and the distance is
worked out and drawn as after Shift+click. Until then the model can be turned
and zoomed, a tap beside it or on the same thing changes nothing, and
**Cancel** in the note takes the question back. With no panel open the note
has the width of a phone's screen. With a mouse all is as before.

Verification: `tools/e2e_example.py`, the thickness of the engine's base plate
at 1400 px with Shift+click and at 390 × 844 with taps, the same words from both.

## One part alone (2026-12-25)

To see the engine's piston by itself one had to hide the other parts one by
one, and remember which were hidden before. A selected part now has **Show
alone** among its actions: only it is shown, and framed. A bar under the view
bar says which part it is and has the way back, **Back to model**, which
shows the same parts as before from the same camera. The project is not
changed by it, so a part that was hidden is still hidden. A group is shown
with what is in it, a hidden or used-up part is seen too, and one can go from
part to part. When something else has to be seen (a new part, another part
moved or edited) the model comes back by itself. A cut stays, unless it would
take away the whole part.

Verification: `tools/e2e_alone.py`, by mouse at 1400 × 900 and by finger at
390 × 844.

## Top bar at 761–1000 px and cut bar on short screens (2026-12-25)

- Between 761 and 1000 px the top bar's buttons ran past the right edge, leaving
  the `?` help button off-screen at 761 px and clipped at 768 px, and the view
  bar reached the edge. Under 1000 px the bar now tightens its padding and hides
  the `0.2` badge, `.project-name` shrinks before `.app-actions`, and `.viewbar`
  stays within the viewport.
- On short landscape screens (such as 568 × 320 and 844 × 390) the bar of a cut
  lay over the example note. Under 520 px height the example note uses its
  compact banner form and hides the orbit hint; under 440 px height the top
  bars and status bar compact so the cut bar clears the example note.

Verification: `tools/e2e_example.py` at 761, 768, 844 and 1000 px width and at
320 × 844, 390 × 844, 700 × 844, 568 × 320 and 844 × 390.

## All parts folded away with one click (2026-12-25)

The engine's list is 48 steps under 8 parts, three times the height of the
panel, and each part had to be folded away by itself. The **PARTS** heading now
has a button beside **+** that folds every part and group away, so the eight
parts are seen without scrolling, and opens them all again when nothing is
open. It is a way of looking: the project and Undo do not know of it. Failed
steps that go out of sight are counted on the rows as before. With a part selected,
its actions take room under the list, which then scrolls just enough to show
the last part. Another project starts with its parts open.

Verification: `tools/e2e_example.py` at 1440 × 900 and by finger at 390 × 844,
`tools/e2e_more.py` with failed steps in a group, `tools/e2e_numbers.py` with a
number half typed.

## Show all hidden parts with one click (2026-12-25)

When inspecting an assembly (such as the Engine example) and hiding several
parts or bodies with the eye icons (`○`), bringing them all back required
clicking each hidden eye one by one. The **PARTS** heading now shows an eye
button beside the fold-all and **+** buttons whenever at least one part or
built body (outside a linked import) is hidden; one click shows all of them in
a single undoable step (`Ctrl+Z` hides them all again), and the button hides
again when everything is visible. It is separate from **Show alone** (which is
purely a view state) and adds no new keyboard shortcut.

Verification: `tools/e2e_example.py` at 1440 × 900 and by finger at 390 × 844
(light and dark), `tools/e2e_more.py` (hidden parts and bodies, single undo/redo
step, keyboard focus, blocked during edits), `tools/e2e_alone.py` (separate from
Show alone), `tools/e2e_numbers.py` (click lands while typing a named number).

## Scroll shadows on the top and view bars on narrow screens (2026-12-25)

On phones (390 × 844) and narrow windows (≤ 1000 px), `.app-actions` and
`.viewbar` scrolled horizontally without any edge cue, clipping buttons such as
**Import** and **Measure** mid-word. Both bars now use the same pure CSS
`background-attachment: local` + `scroll` edge shadows as `.toolbar` in light
and dark themes, with translucent active/export button tints so clipped active
pills do not hide the shadow. Keyboard focus (`Tab` / `Shift+Tab`) scrolls
focused buttons clear of the edge shadows without shifting pointer clicks or
introducing document horizontal overflow.

Verification: `tools/e2e_example.py` at 390 × 844 in light and dark themes
(pixel checks at both scroll ends, Tab and Shift+Tab clearance through every
control, clicking scrolled buttons) and at 761–1000 px and 1400 px.

## Left sidebar scrolling on short screens (2026-12-26)

On short landscape screens (such as 844 × 390, where width > 760 px keeps the
project tree beside the model) and in the drawer at 568 × 320, selecting a part
crushed `#browser-content` to zero height and spilled `#browser-actions`
(**Export**, **Delete**, etc.) and `.browser-foot` over `.statusbar` on top of
"Ready". `.browser` now scrolls vertically within `main` (`min-height: 0;
overflow-y: auto; overflow-x: hidden`), `#browser-content` keeps a minimum
height (`min(104px, 40%)`) so the tree stays reachable, and under 440 px height
`.browser-heading` and `#browser-actions` compact, `.described` caps at 5 lines
(`7.5em`), and `.browser-foot` hides. `setHTML` also keeps `.browser.scrollTop`
steady across a double-click in the tree with a temporary `.browser-room` spacer
that shrinks away as `.browser` scrolls back up or resizes.

Verification: `tools/e2e_example.py` at 844 × 390 (scroll, clickability, Tab
navigation to **Delete**, double-click while scrolled, light and dark),
568 × 320 (drawer open) and 844 × 500 (scroll and double-click while scrolled),
plus the full page and e2e test suites.

## What the number in Center of mass is (2026-12-27)

The status now reads `Balanced · 20 mm margin` or `Tips over · 27.5 mm
outside support` instead of a signed number that only its tooltip explained.
`margin_mm` in `center_of_mass` is unchanged. `tools/e2e_com.py` checks the
text and the layout at 1440 × 900, 844 × 390 and 390 × 844, also with Print
bed and Section open.

## Parts list and materials (2026-12-27)

**Export → Parts list / BOM** lists each visible part's own solids in tree
order. Choose a row to frame the part in 3D. **Edit materials** assigns
presets to original parts. **Properties & mass** supplies the default for
the rest. The status bar, sidebar, center of mass, CSV and `get_bom` all
use those densities and 100% infill.

`test/bom.test.html` checks placement, visibility, materials and CSV.
`tools/e2e_bom.py` exercises the Engine in both themes, reads back real
downloads and checks selection, camera focus, keyboard use and Undo.
The API and bridge tests cover `get_bom` including the cloud tab.

## Clearance between parts (2026-12-27)

**Clearance** beside Interference lists the pairs of visible solids that are
closer than a limit: 0.15, 0.2 (from the start), 0.3 or 0.5 mm, or a typed
number. The tightest pair is first, as `Touching`, `Overlap` or its gap in mm.
A row frames the pair, colours its two parts and draws a line between their
nearest points. `check_clearance` gives an agent the same.

The gap is measured on the true surfaces, so a shaft in a bore gives its real
radial gap. In the Engine the piston is 0.4 mm from its cylinder; the parts
that carry each other touch.

Verification: `test/clearance.test.html` (known gaps, contact, shafts in
bores, a turned part, the Engine), `tools/e2e_clearance.py` (the page at
1440 × 900, 844 × 390 and 390 × 844 in both themes), and the API and bridge
tests, including the cloud tab.

## Draft angles for a mould (2026-12-27)

**Draft** beside Thin walls sorts every surface of the visible parts by how
much it leans away from the direction the part is pulled out of its mould
(`+Z`, `−Z`, `+Y` or `+X`). Green has at least the chosen draft (0.5° to 10°,
2° from the start), amber is steeper or vertical, red is an undercut. Flat
tops and bottoms stay grey. The mouse, or a finger, gives the angle of the
surface it points at. `check_draft` gives an agent the areas per part.

A curved face is cut along the limits, so a lying cylinder has its narrow
steep band where it is, however coarse the mesh. While Draft is on the parts
are plain grey, since a green part would read as one with enough draft.

Verification: `test/draft.test.html` (known angles, a turned part, cylinders
of 12 to 90 strips, a cone at its limit), `tools/e2e_draft.py` (the Engine and
solids of known angles, both themes, 1440 × 900, 844 × 390 and 390 × 844),
and the API and bridge tests, including the cloud tab.

## A table of holes (2026-12-28)

**Holes** beside Clearance lists the cylindrical holes of the visible parts:
through, blind, counterbore, stepped and countersink, with diameter, depth,
axis and position. Holes of one size and kind are one row; choose it to see
each of them. A row turns the walls blue in the model, draws the centre line
and frames the hole, and **Focus** goes back to it. **Export CSV** gives one
row for each hole. `inspect_holes` gives an agent the same.

`~M3 clearance`, `~M5 tap drill` and the like name the nearest usual metric
size, M2 to M10. It is a guess from the diameter; the model does not say which
screw is meant.

Verification: `test/holes.test.html` (known holes of each kind, what is no
hole, a modelled thread, turned and linked parts, the Engine, a plate with
225 holes), `tools/e2e_holes.py` (the page at 1440 × 900, 844 × 390 and
390 × 844 in both themes, with a real download), and the API and bridge
tests, including the cloud tab.

## Which way to lay a print (2026-12-28)

**Overhangs** has all six directions, and **Best orientation** opens a card
that compares them: overhanging area and share, flat contact with the build
plate, and height. The first is marked `Best`; a row turns the check that way.
With **Print bed** open, `Too big` marks a direction the printer has no room
for. `recommend_orientation` gives an agent the same.

The order is least overhang, then most contact, then lowest: a geometric
guide, which knows nothing of strength or of supports that can be reached.

Verification: `test/overhang.test.html` (known areas, ties, a turned part, the
print bed), `tools/e2e_overhang.py` (the list by mouse and keyboard, with the
slider, Animate and Print bed, at 1440 × 900, 844 × 390 and 390 × 844 in both
themes), and the API and bridge tests, including the cloud tab.

## The area of a cut (2026-12-28)

Section reads out area, perimeter, loop count and outside dimensions as the
cut moves. The bar saves that cross section as DXF or SVG at 1:1 in mm. The
agent has the same measurements through `inspect_section` and can pass
`section` to `export` without changing the view. A cut with no material
says **No cut**. A mesh approximation is marked ≈.

The tests cover the sides of a step and the floor of a shell, a post inside
it, a bore cut across and lengthwise, the engine at rest and in a paused
pose, the downloaded files and both a connected and an away MCP tab.

## STL as a solid (2026-12-28)

**Import** and the agent's `import` command now accept binary and ASCII
STL. A closed mesh comes in as one fixed part in mm, including any
separate solids and cavities. Its triangular faces can be selected,
measured and used in modelling. The original bytes stay in the project.
The file picker names the new part in the same undo step for STEP and STL.

See [Bringing things in](COMMANDS.md#bringing-things-in) for limits and
[Reading STL](KERNEL_NOTES.md#reading-stl) for the kernel tests.
`tools/e2e_stl_import.py` covers the desktop and phone page, inspection,
printing checks and exports. `tools/e2e_bridge.py` exercises both encodings
over MCP in a browser and in a local cloud tab.

## Named numbers in assemblies (2026-12-29)

A number in NUMBERS now lists the part axes, limits and links that use it.
A single edit moves the parts and updates the mechanism together, including
the limits shared by a whole chain of joints. Move accepts formulas in its
position fields. Dragging an arrow frees only that axis. Commands and file
fields are described in [Named numbers](COMMANDS.md#named-numbers-sizes-that-follow-each-other).
Existing projects keep their format and numeric placements.

Covered by `test/numbers.test.html` and the numbers, joints, API and bridge
end-to-end tests, including the cloud stand-in.

## Undo agent (2026-12-29)

After two or more consecutive changes over MCP, **Undo agent (N)** in the
lower left of the view takes the model back to just before the first of
those changes. The button stays when the activity message fades. Undo and
Redo still move one step at a time, including after a jump.

A change or Undo/Redo by hand, a new tab connection or a pause of 20 seconds
between commands starts a new group on the next change. An agent can undo
its own last step and continue in the same group. Opening a project
starts a new history. The button only offers complete groups within the
last 200 steps. The group markers live in the tab and stay out of files.
Cloud work still comes back as one step.

The history tests check branches and ID counters. The bridge test changes
a plate over MCP, checks the button at phone and desktop sizes and counts
one autosave and one rebuild for the jump. The secondary browser test
covers manual changes and pauses between commands.

## Keyboard focus and contrast (2026-12-29)

Tab now shows a focus ring inside the scrolling bars and rows. Enter or
Space selects a part, and focus follows its row when the tree redraws.
A drawing keeps Tab out of the model behind it. The phone drawer and the
busy indicators respect reduced motion. Icons have spoken names and view
switches report their state. The two themes have stronger label and field
contrast.

`tools/e2e_a11y.py` exercises the example engine, the tree and NUMBERS,
a hidden part, sketch constraints, Box, an empty project, drawing controls,
Export, Parts list / BOM, Properties & mass and
Connect at 1440 × 900 and 390 × 844 in both themes. It checks keyboard
focus, dialog boundaries and return, names, ID references and WCAG 2.1 AA
contrast thresholds in HTML. The drawn model and printed sheet still
need visual review.

## GLB for 3D viewers (2026-12-29)

**Export → GLB** and `export { format: "glb" }` write one binary glTF 2.0
file. Each visible part has a named node in the assembled pose. The same
selection as 3MF applies, including linked copies, groups and painted faces.
The mesh uses metres and Y up. Each colour has a material, and separate
face normals keep sharp edges. This is a static model without joint animation
or modelling history.

The export tests read the bytes back in JavaScript and Python, including
the signed volume, bounds, normals, materials and large indices. The MCP
test also reads a private file made by a local cloud tab.

## The view cube, and softer light (2026-12-29)

- The small axes in the lower right corner are now a view cube (t1493). It turns
  with the camera, in parallel view and in perspective. A click on a side, an edge
  or a corner looks at the model from there, dragging it turns the model, and the
  house beside it is the isometric view. The axes stand beside it, always all three.
- It never chooses what lies behind it. It keeps clear of every bar, card and note,
  gets smaller in a low window, and is away where there is no room, in a sketch,
  over a drawing and in a headset. The watching page has it as well.
- Tab after the model goes to a list with the same 26 views.
- The light on the solids follows the camera, with the sky over the model instead of
  behind it. Pale parts are no longer washed out, and rounded corners, holes and
  cylinders show their shape from every side, in light and dark. The headset's light
  is as it was.
- One pointer has the view at a time: a finger on the cube can no longer let go of a
  joint that the mouse holds. Notes on the model keep out of the cube's corner.

`tools/e2e_viewcube.py` clicks, drags, pinches and double-clicks the cube with a mouse
and with fingers at the three window sizes, interrupts it, and reads the tones of a pale
plate in both themes.

## A first visit by hand, tried blind (2026-12-29)

Two fresh reviewers who had seen neither the code nor the documentation (t1499), one
on a phone of 390 px with fingers only and one on a desktop, were given the published
page, screenshots and a hand, and three things to do: a box of 60 × 40 × 20 mm with a
10 mm hole through the middle of its top, that model as an STL file, and the box made
80 mm long. Both did all three, the phone in 34 actions and the desktop in 26. Nothing
stopped them; three things on the phone cost several wrong tries. The five worst are
mended:

- **The numbers on a chosen face looked like fields.** A tap on one only chose the
  edge under it, and nothing said that sizes are changed under Dimensions. The note
  on a chosen face or edge, flat or round, now ends with "Dimensions changes sizes."
  until Dimensions is on.
- **On a phone the form of Box and of Hole covered the model**, so neither the
  preview nor the face that was to be tapped was seen. A tool's panel is now a sheet
  along the lower edge of an upright phone, its fields two abreast, and the model is
  framed in the room over it. The camera from before comes back when the sheet
  closes, unless it was moved by hand. Fit, Section, the checks and Print bed keep
  the model over the sheet and give back the camera they took, in any order. While
  a part is dragged in Move the picture stands still. A low window keeps the panel
  at the side.
- **Replacing a 5 by a 10 took five actions with a finger.** A size field now has its
  value selected by the tap or click that enters it, as after Tab. A second press puts
  the caret, and a drag over a part of the value selects that part.
- **A hole placed by a click stood at 0.1175, −0.1922.** A click close to the middle
  of a face is the middle, unless the middle is in a hole through the face, and any
  other click is a round number of what a few pixels are at that zoom. What is typed
  is exact, as before.
- **"Through all" left a depth of 10 mm on show**, on a box of 20. The depth, and the
  distance of an extrusion through all, is put away with its label while it is not used.

Found and left as it is, in the order the reviewers ranked it: the hole is away from
the preview while the box under it is edited, with nothing saying that it comes back;
the start screen of a new project says more of the agent than of Box and Sketch; the
part "Box 1" and its step "Box1" read alike; Export is off the screen on a phone until
the bar is pushed sideways; in Dimensions a measured 60 stands beside the 60 that can
be typed over; a number typed into the model has no visible button for Enter; the
STL button stands apart from what is said of STL; the file is "Untitled.stl" without
being asked for a name; a warning comes while a value is still being typed.

The fixes were reviewed three times by another agent, which found one thing that
stopped the work (a part dragged in Move ran away, because the picture followed it)
and some twenty smaller ones where the sheet met Fit, Section, the checks, Print bed,
Show alone and the look at a hole; all but one are mended and held by the suite. Left:
a projection or a named view chosen while both Move and one hole of Holes are open
leaves the camera on the hole when both are closed.

Two more fresh reviewers then did the same three things on the published page. The
phone needed 24 actions instead of 34 (the box with its hole 12 instead of 21) and met
nothing worse than a moment's doubt; the desktop 21 instead of 25. Both got the hole
at 0, 0 from one press, changed the 5 to a 10 with a press and the number, saw no depth
beside "Through all", and found Dimensions from the note. New from them, and left: a
number typed into the model is dropped by a tap beside it; the note on a chosen face
keeps the old size after the part is changed; Hole says "1 feature needs attention"
before a face is chosen.

`tools/e2e_byhand.py` makes the box and the hole as they did, with fingers at
390 × 844 and with the mouse, sees that a window of 844 × 390 keeps the panel at the
side, and holds what a review of the sheet found. `tools/blind.py` is the device of the
round: a browser with a fresh profile that answers each tap or click with a
screenshot and the words under the point, for a reviewer who is to see nothing else.

## What the first blind round left (2026-12-30)

The twelve things that the two blind rounds of the first visit by hand found and left
(above), and the one its code review left, are mended (t1515). No command and no
shortcut was added: each is a word, a place or a moment of something that was there.
In the order the reviewers ranked them:

1. **The hole was away while the box under it was edited**, and nothing said that it
   comes back. A line over the model now says so: "Hole1 comes after Box1 and is not
   shown while Box1 is edited: it comes back with Apply or Cancel." The preview still
   shows the step that is edited and not the later ones: a size that breaks a later
   step would otherwise fail the preview of the one in the panel.
2. **The start screen said more of the agent than of Box and Sketch.** The line by
   hand now names Box, Cylinder, Sphere and Sketch, and comes before the agent's
   steps. On a phone it stood below the screen with its three planes; there the
   screen now scrolls, and fades out at its lower edge where there is more. The
   headline and the pitch are as they were.
3. **The part "Box 1" and its step "Box1" read alike.** A part made by Box, Cylinder
   or Sphere is "Part 1", as a part made from a sketch or by an agent always was.
4. **Export was off the screen on a phone.** Connect and Export come first in the bar
   there, so both are seen without pushing it sideways.
5. **In Dimensions a measured 60 stood beside the 60 that can be typed over.** A size
   measured on the chosen or pointed face is left out where a number that drives the
   model says the same. The grey X, Y and Z of the whole part stay.
6. **A number typed into the model had no button for Enter.** It has one beside it.
7. **The STL button stood apart from what is said of STL.** Export lists each format
   as its button with its words beside it.
8. **The file was "Untitled.stl" without a question.** Export asks for the project's
   name, which names the files. Changing it there renames the project, and Undo
   takes it back.
9. **A warning came while a value was still being typed.** An empty field or a 0 on
   its way to 0.5 raises nothing for a second and a half ("Waiting for the value…"),
   and the model stays as it was instead of going away. Leaving the field says it at
   once. Apply waits.
10. **A number typed into the model was dropped by a tap beside it.** The tap now
    applies it, as Enter does. Escape leaves it.
11. **The note on a chosen face kept the old size** after the part was changed. It is
    written again, or goes with the selection when the face is no longer the same.
12. **Hole said "1 feature needs attention" before a face was chosen.** It says
    "Waiting for a flat face." and the status line stays at Ready. Fillet, Chamfer,
    Extrude and Combine wait in the same words for an edge, a closed area and a part.
13. **A view chosen while both Move and a hole of Holes were open** left the camera
    on the hole when both closed. The camera from before now comes back turned as the
    view was chosen, as it does under a phone's sheet. Print bed gives back likewise.

Nothing of the thirteen is left. Not done, on purpose: the later steps are not built
into the preview of an earlier one (1), and the overall X, Y and Z are not counted as
repeats of a size (5).

Another agent then looked at the published page in screenshots, at 390 px and on a
desktop, before and after. It found all twelve that can be seen mended, and seven
things made worse or unclear by the mending, all mended in turn: the agent's steps
on a phone's start screen were cut off above the status bar with nothing saying
that there was more; the button for Enter stood on the name of the number; the bold
words of the line by hand were larger than the line; "…" alone did not say why Apply
waited; Export on a phone had pushed the 2D files under the edge; the note over the
model ran into the model; and the toolbar it names is now "the toolbar above".

Two fresh reviewers then did the three things of the first round again, blind, on
the published page: a box of 60 × 40 × 20 mm with a 10 mm hole through the middle of
its top, an STL of it, and the box made 80 long. Neither was stopped or had to try
anything twice over.

| | first round | after t1499 | now |
|---|---|---|---|
| phone, 390 px, fingers | 34 actions | 24 | 21 |
| desktop | 26 (25 in the comparison above) | 21 | 20 |

On the phone the box with its hole took 15 actions where it had taken 12: two of
them went to a double tap on the hole's one digit, and two were looks at the result
(Dimensions and Fit). The file and the longer box took 6 where they had taken 12.
What the two found, and what was done about it:

- **A double tap on the 5 of the hole's diameter, and 10 typed, gave 105.** The tap
  that enters a size field selects its value; the second tap of a double tap put the
  caret instead, and of one digit a double tap selects nothing. The value now stays
  selected through a finger's double tap.
- **Why a hole of 105 mm could not be made was said under the edge of the phone's
  sheet.** What is wrong now stays in sight at the lower edge of the form.
- **The box made 80 long had its numbers cut off at both edges of the phone**, and
  it took Fit to read them. A number changed on the model now keeps the part and
  its numbers in the picture, where all of it was seen before.
- **Naming the files renamed the project**, which the reviewer on the desktop had
  not expected of "Name of the files". The field now says "Project name, which names
  the files".
- **The filled 3MF button looked like a format already chosen**, with a save button
  to come. The dialog now says "Choose a format to save the file:".
- **That a click near the middle of a face is the middle was said after the click.**
  The Hole panel now says it before ("Click near its middle to centre it.").
- **On the desktop the way by hand stood last, under the agent's steps.** It now
  comes before them there too.

Seen and left: with Dimensions on, the grey X 60 of the whole part still stands near
the 60 that can be typed over, and the reviewer on the phone looked at both before
pressing the right one; a face that was chosen keeps its colour after the part is
changed, though it is no longer chosen (its note is gone, and Export asks for a
face); and a new project still opens on the agent's headline, which is the page's
own choice of what it is for.

A reviewer of another model family then read the three changes as code and tried
them, and found what the pictures and the blind round could not show. All of it is
mended:

- **A number typed on the model was lost by what was pressed straight after it.**
  Leaving the field applies the number, which takes a moment. Y typed straight
  after X put the old X back; Box pressed from the field began from the project
  without the number, and its Apply dropped it; Undo took back the step before.
  The press that leaves a changed number now does one thing: it keeps the number,
  and is not also a press on what lies under it. Until the number is in the
  project the page takes no other press or key. Two things are let through: Stop,
  and another number on the model, which opens at once, so that X and then Y are
  typed with no wait between. A first mending held the press and did it
  afterwards; the second look found that such a press was lost when what it was on
  had been drawn anew, and that a Move, a drag in the list of parts and a joint
  went past it. A third look found the keys that still came through.
- **On the phone the warning lay over the field it was about** (the picture
  check of the published page): a place typed as «abc» was hidden under the
  words, and a tap on it met them. The field is brought clear of them.
- **An agent changing the box while its X was typed lost the agent's Y and Z.** The
  number is now put into the box as it is when it is applied. When the number is
  gone by then, nothing is changed, and the page says so.
- **A number only looked at was rounded.** The field shows six decimals; a box of
  100/3 left as it stood became 33.333333. A field left as it stood changes nothing.
- **Export put an old project name back.** Opened as "Untitled" and left alone
  while an agent renamed the project, it renamed it back on the way to the file.
  Only a name changed in the field renames now; the field follows the project
  until then, and another project closes the dialog.
- **The measures of another part of the same size were left out** with Dimensions
  on, as if the typed numbers of the first part said them.
- **In a low window that is not a phone the end of the agent's steps could not be
  reached** (its close button, "Copy for your agent"), now that the way by hand
  comes first. The start screen scrolls there too.
- **A place that is no number was kept as the place of before**, without a word
  (an older gap). It is refused like a size.
- **Tab from the number's field left the focus on nothing**, and what the form
  refuses was not said to a screen reader. The button for Enter is no stop for Tab;
  the words are an alert, and the field they are about is marked.

Left, and older than this work: a command of an agent keeps what it tried over what
the person changed in the page while it was built. The commands and the page's
own changes do not compare with the project they began from.

`tools/e2e_byhand.py --part left` holds all of this, at 390 × 844 with a finger and
at 1280 × 800 with a mouse.

## A first project over MCP, tried blind (2026-12-30)

Two fresh agents (t1516) each started with a private Connect address for an
empty tab on the published build `b712a6bd1d` and the same brief. They could
read the MCP handshake, tools and replies only. Make a tablet bracket
180 × 20 × 12 mm with an 8 mm deep slot and two countersunk holes, then an
80 × 60 × 30 mm case with 2 mm walls, a lid and four M3 bosses. Change the
length to 100 mm, check that the lid follows, lay out the parts and export
STL and 3MF.

| First run | tools/call | Refused | add_to_sketch | export | Bracket, case, lid at 100 mm (mm³) |
| --- | ---: | ---: | ---: | ---: | --- |
| Claude | 264 | 9 | 1 | 8 | 31922.871, 33828.744, 12700.395 |
| Codex | 163 | 6 | 0 | 6 | 30208.590, 33609.208, 12767.897 |

The client logs count every tool call including the relay's `corecad_status`
(one for Claude, two for Codex). The tab counted 263 and 161 respectively.
Negotiation, tools/list and the subsequent independent checks are excluded.
Claude also reported HTTP 403 at initialize and tools/list with the default
Python client name. Both clients reached the relay. They used their own HTTP
clients, so the Claude app's custom connector remains unverified.

Both finished. Claude read the last two bracket dimensions as height and
depth, Codex as depth and height. Both left 2.5 mm pilot holes for tapping
and 3.4 mm clearance holes in the lid. Claude replaced a thin lip after a
thickness check. Codex corrected the position of the inverted lid. With
`get_state` and `inspect_holes` we checked the models, changed the shared
length back to 80 and restored 100. Both lids followed and all three volumes
returned to their original values. Each print had three closed meshes at
Z = 0, checked by reading both native downloads. No physical print was made.

Five findings led to changes in the existing tools, with no change to the
relay, commands or arguments.

1. Both introductions ended mid-sentence. The relay passes 4000 code units.
   The page used 6448. The shorter introduction leaves detail to tools/list.
2. A named diameter in a circle was refused without explaining how to bind it.
   The tool and error now point to numeric shapes followed by `set_dimension`.
   The shape description explains the order of the dimensions and why zero
   coordinates have no distance. `get_state` shows sketch bindings by id.
3. A sketch on the front identified only its body. The reply now gives the
   actual origin and axes in the part, including after a rebuild. Extrude
   describes the direction of a cut on a face and on an offset plane.
4. The angle of a chamfer was guessed. The tool now explains the equal
   distances and how to size and check a 90° countersink.
5. The visible assembly affected the suggested print direction, and both
   agents tried to fit files inside the inline limit. The instructions cover
   placement, visibility and browser downloads. A refusal now says how
   large the file was and what to change.

The isolation brief contributed to the retries. We clarified that browser
downloads in the disposable profile were allowed. Codex had already made
local files from GLB and took five more calls for the direct exports. A
connected client's download reply cannot confirm a file reached disk. The
64 KiB limit remains. There is still one call per dimension binding and
no automatic arrangement of parts.

### The blind repeats on build `7f09c85c0a`

Four new agents finished. The first pair had permission to save in the
test browser spelled out from the start. Their browser processes stopped
during the test. We kept those runs and repeated with the original brief
and fresh agents. The counts include retries and all recovery work.

| Same brief | tools/call | Failed | Over 64 KiB | Disconnected | Bracket, case, lid at 100 mm (mm³) |
| --- | ---: | ---: | ---: | ---: | --- |
| Claude | 163 | 3 | 3 | 0 | 31202.871, 32680.510, 11927.366 |
| Codex | 150 | 4 | 3 | 1 | 31202.871, 34551.955, 12695.366 |

The original pair made 427 calls with 15 failures. The repeats with the
same brief made 313 with 7 failures, all on `export`. Claude deliberately
tried returning files inline. Codex again wrote local files from GLB
before the browser download clarification. Two HTTP 403 responses during
initialization are outside the counts. Different choices, such as a flat
lid versus locating ribs, also affected the totals. These few trials
cannot measure the effect of the wording alone.

| Earlier interrupted repeats | tools/call | Failed | Commands that failed | Bracket, case, lid at 100 mm (mm³) |
| --- | ---: | ---: | --- | --- |
| Claude | 280 | 5 | 3 export, 1 set_number, 1 get_state | 32642.871, 34807.664, 11927.366 |
| Codex | 171 | 3 | 1 edit_feature, 1 move_part, 1 get_state | 31154.756, 33416.708, 12597.730 |

Those three exports were over the inline limit. The other five failures
were during interruptions. One Claude tab came back without 88 accepted
edits and one Codex tab came back empty. Even the last Codex run had an
interruption and had to restore the length and print layout. An abrupt
stop in the test setup is different from a normal disconnect. The cause
of the lost edits remains open. Check `get_state` on return and keep
`get_document` copies at milestones.

In all four repeats we independently shortened the case and lid to 80 mm,
restored 100 mm and checked all three volumes, hole groups and native
downloads as before. Across the two original runs and four repeats, every
3MF had three separate parts on the bed. Each volume was within 0.025%
of its CAD value. Claude spotted a
narrow gap by a boss, confirmed it with `inspect_section` and moved the
bosses. Material thickness checks do not warn about narrow air gaps.
Reused automatic feature names can also be confusing. Refer to steps by id.

The repeats exposed a mistake in the new wording. A new `through_all`
extrusion goes both ways if `flip` is absent. The follow-up corrects the
text, explains centred rectangles and distances on the negative side of an
axis, and tests the volumes of all three cut variants in `tools/e2e_api.py`.
The counts above precede this wording correction.

A separate code review by Claude Opus 5.6 found three gaps in the guidance.
`edit_feature` now explains that changing `flip` alone leaves a symmetric
cut symmetric and how to switch to a one-sided through cut. The print
instructions keep the assembly hidden through export. The sketch tool
and its error include points, whose nonzero coordinates add dimensions
before the next shape. A download reply confirms a request only.

## Firefox and WebKit (2026-12-30)

The public page on build `92bd2579b3` passed the modelling and file tests in
both browsers at both sizes. `tools/smoke_browsers.py` starts with fresh
profiles and checks pixels on the WebGL canvas. The engine showed all eight
bodies. A tap or click on the top of a 60 × 40 × 20 mm box placed a through
hole of diameter 10 mm. Dimensions changed the width to 80 mm, Undo and
Redo took it to 60 and back, and the XZ section measured 1,400 mm².

The actual downloads agreed across all four runs. STL was 13,484 bytes,
3MF 18,705, STEP 20,623 and GLB 9,304. The test compares each file with
the size of its blob, reads the mesh bounds or volume and checks the STEP
solid and end marker. Importing the STL added a second body. Saving and
reopening the editable project restored the single solid with its hole.
Connect showed a private address and the public relay answered `get_state`.

No console errors or missed presses in those runs. Firefox warned about
the legacy WebAssembly `try` instruction and microtask ordering during
file selection. Neither warning interrupted the work. Visit counting was
disabled in the test profiles.

With WebGL 2 deliberately disabled, both browsers used to report a geometry
error (`solids.add`) and offer Retry kernel. The page now keeps a graphics
warning in view while the worker still builds the model. A 3D screenshot
reports the problem instead of returning an image of the labels alone.
Three.js logs a context creation error in this test. Help and the watching
page's tab chooser explain when headset view is unavailable. Opening a
watching link directly skips that chooser. WebKit on Linux does not test
Safari on an iPhone.

Review of the published pictures at both sizes caught WebKit clipping the
last letter of More. Its native menu was 31 px high, leaving 1 px above
Section. It now has 24 px and less padding, with room for the whole label
and its arrow. The watching page's tab chooser also keeps a margin on phones.
