// 请求要的是几种界面语言,以及产品答没答上。
//
// 这道判据存在的理由是一次实测:一份 PRD 明确写了「多语言界面」,交付出去的产品
// `locale` 是单值、语言切换器不渲染,而**每一道门都是绿的** —— 现有的 `interface-copy`
// 门只问「声明的那一门语言,渲染器的 pick() 补齐了没有」,它从不问「请求要了几门」。
// 于是多语言需求被静默降级成单语言,没有任何产物记下这件事发生过。
//
// 标定(仓库自己的 20 份 PRD 盲测段,即生成阶段真正读得到的那一段):命中 8/20。
// 抽查两条只靠语言名并列命中的 —— `01`「系统需支持阿拉伯语和英语双语界面」、
// `15`「双语支持：界面语言法语/英语」—— 都是真需求,0 误报。
//
// 一个反直觉但要紧的观测:命中的 8 题里有 3 题(`09`/`14`/`20`)**一个语言名都没出现**。
// `09` 的盲测段只写「多语言界面」,那句「德/英/荷/法/乌/俄」在评价标准段里,生成阶段
// 看不到。所以语境词本身必须是充分信号 —— 要求「至少列出一个语言名」会漏掉最该拦的
// 那一题。产品要哪几门语言是 AI 该补的,「要不要多语言」是这里能确定性判出来的。
const NAMES = {
  de: /德语|德文|German|Deutsch/i, en: /英语|英文|English/i, nl: /荷兰语|荷语|Dutch|Nederlands/i,
  fr: /法语|法文|French|Fran[çc]ais/i, uk: /乌克兰语|烏克蘭語|Ukrainian/i, ru: /俄语|俄文|Russian/i,
  pt: /葡萄牙语|葡语|Portuguese|Portugu[êe]s/i, es: /西班牙语|西语|Spanish|Espa[ñn]ol/i,
  it: /意大利语|Italian|Italiano/i, ar: /阿拉伯语|阿语|Arabic/i, tr: /土耳其语|Turkish|T[üu]rk[çc]e/i,
  zh: /中文|汉语|漢語|简体|繁體|Chinese/i, ja: /日语|日文|Japanese/i, ko: /韩语|韓語|韩文|Korean/i,
  pl: /波兰语|Polish/i, id: /印尼语|Indonesian/i, he: /希伯来语|Hebrew/i, th: /泰语|Thai/i,
};

// 「双语」要在这里,不在 NAMES 里:`15` 只写了「双语支持」加两个语言名,而
// `01` 写的是「双语界面」。少了它,这两题要靠语言名并列才命中,判据就脆在词序上。
const CONTEXT = /多语言|多語言|多国语|多國語|双语|雙語|语言切换|語言切換|切换语言|i18n|internationali[sz]/i;
const CONTEXT_EN = /multi.?lingual|multi.?language|bilingual|language\s+(switch|selector|toggle|picker|option)/i;

/**
 * @param {string} request `forge/user-prompt.md` 的原文 —— `derive` 的 `domainEcho`
 *   读的也是它,所以这道门不新增任何读盘。
 */
// 语境词命中的那一句如果说的是**邮件模板、文档或变更日志**的语言,它说的不是界面。实测一份内部平台:
// 「多语言邮件模板:8 个模板,7 种语言」+「CHANGELOG 用英文编写」让这道门判成要英文界面,而这份
// 请求的界面只有德语。按句排除:一句里同时出现语境词和这些非界面载体的,不算。界面句(「双语界面」
// 「界面语言法语/英语」「语言切换」)不含这些词,20 份标定题里的 8 条命中一条不丢。
const NOT_INTERFACE = /邮件|郵件|E-?Mail|email|模板|template|CHANGELOG|变更日志|更新日志|文档|文檔|document|注释|comment/i;
function interfaceSentences(text) {
  return String(text).split(/[\n。！？!?；;]+/u).filter(sentence => !NOT_INTERFACE.test(sentence));
}

export function requestLanguages(request) {
  const text = String(request || '');
  const interfaceText = interfaceSentences(text).join('\n');
  const languages = Object.entries(NAMES).filter(([, re]) => re.test(interfaceText)).map(([tag]) => tag);
  const context = CONTEXT.test(interfaceText) || CONTEXT_EN.test(interfaceText);
  // 判据只有语境词这一条。初版还有一个「并列出现 ≥2 个语言名」的分支,在 20 份 PRD 上
  // 与只用语境词**逐题同解**(两边都是同样的 8 题),丢失 0、改判 0,却会把
  // 「字段名用英文,界面中文」这种句子判成多语言需求。贡献为零的加宽只剩风险,所以删了。
  return { languages, context, multilingual: context };
}

/**
 * 产品这一侧答了什么。`app.languages` 是这道门要求的声明位置;`app.locale` 单值
 * 只说明了默认显示哪一门,它不是「支持多门」。
 */
export function declaredLanguages(payload) {
  const app = payload?.app ?? payload ?? {};
  const declared = Array.isArray(app.languages) ? app.languages.filter((tag) => typeof tag === 'string' && tag) : [];
  const locale = typeof app.locale === 'string' && app.locale ? app.locale : null;
  return { declared, locale };
}

export function languageGapFinding(request, payload, { allowSingleLanguage = false } = {}) {
  const asked = requestLanguages(request);
  if (!asked.multilingual || allowSingleLanguage) return null;
  const { declared, locale } = declaredLanguages(payload);
  if (declared.length >= 2) return null;
  const named = asked.languages.length ? `请求点名的是 ${asked.languages.join('/')}` : '请求没有逐一列出语言名';
  return {
    severity: 'block',
    code: 'NOCODE_LANGUAGES_UNDECLARED',
    detail: `请求要的是多语言界面(${named}),而这份 payload 的 \`app.languages\` `
      + `${declared.length ? `只有 ${declared.join('/')} 一门` : '缺席'}`
      + `${locale ? `,\`app.locale\` 是单值 \`${locale}\`` : ''}。`,
    why: '单值 `locale` 只说明默认显示哪一门,它不是「支持多门」。现有的 `interface-copy` '
      + '门只问「声明的那一门语言,渲染器补齐了没有」,它从不问「请求要了几门」——于是多语言'
      + '需求被静默降级成单语言,而每一道门都是绿的。一次实测里,一份点名要六门语言的产品'
      + '交付时 `translations` 为空、语言切换器因为只有一个 locale 而不渲染,该维度记零分。',
    fix: '在 payload 的 `app.languages` 里列出这个产品实际要提供的语言标签(BCP-47,例如 '
      + '`["de","en","nl"]`),`app.locale` 留作默认那一门。请求没有逐一点名时,由请求的目标'
      + '市场推导一组并写下来——写下来的才能被后面每一道门看见。若这个产品确实只做一门语言,'
      + '用 `--allow-single-language` 重跑,把这次省略记成一个**决定**而不是一次疏忽,'
      + '和 `--allow-field-loss` 同一个形状。',
    ...(asked.languages.length ? { requested: asked.languages } : {}),
  };
}
