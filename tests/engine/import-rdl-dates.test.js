// SSRS: a date with no Format prints the culture's general date ("2/14/2026 3:30:00 PM"), in a text box, a cell, a matrix and joined to a text.
import { describe, it, expect } from 'vitest';
import { importRdl } from '../../src/importers/rdl.js';
import { validate } from '../../src/engine/schema/validate.js';
import { render } from '../../src/engine/index.js';
import { fontStore, texts } from '../helpers.js';

const run1 = (v, f = '') => `<TextRun><Value>${v}</Value>${f ? `<Style><Format>${f}</Format></Style>` : ''}</TextRun>`;
let n = 0;
const box = (runs, pos = '') => `<Textbox Name="T${++n}"><CanGrow>true</CanGrow><Paragraphs><Paragraph><TextRuns>${runs}</TextRuns></Paragraph></Paragraphs>${pos}</Textbox>`;
const at = (y) => `<Top>${y}pt</Top><Height>15pt</Height><Width>300pt</Width>`;
const rdl = (items, lang = 'en-US', type = 'System.DateTime') => `<Report xmlns="http://schemas.microsoft.com/sqlserver/reporting/2016/01/reportdefinition" xmlns:rd="http://schemas.microsoft.com/SQLServer/reporting/reportdesigner"><DataSources><DataSource Name="DB"><ConnectionProperties><DataProvider>SQL</DataProvider><ConnectString>x</ConnectString></ConnectionProperties></DataSource></DataSources>
<DataSets><DataSet Name="DS"><Query><DataSourceName>DB</DataSourceName><CommandText>select 1</CommandText></Query><Fields><Field Name="d"><DataField>d</DataField><rd:TypeName>${type}</rd:TypeName></Field><Field Name="s"><DataField>s</DataField><rd:TypeName>System.String</rd:TypeName></Field></Fields></DataSet></DataSets>
<ReportParameters><ReportParameter Name="From"><DataType>DateTime</DataType><DefaultValue><Values><Value>1/2/2026</Value></Values></DefaultValue></ReportParameter></ReportParameters>
<Language>${lang}</Language><ReportSections><ReportSection><Body><ReportItems>${items}</ReportItems><Height>3in</Height></Body><Width>6in</Width><Page/></ReportSection></ReportSections></Report>`;
const run = async (src) => {
  const r = importRdl(src);
  expect(validate(r.definition).errors).toEqual([]);
  const m = await render(r.definition, { fontStore, sources: { DB: [{ d: '2026-02-14T15:30:00', s: 'a' }] }, now: new Date('2026-03-04T05:06:07') });
  return { r, text: m.pages.flatMap(texts) };
};

describe('dates with no Format', () => {
  it('print the general date of the report\'s language; a Format wins', async () => {
    const items = ['=First(Fields!d.Value, "DS")', '=Now()', '="At " &amp; Globals!ExecutionTime', '=Parameters!From.Value', '="On " &amp; First(Fields!d.Value, "DS").ToString()'].map((v, i) => box(run1(v), at(i * 20))).join('')
      + box(run1('=First(Fields!d.Value, "DS")', 'yyyy-MM-dd'), at(100)) + box(run1('From ') + run1('=Now()'), at(120));
    expect((await run(rdl(items))).text).toEqual(['2/14/2026 3:30:00 PM', '3/4/2026 5:06:07 AM', 'At 3/4/2026 5:06:07 AM', '1/2/2026 12:00:00 AM', 'On 2/14/2026 3:30:00 PM', '2026-02-14', 'From 3/4/2026 5:06:07 AM']);
    expect((await run(rdl(items, 'de-DE'))).text[0]).toBe('14.02.2026 15:30:00');
  });
  it('in a table cell and in a matrix, whose group header keeps its Format too', async () => {
    const cell = (v, f) => `<TablixCell><CellContents>${box(run1(v, f))}</CellContents></TablixCell>`;
    const table = `<Tablix Name="Tb"><DataSetName>DS</DataSetName><TablixBody><TablixColumns><TablixColumn><Width>150pt</Width></TablixColumn></TablixColumns><TablixRows><TablixRow><Height>15pt</Height><TablixCells>${cell('=Fields!d.Value')}</TablixCells></TablixRow></TablixRows></TablixBody><TablixColumnHierarchy><TablixMembers><TablixMember/></TablixMembers></TablixColumnHierarchy><TablixRowHierarchy><TablixMembers><TablixMember><Group Name="Det"/></TablixMember></TablixMembers></TablixRowHierarchy><Top>0pt</Top><Height>15pt</Height><Width>150pt</Width></Tablix>`;
    const grp = (name, e, f) => `<TablixMember><Group Name="${name}"><GroupExpressions><GroupExpression>${e}</GroupExpression></GroupExpressions></Group><TablixHeader><Size>120pt</Size><CellContents>${box(run1(e, f))}</CellContents></TablixHeader></TablixMember>`;
    const matrix = `<Tablix Name="Mx"><DataSetName>DS</DataSetName><TablixBody><TablixColumns><TablixColumn><Width>150pt</Width></TablixColumn></TablixColumns><TablixRows><TablixRow><Height>15pt</Height><TablixCells>${cell('=Max(Fields!d.Value)')}</TablixCells></TablixRow></TablixRows></TablixBody><TablixColumnHierarchy><TablixMembers>${grp('C', '=Fields!d.Value', 'MMM yyyy')}</TablixMembers></TablixColumnHierarchy><TablixRowHierarchy><TablixMembers>${grp('R', '=Fields!d.Value')}</TablixMembers></TablixRowHierarchy><Top>50pt</Top><Height>30pt</Height><Width>270pt</Width></Tablix>`;
    expect((await run(rdl(table + matrix))).text).toEqual(['2/14/2026 3:30:00 PM', 'Feb 2026', '2/14/2026 3:30:00 PM', '2/14/2026 3:30:00 PM']);
  });
  it('a value that is not known to be a date is left as it is', () => {
    const v = (type, e) => importRdl(rdl(box(run1(e), at(0)), 'en-US', type)).definition.sections.body.items[0].style?.format;
    expect(v('System.DateTime', '=First(Fields!d.Value, "DS")')).toBe('G');
    expect(v('System.Object', '=First(Fields!d.Value, "DS")')).toBeUndefined();
    expect(v('System.DateTime', '=Year(First(Fields!d.Value, "DS"))')).toBeUndefined();
  });
});

describe('text boxes that can grow in a page header or footer', () => {
  const band = (boxes) => rdl('').replace('<Page/>', `<Page><PageFooter><Height>36pt</Height><PrintOnFirstPage>true</PrintOnFirstPage><PrintOnLastPage>true</PrintOnLastPage><ReportItems>${boxes}</ReportItems></PageFooter></Page>`);
  const lines = (k) => Array.from({ length: k }, (_, i) => `Line ${i + 1}`).join('\n');
  it('are as tall as their text, and the band with them', async () => {
    const { r, text } = await run(band(box(run1(lines(4)), '<Top>0pt</Top><Height>20pt</Height><Width>200pt</Width>')));
    expect(text).toEqual(['Line 1', 'Line 2', 'Line 3', 'Line 4']);
    expect(r.definition.sections.pageFooter.height).toBeGreaterThan(48);
    expect(r.warnings.join()).toMatch(/its 4 lines do not fit in the page footer, so the page footer is made \d+pt tall/);
  });
  it('push what is under them down; a text from the data that is cut is named by the render', async () => {
    const stacked = await run(band(box(run1(lines(4)), '<Top>0pt</Top><Height>14pt</Height><Width>200pt</Width>') + box(run1('Under'), '<Top>13pt</Top><Height>14pt</Height><Width>200pt</Width>')));
    const [t, u] = stacked.r.definition.sections.pageFooter.items;
    expect(u.y).toBeGreaterThanOrEqual(t.y + t.h - 1.01); // moved down, not under the grown text
    expect(stacked.text).toEqual(['Line 1', 'Line 2', 'Line 3', 'Line 4', 'Under']);
    const r = importRdl(band(box(run1('=First(Fields!s.Value, "DS")'), '<Top>0pt</Top><Height>14pt</Height><Width>200pt</Width>')));
    const m = await render(r.definition, { fontStore, sources: { DB: [{ d: null, s: lines(3) }] } });
    expect(m.warnings.join()).toMatch(/its text needs \d+pt, but a page header or footer does not grow, so it is cut at 14pt/);
  });
});
