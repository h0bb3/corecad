// Module hooks for running CoreCAD's page code in Node: the kernel's pinned CDN addresses
// (src/kernel/occ.js) are the same packages installed beside this (bridge/package.json pins the
// same versions; tab.mjs checks that they agree).
import * as mod from 'node:module';

const CDN = /^https:\/\/cdn\.jsdelivr\.net\/npm\/(replicad(?:-opencascadejs)?)@[\d.]+\/(.+)$/;

export function resolve(specifier, context, next) {
  const m = CDN.exec(specifier);
  if (m) return { url: new URL(`../node_modules/${m[1]}/${m[2]}`, import.meta.url).href, shortCircuit: true };
  return next(specifier, context);
}

/** Puts the hooks in place for this thread (a worker thread needs its own). */
export function hook() {
  if (mod.registerHooks) mod.registerHooks({ resolve });
  else mod.register(import.meta.url); // Node before 22.15
}
