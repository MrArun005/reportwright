// @reportleaf/svelte: Svelte actions (no compiler step needed). <div use:reportLeafViewer={{ server, report }} />
// The viewer loads when the element mounts, so SSR never touches `window`.

// A stable key for options: functions left out, object keys sorted, each object turned to text once (cached by
// identity), so a big `data` array the app keeps in state costs nothing on a re-render and an inline object with the
// same content gives the same key (no remount).
const texts = new WeakMap();
const json = (v) => JSON.stringify(v, (k, x) => (typeof x === 'function' ? undefined
  : x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(n => [n, x[n]])) : x));
const keyOf = (v) => {
  if (!v || typeof v !== 'object') return typeof v === 'function' ? '' : String(json(v));
  let s = texts.get(v);
  if (s === undefined) texts.set(v, s = String(json(v)));
  return s;
};
/** What the viewer shows: every option but callbacks. */
const viewerKey = (o) => Object.keys(o).sort().map(k => (typeof o[k] === 'function' ? '' : `${k}=${keyOf(o[k])}`)).join('\u0000');
/** The designer keeps its edits: it remounts only for another server, report, read-only state or definition (by content). */
const designerKey = (o) => [o.server, o.report, o.readOnly, keyOf(o.definition)].join('\u0000');
/**
 * The definitions the designer handed to onSave: the app giving one of them back (setDef(d) in onSave, at once or when
 * the request ends) is the report on screen, not another one, so the designer stays, with its undo and what was typed since.
 */
const savedOnes = () => {
  let own = [];
  return {
    /** the options of a new designer, with onSave wrapped to note what it was given (what an earlier one saved no longer counts) */
    watch: (o) => {
      own = [];
      return typeof o.onSave !== 'function' ? o : { ...o, onSave: (d) => { own = [...own.slice(-19), designerKey({ ...o, definition: d })]; return o.onSave(d); } };
    },
    has: (key) => { const i = own.indexOf(key); if (i >= 0) own = own.slice(i + 1); return i >= 0; },
  };
};
/** The error a viewer that did not load shows in its element. */
const showError = (el, e) => {
  if (!el) return;
  const text = `ReportLeaf did not load: ${e?.message || e}`;
  if (el.shadowRoot) el.shadowRoot.textContent = text; else el.textContent = text; // an element with a shadow root shows only that
  el.setAttribute('role', 'alert');
};
function action(load, keyFor, isDesigner = false) {
  return (node, options) => {
    let handle = null, gen = 0, key = keyFor(options), data = isDesigner ? keyOf(options.data) : '';
    const saved = isDesigner ? savedOnes() : null;
    const mount = (o) => {
      const g = ++gen;
      handle?.unmount(); handle = null;
      load().then(fn => { if (g === gen) { node.removeAttribute('role'); handle = fn(node, saved ? saved.watch({ ...o }) : { ...o }); o.onReady?.(handle); } })
        .catch(e => { if (g === gen) { showError(node, e); o.onError?.(e); } });
    };
    mount(options);
    return {
      update(o) {
        const next = keyFor(o), rows = isDesigner ? keyOf(o.data) : '';
        if (next !== key && !(handle && saved?.has(next))) mount(o);
        else if (rows !== data) handle?.setData?.(o.data); // other rows: no remount
        key = next; data = rows;
      },
      destroy() { gen++; handle?.unmount(); handle = null; },
    };
  };
}
export const reportLeafViewer = action(() => import('@reportleaf/viewer').then(m => m.mountViewer), viewerKey);
// the designer keeps its edits: it remounts only for another report or definition (by content)
export const reportLeafDesigner = action(() => import('@reportleaf/viewer/designer').then(m => m.mountDesigner), designerKey, true);

