import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// platform 四件事,执行而不是读源码:
//
// - **附件落盘。** 一张 `data:` URL 写进记录之后,那一列里剩下的是 `/api/files/<id>`,
//   字节按 sha256 躺在磁盘上,而 `GET /api/files/<id>` 只答给读得到那条记录的人。这是这个
//   工作流唯一一处直接改动写入路径的地方 —— 读源码断言不了「值真的被换掉了」。
// - **S3 是签出来的,不是配出来的。** SigV4 没有 SDK,签名的形状(SignedHeaders、
//   `x-amz-content-sha256`、`Credential=<key>/<date>/<region>/s3/aws4_request`)只有注入
//   一个 fetch 才看得见。签错的后果是每一次上传 403,而那时候产品已经交付了。
// - **清理真的删东西。** 一个报告「清了 3 条」而库里还在的 sweep,和没跑过没有区别。
// - **导出只含本人。** 一份「我的数据」导出如果混进别人的记录,它是一次数据泄露,不是一个
//   功能缺陷。所以判据是「另一个人的那条**不在**里面」,不是「我的那条在里面」。
//
// 以及 observability:`errors.log` 写得出、按天轮转、过期被删,Sentry 的 envelope 是三行
// NDJSON 而不是一个 JSON 对象(发错形状的后果是 Sentry 静默 400,没有人会发现)。
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ADAPTER = path.join(HERE, '../../shared/ProviderAdapters/local-sqlite/server/manus-domain');

// 一张真的一像素 PNG,带着 `EntityForm` 的选择器附上的 `;name=` 与 `;sha256=` 参数 ——
// 少任何一个,`upload-values.ts` 在运行时 400,而那条判据只有真跑才看得见。
const PHOTO_PAYLOAD = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const PHOTO_BYTES = Buffer.from(PHOTO_PAYLOAD, 'base64');
const PHOTO_DIGEST = createHash('sha256').update(PHOTO_BYTES).digest('hex');
const PHOTO = `data:image/png;name=meal.png;sha256=${PHOTO_DIGEST};base64,${PHOTO_PAYLOAD}`;

const unsupported = process.features.typescript
  ? false
  : 'this Node has no built-in TypeScript stripping (22.18+ / 23.6+)';

let repository = null;
let files = null;
let health = null;
let observability = null;
let retention = null;
let database = null;
let session = null;

let dataDir = '';

test.before(async () => {
  if (unsupported) return;
  dataDir = await mkdtemp(path.join(tmpdir(), 'forge-platform-'));
  process.env.APP_DATA_DIR = dataDir;
  delete process.env.JWT_SECRET;
  delete process.env.SENTRY_DSN;
  delete process.env.METRICS_TOKEN;
  register('./adapter-resolver.mjs', import.meta.url);
  ({ domainRepository: repository } = await import(path.join(ADAPTER, 'repository.ts')));
  files = await import(path.join(ADAPTER, 'file-storage.ts'));
  health = await import(path.join(ADAPTER, 'health.ts'));
  observability = await import(path.join(ADAPTER, 'observability.ts'));
  retention = await import(path.join(ADAPTER, 'retention.ts'));
  ({ domainDatabase: database } = await import(path.join(ADAPTER, 'database.ts')));
  session = await import(path.join(ADAPTER, 'eval-session.ts'));
});

test.after(async () => {
  if (unsupported) return;
  await rm(dataDir, { recursive: true, force: true }).catch(() => {});
});

const operator = { id: 'plat-operator', role: 'operator' };
const member = { id: 'plat-member', role: 'member' };

/** 一个只记下发生了什么的 Express 替身。 */
function fakeApp() {
  const routes = new Map();
  return {
    routes,
    get(route, handler) { routes.set(`GET ${route}`, handler); },
    head(route, handler) { routes.set(`HEAD ${route}`, handler); },
    async call(key, request = {}) {
      const out = { status: 200, headers: {}, body: undefined, json: undefined };
      const res = {
        status(code) { out.status = code; return res; },
        setHeader(name, value) { out.headers[name.toLowerCase()] = value; },
        write(chunk) { out.body = `${out.body ?? ''}${chunk}`; },
        end(chunk) { if (chunk !== undefined) out.body = chunk; },
        json(body) { out.json = body; },
        on() { /* 不用 */ },
      };
      const handler = routes.get(key);
      assert.ok(handler, `没有注册 ${key}`);
      await handler({ headers: {}, params: {}, query: {}, ...request }, res);
      // 路由里的处理函数是 `void handler(...)`,回到这里时异步那一半可能还没跑完。
      await new Promise(resolve => setImmediate(resolve));
      await new Promise(resolve => setImmediate(resolve));
      return out;
    },
  };
}

/* ------------------------------------------------------------------- 附件落盘 */

let storedFileId = '';

test('data URL 在写入点被换成 /api/files/<id>,字节按 sha256 落盘', { skip: unsupported }, () => {
  const created = repository.create('Task', { title: '带照片的任务', photo: PHOTO }, operator);
  const value = created.photo;
  assert.match(String(value), /^\/api\/files\/[a-f0-9]{32}$/u,
    `落盘之后列里该是文件地址,拿到 ${String(value).slice(0, 60)}`);
  storedFileId = files.fileIdOf(value);
  assert.ok(storedFileId);

  const row = files.fileById(storedFileId);
  assert.equal(row.sha256, PHOTO_DIGEST);
  assert.equal(row.mime, 'image/png');
  assert.equal(row.name, 'meal.png');
  assert.equal(row.size, PHOTO_BYTES.length);
  assert.equal(row.location, 'local');
  assert.equal(row.entity, 'Task');
  assert.equal(row.recordId, created.id);
  assert.equal(row.field, 'photo');
  assert.equal(row.createdBy, operator.id);

  // 库里存的是地址不是字节 —— 整件事的理由就是这一条。
  const stored = database.prepare('SELECT data FROM manus_records WHERE entity = ? AND id = ?').get('Task', created.id);
  assert.equal(stored.data.includes('base64'), false, '记录的 JSON 里不该再有 base64 载荷');

  // 字节真的在磁盘上,而且是那份字节。
  assert.deepEqual(files.localAdapter.get(PHOTO_DIGEST), PHOTO_BYTES);
  assert.ok(existsSync(path.join(files.filesRoot(), PHOTO_DIGEST)));

  // 表单把旧值原样送回来:同一条记录、同一列、同样的字节,复用引用行,不多一行。
  const again = repository.update('Task', created.id, { title: '带照片的任务', photo: PHOTO }, created.version, operator);
  assert.equal(again.photo, value, '同样的字节该拿回同一个地址');
  const rows = database.prepare('SELECT COUNT(*) AS n FROM manus_files WHERE sha256 = ?').get(PHOTO_DIGEST);
  assert.equal(Number(rows.n), 1);
});

test('GET /api/files/:id:读得到那条记录的人才拿得到字节', { skip: unsupported }, async () => {
  const app = fakeApp();
  files.registerFileRoutes(app);

  const unknown = await app.call('GET /api/files/:id', { params: { id: 'f'.repeat(32) } });
  assert.equal(unknown.status, 404);

  const malformed = await app.call('GET /api/files/:id', { params: { id: 'not-an-id' } });
  assert.equal(malformed.status, 404, '认不出的 id 不该走到存储上');

  // 上传者(记录的拥有者,也是管理员)。
  const ownerTicket = session.mintEvalSession(operator);
  const allowed = await app.call('GET /api/files/:id', {
    params: { id: storedFileId },
    headers: { authorization: `Bearer ${ownerTicket}` },
  });
  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers['content-type'], 'image/png');
  assert.equal(allowed.headers['x-content-type-options'], 'nosniff');
  assert.match(allowed.headers['cache-control'], /private/u, '鉴权后的字节不能进共享缓存');
  assert.match(allowed.headers.etag, /^"[a-f0-9]{64}"$/u);
  assert.deepEqual(allowed.body, PHOTO_BYTES);

  // 同一个 ETag 再问一次:304,不重读字节。
  const revalidated = await app.call('GET /api/files/:id', {
    params: { id: storedFileId },
    headers: { authorization: `Bearer ${ownerTicket}`, 'if-none-match': allowed.headers.etag },
  });
  assert.equal(revalidated.status, 304);

  // 另一个人。`member` 的读范围是自己的行,这条记录不是他的。
  const otherTicket = session.mintEvalSession(member);
  const refused = await app.call('GET /api/files/:id', {
    params: { id: storedFileId },
    headers: { authorization: `Bearer ${otherTicket}` },
  });
  assert.equal(refused.status, 403);
  assert.equal(refused.body, undefined, '被拒的请求不该带上字节');

  // 没票据。这份契约 `loginRequired`,所以匿名身份拿的是默认角色而不是「未认证」——
  // 判据钉「拿不到」,不钉具体是 401 还是 403,那由门的档次决定。
  const anonymous = await app.call('GET /api/files/:id', { params: { id: storedFileId } });
  assert.ok(anonymous.status === 401 || anonymous.status === 403, `没票据该被拒,拿到 ${anonymous.status}`);
  assert.notDeepEqual(anonymous.body, PHOTO_BYTES);
});

/* ------------------------------------------------------------------------ S3 */

test('S3 适配器:注入 fetch,看得见 SigV4 的形状', { skip: unsupported }, async () => {
  const config = files.s3ConfigFromEnv({
    S3_ENDPOINT: 'https://s3.example.com/',
    S3_BUCKET: 'attachments',
    S3_ACCESS_KEY: 'AKIAEXAMPLE',
    S3_SECRET_KEY: 'secret-key',
    S3_REGION: 'eu-west-1',
  });
  assert.equal(config.bucket, 'attachments');
  assert.equal(config.prefix, 'files/', '默认前缀');
  assert.equal(config.pathStyle, true, '自建 S3 兼容存储默认走 path-style');
  assert.equal(files.s3ConfigFromEnv({ S3_ENDPOINT: 'https://s3.example.com' }), null, '缺一样就是没配');

  const calls = [];
  const transport = async (url, init) => {
    calls.push({ url, ...init });
    return { ok: true, status: 200, async arrayBuffer() { return PHOTO_BYTES.buffer; }, async text() { return ''; } };
  };
  const adapter = files.s3Adapter(config, transport);
  await adapter.put(PHOTO_DIGEST, PHOTO_BYTES, 'image/png');

  assert.equal(calls.length, 1);
  const [put] = calls;
  assert.equal(put.method, 'PUT');
  assert.equal(put.url, `https://s3.example.com/attachments/files/${PHOTO_DIGEST}`);
  assert.equal(put.headers['x-amz-content-sha256'], createHash('sha256').update(PHOTO_BYTES).digest('hex'),
    '载荷摘要要是这一份载荷的');
  assert.match(put.headers['x-amz-date'], /^\d{8}T\d{6}Z$/u);
  assert.equal(put.headers['content-type'], 'image/png');
  assert.equal(put.headers['content-length'], String(PHOTO_BYTES.length));
  assert.equal('host' in put.headers, false, 'host 进签名不进请求头 —— Node 的 fetch 拒绝手写的 host');
  assert.match(
    put.headers.authorization,
    /^AWS4-HMAC-SHA256 Credential=AKIAEXAMPLE\/\d{8}\/eu-west-1\/s3\/aws4_request, SignedHeaders=content-length;content-type;host;x-amz-content-sha256;x-amz-date, Signature=[a-f0-9]{64}$/u,
    `签名头的形状不对:${put.headers.authorization}`,
  );

  // 同一个时刻签同一个请求,签出来的是同一个签名 —— 不是随机的,也不带本机的什么东西。
  const now = new Date('2026-03-04T05:06:07.000Z');
  const first = files.signS3Request(config, 'GET', 'files/x', null, { now });
  const second = files.signS3Request(config, 'GET', 'files/x', null, { now });
  assert.deepEqual(first, second);
  assert.match(first.headers.authorization, /Credential=AKIAEXAMPLE\/20260304\/eu-west-1\/s3\/aws4_request/u);
  assert.equal(first.headers['x-amz-date'], '20260304T050607Z');
  // 空载荷的摘要是空串的摘要,不是「省略」。
  assert.equal(first.headers['x-amz-content-sha256'], createHash('sha256').update('').digest('hex'));

  // 一个装上去的远端适配器要能被健康检查和管理页看见。
  assert.equal(files.storageAdapterName(), 'local');
  files.useRemoteAdapter(adapter);
  assert.equal(files.storageAdapterName(), 's3');
  assert.equal(files.storageUsage().adapter, 's3');
  files.useRemoteAdapter(null);
  assert.equal(files.storageAdapterName(), 'local');
});

/* --------------------------------------------------------------------- health */

test('GET /api/health:探针真写一行再读回来', { skip: unsupported }, async () => {
  const snapshot = health.healthSnapshot();
  assert.equal(snapshot.ok, true);
  assert.equal(snapshot.database, 'ok');
  assert.equal(typeof snapshot.version, 'string');
  assert.equal(typeof snapshot.uptimeSeconds, 'number');
  assert.equal(snapshot.storage, 'local');
  assert.equal(typeof snapshot.checkedAt, 'number');

  const app = fakeApp();
  health.registerHealthRoutes(app);
  const answered = await app.call('GET /api/health');
  assert.equal(answered.status, 200);
  assert.equal(answered.json.ok, true);
  assert.equal(answered.json.database, 'ok');
  // 写读真的发生了:探针行在库里,而且是刚刚那一次。
  const probe = database.prepare('SELECT at FROM manus_health_probe WHERE id = 1').get();
  assert.ok(Number(probe.at) >= answered.json.checkedAt - 1000);
});

/* -------------------------------------------------------------- observability */

test('errors.log:写得出、按天轮转、过期被删', { skip: unsupported }, () => {
  observability.resetErrorRing();
  const logFile = observability.errorLogPath();

  const report = observability.reportError(new Error('探针炸了'), { where: 'probe', actorId: operator.id });
  assert.equal(report.sink, 'file', '没有 DSN 就写本地日志');
  assert.match(report.id, /^[a-f0-9]{32}$/u);
  assert.ok(existsSync(logFile));
  const written = readFileSync(logFile, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  assert.equal(written.at(-1).message, '探针炸了');
  assert.equal(written.at(-1).context.where, 'probe');
  assert.match(written.at(-1).stack, /探针炸了/u);

  // 轮转:把当前那份的修改时间挪到三天前,下一次写要先把它挪走。
  const threeDaysAgo = new Date(Date.now() - 3 * 86_400_000);
  utimesSync(logFile, threeDaysAgo, threeDaysAgo);
  const rotatedName = `errors-${threeDaysAgo.toISOString().slice(0, 10)}.log`;
  observability.reportError(new Error('新的一天'), { where: 'probe' });
  assert.ok(existsSync(path.join(dataDir, rotatedName)), `该轮转出 ${rotatedName}`);
  assert.equal(readFileSync(path.join(dataDir, rotatedName), 'utf8').includes('探针炸了'), true);
  const current = readFileSync(logFile, 'utf8');
  assert.equal(current.includes('探针炸了'), false, '昨天的行不该还在今天的文件里');
  assert.equal(current.includes('新的一天'), true);

  // 保留:十天前那一份出局,三天前那一份留着(默认 7 天)。
  const old = path.join(dataDir, `errors-${new Date(Date.now() - 10 * 86_400_000).toISOString().slice(0, 10)}.log`);
  writeFileSync(old, '{}\n');
  assert.equal(observability.pruneErrorLogs(7), 1);
  assert.equal(existsSync(old), false);
  assert.equal(existsSync(path.join(dataDir, rotatedName)), true);
  assert.equal(observability.pruneErrorLogs(0), 0, '0 是不清理,不是全清');

  // 管理界面读的那一份。
  const recent = observability.recentErrors(10);
  assert.ok(recent.length >= 2);
  assert.equal(recent[0].message, '新的一天', '新的在前');
  assert.ok(recent.every((entry, index) => index === 0 || recent[index - 1].at >= entry.at));
});

test('SENTRY_DSN 在时走 envelope,发不出去落回文件', { skip: unsupported }, async () => {
  const target = observability.parseSentryDsn('https://pub1ickey@o42.ingest.example.com/1337');
  assert.equal(target.url, 'https://o42.ingest.example.com/api/1337/envelope/?sentry_key=pub1ickey&sentry_version=7');
  assert.equal(observability.parseSentryDsn('https://o42.ingest.example.com/1337'), null, '没有公钥就不是 DSN');
  assert.equal(observability.parseSentryDsn(''), null);

  process.env.SENTRY_DSN = 'https://pub1ickey@o42.ingest.example.com/1337';
  const sent = [];
  observability.useErrorTransport(async (url, init) => {
    sent.push({ url, ...init });
    return { ok: true, status: 200, async text() { return ''; } };
  });
  const report = observability.reportError(new Error('去 sentry'), { where: 'probe', path: 'manusDomain.thing' });
  await observability.flushErrorReports();
  assert.equal(report.sink, 'sentry');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, target.url);
  assert.equal(sent[0].headers['content-type'], 'application/x-sentry-envelope');

  // 三行 NDJSON,不是一个 JSON 对象 —— 发错形状 Sentry 静默 400。
  const lines = sent[0].body.trim().split('\n');
  assert.equal(lines.length, 3);
  const [envelopeHeader, itemHeader, event] = lines.map(line => JSON.parse(line));
  assert.equal(envelopeHeader.event_id, report.id);
  assert.equal(envelopeHeader.dsn, 'https://pub1ickey@o42.ingest.example.com/1337');
  assert.equal(itemHeader.type, 'event');
  assert.equal(event.event_id, report.id);
  assert.equal(event.level, 'error');
  assert.equal(event.exception.values[0].type, 'Error');
  assert.equal(event.exception.values[0].value, '去 sentry');
  assert.equal(event.transaction, 'manusDomain.thing');
  assert.equal(typeof event.timestamp, 'number');

  // 发不出去:这条错误不能就这么没了。
  observability.useErrorTransport(async () => { throw new Error('network down'); });
  const fallen = observability.reportError(new Error('发不出去'), { where: 'probe' });
  await observability.flushErrorReports();
  assert.equal(fallen.sink, 'file');
  assert.equal(readFileSync(observability.errorLogPath(), 'utf8').includes('发不出去'), true);

  observability.useErrorTransport(null);
  delete process.env.SENTRY_DSN;
});

test('tRPC 的业务拒绝不上报,真的错误上报', { skip: unsupported }, () => {
  observability.resetErrorRing();
  for (const code of ['FORBIDDEN', 'NOT_FOUND', 'BAD_REQUEST', 'CONFLICT', 'PRECONDITION_FAILED', 'UNAUTHORIZED']) {
    assert.equal(observability.trpcErrorHook({ code, message: 'refused' }, 'manusDomain.list'), null,
      `${code} 是产品在正常工作,不该进错误台`);
  }
  const reported = observability.trpcErrorHook(
    { code: 'INTERNAL_SERVER_ERROR', message: 'wrapped', cause: new TypeError('x is not a function') },
    'manusDomain.create',
  );
  assert.ok(reported);
  assert.equal(reported.name, 'TypeError', '折进 cause 的那个才是真的错误');
  assert.equal(reported.context.path, 'manusDomain.create');
  assert.equal(reported.context.where, 'trpc');
  assert.equal(observability.recentErrors(5)[0].id, reported.id);
});

test('指标:中间件计时,GET /api/metrics 有 p50/p95,METRICS_TOKEN 关得上', { skip: unsupported }, async () => {
  observability.resetMetrics();
  const middleware = observability.metricsMiddleware();
  const run = (route, status) => {
    const listeners = [];
    const res = { statusCode: status, on: (event, listener) => { if (event === 'finish') listeners.push(listener); } };
    let next = false;
    middleware({ path: route, method: 'GET' }, res, () => { next = true; });
    assert.equal(next, true, '中间件必须放行');
    for (const listener of listeners) listener();
  };
  run('/api/files/9f2c1d4e5a6b7c8d', 200);
  run('/api/files/aabbccddeeff0011', 200);
  run('/api/health', 500);

  const snapshot = observability.metricsSnapshot();
  assert.equal(snapshot.requests, 3);
  assert.equal(snapshot.responseErrors, 1);
  const byPath = Object.fromEntries(snapshot.paths.map(entry => [entry.path, entry]));
  assert.deepEqual(Object.keys(byPath).sort(), ['/api/files/:id', '/api/health'],
    '两个不同的文件 id 是同一条路径 —— 不归一化的话这张表每天长一万行');
  assert.equal(byPath['/api/files/:id'].count, 2);
  assert.equal(byPath['/api/health'].errors, 1);
  for (const entry of snapshot.paths) {
    assert.equal(typeof entry.p50, 'number');
    assert.ok(entry.p95 >= entry.p50);
  }

  const app = fakeApp();
  observability.registerMetricsRoutes(app);
  const open = await app.call('GET /api/metrics');
  assert.equal(open.status, 200);
  assert.equal(open.json.requests, 3);

  process.env.METRICS_TOKEN = 'scrape-me';
  try {
    assert.equal((await app.call('GET /api/metrics')).status, 401, '配了 token 就要 token');
    const wrong = await app.call('GET /api/metrics', { headers: { authorization: 'Bearer nope' } });
    assert.equal(wrong.status, 401);
    const right = await app.call('GET /api/metrics', { headers: { authorization: 'Bearer scrape-me' } });
    assert.equal(right.status, 200);
  } finally {
    delete process.env.METRICS_TOKEN;
  }
});

/* ------------------------------------------------------------------ retention */

test('保留策略:读写、0 是不清理、没给的键不动', { skip: unsupported }, () => {
  const initial = retention.retentionPolicy();
  assert.deepEqual(
    { trashDays: initial.trashDays, auditDays: initial.auditDays, outboxDays: initial.outboxDays, errorLogDays: initial.errorLogDays, orphanFileDays: initial.orphanFileDays },
    retention.RETENTION_DEFAULTS,
  );
  const saved = retention.saveRetentionPolicy({ trashDays: 30 }, operator);
  assert.equal(saved.trashDays, 30);
  assert.equal(saved.auditDays, initial.auditDays, '没给的键保持原值');
  assert.equal(saved.updatedBy, operator.id);
  assert.equal(retention.saveRetentionPolicy({ trashDays: -5 }).trashDays, 30, '负数被拒,保持原值');
  assert.equal(retention.saveRetentionPolicy({ auditDays: 0 }).auditDays, 0, '0 存得进去,它的意思是不清理');
});

test('sweep 真的删:过期回收站、连带的孤儿附件、过期的错误日志', { skip: unsupported }, async () => {
  // 一条带附件的记录,进回收站,再把它的时间挪到很久以前。
  //
  // 回收站那一步是直接写表的,不是 `repository.remove` —— 那条路只在实体声明了
  // `deletion.mode: 'soft'` 时才留快照,而夹具契约的 Task 没有声明。这里要量的是**清理**
  // 认不认回收站,不是软删除本身;借 `remove` 会让这条用例被一个不相干的声明决定。
  const doomed = repository.create('Task', { title: '要过期的', photo: PHOTO }, operator);
  const doomedFileId = files.fileIdOf(doomed.photo);
  assert.ok(doomedFileId);
  const doomedSha = files.fileById(doomedFileId).sha256;
  const snapshot = database.prepare('SELECT data FROM manus_records WHERE entity = ? AND id = ?').get('Task', doomed.id).data;
  assert.ok(snapshot.includes(`/api/files/${doomedFileId}`), '快照里要带着那个地址,否则这条用例什么都没量到');
  database.prepare('DELETE FROM manus_records WHERE entity = ? AND id = ?').run('Task', doomed.id);
  database.prepare('INSERT INTO manus_trash (entity,id,snapshot,deleted_by,deleted_at) VALUES (?,?,?,?,?)')
    .run('Task', doomed.id, snapshot, operator.id, Date.now());

  // 回收站里的记录还在 = 附件还在。这是 `file-storage.ts` 刻意的边界,先钉住它。
  const beforeSweep = await retention.sweepRetention(Date.now());
  assert.equal(files.fileById(doomedFileId) !== null, true, '回收站里的记录被恢复时,它的附件还得在');
  assert.equal(beforeSweep.trash, 0);

  const longAgo = Date.now() - 100 * 86_400_000;
  database.prepare('UPDATE manus_trash SET deleted_at = ? WHERE entity = ? AND id = ?').run(longAgo, 'Task', doomed.id);
  database.prepare('UPDATE manus_files SET created_at = ? WHERE id = ?').run(longAgo, doomedFileId);
  // 审计留着(0 = 不清理),否则这一趟会顺手清掉别的用例要看的行。
  retention.saveRetentionPolicy({ trashDays: 30, auditDays: 0, outboxDays: 0, errorLogDays: 0, orphanFileDays: 1 }, operator);

  const swept = await retention.sweepRetention(Date.now());
  assert.equal(swept.trash, 1, '过期的回收站行该被删');
  assert.equal(Number(database.prepare('SELECT COUNT(*) AS n FROM manus_trash WHERE id = ?').get(doomed.id).n), 0);
  assert.ok(swept.files.rows >= 1, '不再被任何记录引用的附件行该被删');
  assert.equal(files.fileById(doomedFileId), null);

  // 还活着的那条记录的附件一个字没动 —— 一个清理最坏的失败模式是删多了。
  assert.ok(files.fileById(storedFileId), '活着的记录的附件不能被清理带走');
  assert.deepEqual(files.localAdapter.get(PHOTO_DIGEST), PHOTO_BYTES,
    '两条记录共用同一份字节;引用它的还有一条,字节就不该被删');
  assert.equal(doomedSha, PHOTO_DIGEST);

  // 台账记下了这一趟。
  const last = retention.lastSweep();
  assert.equal(last.detail.trash, 1);
  assert.ok(last.at >= swept.at);

  // 全 0 = 什么都不做。
  retention.saveRetentionPolicy({ trashDays: 0, auditDays: 0, outboxDays: 0, errorLogDays: 0, orphanFileDays: 0 }, operator);
  const idle = await retention.sweepRetention(Date.now() + 10 * 365 * 86_400_000);
  assert.deepEqual(
    { trash: idle.trash, audit: idle.audit, outbox: idle.outbox, errorLogs: idle.errorLogs, rows: idle.files.rows },
    { trash: 0, audit: 0, outbox: 0, errorLogs: 0, rows: 0 },
    '0 的那几项一条都不能删 —— 一份被要求「审计永不删除」的产品靠的就是这个',
  );
  assert.ok(files.fileById(storedFileId), '不清理就是不清理');
});

/* -------------------------------------------------------------------- 个人导出 */

test('个人数据导出只含本人的记录与审计行', { skip: unsupported }, async () => {
  const mine = { id: 'plat-export-mine', role: 'member' };
  const theirs = { id: 'plat-export-theirs', role: 'member' };
  const ours = repository.create('Task', { title: '我的那条' }, mine);
  const others = repository.create('Task', { title: '别人的那条' }, theirs);

  const exported = await retention.exportPersonalData(mine);
  assert.equal(exported.subject.actorId, mine.id);
  assert.equal(exported.subject.role, 'member');
  const titles = exported.records.map(record => record.data.title);
  assert.ok(titles.includes('我的那条'));
  assert.equal(titles.includes('别人的那条'), false, '别人的记录出现在「我的数据」里是一次泄露');
  assert.equal(exported.records.every(record => record.entity === 'Task'), true);
  assert.equal(exported.records.every(record => record.entityLabel === '任务'), true, '实体标签要人读得懂');

  assert.ok(exported.audit.length >= 1);
  assert.equal(exported.audit.every(entry => entry.recordId !== others.id), true, '审计行也只该有自己的');
  assert.ok(exported.audit.some(entry => entry.recordId === ours.id && entry.action.startsWith('create')));
  assert.equal(typeof exported.exportedAt, 'number');
  assert.ok(Array.isArray(exported.notes));

  // 另一个人的那一份是另一份。
  const theirExport = await retention.exportPersonalData(theirs);
  assert.equal(theirExport.records.map(record => record.data.title).includes('我的那条'), false);
});

test('GET /api/me/export.json:没票据 401,有票据只给本人那一份', { skip: unsupported }, async () => {
  const app = fakeApp();
  retention.registerPersonalExportRoute(app);

  const anonymous = await app.call('GET /api/me/export.json');
  assert.equal(anonymous.status, 401);

  const mine = { id: 'plat-export-route', role: 'member' };
  repository.create('Task', { title: '走路由导出的' }, mine);
  const ticket = session.mintEvalSession(mine);
  const answered = await app.call('GET /api/me/export.json', { headers: { authorization: `Bearer ${ticket}` } });
  assert.equal(answered.status, 200);
  assert.match(answered.headers['content-type'], /application\/json/u);
  assert.match(answered.headers['content-disposition'], /attachment; filename="my-data-\d{4}-\d{2}-\d{2}\.json"/u);
  assert.equal(answered.headers['cache-control'], 'no-store');
  assert.equal(answered.json.subject.actorId, mine.id);
  assert.equal(answered.json.records.map(record => record.data.title).includes('走路由导出的'), true);
  assert.equal(answered.json.records.map(record => record.data.title).includes('别人的那条'), false);
});
