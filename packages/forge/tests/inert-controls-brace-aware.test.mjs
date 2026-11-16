// An opening tag's attributes end at the first `>` outside every `{…}` and every quote, not
// at the first `>` in the text: `className={cn(rows.length>0 ? 'a' : 'b')} onClick={…}` is a
// wired button, and the gate used to report it inert.
import assert from 'node:assert/strict';
import test from 'node:test';
import { inertControlsIn } from '../scripts/inert-controls.mjs';

test('a handler written after an attribute expression containing `>` is still seen', () => {
  const source = `export function Year({ rows }) {
  return <button type="button" data-calendar-month={key} className={cn('min-h-11', rows.length>0 ? 'bg-background' : 'bg-muted/40', FOCUS_RING)} onClick={() => { setMode('month'); }}>
    <span>{key}</span>
  </button>;
}`;
  assert.deepEqual(inertControlsIn(source, 'year.tsx'), []);
});

test('a genuinely inert button is still reported, and a quoted `>` does not end the tag', () => {
  const source = `export function Dead() {
  return <div><button type="button" className="rounded" title="a > b">x</button></div>;
}`;
  const found = inertControlsIn(source, 'dead.tsx');
  assert.equal(found.length, 1);
  assert.equal(found[0].element, 'button');
});

// The same `>` in a className expression, on a control that really has no handler: the
// brace-aware scan must still reach the end of the tag and report it, and an `input` with
// nothing wired stays reported beside it.
test('a `>` inside an attribute expression does not hide a control that is genuinely inert', () => {
  const source = `export function X() {
  return <div><button type="button" className={cn('a', n>0 ? 'b' : 'c')}>Go</button><input type="search" placeholder="搜索" /></div>;
}`;
  const found = inertControlsIn(source, 'x.tsx');
  assert.deepEqual(found.map(entry => entry.element), ['button', 'input']);
});
