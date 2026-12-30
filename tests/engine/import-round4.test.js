// Import bugs found when 54 real files were graded again (JasperReports 6.21.3 beside ReportLeaf): one test or more for each.
import { describe, it, expect } from 'vitest';
import { importJrxml } from '../../src/importers/jrxml.js';
import { importBirt } from '../../src/importers/birt.js';
import { importRdl } from '../../src/importers/rdl.js';
import { validate } from '../../src/engine/schema/validate.js';
import { render } from '../../src/engine/index.js';
import { fontStore, texts } from '../helpers.js';

const go = async (imp, src, rows = [{ id: 1 }]) => {
  const r = imp(src, { name: 'x' });
  expect(r.error).toBeUndefined();
  expect(validate(r.definition).errors).toEqual([]);
  r.definition.timeZone = 'UTC';
  const sources = Object.fromEntries(r.definition.dataSources.map(s => [s.name, rows]));
  const m = await render(r.definition, { fontStore, sources });
  return { r, m, text: m.pages.map(p => texts(p).join(' ')).join(' | '), notes: r.warnings.filter(w => !/PW_DB|data source\); point/.test(w)), warned: m.warnings.map(w => w.message || String(w)).join('\n') };
};
const lineOf = (m, word, nth = 0) => m.pages.flatMap(p => p.items.filter(i => i.t === 'text').flatMap(i => i.lines.filter(l => l.text === word).map(l => ({ ...l, item: i, page: p }))))[nth];
/** The fill last drawn under a point. */
const fillAt = (page, x, y) => page.items.filter(i => i.t === 'rect' && i.fill && i.fill !== 'transparent' && x >= i.x - 0.1 && x < i.x + i.w - 0.1 && y >= i.y && y <= i.y + i.h).at(-1)?.fill ?? null;
const under = (m, word, nth) => { const l = lineOf(m, word, nth); return fillAt(l.page, l.x, l.y); };

/* ---------------------------------------------------------------- BIRT */

const birt = (body, more = '') => `<report xmlns="http://www.eclipse.org/birt/2005/design" version="3.2.23"><property name="units">in</property>${more}<data-sources><oda-data-source extensionID="org.eclipse.birt.report.data.oda.jdbc" name="S"/></data-sources>
<data-sets><oda-data-set extensionID="org.eclipse.birt.report.data.oda.jdbc.JdbcSelectDataSet" name="D"><property name="dataSource">S</property><xml-property name="queryText">select * from t</xml-property></oda-data-set></data-sets>
<page-setup><simple-master-page name="M"/></page-setup><body>${body}</body></report>`;
const D = '<property name="dataSet">D</property><list-property name="boundDataColumns"><structure><property name="name">id</property><expression name="expression">dataSetRow["id"]</expression><property name="dataType">integer</property></structure></list-property>';
const label = (t, more = '') => `<label>${more}<text-property name="text">${t}</text-property></label>`;
const cell = (t, span = '') => `<cell>${/^c?r?\d*$/.test(span) ? '' : span}${t && label(t)}</cell>`;
const spans = (c, r) => `<property name="colSpan">${c}</property><property name="rowSpan">${r}</property>`;
const row = (...cells) => `<row>${cells.join('')}</row>`;
const cols = (...w) => w.map(x => `<column>${x ? `<property name="width">${x}in</property>` : ''}</column>`).join('');

describe('BIRT', () => {
  const rowsUnderSpan = row(cell('A1'), cell('', spans(1, 3)), cell('C1'), cell('D1')) + row(cell('A2'), cell('C2'), cell('D2')) + row(cell(''), cell('DUE', spans(1, 1)), cell('D3'));
  it('1. cells beside a cell that spans rows keep their columns, in a table and in a grid', async () => {
    for (const src of [`<table>${D}${cols(0, 0, 0, 0)}<footer>${rowsUnderSpan}</footer></table>`, `<grid>${cols(0, 0, 0, 0)}${rowsUnderSpan}</grid>`]) {
      const { m, text } = await go(importBirt, birt(src));
      expect(text).toBe('A1 C1 D1 A2 C2 D2 DUE D3');
      const x = (w) => Math.round(lineOf(m, w).x);
      expect([x('C2'), x('DUE'), x('D2'), x('D3')]).toEqual([x('C1'), x('C1'), x('D1'), x('D1')]);
      expect(lineOf(m, 'D3').y).toBeGreaterThan(lineOf(m, 'D2').y);
    }
  });
  it('1. a tall cell over two grid rows does not make its first row tall; the box reaches over both', async () => {
    const tall = `<cell>${spans(1, 2)}<property name="backgroundColor">#FFCC00</property>${label('T', '<property name="height">1in</property>')}</cell>`;
    const { m } = await go(importBirt, birt(`<grid>${cols(0, 0)}${row(tall, cell('B1'))}${row(cell('B2'))}</grid>${label('AFTER')}`));
    expect(lineOf(m, 'B2').y - lineOf(m, 'B1').y).toBeLessThan(25);
    expect(m.pages[0].items.find(i => i.t === 'rect' && i.fill === '#ffcc00').h).toBeCloseTo(72, 0);
    expect(lineOf(m, 'AFTER').y - lineOf(m, 'B1').y).toBeGreaterThan(70);
  });
  it('3. a grid in a narrowed table is narrowed too, so its last value stays on the page', async () => {
    const { m, notes } = await go(importBirt, birt(`<table>${D}${cols(1, 6.5)}<footer>${row(cell('foot'), `<cell><grid>${cols(6.6, 1)}${row(cell('Total'), cell('12345'))}</grid></cell>`)}</footer></table>`));
    const l = lineOf(m, '12345');
    expect(l.x + l.w).toBeLessThan(612 - 85);
    expect(notes.join()).toMatch(/Grid\d+: its columns are 547pt wide and it has 374pt, so they are narrowed/);
  });
  it('3. a grid in a page header may run into the margin, not off the page; far too wide a grid is named', async () => {
    const head = (w) => birt(label('x')).replace('<simple-master-page name="M"/>', `<simple-master-page name="M"><page-header><grid>${cols(...w)}${row(cell('L'), cell('R'))}</grid></page-header></simple-master-page>`);
    const a = await go(importBirt, head([6, 1])), b = await go(importBirt, head([7, 1]));
    expect(lineOf(a.m, 'R').x).toBeCloseTo(90 + 432, 0);
    expect(a.notes).toEqual([]);
    expect(lineOf(b.m, 'R').x).toBeLessThan(612 - 50);
    expect((await go(importBirt, birt(`<grid>${cols(9, 3)}${row(cell('L'), cell('R'))}</grid>`))).notes.join()).toMatch(/864pt wide and it has 432pt: what is past the page's edge is not shown/);
  });
  const html = (t) => `<text>${D}<property name="contentType">html</property><text-property name="content"><![CDATA[${t}]]></text-property></text>`;
  it('6. BIRT writes & as &amp; inside its CDATA: &amp;nbsp; is a space, &amp;amp; an ampersand', async () => {
    const { text } = await go(importBirt, birt(html('<b>Start</b>&amp;nbsp;R&amp;amp;D &amp;copy; &amp;lt;b&amp;gt; <VALUE-OF>row["id"] == 1 &amp;&amp; true ? "yes" : "no"</VALUE-OF>')));
    expect(text).toBe('Start R&D © <b> yes');
  });
  it('8. a CSS file the design uses is named, and each item with a style that is not there', async () => {
    const { notes, r } = await go(importBirt, birt(label('T', '<property name="style">big-red</property>'), '<list-property name="cssStyleSheets"><structure><property name="fileName">gone.css</property></structure></list-property>'));
    expect(notes[0]).toMatch(/CSS file "gone\.css", which is not read/);
    expect(notes[1]).toMatch(/its style "big-red" is not in the file \(a CSS file\?\)/);
    expect(r.stats.approximated).toBe(1);
  });
  it('b14. a crosstab\'s value columns have the header text of the design, with its colours', async () => {
    const x = (n, inner, props = '') => `<extended-item extensionName="${n}">${props}${inner}</extended-item>`, p = (n, v) => `<property name="${n}">${v}</property>`;
    const c = (t) => x('CrosstabCell', p('content', t)), level = (l) => p('views', x('DimensionView', p('levels', x('LevelView', p('member', c(`<data><property name="resultSetColumn">${l}</property></data>`)), p('level', `G/${l}`)))));
    const mv = (name, head) => x('MeasureView', p('detail', c(`<data><property name="resultSetColumn">${name}</property></data>`)) + p('header', x('CrosstabCell', p('content', label(head)) + p('backgroundColor', '#C1FFE7'))), p('measure', name));
    const cube = `<cubes><tabular-cube name="Cu">${p('dataSet', 'D')}<property name="dimensions"><tabular-dimension name="G"><property name="hierarchies"><tabular-hierarchy name="H"><property name="levels">${['r', 'c'].map(l => `<tabular-level name="${l}">${p('columnName', l)}</tabular-level>`).join('')}</property></tabular-hierarchy></property></tabular-dimension></property>
      <property name="measureGroups"><tabular-measure-group name="MG"><property name="measures">${['Total', 'Cnt'].map(n => `<tabular-measure name="${n}"><property name="function">sum</property><expression name="measureExpression">dataSetRow["v"]</expression></tabular-measure>`).join('')}</property></tabular-measure-group></property></tabular-cube></cubes>`;
    const b = `<list-property name="boundDataColumns">${[['r', 'dimension["G"]["r"]'], ['c', 'dimension["G"]["c"]'], ['Total', 'measure["Total"]'], ['Cnt', 'measure["Cnt"]']].map(([n, e]) => `<structure>${p('name', n)}<expression name="expression">${e}</expression></structure>`).join('')}</list-property>`;
    const src = birt(x('Crosstab', p('measures', mv('Total', 'Total Sales') + mv('Cnt', 'Total %')) + p('rows', x('CrosstabView', level('r'))) + p('columns', x('CrosstabView', level('c'))), `${p('cube', 'Cu')}${b}`)).replace('<page-setup>', `${cube}<page-setup>`);
    const { text, m } = await go(importBirt, src, [{ r: 'France', c: 'Shipped', v: 7 }]);
    expect(text).toMatch(/Shipped Total Sales Total % France 7 7/);
    expect(under(m, 'Total Sales')).toBe('#c1ffe7');
  });
  it('a JavaScript variable and a data set run per row: the note says what is printed wrong', async () => {
    const v = '<list-property name="boundDataColumns"><structure><property name="name">Tax</property><expression name="expression">vars["Tax"]*100</expression></structure></list-property>';
    const bind = '<list-property name="paramBindings"><structure><property name="paramName">k</property><simple-property-list name="expression"><value>row["id"]</value></simple-property-list></structure></list-property>';
    const { notes, text } = await go(importBirt, birt(`<table>${D.replace('<list-property name="boundDataColumns">', v.replace('</list-property>', ''))}${cols(0)}<detail>${row('<cell><data><property name="resultSetColumn">Tax</property></data></cell>')}</detail></table><table>${D}${bind}${cols(0)}<detail>${row(cell('r'))}</detail></table>${label('L', D + bind)}`));
    expect(text).toMatch(/^Tax/);
    expect(notes[0]).toMatch(/uses vars\["Tax"\], a variable that JavaScript sets while BIRT runs, so its value is missing: the word "Tax" prints in its place/);
    expect(notes[1]).toMatch(/the rows and totals it prints are wrong: all rows of that data set, every time/);
    expect(notes[2]).toMatch(/the value it prints is wrong: always the first row of that data set/);
  });
});

/* ---------------------------------------------------------------- JasperReports */

const jr = (body) => `<jasperReport xmlns="http://jasperreports.sourceforge.net/jasperreports" name="x" pageWidth="640" pageHeight="400" columnWidth="600" leftMargin="20" rightMargin="20" topMargin="20" bottomMargin="20">${body}</jasperReport>`;
const FIELDS = '<field name="name" class="java.lang.String"/><field name="amt" class="java.lang.Double"/><field name="lvl" class="java.lang.Integer"/><field name="day" class="org.joda.time.LocalDate"/>';
const at = (x, w = 100, a = '') => `<reportElement x="${x}" y="0" width="${w}" height="20"${a}/>`;
const tf = (pos, e, a = '', more = '') => `<textField${a}>${pos}${more}<textFieldExpression><![CDATA[${e}]]></textFieldExpression></textField>`;
const when = (cond, attrs, inner = '') => `<conditionalStyle><conditionExpression><![CDATA[${cond}]]></conditionExpression><style ${attrs}>${inner}</style></conditionalStyle>`;
const ROWS = [{ name: 'ASSETS', amt: 1.5, lvl: 1 }, { name: 'Cash', amt: 2, lvl: 2 }];
const look = (m, w) => { const i = lineOf(m, w); return [i.item.color, Number(i.item.size), under(m, w)]; };

describe('JasperReports', () => {
  it('2. an element\'s own attributes win over the conditional ones of its style, all of them; nothing is left to note', async () => {
    const style = `<style name="L" fontSize="6">${when('$F{lvl} == 1', 'hTextAlign="Left" vTextAlign="Bottom" forecolor="#FF0000" fontSize="14" isBold="true" isUnderline="true" pattern="#,##0.000" mode="Opaque" backcolor="#FFCC00"', '<box><pen lineWidth="2"/></box>')}</style>`;
    const own = tf(at(100, 200, ' style="L" mode="Transparent" forecolor="#000000"'), '$F{amt}', ' pattern="0.00"', '<box><pen lineWidth="0.5"/></box><textElement textAlignment="Right" verticalAlignment="Top"><font size="9" isBold="false" isUnderline="false"/></textElement>');
    const { m, notes, r } = await go(importJrxml, jr(`${style}${FIELDS}<detail><band height="20">${own}</band></detail>`), ROWS);
    expect(look(m, '1.50')).toEqual(['#000000', 9, null]);
    const l = lineOf(m, '1.50');
    expect(l.x + l.w).toBeCloseTo(20 + 300, 0);
    expect(notes).toEqual([]);
    expect(r.stats.approximated).toBe(0);
  });
  it('2. a style\'s own attributes win over its parent\'s conditional ones; of two conditions that hold the first wins; mode and colour are separate', async () => {
    const c1 = '$F{lvl} == 1', styles = `<style name="A">${when(c1, 'forecolor="#FF0000"')}${when('$F{lvl} >= 1', 'forecolor="#0000FF" fontSize="16" mode="Opaque"')}${when(c1, 'fontSize="7" backcolor="#FFFF00"')}</style>
      <style name="B" style="A">${when(c1, 'forecolor="#00AA00"')}</style><style name="C" style="A" forecolor="#AA00AA"/><style name="G" backcolor="#00FFFF">${when(c1, 'mode="Opaque"')}</style><style name="H" mode="Opaque" backcolor="#00FFFF">${when(c1, 'mode="Transparent"')}</style>`;
    const { m, notes } = await go(importJrxml, jr(`${styles}${FIELDS}<detail><band height="30">${['A', 'B', 'C', 'G', 'H'].map((s, i) => tf(at(i * 100, 90, ` style="${s}"`), `"${s}" + $F{lvl}`)).join('')}</band></detail>`), ROWS);
    expect(['A1', 'B1', 'C1', 'G1', 'H1'].map(w => look(m, w))).toEqual([['#ff0000', 16, '#ffff00'], ['#00aa00', 16, '#ffff00'], ['#aa00aa', 16, '#ffff00'], ['#000000', 10, '#00ffff'], ['#000000', 10, null]]);
    expect(['A2', 'B2', 'C2', 'G2', 'H2'].map(w => look(m, w))).toEqual([['#0000ff', 16, '#ffffff'], ['#0000ff', 16, '#ffffff'], ['#aa00aa', 16, '#ffffff'], ['#000000', 10, null], ['#000000', 10, '#00ffff']]);
    expect(notes).toEqual([]);
  });

  const xtab = (head, cells, width, styles = '') => jr(`${styles}${FIELDS}<summary><band height="150"><crosstab><reportElement x="0" y="0" width="400" height="120"/><rowGroup name="G" width="60"><bucket class="java.lang.String"><bucketExpression><![CDATA[$F{name}]]></bucketExpression></bucket><crosstabRowHeader><cellContents>${tf(at(0, 60), '$V{G}')}</cellContents></crosstabRowHeader></rowGroup>
    <columnGroup name="C" height="20"><bucket class="java.lang.Integer"><bucketExpression><![CDATA[${width === 120 ? '1' : '$F{lvl}'}]]></bucketExpression></bucket><crosstabColumnHeader><cellContents mode="Opaque" backcolor="#668238">${head}</cellContents></crosstabColumnHeader></columnGroup>
    <measure name="M" class="java.lang.Double" calculation="Sum"><measureExpression><![CDATA[$F{amt}]]></measureExpression></measure><crosstabCell width="${width}" height="20"><cellContents>${cells}</cellContents></crosstabCell></crosstab></band></summary>`);
  it('4. several texts in a column header: over their columns, in their colours, with no empty row above', async () => {
    const white = ' forecolor="#FFFFFF"', two = tf(at(0, 60), '$V{M}') + tf(at(60, 60), '$V{M} * 2');
    const { m, text, notes } = await go(importJrxml, xtab(tf(at(0, 60, white), '"Month"') + tf(at(60, 60, white), '"Double"'), two, 120), ROWS);
    expect(text).toBe('Month Double ASSETS 1.5 3.0 Cash 2.0 4.0');
    expect([look(m, 'Month'), look(m, 'Double')]).toEqual([['#ffffff', 10, '#668238'], ['#ffffff', 10, '#668238']]);
    expect([lineOf(m, 'Month').x, lineOf(m, 'Double').x]).toEqual([lineOf(m, '1.5').x, lineOf(m, '3.0').x]);
    expect(lineOf(m, 'Month').y).toBeLessThan(35);
    expect(notes).toEqual([]);
    const over = await go(importJrxml, xtab(tf(at(0, 120, white), '"Sales"'), two, 120), ROWS); // one text over both columns heads them both
    expect(over.text).toMatch(/^Sales /);
    expect(under(over.m, 'Sales')).toBe('#668238');
  });
  it('5. a crosstab cell its condition hides has no background of its own; the cell\'s stays', async () => {
    const style = `<style name="K">${when('$V{M} < 5', 'mode="Opaque" backcolor="#8D443D"')}</style>`;
    const hidden = `<textField><reportElement x="0" y="0" width="80" height="20" style="K"><printWhenExpression><![CDATA[$V{M} > 1.6]]></printWhenExpression></reportElement><textFieldExpression><![CDATA[$V{M}]]></textFieldExpression></textField>`;
    const { m } = await go(importJrxml, xtab(tf(at(0, 80), '$V{C}'), hidden, 80, style), ROWS);
    const page = m.pages[0], x = [lineOf(m, '1').x, lineOf(m, '2').x], y = [lineOf(m, 'ASSETS').y, lineOf(m, 'Cash').y];
    expect([fillAt(page, x[0], y[0]), fillAt(page, x[1], y[0]), fillAt(page, x[0], y[1]), fillAt(page, x[1], y[1])]).toEqual([null, null, null, '#8d443d']);
    const own = await go(importJrxml, xtab(tf(at(0, 80), '$V{C}'), hidden, 80, style).replace('height="20"><cellContents>', 'height="20"><cellContents mode="Opaque" backcolor="#EEEEEE">'), ROWS);
    expect([fillAt(own.m.pages[0], x[0], y[0]), fillAt(own.m.pages[0], x[1], y[1])]).toEqual(['#eeeeee', '#8d443d']);
  });
  it('b01. Joda\'s toString with a pattern formats the date (Y is the year)', async () => {
    const { text } = await go(importJrxml, jr(`${FIELDS}<detail><band height="20">${tf(at(0), "$F{day}.toString('dd-MM-YYYY')")}</band></detail>`), [{ day: '2024-12-30' }]);
    expect(text).toBe('30-12-2024');
    expect((await go(importJrxml, jr(`${FIELDS}<detail><band height="20">${tf(at(0), '$F{day}.toString($F{name})')}</band></detail>`), [{ day: '2024-12-30' }])).notes.join()).toMatch(/a pattern that is not a literal/);
  });
});

/* ---------------------------------------------------------------- SSRS */

const run = (v, size, more = '') => `<TextRun><Value>${v}</Value><Style><FontSize>${size}pt</FontSize>${more}</Style></TextRun>`;
const header = (paras, h) => `<Report xmlns="http://schemas.microsoft.com/sqlserver/reporting/2010/01/reportdefinition"><ReportSections><ReportSection><Body><ReportItems><Textbox Name="B"><Paragraphs><Paragraph><TextRuns>${run('body', 8)}</TextRuns></Paragraph></Paragraphs><Top>0in</Top><Left>0in</Left><Height>0.2in</Height><Width>2in</Width></Textbox></ReportItems><Height>3in</Height></Body><Width>6in</Width><Page><PageHeader><Height>0.75in</Height><PrintOnFirstPage>true</PrintOnFirstPage><PrintOnLastPage>true</PrintOnLastPage><ReportItems><Textbox Name="H"><CanGrow>true</CanGrow><Paragraphs>${paras.map(p => `<Paragraph><TextRuns>${p}</TextRuns><Style/></Paragraph>`).join('')}</Paragraphs><Top>0in</Top><Left>0in</Left><Height>${h}in</Height><Width>3.5in</Width><Style/></Textbox></ReportItems></PageHeader><PageHeight>6in</PageHeight><PageWidth>8in</PageWidth><LeftMargin>0.5in</LeftMargin><RightMargin>0.5in</RightMargin><TopMargin>0.5in</TopMargin><BottomMargin>0.5in</BottomMargin></Page></ReportSection></ReportSections></Report>`;
describe('SSRS', () => {
  it('7. page header text of two runs that wraps past its box warns, as text of one run does', async () => {
    const { text, warned } = await go(importRdl, header([run('INVOICE ', 22, '<FontWeight>Bold</FontWeight>') + run('- B2B Retailers Chicago', 22)], 0.43));
    expect(text).not.toContain('Chicago');
    expect(warned).toMatch(/H: its text needs 55pt, but a page header or footer does not grow, so it is cut at 31pt/);
    expect((await go(importRdl, header([run('INVOICE ', 12, '<FontWeight>Bold</FontWeight>') + run('- B2B', 12)], 0.43))).warned).toBe('');
  });
  it('3.4-STI. paragraphs of different runs have no space between them, so three lines fit their box; more lines make it taller', async () => {
    const line = (t) => run(`${t}: `, 8) + run('x', 8, '<Format>d</Format><Color>Red</Color>');
    const three = await go(importRdl, header([line('ID'), line('Date'), line('Time'), run('', 9)], 0.5));
    expect(three.text).toContain('Time');
    expect(three.warned).toBe('');
    const six = await go(importRdl, header(['A', 'B', 'C', 'D', 'E', 'Last'].map(line), 0.5));
    expect(six.text).toContain('Last');
    expect(six.notes.join()).toMatch(/its 6 lines do not fit in the page header/);
  });
});
