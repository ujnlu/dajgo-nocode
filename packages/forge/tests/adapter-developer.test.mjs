import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 开发者接口:API key、REST、Webhook —— 执行而不是读源码。
//
// 要证的都只有跑起来才证得了:一把 key 拿到的是不是它绑的角色的授权(无权角色 403)、限流
// 是不是真的 429、一次仓储写入是不是真的变成了一条签过名的投递、失败是不是按退避重试、
// 重放是不是同一份 payload 再发一次。REST 不起 Express:`handleRestRequest` 收的是折平的
// 请求形状,Express 那层只是翻译。
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ADAPTER = path.join(HERE, '../../shared/ProviderAdapters/local-sqlite/server/manus-domain');

const unsupported = process.features.typescript
  ? false
  : 'this Node has no built-in TypeScript stripping (22.18+ / 23.6+)';

let repository = null;
let apiKeys = null;
let rest = null;
let webhooks = null;
let database = null;

test.before(async () => {
  if (unsupported) return;
  process.env.APP_DATA_DIR = await mkdtemp(path.join(tmpdir(), 'forge-developer-'));
  delete process.env.JWT_SECRET;
  register('./adapter-resolver.mjs', import.meta.url);
  ({ domainRepository: repository } = await import(path.join(ADAPTER, 'repository.ts')));
  ({ domainDatabase: database } = await import(path.join(ADAPTER, 'database.ts')));
  apiKeys = await import(path.join(ADAPTER, 'api-keys.ts'));
  rest = await import(path.join(ADAPTER, 'rest-api.ts'));
  webhooks = await import(path.join(ADAPTER, 'webhooks.ts'));
});

test.after(async () => {
  if (unsupported) return;
  await rm(process.env.APP_DATA_DIR, { recursive: true, force: true }).catch(() => {});
});

const operator = { id: 'probe-operator', role: 'operator' };

/** 一次 REST 调用,返回 `{ status, headers, body }`。 */
async function call(method, url, { key, body, headers = {} } = {}) {
  const [pathname, search = ''] = url.split('?');
  const query = Object.fromEntries(new URLSearchParams(search));
  return rest.handleRestRequest({
    method, path: pathname, query, body,
    headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), ...headers },
  });
}

let operatorSecret = '';
let operatorKey = null;

test('a key is issued once in clear, stored hashed, listed by prefix', { skip: unsupported }, () => {
  const issued = apiKeys.createApiKey({ name: 'CI', role: 'operator', createdBy: operator.id });
  operatorSecret = issued.secret;
  operatorKey = issued.key;
  assert.match(issued.secret, /^mk_[A-Za-z0-9_-]{32}$/u);
  assert.equal(issued.key.prefix, issued.secret.slice(0, 10));
  assert.equal(issued.key.rateLimit, 600, 'default 600 per minute');
  const listed = apiKeys.listApiKeys();
  assert.equal(listed.length, 1);
  assert.ok(!Object.values(listed[0]).includes(issued.secret), 'the clear key must not be readable back');
  const stored = database.prepare('SELECT key_hash FROM manus_api_keys WHERE id = ?').get(issued.key.id);
  assert.equal(stored.key_hash, apiKeys.hashApiKey(issued.secret));
  assert.equal(apiKeys.resolveApiKey(issued.secret).ok, true);
  assert.deepEqual(apiKeys.resolveApiKey('mk_nope'), { ok: false, reason: 'invalid' });
  assert.throws(() => apiKeys.createApiKey({ name: 'x', role: 'no-such-role', createdBy: operator.id }), /Unknown role/u);
});

test('the catalogue and the OpenAPI document are public and describe the contract', { skip: unsupported }, async () => {
  const catalogue = await call('GET', '/api/v1');
  assert.equal(catalogue.status, 200);
  const task = catalogue.body.entities.find(entity => entity.name === 'Task');
  assert.ok(task, 'Task is listed');
  assert.equal(task.path, '/api/v1/Task');
  assert.ok(task.fields.some(field => field.name === 'title'));
  assert.ok(task.transitions.some(transition => transition.to === 'done'));
  const openapi = await call('GET', '/api/v1/openapi.json');
  assert.equal(openapi.status, 200);
  assert.equal(openapi.body.openapi, '3.0.3');
  assert.ok(openapi.body.paths['/api/v1/Task'].get);
  assert.ok(openapi.body.paths['/api/v1/Task/{id}'].patch);
  assert.ok(openapi.body.paths['/api/v1/Task/{id}/transition'].post);
  assert.ok(openapi.body.components.schemas.Task.properties.title);
  assert.deepEqual(rest.restOpenApiDocument().paths, openapi.body.paths);
});

test('no key, a wrong key, a disabled key and an expired key are all 401', { skip: unsupported }, async () => {
  assert.equal((await call('GET', '/api/v1/Task')).status, 401);
  const wrong = await call('GET', '/api/v1/Task', { key: 'mk_' + 'a'.repeat(32) });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.body.error.code, 'UNAUTHORIZED');
  assert.equal(wrong.headers['WWW-Authenticate'], 'Bearer');
  const disabled = apiKeys.createApiKey({ name: 'off', role: 'operator', createdBy: operator.id });
  apiKeys.updateApiKey(disabled.key.id, { enabled: false });
  assert.match((await call('GET', '/api/v1/Task', { key: disabled.secret })).body.error.message, /disabled/u);
  const expiring = apiKeys.createApiKey({ name: 'short', role: 'operator', createdBy: operator.id, expiresAt: Date.now() + 1000 });
  const expired = await rest.handleRestRequest({ method: 'GET', path: '/api/v1/Task', query: {}, headers: { authorization: `Bearer ${expiring.secret}` } }, Date.now() + 5000);
  assert.match(expired.body.error.message, /expired/u);
});

let created = null;

test('list, create, read, update, transition and delete all go through the repository', { skip: unsupported }, async () => {
  const before = await call('GET', '/api/v1/Task', { key: operatorSecret });
  assert.equal(before.status, 200);
  assert.ok(Array.isArray(before.body.data));
  assert.equal(before.headers['X-RateLimit-Limit'], '600');

  const post = await call('POST', '/api/v1/Task', { key: operatorSecret, body: { title: 'REST 建的任务', headcount: 3 } });
  assert.equal(post.status, 201, JSON.stringify(post.body));
  created = post.body.data;
  assert.equal(created.title, 'REST 建的任务');
  assert.equal(created.status, 'pending');
  assert.equal(post.headers.Location, `/api/v1/Task/${created.id}`);
  // 仓储盖的归属:这把 key 的身份
  const stored = repository.rows('Task').find(row => row.id === created.id);
  assert.equal(stored._ownerId, `api-key:${operatorKey.id}`);

  const listed = await call('GET', `/api/v1/Task?status=pending&limit=1`, { key: operatorSecret });
  assert.equal(listed.status, 200);
  assert.equal(listed.body.data.length, 1);
  assert.equal(listed.body.page.limit, 1);
  const filtered = await call('GET', `/api/v1/Task?filter[title]=REST 建的任务`, { key: operatorSecret });
  assert.deepEqual(filtered.body.data.map(row => row.id), [created.id]);
  const searched = await call('GET', `/api/v1/Task?q=REST`, { key: operatorSecret });
  assert.ok(searched.body.data.some(row => row.id === created.id));

  const one = await call('GET', `/api/v1/Task/${created.id}`, { key: operatorSecret });
  assert.equal(one.status, 200);
  assert.equal(one.body.data.id, created.id);

  const stale = await call('PATCH', `/api/v1/Task/${created.id}`, { key: operatorSecret, body: { title: '改过', version: 99 } });
  assert.equal(stale.status, 409, 'a wrong version is a conflict');
  const patched = await call('PATCH', `/api/v1/Task/${created.id}`, { key: operatorSecret, body: { title: '改过' } });
  assert.equal(patched.status, 200, JSON.stringify(patched.body));
  assert.equal(patched.body.data.title, '改过');
  assert.equal(patched.body.data.version, created.version + 1);

  const badMove = await call('POST', `/api/v1/Task/${created.id}/transition`, { key: operatorSecret, body: { to: 'archived' } });
  assert.equal(badMove.status, 400, 'pending → archived is not a declared edge');
  const moved = await call('POST', `/api/v1/Task/${created.id}/transition`, { key: operatorSecret, body: { to: 'done' } });
  assert.equal(moved.status, 200, JSON.stringify(moved.body));
  assert.equal(moved.body.data.status, 'done');

  const missingAction = await call('POST', `/api/v1/Task/${created.id}/actions/nope`, { key: operatorSecret, body: {} });
  assert.equal(missingAction.status, 404);

  const removed = await call('DELETE', `/api/v1/Task/${created.id}`, { key: operatorSecret });
  assert.equal(removed.status, 200);
  assert.deepEqual(removed.body.data, { id: created.id, deleted: true });
  assert.equal((await call('GET', `/api/v1/Task/${created.id}`, { key: operatorSecret })).status, 404);

  const unknown = await call('GET', '/api/v1/Nope', { key: operatorSecret });
  assert.equal(unknown.status, 404);
  assert.equal(unknown.body.error.code, 'ENTITY_NOT_FOUND');
  const notJson = await call('POST', '/api/v1/Task', { key: operatorSecret, body: [1, 2] });
  assert.equal(notJson.status, 400);
});

test('a key acts as its role: a role without read is 403 on the list, a member sees only its own rows', { skip: unsupported }, async () => {
  const submitter = apiKeys.createApiKey({ name: 'intake', role: 'submitter', createdBy: operator.id });
  const denied = await call('GET', '/api/v1/Task', { key: submitter.secret });
  assert.equal(denied.status, 403);
  assert.equal(denied.body.error.code, 'FORBIDDEN');
  const allowed = await call('POST', '/api/v1/Task', { key: submitter.secret, body: { title: '提交者建的' } });
  assert.equal(allowed.status, 201, 'create is granted to the submitter');

  const memberA = apiKeys.createApiKey({ name: 'a', role: 'member', createdBy: operator.id });
  const memberB = apiKeys.createApiKey({ name: 'b', role: 'member', createdBy: operator.id });
  const mine = await call('POST', '/api/v1/Task', { key: memberA.secret, body: { title: 'A 的任务' } });
  assert.equal(mine.status, 201);
  const seenByB = await call('GET', '/api/v1/Task', { key: memberB.secret });
  assert.equal(seenByB.status, 200);
  assert.ok(!seenByB.body.data.some(row => row.id === mine.body.data.id), 'owner scope is the repository’s, not REST’s');
  assert.equal((await call('GET', `/api/v1/Task/${mine.body.data.id}`, { key: memberB.secret })).status, 403);
});

test('each key has its own token bucket: over the limit is 429 with Retry-After, and it refills', { skip: unsupported }, async () => {
  const tight = apiKeys.createApiKey({ name: 'tight', role: 'operator', createdBy: operator.id, rateLimit: 3 });
  const now = Date.now();
  for (let index = 0; index < 3; index += 1) {
    const ok = await rest.handleRestRequest({ method: 'GET', path: '/api/v1/Task', query: {}, headers: { authorization: `Bearer ${tight.secret}` } }, now);
    assert.equal(ok.status, 200);
    assert.equal(ok.headers['X-RateLimit-Remaining'], String(2 - index));
  }
  const limited = await rest.handleRestRequest({ method: 'GET', path: '/api/v1/Task', query: {}, headers: { authorization: `Bearer ${tight.secret}` } }, now);
  assert.equal(limited.status, 429);
  assert.equal(limited.body.error.code, 'TOO_MANY_REQUESTS');
  assert.match(limited.headers['Retry-After'], /^\d+$/u);
  // 另一把 key 不受影响
  assert.equal((await rest.handleRestRequest({ method: 'GET', path: '/api/v1/Task', query: {}, headers: { authorization: `Bearer ${operatorSecret}` } }, now)).status, 200);
  // 20 秒后回填了一个令牌(3/分钟 = 每 20 秒一个)
  const later = await rest.handleRestRequest({ method: 'GET', path: '/api/v1/Task', query: {}, headers: { authorization: `Bearer ${tight.secret}` } }, now + 20_001);
  assert.equal(later.status, 200);
});

/** 内存里的订阅方:记下每次请求,按剧本回状态码。 */
function receiver(statuses = []) {
  const requests = [];
  webhooks.setWebhookTransportForTests(async (url, init) => {
    requests.push({ url, headers: init.headers, body: init.body });
    const status = statuses.length ? statuses.shift() : 200;
    return { status, text: async () => (status >= 200 && status < 300 ? 'ok' : 'nope') };
  });
  return requests;
}

let subscription = null;
let subscriptionSecret = '';

test('a repository write becomes a signed delivery; the signature verifies with the secret shown once', { skip: unsupported }, async () => {
  const saved = webhooks.saveWebhook({ name: 'CRM', url: 'https://crm.example/hook', events: ['Task.*'], createdBy: operator.id });
  subscription = saved.webhook;
  subscriptionSecret = saved.secret;
  assert.match(subscriptionSecret, /^whsec_/u);
  assert.equal(webhooks.listWebhooks()[0].id, subscription.id);
  assert.ok(!('secret' in webhooks.listWebhooks()[0]), 'the secret is not listed back');
  assert.throws(() => webhooks.saveWebhook({ name: 'x', url: 'ftp://nope', createdBy: operator.id }), /http\(s\)/u);
  assert.throws(() => webhooks.normaliseEvents(['Task']), /<entity>\.<action>/u);

  const requests = receiver();
  const before = database.prepare('SELECT COUNT(*) AS n FROM manus_webhook_deliveries').get().n;
  const post = await call('POST', '/api/v1/Task', { key: operatorSecret, body: { title: '触发 webhook 的任务' } });
  assert.equal(post.status, 201);
  const swept = await webhooks.sweepWebhooks();
  assert.equal(swept.queued, 1, JSON.stringify(swept));
  assert.equal(swept.delivered, 1);
  assert.equal(database.prepare('SELECT COUNT(*) AS n FROM manus_webhook_deliveries').get().n, before + 1);
  assert.equal(requests.length, 1);
  const [request] = requests;
  assert.equal(request.url, 'https://crm.example/hook');
  assert.match(request.headers['X-Signature'], /^sha256=[0-9a-f]{64}$/u);
  assert.ok(request.headers['X-Event-Id']);
  assert.ok(request.headers['X-Timestamp']);
  assert.equal(webhooks.verifyWebhookSignature(subscriptionSecret, request.headers['X-Timestamp'], request.body, request.headers['X-Signature']), true);
  assert.equal(webhooks.verifyWebhookSignature('whsec_wrong', request.headers['X-Timestamp'], request.body, request.headers['X-Signature']), false);
  const payload = JSON.parse(request.body);
  assert.equal(payload.event, 'Task.create');
  assert.equal(payload.entity, 'Task');
  assert.equal(payload.recordId, post.body.data.id);
  assert.equal(payload.data.title, '触发 webhook 的任务', 'the snapshot is read through the repository');
  assert.equal(payload.actorId, `api-key:${operatorKey.id}`);

  // 转移折成 `transition`,标签进 payload;其它实体的事件不投给 `Task.*`
  const moved = await call('POST', `/api/v1/Task/${post.body.data.id}/transition`, { key: operatorSecret, body: { to: 'done' } });
  assert.equal(moved.status, 200);
  await webhooks.sweepWebhooks();
  const move = JSON.parse(requests[requests.length - 1].body);
  assert.equal(move.event, 'Task.transition');
  assert.equal(move.transition, '完成');
  assert.equal(move.data.status, 'done');
  // 再扫一次没有新东西:游标前进了
  const again = await webhooks.sweepWebhooks();
  assert.equal(again.queued, 0);
  assert.equal(again.attempted, 0);
});

test('a failed delivery retries on the backoff schedule and is failed after the last one', { skip: unsupported }, async () => {
  const requests = receiver([500, 503, 200]);
  const post = await call('POST', '/api/v1/Task', { key: operatorSecret, body: { title: '会失败一次的任务' } });
  assert.equal(post.status, 201);
  const now = Date.now();
  const first = await webhooks.sweepWebhooks(now);
  assert.equal(first.retrying, 1, JSON.stringify(first));
  let delivery = webhooks.listWebhookDeliveries({ webhookId: subscription.id }).deliveries[0];
  assert.equal(delivery.status, 'pending');
  assert.equal(delivery.attempts, 1);
  assert.equal(delivery.responseStatus, 500);
  assert.equal(delivery.nextAt, now + 60_000, '1 minute');
  assert.equal(webhooks.webhookById(subscription.id).failures, 1);
  // 还没到点:不发
  assert.equal((await webhooks.deliverDueWebhooks(now + 30_000)).attempted, 0);
  assert.equal((await webhooks.deliverDueWebhooks(now + 60_000)).retrying, 1);
  delivery = webhooks.webhookDeliveryById(delivery.id);
  assert.equal(delivery.attempts, 2);
  assert.equal(delivery.nextAt, now + 60_000 + 300_000, '5 minutes');
  assert.equal((await webhooks.deliverDueWebhooks(now + 60_000 + 300_000)).delivered, 1);
  delivery = webhooks.webhookDeliveryById(delivery.id);
  assert.equal(delivery.status, 'delivered');
  assert.equal(delivery.attempts, 3);
  assert.equal(webhooks.webhookById(subscription.id).failures, 0, 'a success resets the streak');
  assert.equal(requests.length, 3);
  // 同一个 event id 三次都一样,签名每次按当次时间戳算
  assert.equal(new Set(requests.map(request => request.headers['X-Event-Id'])).size, 1);

  // 五次全失败 → failed,不再排下一次
  receiver([500, 500, 500, 500, 500]);
  const again = await call('POST', '/api/v1/Task', { key: operatorSecret, body: { title: '一直失败的任务' } });
  assert.equal(again.status, 201);
  let at = Date.now();
  await webhooks.sweepWebhooks(at);
  for (const wait of webhooks.WEBHOOK_BACKOFF_MS.slice(0, -1)) { at += wait; await webhooks.deliverDueWebhooks(at); }
  const dead = webhooks.listWebhookDeliveries({ webhookId: subscription.id, status: 'failed' }).deliveries[0];
  assert.ok(dead, 'one delivery is failed');
  assert.equal(dead.attempts, webhooks.WEBHOOK_MAX_ATTEMPTS);
  assert.equal(dead.nextAt, null);
});

test('a delivery can be replayed: same event id and payload, a new log entry', { skip: unsupported }, async () => {
  const requests = receiver();
  const dead = webhooks.listWebhookDeliveries({ webhookId: subscription.id, status: 'failed' }).deliveries[0];
  const replayed = await webhooks.replayWebhookDelivery(dead.id);
  assert.equal(replayed.status, 'delivered');
  assert.notEqual(replayed.id, dead.id);
  assert.equal(replayed.eventId, dead.eventId);
  assert.deepEqual(replayed.payload, dead.payload);
  assert.equal(requests.length, 1);
  assert.equal(webhooks.webhookDeliveryById(dead.id).status, 'failed', 'the original entry is kept as it was');
  // 测试投递:一条 ping,也进日志
  const ping = await webhooks.testWebhook(subscription.id);
  assert.equal(ping.event, 'ping');
  assert.equal(ping.status, 'delivered');
  assert.equal(JSON.parse(requests[1].body).event, 'ping');
  // 日志分页
  const page = webhooks.listWebhookDeliveries({ webhookId: subscription.id, limit: 2 });
  assert.equal(page.deliveries.length, 2);
  assert.ok(page.nextCursor);
  const next = webhooks.listWebhookDeliveries({ webhookId: subscription.id, limit: 2, cursor: page.nextCursor });
  assert.ok(!next.deliveries.some(row => page.deliveries.some(seen => seen.id === row.id)));
});

test('twenty consecutive failures pause the subscription; saving it resumes', { skip: unsupported }, async () => {
  receiver(Array.from({ length: 40 }, () => 500));
  const paused = webhooks.saveWebhook({ name: 'flaky', url: 'https://flaky.example/hook', events: ['*'], createdBy: operator.id }).webhook;
  for (let index = 0; index < webhooks.WEBHOOK_PAUSE_AFTER_FAILURES - 1; index += 1) await webhooks.testWebhook(paused.id);
  assert.equal(webhooks.webhookById(paused.id).paused, false);
  await webhooks.testWebhook(paused.id);
  const view = webhooks.webhookById(paused.id);
  assert.equal(view.paused, true);
  assert.equal(view.failures, webhooks.WEBHOOK_PAUSE_AFTER_FAILURES);
  // 暂停的订阅不再收新事件
  const post = await call('POST', '/api/v1/Task', { key: operatorSecret, body: { title: '暂停期间的任务' } });
  assert.equal(post.status, 201);
  const swept = await webhooks.sweepWebhooks();
  assert.ok(!webhooks.listWebhookDeliveries({ webhookId: paused.id }).deliveries.some(row => row.event === 'Task.create'), JSON.stringify(swept));
  const resumed = webhooks.saveWebhook({ id: paused.id, name: 'flaky', url: 'https://flaky.example/hook', createdBy: operator.id }).webhook;
  assert.equal(resumed.paused, false);
  assert.equal(resumed.failures, 0);
  webhooks.deleteWebhook(paused.id);
  assert.equal(webhooks.webhookById(paused.id), null);
  assert.equal(webhooks.listWebhookDeliveries({ webhookId: paused.id }).deliveries.length, 0, 'its log goes with it');
  webhooks.setWebhookTransportForTests(null);
});
