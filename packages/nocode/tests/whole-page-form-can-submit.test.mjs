// 整页新建表单提交不了，两个原因叠在一起，两个都只有浏览器看得见。
//
// 一个四角色经销商控制台（`frappe-complex-03`）的销售添加页，任何角色都提交不了：
// `checkValidity()` 是 true、保存键可点、**一个 create 请求都没发出去**，页面上只有一句
// 「请先选择销售员。」——而销售员那一列页面**故意不画控件**，因为服务端从操作者自己那条
// 账号记录写它。typecheck、build、verify 的 22 道门、judge --business 全绿：没有一样会提交表单。
//
//   ① 提交前的必填检查有一个 `bound` 参数，正是为这种「服务端写的关系列」准备的
//      （`missingRequiredChoices` 里写着「would hold the form shut with 请先选择下单会员,
//      which is the exact dead end the binding exists to remove」）。对话框那条路一直传着它，
//      而两处整页表单传的是 `undefined` —— 豁免只写了一端。
//   ② 拆掉①之后 create 发出去了，答 403。同一个身份、同一份数据，关系列写目标行的**名字**
//      是 200，写它的 **id** 是 403 —— 而浏览器只会写 id。`scopeConflict` 拿声明的范围列
//      跟 `actor.tenantId` 比，比的是拼写不是引用，于是同一行经销商以两个不同的范围到达。
//
// 这两条钉的是接线本身。真实证据在 docs/verification/justice-loop/round-9-*。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';


const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fragment = file => readFile(path.join(root, 'template-fragment/structures', file), 'utf8');

test('每一处整页表单都把 relationStates 交给提交前的必填检查', async () => {
  const source = await fragment('entity-view-adapters.tsx');
  const calls = [...source.matchAll(/submitRecordForm\(event, formFields, values, async \(\) => \{[\s\S]*?\n {4}\}, ([^)]*)\)/gu)];
  assert.ok(calls.length >= 2, `只找到 ${calls.length} 处整页表单提交`);
  for (const call of calls) {
    const args = call[1];
    assert.match(args, /relationOptions,\s*relationStates/u,
      `一处整页表单仍然传 \`${args.trim()}\`：那道检查会把服务端绑定的必填关系报成缺失，页面就再也提交不了`);
    assert.doesNotMatch(args, /relationOptions,\s*undefined/u, '第六个参数又被写回 undefined');
  }
  // 每一处都得先算出它来，否则上面那条断言可以靠一个未定义的标识符满足。
  assert.equal((source.match(/const relationStates = useRelationStates\(fields, entity\);/gu) ?? []).length >= 2, true);
});

test('对话框那条路照旧传着它 —— 两端要一致', async () => {
  const dialog = await fragment('record-form-dialog.tsx');
  assert.match(dialog, /submitRecordForm\(\s*\n?\s*event, formFields, values, onSubmit, relationOptions, relationStates,/u,
    '对话框不再传 relationStates 了，那两端就又不一致了');
  assert.match(dialog, /boundRelationNames\(relationStates\)/u, '必填检查不再读被绑定的关系列');
});

test('两个沙箱都装载了关系解析这一支 —— 少一个就是 ReferenceError', async () => {
  for (const file of ['scope-conflict-projected-row.test.mjs', 'cross-scope-write.test.mjs']) {
    const source = await readFile(path.join(root, 'tests', file), 'utf8');
    assert.match(source, /fnSource\('scopeReferenceIdentity'\)/u,
      `${file} 不再装载 scopeReferenceIdentity：那两个文件把 scopeConflict 抽出来在沙箱里真跑，`
      + '少一支就是 `ReferenceError: scopeReferenceIdentity is not defined`，12 条判据一起红');
    assert.match(source, /fnSource\('scopeConflict'\)/u);
  }
});

// 行为那一半不在这里：`scope-conflict-projected-row.test.mjs` 里三条判据在沙箱里真跑
// `scopeConflict` —— 写 id 与写身份同答案、别人那一行写 id 仍然拒、悬空引用保持可写。
// 这个文件先用文本重述过实现，而实现被那三条逼着改了一次（悬空引用改成返回 undefined），
// 文本断言当场过期。断言机制，不要断言它此刻长什么样。
