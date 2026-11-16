// 记录推进到「已支付」了，而 paidAt 那一列每一行都是空的。
//
//   D1 反馈：「优先实现统一的月度排序键，并在支付写入时生成 paidAt、在月边界原子清除 paid/paidAt」
//
// 根因不是没实现。服务端一直做得到 —— `manus-domain/repository.ts` 的
// `transitionSideEffectValues` 把一条迁移的 `sideEffects` 逐个求值写回记录，`{{ $now }}` 就在
// 它的取值语言里，而 `derive` 和 plan 编译器都原样放行。缺的是**契约说不出来**：`sideEffects`
// 这个键此前在任何一份载荷文档里都没有出现过，所以没有一次授权turn写过它。语料上 16 个按状态
// 命名的时间戳，被写的是 0 个 —— 那个 0 本身就是证据。同 `approval_gate` 的形状。
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { capabilityGaps, stampedState } from '../scripts/capability-coverage.mjs';
import { sharedFile } from './paths.mjs';

const bill = (extra = {}) => ({
  app: {
    entities: [{
      name: 'Bill',
      label: '账单',
      fields: [
        {
          name: 'status', label: '状态', type: 'status', options: ['待支付', '已支付'],
          transitions: [{ from: '待支付', to: '已支付', label: '标记已支付', ...extra }],
        },
        { name: 'paidAt', label: '支付时间', type: 'datetime' },
        { name: 'dueDate', label: '到期日', type: 'date' },
      ],
    }],
    views: [{ id: 'bills', entity: 'Bill' }],
    roles: { defaultRole: 'me', roles: { me: { entities: { Bill: { read: true } } } } },
  },
});

test('被记下的那个形状会响，而人填的计划日期不会', () => {
  const { unstamped } = capabilityGaps(bill());
  assert.deepEqual(unstamped.map(entry => `${entry.entity}.${entry.field}`), ['Bill.paidAt'],
    'dueDate 是人填的到期日，不是盖出来的戳');
});

test('修法指向的是**到达**那个状态的迁移,不是出发的那个', () => {
  const [finding] = capabilityGaps(bill()).unstamped;
  assert.equal(finding.state, '已支付');
  assert.match(finding.fix, /通向「已支付」/u);
  // 「待支付」和「已支付」去掉前缀后是同一个词干,而标签「支付时间」对两个都成立。取先出现的
  // 那个,给出的就是「在通向『待支付』的那条迁移上写」—— 一条把人送去改错迁移的建议。
  assert.doesNotMatch(finding.fix, /待支付/u);
  assert.match(finding.fix, /sideEffects: \{ paidAt: "\{\{ \$now \}\}" \}/u, '修法要能照抄');
});

test('迁移真的写它了,就不再报', () => {
  assert.deepEqual(capabilityGaps(bill({ sideEffects: { paidAt: '{{ $now }}' } })).unstamped, []);
  // `postFunctions` 的 set_field 是同一件事的另一种写法。
  assert.deepEqual(
    capabilityGaps(bill({ postFunctions: [{ type: 'set_field', config: { field: 'paidAt' } }] })).unstamped,
    []);
});

// 判据认名字靠切段，而 `due` 这一族被单独挡掉——它记的是「应当在什么时候之前」，不是
// 「什么时候发生了」，而且在语料上还中了一次子串意外：`overdue` 包含 `due`。
test('期限不是戳,而 overdue 包含 due 是子串意外', () => {
  assert.equal(stampedState({ name: 'dueAt', label: '应付时间', type: 'datetime' }, ['pending', 'overdue']), null);
  assert.equal(stampedState({ name: 'expireAt', label: '过期时间', type: 'datetime' }, ['active', 'expired']), null);
  // 而真正的戳照常认得出来，中英都要。
  assert.equal(stampedState({ name: 'signedAt', label: 'Signed at', type: 'datetime' }, ['draft', 'signed']), 'signed');
  assert.equal(stampedState({ name: 'publishedAt', label: '发布时间', type: 'datetime' }, ['Draft', 'Published']), 'Published');
  // 类型不对的不算：一个 text 字段叫什么都不是时间戳。
  assert.equal(stampedState({ name: 'paidAt', label: '支付时间', type: 'text' }, ['已支付']), null);
  // 只有一段的名字不算：`at` 自己不是 `<动词>At`。
  assert.equal(stampedState({ name: 'at', label: '时间', type: 'datetime' }, ['已支付']), null);
});

// 第一版判据是「有状态机的实体上任何一个事件时间戳没人写」，语料上 61.5% —— 命中的是
// dueDate/preferredDate/requestedDate/plannedDate 那一族人填的计划日期。收紧到「名字以 At/Time
// 结尾，且动词对得上机器能到达的状态」之后才落到可用的量级。
test('在 416 个包上,这条检查是信号不是噪音', async () => {
  const packs = await sharedFile('IndustryPacks');
  const files = (await readdir(packs, { recursive: true, withFileTypes: true }))
    .filter(entry => entry.isFile() && entry.name === 'app-definition.json')
    .map(entry => path.join(entry.parentPath ?? entry.path, entry.name));
  assert.ok(files.length > 400, `只找到 ${files.length} 个包`);

  let scanned = 0;
  let hit = 0;
  for (const file of files) {
    let definition;
    try {
      definition = JSON.parse(await readFile(file, 'utf8'));
    } catch {
      continue;
    }
    scanned += 1;
    let gaps;
    try {
      gaps = capabilityGaps(definition.app ? definition : { app: definition });
    } catch {
      continue;
    }
    if (gaps.unstamped.length > 0) hit += 1;
  }
  const rate = hit / scanned;
  // 量到的是 3.4%。上界拦噪音（第一版是 61.5%），下界拦「判据被收窄到不响」。
  assert.ok(rate > 0.005, `只命中 ${(rate * 100).toFixed(1)}%,判据大概率哑了`);
  assert.ok(rate < 0.15, `命中 ${(rate * 100).toFixed(1)}%,这是语料的常态,不该报`);
});

test('这条发现真的会出现在 `verify` 的报告里', async () => {
  const { mkdir, writeFile } = await import('node:fs/promises');
  const { scratchDir } = await import('./paths.mjs');
  const { capabilityReport } = await import('../scripts/verify.mjs');
  const root = await scratchDir('unstamped-');
  await mkdir(path.join(root, 'industry'), { recursive: true });
  await writeFile(path.join(root, 'industry/final-app-definition.json'),
    JSON.stringify({ audience: 'tob', ...bill() }), 'utf8');

  const report = await capabilityReport(root);
  assert.notEqual(report.status, 'skip', '合同没被读到,这条测试什么都没验');
  assert.deepEqual(report.unstamped?.map(entry => entry.field), ['paidAt']);
  assert.match(report.unstampedCost ?? '', /sideEffects/u, '要说出那个键的名字,否则读者不知道去写什么');
});
