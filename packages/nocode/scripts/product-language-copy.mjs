/**
 * 进入产物的用户可见文案里,与产品语言不符的硬编串。
 *
 * 实测现象:一个**阿拉伯语**产品新建账号之后弹出来的是一张**中文**对话框 ——「初始密码」
 * 「该密码只显示一次…」「复制密码」「我已保存」。整份交付里再没有第二处中文,验收把它记在
 * D2.1(0.6):文案语言与产品语言不符。根因不是翻译漏了,是那四句话从来没有进入翻译体系。
 *
 * ---------------------------------------------------------------------------------------
 * 边界 —— 这一条最容易判反,所以先把它钉死。
 *
 * 这个仓库的**注释和测试名字是中文,那是对的**。它们写给维护者,一个字都不进产物;本文件这一整段
 * 注释就是中文,而且必须是。要拦的只有一类东西:**渲染出去给读者看的字符串**。
 *
 * 两者在语法上是分得开的,不需要猜:
 *
 *   - 注释 —— `//` 与 `/* … *​/` 之间的一切。整段剥掉再看。
 *   - JSX 的文本子节点与属性字面量 —— `<h2>初始密码</h2>`、`aria-label="初始密码"`。
 *     这些**就是**印到屏幕上的那些字,没有第二种读法。
 *   - `pick({ … })` 的每一个语言支 —— `zh: '初始密码'` 是**对的**,它是中文产品该读到的那一句。
 *     一句中文出现在 `zh` 键下是这个体系正常工作的样子;出现在 JSX 里才是缺陷。
 *
 * 所以判据是:**剥掉注释、剥掉 `pick()` 调用之后,JSX 的文本与属性里不许再有 CJK**。
 * 剥 `pick()` 那一步是这条判据的全部精度所在 —— 不剥它,52 个文件 386 条文案里每一条 `zh:`
 * 都会被报出来,这道门第一次跑就是几百条假红,而一道假红的门教会读者的第一件事是忽略它。
 *
 * ---------------------------------------------------------------------------------------
 * 为什么 `pick()` 就是「进了翻译体系」的判据,而不是又一个约定。
 *
 * `copy-language.mjs` 的 `extract` / `insert` 两条命令是按 **`en:` 这个键**扫全树的
 * (`sitesIn` 的正则就是对 `en:` 加 `g` 标志的那一条,而且它自己会跳过注释里的 `en:`)。于是:
 *
 *   一句写死在 JSX 里的文案,对那两条命令是**不可见的** —— `extract` 抽不到它,`insert` 补不了
 *   它,加一门语言时它原地不动。它不是「还没翻译」,是**永远不会被翻译**。
 *
 * 这也解释了为什么它能活到交付:`verify` 的 `interface-copy` 门查的是 `localeCopyCoverage`,
 * 而那个函数数的同样是 `pick()` 站点 —— 一句不在体系里的文案对分母和分子都不贡献,覆盖率照样
 * 100%。一份 pl-PL 请求曾在这道门上读到 0/386,那次是**站点在、译文缺**;这一次是站点根本不在,
 * 于是连报都不报。测量和运行时对同一件事各说各话时,绿色不代表任何东西。
 *
 * ---------------------------------------------------------------------------------------
 * 语料标定 —— `template-fragment/structures/` 全树(`.ts` / `.tsx`):
 *
 *   扫到的文件                                          127 个
 *   剥掉注释与 pick() 后 JSX 里仍有 CJK 的文件            1 个 = `initial-password-receipt.tsx`
 *   该文件命中的串                                       5 条(标题、说明、两个按钮,标题另出现在 aria-label)
 *
 * 1/127 正是这条判据该有的样子:这个仓库的翻译体系是好的,漏的就这一处。命中率高才是坏消息 ——
 * 那说明判据把注释或 `pick()` 的语言支算进来了,回去看上面那段边界。
 *
 * ---------------------------------------------------------------------------------------
 * 为什么只报不补。
 *
 * 补它要**为 15 门语言各写一句**。这个仓库的语言集是 15 门(`PRINT_COPY` / `FOOTER_COPY` 那一份),
 * 而机器翻译一句「该密码只显示一次,请立即复制并安全交给账号本人」进阿拉伯语和土耳其语,得到的
 * 是一句没人校对过的话印在一张关于**凭据**的对话框上。这个仓库对「认不出来就不编」这条规矩付过
 * 学费(`historyLabel` 认不出的动作原样印、`actorName` 对不透明标识返回 `null`),文案这一侧
 * 没有理由自成一套。所以这里报的是一道题,答案是把那四句包进 `pick({ … })` —— 包进去之后
 * `copy-language.mjs insert <lang>` 就能按正常流程补齐它,那是这件事该走的那条路。
 */

/** 一个 CJK 字符。日文假名与韩文谚文不在里面:它们不会被误当成「仓库自己的注释」。 */
const CJK = /[\u4e00-\u9fff]/u;

/**
 * 把注释换成等长空白 —— 剥掉但不移位,这样报出来的行号还是源文件的行号。
 *
 * 块注释与行注释都剥。字符串里出现的 `//`(比如一条 URL)会被误剥,而那对这条判据无害:
 * 误剥只会让这道门少报,不会让它多报,而少报的那一种是「一句 CJK 文案里恰好有个 //」。
 */
export function withoutComments(source) {
  return String(source ?? '')
    .replace(/\/\*[\s\S]*?\*\//gu, match => match.replace(/[^\n]/gu, ' '))
    .replace(/\/\/[^\n]*/gu, match => match.replace(/[^\n]/gu, ' '));
}

/**
 * 把 `pick({ … })` 的整个调用换成等长空白。
 *
 * 这一步是判据的精度所在:`zh: '初始密码'` 是**对的**,它是中文产品该读到的那一句。不剥它,
 * 全树 386 条文案会全数变成假红。
 *
 * 括号配平地扫,不用正则匹配收尾 —— 一个 `pick({ … })` 里嵌着模板串、嵌着 `${}`、嵌着引号,
 * 任何「扫到第一个 `})`」的写法都会在第一个嵌套上断掉。
 */
export function withoutPickCalls(source) {
  const text = String(source ?? '');
  let out = '';
  let index = 0;
  while (index < text.length) {
    const at = text.indexOf('pick(', index);
    if (at < 0) {
      out += text.slice(index);
      break;
    }
    out += text.slice(index, at);
    let depth = 0;
    let cursor = at + 'pick'.length;
    let quote = '';
    while (cursor < text.length) {
      const char = text[cursor];
      if (quote) {
        if (char === '\\') { cursor += 2; continue; }
        if (char === quote) quote = '';
        cursor += 1;
        continue;
      }
      if (char === "'" || char === '"' || char === '`') { quote = char; cursor += 1; continue; }
      if (char === '(' || char === '{') depth += 1;
      if (char === ')' || char === '}') {
        depth -= 1;
        if (depth === 0) { cursor += 1; break; }
      }
      cursor += 1;
    }
    // 整段换成等长空白,保住行号。
    out += text.slice(at, cursor).replace(/[^\n]/gu, ' ');
    index = cursor;
  }
  return out;
}

/** JSX 的文本子节点:`>文字<`,中间不许有 `{}` 和标签符号 —— 那才是纯文本。 */
const JSX_TEXT = />([^<>{}]*)</gu;

/** JSX 的属性字面量:`aria-label="初始密码"`。只查会印给人看的那几个属性。 */
const VISIBLE_ATTRS = /\b(aria-label|aria-description|placeholder|title|alt|label)\s*=\s*"([^"]*)"/gu;

/**
 * 一个文件里进了产物、却写死了 CJK 的用户可见串。
 *
 * `source` 是 `.ts` / `.tsx` 全文,`file` 只用来报位置。
 */
export function hardcodedCopyProblems(source, file = '(unknown)') {
  const stripped = withoutPickCalls(withoutComments(source));
  const problems = [];
  const lineAt = offset => stripped.slice(0, offset).split('\n').length;
  const add = (text, offset, kind) => {
    const value = text.trim();
    if (value === '' || !CJK.test(value)) return;
    problems.push({
      file,
      line: lineAt(offset),
      kind,
      text: value,
      what: 'a user-visible string is hardcoded in one language and never enters the copy system',
      detail: `\`${value}\` is rendered as ${kind} and is not inside a \`pick({ … })\`, so `
        + '`copy-language.mjs` cannot see it: `extract` scans for the `en:` key, which this '
        + 'string does not have, and `insert <lang>` therefore leaves it untouched. It is not '
        + 'untranslated — it is *untranslatable*, and an Arabic product renders it in Chinese. '
        + '`verify`\'s interface-copy gate counts `pick()` sites too, so a string outside the '
        + 'system contributes to neither numerator nor denominator and the coverage reads 100% '
        + 'while the dialog is in the wrong language. Wrap it in `pick({ in, zh, \'zh-TW\', pt, '
        + 'ru, en, pl, fr, de, it, es, ja, ar, ko, tr })` — the 15-language set `PRINT_COPY` '
        + 'and `FOOTER_COPY` already use. No translation is written here: 15 machine-translated '
        + 'sentences on a credentials dialog is exactly the invention this repository refuses '
        + 'everywhere else (`historyLabel` prints an action it cannot read, `actorName` returns '
        + 'null for an opaque id). Once it is a `pick()` site, `copy-language.mjs insert <lang>` '
        + 'fills it by the normal route. Comments and test names in Chinese are correct and are '
        + 'stripped before this check — only rendered strings are reported.',
    });
  };
  for (const match of stripped.matchAll(JSX_TEXT)) add(match[1], match.index, 'JSX text');
  for (const match of stripped.matchAll(VISIBLE_ATTRS)) {
    add(match[2], match.index, `the \`${match[1]}\` attribute`);
  }
  return problems;
}
