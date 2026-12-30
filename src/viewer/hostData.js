// What the host page passes to mountViewer and mountDesigner: rows by data source name, and the definition itself.

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const names = (srcs) => srcs.map(s => s.name).join(', ') || 'the definition has none';

/**
 * The definition with `data` in place of its data sources: data maps a data source name to its JSON. A definition with
 * one data source also takes the JSON itself (data with none of the source names).
 * @param {any} def @param {Record<string, unknown>|undefined} data @param {string} [who] the function named in the error
 */
export function withData(def, data, who = 'mountViewer') {
  if (data == null || !def) return def;
  const srcs = def.dataSources || [];
  const keyed = isKeyed(srcs, data);
  if (!keyed && srcs.length !== 1) throw new Error(`${who}: data must be keyed by data source name (${names(srcs)})`);
  const of = (s) => (keyed ? (Object.hasOwn(data, s.name) ? data[s.name] : undefined) : data);
  return { ...def, dataSources: srcs.map(s => (of(s) === undefined ? s : { name: s.name, type: 'json', data: of(s) })) };
}
const isKeyed = (srcs, data) => isObj(data) && srcs.some(s => Object.hasOwn(data, s.name));

/**
 * The console says which names in data fit no data source (dataNames.js, loaded only when there is data to check).
 * @param {any} def @param {any} data
 */
export function warnNames(def, data) {
  if (isObj(data) && isObj(def)) import('./dataNames.js').then(m => { const w = m.dataNameProblem(def, data); if (w) console.warn(w); }, () => {}); // eslint-disable-line no-console
}

/** withData for the designer, where the data sources come and go: data that fits no source is left out, never an error. */
export function designData(def, data) {
  if (data == null || !def) return def;
  try { return withData(def, data); } catch { return def; }
}

/** Whether this can be a report at all; noReport.js says why not. What is wrong deeper down, the render says. @param {any} def */
export const isReport = (def) => isObj(def) && (def.sections == null || isObj(def.sections)) && (def.sections?.body ?? def.sections?.content ?? def.master) != null;
