// 每个评测账号一个自己的 PIN(U31)。
//
// `evalAccess.pinHash` 是一个标量:一份契约一个 PIN,于是四个评测账号必然同一串,审计留痕
// 12/12 全是同一个遮罩,分不出是谁。这里从账号本身派生**互不相同**、且稳定的四位数(同一份
// 账号表每次同一批)。`derive` 用同一个函数把它散列进 `evalAccess.accounts[].pinHash`,明文
// 不进域;交付说明、judge、smoke 和收据探针在这里按 identifier 重算,所以能对上入库的散列。
//
// 这是 forge `scripts/lib/eval-access-pins.mjs` 里 `evalAccessPins` 的逐字副本:nocode 只能
// 在运行时解析到 forge 的位置,静态导入不成立。`tests/per-account-pin-credentials.test.mjs`
// 把两份钉成同一个函数 —— 改这边必须同时改那边。
//
// 四位数取自 sha256 的前 32 位,撞了就带序号再散一次;清一色的四位(0000、7777)不发,
// 那是「没设」的样子。
import { createHash } from 'node:crypto';

export function evalAccessPins(accounts) {
  const pins = new Map();
  const taken = new Set();
  for (const account of accounts ?? []) {
    const key = typeof account === 'string'
      ? account
      : String(account?.identifier ?? account?.email ?? account?.login ?? account?.id ?? '');
    if (key === '' || pins.has(key)) continue;
    for (let attempt = 0; ; attempt += 1) {
      const digest = createHash('sha256').update(`${key}#${attempt}`).digest();
      const pin = String(digest.readUInt32BE(0) % 10000).padStart(4, '0');
      if (taken.has(pin) || /^(\d)\1{3}$/u.test(pin)) continue;
      taken.add(pin);
      pins.set(key, pin);
      break;
    }
  }
  return pins;
}

/**
 * 换票时该送哪个 PIN。
 *
 * `evalCredentialsFor` 给出两种形状:共享的 `pin`(`NOCODE_EVAL_PIN`,或共享 `pinHash` 时
 * 由环境变量给),和按角色的 `pinByRole`(账号自带 `pinHash` 时从 identifier 重算)。每一个
 * `evalSignIn` 换票点都经这里取,漏掉一处就是「一扇好的门被读成一个坏的产品」那条缺陷再来
 * 一次(`pin-armed-sign-in-reaches-every-prober.test.mjs`)。没有 PIN 时返回 undefined,
 * 请求体里就不出现这个键 —— 既有产品的换票体逐字节不变。
 */
export function evalPinFor(credentials, role) {
  if (!credentials) return undefined;
  const own = role !== undefined && role !== null ? credentials.pinByRole?.get?.(role) : undefined;
  return own || credentials.pin || undefined;
}

/**
 * 从 `domain-plan.json` 的 `evalAccess` 读出每个角色的 PIN。
 *
 * 环境变量压过重算:`NOCODE_EVAL_PIN` 在场时它就是每个账号的 PIN(共享 `pinHash` 的产品只有
 * 这一条路,PIN 不在契约里)。没有它时,带 `pinHash` 的账号按 identifier 重算 —— `derive` 写
 * 散列时用的正是同一个确定性函数。返回 `{ pin?, pinByRole }`,两者都可能缺席。
 */
export function evalPinsOf(declared, byRole, env = process.env) {
  const accounts = Array.isArray(declared?.accounts) ? declared.accounts : [];
  const armed = Boolean(declared?.pinHash) || accounts.some(account => Boolean(account?.pinHash));
  const shared = armed && env.NOCODE_EVAL_PIN ? String(env.NOCODE_EVAL_PIN) : '';
  const pinByRole = new Map();
  if (armed && !shared) {
    const pins = evalAccessPins(accounts.map(account => account?.identifier));
    for (const [role, identifier] of byRole?.entries?.() ?? []) {
      const account = accounts.find(row => row?.identifier === identifier);
      if (account?.pinHash && pins.has(identifier)) pinByRole.set(role, pins.get(identifier));
    }
  }
  return { ...(shared ? { pin: shared } : {}), ...(pinByRole.size > 0 ? { pinByRole } : {}) };
}
