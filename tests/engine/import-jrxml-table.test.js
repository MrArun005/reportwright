// JRXML import: the table component (jr:table) and the data set runs of components (parameters, nested rows).
import { describe, it, expect } from 'vitest';
import { importJrxml } from '../../src/importers/jrxml.js';
import { importRdl } from '../../src/importers/rdl.js';
import { javaToVb } from '../../src/importers/java.js';
import { validate } from '../../src/engine/schema/validate.js';
import { render } from '../../src/engine/index.js';
import { fontStore, texts } from '../helpers.js';

const cls = (o) => Object.entries(o).map(([n, c]) => `<field name="${n}" class="java.lang.${c}"/>`).join('');
const E = (tag, e) => `<${tag}><![CDATA[${e}]]></${tag}>`;
const sub = (fields, { name = 'Lines', params = '', query = 'select item, qty from lines', more = '' } = {}) => `<subDataset name="${name}">${params}${query ? `<queryString>${E('x', query).replace(/<\/?x>/g, '')}</queryString>` : ''}${cls(fields)}${more}</subDataset>`;
const jr = (body, { sets = '', fields = { id: 'Integer' }, params = '', styles = '' } = {}) => `<jasperReport xmlns="http://jasperreports.sourceforge.net/jasperreports" name="x" pageWidth="595" pageHeight="842" columnWidth="555" leftMargin="20" rightMargin="20" topMargin="20" bottomMargin="20">
${styles}${sets}${params}<queryString><![CDATA[select id from orders]]></queryString>${cls(fields)}${body}</jasperReport>`;
const el = (x, y, w, h = 15) => `<reportElement x="${x}" y="${y}" width="${w}" height="${h}"/>`;
const tf = (e, w = 100, x = 0, y = 0) => `<textField>${el(x, y, w)}${E('textFieldExpression', e)}</textField>`;
const st = (t, w = 100, x = 0, y = 0) => `<staticText>${el(x, y, w)}${E('text', t)}</staticText>`;
const cell = (tag, inner, a = '', h = 15) => `<jr:${tag} height="${h}"${a}>${inner}</jr:${tag}>`;
const col = (inner, w = 100) => `<jr:column width="${w}">${inner}</jr:column>`;
const comp = (cols, { run = '', set = 'Lines', a = '', y = 0 } = {}) => `<componentElement>${el(0, y, 400, 40)}<jr:table xmlns:jr="http://jasperreports.sourceforge.net/jasperreports/components"${a}><datasetRun subDataset="${set}">${run}</datasetRun>${cols}</jr:table></componentElement>`;
const summary = (x, h = 200) => `<summary><band height="${h}">${x}</band></summary>`;
const conv = (src) => {
  const r = importJrxml(src, { name: 'x' });
  expect(r.error).toBeUndefined();
  expect(validate(r.definition).errors).toEqual([]);
  return { d: r.definition, notes: r.warnings.filter(w => !/PW_DB/.test(w)) };
};
const find = (d, type) => { const out = []; const walk = (x) => { if (!x || typeof x !== 'object') return; if (x.type === type) out.push(x); for (const v of Object.values(x)) walk(v); }; walk(d.sections); return out; };
const show = async (d, sources, parameters) => { const m = await render(d, { fontStore, sources, parameters }); expect(m.warnings.filter(w => /Error|does not exist/.test(w))).toEqual([]); return m.pages.map(p => texts(p).join(' ')).join(' | '); };
const LINES = [{ item: 'Pen', qty: 2 }, { item: 'Pen', qty: 3 }, { item: 'Ink', qty: 4 }];
const F = { item: 'String', qty: 'Integer' };

describe('jr:table', () => {
  it('column groups, row spans, headers, details and footers', async () => {
    const { d, notes } = conv(jr(summary(comp(`
      ${col(cell('columnHeader', st('Item'), ' rowSpan="2"', 30) + cell('detailCell', tf('$F{item}')))}
      <jr:columnGroup width="200">${cell('columnHeader', st('Amounts', 200), ' rowSpan="1"')}
        ${col(cell('columnHeader', st('Qty')) + cell('columnFooter', '') + cell('detailCell', tf('$F{qty}')) + cell('tableFooter', tf('$V{total}')))}
        ${col(cell('columnHeader', st('Double')) + cell('detailCell', tf('$F{qty} * 2')))}</jr:columnGroup>`)),
    { sets: sub(F, { more: `<variable name="total" class="java.lang.Integer" calculation="Sum">${E('variableExpression', '$F{qty}')}</variable>` }) }));
    const [t] = find(d, 'table');
    expect(t.dataSet).toBe('Lines');
    expect(t.columns.map(c => c.width)).toEqual([100, 100, 100]);
    expect(t.repeatHeader).toBe(true);
    expect(t.header.map(r => r.height)).toEqual([15, 15]);
    expect(t.header[0].cells[0].rowSpan).toBe(2);
    expect(t.header[0].cells.find(c => c?.value === 'Amounts').colSpan).toBe(2);
    expect(notes.join('\n')).not.toMatch(/not converted|left out/);
    expect(await show(d, { JasperDataSource: [{ id: 1 }], LinesSource: LINES })).toBe('Item Amounts Qty Double Pen 2 4 Pen 3 6 Ink 4 8 9');
  });
  it('groups with their headers and totals', async () => {
    const g = (tag, x) => `<jr:${tag} groupName="G">${cell('cell', x)}</jr:${tag}>`;
    const { d } = conv(jr(summary(comp(col(g('groupHeader', tf('$F{item}')) + g('groupFooter', tf('"sum " + $V{q}')) + cell('detailCell', tf('$F{qty}'))))), { sets: sub(F, { more: `<variable name="q" class="java.lang.Integer" resetType="Group" resetGroup="G" calculation="Sum">${E('variableExpression', '$F{qty}')}</variable><group name="G">${E('groupExpression', '$F{item}')}</group>` }) }));
    expect(await show(d, { JasperDataSource: [{ id: 1 }], LinesSource: LINES })).toBe('Pen 2 3 sum 5 Ink 4 sum 4');
  });
  it('a column with a condition, several elements in a cell, and the look of its style', async () => {
    const styles = '<style name="Head" mode="Opaque" backcolor="#BFE1FF"><box><pen lineWidth="0.5" lineColor="#000000"/></box></style>';
    const { d } = conv(jr(summary(comp(col(`${E('printWhenExpression', '$P{all}')}${cell('detailCell', tf('$F{item}'))}`) + col(cell('detailCell', tf('$F{qty}', 40) + st('pcs', 40, 50), ' style="Head"')), { run: `<datasetParameter name="all">${E('datasetParameterExpression', '$P{showItems}')}</datasetParameter>` })),
      { styles, params: '<parameter name="showItems" class="java.lang.Boolean"/>', sets: sub(F, { params: '<parameter name="all" class="java.lang.Boolean"/>' }) }));
    const [t] = find(d, 'table');
    expect(t.columns[0].hidden).toMatch(/Parameters\.showItems/);
    const c = t.detail[0].cells[1];
    expect(c.item.items.map(i => i.type)).toEqual(['textbox', 'textbox']);
    expect(c.style).toMatchObject({ backgroundColor: '#bfe1ff' });
    const src = { JasperDataSource: [{ id: 1 }], LinesSource: LINES };
    expect(await show(d, src, { showItems: false })).toBe('2 pcs 3 pcs 4 pcs');
    expect(await show(d, src, { showItems: true })).toMatch(/^Pen 2 pcs/);
  });
  it('no rows: nothing, the no-data cell, or the headers, as whenNoDataType says', async () => {
    const cols = col(cell('columnHeader', st('Item')) + cell('detailCell', tf('$F{item}')));
    const src = { JasperDataSource: [{ id: 1 }], LinesSource: [] };
    const out = async (a, more = '') => show(conv(jr(summary(comp(cols + more, { a })), { sets: sub(F) })).d, src);
    expect(await out('')).toBe('');
    expect(await out(' whenNoDataType="AllSectionsNoDetail"')).toBe('Item');
    expect(await out(' whenNoDataType="NoDataCell"', cell('noData', st('Nothing sold')))).toMatch(/Nothing sold/);
  });
  it('a ruled form under the table and what stands at its foot stay in place while the table grows', async () => {
    const line = (y) => `<line>${el(0, y, 300, 1)}</line>`;
    const { d } = conv(jr(summary(comp(col(cell('detailCell', tf('$F{item}')))) + line(60) + line(75) + st('Sum', 100, 0, 180)), { sets: sub(F) }));
    const y = async (rows) => { const m = await render(d, { fontStore, sources: { JasperDataSource: [{ id: 1 }], LinesSource: rows } }); const t = m.pages[0].items.find(i => i.t === 'text' && texts({ ...m.pages[0], items: [i] }).join('') === 'Sum'); return [m.pages.length, Math.round(t.lines[0].y + (t.y || 0))]; };
    expect(await y(Array.from({ length: 9 }, () => LINES[0]))).toEqual(await y([LINES[0]]));
  });
  it('a header over two rows keeps its text above the background of the second', async () => {
    const styles = '<style name="Head" mode="Opaque" backcolor="#808080" vAlign="Middle"/>';
    const { d } = conv(jr(summary(comp(col(cell('columnHeader', `<textField><reportElement x="0" y="0" width="100" height="30" style="Head"/>${E('textFieldExpression', '"Tall"')}</textField>`, ' style="Head" rowSpan="2"', 30) + cell('detailCell', tf('$F{item}')))
      + `<jr:columnGroup width="100">${cell('columnHeader', st('A'))}${col(cell('columnHeader', st('B')) + cell('detailCell', tf('$F{qty}')))}</jr:columnGroup>`)), { styles, sets: sub(F) }));
    const m = await render(d, { fontStore, sources: { JasperDataSource: [{ id: 1 }], LinesSource: LINES } });
    const it = m.pages[0].items, fills = it.map((x, i) => (x.t === 'rect' && x.fill === '#808080' ? i : -1)).filter(i => i >= 0), text = it.findIndex(x => x.t === 'text' && JSON.stringify(x).includes('Tall'));
    expect(fills.length).toBeGreaterThan(0);
    expect(fills.every(i => i < text)).toBe(true);
  });
  it('the 7.x format', async () => {
    const x = `<jasperReport name="x" pageWidth="595" pageHeight="842" columnWidth="555" leftMargin="20" rightMargin="20" topMargin="20" bottomMargin="20"><dataset name="Lines"><query language="sql">select 1</query><field name="item" class="java.lang.String"/></dataset><query language="sql">select 1</query><field name="id" class="java.lang.Integer"/>
      <summary height="60"><element kind="component" x="0" y="0" width="200" height="30"><component kind="table"><datasetRun subDataset="Lines"/><column kind="single" width="100"><columnHeader height="15"><element kind="staticText" x="0" y="0" width="100" height="15"><text>Item</text></element></columnHeader><detailCell height="15"><element kind="textField" x="0" y="0" width="100" height="15"><expression><![CDATA[$F{item}]]></expression></element></detailCell></column></component></element></summary></jasperReport>`;
    expect(await show(conv(x).d, { JasperDataSource: [{ id: 1 }], LinesSource: LINES })).toBe('Item Pen Pen Ink');
  });
});

describe('data set runs', () => {
  const T = (o) => comp(col(cell('detailCell', tf('$F{item}'))), o);
  const pass = (e) => ({ run: `<datasetParameter name="kind">${E('datasetParameterExpression', e)}</datasetParameter>` });
  const kind = '<parameter name="kind" class="java.lang.String"/>';
  it('each distinct value passed is a data set of its own', () => {
    const { d } = conv(jr(summary(T(pass('"A"')) + T({ ...pass('"B\'s"'), y: 50 }) + T({ ...pass('"A"'), y: 100 }) + T({ ...pass('$P{mine}'), y: 150 })), { params: '<parameter name="mine" class="java.lang.String"/>', sets: sub(F, { params: kind, query: 'select * from lines where kind = $P{kind}' }) }));
    expect(find(d, 'table').map(t => t.dataSet)).toEqual(['Lines', 'Lines_2', 'Lines', 'Lines_3']);
    const q = (n) => { const s = d.dataSets.find(x => x.name === n); return s.query ?? d.dataSources.find(x => x.name === s.source).query; };
    expect([q('Lines'), q('Lines_2'), q('Lines_3')]).toEqual(["select * from lines where kind = 'A'", "select * from lines where kind = 'B''s'", 'select * from lines where kind = @mine']);
  });
  const detail = (x) => `<detail><band height="60">${tf('$F{id}')}${x}</band></detail>`;
  it('rows held by a field are a nested data set', async () => {
    const { d, notes } = conv(jr(detail(T({ y: 20, run: E('dataSourceExpression', 'new net.sf.jasperreports.engine.data.JRBeanCollectionDataSource($F{lines})') })), { fields: { id: 'Integer', lines: 'Object' }, sets: sub(F, { query: '' }) }));
    expect(d.dataSets.find(s => s.name === 'Lines').relation).toEqual({ parent: 'Main', path: '$.lines' });
    expect(notes.join()).toMatch(/list in the field "lines"/);
    expect(await show(d, { JasperDataSource: [{ id: 1, lines: [{ item: 'Pen' }] }, { id: 2, lines: [{ item: 'Ink' }, { item: 'Cap' }] }] })).toBe('1 Pen 2 Ink Cap');
  });
  it('a value of the row around it filters the rows, where the query allows it; else a note names it', async () => {
    const lines = [{ item: 'Pen', order_id: 1 }, { item: 'Ink', order_id: 2 }, { item: 'Cap', order_id: 2 }];
    const run = (q) => conv(jr(detail(T({ y: 20, ...pass('$F{id}') })), { sets: sub({ item: 'String' }, { params: kind, query: q }) }));
    const a = run('select l.item from lines l where l.order_id = $P{kind} order by l.item');
    expect(JSON.stringify(a.d)).toContain('select l.order_id, l.item from lines l where 1 = 1 order by l.item');
    expect(await show(a.d, { JasperDataSource: [{ id: 1 }, { id: 2 }], LinesSource: lines })).toBe('1 Pen 2 Ink Cap');
    const b = run('select item from lines where order_id = $P{kind} limit 1');
    expect(JSON.stringify(b.d)).not.toContain('1 = 1');
    expect(b.notes.join()).toMatch(/"Lines" once per row, with kind = \$F\{id\}/);
  });
});

describe('expressions', () => {
  const J = (s) => javaToVb(s, { field: (n) => ({ s: `Fields!${n}.Value`, t: 'any', p: 9 }), param: () => null, variable: () => null }).s;
  it('SimpleDateFormat and DecimalFormat', () => {
    expect(J('new SimpleDateFormat("dd/MM/yyyy").format(new SimpleDateFormat("yyyy-MM-dd HH:mm:ss").parse($F{d}))')).toBe('Format(CDate(Fields!d.Value), "java:dd/MM/yyyy")');
    expect(J('new java.text.DecimalFormat("#,##0.00").format($F{n})')).toBe('Format(Fields!n.Value, "java:#,##0.00")');
    expect(J('new SimpleDateFormat("dd/MM/yyyy").parse($F{d})')).toBe('DateSerial(CInt(Mid(Fields!d.Value, 7, 4)), CInt(Mid(Fields!d.Value, 4, 2)), CInt(Mid(Fields!d.Value, 1, 2)))');
    expect(() => J('new SimpleDateFormat("d MMM yy").parse($F{d})')).toThrow(/SimpleDateFormat\("d MMM yy"\)\.parse/);
  });
  it('Parameters!X.Count is the number of values', async () => {
    const r = importRdl(`<Report xmlns="http://schemas.microsoft.com/sqlserver/reporting/2008/01/reportdefinition"><Body><ReportItems><Textbox Name="T"><Top>0in</Top><Left>0in</Left><Width>3in</Width><Height>0.3in</Height><Paragraphs><Paragraph><TextRuns><TextRun><Value>="n=" &amp; Parameters!V.Count &amp; Parameters!S.Count</Value></TextRun></TextRuns></Paragraph></Paragraphs></Textbox></ReportItems><Height>1in</Height></Body><Width>5in</Width><Page/><ReportParameters><ReportParameter Name="V"><DataType>String</DataType><MultiValue>true</MultiValue></ReportParameter><ReportParameter Name="S"><DataType>String</DataType></ReportParameter></ReportParameters></Report>`, { name: 'x' });
    expect(await show(r.definition, {}, { V: ['a', 'b', 'c'], S: 'q' })).toBe('n=31');
  });
});
