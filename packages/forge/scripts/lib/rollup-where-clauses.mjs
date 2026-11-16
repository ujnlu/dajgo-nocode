// 一条 `rollup.where` 在运行时到底读不读得懂 —— **一份**判据，两道门共用。
//
// ## 为什么这个文件存在
//
// 同一份 `where` 曾经被两道门说成相反的话，而假的那句更显眼：
//
// - `new-sKills/scripts/derive-domain.mjs` 的 `integrityByDeclaration` 只认 `notIn` 与
//   `equals`，于是对 `{field:'amount', gte:5000}` 报「既没有 `notIn` 也没有 `equals`，
//   读出来是「不过滤」」。这句话出现在 `derive` **自己的回执**里 —— 作者先看到的就是它。
// - `no-code/dajgo-nocode/scripts/derive-precheck.mjs` 的 `NOCODE_ROLLUP_WHERE_INERT`
//   在 R16 按运行时逐行对齐过，对同一份声明说「通过」。
//
// R15 Lane D 用真 Chromium 证过哪一句是真的：四条明细 8000/1200/6000/900，
// `{field:'amount', gte:5000}` 渲染成 `2`。声明是对的，像素是对的，`derive` 那句话是假的。
// 实测这条假警报不止 `gte`：`gt`/`gte`/`lt`/`lte` 与 `in: [...]` 五种写法被同一句话一起冤枉。
//
// R16 修好了 nocode 那一侧，但**把判据抄了第二份**，并在注释里写下了这笔债：「真正的修法是
// 让 `derive-domain.mjs` 那一侧也读同一份判据」。R17-PLAN 第 3 条点名这个形状 ——
// 「同一语义两份实现」，本仓库已翻过四次，正确根因永远是「某个语义没有唯一的解析权威」。
// 这个文件就是那个权威在 `.mjs` 一侧的**唯一**落点。
//
// ## 为什么不直接 import 运行时那一份
//
// 权威实现是 TypeScript，住在
// `assets/manus-web-dev/ProviderAdapters/local-sqlite/server/manus-domain/rollup-fields.ts`
// 的 `rollupWhere()` 里。两道门都是 `.mjs`、都在裸 node 进程里跑（`node --test`、
// `node nocode.mjs`），没有 loader，`import` 一个 `.ts` 会直接抛
// `ERR_UNKNOWN_FILE_EXTENSION`。所以这里必然是**第二份表达**——但只能有第二份，不能有第三份。
//
// ## 为什么放在 forge 而不是 nocode
//
// 依赖方向是单向的：`no-code/dajgo-nocode/scripts/lib/assets.mjs` 的 `forgeRoot()` 会解析到
// forge 的根（vendored / sibling skill / dev checkout 三种布局），而 forge 从不反向解析 nocode
// —— nocode 的整个存在前提就是「shell out 到 forge 的编译器而不是重新实现它」。放在 nocode 里
// forge 就够不着；放在这里两边都够得着，而且 `package-tree.mjs` 的 `FORGE_OWN` 整个收 `scripts`
// 目录，所以打包时它跟着 vendored 副本一起进去，不需要动 build 的 allowlist。
//
// 改这个文件时：`rollup-fields.ts` 的 `rollupWhere()` 是权威，这里跟着它改，两处注释互指。
export const WHERE_BOUNDS = ['gt', 'gte', 'lt', 'lte'];

/**
 * 这条 `where` 在运行时留下了哪几个判据。空数组等于「运行时当它没写」。
 *
 * 逐行对齐 `rollup-fields.ts` 的 `rollupWhere()`：
 *
 *   gt / gte / lt / lte   `typeof value === 'number' && Number.isFinite(value)`
 *                         —— `NaN` 是 number，而和 `NaN` 比大小恒为 false，所以只有有限数算
 *   in                    `Array.isArray(inside) && inside.length > 0`
 *                         —— 空集合是一句读不懂的声明，不是「什么都不算」
 *   notIn                 `Array.isArray(notIn)`
 *   equals                `equals !== undefined`
 *
 * 那个函数最后一行是 `Object.keys(clause).length > 1`：一个字段名加**零个**判据才是
 * 「什么也没说」。所以「读出来是不过滤」这句话只对判据数为 0 时成立。
 */
export function whereClausesRead(rule) {
  if (!rule || typeof rule !== 'object') return [];
  if (typeof rule.field !== 'string' || rule.field === '') return [];
  const read = [];
  for (const bound of WHERE_BOUNDS) {
    const value = rule[bound];
    if (typeof value === 'number' && Number.isFinite(value)) read.push(bound);
  }
  if (Array.isArray(rule.in) && rule.in.length > 0) read.push('in');
  if (Array.isArray(rule.notIn)) read.push('notIn');
  if (rule.equals !== undefined) read.push('equals');
  return read;
}

/**
 * 键写了、值读不出来时该对作者说的那句话。
 *
 * 两道门共用同一句，因为它们说的是同一件事。`gte: NaN` 与 `in: []` 都落在这里 ——
 * 两者都会让那一列静默退回「每一行都算」，一个作者以为自己过滤过的合计。
 */
export function unreadableClauseReason(rule) {
  const written = Object.keys(rule ?? {}).filter(key => key !== 'field');
  return written.length === 0
    ? '只有一个 `field`，一个判据都没有 —— 运行时读出来是「不过滤」'
    : `\`${written.join('` / `')}\` 写了，但值读不出来：`
      + '`gt`/`gte`/`lt`/`lte` 要有限数字，`in` 要非空数组，`notIn` 要数组';
}

/**
 * 一条落地了的 `where` 读回给作者听。`integrityByDeclaration` 的回执用它。
 *
 * 按运行时真正留下的那几个判据讲，而不是只讲 `notIn`/`equals` 两种 —— 一份回执说漏了
 * 作者写的那一条，和报错说他写错了一样让人回去改对的东西。
 */
export function landedClauseSentence(rule) {
  const read = whereClausesRead(rule);
  const parts = [];
  if (read.includes('equals')) parts.push(`等于 ${JSON.stringify(rule.equals)}`);
  if (read.includes('notIn')) parts.push(`不在 [${rule.notIn.join(', ')}] 里`);
  if (read.includes('in')) parts.push(`在 [${rule.in.join(', ')}] 里`);
  for (const bound of WHERE_BOUNDS) {
    if (read.includes(bound)) parts.push(`${BOUND_WORDS[bound]} ${rule[bound]}`);
  }
  return parts.join('且');
}

const BOUND_WORDS = { gt: '大于', gte: '不小于', lt: '小于', lte: '不大于' };
