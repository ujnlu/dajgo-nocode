// 一份请求写了两个产品的时候，拆分这件事必须发生在授权那一轮**之前**。
//
// forge 的 `brief` 已经把话说全了：`TWO_PRODUCTS` 报出请求自己打的两个标记，`decideSplit`
// 说「每个根各 brief 各 scaffold 一次」，`AUDIENCE_CONFLICT` 说 toB/toC 两边都解析到了真包、
// 而 `audience` 只是因为平局总得落一边才落在 tob 上。
//
// 实测的那次运行读到了这三段，想了一会儿，决定「一个根、hybrid 受众」，写了一份 461 行的
// payload，然后在 `derive` 上撞到：
//
//   DERIVE_INVALID: the request says "hybrid" in so many words and the payload declares
//   "tob". Two declarations in conflict is not something this can settle.
//
// 那次授权回合是 8 分 44 秒，全部作废 —— 而拒绝它的那条规则在 `brief` 的时刻就已经可判了。
// 这里说的不是 forge 已经说过的话（那三段照旧原样打出去），而是它没说的那句：**不拆的代价
// 是一次完整的授权回合，而且是在它写完之后才收到账单**。加上拆完之后两个根怎么共用一份
// 后端 —— `preview --data-dir` 加第二个根的 `--no-seed`，这是「两个根不等于两份数据」唯一
// 可打出来的写法。
//
// 只在 forge 自己报了这两个键之一时说话：单一受众的请求这里一个字都不付。
const MARKER_KEYS = ['TWO_PRODUCTS', 'AUDIENCE_CONFLICT'];

/** 这份 brief 是不是在说「这里有两个产品」。 */
export function declaresTwoProducts(brief) {
  if (!brief || typeof brief !== 'object') return false;
  return MARKER_KEYS.some(key => Boolean(brief[key]));
}

/**
 * 拆分要在授权前做的那句话，或者 `null`。
 *
 * `packs` 直接来自 forge 的解析结果：两个包名就是两个根各自该落在哪一边，不用再猜一次。
 */
export function splitNote(brief) {
  if (!declaresTwoProducts(brief)) return null;
  const packs = Array.isArray(brief.packs) ? brief.packs.filter(pack => typeof pack === 'string') : [];
  const audienceOf = pack => (String(pack).startsWith('toc/') ? 'toc' : 'tob');
  const roots = packs.length >= 2
    ? packs.map(pack => ({ audience: audienceOf(pack), pack }))
    : [{ audience: 'tob', pack: null }, { audience: 'toc', pack: null }];
  return {
    detail: 'forge reports this request as two products. Split it into two roots now, before '
      + 'any payload is authored — this is the last moment the decision is free.',
    why: '`derive` refuses a payload whose `audience` disagrees with a request that names both '
      + '(`DERIVE_INVALID: the request says "hybrid" … and the payload declares "tob"`), and it '
      + 'refuses it *after* the authoring turn rather than before it. Measured on one run: '
      + '8m44s of authoring — 9 entities, 9 state machines, 6 roles, 13 Views — met that '
      + 'refusal and had to be re-briefed against half the request before any of it could be '
      + 'used. Nothing between `brief` and `derive` asks the question, so it has to be asked here.',
    roots: roots.map(({ audience, pack }) => ({
      audience,
      ...(pack ? { pack } : {}),
      brief: `nocode brief ./app-${audience} --prompt-stdin  # only the ${audience} half of the request, `
        + 'with the other half\'s toB/toC marker removed — a half that still says both words '
        + 'resolves to `hybrid` again',
    })),
    sharedBackend: 'Two roots are not two datasets. Seed one, then start the second against the '
      + 'first: `nocode preview <first> --data-dir <dir>` and `nocode preview <second> '
      + '--data-dir <dir> --no-seed`. Without it a booking made on the consumer side is not the '
      + 'one the operations side confirms, which is usually the point of asking for both.',
  };
}
