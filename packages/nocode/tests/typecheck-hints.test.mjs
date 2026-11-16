// 一条每个手写页面都会撞上的编译错误，映射成能直接照做的那一行。
//
// 来自一次 Mac 上的真实运行：`client/src/components/VehicleLookupPanel.tsx(276,23): error
// TS2322: Type 'unknown' is not assignable to type 'ReactNode'`。成因不是缺陷——
// `DomainRecord` 是 `Record<string, unknown>`，因为字段集是契约数据不是类型——但编译器的
// 消息里没有任何东西指向 `FieldValue`，而所有生成出来的界面都走它。
//
// 已在脚手架应用里三行复现，两种修法都对真 tsc 编译过。这条测试盯的是映射本身：命中签名、
// 不误伤别的 TS2322、通过的门不产生提示。
import assert from 'node:assert/strict';
import test from 'node:test';
import { typecheckHints } from '../scripts/verify.mjs';

const failing = detail => [{ gate: 'typecheck', status: 'fail', detail }];

test('unknown → ReactNode 命中，并给出那个组件的名字', () => {
  const [hint] = typecheckHints(failing(
    "client/src/components/VehicleLookupPanel.tsx(276,23): error TS2322: "
    + "Type 'unknown' is not assignable to type 'ReactNode'.",
  ));
  assert.ok(hint, '这正是被报上来的那条错误');
  assert.match(hint, /FieldValue/u);
  assert.match(hint, /field-render/u, '要给出从哪儿导入，否则读者还得自己找');
});

test('别的 TS2322 不误伤', () => {
  // 同一个错误码，完全不同的成因——这条提示对它无话可说，就不该说话。
  assert.deepEqual(typecheckHints(failing(
    "src/x.tsx(9,3): error TS2322: Type 'string' is not assignable to type 'number'.",
  )), []);
  // `unknown` 这个词出现在别处也不算。
  assert.deepEqual(typecheckHints(failing(
    "src/x.ts(1,1): error TS2571: Object is of type 'unknown'.",
  )), []);
});

test('门通过时不产生提示', () => {
  assert.deepEqual(typecheckHints([
    { gate: 'typecheck', status: 'pass' },
    { gate: 'build', status: 'pass' },
  ]), []);
});

test('同一条提示不重复，空输入不炸', () => {
  const detail = "a.tsx(1,1): error TS2322: Type 'unknown' is not assignable to type 'ReactNode'.";
  assert.equal(typecheckHints([...failing(detail), ...failing(detail)]).length, 1);
  assert.deepEqual(typecheckHints(undefined), []);
  assert.deepEqual(typecheckHints([null, { status: 'fail' }]), []);
});
