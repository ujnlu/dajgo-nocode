import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 飞书授权登录的服务端那一半。跑的是出货源码本身 —— `feishu.ts` 和 `oauth.ts` 被拷进
// 临时目录、补上扩展名、把 axios 和数据库换成能问话的替身，然后驱动真的路由处理函数。
//
// 网络不参与：两个飞书接口的失败都不体现在 HTTP 状态码上（200 里带业务 `code`），
// 所以替身返回的正是那种「看起来成功的失败」，这是这套代码最容易写错的地方。
const HERE = path.dirname(fileURLToPath(import.meta.url));
const CORE = path.join(HERE, '../templates/web-db-user/server/_core');

async function load({ env = {}, axios = {} } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'forge-feishu-'));
  await writeFile(path.join(root, 'package.json'), '{"type":"module"}\n');
  await mkdir(path.join(root, 'state'), { recursive: true });

  // 替身记下发生过什么，测试再去问它。被调到却没有被安排答案的路径直接抛，
  // 而不是返回一个看着合理的东西。
  const calls = { upserts: [], sessions: [], requests: [] };
  const stateFile = path.join(root, 'state/calls.json');
  await writeFile(stateFile, '{}');

  await writeFile(path.join(root, 'shared-const.ts'),
    'export const COOKIE_NAME = "app_session_id";\n' +
    'export const ONE_YEAR_MS = 31536000000;\nexport const AXIOS_TIMEOUT_MS = 30000;\n');
  await writeFile(path.join(root, 'db.ts'),
    'export const upserts = [];\nexport async function upsertUser(u) { upserts.push(u); }\n');
  await writeFile(path.join(root, 'cookies.ts'),
    'export const getSessionCookieOptions = () => ({ httpOnly: true, path: "/" });\n');
  await writeFile(path.join(root, 'sdk.ts'),
    'export const sessions = [];\n' +
    'export const sdk = {\n' +
    '  async createSessionToken(openId, options) { sessions.push({ openId, options }); return "signed." + openId; },\n' +
    '  async exchangeCodeForToken() { throw new Error("manus path reached"); },\n' +
    '  async getUserInfo() { throw new Error("manus path reached"); },\n' +
    '};\n');
  // axios 的答案由每个用例写死在这里，同时把请求录下来。
  await writeFile(path.join(root, 'axios.ts'),
    `export const requests = [];\n` +
    `const answers = ${JSON.stringify(axios)};\n` +
    `function answer(kind, url, body) {\n` +
    `  requests.push({ kind, url, body });\n` +
    `  const a = answers[kind];\n` +
    `  if (!a) throw new Error('axios.' + kind + ' reached without an answer');\n` +
    `  return { data: a };\n` +
    `}\n` +
    `export default {\n` +
    `  async post(url, body) { return answer('post', url, body); },\n` +
    `  async get(url) { return answer('get', url); },\n` +
    `};\n`);

  const rewrite = (text, pairs) => pairs.reduce((acc, [from, to]) => acc.split(from).join(to), text);
  const feishu = await readFile(path.join(CORE, 'feishu.ts'), 'utf8');
  await writeFile(path.join(root, 'feishu.ts'), rewrite(feishu, [
    ['"@shared/const"', '"./shared-const.ts"'], ['"axios"', '"./axios.ts"'], ['"./env"', '"./env.ts"'],
  ]));
  const oauth = await readFile(path.join(CORE, 'oauth.ts'), 'utf8');
  await writeFile(path.join(root, 'oauth.ts'), rewrite(oauth, [
    ['"@shared/const"', '"./shared-const.ts"'], ['"../db"', '"./db.ts"'],
    ['"./cookies"', '"./cookies.ts"'], ['"./feishu"', '"./feishu.ts"'], ['"./sdk"', '"./sdk.ts"'],
  ]));
  // `env.ts` 在模块求值时读一次 process.env，所以先写环境变量，再用一个没被缓存过的
  // specifier 导入 —— 否则第二个用例拿到的是第一个用例的配置。
  const envSource = await readFile(path.join(CORE, 'env.ts'), 'utf8');
  await writeFile(path.join(root, 'env.ts'), envSource);
  const defaults = { JWT_SECRET: 'test-secret', FEISHU_APP_ID: 'cli_test', FEISHU_APP_SECRET: 'secret_test' };
  for (const [key, value] of Object.entries({ ...defaults, ...env })) {
    if (value === null) delete process.env[key];
    else process.env[key] = value;
  }
  // 每个用例一个新的临时目录，所以 specifier 天然互不相同 —— 不需要给 import 加
  // cache-busting 的 query，而加了反而有害：带 query 导入的是另一份模块实例，
  // 测试拿到的替身就不是 `oauth.ts` 正在往里写的那一份（第一版就栽在这里，
  // 表现是路由跑完了而 `db.upserts` 是空的）。
  const routes = new Map();
  const modules = {
    oauth: await import(path.join(root, 'oauth.ts')),
    feishu: await import(path.join(root, 'feishu.ts')),
    db: await import(path.join(root, 'db.ts')),
    sdk: await import(path.join(root, 'sdk.ts')),
    axios: await import(path.join(root, 'axios.ts')),
  };
  modules.oauth.registerOAuthRoutes({ get: (route, handler) => routes.set(route, handler) });
  return { ...modules, routes, calls };
}

function fakeRes() {
  const seen = { status: 200, body: null, redirect: null, cookies: [] };
  const res = {
    status(code) { seen.status = code; return res; },
    json(body) { seen.body = body; return res; },
    redirect(code, url) { seen.redirect = { code, url }; return res; },
    cookie(name, value, options) { seen.cookies.push({ name, value, options }); return res; },
  };
  return { res, seen };
}
const fakeReq = (query, host = 'app.example.com') => ({ query, headers: { host } });

test('没配飞书就一条路由都不注册 —— 一个 client_id 为空的 302 看起来像飞书坏了', async () => {
  const { routes } = await load({ env: { FEISHU_APP_ID: null, FEISHU_APP_SECRET: null } });
  assert.ok(routes.has('/api/oauth/callback'), 'Manus 那条永远在');
  assert.equal(routes.has('/api/auth/feishu/login'), false);
  assert.equal(routes.has('/api/auth/feishu/callback'), false);
});

test('只配了一半也算没配', async () => {
  const { routes } = await load({ env: { FEISHU_APP_SECRET: null } });
  assert.equal(routes.has('/api/auth/feishu/login'), false);
});

test('授权链接按文档写 client_id 和 response_type，且不申请任何 scope', async () => {
  const { routes } = await load();
  const { res, seen } = fakeRes();
  routes.get('/api/auth/feishu/login')(fakeReq({ origin: 'https://app.example.com', returnTo: '/orders' }), res);

  const url = new URL(seen.redirect.url);
  assert.equal(seen.redirect.code, 302);
  assert.equal(url.origin + url.pathname, 'https://accounts.feishu.cn/open-apis/authen/v1/authorize');
  assert.equal(url.searchParams.get('client_id'), 'cli_test');
  assert.equal(url.searchParams.get('response_type'), 'code', '参考实现省了它，文档要求它');
  assert.equal(url.searchParams.get('redirect_uri'), 'https://app.example.com/api/auth/feishu/callback');
  assert.equal(url.searchParams.get('scope'), null, '免权限字段够登录用');
});

test('origin 是前端明说的自己，不是任人填的跳转目的地', async () => {
  const { routes } = await load();
  const login = routes.get('/api/auth/feishu/login');

  const evil = fakeRes();
  login(fakeReq({ origin: 'https://evil.example.com' }), evil.res);
  assert.equal(evil.seen.status, 400, 'origin 与 Host 不符就不发链接');
  assert.equal(evil.seen.redirect, null);

  const notUrl = fakeRes();
  login(fakeReq({ origin: 'app.example.com' }), notUrl.res);
  assert.equal(notUrl.seen.status, 400, '必须是绝对 URL');
});

test('returnTo 只能是站内路径 —— //evil.com 浏览器当绝对地址走', async () => {
  const { routes, feishu } = await load();
  const { res, seen } = fakeRes();
  routes.get('/api/auth/feishu/login')(
    fakeReq({ origin: 'https://app.example.com', returnTo: '//evil.example.com/x' }), res);
  const state = feishu.verifyState(new URL(seen.redirect.url).searchParams.get('state'));
  assert.equal(state.returnPath, '/');
});

test('state 验的是签名、来源和时限，三样缺一不可', async () => {
  const { feishu } = await load();
  const signed = feishu.signState({ origin: 'https://app.example.com', returnPath: '/orders' });
  assert.equal(feishu.verifyState(signed).origin, 'https://app.example.com');
  assert.equal(feishu.verifyState(signed).returnPath, '/orders');

  const [body, signature] = signed.split('.');
  const forged = Buffer.from(JSON.stringify({
    origin: 'https://evil.example.com', returnPath: '/', iat: Date.now(),
  })).toString('base64url');
  assert.equal(feishu.verifyState(`${forged}.${signature}`), null, '换了载荷，签名对不上');
  assert.equal(feishu.verifyState(`${body}.${signature.slice(0, -1)}x`), null, '改一个字符也不行');
  assert.equal(feishu.verifyState(body), null, '没有签名的 state 不是 state');
  assert.equal(feishu.verifyState(undefined), null);

  const stale = Buffer.from(JSON.stringify({
    origin: 'https://app.example.com', returnPath: '/', iat: Date.now() - 6 * 60 * 1000,
  })).toString('base64url');
  const { feishu: other } = await load();
  assert.equal(other.verifyState(`${stale}.${other.signState({ origin: 'x', returnPath: '/' }).split('.')[1]}`), null,
    '过期的 state 即使签名是真的也不认');
});

test('另一把密钥签出来的 state 验不过', async () => {
  const a = await load({ env: { JWT_SECRET: 'secret-a' } });
  const b = await load({ env: { JWT_SECRET: 'secret-b' } });
  assert.equal(b.feishu.verifyState(a.feishu.signState({ origin: 'https://app.example.com', returnPath: '/' })), null);
});

const OK_TOKEN = { code: 0, access_token: 'u-abc' };
const OK_USER = { code: 0, data: { open_id: 'ou_9f3', name: '王教练', tenant_key: 'tk_1' } };

test('登录成功：身份落库、会话记下签发方、人回到他出发的地方', async () => {
  const { routes, feishu, db, sdk, axios } = await load({ axios: { post: OK_TOKEN, get: OK_USER } });
  const state = feishu.signState({ origin: 'https://app.example.com', returnPath: '/orders' });
  const { res, seen } = fakeRes();
  await routes.get('/api/auth/feishu/callback')(fakeReq({ code: 'auth-code', state }), res);

  assert.equal(seen.redirect.url, 'https://app.example.com/orders');
  assert.equal(db.upserts.length, 1);
  const [upsert] = db.upserts;
  assert.equal(upsert.openId, 'feishu:ou_9f3', 'open_id 带命名空间前缀');
  assert.equal(upsert.loginMethod, 'feishu');
  assert.equal('role' in upsert, false, '登录不是重新评定角色的时机');
  assert.equal(sdk.sessions[0].options.provider, 'feishu');
  assert.equal(seen.cookies[0].name, 'app_session_id');

  // 换 token 时的 redirect_uri 必须与授权时逐字一致，否则飞书回 20071。
  assert.equal(axios.requests[0].body.redirect_uri, 'https://app.example.com/api/auth/feishu/callback');
  assert.equal(axios.requests[0].body.grant_type, 'authorization_code');
  assert.equal(axios.requests[0].body.client_secret, 'secret_test', 'secret 只在服务端出现');
});

test('伪造或过期的 state 换不到会话', async () => {
  const { routes, db } = await load({ axios: { post: OK_TOKEN, get: OK_USER } });
  const { res, seen } = fakeRes();
  await routes.get('/api/auth/feishu/callback')(fakeReq({ code: 'auth-code', state: 'nope.nope' }), res);
  assert.equal(seen.status, 400);
  assert.equal(db.upserts.length, 0, '一次数据库写都没有发生');
});

test('用户点了拒绝是回首页，不是一个 400 页面', async () => {
  const { routes } = await load();
  const { res, seen } = fakeRes();
  await routes.get('/api/auth/feishu/callback')(fakeReq({ error: 'access_denied', state: 'x' }), res);
  assert.deepEqual(seen.redirect, { code: 302, url: '/' });
  assert.equal(seen.status, 200);
});

// 这一条是这套代码最容易写错的地方：飞书两个接口的失败都是 HTTP 200 里带业务 code。
test('HTTP 200 里的业务错误码是失败，不是成功', async () => {
  const used = { code: 20065, error: 'invalid_grant', error_description: 'code already used' };
  const { routes, feishu, db } = await load({ axios: { post: used } });
  const state = feishu.signState({ origin: 'https://app.example.com', returnPath: '/' });
  const { res, seen } = fakeRes();
  await routes.get('/api/auth/feishu/callback')(fakeReq({ code: 'reused', state }), res);
  assert.equal(seen.status, 500);
  assert.equal(db.upserts.length, 0, '没有拿着 undefined 的 token 往下走');
});

test('user_info 没有 open_id 就没有身份', async () => {
  const { routes, feishu, db } = await load({ axios: { post: OK_TOKEN, get: { code: 0, data: { name: '无 id' } } } });
  const state = feishu.signState({ origin: 'https://app.example.com', returnPath: '/' });
  const { res, seen } = fakeRes();
  await routes.get('/api/auth/feishu/callback')(fakeReq({ code: 'c', state }), res);
  assert.equal(seen.status, 500);
  assert.equal(db.upserts.length, 0);
});

test('没申请 email 权限时字段缺席是正常的，不是失败', async () => {
  const { routes, feishu, db } = await load({ axios: { post: OK_TOKEN, get: OK_USER } });
  const state = feishu.signState({ origin: 'https://app.example.com', returnPath: '/' });
  const { res } = fakeRes();
  await routes.get('/api/auth/feishu/callback')(fakeReq({ code: 'c', state }), res);
  assert.equal(db.upserts[0].email, null);
  assert.equal(db.upserts[0].name, '王教练');
});
