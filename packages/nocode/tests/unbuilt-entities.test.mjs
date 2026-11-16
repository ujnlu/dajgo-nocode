import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { capabilityGaps } from '../scripts/capability-coverage.mjs';
import { capabilityReport } from '../scripts/verify.mjs';
import { scratchDir } from './paths.mjs';

// 请求点名要的实体,建了表、建了 tRPC router,一个页面都没有。
//
// 实测的那一趟:「一个社区养老院的运营管理系统:管理住户档案、护理记录、床位分配、家属探视
// 预约和月度账单」——`Resident`(长者档案)在 contract 里、在 domain API 里、不在任何一个
// View 上。整条流水线给它的唯一一行是 `actions` 门的一条 warn,而那条 warn 的 decide 写着
// 「a pack supplement the request never asked for is allowed to stay unused」:同一句话盖住
// 了 6 个实体,对其中 5 个是对的,对 `Resident` 是完全错的。
//
// 两件事 forge 早就写下来了,只是从没被放在一起读过——`forge/brief.json` 的每个实体都带
// `provenance`(prompt / pack-supplement),而有没有 View 是这份 contract 上的算术。改之前
// 在整个技能里 grep `provenance` 只有一处命中,还是别的词的注释。
const contractWith = (entities, views, roles = {}) => ({
  audience: 'tob',
  app: { name: 'x', entities, views, roles, defaultRole: 'staff' },
});

test('请求点名、却没有任何 View 的实体被单独报出来', () => {
  const { unbuilt } = capabilityGaps(
    contractWith(
      [{ name: 'Resident', label: '长者档案' }, { name: 'Bed', label: '床位' },
        { name: 'AuditLog', label: '审计日志' }],
      [{ id: 'bed-board', entity: 'Bed', actions: ['create', 'update'] }],
    ),
    { provenance: { Resident: 'prompt', Bed: 'prompt', AuditLog: 'pack-supplement' } },
  );
  assert.deepEqual(unbuilt.map(entry => entry.entity), ['Resident'],
    'Bed 有页面,AuditLog 不是请求点名的——只有 Resident 两个条件都成立');
  assert.match(unbuilt[0].fix, /nocode extend/u);
});

test('语料常态不受影响:pack 补充的实体没有页面不算缺陷', () => {
  // 这是 `unsurfaced` 那条注释里那 307 个实体。它们没有页面是产品决定,把它们一起报出来
  // 会让这条发现和 `unsurfaced` 一样变成「大家学会用 --force 通过」的门。
  const { unbuilt } = capabilityGaps(
    contractWith([{ name: 'AuditLog' }, { name: 'Webhook' }], []),
    { provenance: { AuditLog: 'pack-supplement', Webhook: 'pack-supplement' } },
  );
  assert.deepEqual(unbuilt, []);
});

test('只读页面也是页面', () => {
  // 判据必须是「有没有 View」,不是「有没有带写动词的 View」。函数里现成的
  // `declaredByEntity` 只收有 actions 的 View,拿它当判据会把一个只读列表页判成没建。
  const { unbuilt } = capabilityGaps(
    contractWith([{ name: 'Resident', label: '长者档案' }],
      [{ id: 'resident-list', entity: 'Resident' }]),
    { provenance: { Resident: 'prompt' } },
  );
  assert.deepEqual(unbuilt, []);
});

test('多实体 View 的每个实体都算建过', () => {
  const { unbuilt } = capabilityGaps(
    contractWith([{ name: 'Resident' }, { name: 'Bed' }],
      [{ id: 'dash', entities: ['Resident', 'Bed'] }]),
    { provenance: { Resident: 'prompt', Bed: 'prompt' } },
  );
  assert.deepEqual(unbuilt, []);
});

test('拿不到 provenance 时这个问题不被问,而不是被猜', () => {
  const { unbuilt, unsurfaced, undrawable } = capabilityGaps(
    contractWith([{ name: 'Resident' }], []),
  );
  assert.deepEqual(unbuilt, [], '没有来源信息就答不了「请求有没有点名它」');
  assert.ok(Array.isArray(unsurfaced) && Array.isArray(undrawable), '另外两个问题照常回答');
});

test('请求来源跟着缺失的动作进入评分报告', () => {
  const template = { name: 'Template', label: '模板' };
  const roles = {
    defaultRole: 'admin',
    roles: { admin: { entities: { Template: {
      read: true, create: true, update: true, delete: true,
    } } } },
  };
  const { unsurfaced, undrawable } = capabilityGaps(
    contractWith([template], [
      { id: 'template-list', type: 'List', entity: 'Template', actions: ['create', 'update'] },
      { id: 'template-form', type: 'Form', entity: 'Template', actions: ['create', 'update'] },
    ], roles),
    { provenance: { Template: 'prompt' } },
  );
  assert.ok(unsurfaced.length > 0, 'fixture did not produce an unsurfaced action');
  assert.ok(undrawable.length > 0, 'fixture did not produce an undrawable action');
  assert.ok(unsurfaced.every(entry => entry.provenance === 'prompt'));
  assert.ok(undrawable.every(entry => entry.provenance === 'prompt'));
});

// 接线本身。上面五条测的是判据,这条测的是判据拿不拿得到它要的那份事实——这个仓库里
// 「上游算出来了、下游没读」正是反复出现的那一类缺陷,而它每次都能让所有单元测试保持绿。
test('capabilityReport 真的从 brief.json 里读到 provenance', async () => {
  const runRoot = await scratchDir('nocode-unbuilt-');
  const appRoot = path.join(runRoot, 'generated-app');
  await mkdir(path.join(appRoot, 'industry'), { recursive: true });
  await mkdir(path.join(appRoot, 'client/src/pages/views'), { recursive: true });
  await mkdir(path.join(runRoot, 'forge'), { recursive: true });
  await writeFile(path.join(appRoot, 'industry/final-app-definition.json'), JSON.stringify(
    contractWith(
      [{ name: 'Resident', label: '长者档案' }, { name: 'Bed', label: '床位' }],
      [{ id: 'bed-board', label: '床位', route: '/bed', entity: 'Bed' }],
    ),
  ));
  await writeFile(path.join(appRoot, 'client/src/pages/views/bed-board.tsx'),
    'import { ViewRenderer } from \'@/components/structures/view-renderer\';\n'
    + 'export default function Page() { return <ViewRenderer viewId="bed-board" />; }\n');
  await writeFile(path.join(runRoot, 'forge/brief.json'), JSON.stringify({
    domain: {
      entities: [
        { name: 'Resident', label: '长者档案', provenance: 'prompt', rendered: false },
        { name: 'Bed', label: '床位', provenance: 'prompt', rendered: true },
      ],
    },
  }));

  const report = await capabilityReport(appRoot);
  assert.deepEqual((report.unbuilt ?? []).map(entry => entry.entity), ['Resident'],
    `brief.json 就在 ${path.join(runRoot, 'forge')},读不到它这条发现永远是空的:${JSON.stringify(report)}`);
  assert.match(report.unbuiltCost, /长者档案/u, '报告要说出是哪个实体,不只是一个数字');
});

test('没有 brief.json 时不报,也不抛', async () => {
  const appRoot = await scratchDir('nocode-nobrief-');
  await mkdir(path.join(appRoot, 'industry'), { recursive: true });
  await mkdir(path.join(appRoot, 'client/src/pages/views'), { recursive: true });
  await writeFile(path.join(appRoot, 'industry/final-app-definition.json'), JSON.stringify(
    contractWith([{ name: 'Resident' }], []),
  ));
  const report = await capabilityReport(appRoot);
  assert.equal(report.unbuilt, undefined);
});
