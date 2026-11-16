// 「我的X」这一页列出所有人的行 —— 说这句话的是**作者自己**，不是请求。
//
// `NOCODE_OWNERSHIP_SCOPE_MISSING` 原来只有一条入口：请求散文里的归属句
// (`ownershipSentences`)。而丢掉 D0 的那两份交付里散文一个字都没说 —— 判词逐字写的是
// 「授权员工的**我的事件**和指定员工的**我的分配事件**均返回全部事件，通知页也显示其他收件人
// 记录」，这两个名字是 payload 里 View 的 `title`。作者写下那四个字的时候已经声明了这一页的
// 行范围，只是没人读过这句声明，于是那道门的前置条件从未成立。
//
// 这份测试钉三件事：这条路能**独立**开口（不依赖散文）、它认得出真实语料用的那种写法、
// 以及它在该沉默的时候沉默 —— 最后一件是这条判据能不能留下的全部理由：错把一张共享目录
// 收窄成 `own` 会让整页清空，比不收窄更糟。

import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { allPacks, scratchDir } from './paths.mjs';
import { derivePrecheck } from '../scripts/derive-precheck.mjs';
import { ownershipTitledSurfaces } from '../scripts/row-scope.mjs';

async function findingsFor(payload, request) {
  const root = await scratchDir('nocode-titled-scope-');
  await mkdir(path.join(root, 'forge'), { recursive: true });
  await writeFile(path.join(root, 'forge/user-prompt.md'), request, 'utf8');
  return derivePrecheck(root, JSON.stringify(payload), { allowFieldLoss: true });
}
const findingWith = (findings, code) => findings.find(finding => finding.code === code) ?? null;

// 形状取自出厂包 `toc__appliance-repair-service-portal`：一页叫「我的维修工单」，
// 实体上没有任何角色声明行范围。
const payloadWith = (title, { scope = null } = {}) => ({
  appName: '维修服务',
  entities: [
    { name: 'RepairRequest', label: '维修工单', fields: [{ name: 'title', type: 'text' }] },
    { name: 'ServiceCatalogue', label: '服务目录', fields: [{ name: 'title', type: 'text' }] },
  ],
  views: [
    { id: 'mine', title, kind: 'List', entities: ['RepairRequest'], actions: [] },
    { id: 'catalogue', title: '服务目录', kind: 'List', entities: ['ServiceCatalogue'], actions: [] },
  ],
  roles: {
    defaultRole: 'customer',
    roles: {
      customer: {
        label: '客户',
        entities: {
          RepairRequest: { read: true, create: true, ...(scope ? { scope } : {}) },
          ServiceCatalogue: { read: true },
        },
      },
    },
  },
});

// 请求里**一句归属话都没有** —— 这正是那两份交付的形状。
const SILENT_REQUEST = '做一个家电维修服务门户，客户提交维修工单，师傅接单并回填结果，'
  + '后台维护服务目录与价格。';

test('请求没说、作者的标题说了 —— 这条路必须独立开口', async () => {
  const findings = await findingsFor(payloadWith('我的维修工单'), SILENT_REQUEST);
  const finding = findingWith(findings, 'NOCODE_OWNERSHIP_SCOPE_MISSING');
  assert.ok(finding, '散文沉默时这道门也必须响 —— 否则它要等的前置正是它要补的缺口');
  assert.equal(
    finding.severity,
    'block',
    '标题写着「我的」而契约里一条 `scope` 都没有，交付出去就是那一页列出所有人的行。'
    + `只报 warn 等于不拦：那份交付被判的是 D0 乘数。实际是 ${finding.severity}`,
  );
  // 拦下来时必须说得出是**哪一页**、哪个实体 —— 只说「缺 scope」作者得自己找。
  assert.deepEqual(
    finding.surfacesTitledAsOnePersons,
    [{ title: '我的维修工单', entity: 'RepairRequest' }],
  );
  assert.match(finding.headline, /「我的维修工单」/u);
  // 措辞不能把这一路说成「请求说」：作者会去请求里找一句不存在的话。
  assert.doesNotMatch(finding.headline, /^每人只看自己的：请求把\s*，/u);
});

test('那条 `scope` 一补上就放行 —— 拦的是缺声明', async () => {
  const findings = await findingsFor(payloadWith('我的维修工单', { scope: 'own' }), SILENT_REQUEST);
  assert.notEqual(
    findingWith(findings, 'NOCODE_OWNERSHIP_SCOPE_MISSING')?.severity,
    'block',
    '拦门必须是可通过的，否则它只是一道所有人学会 `--force` 过掉的门',
  );
});

test('标题里没有「我的」时一字不差地沉默', async () => {
  const findings = await findingsFor(payloadWith('全部维修工单'), SILENT_REQUEST);
  assert.equal(findingWith(findings, 'NOCODE_OWNERSHIP_SCOPE_MISSING'), null);
});

test('「我的市场」这类**地点**不算归属 —— 收窄它会把整页清空', async () => {
  // 出厂包 `j17-jaera` 真有这一页，实体是 `Product` / `Offer` —— 一张共享目录。
  // 上一轮「任意名词」的放宽版就是在这里误报的，而 `scope: "own"` 匹配的是服务端在 create 时
  // 盖的 `_ownerId`，种子行带的是 `system-initial-data`：收窄一张目录 = 交付一页空白。
  for (const title of ['我的市场', '我的主页', '我的空间']) {
    const findings = await findingsFor(payloadWith(title), SILENT_REQUEST);
    assert.equal(
      findingWith(findings, 'NOCODE_OWNERSHIP_SCOPE_MISSING'),
      null,
      `「${title}」是地点不是记录种类，不该被要求收窄`,
    );
  }
});

test('定语插在中间的写法要认 —— 旧写法在 80 个真实标题上只认得出 4 个', () => {
  const recognised = title => ownershipTitledSurfaces({
    views: [{ title, entities: ['X'] }],
  }).length === 1;
  // 全部取自本仓库两批语料里真实出现过的标题。
  for (const title of [
    '我的维修工单', '我的服务工单', '我的门诊预约', '我的试驾预约', '我的打样订单',
    '我的平台订单', '我的课程报名', '我的用工需求', '我的入园申请', '我的海运订舱申请',
    '我的合作咨询', '我的博客订阅', '我的设计委托', '我的研究参与登记', '我的订座',
    'My appointment requests', 'My enquiries',
  ]) assert.ok(recognised(title), `真实语料里的「${title}」没被认出`);
  // 刻意认不出的那些：地点、以及产品自己命名到无法判断的。
  for (const title of ['我的市场', '我的项目', '我的卡片', '我的作答与解释', '我的 RSVP']) {
    assert.ok(!recognised(title), `「${title}」是刻意漏报的那一档，不该被认出`);
  }
});

test('View 自己带 `query` 时跳过 —— 那是作者在 surface 上声明过收窄', () => {
  assert.equal(ownershipTitledSurfaces({
    views: [{ title: '我的维修工单', entities: ['X'], query: 'mine' }],
  }).length, 0);
});

// 出厂语料上的爆炸半径。钉的是量级而不是精确数字：语料会增减，而「16.8%」这个数字本身
// 不是要维护的东西 —— 要维护的是「它不是一道拦下大半个语料的门」。
test('出厂包上的爆炸半径在量级内', async () => {
  // `allPacks()` 而不是 `readdir` —— 装好的技能里 `precomputed/packs/` 被合成一条
  // `packs.jsonl.gz` 并删掉，自己遍历目录的测试在接收方那里是 ENOENT，或者更糟：
  // `.catch(() => [])` 把「语料读不到」印成「语料上没问题」。见 `tests/paths.mjs`。
  const packs = await allPacks();
  const SCOPE = new Set(['own', 'tenant']);
  const VERBS = ['read', 'update', 'delete'];
  let hit = 0;
  let total = 0;
  for (const pack of packs) {
    total += 1;
    const raw = pack?.roles?.roles ?? pack?.roles ?? {};
    const defs = Array.isArray(raw)
      ? raw.filter(row => row && typeof row === 'object')
      : Object.entries(raw)
        .filter(([role, def]) => role !== 'defaultRole' && def && typeof def === 'object')
        .map(([, def]) => def);
    const scoped = entity => defs.some(def => {
      const policy = def.entities?.[entity];
      if (!policy || typeof policy !== 'object') return false;
      return SCOPE.has(policy.scope)
        || VERBS.some(verb => typeof policy[verb] === 'string' && policy[verb].trim() !== '');
    });
    if (ownershipTitledSurfaces(pack).some(row => !scoped(row.entity))) hit += 1;
  }
  assert.ok(total > 400, `只读到 ${total} 个包，标定时是 417 个`);
  const share = hit / total;
  assert.ok(
    share > 0.05 && share < 0.3,
    `出厂语料上会开口的包占 ${(share * 100).toFixed(1)}%（${hit}/${total}），标定时是 16.8%。`
    + '低于 5% 说明词表被改窄到不再认得出真实写法；高于 30% 说明它变成了一道拦下大半个语料的门，'
    + '而那样的门只会教人加 `--force`。',
  );
});
