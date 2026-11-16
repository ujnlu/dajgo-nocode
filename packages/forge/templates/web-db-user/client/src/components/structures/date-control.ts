// 存储值 -> 日期控件收得下的写法。
//
// 自己一个 `.ts` 文件、不 import 任何东西:`entity-form.tsx` 是 `.tsx`,`node --test` 连
// 解析都做不到,而这条规则是纯函数,必须对着出货的代码断言,不是对着一段正则。

/**
 * The stored value, in the grammar the control it is going into actually accepts.
 *
 * `<input type="datetime-local">` takes `YYYY-MM-DDTHH:mm` and nothing else: hand it
 * `2026-09-11T15:00:00.000Z` — a perfectly ordinary ISO timestamp, and what the seeder
 * writes — and the browser rejects the value **silently** and renders the box empty. On a
 * `required` field that is an edit form nobody can submit: measured in a browser on a
 * generated reservation console, 到店时间 opened blank on a record that has one, and the
 * save was blocked by `Please fill out this field.` until the operator retyped a value the
 * record already held. `date` and `time` fail the same way for the same reason.
 *
 * Trimmed, not converted. The rest of this renderer prints the stored string as it stands,
 * so reading the leading wall-clock out of it keeps the form and the table saying the same
 * thing; `new Date(...)` here would shift what the form shows against what the row shows
 * by the reader's UTC offset, on every open. A number is the one value that has no
 * wall-clock of its own, so it goes through `Date` and comes back as UTC.
 */
export function controlValue(inputControl: string, value: unknown): string {
  if (value === undefined || value === null || value === '') return '';
  if (inputControl !== 'datetime-local' && inputControl !== 'date' && inputControl !== 'time') {
    return String(value);
  }
  const text = typeof value === 'number' && Number.isFinite(value)
    ? new Date(value).toISOString()
    : String(value);
  if (inputControl === 'date') return /^(\d{4}-\d{2}-\d{2})/u.exec(text)?.[1] ?? '';
  if (inputControl === 'time') return /(\d{2}:\d{2})/u.exec(text)?.[1] ?? '';
  const stamp = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/u.exec(text);
  return stamp ? `${stamp[1]}T${stamp[2]}` : '';
}
