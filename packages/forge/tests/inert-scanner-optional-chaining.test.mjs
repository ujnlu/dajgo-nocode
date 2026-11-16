// 可选链调用也是调用:`instance.current?.easeTo(...)` 的处理器不是死按钮。
import assert from 'node:assert/strict';
import test from 'node:test';
import { announceOnlyCommandsIn } from '../scripts/inert-controls.mjs';

test('a handler whose only call is optional-chained is not reported', () => {
  const source = '<button type="button" onClick={()=>instance.current?.easeTo({pitch:0,bearing:0})}>2D</button>';
  assert.deepEqual(announceOnlyCommandsIn(source, 'map.tsx'), []);
});

test('a toast-only handler is still reported, optional chaining or not', () => {
  const toastOnly = '<button onClick={() => toast.success("Vela acesa")}>Acender vela</button>';
  assert.equal(announceOnlyCommandsIn(toastOnly, 'memorial.tsx').length, 1);
  const chainedToast = '<button onClick={() => api.current?.toast("oi")}>x</button>';
  assert.equal(announceOnlyCommandsIn(chainedToast, 'x.tsx').length, 0, 'a chained call this file cannot judge is skipped, not accused');
});

test('an empty handler is still reported — nothing at all is still nothing', () => {
  const empty = '<button onClick={() => {}}>x</button>';
  assert.equal(announceOnlyCommandsIn(empty, 'x.tsx').length, 1);
});
