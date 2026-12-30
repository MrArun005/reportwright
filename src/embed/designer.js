// Embeddable designer: <script src=".../embed/reportleaf-viewer.js"></script>
// ReportLeaf.mountDesigner('#el', { server, definition | report, onSave(def), onOpen(), readOnly,
//   toolbox: { hide: ['map', …] }, panels: { data: false, inspector: false }, dataSourceTemplates: [{ label, source }],
//   data: { source name: JSON }, warnOnLeave = true, onDirtyChange(dirty) }) → { unmount, getDefinition, save, isDirty, setData }
// A second entry of the ESM build: it shares chunks with the viewer; the offline single-file viewer has no designer.
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import Designer from '../designer/Designer.jsx';
import { newDesignerStore } from '../designer/store.js';
import { setAssetBase, setStandalone } from '../viewer/engineClient.js';
import { setFetchPolicy } from '../viewer/dataFetch.js';
import { warnNames, isReport } from '../viewer/hostData.js';
import { definitionError, showFailure } from './noReport.js';
import { shapeErrors } from '../engine/schema/shape.js';
import { loadSample } from '../designer/DataPanel.jsx';
import { uiFontCss } from '../viewer/uiFonts.js';
import { loadLanguage } from '../i18n/index.js';
import { setShadowStyles, declareDocumentStyles } from './styles.js';

/* global __PW_CSS__ */
const CSS = typeof __PW_CSS__ === 'string' ? __PW_CSS__ : '';
const BLANK = { $schema: 'reportleaf/report@1', name: 'Untitled report', page: { size: 'A4', margins: [36, 36, 36, 36] }, dataSources: [], dataSets: [], sections: { body: { items: [] } } };

/**
 * @typedef {{ label?: string, source: { name: string, type: string, [key: string]: unknown } }} DataSourceTemplate
 * @typedef {{ server?: string, fontsUrl?: string, report?: string, definition?: object, data?: Record<string, unknown>, lang?: string, height?: string,
 *   onSave?: (definition: import('@reportleaf/engine/report').Report) => unknown, onOpen?: () => object | null | undefined | Promise<object | null | undefined>, readOnly?: boolean,
 *   toolbox?: { hide?: string[] }, panels?: { data?: boolean, inspector?: boolean }, dataSourceTemplates?: DataSourceTemplate[], nonce?: string,
 *   allowHosts?: string[], unsafeFetch?: boolean, fetch?: typeof fetch, warnOnLeave?: boolean, onDirtyChange?: (dirty: boolean) => void }} DesignerOptions
 *   (data: rows by data source name, as mountViewer's: the preview, the field lists and the wizards read them in place of
 *   the data sources; they are never written into the definition onSave gets. allowHosts, unsafeFetch, fetch: as mountViewer's). warnOnLeave (default true): the browser asks before the page is
 *   left or reloaded with unsaved changes; false leaves that to the host (isDirty, onDirtyChange). onDirtyChange: called
 *   when the report gets unsaved changes (true) and when they are saved (false).
 * @typedef {{ unmount: () => void, getDefinition: () => object, save: () => Promise<void>, isDirty: () => boolean, setData: (data: Record<string, unknown> | undefined) => void }} DesignerHandle
 */
/**
 * Mount the ReportLeaf designer in an element. With onSave the host app saves; without it, the server named
 * (with neither, there is no Save button). Without `server`, fonts load from `fontsUrl` (a copy of @reportleaf/fonts/public/fonts).
 * @param {string|HTMLElement} target
 * @param {DesignerOptions} opts
 * @returns {DesignerHandle}
 */
export function mountDesigner(target, opts = {}) {
  const el = typeof target === 'string' ? document.querySelector(target) : target;
  if (!el) throw new Error(`mountDesigner: no element for ${target}`);
  const server = String(opts.server || '').replace(/\/$/, '');
  const wrong = opts.definition ? (isReport(opts.definition) ? shapeErrors(opts.definition)[0] : definitionError(opts.definition)) : null;
  setAssetBase(server);
  setStandalone({ standalone: !server, fontsUrl: opts.fontsUrl });
  setFetchPolicy({ allowHosts: opts.allowHosts, unsafeFetch: opts.unsafeFetch, fetch: opts.fetch, standalone: !server });
  if (server) declareDocumentStyles('pw-embed-fonts', uiFontCss(server), opts.nonce); // standalone: the system UI font
  const shadow = el.shadowRoot || el.attachShadow({ mode: 'open' });
  shadow.innerHTML = '<div class="pw-embed"></div>';
  setShadowStyles(shadow, CSS, opts.nonce);
  const box = /** @type {HTMLElement} */ (shadow.querySelector('.pw-embed'));
  box.style.height = opts.height || '760px'; // CSSOM, not a style attribute: style-src 'self' blocks the latter
  const root = createRoot(box);
  const store = newDesignerStore(); // this designer's own state: other designers on the page have theirs (N17)
  const embed = { onSave: opts.onSave, onOpen: opts.onOpen, readOnly: !!opts.readOnly, toolbox: opts.toolbox, panels: opts.panels, dataSourceTemplates: opts.dataSourceTemplates, server, data: opts.data };
  let gone = false;
  const show = (definition) => { warnNames(definition, opts.data); return loadLanguage(opts.lang).catch(() => {}).then(() => { if (!gone) root.render(createElement(Designer, { id: opts.report, initial: definition, lang: opts.lang, embed, store })); }); };
  const fail = (e) => showFailure(box, e.message);
  if (wrong) { console.error(`ReportLeaf: ${wrong}`); fail(new Error(wrong)); } // eslint-disable-line no-console
  else if (opts.definition || !opts.report) show(opts.definition || BLANK);
  else fetch(`${server}/api/reports/${encodeURIComponent(opts.report)}`)
    .then(r => (r.ok ? r.json() : r.json().then(j => Promise.reject(new Error(j.error || `HTTP ${r.status}`)))))
    .then(show)
    .catch(fail);
  // unsaved changes (N34): the host is told, and (unless warnOnLeave: false) the browser asks before leaving. The
  // beforeunload listener is there only while there are unsaved changes: a save or unmount() removes it.
  const onLeave = (e) => { e.preventDefault(); e.returnValue = ''; };
  let dirty = false;
  const unsub = store.subscribe((s) => {
    if (!s.saved === dirty) return;
    dirty = !s.saved;
    if (opts.warnOnLeave !== false) { if (dirty) window.addEventListener('beforeunload', onLeave); else window.removeEventListener('beforeunload', onLeave); }
    try { opts.onDirtyChange?.(dirty); } catch (e) { console.error(e); } // eslint-disable-line no-console
  });
  return {
    unmount: () => { gone = true; unsub(); window.removeEventListener('beforeunload', onLeave); root.unmount(); },
    /** whether there are changes not saved yet */
    isDirty: () => !store.getState().saved,
    /** the definition as it is now (a plain copy) */
    getDefinition: () => JSON.parse(JSON.stringify(store.getState().def ?? opts.definition ?? null)),
    /** other rows for the preview and the field lists (as the data option); the report and its unsaved changes stay */
    setData: (data) => {
      embed.data = data; // for a designer not drawn yet
      const { def, embed: now } = store.getState();
      if (!now) return;
      warnNames(def, data);
      store.setState({ embed: { ...now, data } });
      loadSample(store);
    },
    save: () => store.getState().save(),
  };
}
