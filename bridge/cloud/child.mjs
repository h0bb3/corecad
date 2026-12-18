// The cloud tab as a process of its own (pool.js starts one for each project an agent works on):
// the calls come in order, each with the project as the relay last had it, which is used when the
// tab is new here; after that the tab here is the project.
import { createCloudTab } from './tab.mjs';

const MAX_RSS_MB = Number(process.env.CORECAD_MAX_RSS_MB || 1536);
const MAX_RSS = MAX_RSS_MB * 1048576;
const MEM_CHECK_MS = Number(process.env.CORECAD_MEM_CHECK_MS || 0);
if (MEM_CHECK_MS > 0 && MAX_RSS > 0) {
  // Fallback where the host has no /proc watch (non-Linux): the kernel runs in a worker thread, so this timer fires during a command.
  let exiting = false;
  setInterval(() => {
    if (exiting || process.memoryUsage().rss <= MAX_RSS) return;
    exiting = true;
    try {
      process.send?.({ type: 'stopped', why: `over ${MAX_RSS_MB} MB` }, () => process.exit(1));
      setTimeout(() => process.exit(1), 50).unref();
    } catch {
      process.exit(1);
    }
  }, MEM_CHECK_MS).unref();
}
let tab = null,
  chain = Promise.resolve();
let current, replyStore;
function send(op, { body }) {
  return new Promise((resolve) => {
    replyStore = ({ data, status }) => resolve(new Response(data, { status, headers: { 'Content-Type': 'application/json' } }));
    process.send({ type: 'store', id: current, op: op.slice(1), body: Buffer.from(body).toString('base64') });
  });
}
process.on('message', (m) => {
  if (m?.type === 'store') return replyStore?.(m);
  if (m?.type !== 'call') return;
  chain = chain.then(async () => {
    let reply;
    try {
      current = m.id;
      tab ??= await createCloudTab(m.doc, m.context, send);
      reply = await tab.run(m.name, m.arguments ?? {});
    } catch (e) {
      reply = { isError: true, content: [{ type: 'text', text: 'The cloud tab could not do it: ' + (e?.message ?? e) }] };
    }
    // Too big now (a kernel that grew): answer, then stop; the next call starts afresh from the project as it is.
    process.send({ type: 'result', id: m.id, ...reply }, () => MAX_RSS > 0 && process.memoryUsage().rss > MAX_RSS && process.exit(0));
  });
});
process.on('disconnect', () => process.exit(0));
