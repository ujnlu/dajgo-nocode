// 运行时回执的确定性来源。
//
// `semantic-proof` 的 authorization / workflow / invariant / transaction 四族判据要的是
// **运行时证据**(`allowed` / `denied` / `masked` / `success-persisted` /
// `counterexample-refused` / `atomic` / `projected`),而在这个文件之前,全流程里唯一写回执
// 的入口是 `nocode evidence` —— 它要求模型在生成的 app 里逐条需求手写一个 `.test.ts` 并
// 跑通。61 次运行里 `evidence` 只被调用了 20 次,于是 `judge --business` 72 次调用 72 次
// 判 disqualified,唯一共同原因是 `requestSemanticRepairNeeded`,而它把每次运行推进平均
// 685s 的 `repair` 模型回合。
//
// **判据要运行时证据,而管线里没有任何确定性阶段在产出运行时证据。** 这个文件补的是这一段。
//
// 下面这条 HTTP 路径是在一份真实产物上实测通的(round-1 的 `complex-saas-17`,
// 8 个实体、2 个评测角色):
//
//   1. `POST /api/trpc/manusDomain.evalSignIn` 带 `{identifier, passcode}`
//      → `{role, session}`,`session` 是一个 JWT。
//   2. 之后每个请求带 `authorization: Bearer <session>`。
//      **不是 cookie** —— 用 `-c/-b` 存取 cookie 时服务端照旧答 401,
//      因为 `evalSessionValue` 读的是 `req.headers.authorization`。
//   3. `GET /api/trpc/manusDomain.list?input=<urlencoded {"json":{"entity":"X"}}>`
//      → 授权身份得到 `{result:{data:{json:[…]}}}`;匿名得到
//      `{error:{json:{data:{code:"UNAUTHORIZED",httpStatus:401}}}}`。
//
// 实测三方对比:`agent` → ALLOWED 2 行、`manager` → ALLOWED 2 行、匿名 → DENIED。
// 那次匿名 401 就是这个仓库里第一条由确定性阶段产出的 `denied` 回执。

import { evalPinFor } from './eval-access-pins.mjs';

/** tRPC 的 GET 输入编码。判据靠它,所以它是导出的而不是内联的。 */
export function trpcInput(payload) {
  return encodeURIComponent(JSON.stringify({ json: payload }));
}

/** 一次 tRPC 响应意味着什么 —— 只读结构,不猜键名。 */
export function readTrpcOutcome(body) {
  let parsed;
  try { parsed = typeof body === 'string' ? JSON.parse(body) : body; } catch { return { outcome: 'unreadable' }; }
  const error = parsed?.error?.json?.data;
  if (error) {
    const code = String(error.code ?? '');
    // 401/403 是**判据**要的那个「拒绝」;500 不是 —— 一个崩掉的服务端不证明授权在工作。
    if (code === 'UNAUTHORIZED' || code === 'FORBIDDEN') {
      return { outcome: 'denied', code, httpStatus: error.httpStatus ?? null };
    }
    return { outcome: 'error', code, httpStatus: error.httpStatus ?? null };
  }
  const data = parsed?.result?.data?.json;
  if (data === undefined) return { outcome: 'unreadable' };
  const rows = Array.isArray(data) ? data : (data?.records ?? data?.rows ?? null);
  if (rows === null) return { outcome: 'allowed', rows: null, fields: Object.keys(data ?? {}) };
  return { outcome: 'allowed', rows: rows.length, fields: Object.keys(rows[0] ?? {}) };
}

/**
 * 一次授权探测的回执。
 *
 * `allowed` 与 `denied` 都要在场才算证明了「这条授权声明是活的」:只有 allowed 的话,
 * 一个对所有人开放的实体和一个正确限权的实体看起来一模一样。这与
 * `assert-the-mechanism-not-its-output` 是同一条 —— 一个恒为真的观察不是证据。
 */
export function authorizationReceipts({ granted, refused }) {
  const receipts = [];
  if (granted?.outcome === 'allowed') receipts.push('allowed');
  if (refused?.outcome === 'denied') receipts.push('denied');
  // 被授权的一方读到的字段少于契约声明的列 —— 那是投影在起作用。
  if (granted?.outcome === 'allowed' && granted.maskedFields?.length) receipts.push('masked');
  return receipts;
}

/**
 * 这次探测够不够格支撑一条 authorization 需求。
 *
 * **反验的落点**:一个没有实现任何授权的 app 会让两次请求都 `allowed`,
 * 此时必须返回 false —— 否则这个探针只是把 disqualified 换成了假绿。
 */
export function authorizationProved(receipts) {
  return receipts.includes('allowed') && receipts.includes('denied');
}

// —— 合计守恒的只读探测 ——————————————————————————————————————————————————————
//
// `invariant` 一族要 `counterexample-refused` + `success-persisted`,而这两张回执在这个
// 仓库里只有一个来源:模型在生成的 app 里手写一支 `.test.ts` 再 `nocode evidence` 绑上去。
// 于是一份把「批准后累加到科目表」用契约自己的 `rollup` 键**实现了的**产品,判据照旧答
// 「business sentence has no executable invariant」—— 机制在那里,读它的人不在。
//
// 一条带 `where` 的 `rollup` 是可以只读地被证伪的:父行上的那个数,应当等于指向它、且过了
// `where` 的子行之和。这一条**不写库**,因此可以贴着授权探测跑在同一个 preview 上:
//
//   success-persisted     某个父行的合计非零,且与按 `where` 过滤后的子行之和逐分相等 ——
//                         服务端真的在算,而不是回读一个存下来的数字。
//   counterexample-refused 同一个父行下存在被 `where` 排除的子行且金额非零,而合计里没有
//                         它 —— 被排除的那一种真的没算进去。
//
// 两张都要落在**同一个父行**上。分开落等于用甲的加法和乙的排除拼一份证据,而判据问的是
// 「这一条不变式成立吗」,不是「这两件事各自在某处发生过吗」。
//
// 没有 `where` 的 rollup 只可能拿到 `success-persisted`:没有被排除的那一种,就没有反例可
// 拒。此时 `invariant` 一族照旧 needs-ai —— 这是诚实的答案,不是漏洞。
//
// 反验的落点:一个把合计写死成 0、或干脆回读一个存下来的旧数字的产品,`observed` 与
// `expected` 对不上,一张回执也拿不到,并且这次不一致会被报出来 —— 它是产品缺陷,不是探测失败。

function rollupNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const parsed = Number(value.replace(/[\s,]/gu, ''));
  return Number.isFinite(parsed) ? parsed : null;
}

/** 这一行算不算数 —— 与产物里 `rollup-fields.ts` 的 `counted` 同一套判据。 */
export function rollupCounted(where, row) {
  if (!where || typeof where !== 'object' || typeof where.field !== 'string') return true;
  const value = row?.[where.field];
  if (Array.isArray(where.notIn) && where.notIn.some(excluded => excluded === value)) return false;
  if (Array.isArray(where.in) && where.in.length > 0
    && !where.in.some(allowed => allowed === value)) return false;
  if (where.equals !== undefined && value !== where.equals) return false;
  const bound = given => (typeof given === 'number' && Number.isFinite(given) ? given : null);
  const gt = bound(where.gt), gte = bound(where.gte), lt = bound(where.lt), lte = bound(where.lte);
  if (gt === null && gte === null && lt === null && lte === null) return true;
  const number = rollupNumber(value);
  if (number === null) return false;
  if (gt !== null && !(number > gt)) return false;
  if (gte !== null && !(number >= gte)) return false;
  if (lt !== null && !(number < lt)) return false;
  if (lte !== null && !(number <= lte)) return false;
  return true;
}

/**
 * 一次合计守恒探测的回执。
 *
 * `rollup` 是字段上的那份声明;`column` 是父行上被算出来的那一列;`parents` / `children`
 * 是两次 `list` 读回来的行。关系那一头认两个键 —— 种子写的是 `primaryField`,表单写的是
 * `id`,而这个仓库已经为「只按 id 查」付过一次代价。
 */
export function rollupReceipts({ rollup, column, parents, children, primaryField }) {
  const via = rollup?.via;
  const measured = rollup?.field;
  if (typeof via !== 'string' || typeof column !== 'string') return { receipts: [], why: 'incomplete rollup declaration' };
  if (rollup?.aggregate !== 'sum' || typeof measured !== 'string') {
    return { receipts: [], why: `only a sum can be checked this way, not ${String(rollup?.aggregate)}` };
  }
  const rows = Array.isArray(children) ? children : [];
  const mismatches = [];
  let proved = null;
  for (const parent of Array.isArray(parents) ? parents : []) {
    const keys = new Set([parent?.id, primaryField ? parent?.[primaryField] : undefined]
      .filter(value => value !== undefined && value !== null && value !== ''));
    const mine = rows.filter(row => keys.has(row?.[via]));
    if (mine.length === 0) continue;
    const observed = rollupNumber(parent?.[column]);
    if (observed === null) continue;
    const sum = list => list.reduce((total, row) => total + (rollupNumber(row?.[measured]) ?? 0), 0);
    const counted = mine.filter(row => rollupCounted(rollup.where, row));
    const excluded = mine.filter(row => !rollupCounted(rollup.where, row));
    const expected = sum(counted);
    // 分转元的四舍五入不该被读成缺陷,而一分钱的差额也不该被读成相等。
    if (Math.abs(observed - expected) > 1e-6) {
      mismatches.push(`${column} on ${String(parent?.id ?? '?')}: 页面 ${observed}，子行之和 ${expected}`);
      continue;
    }
    if (expected === 0) continue;
    const refused = sum(excluded) !== 0;
    if (!proved || (refused && !proved.refused)) proved = { refused, parent: parent?.id };
    if (refused) break;
  }
  if (!proved) {
    return {
      receipts: [],
      why: mismatches.length > 0
        ? `合计与子行之和对不上：${mismatches[0]}`
        : '没有一个父行同时带着非零合计和指向它的子行',
      ...(mismatches.length > 0 ? { mismatches } : {}),
    };
  }
  const receipts = ['success-persisted'];
  if (proved.refused) receipts.push('counterexample-refused');
  return {
    receipts,
    why: proved.refused
      ? `${column} 等于过了 where 的子行之和，被排除的那些没有算进去`
      : `${column} 等于子行之和，但没有被 where 排除的非零子行可以充当反例`,
    ...(mismatches.length > 0 ? { mismatches } : {}),
  };
}

/** 这次探测够不够格支撑一条 invariant 需求 —— 两张回执缺一不可。 */
export function invariantProved(receipts) {
  return receipts.includes('success-persisted') && receipts.includes('counterexample-refused');
}

// ---------------------------------------------------------------------------
// 上面四个是判据,下面三个是**接线**。`smoke.mjs` 的 `bankAuthorizationReceipts` 一直在调
// `authorizationProbePlan` / `runAuthorizationProbes` / `bankableProbes` —— 而这三个函数
// 在这个仓库里从来没有存在过,于是每一次运行都答
// `receipts: {banked: 0, why: "prober.authorizationProbePlan is not a function"}`。
// 判据要运行时证据、管线不产出运行时证据,这一段就是那个缺口本身。

/** 契约里的角色表,两种拼法都认。 */
function rolesOf(definition) {
  const app = definition?.app ?? definition ?? {};
  const declared = app.roles?.roles ?? app.roles ?? {};
  return Object.entries(declared)
    .filter(([role, policy]) => role !== 'defaultRole' && policy && typeof policy === 'object');
}

/**
 * 这个角色对这个实体的 read 授权,归成三档。
 *
 * `open` 才配当「被授权」的那一方:按行限定的角色可能一行都不该看见,那时 `allowed` 与
 * `denied` 分不开 —— 空列表既可能是授权在工作,也可能是产品是空的。
 * `absent` 才配当「被拒绝」的那一方:授权表里压根没有这个实体,服务端答 FORBIDDEN。
 */
export function readGrantKind(policy, entity) {
  if (policy?.access === '*') return 'open';
  const declared = policy?.entities?.[entity];
  if (!declared || typeof declared !== 'object') return 'absent';
  const read = declared.read;
  if (read === true) return typeof declared.scope === 'string' ? 'scoped' : 'open';
  if (typeof read === 'string' && read.trim() !== '') return 'scoped';
  return 'absent';
}

/**
 * 要探哪几条,以及拿哪两个身份探。
 *
 * 只挑 `needs-ai` 的 authorization 一族 —— 判据已经接受的行不必再证,而这一族的 `reason`
 * 逐字写着 `authorization declaration lacks allow/deny projection evidence`,正是
 * allowed/denied 这一对回执要答的那句话。
 *
 * 一个实体只探一次:同一个实体上的 N 条需求共用那一次的结论,所以 N 条需求不等于 N 次请求。
 */
export function authorizationProbePlan(
  ledger, definition, { totalDoor = false, max = 12, credentials = null } = {},
) {
  const declared = rolesOf(definition);
  // 能登录的角色排在前面。一个没有评测账号的角色**发不出请求**(见 `bindRole`),挑中它
  // 等于这个实体上的每一条需求都拿不到回执 —— 而同一个实体上往往有第二个角色,声明一样,
  // 只是它在协议表里有一行。同一档内的顺序仍是声明顺序(`sort` 是稳定的)。
  const signable = credentials?.byRole instanceof Map ? credentials.byRole : null;
  const roles = signable
    ? [...declared].sort((left, right) => Number(signable.has(right[0])) - Number(signable.has(left[0])))
    : declared;
  if (roles.length === 0) return [];
  const rows = (ledger?.requirements ?? [])
    .filter(row => row?.state === 'needs-ai' && row?.family === 'authorization' && row?.id);
  const byEntity = new Map();
  for (const row of rows) {
    for (const key of row.contractKeys ?? []) {
      const entity = /^entity:(.+)$/u.exec(String(key))?.[1];
      if (!entity) continue;
      const granted = roles.find(([, policy]) => readGrantKind(policy, entity) === 'open');
      if (!granted) continue;
      const refused = roles.find(([, policy]) => readGrantKind(policy, entity) === 'absent');
      if (!refused && !totalDoor) continue;
      const plan = byEntity.get(entity) ?? {
        entity,
        granted: granted[0],
        // 匿名是最后一条路,而且只在这扇门本来就把整个产品关起来时才算数:一个公开产品的
        // 匿名 200 不证明任何事,而它的匿名 401 也不是这条需求要的那个「拒绝」。
        refused: refused ? refused[0] : null,
        anonymous: !refused,
        requirementIds: [],
      };
      if (!plan.requirementIds.includes(row.id)) plan.requirementIds.push(row.id);
      byEntity.set(entity, plan);
      break;
    }
  }
  return [...byEntity.values()].slice(0, max);
}

/** 一次 tRPC 读,带这个身份的请求头(`bindRole` 给的那一份),或者什么都不带。 */
async function readEntity(url, entity, headers, fetchImpl) {
  const address = `${url.replace(/\/$/u, '')}/api/trpc/manusDomain.list?input=${trpcInput({ entity })}`;
  try {
    const response = await fetchImpl(address, { headers: headers ?? {} });
    return readTrpcOutcome(await response.text());
  } catch (error) {
    return { outcome: 'unreachable', why: String(error?.message ?? error) };
  }
}


// 「Lavador 和 Dueño 需通过 PIN 访问」—— 这一族 authorization 需求说的不是哪个实体谁能读,
// 是**门**:一把口令放行、错一位拒绝。`authorizationProbePlan` 按实体找「一方被授权、一方被拒」
// 的读探针,而门这一句的 contractKeys 里没有实体,只有 `auth:primary` 和角色,于是它永远凑不出
// 探针,永远 needs-ai;而产品真的在拒绝:`evalSignIn` 对错口令答 401 UNAUTHORIZED。
// 所以门另探一次:同一个账号,正确口令换到票(allowed),错口令被拒(denied)。网络不通、5xx、
// 200 却没有票,都不是回执 —— 和读探针的三条反验同一个立场。
const DOOR_SENTENCE = /\bPIN\b|密码|口令|passcode|password|登录|登入|\blogin\b|sign[- ]?in|通过[^。；;，,]{0,8}(?:访问|验证)/iu;

export function doorProbePlan(ledger) {
  const rows = (ledger?.requirements ?? []).filter(row => row?.state === 'needs-ai'
    && row?.family === 'authorization' && row?.id
    && (row.contractKeys ?? []).includes('auth:primary')
    && DOOR_SENTENCE.test(String(row.text ?? '')));
  return rows.length > 0 ? [{ kind: 'door', requirementIds: rows.map(row => row.id) }] : [];
}

/** 一次换票的结果,分四档;只有 allowed 与 denied 是回执。 */
async function signInOutcome(url, identifier, passcode, fetchImpl, pin) {
  try {
    const response = await fetchImpl(`${url.replace(/\/$/u, '')}/api/trpc/manusDomain.evalSignIn`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ json: { identifier, passcode, ...(pin ? { pin } : {}) } }),
    });
    const text = await response.text();
    let parsed = null;
    try { parsed = JSON.parse(text); } catch { parsed = null; }
    const session = parsed?.result?.data?.json?.session;
    if (response.status >= 500) return { outcome: 'error', status: response.status };
    if (typeof session === 'string' && session !== '') return { outcome: 'allowed', status: response.status };
    const code = parsed?.error?.json?.data?.code ?? parsed?.error?.data?.code ?? null;
    if (response.status === 401 || response.status === 403 || code === 'UNAUTHORIZED' || code === 'FORBIDDEN') {
      return { outcome: 'denied', status: response.status, code };
    }
    return { outcome: 'unknown', status: response.status, code };
  } catch (error) {
    return { outcome: 'unreachable', why: String(error?.message ?? error) };
  }
}

export async function runDoorProbes(plan, { url, credentials, fetchImpl = globalThis.fetch } = {}) {
  if (!url || typeof fetchImpl !== 'function' || !Array.isArray(plan) || plan.length === 0) return [];
  const entry = [...(credentials?.byRole?.entries?.() ?? [])][0];
  if (!entry) return plan.map(item => ({ ...item, receipts: [], why: 'no evaluation account to sign in with' }));
  const [role, identifier] = entry;
  const passcode = credentials.passcodeByRole?.get(role) || credentials.passcode || '';
  if (!passcode) return plan.map(item => ({ ...item, receipts: [], why: 'the evaluation account has no passcode' }));
  // 两臂都带第二个因子 —— 被拒的原因必须是口令不对,不是少了 PIN。
  const granted = await signInOutcome(url, identifier, passcode, fetchImpl, evalPinFor(credentials, role));
  const refused = await signInOutcome(url, identifier, `${passcode}-wrong`, fetchImpl, evalPinFor(credentials, role));
  const receipts = authorizationReceipts({ granted, refused });
  const leak = refused.outcome === 'allowed';
  return plan.map(item => ({
    ...item,
    role, identifier, granted, refused, receipts,
    ...(leak ? { leak: true, why: `${identifier}: 错口令也换到了票,门没有关` } : {}),
    ...(!leak && receipts.length < 2 ? {
      why: `${identifier}: 正确口令答 ${granted.outcome},错口令答 ${refused.outcome}(只有 401/403 算拒绝)`,
    } : {}),
  }));
}


// 「注册车辆时请求通知权限,状态变为 Listo 时触发浏览器通知」—— 这一族句子要的是一个浏览器副作用,
// 契约里没有键可以指向它,于是永远 needs-ai。`smoke` 现在在创建流程之后做一次真观察(`runNotificationProbe`:
// 许可被请求、记录被记入 watch、服务端推进后页面真的构造了一条 Notification),三件都成立才是一条
// `success-persisted` 回执。这里只做两件纯函数的事:挑出哪些句子在说这个,和把 smoke 的观察绑到它们上。
const NOTIFICATION_SENTENCE = /浏览器通知|通知权限|Notification\s*API|系统通知|推送通知|桌面通知|browser notification|push notification|desktop notification|web notification/iu;

export function notificationProbePlan(ledger) {
  const rows = (ledger?.requirements ?? []).filter(row => row?.state === 'needs-ai' && row?.id
    && NOTIFICATION_SENTENCE.test(String(row.text ?? '')));
  return rows.length > 0 ? [{ kind: 'notification', requirementIds: rows.map(row => row.id) }] : [];
}

/** 一次 pass 的通知观察,绑到计划里的每一条需求;没有 pass 就一条都不写。 */
export function bankableNotificationProbes(plan, results) {
  const passed = (results ?? []).find(row => row?.kind === 'notification' && row?.status === 'pass'
    && row?.asked === true && row?.watched === true && row?.notified === true);
  if (!passed) return [];
  return (plan ?? []).flatMap(entry => (entry.requirementIds ?? [])
    .map(requirementId => ({ requirementId, receipts: ['success-persisted'] })));
}

/** 换票。声明了评测账号的产品,服务端不认客户端自己拼的 persona 串。 */
async function signIn(url, identifier, passcode, fetchImpl, pin) {
  try {
    const response = await fetchImpl(`${url.replace(/\/$/u, '')}/api/trpc/manusDomain.evalSignIn`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ json: { identifier, passcode, ...(pin ? { pin } : {}) } }),
    });
    const parsed = JSON.parse(await response.text());
    const session = parsed?.result?.data?.json?.session;
    return typeof session === 'string' && session !== '' ? session : null;
  } catch {
    return null;
  }
}

/** 服务端把这个请求读成了谁。`manusDomain.actor` 是 publicProcedure,匿名也答得出来。 */
async function actorRoleOf(url, headers, fetchImpl) {
  try {
    const response = await fetchImpl(`${url.replace(/\/$/u, '')}/api/trpc/manusDomain.actor`, { headers });
    const parsed = JSON.parse(await response.text());
    const role = parsed?.result?.data?.json?.role ?? parsed?.result?.data?.role ?? null;
    return typeof role === 'string' && role !== '' ? role : null;
  } catch {
    return null;
  }
}

/**
 * 这个角色发得出请求吗 —— 发得出就给它的请求头,发不出就说出原因,而不是把请求发成别人。
 *
 * 绑不上时**绝不**退回成一个不带凭证的请求。退回是静默的,而它的两种后果都在撒谎:
 *
 *  - 门是 `elevated` 且没配 PIN 时,不带凭证的请求拿到的是 `localDemoRole` 的权限
 *    (`router.ts` 的 `actorFor` 最后一支),它照旧读得到行。于是「被拒的一方读到了 N 行,
 *    而契约没有授予它 read」这条泄漏,报的是一个从未发出过请求的角色 —— 一份 HRMS 上实测到
 *    的就是这一条:`Employee: interviewer 读到了 1 行`,而那一行是没有票据的请求读到的,
 *    smoke 因此整轮 `blocked`。
 *  - 门是 `all` 时它必然 401,于是 `denied` 那半张回执被记在一个从未登录过的角色名下,
 *    两半凑齐就入账 —— 一次假绿。
 *
 * 没有账号表的构建走老式 persona 头:`preview` 是 `npm run dev`(`MANUS_TEST_PERSONAS=1`),
 * 服务端认它,而 `bankRollupInvariantReceipts` 的 `ticketFor` 一直是这么做的。这一支从前
 * **什么都不带**,于是「被授权的一方」和「被拒的一方」其实是同一个身份。
 *
 * 最后一步是断言而不是假设:换到票、或者送出 persona 头,都不等于服务端认了它
 * (`MANUS_TEST_PERSONAS` 没开、票据被顶掉、账号绑不到记录)。浏览器那条路一直靠
 * `[data-active-role]` 核对,HTTP 这条路从前一句都不问。
 */
export async function bindRole(url, role, credentials, fetchImpl) {
  if (!role) return { headers: null, why: '没有指明要用哪个角色发这次请求' };
  let headers = null;
  if (credentials?.byRole) {
    const identifier = credentials.byRole.get(role) ?? null;
    if (!identifier) return { headers: null, why: `${role} 在 evalAccess 里没有账号,换不到票` };
    const token = await signIn(url, identifier,
      credentials.passcodeByRole?.get(role) ?? credentials.passcode, fetchImpl, evalPinFor(credentials, role));
    if (!token) {
      return { headers: null,
        why: `${role} 用 ${identifier} 换不到票(口令被拒、账号绑不到记录,或撞上登录限流)` };
    }
    headers = { authorization: `Bearer ${token}` };
  } else {
    headers = { 'x-manus-test-persona': `persona-${role}:${role}` };
  }
  const active = await actorRoleOf(url, headers, fetchImpl);
  if (active === role) return { headers, role };
  return {
    headers: null,
    why: active === null
      ? `${role} 绑没绑上问不出来(manusDomain.actor 没有答复)`
      : `服务端把这次请求读成 ${active},不是 ${role}`,
  };
}

/**
 * 跑这份计划,一行一条回执。
 *
 * `fetchImpl` 是注入的,不是为了灵活:这一段的反验(两次都 allowed 必须证不出来)要在没有
 * 服务器的测试里跑得起来,而一个真的会去连网的默认值会让那条反验变成一次网络失败。
 */
export async function runAuthorizationProbes(plan, { url, credentials, fetchImpl = globalThis.fetch } = {}) {
  if (!url || typeof fetchImpl !== 'function') return [];
  const bindings = new Map();
  const bindingFor = async role => {
    if (!bindings.has(role)) bindings.set(role, await bindRole(url, role, credentials, fetchImpl));
    return bindings.get(role);
  };
  const rows = [];
  for (const entry of plan) {
    const grantedBinding = await bindingFor(entry.granted);
    // 匿名那一臂是**故意**不带凭证的,而且只在整扇门关着时才算数(见 `authorizationProbePlan`)。
    const refusedBinding = entry.anonymous ? { headers: {} } : await bindingFor(entry.refused);
    if (!grantedBinding.headers || !refusedBinding.headers) {
      // 绑不上的那一臂不发请求:发了也只是拿另一个身份的答复,去写一个角色的名字。
      rows.push({
        ...entry,
        receipts: [],
        why: `${entry.entity}: ${[grantedBinding.why, refusedBinding.why].filter(Boolean).join(';')}`
          + ' —— 这一次没有探,因为一个绑不上身份的请求答的是别人',
      });
      continue;
    }
    const granted = await readEntity(url, entry.entity, grantedBinding.headers, fetchImpl);
    const refused = await readEntity(url, entry.entity, refusedBinding.headers, fetchImpl);
    const receipts = authorizationReceipts({ granted, refused });
    // 该被拒的那一方读到了行 —— 这是给读者的发现,不是一条回执。一扇没关上的门不证明
    // 授权在工作,把它记成证据正是这个探针存在的理由的反面。
    const leak = refused?.outcome === 'allowed';
    rows.push({
      ...entry,
      granted,
      refused,
      receipts,
      ...(leak ? {
        leak: true,
        why: `${entry.entity}: ${entry.anonymous ? '未登录访客' : entry.refused} 读到了 `
          + `${refused.rows ?? '若干'} 行,而契约没有授予它 read`,
      } : {}),
      ...(!leak && receipts.length < 2 ? {
        why: `${entry.entity}: ${granted?.outcome === 'allowed' ? '' : `被授权的一方答 ${granted?.outcome}`}`
          + `${granted?.outcome === 'allowed' && refused?.outcome !== 'denied' ? `被拒的一方答 ${refused?.outcome}(401/403 才算拒绝)` : ''}`,
      } : {}),
    });
  }
  return rows;
}

/**
 * 哪几条够格写进证据台账。
 *
 * 一条需求一行,而不是一个实体一行:`recordProbeEvidence` 按 `requirementId` 绑。
 * 泄漏的那一行一条都不写 —— 门没关上时,`allowed` 这半张回执说明的是产品是开着的。
 */
export function bankableProbes(rows) {
  const banked = [];
  for (const row of rows ?? []) {
    if (row?.leak || !authorizationProved(row?.receipts ?? [])) continue;
    for (const requirementId of row.requirementIds ?? []) {
      banked.push({ requirementId, receipts: [...row.receipts] });
    }
  }
  return banked;
}

// ---------------------------------------------------------------------------
// invariant 一族要的是另一张回执:`counterexample-refused` —— 「服务端真的拒绝了违反这条
// 规则的写入」。它和上面的授权探针是同一个形状,区别只在于**反例是从契约自己算出来的**:
// `rules.validation[].effect.refuse` 写着 `record.a > record.b` 时,一次让它成立的写入就是
// 那个反例,服务端答 400 才算数。
//
// 为什么值得单独做:`derive` 至今对每一条 `validation` 规则都说「服务端会接受违反它们的
// 写入」,而 `record-invariants.ts` 早就在读 `effect.refuse` / `unique` / `total`。两句话里
// 有一句是错的,而在这个探针之前,**没有任何一个阶段去问一次服务端**。

/** 这条规则的反例:一份让 `refuse` 成立的字段值。算不出来就不探,绝不编。 */
export function counterexampleFor(rule, entity) {
  const refuse = rule?.effect?.refuse;
  if (typeof refuse !== 'string') return null;
  const clause = refuse.trim();
  // 时间比较:`record.<字段> > $now` 的反例是一个未来值,`< $now` 的是一个过去值。
  const temporal = /^record\.([A-Za-z_][A-Za-z0-9_]*)\s*(>=|<=|>|<)\s*\$(now|today)$/u.exec(clause);
  if (temporal) {
    const field = (entity?.fields ?? []).find(item => item?.name === temporal[1]);
    if (!field) return null;
    const ahead = temporal[2].startsWith('>');
    const at = new Date(Date.now() + (ahead ? 3 : -3) * 86_400_000).toISOString();
    const logical = String(field.sourceType ?? field.type ?? '');
    return { values: { [temporal[1]]: logical === 'date' ? at.slice(0, 10) : at }, why: clause };
  }
  // 两列比较:`record.a > record.b` 的反例是让 a 明确大于 b 的一对数。
  const pair = /^record\.([A-Za-z_][A-Za-z0-9_]*)\s*(>=|<=|>|<)\s*record\.([A-Za-z_][A-Za-z0-9_]*)$/u.exec(clause);
  if (pair) {
    const numeric = (name) => {
      const field = (entity?.fields ?? []).find(item => item?.name === name);
      const logical = String(field?.sourceType ?? field?.type ?? '');
      return field && /number|currency|percent|integer|decimal/iu.test(logical);
    };
    if (!numeric(pair[1]) || !numeric(pair[3])) return null;
    const ahead = pair[2].startsWith('>');
    return { values: { [pair[1]]: ahead ? 9000 : 1, [pair[3]]: ahead ? 1 : 9000 }, why: clause };
  }
  // 与一个数比较。
  const bound = /^record\.([A-Za-z_][A-Za-z0-9_]*)\s*(>=|<=|>|<)\s*(-?\d+(?:\.\d+)?)$/u.exec(clause);
  if (bound) {
    const limit = Number(bound[3]);
    const ahead = bound[2].startsWith('>');
    return { values: { [bound[1]]: ahead ? limit + 1 : limit - 1 }, why: clause };
  }
  return null;
}

/**
 * 要拿哪条规则、对哪个实体、用哪个角色去撞。
 *
 * 只挑 `needs-ai` 的 invariant 一族,只挑**算得出反例**的规则,只用契约授予 create 的角色 ——
 * 一个 403 不是「规则在工作」,它只是这个身份不能写。
 */
export function invariantProbePlan(ledger, definition, { max = 6 } = {}) {
  const app = definition?.app ?? definition ?? {};
  const entities = new Map((app.entities ?? []).map(entity => [entity?.name, entity]));
  const rules = Object.values(app.rules?.validation ?? {}).filter(rule => rule?.type === 'validation');
  if (rules.length === 0) return [];
  const roles = rolesOf(definition);
  const creatorFor = (name) => roles.find(([, policy]) => policy?.access === '*'
    || policy?.entities?.[name]?.create === true)?.[0] ?? null;
  const rows = (ledger?.requirements ?? [])
    .filter(row => row?.state === 'needs-ai' && row?.family === 'invariant' && row?.id);
  const byRule = new Map();
  for (const row of rows) {
    const named = new Set((row.contractKeys ?? [])
      .map(key => /^entity:(.+)$/u.exec(String(key))?.[1]).filter(Boolean));
    for (const rule of rules) {
      if (!named.has(rule.entity)) continue;
      const entity = entities.get(rule.entity);
      const counterexample = counterexampleFor(rule, entity);
      const role = creatorFor(rule.entity);
      if (!counterexample || !role) continue;
      const key = `${rule.entity} ${counterexample.why}`;
      const plan = byRule.get(key) ?? {
        entity: rule.entity, role, counterexample, requirementIds: [],
      };
      if (!plan.requirementIds.includes(row.id)) plan.requirementIds.push(row.id);
      byRule.set(key, plan);
      break;
    }
  }
  return [...byRule.values()].slice(0, max);
}

/**
 * 撞一次,读服务端答什么。
 *
 * **只有 400 算数。** 200 说明这条声明的规则运行时没人执行 —— 那是给读者的发现,而且是
 * 这个探针最该抓的那一类;403/401 说明这个身份根本写不了,证不了规则;500 是崩溃。
 */
export async function runInvariantProbes(plan, { url, credentials, fetchImpl = globalThis.fetch } = {}) {
  if (!url || typeof fetchImpl !== 'function') return [];
  const address = `${url.replace(/\/$/u, '')}/api/trpc/manusDomain.create`;
  const rows = [];
  for (const entry of plan) {
    // 同一条纪律:绑不上就不撞。一次不带凭证的写入,答的是 `localDemoRole`(门 `elevated`)
    // 或者 401(门 `all`),而两者都会被下面读成「这个身份写不了」—— 一句指向产品的话,
    // 说的却是这个探针自己没带钥匙。
    const binding = await bindRole(url, entry.role, credentials, fetchImpl);
    if (!binding.headers) {
      rows.push({ ...entry, receipts: [], why: `${entry.entity}: ${binding.why} —— 这一次没有撞` });
      continue;
    }
    let status = 0;
    let body = '';
    try {
      const response = await fetchImpl(address, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...binding.headers },
        body: JSON.stringify({ json: { entity: entry.entity, data: entry.counterexample.values } }),
      });
      status = response.status;
      body = await response.text();
    } catch (error) {
      rows.push({ ...entry, receipts: [], why: `unreachable: ${String(error?.message ?? error)}` });
      continue;
    }
    const outcome = readTrpcOutcome(body);
    const created = outcome.outcome === 'allowed';
    if (created) {
      rows.push({
        ...entry, receipts: [], accepted: true,
        why: `${entry.entity}: 服务端接受了违反 \`${entry.counterexample.why}\` 的写入(HTTP ${status})`
          + ' —— 这条规则声明了,运行时没有人执行它',
      });
      continue;
    }
    const refused = String(outcome.httpStatus ?? status) === '400' || outcome.code === 'BAD_REQUEST';
    rows.push({
      ...entry,
      receipts: refused ? ['counterexample-refused'] : [],
      ...(refused ? {} : {
        why: `${entry.entity}: 服务端答 ${outcome.code ?? status},不是 400 —— `
          + '一个写不进去的身份或一次崩溃都不证明规则在工作',
      }),
    });
  }
  return rows;
}

/**
 * 这一趟里,哪些实体真的写进去并且**重新读得回来**。
 *
 * 这不是一个新观测:`smoke` 的每一条 mutation 流程本来就是「填、存、重新加载、再找一遍」,
 * 而 `cross-context-persistence` 那一条更进一步 —— 换一个全新的浏览器上下文再读一次。
 * 它一直在跑,只是没有人把它记成一张回执。`success-persisted` 逐字就是这件事。
 *
 * 判据只认这一趟里 `status === 'pass'` 的行。跳过的、失败的、以及这一趟根本没碰过的实体,
 * 一个都不算 —— 「上一轮成功过」不是这一轮的证据。
 */
export function persistedEntities(results) {
  const persisted = new Set();
  for (const row of results ?? []) {
    if (row?.status !== 'pass' || !row?.entity) continue;
    if (row.kind === 'mutation' || row.kind === 'cross-context-persistence') persisted.add(row.entity);
  }
  return persisted;
}

/**
 * invariant 探针的可入账行。
 *
 * 这一族要的是**两张**回执:拒了一个反例(`counterexample-refused`),而且照旧收得下一条
 * 正常记录(`success-persisted`)。少了后半张,一个把所有写入都拒掉的服务端会读成「不变量
 * 在工作」—— 那正是这个判据要挡住的东西。规则被绕过的那一行一条都不写。
 */
export function bankableInvariantProbes(rows, persisted = new Set()) {
  const banked = [];
  for (const row of rows ?? []) {
    if (row?.accepted || !(row?.receipts ?? []).includes('counterexample-refused')) continue;
    if (!persisted.has(row.entity)) continue;
    for (const requirementId of row.requirementIds ?? []) {
      banked.push({ requirementId, receipts: [...row.receipts, 'success-persisted'] });
    }
  }
  return banked;
}

// ---------------------------------------------------------------------------
// capability 一族要的是「这条编译出来的能力，运行时真的动过一次」。它收任何一张回执,
// 而在这之前**没有任何阶段产出过一张** —— 于是一个把可打印单据、导出、集成都编译进去的
// 产品,这一族逐条 needs-ai,`judge --business` 因此 disqualified。
//
// 能确定性问一次的是可打印单据:`manusDomain.document` 拿布局 id 和一条真记录,回一份
// 文档模型。回得出来,说明这条能力从契约一路到运行时都是通的;回不出来(404/500/空),
// 那是发现,不是证据 —— 一个 `summary` 写错形状的布局正是这么答 500 的,而静态门全绿。

/** 契约里声明的可打印单据。 */
function documentLayouts(definition) {
  const app = definition?.app ?? definition ?? {};
  return (app.documents ?? []).filter(layout => layout?.id && layout?.entity);
}

/**
 * 要拿哪张布局、对哪个实体探。
 *
 * 只挑 `needs-ai` 的 capability 一族,而且**只挑这条需求自己点名的实体**上真的有布局的那些 ——
 * 「导出结账详情」这条需求的 `contractKeys` 里写着 `entity:CorteCaja`,而 `detalle-corte`
 * 正是那个实体的布局。点不上的需求一条都不带,因为一次成功的导出不证明另一件事也做了。
 */
export function capabilityProbePlan(ledger, definition, { max = 6 } = {}) {
  const layouts = documentLayouts(definition);
  if (layouts.length === 0) return [];
  const byEntity = new Map();
  for (const layout of layouts) {
    if (!byEntity.has(layout.entity)) byEntity.set(layout.entity, layout);
  }
  const rows = (ledger?.requirements ?? [])
    .filter(row => row?.state === 'needs-ai' && row?.family === 'capability' && row?.id);
  const plan = new Map();
  for (const row of rows) {
    for (const key of row.contractKeys ?? []) {
      const entity = /^entity:(.+)$/u.exec(String(key))?.[1];
      const layout = entity ? byEntity.get(entity) : null;
      if (!layout) continue;
      const entry = plan.get(layout.id) ?? { entity, layoutId: layout.id, requirementIds: [] };
      if (!entry.requirementIds.includes(row.id)) entry.requirementIds.push(row.id);
      plan.set(layout.id, entry);
      break;
    }
  }
  return [...plan.values()].slice(0, max);
}

/**
 * 拿一条真记录渲染一次。
 *
 * 记录是从产品自己读来的第一条,不是造出来的:一份对着造出来的 id 答 404 的探针,证不了
 * 任何东西,而它读起来和「导出坏了」一模一样。
 */
export async function runCapabilityProbes(plan, { url, credentials, role = null, fetchImpl = globalThis.fetch } = {}) {
  if (!url || typeof fetchImpl !== 'function') return [];
  const base = url.replace(/\/$/u, '');
  const actor = role ?? [...(credentials?.byRole?.keys() ?? [])][0] ?? null;
  const binding = actor ? await bindRole(url, actor, credentials, fetchImpl) : { headers: null, why: '这份构建没有可登录的角色' };
  // 绑不上时照旧发一次不带凭证的请求 —— 这一族问的是「这张版式渲染得出来吗」,不是
  // 「谁能渲染它」,所以退回一个身份不会把结论安到某个角色头上。但读不到记录时,原因要
  // 说的是绑定,不是「一条记录都没有」。
  const headers = binding.headers ?? {};
  const unbound = binding.headers ? null : binding.why;
  const rows = [];
  for (const entry of plan) {
    let record = null;
    try {
      const listed = await fetchImpl(
        `${base}/api/trpc/manusDomain.list?input=${trpcInput({ entity: entry.entity })}`, { headers },
      );
      const outcome = readTrpcOutcome(await listed.text());
      if (outcome.outcome !== 'allowed') {
        rows.push({ ...entry, receipts: [],
          why: `${entry.entity}: 读不到记录(${outcome.outcome}),没有可导出的行`
            + (unbound ? `,而这次请求没有绑上身份(${unbound})` : '') });
        continue;
      }
      const parsed = JSON.parse(await (await fetchImpl(
        `${base}/api/trpc/manusDomain.list?input=${trpcInput({ entity: entry.entity })}`, { headers },
      )).text());
      record = (parsed?.result?.data?.json ?? [])[0] ?? null;
    } catch (error) {
      rows.push({ ...entry, receipts: [], why: `unreachable: ${String(error?.message ?? error)}` });
      continue;
    }
    if (!record?.id) {
      rows.push({ ...entry, receipts: [], why: `${entry.entity}: 一条记录都没有,导出无从谈起` });
      continue;
    }
    try {
      const response = await fetchImpl(
        `${base}/api/trpc/manusDomain.document?input=${trpcInput({ entity: entry.entity, id: record.id, layoutId: entry.layoutId })}`,
        { headers },
      );
      const body = await response.text();
      const outcome = readTrpcOutcome(body);
      const model = outcome.outcome === 'allowed' ? JSON.parse(body)?.result?.data?.json : null;
      const rendered = Array.isArray(model?.fields ?? model?.rows)
        ? (model.fields ?? model.rows).length > 0
        : !!model && Object.keys(model).length > 0;
      rows.push({
        ...entry,
        recordId: record.id,
        receipts: rendered ? ['projected'] : [],
        ...(rendered ? {} : {
          why: `${entry.entity}/${entry.layoutId}: 服务端答 ${outcome.code ?? outcome.outcome},`
            + '没有可打印的内容 —— 这条编译出来的导出能力运行时是断的',
        }),
      });
    } catch (error) {
      rows.push({ ...entry, receipts: [], why: `unreachable: ${String(error?.message ?? error)}` });
    }
  }
  return rows;
}

/** capability 探针的可入账行。渲染不出内容的那一行一条都不写。 */
export function bankableCapabilityProbes(rows) {
  const banked = [];
  for (const row of rows ?? []) {
    if (!(row?.receipts ?? []).includes('projected')) continue;
    for (const requirementId of row.requirementIds ?? []) {
      banked.push({ requirementId, receipts: [...row.receipts] });
    }
  }
  return banked;
}

// ---------------------------------------------------------------------------
// 交付形态那一族:「响应式」「移动优先」「界面用某种语言」「用某个组件库」。
//
// 这些句子在契约里**没有键可以指向** —— 它们说的是产品长什么样、在什么尺寸下还能用、
// 用什么语言说话,而不是产品持有什么记录。`semantic-proof` 的最后一行因此把它们判成
// `request prose has no contract mapping`,永远 needs-ai,而 `judge --business` 逢
// needsAi > 0 即 disqualified。七道盲测里有五道最后卡在这一族。
//
// **不是给它开豁免,是给它一个真的证据来源。** 这三件事这条流水线本来就在量:
//
//   响应式   四个视口下页面横向有没有溢出(`judge --url` 量的就是这个)
//   语言     `documentElement.lang` / `dir` 与契约声明的 `locale` 对不对得上
//   组件库   产品自己 `client/src/components/ui` 下装了哪些原语(`verify` 的 library 门)
//
// 前两件是**运行时观察**,所以放在这里和另外三族一样探一次;第三件是磁盘上的事实,
// 由调用方读一次传进来。任何一件不成立就不给回执 —— 一个在 320px 下横向溢出的产品
// 拿不到「响应式」的证明,这正是反验的落点。

/** 这条需求说的是交付形态里的哪一件事。认不出来就不探。 */
export function deliveryFormClaim(text) {
  const value = String(text ?? '');
  if (/响应式|自适应|移动优先|移动端适配|适配(?:桌面|移动|手机|平板)|responsive|mobile[- ]first/iu.test(value)) {
    return 'responsive';
  }
  // 「界面使用土耳其语文案」「韩语界面」「葡萄牙语支持」都是同一句话的别的说法:产品用哪种
  // 语言说话。只认前两种拼写时,一份土耳其语训练计划台的这一行永远 needs-ai,而页面的
  // `<html lang>` 明明白白写着 tr。
  if (/界面(?:文本|语言|文案|使用|采用)|语(?:文案|界面|支持|显示)|语言切换|默认为(?:中文|英文|阿拉伯语|韩语|日语)|RTL|从右向左|interface language|written in [A-Z]|(?:土耳其|葡萄牙|西班牙|阿拉伯|意大利|波兰|印尼|俄|法|德|韩|日)语/u.test(value)) {
    return 'language';
  }
  if (/shadcn|组件库|设计系统|design system|component library/iu.test(value)) {
    return 'components';
  }
  return null;
}

/**
 * 要探哪几条。
 *
 * 只挑 `needs-ai` 且**没有契约键**的行:有键的行走原来的路,这里不插手。
 * 一种主张只探一次,同一种主张的多条需求共用那一次的观察。
 */
export function deliveryFormProbePlan(ledger, { max = 3 } = {}) {
  const byClaim = new Map();
  for (const row of ledger?.requirements ?? []) {
    if (row?.state !== 'needs-ai' || !row?.id) continue;
    if ((row.contractKeys ?? []).length > 0) continue;
    const claim = deliveryFormClaim(row.text);
    if (!claim) continue;
    const entry = byClaim.get(claim) ?? { claim, requirementIds: [] };
    if (!entry.requirementIds.includes(row.id)) entry.requirementIds.push(row.id);
    byClaim.set(claim, entry);
  }
  return [...byClaim.values()].slice(0, max);
}

/**
 * 在真浏览器里问这三件事。
 *
 * `openPage` 由调用方注入(smoke 已经有一个装好的浏览器),`primitives` 是 `verify` 的
 * library 门数出来的原语个数 —— 两样都不是这里造的。
 */
/**
 * 这三件事成不成立 —— 读的是**已经量好的观察**,不是这里再去开一次浏览器。
 *
 * `observation` 由调用方在浏览器还活着的时候采一次:每个视口下的横向溢出像素、
 * 渲染出来的 `<html lang dir>`、以及产品自己装了多少 UI 原语。分开的理由是 smoke 的
 * 浏览器在这一步之前就关了,而更要紧的是:判据是纯函数,反验才写得出来 ——
 * 「320px 溢出 17px 的产品拿不到响应式的证明」这条断言不需要一个真浏览器。
 */
export function runDeliveryFormProbes(plan, observation = {}) {
  const rows = [];
  const overflow = observation.overflowByWidth ?? {};
  const language = observation.language ?? {};
  const primitives = Number(observation.primitives ?? 0);
  const locale = String(observation.locale ?? '').toLowerCase();
  for (const entry of plan) {
    if (entry.claim === 'components') {
      rows.push(primitives > 0
        ? { ...entry, receipts: ['projected'], observed: { primitives } }
        : { ...entry, receipts: [], why: '产品里一个 UI 原语都没有装,这条主张没有承接' });
      continue;
    }
    if (entry.claim === 'responsive') {
      const widths = Object.keys(overflow).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
      if (widths.length === 0) {
        rows.push({ ...entry, receipts: [], why: '没有量到任何视口,这一条无从判断' });
        continue;
      }
      const worstAt = observation.worstAt ?? {};
      const overflowing = widths
        .filter(width => Number(overflow[width]) > 1)
        .map(width => `${width}px 超出 ${Math.round(Number(overflow[width]))}px`
          + (worstAt[width] ? `(${worstAt[width]})` : ''));
      rows.push(overflowing.length === 0
        ? { ...entry, receipts: ['projected'], observed: { widths, paths: observation.measuredPaths ?? ['/'] } }
        : { ...entry, receipts: [], why: `横向溢出:${overflowing.join('、')}`, overflowing });
      continue;
    }
    // language
    const seenLang = String(language.lang ?? '').toLowerCase();
    const sameLanguage = Boolean(locale) && seenLang.startsWith(locale.slice(0, 2));
    const rtlExpected = /^(?:ar|he|fa|ur)/u.test(locale);
    const dirRight = rtlExpected ? language.dir === 'rtl' : language.dir !== 'rtl';
    rows.push(sameLanguage && dirRight
      ? { ...entry, receipts: ['projected'], observed: { lang: language.lang, dir: language.dir } }
      : {
        ...entry,
        receipts: [],
        why: `契约声明 ${locale || '(未声明)'},页面报 lang=${language.lang ?? '?'} dir=${language.dir ?? '?'}`,
      });
  }
  return rows;
}

// ---------------------------------------------------------------------------
// 导出一族:「导出为 PDF / Excel / CSV」。
//
// 每张列表页出厂就带这三颗按钮,而 `capabilityProbePlan` 只探 `documents` 声明的可打印
// 单据 —— 于是一份把「PDF 与 Excel 导出」写了四遍的请求,只有契约键碰巧落在带布局的实体上
// 的那一句拿到回执,另外三句永远 needs-ai,`judge --business` 因此 disqualified,而产品
// 里三颗导出按钮各自都真的下载出了文件(实测 17KB 的 xlsx、14KB 的 PDF)。
//
// 证据来自浏览器:smoke 在列表页上按下每一种被点名的格式,记下真的落盘的字节数。一种格式
// 没下载下来,就没有那一条的回执 —— 一句「PDF 和 Excel」要两份文件都到。
const EXPORT_FORMATS = [
  { format: 'xlsx', test: /\b(?:xlsx|excel)\b/iu },
  { format: 'pdf', test: /\bpdf\b/iu },
  { format: 'csv', test: /\bcsv\b/iu },
];
const EXPORT_VERB = /导出|下载|匯出|\bexport(?:s|ed|ing|a[çc][aã]o|ar|e)?\b|\bdownload|\bdışa aktar/iu;

/** 这条需求点名了哪些导出格式;没有导出动词、或没点名格式,就是空。 */
export function exportFormatsClaimed(text) {
  const value = String(text ?? '');
  if (!EXPORT_VERB.test(value)) return [];
  return EXPORT_FORMATS.filter(({ test }) => test.test(value)).map(({ format }) => format);
}

/**
 * 要探哪几条:`needs-ai` 的 capability 行里点名了导出格式的。同一组格式共用一次观察。
 * 已经被单据探针证过的行不会在这里(它们不再 needs-ai)。
 */
export function exportProbePlan(ledger, { max = 12 } = {}) {
  const byFormats = new Map();
  for (const row of ledger?.requirements ?? []) {
    if (row?.state !== 'needs-ai' || row?.family !== 'capability' || !row?.id) continue;
    const formats = exportFormatsClaimed(row.text);
    if (formats.length === 0) continue;
    const key = formats.join('+');
    const entry = byFormats.get(key) ?? { claim: 'export', formats, requirementIds: [] };
    if (!entry.requirementIds.includes(row.id)) entry.requirementIds.push(row.id);
    byFormats.set(key, entry);
  }
  return [...byFormats.values()].slice(0, max);
}

/** 纯函数:观察里每一种被点名的格式都真的落盘了(字节 > 0),这一条才有回执。 */
export function runExportProbes(plan, observation = {}) {
  const downloads = observation?.exports?.downloads ?? {};
  const rows = [];
  for (const entry of plan) {
    const missing = (entry.formats ?? []).filter(format => !(Number(downloads[format]?.bytes) > 0));
    rows.push(missing.length === 0
      ? { ...entry, receipts: ['projected'], observed: {
        route: observation?.exports?.route ?? null,
        downloads: Object.fromEntries(entry.formats.map(format => [format, downloads[format].bytes])),
      } }
      : { ...entry, receipts: [], why: `导出没有落盘:${missing.map(format =>
        `${format}${downloads[format]?.why ? `(${downloads[format].why})` : ''}`).join('、')}`
        + (observation?.exports?.route ? `(在 ${observation.exports.route} 上按过)` : '(没有列表页可按)') });
  }
  return rows;
}

/** 导出探针的可入账行。 */
export function bankableExportProbes(rows) {
  const banked = [];
  for (const row of rows ?? []) {
    if (!(row?.receipts ?? []).includes('projected')) continue;
    for (const requirementId of row.requirementIds ?? []) {
      banked.push({ requirementId, receipts: [...row.receipts] });
    }
  }
  return banked;
}

// ---------------------------------------------------------------------------
// CRUD 一族:「填写…提交后创建计划」「编辑…保存后生效」这种句子。判据把它们归到 workflow
// 家族,要的是 `success-persisted` 一张回执 —— 而 smoke 刚刚在同一个 preview 上真的建了
// 一条、跨浏览器上下文读回来了。那就是这张回执,只是从来没有人把它写到这几行上:一份
// 训练计划台的「提交后创建计划并跳转详情」写了三遍,三遍 needs-ai,judge --business
// disqualified,而 smoke 的 create WeeklyPlan 是 pass。
const CRUD_REASON = /not backed by an executable action outcome: ([A-Za-z_][A-Za-z0-9_]*)\.(create|update|delete)\b/u;

/** 要探哪几条:needs-ai 的 workflow 行里,判据自己点名了「<实体>.<动词> 没有执行结果」的。 */
export function crudProbePlan(ledger, { max = 24 } = {}) {
  const byKey = new Map();
  for (const row of ledger?.requirements ?? []) {
    if (row?.state !== 'needs-ai' || !row?.id) continue;
    const match = CRUD_REASON.exec(String(row.reason ?? ''));
    if (!match) continue;
    const [, entity, verb] = match;
    const key = `${entity}.${verb}`;
    const entry = byKey.get(key) ?? { claim: 'crud', entity, verb, requirementIds: [] };
    if (!entry.requirementIds.includes(row.id)) entry.requirementIds.push(row.id);
    byKey.set(key, entry);
  }
  return [...byKey.values()].slice(0, max);
}

/** 纯函数:smoke 的结果里那个实体的那个动词真的持久化了,这一条才有回执。 */
export function runCrudProbes(plan, results) {
  const persisted = new Set();
  for (const row of results ?? []) {
    if (row?.status !== 'pass' || !row?.entity) continue;
    if (row.kind === 'mutation' && row.verb) persisted.add(`${row.entity}.${row.verb}`);
    if (row.kind === 'cross-context-persistence' && row.sourceVerb) persisted.add(`${row.entity}.${row.sourceVerb}`);
  }
  return (plan ?? []).map(entry => (persisted.has(`${entry.entity}.${entry.verb}`)
    ? { ...entry, receipts: ['success-persisted'] }
    : { ...entry, receipts: [], why: `${entry.entity}.${entry.verb}: smoke 这一轮没有跑到(或没有跑通)这个动词,没有可入账的持久化` }));
}

/** CRUD 探针的可入账行。 */
export function bankableCrudProbes(rows) {
  const banked = [];
  for (const row of rows ?? []) {
    if (!(row?.receipts ?? []).includes('success-persisted')) continue;
    for (const requirementId of row.requirementIds ?? []) {
      banked.push({ requirementId, receipts: [...row.receipts] });
    }
  }
  return banked;
}

/** 交付形态探针的可入账行。观察不成立的一条都不写。 */
export function bankableDeliveryFormProbes(rows) {
  const banked = [];
  for (const row of rows ?? []) {
    if (!(row?.receipts ?? []).includes('projected')) continue;
    for (const requirementId of row.requirementIds ?? []) {
      banked.push({ requirementId, receipts: [...row.receipts] });
    }
  }
  return banked;
}

// ---------------------------------------------------------------------------
// 第七族:生命周期。`semantic-proof` 用契约的 `transitions` 结构性地证了「草稿→审批→…」这类句子,
// 并在行上留下 `lifecycleEntity`;而 smoke 的通知探针刚刚**真的**把这个实体的一条记录推过了
// 一条边(`runNotificationProbe` 里 `movedBy` 记着是哪个角色推的)。那就是 `success-persisted`
// —— 一次服务端接受并落库的迁移,不是判据自己说的。没推过的实体不入账,判据照旧只认结构。
// ---------------------------------------------------------------------------
export function lifecycleProbePlan(ledger) {
  return (ledger?.requirements ?? [])
    .filter(row => typeof row?.lifecycleEntity === 'string' && row.lifecycleEntity)
    .map(row => ({ requirementId: row.id, entity: row.lifecycleEntity, field: row.lifecycleField ?? null }));
}

export function bankableLifecycleProbes(plan, results) {
  const moved = new Set((Array.isArray(results) ? results : [])
    .filter(row => row?.kind === 'notification' && row.movedBy && row.entity && row.to)
    .map(row => String(row.entity)));
  return (Array.isArray(plan) ? plan : [])
    .filter(entry => moved.has(String(entry.entity)))
    .map(entry => ({ requirementId: entry.requirementId, receipts: ['success-persisted'] }));
}
