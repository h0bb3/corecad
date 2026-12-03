// A kernel worker (src/kernel/worker.js) in a Node worker thread, with the globals a browser worker has.
import { parentPort, workerData } from 'node:worker_threads';
import { hook } from './hooks.mjs';

hook();
globalThis.self = globalThis;
globalThis.onmessage = null;
globalThis.postMessage = (m, transfer) => parentPort.postMessage(m, transfer?.filter?.((b) => b instanceof ArrayBuffer));
parentPort.on('message', (data) => globalThis.onmessage?.({ data }));
await import(workerData.url);
