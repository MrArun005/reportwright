// What a report hides stays hidden: Visibility on tablix rows, columns, groups, matrix values and list rows (.rdl, .rdlx-json).
import { describe, it, expect } from 'vitest';
import { importRdl } from '../../src/importers/rdl.js';
import { importRdlx, translateExpression } from '../../src/importers/rdlx.js';
import { validate } from '../../src/engine/schema/validate.js';
import { render } from '../../src/engine/index.js';
import { fontStore, texts } from '../helpers.js';

const V = (e, toggle) => `<Visibility><Hidden>${e}</Hidden>${toggle ? `<ToggleItem>${toggle}</ToggleItem>` : ''}</Visibility>`;
const M = '<TablixMember/>', m = (x) => `<TablixMember>${x}</TablixMember>`, kids = (...x) => `<TablixMembers>${x.join('')}</TablixMembers>`;
const D = '<Group Name="D"/>', G = (name, by) => `<Group Name="${name}"><GroupExpressions><GroupExpression>=Fields!${by}.Value</GroupExpression></GroupExpressions></Group>`;
const box = (n, v, more = '') => `<Textbox Name="${n}"><Paragraphs><Paragraph><TextRuns><TextRun><Value>${v}</Value><Style/></TextRun></TextRuns></Paragraph></Paragraphs>${more}<Style/></Textbox>`;
const cell = (n, v, span) => `<TablixCell><CellContents>${v.startsWith('<') ? v : box(n, v)}${span ? `<ColSpan>${span}</ColSpan>` : ''}</CellContents></TablixCell>`;
const head = (v) => `<TablixHeader><Size>1in</Size><CellContents>${box(`h_${v.replace(/\W/g, '')}`, v)}</CellContents></TablixHeader>`;
const tablix = (rows, cm, rm) => `<Tablix Name="T"><TablixBody><TablixColumns>${rows[0].map(() => '<TablixColumn><Width>1in</Width></TablixColumn>').join('')}</TablixColumns><TablixRows>${
  rows.map((r, i) => `<TablixRow><Height>0.2in</Height><TablixCells>${r.map((v, k) => cell(`c${i}${k}`, v)).join('')}</TablixCells></TablixRow>`).join('')}</TablixRows></TablixBody>
  <TablixColumnHierarchy>${kids(...cm)}</TablixColumnHierarchy><TablixRowHierarchy>${kids(...rm)}</TablixRowHierarchy><DataSetName>DS</DataSetName><Style/></Tablix>`;
const rdl = (body) => `<Report xmlns="http://schemas.microsoft.com/sqlserver/reporting/2010/01/reportdefinition"><DataSources><DataSource Name="DB"><ConnectionProperties><DataProvider>SQL</DataProvider><ConnectString>x</ConnectString></ConnectionProperties></DataSource></DataSources>
  <DataSets><DataSet Name="DS"><Query><DataSourceName>DB</DataSourceName><CommandText>q</CommandText></Query><Fields>${['N', 'K', 'S', 'C'].map(f => `<Field Name="${f}"><DataField>${f}</DataField></Field>`).join('')}</Fields></DataSet></DataSets>
  <ReportParameters><ReportParameter Name="brief"><DataType>Boolean</DataType><DefaultValue><Values><Value>true</Value></Values></DefaultValue></ReportParameter></ReportParameters>
  <ReportSections><ReportSection><Body><ReportItems>${body}</ReportItems><Height>3in</Height></Body><Width>6in</Width><Page/></ReportSection></ReportSections></Report>`;
const ROWS = [{ N: 1, K: 'a', S: 'x', C: 'c1' }, { N: 2, K: 'a', S: 'y', C: 'c2' }, { N: 3, K: 'b', S: 'x', C: 'c1' }];
const run = async (r, parameters) => {
  expect(validate(r.definition).errors).toEqual([]);
  const model = await render(r.definition, { fontStore, parameters, sources: { DB: ROWS } });
  return texts(model.pages[0]).join(' ');
};
const show = async (body, parameters) => { const r = importRdl(rdl(body)); return { ...r, notes: r.warnings.filter(w => !/PW_DB/.test(w)), text: await run(r, parameters) }; };
const N = '=Fields!N.Value';

describe('hidden rows and columns (.rdl)', () => {
  const cases = {
    'a column, for good': [[['A', 'secret'], [N, 'hush']], [M, m(V('true'))], [M, m(D)], 'A 1 2 3'],
    'a column, by an expression': [[['A', 'secret'], [N, 'hush']], [M, m(V('=Parameters!brief.Value'))], [M, m(D)], 'A 1 2 3'],
    'a column under a hidden member': [[['A', 'secret'], [N, 'hush']], [M, m(V('true') + kids(M))], [M, m(D)], 'A 1 2 3'],
    'a header row': [[['Head'], [N]], [M], [m(V('true')), m(D)], '1 2 3'],
    'the detail rows, per record': [[['Head'], [N]], [M], [M, m(D + V('=Fields!N.Value=1'))], 'Head 2 3'],
    'the detail rows, for good (a summary)': [[['Head'], [N]], [M], [M, m(D + V('true'))], 'Head'],
    'a second detail row': [[[N], ['note']], [M], [m(D + kids(M, m(V('=Fields!N.Value&lt;3'))))], '1 2 3 note'],
    'a group footer': [[['gh'], [N], ['foot']], [M], [m(G('G', 'K') + kids(M, m(D), m(V('=Fields!K.Value="a"'))))], 'gh 1 2 gh 3 foot'],
    'the total row': [[[N], ['total']], [M], [m(D), m(V('=1=1'))], '1 2 3'],
    'a whole group': [[['gh'], [N]], [M], [m(G('G', 'K') + V('=Fields!K.Value="a"') + kids(M, m(D)))], 'gh 3'],
    // the condition is the group's: its first row (S = x) and its own row count, also in the rows under it
    'a whole group, by its first row': [[['gh'], [N]], [M], [m(G('G', 'K') + V('=Fields!S.Value="x" And CountRows()=2') + kids(M, m(D)))], 'gh 3'],
  };
  for (const [what, [rows, cm, rm, want]] of Object.entries(cases)) {
    it(what, async () => {
      const r = await show(tablix(rows, cm, rm));
      expect(r.text).toBe(want);
      expect(r.notes).toEqual([]);
    });
  }
  it('the other columns close up, and a cell that spans a hidden column covers one less', async () => {
    const r = importRdl(rdl(tablix([['A', 'secret', 'B'], [N, 'hush', '=Fields!K.Value']], [M, m(V('=Parameters!brief.Value')), M], [M, m(D)])));
    r.definition.sections.body.items[0].header.unshift({ height: 14, cells: [{ value: 'wide', colSpan: 2 }, null, { value: 'end' }] });
    const pg = (await render(r.definition, { fontStore, sources: { DB: ROWS } })).pages[0].items.filter(i => i.t === 'text');
    const x = (t) => pg.find(i => i.lines[0].text === t).lines[0].x;
    expect(x('B') - x('A')).toBeCloseTo(72, 0);
    expect(x('end')).toBeCloseTo(x('B'), 0);
    const shown = (await render(r.definition, { fontStore, sources: { DB: ROWS }, parameters: { brief: false } })).pages[0].items.filter(i => i.t === 'text').map(i => i.lines[0].text);
    expect(shown).toContain('secret');
  });
  it('the header of a group whose detail rows are hidden prints on its total row', async () => {
    const r = await show(tablix([[N], ['=Sum(Fields!N.Value)']], [M], [m(G('G', 'K') + head('=Fields!K.Value') + kids(m(D + V('true')), M))]));
    expect(r.text).toBe('a 3 b 3');
  });
  it('drill-down stays drill-down: the rows a click shows are collapsed, not lost', async () => {
    const r = await show(tablix([['gh'], [N]], [M], [m(G('G', 'K') + kids(M, m(D + V('true', 'c00'))))]));
    expect(r.definition.sections.body.items[0].groups[0]).toMatchObject({ collapsible: true, initiallyCollapsed: true });
    expect(r.definition.sections.body.items[0].detail[0].hidden).toBeUndefined();
    expect(r.text).toBe('▶ gh ▶ gh');
  });
  it('says so, by name, when it cannot hide something', async () => {
    const r = await show(tablix([['A', 'Pay'], [N, 'hush']], [M, m(V('=User!UserID &lt;&gt; "boss"'))], [M, m(D)]));
    expect(r.text).toContain('hush');
    expect(r.notes.join('\n')).toMatch(/T: the condition that hides column 2 \("Pay"\) could not be converted, so it is always shown/);
    const t = await show(tablix([['A', 'More'], [N, 'x']], [M, m(V('true', 'c00'))], [M, m(D)]));
    expect(t.notes.join('\n')).toMatch(/column 2 \("More"\) is hidden until a click on "c00" in SSRS/);
  });
  it('a hidden rectangle around a cell\'s text hides the text', async () => {
    const rect = `<Rectangle Name="R"><ReportItems>${box('inner', 'hush')}</ReportItems>${V('=Fields!N.Value=2')}<Style/></Rectangle>`;
    expect((await show(tablix([[N, rect]], [M, M], [m(D)]))).text).toBe('1 hush 2 3 hush');
  });
  it('rows of a list and of a stack of rectangles', async () => {
    const rect = (v, vis = '') => `<Rectangle Name="R_${v.replace(/\W/g, '')}"><ReportItems>${box(`b_${v.replace(/\W/g, '')}`, v, '<Height>0.2in</Height><Width>1in</Width>')}</ReportItems>${vis}<Style/></Rectangle>`;
    expect((await show(tablix([[rect(N)]], [M], [m(D + V('=Fields!N.Value=2'))]))).text).toBe('1 3');
    expect((await show(tablix([[rect(N, V('=Fields!N.Value=2'))]], [M], [m(D)]))).text).toBe('1 3');
    expect((await show(tablix([[rect('top')], [rect(N)], [rect('foot')]], [M], [m(V('true')), m(D + V('=Fields!N.Value=2')), m(V('=1=1'))]))).text).toBe('1 3');
  });
});

describe('hidden parts of a matrix (.rdl)', () => {
  const matrix = (rm, cm, rows) => tablix(rows, cm, rm);
  const sum = '=Sum(Fields!N.Value)', cnt = '=Max(Fields!N.Value)*100';
  const col = (a, b) => m(G('C', 'C') + head('=Fields!C.Value') + kids(m(a + head('Sum')), m(b + head('Pay'))));
  it('a value column hidden for good goes; one hidden by a condition is blank, and said', async () => {
    const gone = await show(matrix([m(G('K', 'K') + head('=Fields!K.Value'))], [col('', V('true'))], [[sum, cnt]]));
    expect(gone.text).not.toMatch(/Pay|300/);
    const blank = await show(matrix([m(G('K', 'K') + head('=Fields!K.Value'))], [col('', V('=Parameters!brief.Value'))], [[sum, cnt]]));
    expect(blank.text).not.toMatch(/300/);
    expect(blank.notes.join()).toMatch(/the value "Pay" is hidden by a condition: its cells are blank/);
  });
  it('a hidden inner group leaves the totals beside it; a hidden outer group is filtered out', async () => {
    const inner = (vis) => m(G('K', 'K') + head('=Fields!K.Value') + kids(m(G('S', 'S') + vis + head('=Fields!S.Value')), m(head('All'))));
    const cols = [m(G('C', 'C') + head('=Fields!C.Value'))];
    const r = await show(matrix([inner(V('true'))], cols, [[sum], [sum]]));
    expect(r.definition.sections.body.items[0].rowGroups).toHaveLength(1);
    expect(r.text).not.toMatch(/\bx\b|\by\b/);
    const f = await show(matrix([m(G('K', 'K') + V('=Fields!K.Value="a"') + head('=Fields!K.Value'))], cols, [[sum]]));
    expect(f.text).toMatch(/\bb\b/);
    expect(f.text).not.toMatch(/\ba\b/);
    expect(f.notes.join()).toMatch(/the group "K" is hidden by a condition/);
  });
});

describe('hidden rows and columns (.rdlx-json tables)', () => {
  it('columns, rows, groups and details, also when the table becomes bands', async () => {
    const tb = (v, x = {}) => ({ Item: { Type: 'textbox', Name: `t${v}`, Value: v, ...x } });
    const def = (extra) => ({ DataSources: [{ Name: 'DB', ConnectionProperties: { DataProvider: 'JSON', ConnectString: `jsondata=${JSON.stringify(ROWS)}` } }],
      DataSets: [{ Name: 'DS', Query: { DataSourceName: 'DB', CommandText: '$[*]' }, Fields: ['N', 'K'].map(f => ({ Name: f, DataField: f })) }],
      Body: { ReportItems: [{ Type: 'table', Name: 'T', DataSetName: 'DS', TableColumns: [{ Width: '1in' }, { Width: '1in', Visibility: { Hidden: '=1=1' } }],
        Header: { TableRows: [{ Height: '0.2in', TableCells: [tb('A'), tb('secret')] }, { Height: '0.2in', Visibility: { Hidden: 'true' }, TableCells: [tb('gone'), tb('gone2')] }] },
        TableGroups: [{ Group: { Name: 'G', GroupExpressions: ['=Fields!K.Value'] }, Visibility: { Hidden: '=Fields!K.Value = "b"' }, Header: { TableRows: [{ Height: '0.2in', TableCells: [tb('=Fields!K.Value'), extra] }] } }],
        Details: { TableRows: [{ Height: '0.2in', Visibility: { Hidden: '=Fields!N.Value = 1' }, TableCells: [tb('=Fields!N.Value'), tb('hush')] }] } }] } });
    for (const extra of [tb('x'), { Item: { Type: 'barcode', Name: 'bc', Value: '1', Symbology: 'Code_128_A' } }]) {
      const r = importRdlx(def(extra));
      expect(await run(r)).toBe('A a 2');
    }
  });
});

it('a chart series hidden by an expression is drawn, and named in the notes', () => {
  const chart = (hidden) => importRdl(`<Report xmlns="http://schemas.microsoft.com/sqlserver/reporting/2016/01/reportdefinition"><DataSets><DataSet Name="DS"><Query><DataSourceName>DB</DataSourceName><CommandText>x</CommandText></Query><Fields><Field Name="c"><DataField>c</DataField></Field><Field Name="v"><DataField>v</DataField></Field></Fields></DataSet></DataSets><ReportSections><ReportSection><Body><ReportItems><Chart Name="Ch"><ChartCategoryHierarchy><ChartMembers><ChartMember><Group Name="G"><GroupExpressions><GroupExpression>=Fields!c.Value</GroupExpression></GroupExpressions></Group><Label>=Fields!c.Value</Label></ChartMember></ChartMembers></ChartCategoryHierarchy><ChartSeriesHierarchy><ChartMembers><ChartMember><Label>V</Label></ChartMember></ChartMembers></ChartSeriesHierarchy><ChartData><ChartSeriesCollection><ChartSeries Name="Sales"><Hidden>${hidden}</Hidden><ChartDataPoints><ChartDataPoint><ChartDataPointValues><Y>=Sum(Fields!v.Value)</Y></ChartDataPointValues></ChartDataPoint></ChartDataPoints><Type>Column</Type></ChartSeries></ChartSeriesCollection></ChartData><DataSetName>DS</DataSetName><Height>2in</Height><Width>3in</Width></Chart></ReportItems><Height>3in</Height></Body><Width>6in</Width><Page/></ReportSection></ReportSections></Report>`).warnings.join('\n');
  expect(chart('=Parameters!Hide.Value')).toMatch(/its series "Sales" is hidden by an expression in SSRS; ReportLeaf always draws it/);
  expect(chart('false')).not.toMatch(/hidden by an expression/);
});

it('a hidden row of a stack of rectangles gives its space back', async () => {
  const row = (t) => `<TablixRow><Height>40pt</Height><TablixCells><TablixCell><CellContents><Rectangle Name="R${t}"><ReportItems><Textbox Name="${t}"><Paragraphs><Paragraph><TextRuns><TextRun><Value>${t}</Value></TextRun></TextRuns></Paragraph></Paragraphs><Top>0pt</Top><Left>0pt</Left><Height>15pt</Height><Width>100pt</Width></Textbox></ReportItems></Rectangle></CellContents></TablixCell></TablixCells></TablixRow>`;
  const m = (h) => `<TablixMember>${h ? `<Visibility><Hidden>=Fields!v.Value = ${h}</Hidden></Visibility>` : ''}</TablixMember>`;
  const src = `<Report xmlns="http://schemas.microsoft.com/sqlserver/reporting/2016/01/reportdefinition"><DataSources><DataSource Name="DB"><ConnectionProperties><DataProvider>SQL</DataProvider><ConnectString>x</ConnectString></ConnectionProperties></DataSource></DataSources><DataSets><DataSet Name="DS"><Query><DataSourceName>DB</DataSourceName><CommandText>x</CommandText></Query><Fields><Field Name="v"><DataField>v</DataField></Field></Fields></DataSet></DataSets><ReportSections><ReportSection><Body><ReportItems><Tablix Name="Tb"><DataSetName>DS</DataSetName><TablixBody><TablixColumns><TablixColumn><Width>200pt</Width></TablixColumn></TablixColumns><TablixRows>${row('One')}${row('Two')}${row('Three')}${row('Four')}</TablixRows></TablixBody><TablixColumnHierarchy><TablixMembers><TablixMember/></TablixMembers></TablixColumnHierarchy><TablixRowHierarchy><TablixMembers><TablixMember><Group Name="D"/><TablixMembers>${m()}${m(1)}${m(2)}${m()}</TablixMembers></TablixMember></TablixMembers></TablixRowHierarchy><Top>0pt</Top><Height>160pt</Height><Width>200pt</Width></Tablix></ReportItems><Height>3in</Height></Body><Width>6in</Width><Page/></ReportSection></ReportSections></Report>`;
  const model = await render(importRdl(src).definition, { fontStore, sources: { DB: [{ v: 1 }] } });
  const at = Object.fromEntries(model.pages[0].items.filter(i => i.t === 'text').map(i => [i.lines.map(l => l.text).join(), i.lines[0].y]));
  expect(Object.keys(at)).toEqual(['One', 'Three', 'Four']);
  expect(at.Three - at.One).toBeCloseTo(40, 0);
  expect(at.Four - at.Three).toBeCloseTo(40, 0);
});

it('functions called with their Visual Basic module are translated', () => {
  expect(translateExpression('=Interaction.IIF(Parameters!A.Value = 1, "x", Strings.UCase("y"))').value).toBe('=IIF(Parameters.A = 1, "x", Upper("y"))');
});
