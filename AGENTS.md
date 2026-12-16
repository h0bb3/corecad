# CoreCAD

Read [HANDOVER.md](HANDOVER.md) and [docs/STATUS.md](docs/STATUS.md) before changing the project. Follow their page stamping, tests and publication steps.

## Publishing

This describes the existing routine. It grants no permission of its own, and an approval covers only what it was given for.

- **Who:** the agent that makes a change takes it all the way: tests, review, commit, push, publish and the check afterwards. A change is finished when it is published and checked, not when it sits on a branch. The owner reviews afterwards. Do not ask again for a step of this routine, or for a delivery the owner has already approved.
- **The page (GitHub Pages, this repo):** work in your own branch or clone. Run the tests in HANDOVER.md "Routine" and `python tools/stamp.py`, then commit and push straight to `main`. There is no pull request or required review. Fetch first, never force, and never push the same revision in parallel with another agent: agree who pushes. Check: poll `src/version.js` until it shows your stamp, then run `python tools/e2e_api.py "https://h0bb3.github.io/corecad/?test=1"` and `python tools/e2e_bridge.py --live`.
- **The relay (`bridge/`):** the code lives here, and the running copy is in the private `h0bb3/vibedit`. Change and push it here first, with a raised `VERSION`, then publish the copy as HANDOVER.md "Routine" and vibedit's CLAUDE.md "Publicering" say: its tests and `tools/ci.sh`, its merge and push, and its restart. Its rules apply there. Check: the live relay reports the new version, and an MCP client gets an answer.
- **Review:** a change to sign-in, access, the relay's storage or anything else that affects security gets an independent review before it is published. The reviewer is a different agent on a model at least as strong as the author's, and the review uses synthetic data only. A visible change to the page is also checked by a different agent in screenshots of the published page, at 390 px and on desktop.
- **Needs the owner's yes first**, even within this routine:
  - a new shortcut (HANDOVER.md "The owner's rules");
  - anything sent to other people in the owner's name;
  - money or purchases;
  - deleting data, or changing how long data is kept;
  - secrets and credentials;
  - other people's projects, or anything else without a mandate;
  - a new risk that an earlier approval did not cover.

  Ask once, with the context needed to decide.

## Cloud handover (t549)

- The signed-in copy in the relay's keepDir is durable until explicit removal. Reject writes over quota, never age out or evict projects. Keep the existing v1 records readable. Only the same verified store identity can reattach, replace or forget one.
- The private MCP address is a bearer credential even when the page is closed. Never log it. Exports also require a random file ID in X-CoreCAD-File. Keep the data directory outside the checkout.
- The relay retains fresh work until the browser has saved it and echoed the revision digest. The digest of the original packed document identifies divergence. Keep the earlier local version under Connect before applying the cloud revision. Storage errors pause the sync.
- The store receives sealed data. The cloud host can read the model, exports and supplied MCP links. Never copy account tokens or the browser's link collection to a worker. Only node, create and save go through restricted IPC to the existing store.
- The model worker and the screenshot browser have separate lifetimes. CORECAD_CHROME names a sandbox-capable Chromium. The renderer uses the real local page, pinned packages, a fresh profile and no external assets. OpenCascade generates JavaScript bindings inside the kernel worker. Only that worker needs the CSP eval exception. Check shaded pixels as well as the PNG signature. Test with `python tools/e2e_bridge.py` and run the bridge tests with CORECAD_CHROME set.
- Deleting a cloud copy never depends on the tab being connected (t554). New address, Disconnect, cloud off and sign-out put the code in `corecad.bridge.forget` in localStorage. It stays there until the relay has taken `forget` after a valid hello under that code with the owner's sign-in. The proof is a `forgot` reply, or from relay 0.5.0 its echo of the tab's clean close (1000), because the relay reads a socket in order. A code still in that list is not connected again, and the Connect dialog says that the deletion waits and why. If the cloud worked on the tab's own project meanwhile, that work is brought in before the forget. When it cannot be brought in, the copy stays and the dialog says so. Work under an old address (New address) is let go. A 4403 owner refusal marks the code as one that may hold a copy. Test with `node --test bridge/test/tab-forget.test.js` and `python tools/e2e_forget.py`.
- A signed-in person manages their kept copies without a code (t551): a WebSocket whose first message is `{type:'owner', auth, op}` (list, get, delete) from an allowed page. Copies are shown by `copyId`, a hash of the key, never by the code or key. Only the identity that kept a copy sees or changes it. Delete works like a tab's `forget`. The page shows the list under Connect, "Your cloud copies". No new HTTP routes and no CORS.
- A kept copy's address rests after `dormantAfterMs` (default 30 days, `DORMANT_DAYS` for server.js, 0 turns it off) without a tab connection or a call (`k.at`). The cloud then refuses work for that address. Its tab can still connect and its owner can still list, get or delete it. Time never deletes data, and quota is still enforced by refusing writes, never by eviction. Use is written as `used` in the record: at once when a tab leaves, and at most once per `usedWriteMs` (1 h) for a call. A record without `used` (from before t551) starts counting at the restart. Exports of a resting address are refused (423), and a code with a file id does not wake it. Deleting a copy whose tab is connected elsewhere closes that tab with 4410, and the tab then takes a new address. The tab sends its project's name with `doc`, so the relay does not unpack large documents to name them (4 MiB at most for old records).
- The watching page's QR code and address hold the tab's code. Draw them only after "Show code for the watching page", and hide them again when the dialog closes or the address changes. Signed out, the Connect dialog does not mention the cloud except in its sign-in offer.
- Keep the private host's relay copy identical below its three header lines, install matching bridge dependencies and bind the local store before restart. See [bridge/README.md](bridge/README.md) for wire details and limits.
