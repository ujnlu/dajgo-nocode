// `extend` 只做加法。改写既有字段从前是**静默丢弃**，现在报错。
//
// 上游只比 `type`：类型不同才报 “extend does not redefine declared fields”。于是一个只改
// `label`（或 `required` / `options` / `currency`）的补丁通过校验、`extend` 返回
// `{"status":"ok"}`、`repair` 打印 `"status":"compiled"` 并列出 4 个重新生成的文件 ——
// 而那个字段一个字节都没变。
//
// 这不是理论上的：`nocode repair` 自己的 `responseSchema` 写着
// `entities: "related entity amendments only"` —— 它主动邀请的正是这种补丁。实测一次真的
// AI 修复轮：应答把 `stockCode` 的标签从「库存代码」改成「库存代码（条形码）」，
// compiled、无错、无警告，`final-app-definition.json` 里仍然是「库存代码」，
// 调用方唯一的信号是 `progress.progressed: false` —— 它长得跟「AI 答错了」一模一样，
// 于是那一轮 AI 预算就这么花掉了，下一轮多半再答一遍同样的补丁。
//
// 报错而不是实现它：`contractGate` 存在的理由就是挡下重定义。改既有字段的去处是 `redomain`
// （它换掉整份契约），不是 `extend`。同族：[[writer-reports-keys-it-never-wrote]]。
import assert from 'node:assert/strict';
import test from 'node:test';
import { validateExtension } from '../scripts/extend-contract.mjs';

const CONTRACT = {
  app: {
    entities: [{
      name: 'Product',
      label: '产品',
      primaryField: 'name',
      fields: [
        { name: 'name', label: '产品名称', type: 'text', required: true },
        { name: 'stockCode', label: '库存代码', type: 'text', required: true },
      ],
    }],
    views: [{ id: 'dashboard', type: 'EntityList', entity: 'Product', columns: ['name'] }],
  },
};

const problemsOf = payload => {
  try {
    const result = validateExtension(CONTRACT, payload);
    return result?.problems ?? [];
  } catch (error) {
    return [String(error?.message ?? error)];
  }
};

test('只改 label 的补丁被拒，并点名改了哪个键', () => {
  const problems = problemsOf({
    entities: [{ name: 'Product', fields: [{ name: 'stockCode', label: '库存代码（条形码）', type: 'text' }] }],
  });
  const said = problems.join('\n');
  assert.match(said, /stockCode already exists and this patch changes label/u, said);
  assert.match(said, /redomain/u, '要给出真正能改它的那条路');
});

test('required / options 一样算改写', () => {
  assert.match(
    problemsOf({ entities: [{ name: 'Product', fields: [{ name: 'stockCode', type: 'text', required: false }] }] }).join('\n'),
    /changes required/u,
  );
});

test('同值重发不算改写 —— 不能把幂等的补丁也拒掉', () => {
  const problems = problemsOf({
    entities: [{
      name: 'Product',
      fields: [
        { name: 'stockCode', label: '库存代码', type: 'text', required: true },
        { name: 'supplierNote', label: '供应商备注', type: 'text' },
      ],
    }],
  });
  assert.equal(problems.filter(p => /already exists and this patch changes/u.test(p)).length, 0,
    problems.join('\n'));
});

test('类型改写照旧由上游那条报 —— 两条不能互相盖掉', () => {
  assert.match(
    problemsOf({ entities: [{ name: 'Product', fields: [{ name: 'stockCode', type: 'number' }] }] }).join('\n'),
    /already exists as text/u,
  );
});
