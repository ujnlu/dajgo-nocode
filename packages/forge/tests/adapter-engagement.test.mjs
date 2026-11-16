import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// engagement 三件事,执行而不是读源码:
// - 通知:notify → unreadCount → markRead 真的改了未读数;发件箱里发给账号的消息被镜像成通知;
//   审批的审计行被镜像给审批人角色的账号。
// - 审计查询:按实体 / 操作 / 操作人 / 时间范围筛得出来,游标翻页不重不漏,CSV 行会转义。
// - 配额:套餐记录上限一到,仓储 create 以 PRECONDITION_FAILED 拒;切档之后放行;mock 适配器
//   停在确认上,确认之后才生效。
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ADAPTER = path.join(HERE, '../../shared/ProviderAdapters/local-sqlite/server/manus-domain');

const unsupported = process.features.typescript
  ? false
  : 'this Node has no built-in TypeScript stripping (22.18+ / 23.6+)';

let repository = null;
let notifications = null;
let audit = null;
let quota = null;
let integrations = null;
let database = null;
let session = null;
let errors = null;

test.before(async () => {
  if (unsupported) return;
  process.env.APP_DATA_DIR = await mkdtemp(path.join(tmpdir(), 'forge-engagement-'));
  delete process.env.JWT_SECRET;
  register('./adapter-resolver.mjs', import.meta.url);
  ({ domainRepository: repository } = await import(path.join(ADAPTER, 'repository.ts')));
  notifications = await import(path.join(ADAPTER, 'notifications.ts'));
  audit = await import(path.join(ADAPTER, 'audit.ts'));
  quota = await import(path.join(ADAPTER, 'quota.ts'));
  integrations = await import(path.join(ADAPTER, 'integrations.ts'));
  ({ domainDatabase: database } = await import(path.join(ADAPTER, 'database.ts')));
  session = await import(path.join(ADAPTER, 'eval-session.ts'));
  errors = await import(path.join(ADAPTER, 'error.ts'));
});

test.after(async () => {
  if (unsupported) return;
  await rm(process.env.APP_DATA_DIR, { recursive: true, force: true }).catch(() => {});
});

const operator = { id: 'probe-operator', role: 'operator' };
const member = { id: 'probe-member', role: 'member' };

test('notify → unreadCount → list → markRead → markAllRead', { skip: unsupported }, () => {
  const account = 'acct-bell-1';
  assert.equal(notifications.unreadCount(account), 0);
  const first = notifications.notify({ accountId: account, title: '有人找你', body: '正文', link: '/inbox', kind: 'message' });
  const second = notifications.notify({ accountId: account, title: '第二条', kind: 'system' });
  assert.ok(first && second);
  assert.equal(notifications.notify({ accountId: account, title: '重复', dedupeKey: 'k1' }) !== null, true);
  assert.equal(notifications.notify({ accountId: account, title: '重复', dedupeKey: 'k1' }), null, 'dedupeKey 第二次要返回 null');
  assert.equal(notifications.unreadCount(account), 3);
  const page = notifications.listNotifications(account, { limit: 2 });
  assert.equal(page.items.length, 2);
  assert.ok(page.nextCursor, '还有一条,要给游标');
  const rest = notifications.listNotifications(account, { limit: 2, cursor: page.nextCursor });
  assert.equal(rest.items.length, 1);
  assert.equal(rest.nextCursor, null);
  const ids = new Set([...page.items, ...rest.items].map(item => item.id));
  assert.equal(ids.size, 3, '翻页不重不漏');
  assert.equal(notifications.markRead([first], 'somebody-else'), 0, '别人的账号标不了我的已读');
  assert.equal(notifications.markRead([first], account), 1);
  assert.equal(notifications.unreadCount(account), 2);
  assert.equal(notifications.listNotifications(account, { unreadOnly: true }).items.length, 2);
  assert.equal(notifications.markAllRead(account), 2);
  assert.equal(notifications.unreadCount(account), 0);
  assert.equal(notifications.unreadCount('acct-nobody'), 0, '别的账号看不见');
});

test('发件箱里发给账号 / 角色的消息镜像成通知,只镜像一次', { skip: unsupported }, () => {
  const before = notifications.unreadCount('acct-out-1');
  const id = integrations.enqueueOutbox([], {
    integration: 'chat', title: '任务到期', body: '明天',
    payload: { entity: 'Task', recordId: 'task-9', recipientIds: ['acct-out-1', 'acct-out-2'] },
  });
  assert.ok(id);
  const written = notifications.mirrorOutbox();
  assert.equal(written, 2, '两个收件人各一条');
  assert.equal(notifications.unreadCount('acct-out-1'), before + 1);
  assert.equal(notifications.mirrorOutbox(), 0, '游标之后没有新行');
  const item = notifications.listNotifications('acct-out-2').items[0];
  assert.equal(item.kind, 'message');
  assert.equal(item.link, 'record:Task/task-9');
  // 按角色:夹具契约没有评测账号,账号退到 persona-<role>。
  integrations.enqueueOutbox([], { integration: 'chat', title: '给操作员', body: '', payload: { recipientRoles: ['operator'] } });
  assert.equal(notifications.mirrorOutbox(), 1);
  assert.equal(notifications.listNotifications('persona-operator').items[0].title, '给操作员');
  // 没有收件人的运营消息不镜像给任何人。
  integrations.enqueueOutbox([], { integration: 'chat', title: '无人', body: '' });
  assert.equal(notifications.mirrorOutbox(), 0);
});

test('同一毫秒落库的发件箱行不会被跳过 —— 游标按插入序,不按 id', { skip: unsupported }, () => {
  // 这一条以前是抖的:12 次红 3 次。旧游标是 `(created_at, id)`,而 `manus_outbox` 的 id 是
  // `out_<毫秒 base36>_<8 位随机>` —— 同一毫秒里前缀相同,顺序由那 8 位随机决定。新行的随机串
  // 排在游标 id 之下时,`AND id > ?` 把它跳过,而游标只前进不回头:那条消息永远不镜像成通知,
  // 用户永远收不到,还不报错。所以这里不靠撞运气,直接把两行的 id 写成「后放的排在前面」。
  const at = 1893456000000;
  const put = (id, title) => database.prepare(
    `INSERT INTO manus_outbox (id, integration, kind, title, body, payload, created_at, updated_at)
     VALUES (?, 'chat', 'mock', ?, '', ?, ?, ?)`,
  ).run(id, title, JSON.stringify({ recipientIds: ['acct-same-ms'] }), at, at);

  put(`out_${at.toString(36)}_zzzzzzzz`, '先放的');
  assert.equal(notifications.mirrorOutbox(), 1, '第一行照常镜像,游标停在它上面');

  // 同一毫秒,但 id 严格小于游标里那个。
  put(`out_${at.toString(36)}_aaaaaaaa`, '后放的');
  assert.equal(notifications.mirrorOutbox(), 1, '同毫秒且 id 更小的行仍然要被镜像');
  assert.equal(
    notifications.listNotifications('acct-same-ms').items.map(item => item.title).sort().join(','),
    '先放的,后放的',
    '两条都要到账',
  );
  assert.equal(notifications.mirrorOutbox(), 0, '扫完之后不重复');
});

test('审批的审计行镜像给审批人角色;凑够人数后通知归属人;认不出政策的行跳过', { skip: unsupported }, () => {
  const created = repository.create('Task', { title: '待审批' }, operator);
  // 夹具契约没有审批规则:一条 approval: 行既不能崩,也不能乱发。
  database.prepare('INSERT INTO manus_audit (id, entity, record_id, action, actor_id, at, detail) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run('aud-approval-1', 'Task', created.id, 'approval:nonexistent', member.id, Date.now(), JSON.stringify({ policyId: 'nonexistent', state: 'pending' }));
  assert.equal(notifications.mirrorApprovals(), 0);
  assert.equal(notifications.mirrorApprovals(), 0, '游标前进了');
  assert.equal(typeof notifications.notifyAdministrators({ title: 'Webhook 连续失败', kind: 'webhook', dedupeKey: 'wh:1' }), 'number');
  assert.equal(notifications.notifyAdministrators({ title: 'Webhook 连续失败', kind: 'webhook', dedupeKey: 'wh:1' }), 0, '同一 dedupeKey 第二次一条都不写');
  assert.ok(notifications.listNotifications('persona-operator').items.some(item => item.kind === 'webhook'), '管理员角色收到了 webhook 提醒');
});

test('审计查询:筛选、时间范围、游标翻页、CSV 转义', { skip: unsupported }, () => {
  const start = Date.now();
  const a = repository.create('Task', { title: '审计甲' }, operator);
  const b = repository.create('Task', { title: '审计乙, "带引号"' }, operator);
  repository.update('Task', b.id, { title: '审计乙改' }, b.version, operator);
  const all = audit.queryAudit({ entity: 'Task', from: start, limit: 500 });
  assert.ok(all.items.length >= 3);
  assert.ok(all.items.every(item => item.entity === 'Task' && item.source === 'records'));
  const updates = audit.queryAudit({ entity: 'Task', action: 'update', from: start });
  assert.ok(updates.items.length >= 1 && updates.items.every(item => item.action === 'update'));
  assert.ok(updates.items.some(item => item.recordId === b.id));
  const byActor = audit.queryAudit({ actorId: 'nobody-here' });
  assert.equal(byActor.items.length, 0);
  const tooEarly = audit.queryAudit({ to: start - 60_000, entity: 'Task' });
  assert.ok(tooEarly.items.every(item => item.at <= start - 60_000));
  // 游标翻页不重不漏。
  const seen = new Set();
  let cursor;
  let pages = 0;
  do {
    const page = audit.queryAudit({ entity: 'Task', from: start, limit: 2, cursor });
    for (const item of page.items) { assert.ok(!seen.has(item.id), '翻页重复'); seen.add(item.id); }
    cursor = page.nextCursor;
    pages += 1;
  } while (cursor && pages < 50);
  assert.equal(seen.size, all.items.length);
  assert.ok(all.items.some(item => item.recordId === a.id));
  // CSV。
  const csv = audit.exportAuditCsv({ entity: 'Task', from: start });
  assert.equal(csv.rows, all.items.length);
  const lines = csv.text.split('\r\n').filter(Boolean);
  assert.equal(lines[0].replace('﻿', ''), audit.CSV_HEADER.join(','));
  // 明细列装的是 JSON,标题里的引号在那里已经是 `\"`,所以行文本里找不到裸的 `""带引号""` ——
  // 那是断言从前的假设,不是导出的毛病。真正要钉的是 RFC 4180 本身:含引号的格子整格被引号包住,
  // 且格内每个引号加倍,读回来与原值逐字相等。
  const quoted = lines.find(line => line.includes('带引号'));
  assert.ok(quoted, '导出里应当有那条带引号的记录');
  const detail = quoted.slice(quoted.indexOf(',"{'), quoted.length).slice(1);
  assert.ok(detail.startsWith('"') && detail.endsWith('"'), '含引号的格子整格要被引号包住');
  assert.equal(JSON.parse(detail.slice(1, -1).replace(/""/gu, '"')).title, '审计乙, "带引号"',
    '读回来要与原值逐字相等');
  assert.ok(audit.csvLine({ id: '1', source: 'records', entity: 'T', recordId: '=cmd()', action: 'a', actorId: 'b', at: 0, detail: '{}' }).includes("'=cmd()"), '公式前缀要垫撇号');
  const facets = audit.auditFacets();
  assert.ok(facets.entities.includes('Task') && facets.actions.includes('create') && facets.actors.includes(operator.id));
});

test('审计导出路由:无票 401、非管理员 403、管理员 200 且是 CSV', { skip: unsupported }, () => {
  const routes = new Map();
  audit.registerAuditRoutes({ get: (route, handler) => routes.set(route, handler) });
  const handler = routes.get('/api/audit/export.csv');
  assert.ok(handler);
  function call(headers, query = {}) {
    const out = { status: 200, headers: {}, body: '' };
    const res = {
      status(code) { out.status = code; return res; },
      setHeader(name, value) { out.headers[name.toLowerCase()] = value; },
      write(chunk) { out.body += chunk; },
      end(chunk) { if (chunk) out.body += chunk; },
      json(body) { out.body = JSON.stringify(body); },
    };
    handler({ headers, query }, res);
    return out;
  }
  assert.equal(call({}).status, 401);
  const memberTicket = session.mintEvalSession(member);
  assert.equal(call({ authorization: `Bearer ${memberTicket}` }).status, 403);
  const adminTicket = session.mintEvalSession(operator);
  const ok = call({ 'x-manus-test-persona': `${adminTicket}:operator` }, { entity: 'Task' });
  assert.equal(ok.status, 200);
  assert.match(ok.headers['content-type'], /text\/csv/u);
  assert.ok(ok.body.includes('record_id'));
  assert.ok(ok.body.split('\r\n').length > 2, '有数据行');
});

test('配额:记录上限一到 create 以 PRECONDITION_FAILED 拒;切档后放行;mock 停在确认上', { skip: unsupported }, () => {
  const used = quota.usedRecords();
  quota.upsertPlan({ id: 'tiny', name: 'Tiny', seatLimit: 1, recordLimit: used + 1, storageLimitBytes: 0, features: {}, priceNote: '' });
  assert.equal(quota.changePlan('tiny', 'manual').status, 'applied');
  assert.equal(quota.currentPlan().id, 'tiny');
  assert.equal(quota.quotaCheck('records').ok, true, '还剩一条');
  repository.create('Task', { title: '最后一条' }, operator);
  const check = quota.quotaCheck('records');
  assert.equal(check.ok, false);
  assert.equal(check.used, used + 1);
  assert.equal(check.limit, used + 1);
  assert.match(check.message, /Tiny/u);
  assert.throws(() => repository.create('Task', { title: '装不下的' }, operator),
    error => error instanceof errors.DomainRepositoryError && error.code === 'PRECONDITION_FAILED' && /Tiny/u.test(error.message));
  assert.equal(quota.usedRecords(), used + 1, '被拒的那条没有落行');
  assert.equal(quota.quotaCheck('storage', { extraBytes: 10 }).ok, false, 'storage 上限 0');
  // 席位:账号模块在场时它说了算,**包括 0** —— 一份还没邀请过任何人的产品用掉的席位真的是 0,
  // 而这是「邀请第一个人」唯一说得通的答案(退到「契约有几个角色」会让 Free 档在第一封邀请之前
  // 就满)。所以这里钉的是上限被读到了,以及零席位时不拦人。
  const seats = quota.quotaCheck('users');
  assert.equal(seats.limit, 1, '上限来自套餐');
  assert.equal(seats.ok, true, '一个账号都还没有,不该拦住第一封邀请');
  quota.upsertPlan({ id: 'tiny', name: 'Tiny', seatLimit: 0, recordLimit: used + 1, storageLimitBytes: 0, features: {}, priceNote: '' });
  assert.equal(quota.quotaCheck('users').ok, false, '席位 0 的套餐一个人都装不下');
  quota.upsertPlan({ id: 'tiny', name: 'Tiny', seatLimit: 1, recordLimit: used + 1, storageLimitBytes: 0, features: {}, priceNote: '' });
  // mock:先停在确认上,套餐没变;确认后才变。
  const pending = quota.changePlan('pro', 'mock');
  assert.equal(pending.status, 'pending');
  assert.equal(quota.currentPlan().id, 'tiny');
  assert.equal(quota.getSubscription().pendingChange.planId, 'pro');
  assert.throws(() => quota.confirmPlanChange('mock_wrong'), /No pending plan change/u);
  quota.confirmPlanChange(pending.confirmationId);
  assert.equal(quota.currentPlan().id, 'pro');
  assert.equal(quota.getSubscription().pendingChange, null);
  const created = repository.create('Task', { title: '放行了' }, operator);
  assert.ok(created.id);
  assert.equal(quota.quotaCheck('records').limit, null, 'pro 无上限');
  assert.throws(() => quota.changePlan('pro', 'stripe'), /placeholder/u);
  assert.throws(() => quota.changePlan('no-such-plan'), /Unknown plan/u);
  assert.equal(quota.quotaStatus().plans.map(plan => plan.id).includes('free'), true);
});
