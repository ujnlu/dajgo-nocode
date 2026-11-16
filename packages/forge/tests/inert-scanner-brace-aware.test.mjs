// inert 门截取开标签时认 `{ … }` 里的 `>`：`className={cn(…, rows.length>0 ? … : …)}` 后面的 onClick 不能被漏掉。
import assert from 'node:assert/strict';
import test from 'node:test';
import { inertControlsIn } from '../scripts/inert-controls.mjs';

test('a comparison inside a JSX attribute expression does not end the opening tag', () => {
  const source = [
    '<button type="button" key={key} data-has-events={Boolean(rows.length)} className={cn("min-h-11", rows.length>0 ? "bg-background" : "bg-muted/40", FOCUS_RING)} onClick={() => { setMonthChosen(key); }}>x</button>',
    '<button type="button" className="plain">dead</button>',
    '<input className="q" value={a>b ? "x" : "y"} />',
    '<a className="nav" href="/x">ok</a>',
  ].join('\n');
  const found = inertControlsIn(source, 't.tsx');
  assert.deepEqual(found.map(f => `${f.line}:${f.element}`), ['2:button', '3:input']);
});
