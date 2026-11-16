// 一条对外集成从载荷走到服务端和浏览器,中间四层每一层都可能把它悄悄丢掉。
//
// 每一层都是白名单式逐键重建 —— `derive` 的 app 对象、`domain-plan.mjs` 的 plan、
// `open-shell.mjs` 的 `projectContract`、以及 brief 读的那份 bundle。`currency` 和
// `evalAccess` 各自在这条链上被丢过一次,两次的样子都一样:运行时早就有,而载荷说不出来,于是
// 产品永远没有,且没有任何东西会喊。
//
// 所以这一趟按整条链跑,不按单层测:一层丢了,这个文件红,而不是等到交付评审再说
// 「外部集成与可扩展性 0.46」。
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { deriveDomain } from '../scripts/derive-domain.mjs';
import { projectContract } from '../scripts/open-shell.mjs';
import { bundleFromPackDefinition } from '../scripts/precompute.mjs';

const INTEGRATIONS = [
  { id: 'feishu-todo', kind: 'feishu_todo', label: '飞书待办', config: { appIdEnv: 'FEISHU_APP_ID', appSecretEnv: 'FEISHU_APP_SECRET' } },
  { id: 'ops-webhook', kind: 'webhook', label: '运维通知', config: { urlEnv: 'OPS_WEBHOOK_URL' } },
];
const REMINDERS = [{
  id: 'contract-expiry',
  entity: 'Contract',
  dateField: 'expiresAt',
  offsetDays: -7,
  integration: 'feishu-todo',
  title: '{{code}} 还有 7 天到期',
  unless: { field: 'status', values: ['已归档'] },
}];

const payload = () => ({
  name: '合同台账',
  locale: 'zh-CN',
  entities: [{
    name: 'Contract',
    label: '合同',
    primaryField: 'code',
    stateField: 'status',
    fields: [
      { name: 'code', label: '合同编号', type: 'text', required: true },
      { name: 'expiresAt', label: '到期日', type: 'date' },
      {
        name: 'status', label: '状态', type: 'status',
        options: [{ value: '生效中' }, { value: '已归档' }],
        transitions: [{ from: '生效中', to: '已归档', label: '归档' }],
      },
    ],
  }],
  integrations: INTEGRATIONS,
  reminders: REMINDERS,
});

async function derived() {
  const appRoot = await mkdtemp(path.join(tmpdir(), 'forge-outbound-'));
  await mkdir(path.join(appRoot, 'forge'), { recursive: true });
  await writeFile(path.join(appRoot, 'forge/brief.json'),
    JSON.stringify({ domain: { generationLocale: { locale: 'zh-CN', currency: 'CNY' } } }));
  const authored = await deriveDomain(appRoot, payload(), { prompt: '合同台账,合同到期前 7 天通过飞书提醒负责人' });
  const definition = JSON.parse(await readFile(path.join(authored.packDir, 'app-definition.json'), 'utf8'));
  return definition.app ?? definition;
}

test('derive 把两条声明写进它落盘的那份合同', async () => {
  const app = await derived();
  assert.deepEqual(app.integrations?.map(item => item.id), ['feishu-todo', 'ops-webhook']);
  assert.equal(app.reminders?.[0]?.dateField, 'expiresAt');
  assert.equal(app.reminders?.[0]?.offsetDays, -7);
});

test('编译进服务端 plan 时,凭证不进契约,只进环境变量名', async () => {
  const { compileDomainPlan } = await import(
    '../../shared/scripts/domain-plan.mjs');
  const plan = compileDomainPlan({ app: await derived() });
  const feishu = plan.integrations.find(item => item.id === 'feishu-todo');
  assert.equal(feishu.kind, 'feishu_todo');
  assert.deepEqual(feishu.config, { appIdEnv: 'FEISHU_APP_ID', appSecretEnv: 'FEISHU_APP_SECRET' });
  assert.equal(plan.reminders[0].entity, 'Contract');
  assert.equal(plan.reminders[0].offsetDays, -7);
  assert.deepEqual(plan.reminders[0].unless, { field: 'status', values: ['已归档'] });
});

test('编译器只放行环境变量名那几个键,写死的值进不去', async () => {
  const { compileDomainPlan } = await import(
    '../../shared/scripts/domain-plan.mjs');
  const app = await derived();
  app.integrations = [{ id: 'leaky', kind: 'webhook', config: { urlEnv: 'OK_URL', token: 'sk-live-1234', url: 'https://hooks/x' } }];
  const plan = compileDomainPlan({ app });
  assert.deepEqual(plan.integrations[0].config, { urlEnv: 'OK_URL' },
    '一份契约是提交进仓库的东西,凭证写进去不会有任何东西喊');
});

test('声明不全的提醒被滤掉,而不是编译成一条永不触发的', async () => {
  const { compileDomainPlan } = await import(
    '../../shared/scripts/domain-plan.mjs');
  const app = await derived();
  app.reminders = [
    ...REMINDERS,
    { id: 'no-entity', dateField: 'x', integration: 'feishu-todo' },
    { id: 'no-date', entity: 'Contract', integration: 'feishu-todo' },
    { id: 'no-channel', entity: 'Contract', dateField: 'expiresAt' },
  ];
  assert.deepEqual(compileDomainPlan({ app }).reminders.map(item => item.id), ['contract-expiry']);
});

test('浏览器拿得到集成的名字,拿不到它的配置', async () => {
  const contract = projectContract({ app: await derived() });
  assert.deepEqual(contract.integrations.map(item => item.label), ['飞书待办', '运维通知']);
  for (const integration of contract.integrations) {
    assert.equal(integration.config, undefined, '环境变量名是部署的事,不该打包进浏览器');
  }
  assert.equal(contract.reminders[0].label, '{{code}} 还有 7 天到期');
  assert.equal(contract.reminders[0].offsetDays, -7);
});

test('brief 读的那份 bundle 也带着它们', async () => {
  // 一个 brief 不说的能力,在写页面的时候是看不见的 —— 与 `photographs` 同一类失败,
  // 也正是刚修掉的 `availableCommands`(编译出来、没人读)那一类。
  const bundle = bundleFromPackDefinition('tob/contract-ledger', { app: await derived() }, null, null, []);
  assert.deepEqual(bundle.integrations.map(item => item.kind), ['feishu_todo', 'webhook']);
  assert.equal(bundle.reminders[0].entity, 'Contract');
  assert.equal(bundle.reminders[0].dateField, 'expiresAt');
});

test('一条都不声明的产品照常走完,不多出空键的噪音', async () => {
  const { compileDomainPlan } = await import(
    '../../shared/scripts/domain-plan.mjs');
  const app = await derived();
  delete app.integrations;
  delete app.reminders;
  const plan = compileDomainPlan({ app });
  assert.deepEqual(plan.integrations, []);
  assert.deepEqual(plan.reminders, []);
  assert.deepEqual(projectContract({ app }).integrations, []);
});
