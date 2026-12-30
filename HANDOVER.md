# Handover

For the next agent, on 2026-11-29. `main` is clean, pushed and published
(https://corecad.vibedit.app/; `src/version.js` names the build).

For cloud persistence, private downloads and headless rendering see [AGENTS.md](AGENTS.md) and [bridge/README.md](bridge/README.md). These supersede the original 24-hour handover notes.

## Read first

- [docs/STATUS.md](docs/STATUS.md): where it stands, what is decided, what
  is open for the owner, what is next, and the log of all work.
- [docs/COMMANDS.md](docs/COMMANDS.md): the 80 commands (88 with shared
  folders), and the rule of one way to do each thing.
- [docs/KERNEL_NOTES.md](docs/KERNEL_NOTES.md) before touching the kernel:
  OpenCascade gets several things wrong without saying so (threads, see
  "A profile turned about an axis while it rises").
- [bridge/README.md](bridge/README.md): the MCP relay and the watching page.

## The owner's rules

- **One way to do each thing; primitives, not conveniences.** An agent is
  the main user; a person inspects and directs. Ask before adding any new
  shortcut.
- Commit and push straight to `main`. Do not put personal names in these
  public docs.
- Do not end with "what next, in what order?" when the next steps are
  clear: do them, and report. Ask only what cannot be settled without the
  owner (a new shortcut, a change to these rules).

## Routine

- After any change to a page file: `python tools/stamp.py`.
- A colour in a style sheet is a pair, `light-dark(light, dark)`:
  `python tools/pair_colours.py` after adding one, then look at the dark page
  (`tools/shot.py ... --dark`). What a script draws asks `shade()`
  (`src/theme.js`). STATUS.md "Light or dark".
- Tests: `python tools/run_tests.py` (51 test pages), then
  `tools/e2e.py`, `e2e_more.py`, `e2e_parts.py`, `e2e_export.py`, `e2e_stl_import.py`,
  `e2e_api.py`, `e2e_bom.py`, `e2e_com.py`, `e2e_printbed.py`, `e2e_interference.py`, `e2e_clearance.py`, `e2e_draft.py`, `e2e_holes.py`, `e2e_section.py`, `e2e_smallview.py`, and with Node (`NODE=E:/projects/new_coding/tools/node/node.exe`)
  `e2e_bridge.py`, `e2e_view.py`, `e2e_share.py` and `e2e_move.py` (also openssl); `e2e_joints.py`, `e2e_numbers.py`, `e2e_example.py`, `e2e_alone.py`, `e2e_viewcube.py`, `e2e_byhand.py`, `e2e_headset.py`, `e2e_notes.py` (Node for its shared-folder part). Set `PYTHONIOENCODING=utf-8`; where headless Chrome gets no WebGL (a Linux machine without a GPU for it), also `CHROME_FLAGS='--use-angle=swiftshader --enable-unsafe-swiftshader'`.
- The same pages run in parallel with `tools/run_tests.py --jobs 4 --summary`.
  Allow `--timeout 240` on a busy machine. During editing, `--fast` skips
  OpenCascade and spikes, and `--skip-spikes` skips just the experiments.
  `tools/run_e2e.py --jobs 2` runs all local suites, including the ones
  above. Use `--list` to see them. See README Development for dependencies,
  suite filters and timings. `tools/test_runners.py` checks the runners.
- The separate Firefox and WebKit smoke test is `python tools/smoke_browsers.py --live`
  (or give the local page URL for everything except MCP). Install Python Playwright
  and its Firefox and WebKit browsers outside the checkout. See AGENTS.md.
- The tests open the page with `?test`: it then starts from the empty
  project. Without it, a browser that keeps no project opens with the
  example, `assets/engine.corecad` (STATUS.md "An engine to open with").
- After pushing, corecad.vibedit.app has it within 15 minutes (cron; at once
  with `~/bin/corecad-update.sh` on that host), GitHub Pages in about a
  minute: poll `src/version.js` on both, then
  `python tools/e2e_api.py "https://corecad.vibedit.app/?test=1"`
  and `python tools/e2e_bridge.py --live`.
- The relay runs as a copy in the private `h0bb3/vibedit`
  (`src/corecad-relay.js`). A relay change: edit `bridge/relay.js` here,
  raise its `VERSION`, run `npm test` in `bridge/`, push it here, then copy
  it under the three header lines there and publish it as vibedit's own
  CLAUDE.md "Publicering" says. The agent that made the change does this
  and checks it afterwards (AGENTS.md "Publishing").
- Write patch scripts to files with the Write tool: shell here-documents
  break backslashes.

## Open threads

- **Notes on the model** (2026-12-15, STATUS.md "Notes on the model"):
  marked by hand or by `add_note`, read with `list_notes`, answered and
  resolved with `edit_note`. Decided: a note lives in the project (not in the
  store or the relay), so it is saved, undone and shared with the model; it
  follows its part by id and its face or edge by feature labels, and says
  `lost` / `part_gone` rather than being dropped; the person's name is their
  sign-in name, else "person".
  **Show** keeps unsaved text and reply only while the same note exists in
  the open project. Use `store.state.opened` to detect a new project. Two
  files can share both `meta.id` and note ids, and Undo can free a note id
  for reuse even within one project. Undoing an unrelated edit keeps the draft.
  The NOTES list always shows saved text. In the dialog each field marks
  its own unsaved draft on input and on return from Show. Compare trimmed
  values as Save does, with an empty baseline for Reply. Show can restore
  unchanged fields too, so the presence of a draft alone says nothing.
  Keep long notes readable without a drag handle. Where the browser cannot
  size a textarea to its content, allow vertical resizing instead.
  In landscape keep the modelling toolbar scrollable. Overflow there makes
  mobile Chrome scale the whole page down at 844 px. The keyboard can move
  and shrink the visual viewport without changing the layout viewport, so
  size the note dialog against the former and scroll only its middle.
  Keep the toolbar's scrollbar available for a mouse. The edge shadows
  also show which way to scroll when the system hides scrollbars.
  Modal focus returns to the opener. The list can be rebuilt even before
  the note opens, so find its row again by id on close. When the phone
  drawer has closed, return to its toggle. Connect redraws while open and
  must retain the original opener across those redraws.
  A tap on the model opens a note on pointerup. A subsequent synthetic
  mouse click can hit a control in the new dialog at the same coordinates.
  Not done: notes in the headset and on the
  watching page (view.html), a note's own camera turned to when an agent
  calls for it, notes on a drawing's sheet.

- **Joints and descriptions** (2026-11-28, STATUS.md "Joints and
  descriptions"), **linked joints** (2026-11-29, `follow_joint`: gears, a
  rack, a screw) and **loops that close** (2026-11-29, `pin_part`: a crank,
  its rod and piston): done and tested. Not done: mates that pull parts
  together, a ball joint, cams, a button that springs back, an animation
  through a joint's range.

- **Folders, signing in** (2026-12-03, STATUS.md "Folders: a file
  explorer, and signing in"): live, with vibedit pull request #4 (the key
  for the store only, the person's places) deployed. A whole sign-in through
  vibedit.app and Google is to be tried by a person on the public page. The
  links a signed-in person keeps are readable by the store, by the owner's
  choice.
- **Shared folders** (2026-11-28, STATUS.md "Shared folders and linked
  imports"): live since 2026-11-29 (the store, `/CoreCAD/folders` and relay
  0.3.0 at vibedit.app; `SHARE_LIVE = true` in `src/app.js`). Not checked: a
  top folder made with a ticket from the live folders page, which takes the
  owner signed in there.

- **The headset**: updated 2026-11-29; the owner reports that the in-page
  QR scanner (`view.html`, Scan a code) reads the code there now. Since
  2026-12-05 the view's switches stand on a plate under the model, with a
  ? that lists what the hands do and a 1 : 1 that puts the model back at
  its real size, the joints have their handles in the room,
  and a cut has its plane on the plate and its depth on the stick, pushed
  sideways (STATUS.md "The bar and the joints, in the headset"). What the
  hands do is written once, `HANDS` in `src/view/xr.js`. The owner tried it
  in a headset on 2026-12-05: it works well in general. Choosing the plane
  of a cut with the palm (as it first was) did not, and the arrow on the
  cut that came next hid too much of the picture; with the stick for the
  cut and the plate's 1 : 1 (2026-12-06) it works quite well, the owner
  finds. `tools/e2e_headset.py` plays a
  session on the real page against `test/headset-standin.js`, which draws
  what one eye would see to the page's canvas. Its pictures are in
  `.scratch/e2e_headset*.png`; the page's own overlay lies over them.
- **Named numbers** (2026-11-29, `set_number`, formulas wherever a size is
  given; STATUS.md "Named numbers"): done and tested, including creating
  and renaming them by hand in the sidebar (`NUMBERS` `+` and inline
  rename, 2026-12-26), placements, joint limits and coupling (2026-12-29).
  Formulas use arithmetic only.
- **Not tried by hand**: import of a STEP file from another CAD program;
  revolve with a rise (threads) printed; in the headset: numbers on the
  model, see-through and fine placement (grip + trigger) are not known to
  have been in the owner's tries. A cut that lies exactly on a face
  flickered in the headset (2026-12-06); that is mended (STATUS.md "A cut
  that lies on a face") and looked at on a desktop graphics card only.
- **Drawings** (2026-11-28, STATUS.md "Drawings for the workshop" and
  "Drawings by hand", "Section views"): made by the agent or by hand on the
  sheet, ISO 7200 title block, notes, tolerances, sections, details, angles,
  revisions, surface symbols, threads by ISO 6410 and 965 (M30×3.5), datums
  and geometric tolerances, several sheets, a scale that fits, views lined
  up, sizes moved by hand, zoom and pan, PDF and single-sheet SVG/DXF. Not yet:
  a printed PDF measured with a ruler; frames on slanted faces.
- **Open for the owner** (STATUS.md, "Open, for the owner"): seven
  questions, none answered yet.
- **Shell**, **mirror**, **sweep** and **loft** (2026-11-29, STATUS.md
  "Shell", "Mirror", "Sweep", "Loft"), and sketches on origin planes moved
  along their normal (`offset`): done and tested.
- **Next** (STATUS.md "Next"): the owner's list is done. STL import was added
  on 2026-12-28 and Undo agent on 2026-12-29. A sketch that refers to
  the body it sits on remains open.
