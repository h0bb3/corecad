// What CoreCAD's page code expects of a browser, for running it in Node (the cloud tab): a module
// Worker (on worker_threads), localStorage (in memory: nothing is kept by it) and a location.
// Nothing reaches the network from here: fetch and WebSocket are taken away (link operations go through
// restricted IPC), and the process is started without network rights where Node has them (pool.js).
import { Worker as NodeWorker } from 'node:worker_threads';
import { hook } from './hooks.mjs';

hook();

class Worker {
  constructor(url) {
    this.onmessage = null;
    this.onerror = null;
    this.w = new NodeWorker(new URL('./worker-boot.mjs', import.meta.url), { workerData: { url: String(url) } });
    this.w.on('message', (data) => this.onmessage?.({ data }));
    this.w.on('error', (e) => this.onerror?.({ message: e.message, preventDefault() {} }));
  }
  postMessage(m, transfer) {
    this.w.postMessage(m, transfer?.filter?.((b) => b instanceof ArrayBuffer));
  }
  terminate() {
    return this.w.terminate();
  }
}
const kept = new Map();
const define = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
define('Worker', Worker);
define('localStorage', {
  getItem: (k) => (kept.has(k) ? kept.get(k) : null),
  setItem: (k, v) => kept.set(k, String(v)),
  removeItem: (k) => kept.delete(k),
  clear: () => kept.clear(),
  key: (i) => [...kept.keys()][i] ?? null,
  get length() {
    return kept.size;
  },
});
define('location', new URL('https://h0bb3.github.io/corecad/'));
const offline = () => Promise.reject(new Error('The cloud tab does not reach the network.'));
define('fetch', offline);
define('WebSocket', undefined);
