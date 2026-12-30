// Loaded on demand (hostData.js, warnNames): the check costs the viewer's first load nothing.
// Self-contained: an import shared with the first load would split it into more chunks.
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * What looks wrong with the names in `data`: a sentence for the console, or null. A name no data source has shows an
 * empty table and no error, so it is said here.
 * @param {any} def @param {any} data
 */
export function dataNameProblem(def, data) {
  if (!isObj(data) || !isObj(def)) return null;
  const srcs = Array.isArray(def.dataSources) ? def.dataSources : [];
  const keys = Object.keys(data);
  let wrong = [];
  if (srcs.some(s => Object.hasOwn(data, s.name))) wrong = keys.filter(k => !srcs.some(s => s.name === k));
  else if (srcs.length === 1) {
    // no key is the source's name: the object is taken as the source's JSON itself. Right when a data set's path starts
    // with one of its keys ("$.rows"); otherwise, when it holds lists, its keys were meant as names
    const paths = (Array.isArray(def.dataSets) ? def.dataSets : []).filter(d => d?.source === srcs[0].name && !d.relation).map(d => String(d.path ?? '$'));
    const reads = paths.some(p => keys.some(k => new RegExp(`^\\$?\\.?\\[?['"]?${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w$])`).test(p)));
    if (!reads && keys.some(k => Array.isArray(data[k]) || isObj(data[k]))) wrong = keys;
  } else wrong = keys; // the designer: withData() throws in the viewer
  if (!wrong.length) return null;
  return `ReportLeaf: data has ${wrong.map(k => `"${k}"`).join(', ')}, which is no data source of this report (its data sources: ${srcs.map(s => s.name).join(', ') || 'none'}). The name in data must be the data source's name.`;
}
