import { createDocument } from './doc/model.js';
import { createHistory } from './doc/history.js';
import { createKernel } from './kernel/client.js';
import { restore, autosave, forget } from './persist.js';
import { libraryRefusal } from './doc/library.js';
import { dropStale } from './doc/numbers.js';
export function createStore() {
  const listeners = new Set(),
    kernel = createKernel();
  let doc = createDocument(),
    loadError = '',
    fresh = false; // this browser kept no project: the page may open with its example
  try {
    const kept = restore();
    fresh = !kept;
    doc = kept ?? doc;
  } catch (e) {
    loadError = 'The saved project could not be restored: ' + e.message;
  }
  let history = createHistory(doc),
    revision = 0,
    preview = null;
  const state = {
    doc,
    build: null,
    roll: null,
    busy: true,
    kernelReady: false,
    error: loadError,
    saveError: '',
    saved: false,
    progress: null,
    // the last change that was not made, and why: { message, n } (a linked import is kept as its file has it)
    refused: null,
  };
  const emit = () => listeners.forEach((fn) => fn(state));
  async function rebuild() {
    const rev = ++revision;
    state.busy = true;
    state.progress = null;
    emit();
    try {
      const request = preview ?? { doc: state.doc, options: { purpose: 'commit' } };
      const result = await kernel.rebuild(request.doc, request.options);
      if (rev !== revision || result.status === 'superseded') return;
      state.build = result;
      state.roll = preview?.options?.roll ?? null;
      state.busy = false;
      state.progress = null;
      state.error = '';
      emit();
    } catch (e) {
      if (rev === revision) {
        state.error = e.message;
        state.busy = false;
        emit();
      }
    }
  }
  function save() {
    try {
      autosave(state.doc);
      state.saved = true;
      state.saveError = '';
    } catch (e) {
      state.saved = false;
      state.saveError = 'Autosave failed: ' + e.message;
    }
  }
  function restoreStep(doc) {
    preview = null;
    state.doc = doc;
    save();
    rebuild();
  }
  kernel.on('ready', () => {
    state.kernelReady = true;
    emit();
  });
  kernel.on('error', (message) => {
    state.kernelReady = false;
    state.busy = false;
    state.error = message;
    emit();
  });
  kernel.on('progress', (m) => {
    state.progress = m;
    emit();
  });
  kernel.on('restart', () => {
    state.kernelReady = false;
    state.error =
      'Geometry worker restarted. A stopped operation is skipped until its parameters change or you retry.';
    rebuild();
  });
  rebuild();
  return {
    state,
    kernel,
    fresh,
    get history() {
      return history;
    },
    subscribe(fn) {
      listeners.add(fn);
      fn(state);
      return () => listeners.delete(fn);
    },
    /** Makes `next` the document. Returns false, and says why in state.refused, when it would change a linked import. */
    commit(next, label, source = 'user') {
      const refused = libraryRefusal(state.doc, next);
      if (refused) {
        state.refused = { message: refused, n: (state.refused?.n ?? 0) + 1 };
        if (preview) {
          preview = null;
          rebuild();
        } else emit();
        return false;
      }
      preview = null;
      // a size given a number of its own lets go of the formula it was worked out from
      next = dropStale(next);
      next = { ...next, meta: { ...next.meta, modified: new Date().toISOString() } };
      state.doc = history.commit(next, label, null, source);
      save();
      rebuild();
      return true;
    },
    /** Saves the project as it is: another tab may have saved over it, or an earlier save failed. */
    save() {
      save();
      emit();
    },
    undo(source) {
      restoreStep(history.undo(source));
    },
    undoBatch() {
      if (history.agentUndoSteps >= 2) restoreStep(history.undoBatch());
    },
    redo(source) {
      restoreStep(history.redo(source));
    },
    /** Makes `next` the project, with a history of its own. `keep` false (the example): the browser keeps no
     *  project from here on, neither this one nor the one before it, until this one is changed. */
    open(next, keep = true) {
      preview = null;
      history = createHistory(next);
      // which project this is: one opened (loaded, new, the example) is another even with the same ids in it
      state.opened = (state.opened ?? 0) + 1;
      state.doc = next;
      state.build = null;
      state.error = '';
      if (keep) save();
      else {
        state.saved = false;
        try {
          forget();
        } catch {
          // a browser that keeps nothing has nothing to forget
        }
      }
      rebuild();
    },
    preview(next, options = {}) {
      preview = { doc: next, options: { purpose: 'preview', ...options } };
      rebuild();
    },
    cancelPreview() {
      preview = null;
      rebuild();
    },
    rebuild,
    clearError() {
      state.error = '';
      emit();
    },
  };
}
