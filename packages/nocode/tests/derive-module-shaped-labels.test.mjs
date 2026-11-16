// 实体标签不是菜单名，而回声门会把它买成菜单名。
//
// 那次运行三次撞上 `DERIVE_INVALID … % echo, floor 25%`，第三次的答法是照请求的目录改标签：
// 养老服务合同 → 合同管理、员工 → 人员管理、库存作业 → 仓库基础设置。之后 derive 通过、
// scaffold 通过、每道静态门全绿——因为它们比对的都是 payload，而 payload 现在自称是一份菜单。
// 交付出去的控制台把「机构管理」印成表名，验收评审记成「AI 模板感明显」。
//
// 语料标定见 `derive-precheck.mjs` 里 `MODULE_SHAPED_LABEL` 上方：416 个包里只有 5 个带这种
// 标签，其中 4 个各一条且都是真实记录名，唯一的例外是本身就写坏了的那个包（25/78）。
import assert from 'node:assert/strict';
import test from 'node:test';

import { derivePrecheck } from '../scripts/derive-precheck.mjs';

const findings = payload => derivePrecheck('/nonexistent-root', JSON.stringify(payload));
const moduleFinding = async payload =>
  (await findings(payload)).find(entry => entry.code === 'NOCODE_MODULE_SHAPED_LABEL') ?? null;

const entity = label => ({ name: label.replace(/[^A-Za-z]/gu, '') || 'X', label, fields: [] });

test('两个以上模块后缀的标签被点名，连同它们自己', async () => {
  const finding = await moduleFinding({
    entities: ['合同管理', '人员管理', '仓库基础设置', '床位', '长者档案'].map(entity),
  });
  assert.ok(finding, '三条模块名标签必须被报出来');
  assert.equal(finding.severity, 'warn', '这是报告，不是拒绝：领域只有请求自己能定');
  assert.deepEqual(finding.labels.map(row => row.label), ['合同管理', '人员管理', '仓库基础设置']);
  assert.match(finding.fix, /`name`/u, '修法是把请求的词放进 name，不是继续改 label');
});

test('一条真实的配置记录不点亮它', async () => {
  // 语料里的四个单条命中就是这个形状：系统设置、等待列表，都是真的记录。
  assert.equal(await moduleFinding({ entities: ['系统设置', '合同', '员工'].map(entity) }), null);
  assert.equal(await moduleFinding({ entities: ['等待列表', '订单'].map(entity) }), null);
});

test('这一轮不需要请求文本，所以没有 brief 的根也照报', async () => {
  // `derive-precheck` 里读 `forge/user-prompt.md` 失败就整体早返回，而这条检查只看 payload：
  // 位置放错就只在有 brief 的根上说话，而 payload 是在哪都一样坏。
  const finding = await moduleFinding({ entities: ['合同管理', '人员管理'].map(entity) });
  assert.ok(finding, '没有 forge/user-prompt.md 时也要报');
});
