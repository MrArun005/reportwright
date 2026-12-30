// What the viewer shows when it has no report to draw. Loaded on demand: a page with a report never needs it.
// Plain DOM: importing React here would split it out of the first load's chunk. The first render clears the box.

/** Why this is not a report definition. @param {any} def */
export function definitionError(def) {
  const obj = (/** @type {any} */ v) => !!v && typeof v === 'object' && !Array.isArray(v);
  if (!obj(def)) return 'The report definition is not an object';
  if (def.sections != null && !obj(def.sections)) return '"sections" must be an object';
  return 'The definition is not a ReportLeaf report: it has no "sections.body"';
}

/** The message in the viewer's or designer's box. @param {HTMLElement} box @param {string} message */
export function showFailure(box, message) {
  const msg = document.createElement('div');
  msg.className = 'vmsg error';
  msg.setAttribute('role', 'alert');
  msg.textContent = `The report did not load: ${message}`;
  box.replaceChildren(msg);
}

/** A sheet with grey lines (as ReportViewer's own while it runs), before there is a report: the host app is loading it. @param {HTMLElement} box */
export function showLoading(box) {
  const wrap = document.createElement('div'), sheet = document.createElement('div');
  wrap.className = 'vskel-wrap';
  wrap.setAttribute('role', 'status');
  wrap.setAttribute('aria-busy', 'true');
  wrap.dataset.testid = 'viewer-loading';
  wrap.style.paddingTop = '18px';
  sheet.className = 'vskel';
  sheet.style.cssText = 'width:595px;height:842px';
  for (let i = 0; i < 10; i++) sheet.appendChild(document.createElement('i')).style.width = `${i ? 88 - ((i * 17) % 30) : 42}%`;
  wrap.append(sheet);
  box.replaceChildren(wrap);
}
