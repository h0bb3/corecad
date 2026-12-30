# Commands: CoreCAD for scripts and agents

Everything an agent does to a model is asked for by name, with plain JSON in
and out. This is what an agent (or the browser console) uses, and it is the
list the MCP bridge exposes.

```js
// A plate with a hole and rounded corners.
await corecad.run('add_part');
await corecad.run('add_sketch', { plane: 'XY' });
await corecad.run('add_to_sketch', { shapes: [{ type: 'rectangle', corner: [0, 0], width: 60, height: 40 }] });
await corecad.run('extrude', { distance: 10 });
await corecad.run('add_sketch', { plane: 'top' });
await corecad.run('add_to_sketch', { shapes: [{ type: 'circle', center: [20, 20], diameter: 8 }] });
await corecad.run('extrude', { operation: 'cut', through_all: true });
await corecad.run('fillet', { edges: { parallel: 'z' }, radius: 4 });
// { ok: true, result: { id: 'f5', status: 'ok', bodies: [{ id: 'f2', volume: 23360, ... }], problems: [] } }

// A pin as a second part, named, placed, and cut out of the plate.
const pin = (await corecad.run('add_part')).result.part.id;
await corecad.run('edit_part', { part: pin, name: 'Pin' });
await corecad.run('add_sketch', { part: pin });
await corecad.run('add_to_sketch', { shapes: [{ type: 'circle', center: [0, 0], diameter: 10 }] });
await corecad.run('extrude', { distance: 30 });
await corecad.run('move_part', { part: pin, position: [45, 20, -5] });
await corecad.run('combine', { part: 'o1', with: [pin], operation: 'cut' });
```

- `corecad.run(name, args)` never throws: it answers `{ ok: true, result }`
  or `{ ok: false, error }` with a sentence that says what was wrong.
  A script can mark its calls with `corecad.run(name, args, { source: 'agent' })`
  to group changes for the page's **Undo agent** button. MCP does this
  automatically. The option belongs to the caller, outside the tool arguments.
- `corecad.commands.<name>(args)` is the same as a function that throws.
- `corecad.tools` is the list itself: for each command its name, a
  description and the JSON Schema of its arguments. It is the authority;
  the table below is a summary of it.

## One way to do each thing

The command set is a toolbox of primitives. It has no shortcuts:

- **A command does one thing, and nothing that another command does is also
  an argument of it.** Making something takes only what the thing cannot be
  without. Its name and its description are given with `edit_part` or
  `edit_feature`, its place with `move_part`, what goes into it with the
  command for that.
- **There is one way to say a thing.** A direction is reversed with `flip`,
  not with a negative number; a part is placed by `position` and `rotation`,
  not by an offset from where it is.
- **What can be made from other commands is not a command.**

| For | The way |
|---|---|
| a box | `add_part`, `add_sketch`, `add_to_sketch` with a rectangle, `extrude` |
| a cylinder | the same with a circle |
| a ball | `add_sketch` on XZ, `add_to_sketch` with a half disc (an arc and the line that closes it), `revolve` about that line |
| a hole | `add_sketch` on the face, `add_to_sketch` with a circle, `extrude` with `operation: "cut"` (a cut on a face goes into the body) |
| a tray, a cup, a drawer, a case with walls | the solid as it is outside, then `shell` with the faces to open and the wall ([Shell](#shell-hollowing-a-body-out)) |
| a part that is the same on both sides | its half on one side of a plane, then `mirror` in that plane ([Mirror](#mirror-a-half-made-whole)) |
| a pipe, a rail, a handle, a ring, a groove along a path | a sketch of the profile, a sketch of the path, then `sweep` ([Sweep](#sweep-a-profile-along-a-path)) |
| a funnel, a square base that becomes a round neck, a hull | a sketch for each outline (`add_sketch` with an `offset` for each height), then `loft` ([Loft](#loft-a-solid-through-outlines)) |
| a sketch above the ground, beside the front, … | `add_sketch` on an origin plane with an `offset` |
| a left-hand part from a right-hand one | `copy_part`, then `mirror` the copy with `replace: true` |
| a part that was made elsewhere | `import` with STEP text, ASCII STL text or binary STL as base64 |
| the parts of another project | `import` with that project (`get_document` gives one) |
| a part from a library that follows it | `import` with the link of a shared file, then `update_import` when its file is newer |
| a shared file copied to change freely | `open_shared`, then `save_shared` to a folder with a new name |
| a new link instead of one that leaked | `share_link`, then `remove_link` with the old one's id |
| a thread, a spring | `add_sketch` on a plane the axis lies in, `add_to_sketch` with one tooth (or the wire's outline) and the axis line, `revolve` with a `rise`: one feature for all the turns ([Threads](#threads-revolve-with-a-rise)) |
| a part in a group | `move_part` with `parent` |
| a door, a lid, a lever, a wheel | the moving part under what it moves on (`move_part` with `parent`), then `add_joint` with `type: "revolute"` and the axis from a hole, a pin or an edge ([Mechanisms](#mechanisms-joints)) |
| a button, a piston, a drawer | the same with `type: "slider"` |
| a part that turns and slides | a group with a slider joint, and the part in it with a revolute one |
| opening the door, pressing the button | `edit_joint` with `value` |
| gears that mesh, a rack and its pinion, a screw in its nut | a joint for each, then `follow_joint` with the `ratio` between them ([Joints that move together](#joints-that-move-together)) |
| an engine's crank, rod and piston; a four-bar linkage | the rod under the piston on a revolute joint, then `pin_part` its free end onto the crank's pin ([Loops that close](#loops-that-close)) |
| what a thing is and why | `description` with `edit_document`, `edit_part` or `edit_feature` ([Descriptions](#descriptions-what-it-is-and-why)) |
| sizes that follow each other (a socket the tail fits in, walls all of one thickness) | `set_number` for each size a design varies by, then a formula of them wherever a size is given ([Named numbers](#named-numbers-sizes-that-follow-each-other)) |
| taking a group away | `move_part` with `parent` for each part in it, then `delete_part` |
| moving by an offset | `get_state` for where it is, `move_part` with the new `position` |
| the project as a file | `get_document` |
| a drawing for the workshop | `add_drawing`, `add_view` for each view, `add_drawing_dimension` for each size, `export` with `drawing` and `format: "pdf"`, `"svg"` or `"dxf"` |

The page has buttons for a person that do several of these in one go (Box,
Cylinder, Sphere, Hole, Ungroup). What they make is in the model like
anything else, and `edit_feature` changes it.

Where the rule stops: the shapes of `add_to_sketch`. A `rectangle` is four
lines and a `polyline` is lines, and they stay beside `line`. One call does
the work of about eight, and a rectangle and a circle come with the
dimensions a person changes them by. That settles the shapes that are there;
it is not a reason to add shortcuts.

## How they behave

- **They are the page's own actions.** A command changes the model through
  the same store as the buttons: it is one undo step, it is autosaved, it
  appears in the history, and the view shows it.
- **A failed command changes nothing.** A solid feature is tried as a
  preview first, as the dialogs do; if the kernel cannot build it (a fillet
  too large, a cut that misses) the answer is the reason and the document is
  as it was.
- **One at a time.** Commands run in the order they were asked.
- **They do not fight the person at the page.** While a sketch or a feature
  dialog is open in the page, commands that change the model are refused
  until it is closed (`cancel_edit` closes it, discarding).
- **Sketches made by commands are real sketches.** A rectangle gets its
  width and height dimensions and is located from the origin; a circle gets
  its diameter or radius. A point adds its nonzero X then Y distances
  from the origin, unless given `fix: false`. By default these shapes
  are fully constrained, and a person can change them by
  their numbers afterwards. Lines, polylines and arcs are pinned where they
  were given; ends that meet are joined.
- **Faces and edges are chosen by description**: a side (`"top"`), an index
  from `list_faces` / `list_edges`, or conditions such as
  `{ parallel: 'z' }` or `{ on: 'top', kind: 'circle' }`. The command turns
  the choice into the same kind of reference a click makes, so it survives
  rebuilds the same way.
- Units are millimetres (degrees for angles). Sketch coordinates are in the
  sketch's plane; on XY and on top faces they are the part's x and y (the
  world's, as long as the part has not been moved or turned).
- For a sketch on any plane, read `sketch.frame` from `add_sketch` or
  `frame` from `get_sketch` when the sketch has built. The point [u, v]
  lies at `origin + u*x + v*y` in the part. On a front face that is local
  X and Z for an unturned block. An extrusion goes along `normal` unless
  flipped. A cut defaults to flipped on a face and unflipped on an origin
  plane, even one given an offset. For a new `through_all` extrusion, omit
  `flip` to go both ways (`symmetric` in `get_state`). Explicit `flip: false`
  goes only along the normal and `flip: true` only against it.

## Parts

A project is made of **parts**. Each part has its own history of features,
its own place, and may stand under another part and move with it.

- **Starting one**: `add_part` makes an empty part at the origin, under
  nothing. `add_sketch` puts an empty sketch into a part, `add_to_sketch`
  shapes into the sketch, and `extrude` or `revolve` makes the solid.
- **Groups**: `add_group` makes an empty container for parts: a name and a
  place, and no shape of its own. `move_part` with `parent` puts a part into
  it or takes one out (the part stays where it is in space). What is in a
  group moves, turns and hides with it, takes its colour where it has none
  of its own, and is exported with it; `copy_part` copies it whole. A group
  can hold groups. `delete_part` deletes it with everything in it. A group
  can be a tool of `combine` (everything in it), never the part changed.
- **The current part** is the one the last command worked on; `get_state`
  names it. Commands that leave `part`, `body` or a face's owner out mean
  it. A part is named by its id (`"o2"`) or its name.
- **A part's history only changes that part.** `extrude` and `revolve` join
  to or cut the bodies of their sketch's own part. Other parts meet through
  `combine`.
- **Place**: `move_part` gives `position` and `rotation` (degrees about the
  fixed X, then Y, then Z axis, round the part's origin), and `parent`.
  Positions are in the parent's frame. Each component can be a
  [formula](#named-numbers-sizes-that-follow-each-other). Moving rebuilds
  nothing unless a combine depends on it.
- **Combine** joins other parts to a part, cuts them out of it, or keeps
  what they share, where they stand. It is a feature of the part that is
  changed. The others become its tools: hidden, placed under it, still there.
  Move or edit a tool and the result follows.
- **Copies**: `copy_part` makes a copy with its own history; with
  `linked: true` a copy that shows the original in another place and changes
  with it. A copy is made where the original stands; `move_part` places it.
  `unlink_part` turns a linked copy into a part of its own.
- **Where things are reported**: `get_state`, `list_faces` and `list_edges`
  give boxes, centres, normals and sides (`"top"`) in space, where the part
  stands. A sketch's shapes are in its plane's own coordinates, which turn
  with the part.

## Mechanisms: joints

A part can have a **joint**: the one way it moves where it stands, relative to
what it stands under (its parent; space when it has none). Two kinds, and
what stands under the part moves with it:

- `"revolute"` turns it about an axis: a door on its hinge, a lid, a lever, a
  wheel. A positive value turns it as a right-handed screw turns about the
  axis: counter-clockwise, seen with the axis coming towards you.
- `"slider"` slides it along an axis: a button, a piston, a drawer.

A part that turns and slides (a piston rod that also turns) is a group with a
slider joint and the part in it with a revolute one. A mechanism is made by
putting each moving part under what it moves on (`move_part` with `parent`).

```js
// a cabinet door, hung on the line of its left front edge, opening outwards up to 110°
await corecad.run('move_part', { part: 'Door', parent: 'Frame' });
await corecad.run('add_joint', { part: 'Door', type: 'revolute', axis: { edge: 7 }, flip: true, min: 0, max: 110 });
// { part: { ..., joint: { type: 'revolute', value: 0, unit: '°', min: 0, max: 110, through: [-30, -24, 40], along: [0, 0, -1], moves: '...' } } }
// (the edge ran upwards: flip makes a positive turn the one that opens it outwards, about -z)
await corecad.run('edit_joint', { part: 'Door', value: 90 });     // open
// a button pressed 3 mm into the top of the frame, along the normal of its own top face
await corecad.run('add_joint', { part: 'Button', type: 'slider', axis: 'top', min: -3, max: 0 });
await corecad.run('edit_joint', { part: 'Button', value: -3 });
```

- **The axis** is taken from the model, as a face or an edge is chosen
  anywhere: `"this"` (what the person has selected or points at),
  `{ face: index }`, `{ edge: index }` or a side name such as `"top"`, of the
  part itself unless `part` or `body` says whose (the frame a door hangs on,
  the cylinder a piston runs in). A round face or a circular edge gives its
  axis (a hinge pin, a hole, a bore), a straight edge its line (from its
  first end to its other), a flat face its outward normal through its
  middle. Or `"x"`, `"y"` or `"z"`: the part's own axes through its origin.
  The answer gives the axis in space: `through` a point, `along` the way that
  counts as positive. `flip` makes the other way positive.
- **Where it stands.** Where the part stands when the joint is made is 0, and
  its `position` and `rotation` stay those of 0: `edit_joint { value }` moves
  it from there, in degrees or millimetres. The axis is the part's own: it
  goes with the part when `move_part` places it, and does not move as the part
  moves on it.
- **Limits**: `min` and `max`, from 0, are how far it may go; they must take
  in 0 when the joint is made. Both limits take numbers or formulas with
  `add_joint` and `edit_joint`. The current `value` takes a number only.
  When setting limits directly, give a value inside them if needed.
  `null` takes a limit away. A wheel has none.
- `delete_joint` takes the joint off; the part stays where it stands, and its
  `position` and `rotation` become that. A part has one joint: to change its
  axis or its kind, take it off and make another.
- **What follows a joint**: everything that places parts. A combine with a
  part on a joint follows it (a pin that slides out of the hole it cuts), the
  view, picking, measuring, export, drawings. A linked copy has its own joint
  (ten doors from one door); `copy_part` copies the joint, `unlink_part` keeps
  the copy's.
- **In a linked import** what is in it can be moved on its joints (a door of a
  library cabinet opened): that is where it stands, not what it is. Its axis
  and its limits are the file's. `update_import` leaves it where it was moved
  to, as far as the new version lets it.
- Constraints that pull parts together (a face onto a face, an axis onto an
  axis) are not made: parts are placed with `move_part`, from what
  `get_state`, `list_faces` and `measure` say.

The person has the same in the page: a selected part with a joint shows its
axis as a chain line and a handle, a ring about the axis or an arrow along it,
that is dragged to move it (in whole degrees and tenths of a millimetre; Ctrl
lets go of the steps), and the part's actions have a slider and its number.
A part chosen higher up (a cabinet, a group) shows the handles of the joints
under it, smaller, and its actions have a slider for each; **Joints** in the
view's bar shows every handle in the model, whatever is chosen. The page that
watches the tab on another device (`view.html`) has the same handles and its
own Joints: dragging one there moves the part in the tab. Each move is one
undo step. The list shows how far each has moved (⟳ 90°, ⇕ -3 mm).

### Joints that move together

`follow_joint` makes a part's joint move with another part's joint, `ratio`
times as far, as meshed gears, a rack and its pinion, or a screw in its nut
do. Whichever of them is moved, by `edit_joint` or by hand, the others move
with it: a gear train turns from any of its gears.

```js
// a gear of 40 teeth, a pinion of 20 meshed with it, a rack under the pinion (pitch diameter 20 mm)
await corecad.run('follow_joint', { part: 'Pinion', follows: 'Gear', ratio: -2 });             // twice as far, the other way
await corecad.run('follow_joint', { part: 'Rack', follows: 'Pinion', ratio: 20 * Math.PI / 360 }); // mm per degree
await corecad.run('edit_joint', { part: 'Gear', value: 30 });
// { part: {...}, moved_with: [{ part: 'o12', value: -60 }, { part: 'o13', value: -10.472 }], ... }
await corecad.run('edit_joint', { part: 'Rack', value: 15.708 });   // the pinion to 90°, the gear to -45°
```

- **The ratio** is how far the follower moves for each degree or millimetre
  of the one it follows, in its own unit: degrees per degree for two that
  turn (meshed gears: minus the other's teeth over its own; a belt or a
  chain: plus), millimetres per degree for one that slides with one that
  turns (a rack: the pinion's pitch diameter × π / 360; a screw turning in a
  fixed nut: its lead / 360, the screw a part that turns in a group that
  slides), degrees per millimetre the other way round, millimetres per
  millimetre for two that slide. Negative: the other way.
- **Offset** gives the follower's value when its leader is at zero. Omit
  it to keep both where they stand when linked. CoreCAD then calculates a
  fixed offset. Both `ratio` and `offset` accept formulas. The follower's
  value is always `offset + ratio * leaderValue`. Use `follows: null` to
  unlink it and release both formulas.
- **Limits**: every joint keeps its own, and they hold for all that move
  together. A value that would take one of them past its limits is refused,
  naming it: `Rack moves with Gear and slides from -30 mm to 30 mm, so Gear
  turns from -85.9437° to 85.9437°: -100° is outside that.` By hand, the drag
  and the slider stop there.
- **One leader**: a joint follows one other (following another takes its
  place); many can follow one, and one that follows can be followed (a gear
  train). Two joints never follow each other, round or through others.
- `get_state` gives a follower's `follows` (`part`, `ratio`, `offset`), a
  joint's `followed_by`, and says in `moves` what moves with it and how far
  they can go together. `edit_joint` answers `moved_with`: the others and
  where they stand now.
- When the joint it follows goes (`delete_joint`, `delete_part`), a follower
  moves on its own from where it stands. A copy of a group copies what
  follows what inside it; a copy of one follower follows what it followed (a
  second gear on the same shaft). In a linked import, what follows what is
  the file's; an update that drops a part a joint outside it follows is
  refused, as for a cut that uses it.
- In the page, the selected part's joint shows the axes of those that move
  with it too, fainter; its actions say what it moves with; the list shows
  `⟳ -60° with Gear`. Linking is done by an agent: there is no dialog for it.

### Loops that close

An engine's rod is held at both ends: on the piston by its wrist pin, and on
the crank by the crank's pin. A part hangs on one joint, so the rod hangs on
the piston (it stands under it, with a revolute joint about the wrist pin),
and `pin_part` holds its other end: a line of the rod (the axis of the hole
at its free end) is kept on a line of the crank (the axis of its pin). The
rod turns about that line freely, but stays on it.

The pin closes a loop of joints: from each of the two parts up to the first
part both stand under (here the rod's, the piston's and the crank's). When
one of them is moved, by `edit_joint` or by hand, the others move to keep
the loop closed, each the least it can; what is not in the loop stays.

```js
// the crank turns on its z axis; the piston slides along x; the rod hangs on the piston at its wrist pin
await corecad.run('move_part', { part: 'Rod', parent: 'Piston' });
await corecad.run('add_joint', { part: 'Crank', type: 'revolute', axis: 'z' });
await corecad.run('add_joint', { part: 'Piston', type: 'slider', axis: 'x', min: -25, max: 0 });
await corecad.run('add_joint', { part: 'Rod', type: 'revolute', axis: 'z' });
await corecad.run('pin_part', { part: 'Rod', axis: { edge: 4 }, on: { part: 'Crank', edge: 9 } });
// { part: { ..., pin: { on: 'o20', holds: true, loop: ['o22', 'o21', 'o20'], through, along, closes } }, ... }
await corecad.run('edit_joint', { part: 'Crank', value: 90 });
// { ..., moved_with: [{ part: 'o21', value: -11.2702 }, { part: 'o22', value: -14.4775 }] }
```

- **The lines** are given as a joint's axis is: `axis` is a line of the part
  itself (a round face or a circular edge of its own: the hole at the rod's
  end), `on` a line of the other part with `part` saying whose (`{ part,
  edge }`, `{ part, face }`, `{ part, side }`, `{ part, axis: "z" }`), or
  `"this"`. They are taken from the model as it is now: a hole moved later
  does not move its pin (pin it again).
- **Made**, the joints in the loop move the least they can to close it, and
  answer `moved_with`. Refused when they cannot: `Nothing between Plate A
  and Plate B can move` (no joints in the loop), `Rod's pin cannot be
  brought onto Crank's line by the joints between them (Rod, Piston, Crank):
  it stays 12 mm off at best` (too far, or lines that are not parallel to
  joints that turn about parallel axes).
- **Moving a joint in a loop** goes there in small steps, the loop closed at
  each, so that every joint keeps to the way it was going: the rod does not
  jump to the other side of the crank, and a crank pushed from its piston
  goes on round the way it was turning. A move is refused where the loop
  cannot close (`the loop that Rod's pin closes on Crank cannot close`: the
  rod cannot reach) or a joint in it would pass its limits (`With Crank at
  114°, Piston would slide to -15.1245 mm, past its limits (from -15 mm to
  0 mm). Crank goes as far as 113.1° that way.`). At a dead centre (the crank and the rod in a
  line) a piston cannot say which way its crank is to turn: move the crank
  there.
- **Placed elsewhere**: when a part in a loop is moved (`move_part`, or by
  hand), the joints in it close the loop again, the least they can
  (`moved_with`); when they cannot, the move is kept and `loop_open` says
  why, and `get_state` shows the pin with `holds: false` and its `gap`.
- A part has one pin; pinning it again takes its place; `on: null` takes it
  off. It goes when the part it is pinned to goes. A copy of a group copies
  the pins inside it (a second engine); a part copied alone is pinned to
  nothing. Joints that follow others (`follow_joint`) and loops work
  together: a gear can drive a crank.
- `get_state` gives a pinned part's `pin` (`on`, `through`, `along`,
  `holds`, `loop`, and `gap` and `angle` while it does not hold), and a
  joint in a loop says so in its `moves`. In the page, the selected part's
  pin, and the pins of the loops its joint is in, show as a small ring on
  their line; its actions say what moves with it; the list says `pinned to
  Crank`. Pinning is done by an agent: there is no dialog for it.
- Not made: a part held at two points without a joint of its own (a rod with
  a pin at each end: it hangs on one), a ball joint, a cam, gears that are
  not a fixed ratio.

## Descriptions: what it is and why

The project, every part and group, and every feature (each step of a
history) has a **description**: what it is, what it is for, and why it is
made so, as a comment is in code. It is how whoever works on the model next,
an agent or a person, knows what it is meant to do: why the wall is 4 mm,
what the group holds, what the cut is for.

- `edit_document { description }` for the project, `edit_part { description }`
  for a part or a group, `edit_feature { description }` for a feature: plain
  text, at most 4000 characters; `""` takes it away. A description is given
  where the name is given, not when the thing is made. Neither rebuilds
  anything, and a feature that is broken can be described too.
- `get_state` gives the project's under `description`, and each part's and
  feature's in its row; `get_selection` gives those of the part and the
  feature the person has selected.
- They go where the thing goes: into copies, imports, linked imports (where
  they are the file's) and the project file.
- In the page a person reads them over the actions of what is selected and in
  the tips of the list, and writes them with **Describe** (a part or a
  feature) and by clicking the project's name.

The instructions an MCP client reads tell an agent to read them before it
changes a model, to write one for what it makes, and to keep them true.

## "This": what the person has clicked or points at

Someone talking to an agent says "a hole here" or "make that deeper". The
page keeps track of what they mean, and the commands can use it.

- **Selected**: the faces and edges they have clicked (Shift-click adds), the
  part they clicked in the list or in the view, the feature they clicked in
  the history.
- **Pointed**: the face or edge their mouse last came to rest on (about a
  third of a second without moving). It stays that after the mouse has left
  for another window, until they rest on something else, click empty space,
  click a part or a feature in the list, or press Esc. While an MCP client is connected it is marked with a ring.
  What the mouse only passed over on its way out is not it.
- `get_selection` tells both: for each face or edge its part, where it is in
  space, the `point` that was clicked and, on a flat face, the same point as
  `at` in the face's own coordinates (what a sketch on it uses), and
  `made_by`: the features whose work it is.
- **The words** `"this"`, `"selected"` and `"pointed"` can be given wherever
  a command takes a face, edges, a part, a feature id or a sketch. `"this"`
  is what is selected, or else what is pointed at.
  - "A hole here": `add_sketch { plane: "this" }`, then a circle at the
    `at` that `get_selection` gave, then `extrude` as a cut.
  - `fillet { edges: "this", radius: 2 }`, `move_part { part: "this", position: [0, 0, 10] }`.
  - `edit_feature { id: "this", distance: 8 }` changes the feature that made
    the face or edge: point at the floor or the rim of a hole and it is the
    cut that made it. `get_sketch { sketch: "this" }` is the sketch behind
    it, where the circle's diameter is.
- A change uses the selection up. If the mouse has not moved, what it rests
  on after the rebuild is pointed at again, so "and another one here" works.
- When there is nothing to go by, the command says so in a sentence to pass
  on ("ask the person to click or point at a face"), and changes nothing.

## Notes: what the person marked, and what they wrote

A person marks something on the model and writes about it: **Note** (N) in
the toolbar, then a click (or a tap) on a face or an edge, a few words, and
what the note marks: that face or edge, the very point, or the whole part. It
is a speech bubble in the view, pinned where it was clicked, and a row under
**NOTES** in the list. A click on the bubble or the row opens it: its thread,
a reply, **Resolve** (or **Reopen**), **Show** (the camera as it was when the
note was made) and **Delete**. So the person can say "fix what I marked", and
the agent knows exactly where:

```js
await corecad.run('list_notes', { status: 'open' });
// { notes: [{ id: 'n1', status: 'open', text: 'Make the plate 3 mm thicker here: it flexes.',
//    author: { kind: 'person', name: 'person' }, created: '2026-12-15T10:01:14.656Z',
//    marks: 'face', part: 'o1', part_name: 'Plate', where: 'ok', face: 5, body: 'f2', index_then: 5,
//    units: 'mm', world: [30, 5, 5], local: [30, 5, 5], use: { face: 5, body: 'f2' },
//    camera: { target, quat, dist, projection }, model: { key: 'f74b…', features: 4, changed_since: false },
//    replies: [] }], open: 1, resolved: 0, model: { key, features }, units: 'mm' }
await corecad.run('measure', { from: { face: 5, body: 'f2' } });   // "use" goes where a face is taken
await corecad.run('edit_feature', { id: 'f2', distance: 8 });
await corecad.run('edit_note', { id: 'n1', reply: 'Made the plate 8 mm thick (it was 5).', resolved: true, author: 'Claude' });
```

- **What it marks**: `marks` is `part`, `face`, `edge` or `point` (a point
  of a face or an edge keeps that face or edge, to stay on it). `part` and
  `part_name` are the part's id and its name now (`part_name_then` when it
  was renamed); `face` or `edge` with `body` is its index for `list_faces` /
  `list_edges` now, and `use` is the same, ready to give to a command
  (`{ face, body }`, `{ edges: { body, indices } }`, `{ part }`).
- **Where**, in mm: `world` is the point in space where it stands now,
  `local` the same point in the part's own frame (as its sketches are). It
  follows its part by the part's id: a part moved or turned takes its notes
  with it, and a face that moves (a plate made thicker) takes its point
  along, on the face (on an edge, along the edge). `world_then` says where
  it was when it had moved since.
- `where`: `ok`; `off`, the face is still there but no longer under the
  point (a plate made shorter: the note is put at the nearest point of the
  face, and keeps its `use`); `lost`, the face or edge it marked is no longer
  there (the note stays where it was on the part, and has no `use`);
  `part_gone`, the part was deleted (the note stays where it was in space).
  The page draws such a note with ⚠. A point on a round edge stays where it
  was on it, and goes round with it when the edge is made larger.
- On a **linked copy** the face or edge is the original's: the row says
  `linked_copy_of`, and its `use` is the copy as a part. Change the original,
  or `unlink_part` first: the note then marks the same face of the copy's own
  history.
- **The model it was made on**: `model.key` names the geometry and the places
  of the parts then (notes, names and descriptions are not part of it),
  `features` how many there were, `shared` the shared file and version when
  the project was one; `changed_since` says whether the model is another now.
  `camera` is how the person was looking.
- `get_state` has `notes: { open, resolved }` when there are any;
  `get_selection` has `note` when the person has one selected; `"this"` is
  that note for `list_notes`, `edit_note` and `delete_note`.
- `add_note` puts a note of the agent's own: on `"this"` (what the person
  clicked or points at, at the point they clicked; else their selected part),
  a side (`"top"`), `{ face }`, `{ edge }` (at its middle), `{ part }` (at
  the middle of what it shows) or `{ point: [x, y, z], part }`; `marks`
  narrows a face or an edge to its point, or widens it to the part.
- A note is part of the project: Save, the autosave, `get_document`, undo
  and shared folders keep it (`save_shared`, and anyone who opens the file
  reads and answers it). An author is `{ kind: 'person' | 'agent', name }`:
  in the page the person signed in, by their name ("person" when nobody is).

## Measuring, and the numbers that drive the model

The person sees sizes on the model (see the README: where the mouse rests,
between two clicked things, and the Dimensions view). An agent gets the same:

- `measure` tells how big a face or an edge is and what lies between two:
  `measure { from: "top", to: "bottom" }` is the thickness; two holes give
  the distance between their centres; a hole and a flat side the distance
  from the hole's centre to that side; faces that are not parallel give
  their angle. With nothing given it measures what the person has selected.
  `from` and `to` take `"this"`, a side name, or `{ face: index }` /
  `{ edge: index }`.
- The numbers that drive the model are where the things they belong to are:
  `get_state` has those of each feature (an extrusion's distance, a fillet's
  radius), changed with `edit_feature`; `get_sketch` has a sketch's
  dimensions, changed with `set_dimension`. Either may be a formula of named
  numbers ([Named numbers](#named-numbers-sizes-that-follow-each-other)).
- A number the person clicked in the Dimensions view is in `get_selection`
  as `dimension`, with the command that changes it, and is what
  `set_dimension { dimension: "this" }` and `edit_feature { id: "this" }`
  mean.
- `screenshot { dimensions: true }` draws the driving numbers on the picture.

## Parts list and materials

`get_bom` takes no arguments and returns the same bill of materials as
**Export → Parts list / BOM**. It leaves the model, selection and view alone.
**Show alone** limits the list. Hidden bodies and parts used up by Combine
are omitted as in the 3D view. Section, Explode and animation leave sizes
and mass unchanged.

- `parts` follows tree order. Each row gives the `part` id, `name`, enclosing
  `groups` from outside in, `colors` (hex), `material`, `density_g_cm3` and
  `size_mm` along the part's own X, Y and Z axes. Child parts have their own
  rows. Only the visible solids belonging to the row contribute to its size.
- `materials` lists the subtotals by material and `total` covers all visible
  parts. Both include `part_count`. A linked assembly has one row even if it
  contains multiple materials. Its row names each material and has
  `density_g_cm3: null`. Each material counts that placement once and
  includes just its own solids.
- Every row has `volume_cm3`, `area_cm2` and `mass_g` at 100% infill.
  The sums use unrounded values. Bodies that touch or overlap contribute
  their full area and volume.

Use `edit_part` with `material` set to `pla`, `petg`, `abs`, `tpu`,
`aluminium`, `steel` or `brass` to assign a preset to an original part.
Its linked copies follow it. Passing `null` restores the default in
**Properties & mass**, which is local to the browser and can include a
custom density. An away tab uses PLA (1.24 g/cm³) for unassigned parts.

## Center of mass and balance

`center_of_mass` treats the visible solids as one rigid assembly, in the
same position as **Print bed**. **Show alone** limits the calculation to
that part or group. Explode, Section and animation leave it unchanged.

- `x`, `y`, `z` give the center in world mm. The calculation integrates
  the triangles of each solid, so curved faces are approximated.
- `total_mass_g` uses the same solid volumes and materials as `get_bom`.
  The mass of each solid weights its contribution to the center.
- `support_z` is the lowest vertex height. The support polygon is the
  convex hull of contacts within 0.005 mm of that height. `margin_mm`
  measures from the vertical projection of the center to the nearest
  edge. It is positive inside (`balanced: true`), zero at the tipping
  limit and negative outside. Check loose pieces separately.

Omit `show` to leave the view alone. `show: true` draws the center,
plumb line and footprint. `show: false` hides them. Both return `shown`
with the resulting state, always false without a 3D view.

## The holes of a part

`inspect_holes` lists the cylindrical holes of the visible solids, as a drill
table. It changes nothing.

```js
const { groups, holes } = (await corecad.run('inspect_holes', { part: 'Base' })).result;
// groups[0]: { text: '4× Ø 9 × 8 mm Through', count: 4, type: 'through', through: true, diameter_mm: 9, depth_mm: 8, reference: {...}, holes: [...] }
// holes[0]:  { id, part, name, axis: 'Z', center: [-60, -32, -51], entry, direction, body, faces, ... }
```

- `type` is `through`, `blind`, `counterbore` (one wider step where it
  opens), `stepped` or `countersink`. `through` says whether it goes all the
  way; `steps` gives each diameter and depth from the entry.
- `diameter_mm` is the narrowest step. `depth_mm` is the whole hole, without
  the point of a drill. `center` is halfway down the axis, `entry` where it
  opens and `direction` points into the material.
- `groups` puts through holes of one kind together whatever their length: a
  depth they do not share is `null` there, and its lengths are to 0.01 mm.
- `reference` is the nearest usual metric tap drill (coarse) or clearance
  hole, M2 to M10, or null. It is a hint from the diameter only.
- A modelled thread is one hole, at its crests. Slots, notches and rounded
  corners are no holes, nor is a hollow that opens nowhere.
- `show: true` opens Holes for the same parts, `false` closes it.

## Draft angles for a mould

`check_draft` sorts the surfaces of the visible solids by how much they lean
away from the direction a part is pulled out of its mould: `axis`, one of
`+Z` (if left out), `-Z`, `+Y` and `+X`. The angle is `asin(normal · pull)`:
0° is an upright wall. **Show alone** limits it to that part or group.

- `positive`, `insufficient` and `undercut` each give `area_mm2` and its
  `share` of the side faces. `min_angle_deg` (2 if left out) divides the
  first two. An undercut leans the wrong way and locks the part in.
- `neutral_area_mm2` is flat tops and bottoms, within about 1.8° of the
  parting plane. They are in none of the shares. The ceiling of a pocket
  from below counts as one, though it cannot be made from above.
- `lowest_draft_deg` is the worst angle, and `parts` has the same for each.

Check each half of a two-part mould with its own `axis`: what is an undercut
from above is often positive from below. `show: true` colours the parts in
the 3D view, for 0.5° to 10°; `show: false` hides that. `shown` says which,
always false without a 3D view. The answer is for the parts where the
project has them; the view follows a mechanism that Animate has moved.

## The best way to lay a print

`recommend_orientation` tries the six directions of the project (`+Z`, `-Z`,
`+X`, `-X`, `+Y`, `-Y`) as "up" on a 3D printer and ranks them, best first.
It changes and turns nothing. **Show alone** limits it to that part or group.

```js
const { recommended, orientations } = (await corecad.run('recommend_orientation', { angle_deg: 45 })).result;
// recommended: '+Y'
// orientations[0]: { rank: 1, up: '+Y', overhang_area_mm2: 0, overhang_share: 0, plate_contact_mm2: 250, height_mm: 10, footprint_mm: [30, 15] }
```

- The order: least `overhang_area_mm2` (faces leaning out more than
  `angle_deg` from vertical, 30 to 70, 45 if left out), then most
  `plate_contact_mm2` (flat faces within 0.05 mm of the lowest point), then
  least `height_mm`. In each step what lies within 5 mm² (heights: 0.05 mm) of
  the best one left is a tie, which the next step settles.
- The parts are measured where the project has them. A Move or a dialog that is
  still open in the page counts; a paused Animate does not, though the card
  under Overhangs follows it.
- `fits_print_bed` is there while **Print bed** is open: whether the model
  fits in that printer, turned a quarter on the plate if need be. It does not
  change the order.
- It is a geometric guide. Strength along the layers, surface finish and
  whether supports can be reached are not weighed, and faces between parts
  count as faces.
- `show: true` opens Overhangs along the best direction with the list, for
  whole degrees; `show: false` hides it.

## Named numbers: sizes that follow each other

A tablet stands in a holder by its tail; the holder's socket is the tail
with a clearance on each side, and its walls are all one thickness. Each of
those is a named number of the project, and the sizes are worked out from
them: when the tail gets longer, the tail and the socket both follow.

```js
await corecad.run('set_number', { name: 'tail', value: 20 });
await corecad.run('set_number', { name: 'clearance', value: 0.2, description: 'Room on each side, as a 0.4 mm nozzle prints it.' });
await corecad.run('set_number', { name: 'socket', value: 'tail + 2 * clearance' });
await corecad.run('set_dimension', { sketch: 'f4', dimension: 'c9', value: 'socket' });
await corecad.run('extrude', { sketch: 'f4', distance: 'depth', operation: 'cut' });
await corecad.run('set_number', { name: 'tail', value: 30 });
// { number: { name: 'tail', value: 30, used_by: [...] }, changed: [{ feature: 'f1', dimension: 'c5', value: 30, was: 20 }, ...], ... }
```

- In `add_to_sketch`, use numbers for shape sizes and coordinates. For
  example, draw the case and lid each with a rectangle 80 mm wide. Create
  `length` with `set_number` and value 80. For each rectangle take the width
  id from the reply's `sketch.dimensions` and call `set_dimension` with
  that sketch id, dimension id and `value: "length"`. Bind matching
  positions such as `"length - 5"` too. Nonzero offsets from the origin
  have positive distances. A zero offset gives a constraint. The sketch
  row in `get_state` lists `dimension_formulas` keyed by id when present.
  One `set_number` with value 100 now changes both parts.
- **A named number** is a number or a formula of other named numbers: `+`,
  `-`, `*`, `/` and brackets, no functions. Its name is letters, digits and
  `_`, beginning with a letter or `_`; names that differ only in capitals
  are refused, so that one is not taken for the other. They belong to the
  project, not to a part: the tail and the holder are two parts.
- **A size is worked out from them** when it is given a formula instead of
  a number: the `value` of `set_dimension` and `add_dimension`, the
  `distance` and `distance2` of `extrude`, the `angle` and `rise` of
  `revolve`, the `radius` of `fillet`, the `distance` of `chamfer`, and the
  same in `edit_feature`. Arithmetic without a name (`"60/2"`) is worked
  out once, as in any field. The holes, boxes, cylinders and spheres of the
  page's own buttons take numbers only.
- **Placements and mechanisms** can share the same numbers. For example,
  with two existing parts, Driver and Slide, try the following.

```js
await corecad.run('set_number', { name: 'travel', value: 30 });
await corecad.run('move_part', { part: 'Slide', position: ['travel + 2', 0, 0], rotation: [0, 0, 'travel / 2'] });
await corecad.run('add_joint', { part: 'Driver', type: 'slider', axis: 'x', min: 0, max: 'travel' });
await corecad.run('add_joint', { part: 'Slide', type: 'slider', axis: 'x' });
await corecad.run('follow_joint', { part: 'Slide', follows: 'Driver', ratio: '-travel / 60', offset: 'travel / 2' });
```

  A change to `travel` updates all five fields together. The first joint in
  the chain stays at its current value if possible. It moves to the nearest
  value allowed by all the joints when needed. A zero ratio, reversed limits,
  limits with no common range or a loop that cannot close cancel the change.
  Changing a coordinate by hand or with `move_part` releases that component's
  formula. The other components keep theirs. A numeric component sent back
  as shown by `get_state` keeps its formula and full precision. To release it
  at that same value, send a numeric string such as `"12"` or type over the
  formula in Move. Update older tabs before editing a file with these formulas.

- **Changing a number** (`set_number`) works out again every size that uses
  it, solves the sketches with their new dimensions and builds the model
  first: it is refused, with the reason, when a size would be 0 or less, a
  sketch cannot take it, or a feature that was whole would break (`That
  would break Fillet1 (f9): …`). It is one undo step; its answer lists what
  changed.
- **A size given a number of its own lets go of its formula**: by
  `set_dimension` with a number, by a person typing a number over it, or by
  a cut made through everything. It then stands alone.
- `rename` renames a number and every formula that names it; `value: null`
  deletes it, refused while something uses it (the answer says what).
  A number that would be worked out from itself is refused.
- `get_state` lists the numbers (`numbers`: name, value, formula,
  description, `used_by`). Each part can have `formulas` keyed by `x`, `y`,
  `z`, `rx`, `ry`, `rz`, plus `joint.formulas` for `min` and `max` and
  `joint.follows.formulas` for `ratio` and `offset`. The reply to `set_number`
  lists changes by `part` and `field`, including `joint.value` when it moved.
  `get_state` also gives a feature's `formulas`, and `get_sketch` a
  dimension's `formula`; the Dimensions view and `get_selection` show it
  too (`24 = socket`).
- **What is brought in** (`import` of a project) brings its numbers: one of
  the same name and value is shared, another comes in renamed (`tail_2`),
  its formulas with it. A linked import keeps its sizes as its file has
  them, without formulas: it is not changed here.
- In the page the numbers are listed above the parts. Click one and type a
  number or a formula; a number on the model, and a dimension in a sketch's
  dialog and the position fields in Move take formulas too. Use + in
  NUMBERS to create a number. Click its name while editing to rename it.

## Shell: hollowing a body out

A tray is a block with its top opened and walls left round the rest; a
drawer has its front opened too. `shell` takes the faces to open and the
thickness of the wall:

```js
await corecad.run('shell', { faces: 'top', thickness: 2 });
await corecad.run('shell', { faces: [{ part: 'Drawer', side: 'top' }, { part: 'Drawer', side: 'front' }], thickness: 'wall' });
```

- **The outside stays** as it was; the wall goes inward, the same thickness
  everywhere, round holes and rounded edges too. Volumes are exact.
- **The faces** are given as `set_color` takes them: `"this"`, a side
  name, `{ face: index }` from `list_faces` (round faces too), each with its
  `part` or `body`, or a list; all on one body, at least one. A closed hollow
  with no opening is not made.
- **The inside is named**: each face's inside is labelled after it, so a
  sketch on the floor of a tray, a fillet along the inside or a colour holds
  when the block or the wall changes. `list_faces` lists the new faces (the
  floor inside a 20 mm tray with 2 mm walls is the flat face facing up at
  z = 2). The rim round an opening is what the opened face became: a sketch
  that was on the top is on the rim.
- Refused, with the reason: a wall that leaves nothing to take out (as
  thick as the body or more), faces on two bodies, an edge among the faces,
  a wall the kernel cannot make (`Try a thinner wall`).
- `edit_feature` changes its `thickness` (a number or a formula of named
  numbers) and its `faces`. `get_state` gives its `thickness`, how many
  faces it `opened`, and its `body`. In the page it is a row in the history;
  its wall is a number on the model, typed over there; it has no dialog.
- Not made: a wall that grows outward (the kernel rounds every outer edge
  then; draw the outside instead), walls of different thicknesses.

## Loft: a solid through outlines

A vase goes from a square foot through a narrow waist to a round mouth: one
outline at each height, each in a sketch of its own, and a solid through
them in order:

```js
await corecad.run('set_number', { name: 'height', value: 30 });
await corecad.run('add_sketch', { plane: 'XY' });                            // f1: the foot, a square
await corecad.run('add_sketch', { plane: 'XY', offset: 'height / 2' });      // f2: the waist, a small circle
await corecad.run('add_sketch', { plane: 'XY', offset: 'height' });          // f3: the mouth, a circle
// ... add_to_sketch with a shape in each ...
await corecad.run('loft', { sketches: ['f1', 'f2', 'f3'] });
```

- **A sketch on an origin plane can be moved along its normal**:
  `add_sketch` with `offset` (mm, or a formula of named numbers), the way
  the sketch faces: up for XY, towards -y (the front) for XZ, towards +x for
  YZ. `edit_feature` changes a sketch's `offset`; `get_sketch` gives it.
  Sweeps and extrusions use such sketches like any other.
- **The outlines**: each sketch has one closed outline, without holes (a
  hole is cut afterwards). They lie on parallel planes as a rule, but need
  not; they may have different numbers of sides (a square to a circle).
- **Smooth** through all of them by default; `ruled: true` is flat from one
  outline to the next. Through two outlines they are the same.
- `operation` as for extrude. Its faces are named after the edges of the
  outlines they run between; the first outline is its `start`, the last its
  `end`.
- `edit_feature` changes its `sketches`, `ruled` and `operation`; changing
  an outline or its height changes the loft. `get_state` gives its
  `sketches`, `ruled` and `operation`. In the page it is a row in the
  history, with no dialog and no numbers.
- Refused, with the reason: fewer than two sketches, a sketch twice, a
  sketch with no outline or several, an outline with a hole, a sketch of
  another part, a sketch that comes after the loft.
- Not made: a loft along a path (guide curves), sections with holes.

## Sweep: a profile along a path

A pipe is a circle carried along a path. The path is drawn in a sketch of its
own, the profile in another, across the path where it begins:

```js
// the path on XY: a line, a bend of radius 20, a line; the profile on XZ, where the path begins
await corecad.run('add_to_sketch', { sketch: 'f2', shapes: [
  { type: 'line', from: [0, 0], to: [0, 30] },
  { type: 'arc', center: [20, 30], from: [20, 50], to: [0, 30] },
  { type: 'line', from: [20, 50], to: [60, 50] } ] });
await corecad.run('add_to_sketch', { sketch: 'f1', shapes: [{ type: 'circle', center: [0, 0], diameter: 6 }] });
await corecad.run('sweep', { sketch: 'f1', path: 'f2' });
```

- **The path** is a sketch of the same part whose lines and arcs (not its
  construction geometry) make one chain, end to end, open or closed; or
  which is one circle (a ring). A path that branches, or is in pieces, is
  refused with where.
- **The profile** is closed regions of another sketch (`profiles` as for
  extrude), drawn across the path: a path on XY, a profile on XZ or YZ. It
  is carried from where it is drawn: draw it where the path begins. An open
  path is followed from its end nearest the profile.
- Where the path turns sharply the solid is mitred; along an arc it bends
  round. A profile with a hole makes a tube. Volumes are exact.
- `operation` as for extrude: a new body, joined, cut (a groove along a
  plate), or what it has in common with the bodies.
- **Its faces are named** after the edge of the profile that made them and
  the piece of the path they run along; an open path's ends are its `start`
  and `end`.
- `edit_feature` changes its `path` and `operation`; changing either
  sketch changes the sweep. `get_state` gives its `sketch`, `path`,
  `operation` and how many `profiles`. In the page it is a row in the
  history, with no dialog and no numbers.
- Not made: a profile turned as it goes (a twist), a path that is not in
  one plane, a profile that changes size along the way (that is a loft).

## Mirror: a half made whole

A part that is the same on both sides is drawn as its half, then mirrored:

```js
await corecad.run('mirror', { part: 'Bracket', plane: 'YZ' });               // the half from x = 0 to 30 becomes the whole from -30 to 30
await corecad.run('mirror', { part: 'Block', plane: 'right' });              // in a face of its own body
await corecad.run('mirror', { part: 'Bracket (left)', plane: 'YZ', replace: true });   // only the image: a left hand
```

- **The plane** is one of the part's own origin planes (`"XY"`, `"XZ"`,
  `"YZ"`), or a flat face of its body given as `add_sketch` takes a face.
  It is in the part's own frame: where the part stands does not change it.
- **The image is joined** to the bodies it is the image of: where they meet
  they are one solid, with no face left at the seam. An image that does not
  touch them is a second lump of the same body, and the mirror says so.
  `replace: true` leaves only the image: the part becomes its own mirror
  image.
- It is a step of the part's history: what comes before it is mirrored, so
  changing the half changes both sides. Each face of the image is named
  after the face it is the image of (a hole drilled later in the far end
  stays in the far end when the half grows).
- Placements stay rigid: no way of standing a part makes it a mirror
  image, so a left hand is a copy with a mirror in its history.
- `edit_feature` changes its `plane` and `replace`; `get_state` gives its
  `plane` (a name, or `{ face_of_body }`) and `replace`. In the page it is a
  row in the history, with no dialog and no numbers.
- Refused, with the reason: a part with no body yet, a face of another
  part, a face that is not flat.

## Threads: revolve with a rise

`revolve` with a `rise` moves the outline along the axis as it turns:
`rise` millimetres in each full turn. One feature makes all the turns of a
thread, a spring or a screw conveyor; do not stack slices.

```js
// a bolt: a rod of radius 12.6, and a tooth that climbs it for seven turns
run('add_to_sketch', { sketch, shapes: [                     // a sketch on XZ of the rod's part
  { type: 'polyline', closed: true, points: [[12.3, 1], [15, 2.3], [15, 2.7], [12.3, 4]] },
  { type: 'line', from: [0, 0], to: [0, 10], construction: true } ] });
run('revolve', { sketch, axis, rise: 3.5, angle: 360 * 7 });   // axis: the id of that construction line
```

- **Which way.** The outline goes along the axis the way the axis line runs
  from its first point to its second, and turns about it as a right-handed
  screw does. `flip` sends it the other way along the axis; `left_handed`
  makes it a left-handed screw. `angle` is 360 for each turn, up to 36000.
- **The tooth must cross the surface** of the body it is joined to or cut
  from. Draw it reaching a little past that surface (0.2 mm is enough): into
  the rod for a bolt, into the air of the hole for a nut. A tooth that
  stands on the surface, with a side lying in it or a corner on it, is not
  joined, and the answer says so.
- **The turns must not meet.** The outline has to be shorter along the axis
  than the `rise`, or one turn would run into the next; that is refused with
  both numbers. A real thread has a flat between its teeth.
- **The ends are blunt**: flat, where the outline starts (in the sketch
  plane) and where it stops. Let a thread run out past the end of its rod or
  through the faces of its nut, or stop it inside.
- **A fit needs clearance.** The thread of a nut is its own tooth, drawn a
  little bigger than the bolt's (0.2 to 0.4 mm for a printed thread).
- The outline may touch the axis at a corner, not along a side. It may have
  a hole in it (a hollow coil) and may be round (a spring).
- It takes a second or two for a few turns and longer for many: 17 turns
  joined to a rod about 4 s, 30 turns about 9 s.

## Bringing things in

`import` adds to the open project; it replaces nothing (`load_document`
does that).

- `import { format: "step", content }`: `content` is the text of a STEP
  file. Its solids become one new part, called "Imported 1" until
  `edit_part` names it. The part has one feature, the import, and no
  history behind it: there are no numbers to change. Everything else works
  on it as on any part: `move_part`, `measure`, a sketch on a flat face of
  it and an extrusion from there, `fillet` and `chamfer` on its edges,
  `combine` with other parts, colours, export. Surfaces and curves that
  stand alone in the file are left out; a file with no solid is refused.
- `import { format: "stl", content }` takes the ASCII text or the base64
  string of a binary STL file. For a single mesh from `export` use the
  returned `base64` field as `content`. The same command works while the
  tab is away. STL has no units. CoreCAD reads one unit as one millimetre.
  A file can contain several closed shells. They form one part, with
  enclosed shells treated as cavities. Each triangle becomes a flat face.
  Curved surfaces stay faceted, including in STEP exports. Dimensions,
  volume, mass and print checks describe that faceted solid.
  The limits are **2,000,000 bytes** before base64 and **4,000 triangles**
  per file. Reduce a larger mesh first. Repair open edges, overlapping
  triangles and degenerate faces before importing. A triangle collapsed
  onto an existing edge at a pole is skipped. If any shell fails,
  the project stays as it was.
- `import { format: "corecad", content }`: `content` is a project, as
  `get_document` gives it (an object, or its JSON text). Its parts are added
  with their histories and can be changed like those that were here. Every
  part and feature of it gets a new id; a name that is taken gets a number
  after it ("Plate (2)"). When it has more than one part standing on its
  own, they come in a new group named after that project, so that what came
  in can be moved, hidden or deleted as one; a single part comes as it is.
  The answer names the group and the parts.
- What comes in stands where it stood in its file. An import is one undo
  step.

The **Import** button takes `.step`, `.stp`, `.stl` and `.corecad` files.
It names a STEP or STL part after its file in the same undo step.

## Shared folders and files

Where the page has a store (the one at vibedit.app, since 2026-11-29; with
`?store=`, a store on the same computer instead), projects are kept in shared
folders, reached by link. Eight commands, and `import` with a link.

- **A link** is an address that ends in `#shared=` and the id of a folder or
  file with a 128-bit secret: `https://corecad.vibedit.app/#shared=<id>.<secret>`.
  What is under it is reached as `…#shared=<id>.<secret>/<id of the thing>`:
  `list_shared` gives those. Opening a link in the browser omits the part
  after `#` from the page request. Passing the link as a tool argument
  sends the complete link, including the secret, through the MCP relay.
  The server can also read links you save to your signed-in account.
- **Cloud access.** The sharing client encrypts names and file versions
  with AES-GCM before sending them to the store. While the tab is away,
  the same host runs that client for `list_shared` and `save_shared`. It
  can read the supplied link and the model before encryption. Without a
  link, `list_shared` reports the open shared file's version if available.
- **Cloud storage.** The server stores the project and private cloud exports
  unencrypted. The project uses gzip compression and base64 encoding.
  To turn off the copy, clear **Keep working when this tab is away** in
  **Connect**. The tab also requests deletion of its current copy when
  you sign out, choose **Disconnect** or get a **New address**.
  The old address may still work. When the cloud service is unavailable,
  the deletion waits until it is back. Another tab that still has the
  address can upload the project again under it. Deleting a copy under
  **Your cloud copies** retires its address (relay 0.6.1).
  A resting address keeps its copy. Check **Connect → Your cloud copies**
  after the service and your tabs reconnect.
  MCP calls still pass through the relay.
- **Away tools.** A screenshot uses headless CoreCAD. There is no live
  selection. MCP exports over 64 KiB require download. While away this
  returns a private fileId. Send GET to the configured MCP address with
  header X-CoreCAD-File set to that ID. DELETE with the same header removes
  the file. Keep the address secret.
- **What a link may do** is kept by the store with it, and `list_shared`
  says it: `"view"` reads; `"edit"` also makes folders and files, saves,
  renames and uses the bin; `"owner"` also makes links of every kind and
  takes off any link at or under it. A link reaches the folder or file it was
  made for and what is under it, never what is above. Any link makes view
  links (`share_link`), and those go when the link that made them is taken
  off (`remove_link`). Revoking is taking a link off; replacing one is
  `share_link` and then `remove_link`.
- **A top folder** is a signed-in person's. When the person has signed in
  on the page (Folders, Sign in: `list_shared` without a link says so in
  `signed_in`), `add_shared_folder { name }` makes one. Else it needs a
  ticket that a person makes at https://vibedit.app/CoreCAD/folders (an
  agent cannot sign in: ask the person), `add_shared_folder { in: ticket,
  name }`. The answer is the owner link, which the page keeps (for the
  person, when signed in); it is not to be given out. What is in a top
  folder counts against its owner's space (200 MB). In a folder,
  `add_shared_folder { in: link, name }`.
- **The places**: `list_shared` without a link lists the folders and files
  the page knows (`places`): the person's own and what was shared with them,
  each with its link and its access, and whether it is kept for the person
  (signed in: on every device they sign in on) or in this browser only.
  Several links to one thing are one place, with the link that may do most.
- **Saving**: `save_shared { to: folder, name }` saves the open project as a
  new file; `save_shared { to: file }` as a new version of the file the
  project was opened from (`open_shared`) or last saved to. Every version is
  kept. A save is refused when someone saved a newer version since: nothing
  of theirs is overwritten. `open_shared { link, version }` opens any version.
- **The bin**: `edit_shared { deleted: true }`. What is in it is still listed
  and read, takes no new versions, and is gone for good after 30 days;
  `deleted: false` takes it out. `edit_shared { name }` renames.
- **A linked import**: `import { format: "corecad", link }` brings a shared
  file's parts in as a group that shows the newest version of that file.
  Nothing in it can be changed in the project (a command that would is
  refused with the reason); the group itself is moved, named, coloured,
  hidden, copied and deleted like any; a copy of a part in it (`copy_part`,
  linked or not) stands beside it, where the part stands: ten bolts from one
  bolt of a library. `get_state` says which version it shows
  (`from_file`) and whether a newer one is known (`newer`); `update_import`
  brings it to the newest or to the version named, and keeps the ids of the
  parts that are still in the file, so linked copies, cuts and drawings of
  them go on. `unlink_part` on the group makes it the project's own. The
  project keeps a view link of that one file, made through the link given,
  so a project passed on gives no more than that: and it stops when the link
  it was made through is taken off.

The person has the same in **Folders**, a file explorer: on the left their
account (**Sign in** at vibedit.app, who is signed in, the space used) and
their places, under My folders and Shared with me, and a field for a link
someone gave; in the middle the folder that is open, with its path, back,
forward and up, a filter, and the bin shown or not; on the right what is
chosen: its versions, its links (made with a note, taken off) and what can
be done with it. New top folder (signed in), New folder, Save project here,
Open, Import, Save version, Rename (F2), Into the bin (Delete) and Restore,
Forget; a double click or Enter opens, Backspace goes up, a right click
gives the same buttons. Opening a file over a project that has something in
it asks a second click. A page opened with a `#shared=` address shows what
it opens there, and takes the link out of the address bar.

**Signing in** is the person's alone: vibedit.app gives the page a key that
reaches the store and nothing else of the account, for 30 days
(`signed-in.html` takes it, only when the page asked for it). With it the
links the person keeps are kept on the store, where the store can read them
(the owner chose that, for having everything on every device, over a
passphrase); links nobody keeps there stay out of its reach.

## Looking inside

A model can be complicated inside. Two ways of looking in, for the person in
the page (Section and X-ray in the view bar) and for an agent:

- `set_section { plane: "XZ", at: 12 }` cuts the model open along a plane
  square to an axis: `"XY"` (the cut moves along z), `"XZ"` (along y) or
  `"YZ"` (along x). What lies above `at` along that axis is not drawn
  (`flip: true`: what lies below it); the cut through each solid is filled in
  with the part's own colour, darker. `at` left out is the middle of the
  model; `plane: null` puts the model back whole.
- `inspect_section { plane: "XY", at: 5 }` measures a cut without moving
  the one in the picture. Leave out the plane to use the active section,
  optionally overriding `at` or `flip`. With a plane, the defaults are the
  middle of the visible solids and `flip: false`. At a face exactly in the
  plane it measures the material on the side that stays.
- The result gives `section`, `area_mm2`, `perimeter_mm` (including holes),
  closed contour counts (`loops`, `outer`, `holes`), `width_mm` and `height_mm`
  along the two letters of the plane and a breakdown by cut part in `parts`.
  Visible solids count separately, even at a shared edge or overlap.
  **Show alone** and the current mechanism pose apply in the browser.
  Explode offsets never apply. The cloud uses the project's pose.
  Whole circles and rounded corners across cylinders use their exact radii
  when the endpoints are known. Straight cuts along a cylinder between
  square ends use its exact radius too, except near tangency. When
  `approximate` is true the cut may depend on the display mesh. Very
  close to a tangent a thin strip or gap can fall between the mesh and
  the true surface, even on an empty cut. An empty cut returns zeros
  and an empty parts list. An open contour gives an error.
- To get the same outlines at 1:1 in mm, pass the section to `export`.
  A cut with no material cannot be exported.

```js
const cut = await corecad.commands.inspect_section({ plane: 'XZ', at: 12, flip: true });
await corecad.commands.export({ format: 'dxf', section: cut.section, download: true });
// With Section already open, use its present plane and position.
await corecad.commands.export({ format: 'svg', section: {}, download: true });
```

- `set_xray { on: true }` draws the solids see-through, with every edge
  showing.
- Both change how the model is shown, in the page and in `screenshot`. They
  never change the model, and they are not saved with it. While a sketch is
  drawn the model is shown whole.
- What a cut shows is as real as the outside: the faces inside can be pointed
  at, clicked and measured (`"this"`, `measure`), and in X-ray an edge that
  was hidden can be clicked. A click on the cut itself means the part.
- `get_selection` says how the person is looking, under `looking`:

```json
"looking": {
  "camera": { "view": "home", "towards": [-0.5774, 0.5774, -0.5774], "up": [-0.4082, 0.4082, 0.8165], "projection": "orthographic" },
  "section": { "plane": "XZ", "at": 0, "flip": true, "text": "cut along XZ at y = 0 mm: everything with y below that is taken away" },
  "xray": false
}
```

  `camera.view` is the name of a standard view when the camera stands in one
  (else null); `towards` is the way it looks, in space. When the person says
  "here" with the model cut open, what they point at is likely inside.
- The person can also look at one part alone (**Show alone** on a selected
  part). Then `looking` has `"alone": { "part": "o7", "name": "Piston" }`, and
  `screenshot` shows only that part and says so. It hides nothing in the
  project and leaves nothing out of 3D exports. There is no command for it: the
  person goes back with **Back to model**, and a change to another part
  brings the others back by itself.

## Drawings for the workshop

A drawing is a sheet of paper with views of one part, its sizes on them, and
a title block: what is printed and taken to the bench. It is kept in the
project and follows the model: change the part and the drawing shows it as it
is now, numbers and all.

```js
// a plate on A4 at 2:1: the front view with the top view below it (first angle), two sizes and a hole
await corecad.run('add_drawing', { part: 'Plate' });                   // d1: A4 at the scale it fits (1:1 here), empty
await corecad.run('edit_drawing', { scale: 2 });
await corecad.run('add_view', { look: 'front', at: [110, 150] });     // v2; answers its box on the paper
await corecad.run('add_view', { look: 'top', at: [110, 80] });        // v3, below it
await corecad.run('add_drawing_dimension', { view: 'v2', from: 'left', to: 'right' });   // 60
await corecad.run('add_drawing_dimension', { view: 'v3', from: { edge: 13 } });          // Ø8 (a rim)
await corecad.run('add_drawing_dimension', { view: 'v3', from: 'left', to: { face: 6 } });  // 40, to the hole's centre
await corecad.run('screenshot', { drawing: 'd1' });                   // a picture of the sheet, to check it
await corecad.run('export', { format: 'pdf', download: true });       // to print at 100 %
await corecad.run('export', { format: 'svg', drawing: 'd1', download: true });
await corecad.run('export', { format: 'dxf', drawing: 'd1', sheet: 1, download: true });
```

- **The paper.** `add_drawing` makes an empty A4 sheet (landscape) with a
  frame and a title block with the fields of ISO 7200: title (the part),
  drawing number, revision, date of issue (the day it was made until it is
  given), owner, drawn by, approved by, material, general tolerances (such as
  ISO 2768-m), surface finish (such as Ra 3.2), project, scale, size, units,
  sheet 1/1 and the symbol of first angle projection. Its scale is the
  largest of ISO 5455 (50:1 … 1:1 … 1:100) at which the part's front view,
  the top view below it and the view from the left beside it fit with room
  for their sizes: 1:1 for a plate of 60, 1:2 for a beam of 300. Notes, one
  to a line, stand numbered above the title block. `edit_drawing` changes
  its name (for the list and the PDF's file name), the part, the paper (A4
  to A0, or A4 upright), the one scale of all its views, how many `sheets`
  it has, and each of those fields (`""` empties one; a field left empty is
  printed empty, for a pen). Views keep where their middles stand when the
  paper or the scale changes, and grow or shrink round them. Places on the
  paper are millimetres from its lower left corner; `get_drawing` says where
  the frame and the title block are, and of each view what it `crosses`:
  the frame, the title block, another view.
- **Sheets.** A drawing can have more than one sheet (`edit_drawing
  { sheets: 2 }`), each a page of its own with its frame and title block
  (SHEET 2/2); the revision table and the notes are on the first. `add_view`,
  `add_section_view` and `add_detail_view` take the `sheet` a view stands on
  (a section or a detail is on the sheet of its view unless told otherwise),
  `move_view` moves a view to another. A section on another sheet than its
  view is named SECTION A-A, CUT ON SHEET 1, and its cutting line says SHEET 2
  under the letter; a detail likewise. Fewer sheets are refused while views
  stand on the ones that would go.
- **Views.** `add_view` puts the part as seen from one side where its middle
  is to stand: `front` (from -y, z up), `back`, `left`, `right`, `top` (from
  +z), `bottom`, or `iso` (a picture from the front, the right and above).
  The edges and outlines are those OpenCascade's hidden-line removal finds;
  edges behind the solid are dashed (not in `iso`), where faces meet without
  a corner a thin line, and what is round has its centre lines. Views are
  placed by **first angle projection** (ISO, as in Europe): the top view
  below the front view, the view from the left to its right, the view from
  the right to its left, each lined up with the front view. The answer gives
  the view's box on the paper, so the next one can be placed beside it;
  `move_view` moves it with its dimensions.
- **Lined up.** `align_view` lines a view up with another that looks across
  the paper the same way (the top view under the front view: each point of
  the part at the same x) or up it the same way (the views from the left and
  the right beside it: the same height); sections the same way. It then
  moves only along that line, goes with the other view when that one moves,
  and stays lined up when the model changes; `with: null` frees it where it
  stands. An iso view or a detail is lined up with none, nor views on
  different sheets; a view moved to another sheet is freed, and those lined
  up with it.
- **Sections.** `add_section_view` cuts the part along a straight line
  across a view from a side (`cut: "horizontal"` or `"vertical"` on the
  paper), `through` a coordinate of space along the axis the line runs
  square to (a horizontal cut of the front view at a height z; through the
  middle of the part when it is left out), and shows it square onto the cut:
  what the plane goes through is hatched at 45°, nothing hidden is drawn, and
  it is named SECTION A-A under it. The view it is cut from gets the cutting
  line: a thin chain line, thick at its ends, with arrows the way the section
  looks and the letter at each end. A horizontal cut is seen from above (put
  it below its view, where the top view would be), a vertical one from the
  right (to its left); `flip` looks from the other side. Letters go A, B, …
  leaving out I, O and Q. Sizes are added to a section as to any view: the
  depth of a blind hole, the thickness of a wall. A view taken off takes its
  sections with it.
- **Details.** `add_detail_view` draws a round piece of a view larger:
  `around` its middle and `radius` on the paper as the view is drawn, a
  `scale` of its own (twice the view's when it is left out), `at` where it
  stands. The view gets a thin circle with a letter round that piece; the
  detail is the piece clipped to a circle, named DETAIL B (5:1). Sections and
  details share the letters.
- **Threads** made by `revolve` with a `rise` are drawn as ISO 6410 draws
  them, not as the helix they are: a bolt's outline at the crests (the major
  diameter) with thin lines at the root, a nut's hole at the crests of its
  thread (the minor diameter) with thin lines at the major; seen along the
  axis, three quarters of a thin circle at the root. Only the drawing does
  this; the model keeps its real thread. Its size is a dimension of the
  thread itself, `from: { thread: "f7" }` (the revolve): written as ISO 965
  names it, M30×3.5 (the major diameter × the pitch), across it from the side
  or with a leader seen along its axis; a tolerance class from
  `edit_drawing_dimension` follows a hyphen (M30×3.5-6g), and a left-hand
  thread ends in -LH.
- **Dimensions.** `add_drawing_dimension` draws a size in a view with
  extension lines, arrows and its number, measured from the model the way
  `measure` measures: between two parallel faces, two holes (centre to
  centre), a hole and a face (to its centre), two edges; or of one thing: a
  hole or a round edge (its diameter), an arc (its radius), a straight edge
  (its length); between two lines of the view that are not parallel (flat
  faces seen from their side, straight edges lying flat in it), the angle
  between them, with an arc. The page places it outside the view, each new one on that
  side further out than the last: give the small ones first. It must lie
  flat in its view, as a length that is not seen shortened: the width of a
  plate in the front or the top view, the diameter of a hole in the view that
  looks into it (a leader with Ø) or from its side (across it). Anything else
  is refused with the reason. `along: "horizontal"` or `"vertical"` draws
  only that part of a distance that runs at a slant. What it measures is kept
  as a fillet keeps its edges, so it is found again after a rebuild; when it
  is gone, `get_drawing` says so and the sheet leaves it out.
- **Tolerances.** A size with no tolerance of its own falls under the
  general tolerances of the title block. `edit_drawing_dimension` gives one
  its own, written after the number: `"±0.1"` (`"+-0.1"` is written so too),
  `"+0.2/-0"`, or a fit such as `"H7"` (Ø8H7).
- **Where a size stands.** The page puts each size outside its view, each new
  one further out. `edit_drawing_dimension { at: [x, y] }` puts its number
  there instead: the dimension line runs under it (and on under the number
  when it stands past an end), a leader goes out to it, an angle's arc runs
  through it. It is kept from the middle of its view, so it goes with the
  view; `at: null` puts it back. `get_drawing` gives each size's `at`.
- **Revisions.** `add_revision` adds a row to the revision table above the
  title block: the next letter, today, what changed (`description`) and
  `by` whom; the title block's REV is the newest letter.
- **Surface symbols.** `add_surface_symbol` puts the ISO 1302 symbol on a flat
  face seen as a line in a view: its `value` (Ra 1.6), and `process`: `any`,
  `removal` (it must be machined: a bar across) or `no_removal` (a circle in
  it). Where the face looks up it stands on it, else at the end of a leader.
  What has no symbol of its own is as the title block's surface finish says.
- **Datums and geometric tolerances.** `add_datum` names a datum (ISO
  5459) with the next free letter (A, B, …, not I, O or Q): on a face seen as
  a line, a filled triangle on it and a line out to the letter in a square;
  on a `dimension`, the axis or middle plane of what it sizes, the triangle
  in line with its dimension line (under the number of a diameter seen
  round). `add_geometric_tolerance` puts a tolerance (ISO 1101) in its frame:
  the symbol of its `characteristic`, its `value` (`"0.05"`, `"Ø0.1"` for a
  round zone) and the `datums` it refers to, the primary first. On a face, a
  leader with its arrow on the face; on a dimension, the frame in line with
  the end of its dimension line, or after the number of a diameter. Form
  (straightness, flatness, circularity, cylindricity) refers to no datum;
  orientation (parallelism, perpendicularity, angularity), concentricity,
  symmetry and run-out refer to one at least; position and the profiles may.
  A datum it names must be on the drawing. Both stand outside the view,
  past the sizes on that side.
- A round face seen from its side (a hole, a pin) is a line for a surface
  symbol, a datum or a tolerance: its outline above its axis.
- `remove_from_drawing` takes views, dimensions and the rest off by id (a view
  takes what is in it, a dimension the datums and tolerances on it);
  `delete_drawing` deletes one; deleting the part deletes its drawings.
- **Seeing it.** `screenshot { drawing, sheet }` is a picture of a sheet;
  `export { format: "pdf" }` the drawing as a page for each sheet at its true
  size (lines and text, not a picture): printed at 100 % it measures what its
  scale says. In the page the list has **Drawings** under the parts; a click shows
  the sheet over the model with **PDF** and **Close** (Esc), and a command
  that changes a drawing shows it.
- **One sheet as vectors.** With the drawing open, choose **Export → Workshop
  drawing → SVG** or **DXF**. In `export`, supply `drawing` by name or id.
  The optional `sheet` counts from 1. It defaults to the sheet shown for that
  drawing, or the first sheet if the drawing is closed or the tab is away.
  PDF always includes all sheets. Each millimetre in a vector file is one
  millimetre **on the paper**. At 2:1, a 60 mm part spans 120 mm and its
  dimension still reads 60.
  - SVG uses the white sheet, line widths, dash patterns and text shown in
    the page. DXF is ASCII R12 with the origin at the lower left. Layers
    are `VISIBLE`, `HIDDEN`, `CENTER`, `HATCH`, `DIMENSIONS` and `FRAME`.
    Dimensions are lines, filled arrows and editable text. Text appearance
    depends on the viewer's font and support for DXF character escapes.
  - Both return `text`, the drawing id, sheet number, paper width and height
    in mm, filename and byte count. Check `not_drawn` for problems such as a
    dimension whose face is gone. With `download: true`, the browser saves
    the file or the cloud returns a private file id in place of the text.
    MCP requires this for files over 64 KiB.
- **By hand.** A person makes a drawing in the page through the same
  commands: **Drawing** under a selected part makes one; the bar of the
  sheet has its paper, its scale (a smaller one makes every view smaller)
  and which sheet is shown (with *Add a sheet*, and *Take off sheet 3* when
  the last is empty); **Add view** shows the view's outline under the
  pointer, red where it would reach past the frame, with its size and what
  to do when it is too large, and a click on the paper places it; a view is
  dragged to move it, and a selected view moves to another sheet with *Move
  to*; a view placed or dropped within 6 mm of the line on which it lines up
  with another is lined up with it (a dashed guide shows it), and *Lined up
  with* on a selected view lines it up or frees it; the number of a size is
  dragged to move it, and *Put back* puts it where the page puts it; *Take
  off* (or Delete) takes off what is selected; the wheel zooms about the
  pointer, a drag on the paper (or with the right or middle button) moves it,
  and **Whole sheet** shows all of it again; **Add view**, *Section*, a click on a view where the cut is to
  go (near a hole it goes through the hole's centre) and a click where the
  section is to stand makes a section; **Size**, then a click on a line of a view (an edge, a face
  seen from its side, a hole) and on a second one, draws the distance between
  them, or Enter (or the same line again) the size of the one; a click on a
  size's number selects it and gives a field for its tolerance; *Detail*
  in **Add view** is a click at the middle of a piece of a view, one for how
  far it reaches and one where it stands; **Surface** and a click on a face
  seen as a line asks for its Ra; **Size** on the lines of a thread is its
  size, M30×3.5; **Datum** and a click on a face seen as a line, or on the
  number of a size, names the next datum; **Tolerance** and such a click asks
  for the characteristic, the value and the datums; Delete takes off the
  selected view, size, symbol, datum or tolerance; **Sheet…** sets the title
  block and the notes, and adds or takes off revisions; **Delete drawing**
  deletes the drawing.
- Not drawn (yet): sections along a bent line or of an iso view, broken
  views, welding symbols, modifiers in a tolerance frame (Ⓜ, Ⓛ; write them
  in the notes), sheets of different sizes in one drawing.

## Colours and export

- `set_color { part, color }` colours a part; `set_color { faces, color }`
  gives single faces a colour of their own (`"this"`, a side, `{ face:
  index }`, or a list). A colour is `#rrggbb` or a name (red, orange, yellow,
  green, teal, blue, purple, pink, brown, black, white, grey); `null` takes
  it away. A linked copy shows its original's colours unless it is given one
  of its own.
- `export { format: "3mf" }` is the file for a slicer: every part that is to
  be seen is an object of its own, with the part's name and colour, where it
  stands; painted faces are painted triangles. Tools that were used up and
  hidden parts are left out.
- `export { format: "glb" }` returns binary glTF 2.0 as base64 for Blender
  and 3D viewers. Each visible part is a named mesh node in its assembled
  position, in metres with Y up. Part colours and painted faces become
  materials. Use `download: true` for a browser download or, while away,
  a private `fileId`. MCP requires this above 64 KiB.
- `export { format: "stl" }` is one mesh of everything, because an STL file
  cannot tell objects apart; `per_part: true` gives a zip with one STL for
  each part instead.
- `export { format: "step" }` has exact solids, named and coloured.
- For a [workshop drawing](#drawings-for-the-workshop), use `export` with
  `drawing` and `format: "pdf"` for all sheets or `"dxf"` or `"svg"` for one
  sheet. Never combine `drawing` with `face`, `sketch` or `section`.
- Without `drawing`, `export` with `format: "dxf"` or `"svg"` takes one of `face`, `sketch` or
  [`section`](#looking-inside) for 1:1 mm outlines, holes first. Omit all
  three to use the selected flat face or sketch. DXF uses ASCII R12
  (`LINE`, `ARC`, `CIRCLE`, `POLYLINE`) on layers `OUTER` and `HOLES`.
  SVG uses mm width, height and `viewBox` with hairline strokes and no fill.
- `export { part: "Plate" }` (with 3D formats) exports only that
  part and what stands under it; `part: "this"` the part the person has
  selected.
- The project itself is `get_document`.

## The commands

Arguments in brackets are optional.

| Command | Arguments | What it does |
|---|---|---|
| `get_state` | - | The model at a glance: parts with their place, parent and history; features with status and main numbers; bodies with volume and bounding box in space; the current part. Start here. |
| `get_selection` | - | What the person has clicked and what their mouse rests on: faces, edges, part, feature and number, with where they are and what made them; and how they are looking at the model (camera, cut, see-through). |
| `measure` | [from], [to] | How big a face or an edge is; how far apart or at what angle two are. |
| `check_interference` | - | Checks visible assembled solids (including current joint positions, independent of Explode) for volumetric overlap above 0.001 mm³; returns each colliding pair, overlap volume in mm³ and world bounding box. |
| `check_clearance` | [min_mm] | Finds visible solids closer to each other than `min_mm` (0.01 to 10, default 0.2 mm), which fuse when printed in place. Returns the pairs, tightest first: `status` (`overlap`, `touching` or `tight`), `distance_mm` on the true curved surfaces and the nearest points `point_a` and `point_b` in world mm. A gap of `min_mm` itself passes. Parts are measured where the project has them, as by `check_interference`: neither Explode nor a paused Animate moves them. `approximate: true` marks a distance measured on the display mesh, and `unchecked` lists pairs that could not be compared. |
| `check_thickness` | [min_mm], [show] | Checks local wall thickness of visible solids for 3D printing (default 1.2 mm); returns minimum measured thickness, thin surface area and share (critical < 50% vs warning), per-part results, and optionally toggles Thin walls in the 3D view. |
| `check_draft` | [axis], [min_angle_deg], [show] | Checks the [draft angles](#draft-angles-for-a-mould) of visible solids against the direction they are pulled out of a mould: area and share that is `positive`, `insufficient` or `undercut`, the lowest angle, and the same per part. |
| `recommend_orientation` | [angle_deg], [show] | Ranks the [six ways to lay the model on a printer's plate](#the-best-way-to-lay-a-print) by overhang, contact with the plate and height. |
| `inspect_holes` | [part], [show] | Lists the [cylindrical holes](#the-holes-of-a-part) of visible solids: kind, diameter, depth, axis, position and the metric screw each is near, and the same grouped by size. |
| `center_of_mass` | [show] | Reports [center of mass and balance](#center-of-mass-and-balance) for the visible assembly, with signed margin in mm. |
| `get_bom` | - | Lists [visible parts and material totals](#parts-list-and-materials) at 100% infill. |
| `get_document` | - | The whole project as JSON, as Save writes it. |
| `load_document` | document | Replaces the open project. |
| `new_document` | [name] | Starts an empty project. |
| `edit_document` | [name], [description] | Renames the project, or says what it is and what it is for. |
| `set_number` | name, [value], [rename], [description] | Makes or changes a named number: a number or a formula of others; what is worked out from it follows. `value: null` deletes it. |
| `get_sketch` | [sketch] | One sketch in full: entities with coordinates, dimensions and constraints with ids, degrees of freedom, closed regions. |
| `list_faces` | [body], [part] | The faces of a body: index, kind, centre, area, normal, and which side a flat face is. |
| `list_edges` | [body], [part], [edges] | The edges that can be filleted or chamfered, optionally only those matching a description. |
| `add_sketch` | [plane], [part], [offset] | An empty sketch on an origin plane of a part (moved along its normal by `offset`) or on a flat face. |
| `add_to_sketch` | [sketch], shapes | Adds shapes to a sketch. |
| `set_dimension` | [sketch], dimension, value | Changes a driving dimension; everything built on the sketch is rebuilt. |
| `add_dimension` | [sketch], refs, [value], [mode] | Adds a driving dimension. |
| `add_constraint` | [sketch], type, refs | Adds a geometric constraint; refused with the reason if it conflicts or repeats. |
| `remove_from_sketch` | [sketch], ids | Removes entities, dimensions or constraints. |
| `extrude` | [sketch], [profiles], [distance], [through_all], [operation], [distance2], [flip] | Extrudes regions of a sketch: new body, join, cut or intersect. |
| `loft` | sketches, [ruled], [operation] | A solid through the one outline of each of two or more sketches, in order, smooth or ruled. |
| `sweep` | sketch, [profiles], path, [operation] | Carries closed regions of a sketch along the chain of lines and arcs (or the circle) of another: a pipe, a rail, a ring. |
| `revolve` | [sketch], [profiles], axis, [angle], [rise], [left_handed], [operation], [flip] | Turns regions of a sketch about a line of that sketch: new body, join, cut or intersect. With a `rise` they also move along the line as they turn: a thread. |
| `import` | format, content or link | Brings in a STEP or STL part, the parts of another CoreCAD project with their histories, or a linked import from a shared file. |
| `fillet` | edges, radius | Rounds edges. |
| `chamfer` | edges, distance | Bevels edges. |
| `shell` | faces, thickness | Hollows a body out: the faces opened, a wall of the thickness inside the rest. |
| `mirror` | [part], plane, [replace] | Mirrors a part's bodies in a plane and joins the image to them (a half made whole), or leaves only the image. |
| `edit_feature` | id, and what to change | Changes a feature's parameters, name, description or suppression. |
| `delete_feature` | id, [with_dependents] | Deletes a feature (and, if asked, what is built on it). |
| `add_part` | - | An empty part at the origin, for sketches. |
| `add_group` | - | An empty group at the origin: a container that keeps parts together. |
| `combine` | [part], with, operation, [keep] | Joins other parts to a part, cuts them out of it, or keeps what they share. |
| `move_part` | [part], [position], [rotation], [parent] | Places a part: where it stands, how it is turned, what it stands under. |
| `add_joint` | [part], type, axis, [flip], [min], [max] | A joint: the part turns about (revolute) or slides along (slider) an axis taken from the model, where it stands under its parent. |
| `edit_joint` | [part], [value], [min], [max] | Moves a part on its joint, or changes its limits. |
| `follow_joint` | [part], follows, [ratio], [offset] | Makes a part's joint move with another's, `ratio` times as far; `follows: null`: on its own again. |
| `pin_part` | [part], [axis], on | Holds a line of the part on a line of another, closing a loop of joints; `on: null` takes it off. |
| `delete_joint` | [part] | Takes a joint off; the part stays where it stands. |
| `copy_part` | [part], [linked] | A copy of its own, or a linked copy that follows the original, where the original stands. |
| `set_color` | color, [part], [faces] | A colour for a part, or for single faces. |
| `edit_part` | [part], [name], [description], [hidden], [material] | Names, describes, hides or shows a part or sets its [material](#parts-list-and-materials). |
| `unlink_part` | [part] | Turns a linked copy into a part of its own; a linked import into the project's own. |
| `delete_part` | [part], [with_dependents] | Deletes a part with its history and what is under it. |
| `undo`, `redo` | - | As the buttons. |
| `cancel_edit` | - | Closes a sketch or dialog that is open in the page, discarding. |
| `export` | [format], [drawing], [sheet], [part], [per_part], [face], [sketch], [section], [download] | 3MF, GLB, STL or STEP, a drawing as PDF or one sheet as DXF/SVG, a flat face, sketch or section as 1:1 mm DXF (R12, `OUTER`/`HOLES` layers) or SVG. |
| `screenshot` | [max], [dimensions], [drawing], [sheet] | The 3D view as it stands, as a PNG data URL, with the driving numbers on it if asked; or a sheet of a drawing. |
| `set_view` | [view], [fit] | Turns the camera to a standard view and fits the model. |
| `inspect_section` | [plane], [at], [flip] | Measures the [cross section](#looking-inside) of visible solids, including holes, without changing the view. |
| `set_section` | plane, [at], [flip] | Cuts the model open along a plane to look inside, or (plane null) shows it whole again. |
| `set_xray` | on | Draws the solids see-through, or solid again. |
| `add_drawing` | [part] | An empty sheet (A4, frame and title block) for views of a part, at the scale its views fit. |
| `edit_drawing` | [drawing], [name], [part], [sheet], [scale], [sheets], and the fields of the title block | Its name, part, paper, scale, number of sheets; drawing number, revision, date, owner, drawn and approved by, material, general tolerances, surface finish, notes. |
| `edit_drawing_dimension` | dimension, [tolerance], [at] | A tolerance written after a size's number (±0.1, H7), or none; where its number stands, or back where the page puts it. |
| `delete_drawing` | drawing | Deletes a drawing. |
| `add_view` | [drawing], look, at, [sheet] | A view of the part from one side (or iso) with its middle at a place on a sheet. |
| `add_section_view` | view, cut, [through], [flip], at, [sheet] | The part cut along a line across a view, hatched, named SECTION A-A; the cutting line on that view. |
| `add_detail_view` | view, around, radius, [scale], at, [sheet] | A round piece of a view drawn larger, with its circle and letter on that view. |
| `add_revision` | [drawing], description, [by] | A row of the revision table: the next letter, today. |
| `add_surface_symbol` | view, face, [value], [process] | The ISO 1302 surface symbol on a face seen as a line. |
| `move_view` | view, at, [sheet] | Moves a view with what is on it, on its sheet or to another. |
| `align_view` | view, with | Lines a view up with another (the same x, or the same height), or frees it. |
| `add_drawing_dimension` | view, from, [to], [along] | A size in a view, measured from the model (a thread: M30×3.5); refused where it would be seen shortened. |
| `add_datum` | [view], [face] or [dimension], [letter] | A datum (ISO 5459) on a face or on what a size sizes. |
| `add_geometric_tolerance` | [view], [face] or [dimension], characteristic, value, [datums] | A geometric tolerance (ISO 1101) in its frame. |
| `remove_from_drawing` | ids | Takes views, dimensions, symbols, datums, tolerances, revisions off. |
| `get_drawing` | [drawing] | The drawing: paper, scale, sheets, frame, title block, views with their sheets, boxes and what they cross, dimensions, symbols, datums, tolerances. |
| `list_notes` | [id], [status] | The notes on the model: what each marks (part, face, edge or point), where (in space and in the part's frame, mm), whether it is still there, its text, author, status and thread. |
| `add_note` | text, at, [marks], [author] | A note of the agent's own, pinned to what `at` names. |
| `edit_note` | id, [reply], [resolved], [text], [author] | A reply in its thread; resolved or open again; its text. |
| `delete_note` | id | Takes a note off, with its thread. |
| `reload_app` | - | Reloads the tab so that it runs the newest CoreCAD; the project is kept. |

Where the page has a store ([Shared folders and files](#shared-folders-and-files)):

| Command | Arguments | What it does |
|---|---|---|
| `add_shared_folder` | in?, name | A folder in a folder (its link), or a top folder (no `in` when the person is signed in, else a ticket from vibedit.app/CoreCAD/folders): then its owner link. |
| `list_shared` | link? | What a link opens: a folder's contents with their links, or a file's versions; its access, the bin, the links it may see. Without a link: the places the page knows, and who is signed in. |
| `open_shared` | link, [version] | Opens a shared file as the project (replacing the open one). |
| `save_shared` | to, [name] | Saves the project as a new file in a folder, or as a new version of the file it came from. |
| `edit_shared` | link, [name], [deleted] | Renames, or puts in the bin and takes out. |
| `share_link` | link, access, [note] | A new view, edit or owner link. |
| `remove_link` | link, id | Takes a link off, and the view links made with it. |
| `update_import` | part, [version] | A linked import to the newest version of its file, or another. |

`edit_feature` takes, for every feature: `name`, `description` and
`suppressed`; for an extrusion: `distance`, `through_all`,
`distance2` (0 for none), `operation`, `flip`; for a revolve: `angle`,
`rise`, `left_handed`, `axis`, `operation`, `flip`; for a fillet: `radius`; for a chamfer:
`distance`; for a combine: `operation`, `with`, `keep`. For what a person
made with the page's own tools: a hole `diameter`, `depth`, `through_all`,
`at`; a box `size`, `origin`; a cylinder `diameter`, `height`, `origin`; a
sphere `diameter`, `origin`. If `get_state` shows `symmetric: true`, changing
`flip` alone leaves the geometry unchanged. A finite `distance` splits
equally between the two sides. To switch to a one-sided cut, give a
finite `distance` and `distance2: 0` together, with the desired `flip`.
For a one-sided through cut, then set `through_all: true` in a second edit.

## Where the code is

- `src/api/commands.js`: the commands and the `tools` list.
- `src/api/shapes.js`: shapes into constrained sketch geometry (pure).
- `src/api/select.js`: faces and edges by description, where the part
  stands (pure).
- `src/doc/parts.js`: parts, their hierarchy, copies and what is shown (pure).
- `src/doc/joints.js`: joints, their limits and where their axes are (pure);
  `localOf` in `parts.js` applies them. `test/joints.test.html` tests them and
  descriptions; `tools/e2e_joints.py` goes the whole way, by command and by
  hand.
- `src/doc/library.js`: linked imports: made, kept from changes, updated (pure).
- `src/doc/numbers.js`: named numbers and the sizes worked out from them
  (pure); `src/core/num.js` reads formulas. `test/numbers.test.html`, and
  `tools/e2e_numbers.py` the whole way, by command and by hand.
- `src/api/shared.js`: the commands for shared folders; `src/share/`: the
  seals (`crypto.js`), the client of the store (`client.js`), what the page
  remembers and the person signed in (`page.js`), Folders (`explorer.js`);
  `signed-in.html` takes a sign-in from vibedit.app; `bridge/store.js`: the store.
- `src/origin.js`: CoreCAD's address and the one it had; `src/moved-first.js`,
  `src/moved.js`, `src/move-in.js` (`move.html`) and `src/move.js`: work a
  browser still keeps at the old address, moved to the new one.
- `test/share.test.html` and `bridge/test/store.test.js`; `tools/e2e_share.py`
  goes the whole way with a store on this computer.
- `src/api/measure3d.js`: sizes of faces and edges, and what lies between two (pure).
- `src/api/dimensions.js`: the driving numbers of a feature and where they
  are on the model, for the page's Dimensions view (pure).
- `src/drawing/`: drawings. `model.js` what a drawing is in the project and
  its changes, `layout.js` the sheet (views at the scale, dimensions, centre
  lines, frame, title block), `pdf.js`, `svg.js` and `dxf.js` the sheet written out,
  `font.js` the widths of Helvetica, `pick.js` what a click on a view
  means, all pure; `make.js` the lines of the
  views from the kernel (`views` in `src/kernel/engine.js`: HLRBRep_Algo).
- `test/api-shapes.test.html`: tests of the pure modules;
  `test/drawing.test.html` of drawings, with the kernel.
- `tools/e2e_api.py`: every command against the real kernel, with expected
  volumes and boxes, and the list of commands itself; run it with
  `python tools/e2e_api.py`.

## Over MCP

The same list is what an MCP client sees through the bridge
([bridge/README.md](../bridge/README.md)): the tab connects to a relay and
names a code, Claude is given the address that ends in that code, and each
tool call runs here as `corecad.run(name, args)`. A screenshot arrives as a
picture; every other answer as JSON text; a refused command as an error with
its sentence.

For a print, place the parts with `move_part`, checking that their world
boxes in `get_state` start at Z = 0. Check the gaps between them. If you
made print copies, keep the separate assembly hidden during both the
orientation check and the export.
Use `download: true` for print files. MCP refuses inline exports over
64 KiB, even for one part or a zip. In a connected browser the reply
confirms the download was requested and gives the filename and byte
count. Only while away does a private file id allow retrieval over MCP.

### When the tools a client sees are not the tools the tab has

Two things are kept longer than an update of CoreCAD:

- **The tab runs the files it loaded.** A tab that stays open, or that was
  reloaded while the browser still kept some files, runs an older CoreCAD and
  tells the bridge the commands of that one. `get_state` says so under `app`
  (`update_available`, with the build that is published), the page shows an
  **Update** button, and `reload_app` reloads the tab: every file of the
  published version is fetched past the browser's cache first, the project
  comes back from the browser's own save, and the tab connects again under
  the same address. Undo history does not survive it.
- **An MCP client keeps the list of tools it read when it connected.** The
  relay answers `tools/list` afresh every time, but it cannot tell a client
  that the list has changed (it holds no connection to it), so a client sees
  new commands, and stops seeing ones that were taken out, when it reads the
  list again: reconnect the server in the client, or start a new
  conversation. A call to a tool that is no longer there is answered with
  `CoreCAD has no tool "…"`.

WebMCP registration (the page declaring these tools to the browser's own
agent) is not done.
