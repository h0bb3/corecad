/** Immutable snapshots, with id watermarks retained when an undo branch is replaced. */
export function createHistory(initial, limit = 200) {
  let entries = [{ doc: initial, label: '', mergeKey: null, source: 'user', batch: null }],
    batch = null,
    at = 0,
    featureSeq = initial.seq,
    partSeq = initial.pseq ?? 0;
  const sketchSeq = new Map();
  const reserve = (doc) => {
    featureSeq = Math.max(featureSeq, doc.seq);
    partSeq = Math.max(partSeq, doc.pseq ?? 0);
    for (const f of doc.features)
      if (f.type === 'sketch') sketchSeq.set(f.id, Math.max(sketchSeq.get(f.id) ?? 0, f.seq));
    return {
      ...doc,
      seq: featureSeq,
      pseq: partSeq,
      features: doc.features.map((f) =>
        f.type === 'sketch' && f.seq < sketchSeq.get(f.id) ? { ...f, seq: sketchSeq.get(f.id) } : f
      ),
    };
  };
  return {
    get doc() {
      return reserve(entries[at].doc);
    },
    get canUndo() {
      return at > 0;
    },
    get canRedo() {
      return at < entries.length - 1;
    },
    get undoLabel() {
      return entries[at].label;
    },
    get redoLabel() {
      return entries[at + 1]?.label ?? '';
    },
    // A batch is an identity shared by its steps, never a field of the project.
    endBatch() {
      batch = null;
    },
    get agentUndoSteps() {
      const current = entries[at].batch;
      if (!current) return 0;
      let start = at;
      while (start > 0 && entries[start].batch === current) start--;
      // If the history limit claimed the starting snapshot, never offer a partial jump.
      return entries[start].batch === current ? 0 : at - start;
    },
    commit(doc, label, mergeKey = null, source = 'user') {
      doc = reserve(doc);
      batch = source === 'agent' ? batch ?? Symbol() : null;
      const entry = { doc, label, mergeKey, source, batch };
      const last = entries[at];
      const merge = mergeKey && last.mergeKey === mergeKey && last.source === source && last.batch === batch && at === entries.length - 1;
      entries = entries.slice(0, at + 1);
      if (merge) entries[at] = entry;
      else {
        entries.push(entry);
        at++;
      }
      if (entries.length > limit + 1) {
        entries.shift();
        at--;
      }
      return doc;
    },
    // An agent can correct its own last step and carry on in the same batch.
    undo(source = 'user') {
      if (this.canUndo) {
        if (source !== 'agent') this.endBatch();
        at--;
      }
      return this.doc;
    },
    undoBatch() {
      const steps = this.agentUndoSteps;
      if (steps) {
        this.endBatch();
        at -= steps;
      }
      return this.doc;
    },
    redo(source = 'user') {
      if (this.canRedo) {
        if (source !== 'agent') this.endBatch();
        at++;
      }
      return this.doc;
    },
  };
}
