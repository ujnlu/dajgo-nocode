// 每个评测账号一个自己的 PIN,以及把它写成运行时认得的散列。
//
// `evalAccess.pinHash` 是一个标量:一份契约一个 PIN,于是四个评测账号必然同一串,审计留痕
// 12/12 全是同一个遮罩,分不出是谁(U31)。这里从账号本身派生**互不相同**、且稳定的四位数
// (同一份账号表每次同一批),`derive` 把它散列进 `evalAccess.accounts[].pinHash`,明文
// 不进域 —— 交付说明和 judge/smoke 的换票点用同一个确定性函数从 identifier 重算出来。
//
// 这个函数在 dajgo-nocode 里有一份逐字相同的副本(`scripts/lib/eval-access-pins.mjs`):
// nocode 只能在运行时解析到 forge 的位置,静态导入不成立。两份由 nocode 的测试钉成同一个
// 函数 —— 改这里必须同时改那边,否则交付说明印出来的 PIN 和入库的散列对不上。
//
// 四位数取自 sha256 的前 32 位,撞了就带序号再散一次;清一色的四位(0000、7777)不发,
// 那是「没设」的样子。
import { createHash, randomBytes, scryptSync } from 'node:crypto';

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

// 与适配器 `account-sign-in.ts` 的 `hashAccountPasscode` 同一个格式:`scrypt-v1$salt$digest`,
// salt 16 字节、digest 32 字节,都是 base64url。`verifyAccountPasscode` 按前缀认它。
// 这里不导入那个 .ts:`derive` 在没有适配器的位置也要能跑,而格式只有这三行。
// forge 的测试拿 `verifyAccountPasscode` 反验这里的输出,格式漂移会当场红。
export function hashPasscodeScryptV1(passcode) {
  const salt = randomBytes(16).toString('base64url');
  const digest = scryptSync(String(passcode), salt, 32).toString('base64url');
  return `scrypt-v1$${salt}$${digest}`;
}

export const PER_ACCOUNT_PIN = 'per-account';

/**
 * `evalAccess.pin: "per-account"` 编译成 `accounts[].pinHash`。
 *
 * 没写这个键的载荷原样返回(同一个对象引用),所以既有产品逐字节不变。写了别的值一律拒绝:
 * 一个明文 PIN 写在这里会被编译进 `domain-plan.json`,那是把口令提交进仓库。
 * 已经自带 `pinHash` 的账号保留自己的;共享的标量 `pinHash` 不再写出 —— 它正是 U31 的成因。
 */
export function compileEvalAccessPins(given) {
  if (!given || typeof given !== 'object' || given.pin === undefined) return given;
  if (given.pin !== PER_ACCOUNT_PIN) {
    throw new Error(`DERIVE_INVALID: evalAccess.pin must be "${PER_ACCOUNT_PIN}" — a plaintext PIN is never written into the domain; per-account PINs are derived from each identifier and only their scrypt-v1 hashes are compiled`);
  }
  const accounts = Array.isArray(given.accounts) ? given.accounts : [];
  // 按 trim 过的 identifier 派生:`domain-plan.mjs` 的投影会 trim,交付说明和换票点读的是
  // 投影后的那一个,两边的键必须是同一串。
  const identifierOf = account => (typeof account?.identifier === 'string' ? account.identifier.trim() : '');
  const pins = evalAccessPins(accounts.map(identifierOf));
  const { pin: _pin, pinHash: _shared, ...rest } = given;
  return {
    ...rest,
    accounts: accounts.map(account => {
      const pin = pins.get(identifierOf(account));
      if (!pin || (typeof account.pinHash === 'string' && account.pinHash !== '')) return account;
      return { ...account, pinHash: hashPasscodeScryptV1(pin) };
    }),
  };
}
