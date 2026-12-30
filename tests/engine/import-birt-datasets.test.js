// BIRT: a grid, text or data item with a data set of its own shows that data set's first row, wherever it stands.
import { describe, it, expect } from 'vitest';
import { importBirt } from '../../src/importers/birt.js';
import { validate } from '../../src/engine/schema/validate.js';
import { render } from '../../src/engine/index.js';
import { fontStore, texts } from '../helpers.js';

const set = (name, cols, more = '') => `<oda-data-set extensionID="x.jdbc" name="${name}"><structure name="cachedMetaData"><list-property name="resultSet">${Object.entries(cols).map(([n, t]) => `<structure><property name="name">${n}</property><property name="dataType">${t}</property></structure>`).join('')}</list-property></structure><property name="dataSource">DB</property>${more}<xml-property name="queryText">select 1</xml-property></oda-data-set>`;
const bound = (o) => `<list-property name="boundDataColumns">${Object.entries(o).map(([n, [e, t, agg]]) => `<structure><property name="name">${n}</property>${e ? `<expression name="expression">${e}</expression>` : ''}<property name="dataType">${t}</property>${agg ? `<property name="aggregateFunction">${agg}</property>` : ''}</structure>`).join('')}</list-property>`;
const data = (col) => `<data><property name="resultSetColumn">${col}</property></data>`;
const report = (body, sets = set('Other', { other: 'string' }) + set('Header', { title: 'string', n: 'integer', blank: 'string' }) + set('Lines', { item: 'string' })) => `<report xmlns="http://www.eclipse.org/birt/2005/design" version="3.2.23"><data-sources><oda-data-source extensionID="x.jdbc" name="DB"/></data-sources><data-sets>${sets}</data-sets><page-setup><simple-master-page name="M"/></page-setup><body>${body}</body></report>`;
const run = async (body, sets) => {
  const r = importBirt(report(body, sets), { name: 'x' });
  expect(r.error).toBeUndefined();
  expect(validate(r.definition).errors).toEqual([]);
  const m = await render(r.definition, { fontStore, sources: { DB_Other: [{ other: 'o' }], DB_Header: [{ title: 'First', n: 1, blank: '' }, { title: 'Second', n: 2 }], DB_Lines: [{ item: 'A' }, { item: 'B' }] } });
  return { text: m.pages.flatMap(texts).join(' '), notes: r.warnings.filter(w => !/PW_DB/.test(w)) };
};
const H = '<property name="dataSet">Header</property>';

describe('items with their own data set', () => {
  it('a grid, a data item and a text read the first row; an aggregate reads every row', async () => {
    const b = bound({ title: ['dataSetRow["title"]', 'string'], total: ['dataSetRow["n"]', 'integer', 'SUM'], big: ['Total.max(dataSetRow["n"])', 'integer'] });
    const { text, notes } = await run(`<grid>${H}${b}<column/><row><cell>${data('title')}</cell></row><row><cell>${data('total')}</cell></row><row><cell>${data('big')}</cell></row></grid>
      <data>${H}${b}<property name="resultSetColumn">title</property></data>
      <text>${H}${b}<property name="contentType">html</property><text-property name="content"><![CDATA[Hi <VALUE-OF>row["title"]</VALUE-OF>]]></text-property></text>`);
    expect(text).toBe('First 3 2 First Hi First');
    expect(notes).toEqual([]);
  });
  it('inside a table of another data set, and with the item\'s filter', async () => {
    const f = '<list-property name="filter"><structure><property name="operator">eq</property><expression name="expr">row["n"]</expression><simple-property-list name="value1"><value>2</value></simple-property-list></structure></list-property>';
    const { text } = await run(`<table><property name="dataSet">Lines</property>${bound({ item: ['dataSetRow["item"]', 'string'] })}<column/><column/><detail><row><cell>${data('item')}</cell><cell><data>${H}${f}${bound({ title: ['dataSetRow["title"]', 'string'], n: ['dataSetRow["n"]', 'integer'] })}<property name="resultSetColumn">title</property></data></cell></row></detail></table>`);
    expect(text).toBe('A Second B Second');
  });
  it('says when BIRT runs the data set with a value of the item\'s own', async () => {
    const p = '<list-property name="paramBindings"><structure><property name="paramName">key</property><simple-property-list name="expression"><value>\'Sales.title\'</value></simple-property-list></structure></list-property>';
    const { notes } = await run(`<data>${H}${p}${bound({ title: ['dataSetRow["title"]', 'string'] })}<property name="resultSetColumn">title</property></data>`);
    expect(notes.join()).toMatch(/runs its data set "Header" for it alone, with key = 'Sales\.title'.*every item.*the value it prints is wrong/);
  });
  it('each distinct constant passed to a data set is a data set of its own; a value of the row is named', () => {
    const q = (v) => `<list-property name="paramBindings"><structure><property name="paramName">key</property><simple-property-list name="expression"><value>${v}</value></simple-property-list></structure></list-property>`;
    const T = `<oda-data-set extensionID="x.jdbc" name="Tr"><structure name="cachedMetaData"><list-property name="resultSet"><structure><property name="name">t</property><property name="dataType">string</property></structure></list-property></structure><property name="dataSource">DB</property><list-property name="parameters"><structure><property name="name">key</property><property name="dataType">string</property><property name="position">1</property><property name="isInput">true</property></structure></list-property><xml-property name="queryText">select t from tr where k = ?</xml-property></oda-data-set>`;
    const label = (v) => `<data><property name="dataSet">Tr</property>${q(v)}${bound({ t: ['dataSetRow["t"]', 'string'] })}<property name="resultSetColumn">t</property></data>`;
    const go = (body) => importBirt(report(body, T), { name: 'x' });
    const r = go(label("'a.b'") + label('"it\'s"') + label("'a.b'"));
    expect(r.definition.dataSets.map(s => s.name)).toEqual(['Tr_1', 'Tr_2']);
    const sql = JSON.stringify(r.definition.dataSources);
    expect(sql).toContain("select t from tr where k = 'a.b'");
    expect(sql).toContain("select t from tr where k = 'it''s'");
    expect(r.warnings.join()).not.toMatch(/not linked/);
    expect(go(label('row["x"]')).warnings.join()).toMatch(/runs its data set "Tr" for it alone, with key = row\["x"\]/);
  });
  it('if/else as a value, a plain regular expression in replace, and HTML values', async () => {
    const b = bound({ v: ['if (dataSetRow["n"] == 1) { "one" } else { "other" }', 'string'], w: ['dataSetRow["title"].replace(/i/g, "y")', 'string'] });
    const { text, notes } = await run(`<data>${H}${b}<property name="resultSetColumn">v</property></data><data>${H}${b}<property name="resultSetColumn">w</property></data><text>${H}${b}<property name="contentType">html</property><text-property name="content"><![CDATA[<VALUE-OF format="HTML">"<b>" + row["w"] + "</b>"</VALUE-OF>]]></text-property></text>`);
    expect(text).toBe('one Fyrst Fyrst');
    expect(notes.join()).toMatch(/htmlFromData/);
  });
  it('JavaScript a || b is a value, and a number + a text joins them', async () => {
    const { text } = await run(`<grid>${H}${bound({ t: ['dataSetRow["blank"] || dataSetRow["title"]', 'string'], n: ['dataSetRow["n"]', 'integer'], u: ['dataSetRow["title"]', 'string'], j: ['row["n"] + row["u"]', 'string'] })}<column/><row><cell>${data('t')}</cell></row><row><cell>${data('j')}</cell></row></grid>`);
    expect(text).toBe('First 1First');
  });
});
