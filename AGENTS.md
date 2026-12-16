# CoreCAD

Read [HANDOVER.md](HANDOVER.md) and [docs/STATUS.md](docs/STATUS.md) before changing the project. Follow their page stamping, tests and publication steps.

## Cloud handover (t549)

- The signed-in copy in the relay's keepDir is durable until explicit removal. Reject writes over quota, never age out or evict projects. Keep the existing v1 records readable. Only the same verified store identity can reattach, replace or forget one.
- The private MCP address is a bearer credential even when the page is closed. Never log it. Exports also require a random file ID in X-CoreCAD-File. Keep the data directory outside the checkout.
- The relay retains fresh work until the browser has saved it and echoed the revision digest. The digest of the original packed document identifies divergence. Keep the earlier local version under Connect before applying the cloud revision. Storage errors pause the sync.
- The store receives sealed data. The cloud host can read the model, exports and supplied MCP links. Never copy account tokens or the browser's link collection to a worker. Only node, create and save go through restricted IPC to the existing store.
- The model worker and the screenshot browser have separate lifetimes. CORECAD_CHROME names a sandbox-capable Chromium. The renderer uses the real local page, pinned packages, a fresh profile and no external assets. OpenCascade generates JavaScript bindings inside the kernel worker. Only that worker needs the CSP eval exception. Check shaded pixels as well as the PNG signature. Test with `python tools/e2e_bridge.py` and run the bridge tests with CORECAD_CHROME set.
- Deleting a cloud copy never depends on the tab being connected (t554). New address, Disconnect, cloud off and sign-out put the code in `corecad.bridge.forget` in localStorage. It stays there until the relay has taken `forget` after a valid hello under that code with the owner's sign-in. The proof is a `forgot` reply, or from relay 0.5.0 its echo of the tab's clean close (1000), because the relay reads a socket in order. A code still in that list is not connected again, and the Connect dialog says that the deletion waits and why. Test with `node --test bridge/test/tab-forget.test.js` and `python tools/e2e_forget.py`.
- The watching page's QR code and address hold the tab's code. Draw them only after "Show code for the watching page", and hide them again when the dialog closes or the address changes. Signed out, the Connect dialog does not mention the cloud except in its sign-in offer.
- Keep the private host's relay copy identical below its three header lines, install matching bridge dependencies and bind the local store before restart. See [bridge/README.md](bridge/README.md) for wire details and limits.
