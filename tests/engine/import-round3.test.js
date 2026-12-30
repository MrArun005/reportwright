// Import bugs an independent tester found on 41 real files (JasperReports 6.21.3 beside ReportLeaf): one test or more for each.
import { describe, it, expect } from 'vitest';
import { importJrxml } from '../../src/importers/jrxml.js';
import { importBirt } from '../../src/importers/birt.js';
import { importRdl } from '../../src/importers/rdl.js';
import { validate } from '../../src/engine/schema/validate.js';
import { render } from '../../src/engine/index.js';
import { fontStore, texts } from '../helpers.js';

const go = async (imp, src, rows, opts = {}) => {
  const r = imp(src, { name: 'x' });
  expect(r.error).toBeUndefined();
  expect(validate(r.definition).errors).toEqual([]);
  const sources = Object.fromEntries(r.definition.dataSources.map(s => [s.name, rows]));
  const m = await render(r.definition, { timeZone: 'UTC', fontStore, sources, ...opts });
  return { r, m, pages: m.pages.map(p => texts(p).join(' ')), notes: r.warnings.filter(w => !/PW_DB|data source\); point/.test(w)), all: r.definition.sections.body.items };
};
const lineOf = (m, word) => { for (const p of m.pages) for (const i of p.items) if (i.t === 'text') for (const l of i.lines) if (l.text === word) return { ...l, item: i, page: p }; throw new Error(`no text "${word}"`); };
/** The fill last drawn under a text. */
const under = (m, word) => { const l = lineOf(m, word); let c = null; for (const i of l.page.items) { if (i === l.item) break; if (i.t === 'rect' && i.fill && i.fill !== 'transparent' && l.x >= i.x - 0.1 && l.x < i.x + i.w - 0.1 && l.y >= i.y && l.y <= i.y + i.h) c = i.fill; } return c; };

/* ---------------------------------------------------------------- BIRT */

const bound = (o) => `<list-property name="boundDataColumns">${Object.entries(o).map(([n, t]) => `<structure><property name="name">${n}</property><expression name="expression">dataSetRow["${n}"]</expression><property name="dataType">${t}</property></structure>`).join('')}</list-property>`;
const birt = (body, more = '') => `<report xmlns="http://www.eclipse.org/birt/2005/design" version="3.2.23"><property name="units">in</property><data-sources><oda-data-source extensionID="org.eclipse.birt.report.data.oda.jdbc" name="S"/></data-sources>
<data-sets><oda-data-set extensionID="org.eclipse.birt.report.data.oda.jdbc.JdbcSelectDataSet" name="D"><property name="dataSource">S</property><xml-property name="queryText">select * from t</xml-property></oda-data-set></data-sets>
<page-setup><simple-master-page name="M"/></page-setup><body>${body}</body>${more}</report>`;
const D = '<property name="dataSet">D</property>', col = (n) => `<data><property name="resultSetColumn">${n}</property></data>`, label = (t, more = '') => `<label>${more}<text-property name="text">${t}</text-property></label>`;
const hide = (e, f = 'all') => `<list-property name="visibility"><structure><property name="format">${f}</property><expression name="valueExpr">${e}</expression></structure></list-property>`;
const text = (html) => `<text>${D}${bound({ a: 'string', n: 'decimal', d: 'date-time' })}<property name="contentType">html</property><text-property name="content"><![CDATA[${html}]]></text-property></text>`;

describe('BIRT', () => {
  const rows = [{ item: 'A', amt: 5 }, { item: 'B', amt: 0 }];
  const table = (row) => `<table>${D}${bound({ item: 'string', amt: 'decimal' })}<column/><column/><detail>${row}</detail></table>`;
  it('1. a table row with a hide rule: hidden rows go, one of two rows shows', async () => {
    const { pages, notes } = await go(importBirt, birt(table(`<row>${hide('row["amt"] == 0')}<cell>${col('item')}</cell><cell>${col('amt')}</cell></row><row>${hide('row["amt"] != 0')}<cell>${label('ZERO')}</cell><cell>${col('item')}</cell></row>`)), rows);
    expect(pages).toEqual(['A 5 ZERO B']);
    expect(notes).toEqual([]);
  });
  it('1. a grid row with a hide rule goes and closes up; a hidden column too', async () => {
    const g = (a, b) => `<grid><column/><column>${hide('true')}</column>${[[a, 'LEFT'], [b, 'RIGHT']].map(([e, t]) => `<row>${hide(e)}<cell>${label(t)}</cell><cell>${label('HIDDEN')}</cell></row>`).join('')}</grid>`;
    const one = await go(importBirt, birt(g('true', '1 == 2')), rows), two = await go(importBirt, birt(g('1 == 2', '1 == 1')), rows);
    expect([one.pages[0], two.pages[0]]).toEqual(['RIGHT', 'LEFT']);
    expect(lineOf(one.m, 'RIGHT').y).toBeCloseTo(lineOf(two.m, 'LEFT').y, 1);
  });
  it('1. a rule for another output than PDF is named, not applied; one for PDF is applied and named', async () => {
    const { pages, notes, r } = await go(importBirt, birt(label('WEB', hide('true', 'html')) + label('PRINT', hide('true', 'pdf'))), rows);
    expect(pages[0]).toBe('WEB');
    expect(notes.join('\n')).toMatch(/hidden in BIRT's html output only[^]*PDF output only/);
    expect(r.stats.approximated).toBe(2);
  });
  it('3. a chart series with Visible false is not drawn, and is named', async () => {
    const series = (n, more) => `<SeriesDefinitions><Series type="type:LineSeries">${more}<Label><Visible>false</Visible></Label><DataDefinition><Definition>row["${n}"]</Definition></DataDefinition><SeriesIdentifier>${n}</SeriesIdentifier></Series></SeriesDefinitions>`;
    const model = `<model:ChartWithAxes xmlns:model="m" xmlns:type="t"><Type>Line Chart</Type><Block/><Axes><SeriesDefinitions><Series><DataDefinition><Definition>row["item"]</Definition></DataDefinition></Series></SeriesDefinitions><AssociatedAxes>${series('amt', '<Visible>true</Visible>')}${series('vol', '<Visible>false</Visible>')}</AssociatedAxes></Axes></model:ChartWithAxes>`;
    const { all, notes } = await go(importBirt, birt(`<extended-item extensionName="Chart" name="C">${D}<property name="height">2in</property><property name="pageBreakAfter">always</property>${bound({ item: 'string', amt: 'decimal', vol: 'decimal' })}<xml-property name="xmlRepresentation"><![CDATA[${model}]]></xml-property></extended-item>${label('NEXT')}`), rows);
    expect(all.find(i => i.type === 'chart').series.map(s => s.name)).toEqual(['amt']);
    expect(notes.join()).toMatch(/hidden in BIRT is left out: "vol"/);
    expect(all.find(i => i.type === 'chart').pageBreakAfter).toBe(true); // 11, on a chart
  });
  it('8. <VALUE-OF format>: numbers, dates, letter case; a pattern it does not have is named', async () => {
    const v = [{ a: 'Ab', n: 1234.5, d: '2024-03-05T14:05:00Z' }];
    const ok = await go(importBirt, birt(text('<VALUE-OF format="#,##0.00">row["n"]</VALUE-OF>|<VALUE-OF format="dd MMM yyyy">row["d"]</VALUE-OF>|<VALUE-OF format="&gt;">row["a"]</VALUE-OF>|<VALUE-OF format="^">row["a"]</VALUE-OF>')), v);
    expect(ok.pages[0]).toBe('1,234.50|05 Mar 2024|AB|Ab');
    expect(ok.notes).toEqual([]);
    const no = await go(importBirt, birt(text('<VALUE-OF format="(@@@)">row["a"]</VALUE-OF>')), v);
    expect(no.notes.join()).toMatch(/has the format "\(@@@\)"/);
    expect(no.r.stats.approximated).toBe(1);
  });
  it('9. an unformatted date has no time, a time no date', async () => {
    const { pages } = await go(importBirt, birt(`<table>${D}${bound({ d: 'date', t: 'date-time' })}<column/><column/><detail><row><cell>${col('d')}</cell><cell>${col('t')}</cell></row></detail></table>`), [{ d: '2024-03-05', t: '2024-03-05T14:05:00Z' }]);
    expect(pages[0].replace(/\u202f/g, ' ')).toBe('Mar 5, 2024 Mar 5, 2024 2:05 PM');
  });
  it('10. an embedded image of an old design (a name, no source)', async () => {
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const { m } = await go(importBirt, birt('<image><property name="imageName">logo.png</property><property name="height">0.5in</property><property name="width">0.5in</property></image>', `<list-property name="images"><structure><property name="name">logo.png</property><property name="type">image/png</property><property name="data">${png}</property></structure></list-property>`), rows);
    expect(m.pages[0].items.filter(i => i.t === 'image')).toHaveLength(1);
  });
  it('11. pageBreakAfter and pageBreakBefore on an item; inside a grid it is named', async () => {
    const { pages } = await go(importBirt, birt(label('ONE', '<property name="pageBreakAfter">always</property>') + label('TWO') + label('THREE', '<property name="pageBreakBefore">always</property>')), rows);
    expect(pages).toEqual(['ONE', 'TWO', 'THREE']);
    const { notes } = await go(importBirt, birt(`<grid><column/><row><cell>${label('IN', '<property name="pageBreakBefore">always</property>')}</cell></row></grid>`), rows);
    expect(notes.join()).toMatch(/starts a new page before it in BIRT/);
  });
  it('12. replace(/\\n/g, "<br>") in an HTML value keeps its lines', async () => {
    const { m } = await go(importBirt, birt(text('<VALUE-OF format="HTML">row["a"].replace(/\\n/g, "<br>")</VALUE-OF>')), [{ a: 'Client SA\nRue 1\nLyon' }]);
    expect(lineOf(m, 'Rue 1').y).toBeGreaterThan(lineOf(m, 'Client SA').y + 5);
    expect(lineOf(m, 'Lyon').y).toBeGreaterThan(lineOf(m, 'Rue 1').y + 5);
  });
});

/* ---------------------------------------------------------------- JasperReports */

const jr = (body, more = '') => `<jasperReport xmlns="http://jasperreports.sourceforge.net/jasperreports" name="x" pageWidth="400" pageHeight="300" columnWidth="360" leftMargin="20" rightMargin="20" topMargin="20" bottomMargin="20"${more}>${body}</jasperReport>`;
const FIELDS = '<field name="name" class="java.lang.String"/><field name="amt" class="java.lang.Double"/><field name="lvl" class="java.lang.Integer"/><field name="day" class="java.util.Date"/>';
const at = (x, y, w = 100, h = 20, a = '') => `<reportElement x="${x}" y="${y}" width="${w}" height="${h}"${a}/>`;
const tf = (pos, e, a = '') => `<textField${a}>${pos}<textFieldExpression><![CDATA[${e}]]></textFieldExpression></textField>`;
const st = (pos, t) => `<staticText>${pos}<text><![CDATA[${t}]]></text></staticText>`;
const ROWS = [{ name: 'ASSETS', amt: 1.5, lvl: 0, day: '2024-03-05T00:00:00Z' }, { name: 'Cash', amt: 2, lvl: 1, day: '2024-03-06T14:05:00Z' }];

describe('JasperReports', () => {
  it('2. a subreport prints its page and column headers and footers, totals included, once around its rows', async () => {
    const child = (title) => importJrxml(jr(`${FIELDS}<variable name="tot" class="java.lang.Double" calculation="Sum"><variableExpression><![CDATA[$F{amt}]]></variableExpression></variable>${title}
      <columnHeader><band height="20">${st(at(0, 0), 'ITEM')}</band></columnHeader><detail><band height="20">${tf(at(0, 0), '$F{name}')}</band></detail><columnFooter><band height="20">${tf(at(0, 0), '$V{tot}')}</band></columnFooter>`), { name: 'lines' }).definition;
    for (const [title, want] of [['', 'ITEM ASSETS Cash 3.5 AFTER'], [`<title><band height="20">${st(at(0, 0), 'TITLE')}</band></title>`, 'TITLE ITEM ASSETS Cash 3.5 AFTER']]) {
      const def = child(title);
      def.dataSources[0].data = ROWS;
      delete def.dataSources[0].url;
      const { pages } = await go(importJrxml, jr(`<field name="a" class="java.lang.String"/><title><band height="80"><subreport>${at(0, 0, 360, 60)}<subreportExpression><![CDATA["lines.jasper"]]></subreportExpression></subreport>${st(at(0, 60), 'AFTER')}</band></title>`), [{ a: 1 }],
        { sources: { JasperDataSource: ROWS }, loadReport: async (id) => { expect(id).toBe('lines'); return def; } });
      expect(pages).toEqual([want]);
    }
  });

  const xtab = ({ cell = tf(at(0, 0, 50), '$V{M}'), look = '', styles = '', head = tf(at(0, 0, 50), '$V{C}'), cls = 'Double', calc = 'Sum' } = {}) => jr(`${styles}${FIELDS}<summary><band height="150"><crosstab>${at(0, 0, 300, 120)}
    <rowGroup name="G" width="60" totalPosition="End"><bucket class="java.lang.String"><bucketExpression><![CDATA[$F{name}]]></bucketExpression></bucket><crosstabRowHeader><cellContents${look}>${tf(at(0, 0, 60), '$V{G}')}</cellContents></crosstabRowHeader><crosstabTotalRowHeader><cellContents>${st(at(0, 0, 60), 'TOTAL')}</cellContents></crosstabTotalRowHeader></rowGroup>
    <columnGroup name="C" height="20"><bucket class="java.lang.Integer"><bucketExpression><![CDATA[$F{lvl}]]></bucketExpression></bucket><crosstabColumnHeader><cellContents backcolor="#FFCC00" mode="Opaque">${head}</cellContents></crosstabColumnHeader></columnGroup>
    <measure name="M" class="java.lang.${cls}" calculation="${calc}"><measureExpression><![CDATA[$F{amt}]]></measureExpression></measure>
    <crosstabCell width="50" height="20"><cellContents>${cell}</cellContents></crosstabCell><crosstabCell width="50" height="20" rowTotalGroup="G"><cellContents backcolor="#CCFFCC" mode="Opaque">${tf(at(0, 0, 50), '$V{M}')}</cellContents></crosstabCell></crosstab></band></summary>`);
  it('5. crosstab colours, of the cell or of its style, stay on their own cells', async () => {
    for (const o of [{ look: ' backcolor="#C0D0E0" mode="Opaque"' }, { look: ' style="CH"', styles: '<style name="CH" mode="Opaque" backcolor="#C0D0E0"/>' }]) {
      const { m, notes } = await go(importJrxml, xtab(o), ROWS);
      expect([under(m, 'ASSETS'), under(m, 'Cash'), under(m, '0'), under(m, '1.5'), under(m, 'TOTAL')]).toEqual(['#c0d0e0', '#c0d0e0', '#ffcc00', null, null]);
      expect(under({ pages: m.pages.map(p => ({ items: p.items.filter(i => i.t !== 'text' || i.lines[0].y > lineOf(m, 'TOTAL').y - 1) })) }, '1.5')).toBe('#ccffcc');
      expect(notes).toEqual([]);
    }
    const plain = await go(importJrxml, xtab({ look: ' backcolor="#C0D0E0"' }), ROWS); // no mode: not painted
    expect(under(plain.m, 'ASSETS')).toBe(null);
  });
  it('6. an empty sum is 0 in its pattern; an average is null', async () => {
    const cell = tf(at(0, 0, 50), '$V{M}', ' pattern="0.00"');
    expect((await go(importJrxml, xtab({ cell }), ROWS)).pages[0]).toBe('0 1 ASSETS 1.50 0.00 Cash 0.00 2.00 TOTAL 1.5 2.0');
    expect((await go(importJrxml, xtab({ cell, calc: 'Average' }), ROWS)).pages[0]).toBe('0 1 ASSETS 1.50 null Cash null 2.00 TOTAL 1.5 2.0');
  });
  it('6. a value its condition hides is blank, not "null", and nothing is lost to note', async () => {
    const cell = `<textField><reportElement x="0" y="0" width="50" height="20"><printWhenExpression><![CDATA[$V{M} > 1.6]]></printWhenExpression></reportElement><textFieldExpression><![CDATA[$V{M}]]></textFieldExpression></textField>`;
    const { pages, notes, r } = await go(importJrxml, xtab({ cell, head: st(at(0, 0, 50), 'Month') }), ROWS);
    expect(pages[0].replace(/ +/g, ' ')).toBe('Month Month ASSETS Cash 2.0 TOTAL 1.5 2.0');
    expect(notes).toEqual([]);
    expect(r.stats.approximated).toBe(0);
  });
  it('9. an unformatted date prints as the short date and time; numbers stand at the left', async () => {
    const { m, pages } = await go(importJrxml, jr(`${FIELDS}<detail><band height="20">${tf(at(0, 0), '$F{amt}')}${tf(at(200, 0), '$F{day}')}</band></detail>`), ROWS);
    expect(pages[0].replace(/\u202f/g, ' ')).toBe('1.5 3/5/24, 12:00 AM 2.0 3/6/24, 2:05 PM');
    expect(lineOf(m, '1.5').x).toBeLessThan(25);
  });
  it('13. overlapping shapes keep the order of the file, one above its band included', async () => {
    const box = (x, y, c) => `<rectangle>${at(x, y, 200, 60, ` mode="Opaque" backcolor="${c}"`)}</rectangle>`;
    for (const y of [1, -1]) {
      const { m } = await go(importJrxml, jr(`<title><band height="100">${box(14, 4, '#006699')}${box(3, y, '#ABB9FF')}${st(at(20, 10), 'SLOGAN')}</band></title>`), []);
      expect(m.pages[0].items.filter(i => i.t === 'rect').map(i => i.fill)).toEqual(['#006699', '#abb9ff']);
      expect(m.pages[0].items.find(i => i.fill === '#abb9ff').y).toBeCloseTo(20 + y, 1);
      expect(under(m, 'SLOGAN')).toBe('#abb9ff');
    }
  });
  it('13. items that do not overlap wrongly stay as they are', async () => {
    const { all } = await go(importJrxml, jr(`<title><band height="100"><rectangle>${at(0, 0, 200, 60)}</rectangle>${st(at(20, 10), 'A')}${st(at(20, 30), 'B')}</band></title>`), []);
    expect(all.map(i => i.type)).toEqual(['shape', 'textbox', 'textbox']);
  });
  it('14. a conditional style changes size and underline; what it cannot change is named', async () => {
    const style = (more) => `<style name="L" fontSize="6"><conditionalStyle><conditionExpression><![CDATA[$F{lvl} == 0]]></conditionExpression><style fontSize="14" isBold="true" isUnderline="true"${more}/></conditionalStyle></style>`;
    const src = (more) => jr(`${style(more)}${FIELDS}<detail><band height="20">${tf(at(0, 0, 100, 20, ' style="L"'), '$F{name}')}</band></detail>`);
    const { m, notes } = await go(importJrxml, src(''), ROWS);
    expect([Number(lineOf(m, 'ASSETS').item.size), Number(lineOf(m, 'Cash').item.size)]).toEqual([14, 6]);
    expect(m.pages[0].items.filter(i => i.t === 'line')).toHaveLength(1);
    expect(notes).toEqual([]);
    expect((await go(importJrxml, src(' fontName="Serif"'), ROWS)).notes.join()).toMatch(/conditional style also changes the font/);
  });
  it('14. pie labels as designed (the names by default); a legend at the side is named', async () => {
    const pie = (plot, legend = '') => jr(`${FIELDS}<summary><band height="200"><pieChart><chart>${at(0, 0, 300, 200)}<chartTitle/><chartSubtitle/><chartLegend${legend}/></chart><pieDataset><keyExpression><![CDATA[$F{name}]]></keyExpression><valueExpression><![CDATA[$F{amt}]]></valueExpression></pieDataset><piePlot${plot}><plot/></piePlot></pieChart></band></summary>`);
    const a = await go(importJrxml, pie(' labelFormat="{1} ({2})"', ' position="Right"'), ROWS);
    expect(a.pages[0]).toContain('1.5 (43%)');
    expect(a.notes).toEqual(['Chart1: its legend is at the right in JasperReports; here it is under the chart.']);
    const b = await go(importJrxml, pie(''), ROWS);
    expect(b.pages[0]).not.toContain('%');
    expect(b.pages[0].match(/Cash/g)).toHaveLength(2); // a label and the legend
  });
  it('15. subreports named by an expression: the file named in it, else an id for each expression', () => {
    const src = ['$P{DIR} + "head.jasper"', '$P{A}', '$F{kind} + ".jasper"', '$F{kind} == null ? "a.jasper" : "b.jasper"', '$P{A}', '$P{a}', 'getClass().getResourceAsStream("reports/user_stats.jasper")', 'Util.find(1)', 'Util.find(2)'];
    const r = importJrxml(jr(`<field name="kind" class="java.lang.String"/><title><band height="280">${src.map((e, k) => `<subreport>${at(0, k * 30)}<subreportExpression><![CDATA[${e}]]></subreportExpression></subreport>`).join('')}</band></title>`), { name: 'x' });
    const ids = r.definition.sections.body.items.map(i => i.report);
    expect(ids).toEqual(['head', 'a', 'kind', 'kind-2', 'a', 'a-2', 'user-stats', 'subreport', 'subreport-2']);
    expect(r.warnings.filter(w => /chosen at run time/.test(w))).toHaveLength(7);
  });
  it('16. the last page footer prints on the last page, in place of the page footer', async () => {
    const body = (last) => jr(`${FIELDS}<variable name="T" class="java.lang.Double" calculation="Sum"><variableExpression><![CDATA[$F{amt}]]></variableExpression></variable><detail><band height="100">${tf(at(0, 0, 100, 100), '$F{name}')}</band></detail>
      <pageFooter><band height="20">${st(at(0, 0), 'PAGE')}</band></pageFooter><lastPageFooter><band height="${last}">${tf(at(0, 0), '"LAST " + $V{T}')}</band></lastPageFooter>`);
    const three = [...ROWS, { name: 'End', amt: 1 }];
    const { pages, notes } = await go(importJrxml, body(20), three);
    expect(pages).toEqual(['ASSETS Cash PAGE', 'End LAST 4.5']);
    expect(notes).toEqual([]);
    expect((await go(importJrxml, body(40), three)).notes.join()).toMatch(/20 points higher than the page footer/);
  });
});

/* ---------------------------------------------------------------- SSRS */

const box = (n, v, style = '', run = '') => `<Textbox Name="${n}"><CanGrow>true</CanGrow><Paragraphs><Paragraph><TextRuns>${run || `<TextRun><Value>${v}</Value><Style>${style.replace(/<BackgroundColor>.*?<\/BackgroundColor>/, '')}</Style></TextRun>`}</TextRuns><Style/></Paragraph></Paragraphs>`;
const boxEnd = (style = '') => `<Style>${/<BackgroundColor>.*?<\/BackgroundColor>/.exec(style)?.[0] || ''}</Style></Textbox>`;
const tb = (n, v, style = '') => box(n, v, style) + boxEnd(style);
const placed = (n, v, l, t, run) => `${box(n, v, '', run)}<Top>${t}in</Top><Left>${l}in</Left><Height>0.25in</Height><Width>2in</Width><Style/></Textbox>`;
const rdl = (items) => `<Report xmlns="http://schemas.microsoft.com/sqlserver/reporting/2010/01/reportdefinition" xmlns:rd="http://schemas.microsoft.com/SQLServer/reporting/reportdesigner"><DataSources><DataSource Name="S"><ConnectionProperties><DataProvider>SQL</DataProvider><ConnectString>x</ConnectString></ConnectionProperties></DataSource></DataSources>
<DataSets><DataSet Name="D"><Query><DataSourceName>S</DataSourceName><CommandText>select 1</CommandText></Query><Fields>${['p', 's', 'q'].map(f => `<Field Name="${f}"><DataField>${f}</DataField><rd:TypeName>System.${f === 's' ? 'String' : 'Int32'}</rd:TypeName></Field>`).join('')}</Fields></DataSet></DataSets>
<ReportSections><ReportSection><Body><ReportItems>${items}</ReportItems><Height>3in</Height><Style/></Body><Width>6in</Width><Page><PageHeight>6in</PageHeight><PageWidth>8in</PageWidth><LeftMargin>0.5in</LeftMargin><RightMargin>0.5in</RightMargin><TopMargin>0.5in</TopMargin><BottomMargin>0.5in</BottomMargin><Style/></Page></ReportSection></ReportSections></Report>`;
const matrix = (v, rowStyle = '', colStyle = '') => {
  const member = (n, f, size, style) => `<TablixMember><Group Name="${n}"><GroupExpressions><GroupExpression>=Fields!${f}.Value</GroupExpression></GroupExpressions></Group><SortExpressions><SortExpression><Value>=Fields!${f}.Value</Value></SortExpression></SortExpressions><TablixHeader><Size>${size}</Size><CellContents>${tb(`${n}h`, `=Fields!${f}.Value`, style)}</CellContents></TablixHeader></TablixMember>`;
  return `<Tablix Name="M"><TablixCorner><TablixCornerRows><TablixCornerRow><TablixCornerCell><CellContents>${tb('Mc', 'CORNER')}</CellContents></TablixCornerCell></TablixCornerRow></TablixCornerRows></TablixCorner><TablixBody><TablixColumns><TablixColumn><Width>1in</Width></TablixColumn></TablixColumns><TablixRows><TablixRow><Height>0.25in</Height><TablixCells><TablixCell><CellContents>${tb('Mv', v)}</CellContents></TablixCell></TablixCells></TablixRow></TablixRows></TablixBody>
  <TablixColumnHierarchy><TablixMembers>${member('MC', 'p', '0.25in', colStyle)}</TablixMembers></TablixColumnHierarchy><TablixRowHierarchy><TablixMembers>${member('MR', 's', '1in', rowStyle)}</TablixMembers></TablixRowHierarchy><DataSetName>D</DataSetName><Top>0in</Top><Left>0in</Left><Height>0.5in</Height><Width>2in</Width><Style/></Tablix>`;
};
const M = [{ p: 1, s: 'Ahmed', q: 10 }, { p: 2, s: 'Mona', q: 5 }, { p: 3, s: 'Omar', q: 9 }];

describe('SSRS', () => {
  it('4. an item below and beside a matrix moves down when the matrix grows over it', async () => {
    const { m } = await go(importRdl, rdl(matrix('=Sum(Fields!q.Value)') + placed('L', 'LEFT', 0, 0.6) + placed('R', 'RIGHT', 3, 0.6)), M);
    expect(lineOf(m, 'RIGHT').y).toBeCloseTo(lineOf(m, 'LEFT').y, 1);
    expect(lineOf(m, 'RIGHT').y).toBeGreaterThan(lineOf(m, 'Omar').y);
  });
  it('7. an empty cell shows what its expression gives for no rows', async () => {
    const zero = await go(importRdl, rdl(matrix('=IIF(IsNothing(Sum(Fields!q.Value)),0,Sum(Fields!q.Value))')), M);
    expect(zero.pages[0]).toBe('CORNER 1 2 3 Ahmed 10 0 0 Mona 0 5 0 Omar 0 0 9');
    const blank = await go(importRdl, rdl(matrix('=Sum(Fields!q.Value)')), M);
    expect(blank.pages[0]).toBe('CORNER 1 2 3 Ahmed 10 Mona 5 Omar 9');
  });
  it('14. row and column headers of a matrix have their own styles, the corner its own', async () => {
    const { m } = await go(importRdl, rdl(matrix('=Sum(Fields!q.Value)', '<Color>White</Color><FontWeight>Bold</FontWeight><BackgroundColor>SteelBlue</BackgroundColor>', '<BackgroundColor>Orange</BackgroundColor>')), M);
    expect([under(m, 'Ahmed'), under(m, '1'), under(m, 'CORNER'), under(m, '10')]).toEqual(['#4682b4', '#ffa500', null, null]);
    expect([lineOf(m, 'Ahmed').item.color, lineOf(m, '10').item.color]).toEqual(['#ffffff', expect.not.stringMatching(/^#ffffff$/)]);
  });
  it('14. an underlined text run is underlined, a struck one struck', async () => {
    const run = (t, d) => `<TextRun><Value>${t}</Value><Style><TextDecoration>${d}</TextDecoration></Style></TextRun>`;
    const { all } = await go(importRdl, rdl(placed('T', '', 0, 0, `<TextRun><Value>Big </Value><Style><FontSize>14pt</FontSize></Style></TextRun>${run('link', 'Underline')}${run('gone', 'LineThrough')}`)), M);
    expect(all[0].value).toMatch(/text-decoration:underline">link.*text-decoration:line-through">gone/);
  });
});
