# Expression functions

GENERATED from the engine's function list (`FUNCTION_NAMES` in `src/engine/expr/evaluate.js`) by `node scripts/gen-docs.mjs`: 137 functions.
Expressions are SSRS/VB style: `=Sum(Fields.amount)`, `=IIF(Fields.qty > 10, "bulk", "single")`, `=Format(Fields.d, "dd MMM yyyy")`.
Aggregates take an optional scope: `=Sum(Fields.amount, "Orders")` (a data set, group or table name).

An argument in [brackets] is optional.

| Function | Gives |
|---|---|
| `Abs(number)` |  |
| `Acos(number)` |  |
| `AddDays(date, count)` |  |
| `AddHours(date, count)` |  |
| `AddMinutes(date, count)` |  |
| `AddMonths(date, count)` |  |
| `AddSeconds(date, count)` |  |
| `AddYears(date, count)` |  |
| `AggregateIf(condition, "Sum", expression, [scope])` | an aggregate over the rows where the condition is true |
| `Asc(text)` | the code of the first character |
| `Asin(number)` |  |
| `Atan(number)` |  |
| `Atan2(y, x)` |  |
| `Avg(expression, [scope])` | the average |
| `CBool(value)` | true or false |
| `CDate(value)` | a date |
| `CDbl(value)` | a number |
| `Ceiling(number)` | the whole number above |
| `Choose(index, first, second, …)` | the value at the index, from 1 |
| `Chr(code)` | a character: Chr(10) is a line break (also vbCrLf) |
| `CInt(value)` | a whole number |
| `Coalesce(first, second, …)` | the first value that is not null |
| `Contains(text, find)` | true when the text (or list) has it |
| `Cos(angle)` |  |
| `Count(expression, [scope])` | how many values are not null |
| `CountDistinct(expression, [scope])` | how many different values |
| `CountRows([scope])` | how many rows |
| `CStr(value)` | text |
| `DateAdd(interval, count, date)` | "d" days, "m" months, "yyyy" years, "h" hours, "n" minutes… |
| `DateDiff(interval, from, to)` | how many intervals lie between |
| `DatePart(interval, date)` |  |
| `DateSerial(year, month, day)` | a date |
| `DateString()` |  |
| `DateValue(text)` | a date |
| `Day(date)` |  |
| `DistinctSum(distinct, expression, [scope])` | the total, counting each distinct key once |
| `E()` |  |
| `EndsWith(text, find)` | true or false |
| `Exp(number)` |  |
| `First(expression, [scope])` | the value of the first row |
| `Fix(number)` | without its decimals |
| `Floor(number)` | the whole number below |
| `Format(value, format)` | text: Format(Fields.d, "dd MMM yyyy") |
| `FormatCurrency(number, [decimals])` | in the report's currency |
| `FormatNumber(number, [decimals])` | 1,234.50 |
| `FormatPercent(number, [decimals])` | 0.5 as 50.00% |
| `GroupIndex([group])` | the number of this group: 1, 2, 3… |
| `Hex(number)` |  |
| `Hour(date)` |  |
| `IIF(test, ifTrue, ifFalse)` | one of two values |
| `IndexOf(text, find, [start])` | the position from 0, -1 when it is not there |
| `InList(value, first, second, …)` | true when the value is one of them |
| `InStr(text, find)` | the position from 1, 0 when it is not there |
| `InStrRev(text, find, [start])` | the last position, from 1 |
| `Int(number)` | the whole number below |
| `IsArray(value)` |  |
| `IsDate(value)` |  |
| `IsNull(value)` | true when there is no value |
| `IsNumeric(value)` |  |
| `JavaFormat(format, value, …)` | String.format (imported JasperReports) |
| `JavaStr(value)` | text as Java writes it (imported JasperReports) |
| `Join(list, [separator])` | a list as text |
| `JsStr(value)` | text as JavaScript writes it (imported BIRT) |
| `Last(expression, [scope])` | the value of the last row |
| `LastIndexOf(text, find, [start])` | the last position, from 0 |
| `LCase(text)` | (also Lower) |
| `Left(text, count)` | the first characters |
| `Len(text)` | how many characters |
| `Level([group])` | the depth in a recursive group, from 0 |
| `Log(number, [base])` | natural without a base |
| `Log10(number)` |  |
| `Lookup(key, theirKey, result, "DataSet")` | the result from the first matching row of another data set |
| `LookupSet(key, theirKey, result, "DataSet")` | the results from every matching row, as a list |
| `Lower(text)` | (also LCase) |
| `LSet(text, width)` | cut or filled on the right to that width |
| `Max(expression, [scope])` | the largest value |
| `Median(expression, [scope])` | the middle value |
| `Mid(text, start, [count])` | from a position, counted from 1 |
| `Min(expression, [scope])` | the smallest value (numbers, dates or text) |
| `Minute(date)` |  |
| `Mode(expression, [scope])` | the most frequent value |
| `Month(date)` | 1 to 12 |
| `MonthName(month, [short])` | MonthName(3) is March, MonthName(3, true) is Mar |
| `Now()` | the date and time of the render |
| `Oct(number)` |  |
| `PadLeft(text, width, [character])` | filled on the left: PadLeft("42", 6, "0") |
| `PadRight(text, width, [character])` |  |
| `PI()` |  |
| `Pow(number, power)` |  |
| `Previous(expression, [scope])` | the value in the row before |
| `Quarter(date)` | 1 to 4 |
| `QuarterName(date)` |  |
| `Rank()` | the rank of this row or group: see the feature guide |
| `Replace(text, find, with)` | every occurrence replaced |
| `Right(text, count)` | the last characters |
| `Round(number, [decimals])` | halves go to the even digit, as in SSRS |
| `RoundHalfAway(number, [decimals])` | halves go away from zero |
| `RowNumber([scope])` | 1, 2, 3… |
| `RSet(text, width)` | cut or filled on the left to that width |
| `RunningValue(expression, "Sum", [scope])` | the aggregate from the first row to this one |
| `Second(date)` |  |
| `Sign(number)` | -1, 0 or 1 |
| `Sin(angle)` | in radians |
| `Space(count)` | that many spaces |
| `Split(text, [separator])` | a list |
| `Sqrt(number)` |  |
| `StartsWith(text, find)` | true or false |
| `StDev(expression, [scope])` | standard deviation of a sample (StDevP: of all rows) |
| `StDevP(expression, [scope])` | standard deviation of all rows |
| `StrDup(count, character)` | the character repeated |
| `StrReverse(text)` |  |
| `Substring(text, start, [count])` | from a position, counted from 0 |
| `Sum(expression, [scope])` | the total |
| `Switch(test, value, …)` | the value after the first test that is true |
| `Tan(angle)` |  |
| `TimeSerial(hour, minute, second)` |  |
| `ToBoolean(value)` |  |
| `ToDateTime(value)` |  |
| `Today()` | the date of the render; Today() + 30 is 30 days later |
| `ToDecimal(value)` |  |
| `ToDouble(value)` |  |
| `ToInt16(value)` |  |
| `ToInt32(value)` |  |
| `ToInt64(value)` |  |
| `ToSingle(value)` |  |
| `ToString(value, [format])` |  |
| `Trim(text)` | without spaces at both ends |
| `TrimEnd(text)` |  |
| `TrimStart(text)` |  |
| `Truncate(number)` | without its decimals |
| `UCase(text)` | (also Upper) |
| `Upper(text)` | (also UCase) |
| `Var(expression, [scope])` | variance of a sample (VarP: of all rows) |
| `VarP(expression, [scope])` | variance of all rows |
| `Weekday(date, [firstDay])` | 1 is Sunday |
| `WeekdayName(weekday, [short], [firstDay])` |  |
| `Year(date)` |  |
