# CoreCAD

A simple, constraint-based CAD program for 3D modelling, in the browser:
sketch on a plane, constrain and dimension the sketch, extrude it, cut holes
and pockets, round and bevel the edges, export for printing. An agent can
also revolve, sweep along a path, loft through outlines, hollow a body out
(shell), mirror a half into the whole, and size everything from named
numbers that the sizes follow. Build a scene
from several parts: place them, copy them, start them from a box, a cylinder
or a sphere, and join or cut them with each other. Inspired by the way
Fusion 360 works.

**[Open CoreCAD](https://corecad.vibedit.app/)**. No installation or account required. For local work, use browser autosave or downloaded files without connecting an agent or using shared folders.
The geometry libraries load from a CDN, so the first visit needs internet access.

A browser that keeps no project of yours opens with an example to look at: a
single-cylinder engine an agent made, cut open. **Section** closes it,
**Joints** shows the rings that turn its crank, and every size can be
changed. **New** starts your own project, and has **The example** when you
want the engine back.

## Works best with an agent

CoreCAD is made to be driven by an AI agent (Claude, ChatGPT, Cursor,
VS Code, Codex, Gemini CLI or any other that speaks MCP), with you watching
and directing. An empty project (**New**) opens on the connection:

1. **Copy for your agent**: the address of this tab, shown there, with a
   note that says what it is (a remote MCP server, no sign-in) and asks the
   agent to add it. Copying connects the tab too (**Connect only** connects
   without copying, for an agent that has the address already). Signed in
   (under Folders), the agent works on in the cloud when the tab goes away
   (closed, asleep, in the background on a phone), and the tab gets the
   work when it is back; else keep the tab open.
2. Paste it into your agent's chat. An agent that can add an MCP server
   itself (Claude Code, Codex, Cursor and the like) does; in a chat app
   (Claude, ChatGPT) it tells you where the address goes (**copy the
   address only**, for a connector's address field).
3. Ask for a part. Every step appears in the tab, where you check it, click
   a face and say "this", and undo what you do not want.

The relay can read what passes through MCP, including complete sharing links.
For signed-in users, **Keep working when this tab is away** is on by default.
With that option on, the server stores the project and private cloud exports
without encryption.
To stop keeping a cloud copy, clear that option in **Connect**.
The tab also requests removal of its current copy when you sign out,
choose **Disconnect** or get a **New address**.
The old address may still work. If the cloud service is down, the deletion
waits until it is back. Another tab that still has the address can upload
its project under it again. A copy you delete under **Your cloud copies**
takes its address with it: a tab that still has it gets a new address.
A resting address also retains its copy.
Check **Connect → Your cloud copies** after the service and your tabs
reconnect. The list includes copies for addresses this browser has lost.

More on how it works, and what the address protects, under
[Scripts and agents](#scripts-and-agents) and in
[bridge/README.md](bridge/README.md).

## Make a first part by hand

1. On an empty project (**New**), choose the **XY** plane and press **R** for a rectangle. Click the origin,
   then the opposite corner. You can type width and height before placing it.
2. Press **Esc** to select. Click a line and press **D** to dimension it.
   Blue geometry can move; green geometry is constrained. Shift-click selects
   several points or curves for geometric constraints.
3. **Finish sketch**, then **Extrude**. Choose closed areas, an operation and
   a depth. Apply accepts the preview.
4. Select a flat face and **Sketch** again, or use **Hole**. A face sketch can
   be extruded as a cut; **Reverse direction** points it into the part.
5. Select solid edges and use **Fillet** or **Chamfer**. Add more edges in the
   preview. Invalid sizes explain the failure and keep the earlier solid.
6. Double-click a feature in the history to edit it. Dimensions can also be
   edited by double-clicking their labels inside a sketch.
7. **Save** downloads an editable `.corecad` project. **Export** produces
   3MF for printing (every part an object of its own in the slicer, with its
   name and colours), GLB for 3D viewers, STL, or STEP with exact solid geometry.

## Several parts

A project is made of parts. Each part has its own history, listed under it,
and its own place.

- **Export → Parts list / BOM** lists visible parts in tree order with
  their colours, sizes, volume, area and estimated mass. Choose a row to
  frame the part in 3D. **Download CSV** saves the parts, the subtotals by
  material and the total. **Show alone** limits the list to what you see.
- **Edit materials** in the list saves a material with each part you change.
  Linked copies follow their originals. Click the mass in the status bar to
  set the default material for the other parts in this browser. All estimates
  assume solid parts at 100% infill.
- **Box**, **Cylinder** and **Sphere** start a part without a sketch.
  **Part** starts an empty one: the next sketch goes into it.
- Select a part in the list or by clicking it in the view. **Move** (or a
  double-click on it in the list) places it: drag an arrow to move it in
  steps of 1 mm, drag a ring to turn it in steps of 15° (Shift: single
  degrees, Ctrl: freely), or type a position, or an angle to turn by about X,
  Y or Z. Each ring and button always turns about its own axis, round the
  middle of the part. Its parent is chosen there too, or by dragging the part
  onto another in the list; a part moves with its parent.
- **Revolve** (by command, for now without a dialog in the page) turns closed
  areas of a sketch about a line of that sketch: anything that is turned on
  a lathe. It has a row in the history, and its angle stands on the model
  where it can be clicked and typed over. With a **rise** the areas climb the
  line as they turn, so a thread, a spring or a screw is one feature: a
  tooth, a rise for each turn and 360 degrees for each turn.
- **In a headset** (the **Headset** button, where the browser has one: a
  Quest's browser, say) the model stands in the room at its real size. The
  grips hold it, turn it and size it, and with the trigger of the same hand
  it moves a fifth as far, for placing it exactly; what is held is steadied
  against the trembling of the hand, and stays where it was held when the
  grip is let go; a trigger points and chooses, and the
  other trigger held with it gives the distance between two things; A or X
  cuts the model open through its middle, and makes it whole again; B or Y
  makes it see-through. Under the model stands a plate with the switches of
  the view's bar (Dimensions, Measure, Section, X-ray, Joints): point at
  one and pull the trigger. Its **1 : 1** puts the model back at its real
  size where it stands, and beside it the plate says how big the model
  stands when it is not that. While the model
  is cut open the plate has a second row, as the bar on the screen has: the
  plane the cut lies along (XY, XZ, YZ) and **Flip**, the other half. The
  stick, pushed sideways, moves the cut along its axis, gently for slowly
  (up and down it makes the model bigger and smaller), and the cut says
  where it is meanwhile. The plate's **?** lists what the hands do, there
  in the headset, until the list's **×** puts it away. A joint that shows
  its handle has it in the room, a ring or an arrow: point at it, hold the
  trigger, and the part goes with the hand. What is pointed at there is
  what an agent takes "this" to mean.
- **On another device**: when the tab is connected (**Connect**), the dialog
  shows a QR code. A headset or a phone that opens it shows this tab's model,
  live, points at it and moves parts on their joints (a headset that cannot scan opens `view.html` and
  reads the code there through its own camera); the model, the kernel and the agent stay in the
  tab ([bridge/README.md](bridge/README.md)).
- **Import** brings in STEP solids, a closed STL mesh as a faceted solid,
  or the parts of another CoreCAD project with their histories. CoreCAD
  reads ASCII and binary STL in millimetres, up to 2 MB and 4,000 triangles
  per file. Reduce larger meshes before importing.
- **Drawings** for the workshop: views of a part on one sheet or several
  with its sizes and tolerances, sections and details, thread sizes,
  datums and geometric tolerances, a title block and notes, made by an agent
  or by hand (**Drawing** under a selected part; on the sheet the paper, the
  scale and the sheet in its bar, **Add view**, **Size**, **Surface**,
  **Datum**, **Tolerance**, **Sheet…**; see [docs/COMMANDS.md](docs/COMMANDS.md),
  "Drawings for the workshop"). They are listed under the parts; a click shows the sheet over
  the model. **PDF** saves all sheets to print at 100 %. **Export → Workshop
  drawing** also saves the current sheet as SVG or DXF at paper size.
- **Group** makes a container for parts: a name and a place, and no shape
  of its own. Drag parts onto it in the list, or make them while it is
  selected. Moving, turning, hiding, copying or exporting a group does that
  to everything in it, and its colour is the colour of the parts in it that
  have none of their own. A group can hold groups. **Ungroup** takes it away
  and leaves the parts where they are.
- **Copy** makes a part with its own history. **Linked copy** shows the
  original in another place and changes with it.
- **Combine** joins other parts to the selected part, cuts them out of it, or
  keeps what they share. The others become its tools: hidden, listed under
  it, and still there to move or edit, with the result following.

## Folders: keep and share projects

**Folders** in the bar is a file explorer for projects kept online, at
vibedit.app. Your browser encrypts shared versions before upload. When your
agent saves while the tab is away, the server sees the model and the link
and encrypts the shared version. **Sign in** under **Folders**
to make top folders and to have your folders on every device you sign in
on; open a link someone gave you without signing in. Folders hold projects
with every version kept; **Save project here**, **Open**, **Import** (a
linked import: the parts of another project, kept as its file has them),
links to give (look only, can change, owner) and to take off, renaming and
a bin. Double-click or Enter opens, Backspace goes up, F2 renames, Delete
puts into the bin, a right click shows what can be done. The links you keep
while signed in are kept on vibedit.app, where that server can read them;
see [bridge/README.md](bridge/README.md), "The store".

## Colours, and printing several parts

- **Colour** gives the selected part a colour, or the faces you clicked a
  colour of their own. The dot beside a part in the list does the same.
- For printing, export **3MF**: each part arrives in the slicer as its own
  object, named, coloured and where you placed it. An STL file is only one
  mesh, so several parts as STL come as a .zip with one file for each.
- For Blender and web viewers, export **GLB** (binary glTF 2.0). Each part
  keeps its name, colour and painted faces. The file uses metres with Y up.
- To export one part alone, select it and use its **Export** button (under
  the list), or tick "Only the selected part" in the Export dialog.

## Sizes at a glance

- Rest the mouse on a face or an edge: its sizes are drawn on it, each
  number along the side or edge it measures.
- Click one thing and Shift-click another: the distance between them is
  drawn (hole to hole, face to face, a hole from a side), or their angle.
  With a finger: tap one, press **Measure to another** in the note under the
  view bar, and tap the other.
- **Dimensions** (D) shows the numbers that drive the selected part, each
  on the line it measures, with its overall size in grey. A number says what
  it is when the mouse is on it. Click a number, type, Enter.
- Click a feature in the history and its own numbers are shown the same way.
- **Numbers** above the parts are the project's named sizes (a wall, a
  clearance): a size worked out from them shows its formula (`24 = socket`)
  and follows them. Click a number in the list and type a value or a
  formula of the others; a number on the model takes a formula the same way.

## Looking inside

- **Section** cuts the model open along a plane, so that what is inside can
  be seen: pockets, bores, a part standing in another. It starts with the
  upright plane across the view and takes away the half nearer to you. The
  bar under the view bar chooses the plane (XY, XZ, YZ), where the cut is (a
  slider and a number), the other half (**Flip**) and the model whole again
  (**Whole**). The arrow on the cut drags it, in steps of 1 mm (Shift: 0.1).
- The bar shows the area of material, total perimeter including holes, number
  of closed loops and outside dimensions. **2D DXF** and **2D SVG** save the
  section at 1:1 in mm, holes first. The axes follow the plane's name.
  **Show alone** isolates a part for measuring and cutting. Solids count
  separately, so check for overlapping outlines before sending a file to a
  cutter. An ≈ marks a cut with curves approximated by the display mesh.
  Very close to a tangent the mesh can miss a thin strip of material or a
  gap. Move the cut away from the tangent before relying on the outline.
- The cut through each part is filled in with its colour, darker. A face
  that lies exactly in the plane of the cut is whole when its part is in
  the half that stays, and gone with a part that is taken away. What the
  cut shows is measured like the outside: rest the mouse on a wall inside for
  its size, click a floor and Shift-click a top for the depth between them.
- **X-ray** draws the solids see-through with every edge showing; an edge
  that was hidden can then be clicked and measured.
- Neither changes the model or is saved with it. An agent that is connected
  is told how you are looking, and can cut the model open itself to look.

## Light or dark

The page is dark where your device asks for dark, and light elsewhere. The
half-filled circle in the top bar changes it; the choice is kept in this
browser, for the page that watches a tab too. A drawing stays white, as it
will print. A picture that an agent takes of the view is as you see it.

Autosave keeps the last committed project in this browser. Download a project
file for a portable copy; clearing browser storage removes the autosave.
The **?** button lists shortcuts. Every control has hover help.

| Action | Shortcut / mouse |
| --- | --- |
| Sketch / Extrude / Hole | S / E / H |
| Line / Rectangle / Circle / Arc / Point | L / R / C / A / P, in a sketch |
| Dimension / Construction | D / X, in a sketch |
| Fillet / Chamfer | F / Shift+F |
| Box / Move the selected part | B / M |
| Dimensions on the model | D |
| Finish sketch | Ctrl+Enter |
| Undo / Redo | Ctrl+Z / Ctrl+Y |
| Save / Open | Ctrl+S / Ctrl+O |
| Orbit | Right drag, in model mode, or drag the view cube |
| Look from a side, an edge or a corner | Click it on the view cube, lower right; the house is the isometric view |
| Pan | Middle drag or Shift+right drag |
| Zoom / Fit / Isometric | Scroll / F6 / Home |

On a phone or a tablet: one finger turns the model, two fingers pinch to zoom
and move it, and a tap chooses what is under it. In a sketch, while moving a
part, and on a joint's handle, one finger is the mouse. On a phone the parts
and their history are behind the ☰ button at the left of the bar.

The first version includes the required sketch constraints, dimensions, profiles
with holes, all four extrusion operations, quick holes, edge treatments, editable
history, undo/redo and exports; 0.2 adds parts with their own histories, placement,
copies, primitives and combining; since then groups, colours, sizes on the model,
3MF export, revolve and the commands for agents.

Where to read:

| Page | What is in it |
| --- | --- |
| [STATUS](docs/STATUS.md) | Where the project stands, what is decided, what is open, what comes next, and the log of the work. Start here to continue. |
| [COMMANDS](docs/COMMANDS.md) | The commands for scripts and agents, and the rule they follow. |
| [bridge/README](bridge/README.md) | The MCP bridge: how a client reaches a tab, and what the code protects. |
| [SPEC](docs/SPEC.md) | The implementation contract: document, parts, sketches, solids, references. |
| [KERNEL_NOTES](docs/KERNEL_NOTES.md) | What was tried with the geometry kernel, and what it did. |
| [BRIEF](docs/BRIEF.md) | The original scope. |

## Scripts and agents

Everything the controls do can also be asked for by name, with JSON in and
out, from the browser console or by an agent that can run JavaScript in the
tab:

```js
await corecad.run('add_part');
await corecad.run('add_sketch', { plane: 'XY' });
await corecad.run('add_to_sketch', { shapes: [{ type: 'rectangle', corner: [0, 0], width: 60, height: 40 }] });
await corecad.run('extrude', { distance: 10 });
await corecad.run('fillet', { edges: { parallel: 'z' }, radius: 4 });
```

A command is one undo step, is shown in the history and the view, and
changes nothing if the kernel cannot build what was asked. The commands are
a toolbox of primitives with one way to do each thing: a box is a part, a
sketch, a rectangle and an extrusion, and there is no command that does the
four at once. `corecad.tools` lists the commands with their arguments;
[docs/COMMANDS.md](docs/COMMANDS.md) explains them.

**With Claude, over MCP.** The **Connect** dialog pairs the tab with a small
relay: the tab names a code, you give Claude the address that ends in that
code as a custom connector, and Claude can then build and change the model in
your open tab while you watch. You can say "this" and "here": Claude is told
what you have clicked and what your mouse last rested on (a ring marks it),
so "a hole on this face" or "make this hole bigger" works by pointing. While
an agent is at work the view has an orange frame and a line that says what it
is doing ("An agent is changing the model · extrude") or what it did last,
and the Connect button reads **Agent working**; twenty seconds after its last
command they go away. The Connect dialog lists its latest commands. How it
works and what the code protects: [bridge/README.md](bridge/README.md).

**Notes for the agent.** **Note** (N) in the toolbar, a click on a face, an
edge or a part, and a few words: a speech bubble stays on the model at that
point, and the list has it under NOTES. Claude reads them with the part, the
face or edge and the point (in space and in the part's own frame), so "fix
what I marked" is enough; it answers in the note's thread and marks it
resolved. Notes are saved with the project and travel with shared files.

CoreCAD is updated often. A tab that has been open for a while shows an
**Update** button when a newer version is published (the agent can do the
same with `reload_app`); your project is kept. If the agent does not see a
new command after that, reconnect CoreCAD in the client so that it reads the
list of tools again.

## How it is made

- A static site: plain HTML, CSS and JavaScript modules, no build step.
- Geometry kernel: [OpenCascade](https://dev.opencascade.org) through
  [replicad](https://replicad.xyz), in a worker. Real B-rep: exact booleans,
  real fillets and chamfers, STEP export.
- 3D view: [three.js](https://threejs.org).
- The constraint solver is CoreCAD's own.

## Development

There is no build step or npm dependency. Serve the folder with
`python -m http.server` and open `http://localhost:8000/` (ES modules and workers
need HTTP, not `file://`). After changing page files, name the build with

```sh
python tools/stamp.py
```

### Running tests

Both runners use Python 3.10 or later and headless Chrome. The browser
driver uses only the standard library. The E2E scripts use real mouse and
keyboard events and keep their autosaves separate from normal projects.
Set `CHROME` for a nonstandard location. On Linux with a working Wayland GPU, try
`CHROME_FLAGS='--enable-gpu --ozone-platform=wayland'`. Without hardware WebGL,
use `CHROME_FLAGS='--use-angle=swiftshader --enable-unsafe-swiftshader'`.
The local relay suites also need Node (25 or newer for cloud tests), its
dependencies installed with `npm ci` in `bridge/`, and OpenSSL for the move test.

Start with a short JS check during editing. Before publishing, run the full
page and E2E sets. Each runner defaults to one worker. Use `--jobs 1` through
`--jobs 4` as machine capacity allows. On systems with `nice`, both run at 19.

```sh
python tools/run_tests.py --fast --summary
```

```sh
python tools/run_tests.py --jobs 4 --summary
```

```sh
python tools/run_e2e.py --jobs 2
```

- **Pages** run serially by default. With no arguments the runner prints
  every test result from every `test/*.test.html` page. Give paths to select pages and `--only text` to select tests
  by name within them. `--skip-spikes` omits the experiments. `--fast` also
  omits every page that loads OpenCascade. The build stamp and colour pairs are
  checked even on filtered runs. `--timeout S` defaults to 120 seconds per page.
  Allow `--timeout 240` on a busy host with four workers.
  Add `--summary` for timings in input order, wall time and the five slowest.
- **End-to-end tests** use `tools/e2e*.py`. Preview the selection with
  `--list`. Give
  names or paths for a subset, or use `--only` and `--exclude` with a filename
  substring or a quoted shell glob. Repeat either filter for more matches.
  Exclusions win. Each whole suite has its own process and temporary profile.
  The default timeout is 600 seconds per suite. Failures include the suite log.
  The table always includes timings. Only `--live` switches the bridge test
  to the public relay. Other suites stay local. Screenshots and downloaded
  files use the individual suites' paths under ignored `.scratch/`.
- **Runner checks** in `tools/test_runners.py` cover selection, timings,
  errors and cleanup with stand-ins, without starting Chrome.

```sh
python tools/run_e2e.py --only 'e2e_export*' --exclude export2d --list
```

```sh
python tools/run_e2e.py e2e.py e2e_api.py --jobs 2 --timeout 900
```

One Linux run with Chromium and SwiftShader took 136.89 s for 401 tests on
51 pages with one worker, 96.52 s with four, and 16.78 s for the 218 tests on
25 fast pages with one worker. With hardware WebGL on Wayland, three workers
ran all 32 local E2E suites in 384.16 s and 471.52 s across two runs.
Load and browser caches affect these times.

### Development notes

- `assets/engine.corecad` is the example a browser that keeps no project
  opens with (`openExample` in `src/app.js`). It is a project file like any
  other: to change it, open it in CoreCAD, change it, **Save**, and put the
  file there. `test/example.test.html` builds it, so it stays a project this
  CoreCAD reads.
- Every colour in `style.css`, `view.html`, `signed-in.html` and `move.html` is a pair,
  `light-dark(light, dark)`. `python tools/pair_colours.py` gives a new
  colour its dark pair (the tests refuse one without); then look at the dark
  page (`python tools/shot.py index.html out.png --dark`) and adjust the dark
  colour by hand where it is needed. What a script draws asks `shade()` in
  `src/theme.js`.
- `tools/e2e_bridge.py` starts the relay in `bridge/` with Node: have `node`
  on the PATH or give its path in `NODE`. The relay's own tests are `npm
  test` in `bridge/`.
- `main` is the published site, at most 15 minutes after a push (the host
  of corecad.vibedit.app fetches it):
  the new build is there when `src/version.js` on the site names it. Then
  the same scripts check the public page: `python tools/e2e_api.py
  "https://corecad.vibedit.app/?test=1"`, and `python tools/e2e_bridge.py
  --live` through the public relay. `tools/e2e_move.py` plays the old address
  (h0bb3.github.io/corecad) and the new one in one browser: moving the work.
- A change to the commands needs its line in the `COMMANDS` list of
  `tools/e2e_api.py`, which is compared with what the page has.

Core modules are in `src/core`, `src/sketch`, `src/doc`, `src/kernel` and
`src/view`. `src/app.js` connects the editor, forms and document store. Kernel
operations run in a module worker with a bounded prefix cache and stable face
labels; the sketch solver has no external dependency. Parts (hierarchy,
placement, copies) are in `src/doc/parts.js` and `src/core/mat.js`; the kernel
builds each part's history on its own, tools before the parts that use them.

## Licence

MIT: see [LICENSE](LICENSE). The libraries are loaded from a CDN at pinned
versions and are not part of this repository: three.js (MIT), replicad (MIT)
and its build of OpenCascade (LGPL 2.1).
