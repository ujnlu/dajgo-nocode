// 浏览器通知是契约指不到的副作用:只有 smoke 在真页面上看到「请求了许可 + 记入 watch + 推进后真构造了
// Notification」三件事,那几句需求才拿到 success-persisted。这里钉纯函数的两半与源码的三处接线。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bankableNotificationProbes, notificationProbePlan } from '../scripts/lib/receipt-prober.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const ledger = { requirements: [
  { id: 'r-ask', state: 'needs-ai', family: 'workflow', text: '**通知模块**：注册车辆时请求通知权限，状态变为 Listo 时触发浏览器通知' },
  { id: 'r-api', state: 'needs-ai', family: 'workflow', text: '**浏览器通知**：使用 Notification API，需请求权限' },
  { id: 'r-other', state: 'needs-ai', family: 'workflow', text: '老板在 Kanban 看板中将车辆标记为 Entregado' },
  { id: 'r-done', state: 'proved', family: 'workflow', text: '状态变为 Listo 时收到通知' },
] };

test('只挑 needs-ai 里说浏览器通知的句子', () => {
  assert.deepEqual(notificationProbePlan(ledger), [{ kind: 'notification', requirementIds: ['r-ask', 'r-api'] }]);
  assert.deepEqual(notificationProbePlan({ requirements: [] }), []);
});

test('三件事都成立的一次观察才入账,而且绑到计划里每一句', () => {
  const plan = notificationProbePlan(ledger);
  const pass = { kind: 'notification', status: 'pass', asked: true, watched: true, notified: true };
  assert.deepEqual(bankableNotificationProbes(plan, [{ kind: 'mutation', status: 'pass' }, pass]),
    [{ requirementId: 'r-ask', receipts: ['success-persisted'] }, { requirementId: 'r-api', receipts: ['success-persisted'] }]);
  for (const partial of [
    { ...pass, asked: false }, { ...pass, watched: false }, { ...pass, notified: false }, { ...pass, status: 'skip' },
  ]) assert.deepEqual(bankableNotificationProbes(plan, [partial]), [], JSON.stringify(partial));
  assert.deepEqual(bankableNotificationProbes([], [pass]), []);
});

test('三处接线都在:页面听 tick、smoke 装 spy 并在创建之后探、探针结果入账', async () => {
  const renderer = await readFile(path.join(ROOT, 'template-fragment/structures/record-notifications.ts'), 'utf8');
  assert.match(renderer, /addEventListener\('nocode:notifications-tick'/u);
  assert.match(renderer, /removeEventListener\('nocode:notifications-tick'/u, '卸载时要摘掉,不然每次路由换页多一个监听');
  const smoke = await readFile(path.join(ROOT, 'scripts/smoke.mjs'), 'utf8');
  assert.match(smoke, /context\.addInitScript\(NOTIFICATION_SPY\)/u);
  assert.match(smoke, /window\.__nocodeNotificationPermissionAsked = true/u);
  assert.match(smoke, /runNotificationProbe\(page, url, result, \{ contract, credentials, stateMachines \}\)/u);
  assert.match(smoke, /new Event\('nocode:notifications-tick'\)/u);
  assert.match(smoke, /bankableNotificationProbes\(prober\.notificationProbePlan\(report\?\.ledger\), results\)/u);
});
