// The notes on the model as speech bubbles over the 3D view: a dot where the note is pinned, a line
// up to a bubble with its number and the start of its text. Canvas strokes only, in CSS pixels of
// the overlay, as annotate.js draws the numbers.
import { shade } from '../theme.js';

const FONT = '12px system-ui, -apple-system, "Segoe UI", sans-serif',
  BOLD = 'bold 11px system-ui, -apple-system, "Segoe UI", sans-serif',
  H = 22, // the height of a bubble
  GAP = 4; // between bubbles that would lie on each other

/** The look of a bubble: an open note, one that is done, one whose mark is gone; asked for while drawing (light or dark). */
export const BUBBLE = {
  open: () => ({ paper: shade('#fff3c4', '#3b3217'), ink: shade('#4d3d00', '#f4dd8f'), edge: shade('#c99a14', '#a8862a'), dot: shade('#c98a00', '#e2b440') }),
  resolved: () => ({ paper: shade('#eef1f1', '#252d2d'), ink: shade('#6f7a7d', '#93a0a3'), edge: shade('#b8c3c4', '#47585a'), dot: shade('#97a4a6', '#6a7b7e') }),
  lost: () => ({ paper: shade('#fdecea', '#3a2120'), ink: shade('#8a2a22', '#f0a59c'), edge: shade('#d0645a', '#b5564d'), dot: shade('#d0645a', '#e07c72') }),
};

/** The words of a note on its bubble: its first line, cut short. */
export function excerpt(text, max = 32) {
  const line = String(text ?? '').split('\n')[0].trim();
  return line.length > max ? line.slice(0, max - 1).trimEnd() + '…' : line;
}

/**
 * Where each bubble goes: up and to the right of its point, to the left near the right edge, and
 * moved up past the bubbles already placed so that none lies on another.
 * items: [{ id, at: [x, y] on the screen, w }]; vp: { w, h, top, taken: [{ x, y, w, h }] where no bubble may lie }. @returns [{ id, at, box: { x, y, w, h } }]
 */
export function layoutBubbles(items, vp) {
  const placed = [],
    top = Math.max(4, vp.top ?? 0),
    taken = vp.taken ?? [],
    hits = (a, b) => a.x < b.x + b.w + GAP && b.x < a.x + a.w + GAP && a.y < b.y + b.h + GAP && b.y < a.y + a.h + GAP;
  for (const it of [...items].sort((a, b) => b.at[1] - a.at[1] || a.at[0] - b.at[0])) {
    const left = it.at[0] + 14 + it.w > vp.w - 8 && it.at[0] - 14 - it.w >= 8,
      x = left ? it.at[0] - 14 - it.w : Math.max(8, Math.min(it.at[0] + 14, vp.w - 8 - it.w)),
      // above the point, higher and higher; where that meets the bar over the view or another bubble, below it
      tries = [];
    for (let i = 0; i < 12; i++) tries.push(it.at[1] - 30 - H / 2 - i * (H + GAP));
    for (let i = 0; i < 12; i++) tries.push(it.at[1] + 16 + i * (H + GAP));
    tries.push(Math.min(Math.max(top, tries[0]), vp.h - 4 - H)); // its point is far outside: at the edge
    // in its own place, or else beside what no bubble may lie on; and rather on another bubble than on that
    const xs = [x, ...taken.flatMap((t) => [t.x - GAP - 1 - it.w, t.x + t.w + GAP + 1])].filter((a, i) => !i || (a >= 8 && a + it.w <= vp.w - 8)),
      find = (boxes) => {
        for (const x of xs)
          for (const y of tries) if (y >= top && y + H <= vp.h - 4 && !boxes.some((b) => hits(b, { x, y, w: it.w, h: H }))) return { x, y };
        return null;
      },
      at = find([...taken, ...placed.map((p) => p.box)]) ?? find(taken) ?? { x, y: tries.at(-1) };
    placed.push({ id: it.id, at: it.at, box: { ...at, w: it.w, h: H } });
  }
  return placed;
}

/** How wide the bubble of a note is. */
export function bubbleWidth(ctx, number, words) {
  ctx.font = BOLD;
  const n = ctx.measureText(number).width;
  ctx.font = FONT;
  return Math.ceil(n + 12 + (words ? 6 + ctx.measureText(words).width : 0) + 10);
}

/** One bubble: its dot at `at`, the line to `box`, the bubble with its number and words.
 *  part: 'line' (the dot and the line), 'bubble' (the bubble), or both: lines first, so that none crosses a bubble. */
export function drawBubble(ctx, { at, box, number, words, look, chosen = false, done = false, dashed = false }, part = 'all') {
  ctx.save();
  if (part !== 'bubble') drawLine(ctx, at, box, look, chosen, dashed);
  if (part !== 'line') drawBox(ctx, box, number, words, look, chosen, done);
  ctx.restore();
}
function drawLine(ctx, at, box, look, chosen, dashed) {
  // the line from the point to the nearer lower corner of the bubble
  const cx = box.x + box.w / 2 < at[0] ? box.x + box.w - 6 : box.x + 6;
  ctx.beginPath();
  ctx.moveTo(at[0], at[1]);
  ctx.lineTo(cx, box.y + box.h);
  ctx.strokeStyle = look.edge;
  ctx.lineWidth = chosen ? 2 : 1.3;
  if (dashed) ctx.setLineDash([4, 3]);
  ctx.stroke();
  ctx.setLineDash([]);
  // the point that is marked
  ctx.beginPath();
  ctx.arc(at[0], at[1], chosen ? 5 : 4, 0, 2 * Math.PI);
  ctx.fillStyle = look.dot;
  ctx.fill();
  ctx.strokeStyle = shade('#ffffff', '#101616');
  ctx.lineWidth = 1.5;
  ctx.stroke();
}
function drawBox(ctx, box, number, words, look, chosen, done) {
  ctx.beginPath();
  ctx.roundRect(box.x, box.y, box.w, box.h, 7);
  ctx.fillStyle = look.paper;
  ctx.shadowColor = 'rgba(0,0,0,0.18)';
  ctx.shadowBlur = chosen ? 8 : 4;
  ctx.shadowOffsetY = 1;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = look.edge;
  ctx.lineWidth = chosen ? 2 : 1;
  ctx.stroke();
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = look.ink;
  ctx.font = BOLD;
  ctx.fillText(number, box.x + 7, box.y + box.h / 2 + 0.5);
  if (words) {
    const x = box.x + 7 + ctx.measureText(number).width + 6;
    ctx.font = FONT;
    ctx.fillText(words, x, box.y + box.h / 2 + 0.5);
    if (done) {
      ctx.beginPath();
      ctx.moveTo(x, box.y + box.h / 2 + 0.5);
      ctx.lineTo(x + ctx.measureText(words).width, box.y + box.h / 2 + 0.5);
      ctx.strokeStyle = look.ink;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }
}
