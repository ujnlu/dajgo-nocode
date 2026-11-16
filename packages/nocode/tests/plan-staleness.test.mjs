// redomain 之后，种子计划被原样抬到新应用里，`fixtures --apply` 答 `not-required`，而记录描述
// 的是上一版领域。实测那趟里，运行自己看出来了，然后手打了两次 `rm industry/fixture-plan.json`
// —— 对着 `smoke` 的回放和 `row-visibility` 都要读的那个文件，而且技能正文还写着别去动它。
//
// 这里钉两件事：过期是能被读出来的（不是靠人眼），以及重规划有一条受支持的路。
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { scratchDir } from './paths.mjs';
import { SUPERSEDED_PLAN, fixtures, planStaleness } from '../scripts/fixtures.mjs';

const definition = fields => ({
  app: {
    locale: 'zh-CN',
    entities: [{ name: 'Order', label: '订单', primaryField: 'customerName', fields }],
  },
});
const plan = records => ({
  entities: [{ entity: 'Order', identityField: 'customerName', mode: 'initial-data', records }],
});

test('闭集换掉之后，旧值会被点名', () => {
  const stale = planStaleness(
    definition([
      { name: 'customerName', label: '客户姓名', type: 'text' },
      { name: 'status', label: '状态', type: 'text', required: true, options: [{ value: '已办结' }] },
    ]),
    plan([{ customerName: '赵敏', status: '待补充' }]),
  );
  assert.ok(stale, '「待补充」对裸文本合法，对新的 options 不合法');
  assert.deepEqual(stale.outsideOptions, [{ entity: 'Order', field: 'status', values: ['待补充'] }]);
  assert.match(stale.decide, /--apply --replan/u, '要说出那条受支持的命令');
});

test('新增的、生成器会填的字段，一条记录都没带，也算过期', () => {
  const stale = planStaleness(
    definition([
      { name: 'customerName', label: '客户姓名', type: 'text' },
      { name: 'mealPeriod', label: '餐段', type: 'text', options: [{ value: '午市' }, { value: '晚市' }] },
    ]),
    plan([{ customerName: '赵敏' }]),
  );
  assert.deepEqual(stale.missing, [{ entity: 'Order', field: 'mealPeriod', records: 1 }]);
});

test('生成器本来就填不了的字段缺席，不报——那是诚实的空列，不是过期', () => {
  const stale = planStaleness(
    definition([
      { name: 'customerName', label: '客户姓名', type: 'text' },
      { name: 'attachment', label: '附件', type: 'file' },
    ]),
    plan([{ customerName: '赵敏' }]),
  );
  assert.equal(stale, null);
});

test('计划与契约一致时保持安静', () => {
  const stale = planStaleness(
    definition([{ name: 'customerName', label: '客户姓名', type: 'text' }]),
    plan([{ customerName: '赵敏' }]),
  );
  assert.equal(stale, null);
});

test('--replan 不带 --apply 会被拒，并说出正确的写法', async () => {
  const root = await scratchDir('replan-');
  const result = await fixtures(root, { replan: true });
  assert.equal(result.status, 'blocked');
  assert.equal(result.stage, 'replan');
  assert.match(result.decide, /--apply --replan/u);
});

test('--replan 把旧计划挪走而不是删掉', async () => {
  const root = await scratchDir('replan-apply-');
  const appRoot = path.join(root, 'generated-app');
  await mkdir(path.join(appRoot, 'industry'), { recursive: true });
  await writeFile(path.join(appRoot, 'industry/fixture-plan.json'), JSON.stringify(plan([{ customerName: '赵敏' }])));
  // forge 在这个空壳上会失败，`--replan` 让位这一步在那之前跑完，也应该已经落盘。
  await fixtures(root, { apply: true, replan: true }).catch(() => null);
  const kept = await readFile(path.join(appRoot, SUPERSEDED_PLAN), 'utf8');
  assert.match(kept, /赵敏/u, '上一版答案要留得下来');
});
