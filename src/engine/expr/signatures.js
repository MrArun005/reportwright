// @ts-check
// The built-in functions' arguments: a call with too few says so (Left("abc") printed nothing), and docs/FUNCTIONS.md
// is made from this and scripts/function-notes.mjs. "?" marks an optional argument, "…" more of the same. Kept short:
// it is in the viewer's bundle.
const TABLE = `Sum:expression, scope?;Avg:expression, scope?;Count:expression, scope?;CountDistinct:expression, scope?;CountRows:scope?;
Min:expression, scope?;Max:expression, scope?;First:expression, scope?;Last:expression, scope?;Median:expression, scope?;
Mode:expression, scope?;StDev:expression, scope?;StDevP:expression, scope?;Var:expression, scope?;
VarP:expression, scope?;DistinctSum:distinct, expression, scope?;AggregateIf:condition, "Sum", expression, scope?;
RunningValue:expression, "Sum", scope?;RowNumber:scope?;Rank:;Previous:expression, scope?;GroupIndex:group?;Level:group?;
IIF:test, ifTrue, ifFalse;Switch:test, value, …;Choose:index, first, second, …;IsNull:value;Coalesce:first, second, …;
Lookup:key, theirKey, result, "DataSet";LookupSet:key, theirKey, result, "DataSet";Join:list, separator?;
Contains:text, find;InList:value, first, second, …;Format:value, format;FormatNumber:number, decimals?;
FormatPercent:number, decimals?;FormatCurrency:number, decimals?;Upper:text;Lower:text;UCase:text;LCase:text;
Left:text, count;Right:text, count;Mid:text, start, count?;Substring:text, start, count?;Len:text;Trim:text;
TrimStart:text;TrimEnd:text;Replace:text, find, with;Split:text, separator?;InStr:text, find;InStrRev:text, find, start?;
IndexOf:text, find, start?;LastIndexOf:text, find, start?;StartsWith:text, find;EndsWith:text, find;
PadLeft:text, width, character?;PadRight:text, width, character?;LSet:text, width;RSet:text, width;Space:count;
StrDup:count, character;StrReverse:text;Chr:code;Asc:text;Hex:number;Oct:number;Round:number, decimals?;
RoundHalfAway:number, decimals?;Abs:number;Floor:number;Ceiling:number;Int:number;Fix:number;Truncate:number;Sign:number;
Pow:number, power;Sqrt:number;Exp:number;Log:number, base?;Log10:number;Sin:angle;Cos:angle;Tan:angle;Asin:number;
Acos:number;Atan:number;Atan2:y, x;PI:;E:;Now:;Today:;DateAdd:interval, count, date;DateDiff:interval, from, to;
DatePart:interval, date;DateSerial:year, month, day;DateValue:text;DateString:;TimeSerial:hour, minute, second;
AddYears:date, count;AddMonths:date, count;AddDays:date, count;AddHours:date, count;AddMinutes:date, count;
AddSeconds:date, count;Year:date;Month:date;Day:date;Hour:date;Minute:date;Second:date;Quarter:date;QuarterName:date;
MonthName:month, short?;Weekday:date, firstDay?;WeekdayName:weekday, short?, firstDay?;IsNumeric:value;IsDate:value;
IsArray:value;CStr:value;CDbl:value;CInt:value;CDate:value;CBool:value;ToString:value, format?;ToInt16:value;
ToInt32:value;ToInt64:value;ToDouble:value;ToSingle:value;ToDecimal:value;ToBoolean:value;ToDateTime:value;JavaStr:value;
JsStr:value;JavaFormat:format, value, …`;

/** lower-case name → its name, arguments and how many it cannot do without @type {Map<string, { name: string, args: string, min: number }>} */
export const SIGNATURES = new Map(TABLE.replace(/\n/g, '').split(';').map((l) => {
  const i = l.indexOf(':'), name = l.slice(0, i), args = l.slice(i + 1);
  return [name.toLowerCase(), { name, args, min: args.includes('…') ? 1 : args ? args.split(', ').filter(a => !a.endsWith('?')).length : 0 }];
}));
/** What is wrong with a call of n arguments, or null. @param {string} lower @param {number} n */
export function tooFew(lower, n) {
  const s = SIGNATURES.get(lower);
  return s && n < s.min ? `${s.name} needs ${s.min} argument${s.min > 1 ? 's' : ''}: ${s.name}(${s.args.replace(/(\w+)\?/g, '[$1]')})` : null;
}
