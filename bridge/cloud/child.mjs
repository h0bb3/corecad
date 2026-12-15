// The cloud tab as a process of its own (pool.js starts one for each project an agent works on):
// the calls come in order, each with the project as the relay last had it, which is used when the
// tab is new here; after that the tab here is the project.
import { createCloudTab } from './tab.mjs';

const MAX_RSS = Number(process.env.CORECAD_MAX_RSS_MB || 1536) * 1048576;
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
    process.send({ type: 'result', id: m.id, ...reply }, () => process.memoryUsage().rss > MAX_RSS && process.exit(0));
  });
});
process.on('disconnect', () => process.exit(0));
