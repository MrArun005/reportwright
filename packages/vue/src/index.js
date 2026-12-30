// @reportleaf/vue: the ReportLeaf viewer and designer as Vue 3 components. <ReportLeafViewer :options="{ server, report }" />
// The viewer renders in a shadow root inside the component's <div>; it loads on mount, so SSR never touches `window`.
import { defineComponent, h, ref, onMounted, onBeforeUnmount, watch } from 'vue';

// A stable key for options: functions left out, object keys sorted. Not cached by identity here: Vue options are
// reactive and change in place, and reading them all inside the watcher is what makes Vue watch them.
const json = (v) => JSON.stringify(v, (k, x) => (typeof x === 'function' ? undefined
  : x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(n => [n, x[n]])) : x));
const keyOf = (v) => (typeof v === 'function' ? '' : String(json(v)));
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

function component(name, load, watched, isDesigner = false) {
  return defineComponent({
    name,
    props: { options: { type: Object, required: true } },
    emits: ['ready', 'error'],
    setup(props, { emit }) {
      const el = ref(null);
      let handle = null, gen = 0;
      const saved = isDesigner ? savedOnes() : null;
      const mount = async () => {
        const g = ++gen;
        handle?.unmount(); handle = null;
        try {
          const fn = await load();
          if (g !== gen || !el.value) return;
          el.value.removeAttribute('role'); // of an earlier message
          handle = fn(el.value, saved ? saved.watch({ ...props.options }) : { ...props.options });
          emit('ready', handle);
        } catch (e) { if (g === gen) { showError(el.value, e); emit('error', e); } }
      };
      onMounted(mount);
      watch(() => watched(props.options), (key) => { if (!(handle && saved?.has(key))) mount(); });
      if (isDesigner) watch(() => keyOf(props.options.data), () => handle?.setData?.(props.options.data)); // other rows: no remount
      onBeforeUnmount(() => { gen++; handle?.unmount(); handle = null; });
      return () => h('div', { ref: el });
    },
  });
}

export const ReportLeafViewer = component('ReportLeafViewer', () => import('@reportleaf/viewer').then(m => m.mountViewer), viewerKey);
// the designer keeps its edits: it remounts only for another report or definition (by content)
export const ReportLeafDesigner = component('ReportLeafDesigner', () => import('@reportleaf/viewer/designer').then(m => m.mountDesigner), designerKey, true);

