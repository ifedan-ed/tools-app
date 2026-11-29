// ============================================================
// NOTE HISTORY — Undo / Redo for Modify and Shorten
// ============================================================
// Modify used to overwrite the note in place with no way back, so a cut-off
// or careless model reply cost the physician their edits. Each Modify or
// Shorten now records the version it replaces; Undo puts it back and Redo
// returns to the change. Generating or loading a note starts a fresh history,
// so Undo can never bring back text from a previous patient's note.
//
// Pure state here (tested in test/note-history.test.js); the page glue is in
// app.js (recordNoteVersion / showNoteEditBar).
(function (root) {
  function create(limit) { return { past: [], future: [], limit: limit || 20 }; }

  function record(h, text) {
    h.past.push(String(text == null ? '' : text));
    if (h.past.length > h.limit) h.past.shift();
    h.future = [];
  }

  function undo(h, current) {
    if (!h.past.length) return null;
    h.future.push(String(current == null ? '' : current));
    return h.past.pop();
  }

  function redo(h, current) {
    if (!h.future.length) return null;
    h.past.push(String(current == null ? '' : current));
    return h.future.pop();
  }

  function reset(h) { h.past = []; h.future = []; }
  function canUndo(h) { return !!(h && h.past.length); }
  function canRedo(h) { return !!(h && h.future.length); }

  var api = { create: create, record: record, undo: undo, redo: redo, reset: reset, canUndo: canUndo, canRedo: canRedo };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.NoteHistory = api;
})(typeof window !== 'undefined' ? window : this);
