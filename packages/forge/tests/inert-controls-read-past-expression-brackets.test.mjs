// inert 门读属性要读到真正关闭标签的那个 `>`，不是表达式里的第一个 `>`。
//
// 上游日历的年视图给十二个月份格写了 `onClick`，排在 `className={cn('…', rows.length>0 ? … )}`
// 之后；旧的 `[^>]*` 在 `length>` 处截断，门把一颗接着线的按钮报成死控件，而且是对每一个
// 装了这份结构件的产品报。这道门的注释自己写着「a false positive that makes an author delete
// a working control is not [fine]」。
import assert from 'node:assert/strict';
import test from 'node:test';
import { inertControlsIn } from '../scripts/inert-controls.mjs';

test('a `>` inside an attribute expression does not end the tag', () => {
  const source = `<button type="button" className={cn('a', rows.length>0?'b':'c')} onClick={()=>open(key)}>x</button>`;
  assert.deepEqual(inertControlsIn(source, 't'), []);
});

test('an arrow in an earlier attribute does not hide a later handler either', () => {
  const source = `<button data-ids={rows.map(row=>row.id).join(',')} title=">" onClick={go}>x</button>`;
  assert.deepEqual(inertControlsIn(source, 't'), []);
});

test('the same button without a handler is still reported', () => {
  const source = `<button type="button" className={cn('a', rows.length>0?'b':'c')}>x</button>`;
  const found = inertControlsIn(source, 't');
  assert.equal(found.length, 1);
  assert.equal(found[0].element, 'button');
});

test('a self-closing input with a name is form-wired; without one it is inert', () => {
  assert.deepEqual(inertControlsIn(`<input name="q" className={cn(a>b?'x':'y')} />`, 't'), []);
  assert.equal(inertControlsIn(`<input className={cn(a>b?'x':'y')} />`, 't').length, 1);
});

test('a quoted `>` inside an attribute value does not end the tag', () => {
  assert.deepEqual(inertControlsIn(`<a href="/x" title="a > b">go</a>`, 't'), []);
  assert.equal(inertControlsIn(`<a className="link" title="a > b">go</a>`, 't').length, 1);
});
