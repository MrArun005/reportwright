// Colour names: one table for the engine, the exporters and the importers. A name that comes from the data is drawn.
import { describe, it, expect } from 'vitest';
import { importRdl } from '../../src/importers/rdl.js';
import { validate } from '../../src/engine/schema/validate.js';
import { render } from '../../src/engine/index.js';
import { parseColor } from '../../src/exporters/color.js';
import { COLOR_NAMES, namedColor } from '../../src/engine/colors.js';
import { fontStore } from '../helpers.js';

const rdl = `<Report xmlns="http://schemas.microsoft.com/sqlserver/reporting/2016/01/reportdefinition"><DataSources><DataSource Name="DB"><ConnectionProperties><DataProvider>SQL</DataProvider><ConnectString>x</ConnectString></ConnectionProperties></DataSource></DataSources>
<DataSets><DataSet Name="DS"><Query><DataSourceName>DB</DataSourceName><CommandText>select 1</CommandText></Query><Fields><Field Name="Bg"><DataField>Bg</DataField></Field></Fields></DataSet></DataSets>
<ReportSections><ReportSection><Body><ReportItems><Rectangle Name="R"><Height>30pt</Height><Width>90pt</Width><Style><BackgroundColor>=First(Fields!Bg.Value, "DS")</BackgroundColor></Style></Rectangle></ReportItems><Height>1in</Height></Body><Width>5in</Width><Page/></ReportSection></ReportSections></Report>`;

describe('colour names', () => {
  it('a background colour named in the data is drawn', async () => {
    const { definition } = importRdl(rdl);
    for (const [name, hex] of [['Navy', '#000080'], ['LightSteelBlue', '#b0c4de'], ['#123456', '#123456']]) {
      const m = await render(definition, { fontStore, sources: { DB: [{ Bg: name }] } });
      expect(m.pages[0].items.map(i => i.fill).filter(Boolean)).toEqual([hex]);
    }
  });
  it('every name is a colour for the exporters and for validate(); other words are not', () => {
    for (const n of Object.keys(COLOR_NAMES)) expect(parseColor(n), n).not.toBeNull();
    expect(parseColor('constructor')).toBeNull();
    expect(namedColor('constructor')).toBe('constructor');
    const v = (color) => validate({ $schema: 'reportleaf/report@1', name: 'x', page: { size: 'A4' }, sections: { body: { height: 20, items: [{ type: 'textbox', name: 'T', x: 0, y: 0, w: 50, h: 12, value: 'a', style: { color } }] } } }).warnings.join();
    expect(v('Navy')).not.toMatch(/colour name/);
    expect(v('nvay')).toMatch(/colour name/);
  });
});
