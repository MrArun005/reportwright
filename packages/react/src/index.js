'use client';
// @reportleaf/react: the ReportLeaf viewer and designer as React components.
// The viewer renders in a shadow root with the app's own React (@reportleaf/viewer/react-peer); this only gives it a <div>.
// It loads on mount (dynamic import), so server rendering never touches `window`.
import { createElement, forwardRef, useEffect, useRef } from 'react';

const loadViewer = () => import('@reportleaf/viewer/react-peer').then(m => m.mountViewer);
const loadDesigner = () => import('@reportleaf/viewer/react-peer/designer').then(m => m.mountDesigner);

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

/** Callbacks always call the latest prop, so a new arrow function each render does not remount. */
function liveCallbacks(latest) {
  const out = { ...latest.current };
  for (const [k, v] of Object.entries(out)) if (typeof v === 'function') out[k] = (...a) => latest.current[k]?.(...a);
  return out;
}

/** A ref (object or callback) gets the handle once the viewer is mounted, and null when it goes. */
const setRef = (r, v) => { if (typeof r === 'function') r(v); else if (r) r.current = v; };

/**
 * The mounted viewer or designer in a <div>. key: what it shows; another key mounts again, unless it is one
 * the designer on screen saved (saved: savedOnes()).
 */
function useMounted(load, latest, key, style, outRef, { saved, onMounted } = {}) {
  const ref = useRef(null);
  const at = useRef({ live: null, key: null, handle: null }); // live: a token of the mount in the element, null when none
  const stop = () => {
    const { handle } = at.current;
    at.current = { live: null, key: null, handle: null };
    setRef(outRef, null);
    // after React's own work: it refuses to unmount a root inside another's commit or effects
    if (handle) queueMicrotask(() => handle.unmount());
  };
  useEffect(() => {
    if (at.current.live && (at.current.key === key || (at.current.handle && saved?.has(key)))) { at.current.key = key; return; }
    if (at.current.live) stop();
    const live = {};
    at.current = { live, key, handle: null };
    load().then(mount => {
      if (at.current.live !== live || !ref.current) return;
      // onReady is this wrapper's (it gets the handle); mountViewer's own onReady is not passed down
      const { onReady: _onReady, ...given } = liveCallbacks(latest);
      const opts = saved ? saved.watch(given) : given;
      // a height given to the component's box: the viewer fills it (its own default is a fixed height)
      if (opts.height == null && style?.height != null) opts.height = '100%';
      ref.current.removeAttribute('role'); // of an earlier message
      const handle = mount(ref.current, opts);
      at.current.handle = handle;
      onMounted?.(handle);
      setRef(outRef, handle);
      latest.current.onReady?.(handle);
    }).catch(e => { if (at.current.live !== live) return; showError(ref.current, e); latest.current.onError?.(e); if (!latest.current.onError) console.error(e); });
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => stop, []); // eslint-disable-line react-hooks/exhaustive-deps
  return [ref, at];
}

/** <ReportLeafViewer server="https://reports.example.com" report="invoice" params={{ id: '42' }} ref={viewerRef} /> — the ref gets the ViewerHandle */
export const ReportLeafViewer = forwardRef(function ReportLeafViewer({ className, style, ...options }, outRef) {
  const latest = useRef(options);
  latest.current = options;
  // a remount when what is shown changes (not when a callback is a new function)
  const [ref] = useMounted(loadViewer, latest, viewerKey(options), style, outRef);
  return createElement('div', { ref, className, style });
});

/** <ReportLeafDesigner server="…" definition={def} onSave={(def) => …} /> — remounts only for another report or definition (by content), never for the one it just saved. */
export function ReportLeafDesigner({ className, style, ...options }) {
  const latest = useRef(options);
  latest.current = options;
  const saved = useRef(null);
  saved.current ||= savedOnes();
  // other rows (data) go into the designer on screen: no remount
  const data = keyOf(options.data), shown = useRef(data);
  const [ref, at] = useMounted(loadDesigner, latest, designerKey(options), style, undefined, { saved: saved.current, onMounted: () => { shown.current = keyOf(latest.current.data); } });
  useEffect(() => {
    if (!at.current.handle || shown.current === data) return;
    shown.current = data;
    at.current.handle.setData?.(latest.current.data);
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  return createElement('div', { ref, className, style });
}

