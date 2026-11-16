// 「请求逐条列出的功能模块,payload 给了几个面」——只在 §7 什么都没说的时候问。
//
// `journey-coverage.mjs` 已经拿 §7「页面与信息架构」对过 `views[]`,并且在自己的注释里
// 写明「§4 的步骤是同一批页面的另一种写法,从它再读一遍只会把同一条旅程报两次」。这里补的
// 是它够不到的那一半:**§7 是样板句的时候**。在 101 份真实请求上量过 —— 49 份(49%)的 §7
// 写着「本维度未由用户明确约束，由 Builder 自主设计」,于是那道门一条页面都读不到;而这 49
// 份里有 40 份的 §5 逐条列着功能模块,中位 8 条。也就是说:**最需要一份页面清单的那一半请求,
// 恰好是现有判据完全沉默的那一半。**
//
// 实测代价:一份招标聚合 PRD 的 §5 点名「提案和异议文档生成」和「第三方集成」,payload 一个
// 面都没给,brief / derive / verify / judge --business 四道全绿 —— `verify.capabilities` 只看
// 已声明实体的动词,而这三个模块连实体都没有,任何一道门都看不见它们。按冻结 rubric 逐条实测,
// 这三条各拿 0 分,合计吃掉最终分的 0.98/10。
//
// **report-only,永远不 block。** 判据的分母是作者写下的模块名,而模块名和页面标题本来就
// 不必同名(「管理面板」在产品里是「公司过滤配置 + 用户管理」两页)。误报的代价必须只是
// 一行字,不是删掉一个对的产品 —— 见 `audience-cue-hard-filter` 那次教训。所以这里的价值
// 不在拦截,而在**把 165 条 REQUEST_GAP 词碎片换成 8 行看得完的模块表**,并且落在 derive:
// 那是声明还加得上的最后时刻。

const PAGE_SECTION = /^#{1,6}\s*7[.、)]?\s*(页面与信息架构|页面与资讯架构|Pages and information architecture|Pages)/iu;
const MODULE_SECTION = /^#{1,6}\s*\d*[.、)]?\s*(功能模块|功能清单|功能列表|核心功能|模块清单|主要功能|功能范围|Functional modules|Feature list|Features)/iu;
// 「本维度未由用户明确约束」——题面自己的样板句。有它就等于 §7 没有内容。
const UNCONSTRAINED = /未由用户明确约束|由\s*Builder\s*.{0,20}自主设计|not constrained by the user/u;

// 脚手架**总是**发的东西。少了这份豁免,每一个 ToB 产品都会被报「没有认证页」「没有管理面板」,
// 而两者都是假的:`EvalSignIn` 随每次 scaffold 出厂,管理面本身就是按角色收窄的那几页。
// 名单只放「这个渲染器确实无条件提供」的那几类,不放「大概会有」的。
const SHIPPED = [
  { test: /登录|登陆|注册|认证|鉴权|授权|权限|账号|密码|sign[- ]?in|log[- ]?in|auth|permission/iu,
    by: '每次 scaffold 出厂的 `EvalSignIn` 门与 `roles` 授权' },
  { test: /审计|日志|操作记录|activity|audit log/iu, by: '运行时的 `manus_audit` 与记录详情里的流程历史' },
  { test: /导出|export|下载报表|csv|excel/iu, by: '每张列表页出厂即带的 CSV / Excel / PDF 导出' },
  { test: /搜索|检索|筛选|过滤|search|filter/iu, by: '每张列表页出厂即带的页内搜索与列筛选' },
];

// 「管理面板」这一类模块名从来不是一个页面,而是**若干按角色收窄的页面**的统称。产品里
// 叫「公司过滤配置」和「用户管理」,和这个名字一个字都不重合 —— 拿名字去比必然报假。
// 判据换成结构:这份 payload 里有没有任何一处按角色收窄的入口。有,这个模块就有着落。
const ADMIN_SURFACE = /管理面板|管理后台|后台管理|后台|控制台|admin panel|back ?office|console/iu;

// 「多语言切换」也不是一个页面:外壳在 `translations` 非空时自己画语言菜单(`language-switcher.tsx`),
// 选中的语言经 `localized-contract.ts` 换整套标签、经 `main.tsx` 定 `dir`。判据同样换成结构:
// 这份 payload 声明了第二套标签没有。没声明,这个模块就是真的没做,照旧列在 uncovered 里。
const LANGUAGE_MENU = /多语言|语言切换|切换语言|国际化|i18n|multi-?lang|language (?:switch|toggle|menu)|localis|localiz/iu;
function hasLanguageMenu(payload) {
  const app = payload?.app ?? payload ?? {};
  const translations = app.translations && typeof app.translations === 'object' ? Object.keys(app.translations) : [];
  return translations.length > 0 || listOf(app.languages).length > 1;
}
function hasRoleScopedSurface(payload) {
  const app = payload?.app ?? payload ?? {};
  if (listOf(app.navigation).some(entry => Array.isArray(entry?.roles) && entry.roles.length > 0)) return true;
  const roles = app.roles?.roles ?? app.roles ?? {};
  if (!roles || typeof roles !== 'object') return false;
  // 两个角色对同一个实体拿到不同的写权限,就已经是一个「管理面」了。
  const grants = Object.values(roles).filter(role => role && typeof role === 'object');
  return grants.length > 1 && grants.some(role => {
    const entities = role.entities ?? {};
    return Object.values(entities).some(grant => grant && typeof grant === 'object' && grant.create);
  }) && grants.some(role => {
    const entities = role.entities ?? {};
    return Object.values(entities).every(grant => !grant || typeof grant !== 'object' || !grant.create);
  });
}

// 「其他：A，B，C」——名字是个占位词,真正的模块在描述里。不拆开就只报得出「其他」,
// 而「其他」永远既不匹配也不可行动。实测一份 PRD 的这一行藏着三个模块,其中两个真的没建。
const FILLER = /^(其他|其它|其余|附加|补充|others?|misc(ellaneous)?|extras?)$/iu;
// 不按「和 / 及」拆。「提案和异议文档生成」是两个模块共用一个后缀,拆开会得到「提案」这种
// 读不出是什么的碎片;整条留着,作者一眼就知道指的是哪两件事。
function fragments(item) {
  const body = String(item ?? '').split(/[：:]/u).slice(1).join('：');
  return body.split(/[、，,;；]/u)
    .map(part => part.replace(/\*\*/gu, '').replace(/[（(][^）)]*[）)]/gu, '')
      .replace(/^[\s。．.]+|[\s。．.]+$/gu, '').trim())
    .filter(part => part.length >= 2 && part.length <= 24);
}

// 请求自己写了「当前不做」的模块,报出来只是噪声 —— 作者已经决定过一次了。
const OUT_OF_SCOPE = /范围外|不在本期|不在\s*v?\d|暂不|暂缓|后续版本|下一期|later phase|out of scope|not in v\d/iu;

function sectionLines(text, heading) {
  const lines = String(text ?? '').split('\n');
  const start = lines.findIndex(line => heading.test(line.trim()));
  if (start < 0) return null;
  const out = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    if (/^#{1,6}\s/u.test(lines[i].trim())) break;
    out.push(lines[i]);
  }
  return out;
}

function listItems(lines) {
  const out = [];
  for (const raw of listOf(lines)) {
    const text = raw.trim();
    const match = /^[-*·•]\s*(.+)$/u.exec(text) ?? /^\d+[.、)]\s*(.+)$/u.exec(text);
    if (match) out.push(match[1].trim());
  }
  return out;
}

/** 「模块名：一句描述」里的名字。粗体、编号和描述都不是名字。 */
export function moduleName(item) {
  const head = String(item ?? '').split(/[：:]/u)[0];
  return head.replace(/\*\*/gu, '')
    .replace(/^[（(【[]|[）)】\]]$/gu, '')
    // 一条没有冒号的清单项(「成员数据。」)整行就是名字,句号是标点不是名字的一部分。
    .replace(/^[\s。．.、,，]+|[\s。．.、,，]+$/gu, '')
    .trim();
}

/** §7 有没有真的列出页面。没有(缺席、样板句、或一条列表项都没有)才轮到这个模块说话。 */
export function pageSectionIsSilent(request) {
  const section = sectionLines(request, PAGE_SECTION);
  if (!section) return true;
  if (section.some(line => UNCONSTRAINED.test(line))) return true;
  return listItems(section).length === 0;
}

/** payload 里所有能承接一个模块名的标签。 */
// `?? []` 不够:一个写成 `{}` 的 `navigation` 既不是 nullish 也不可迭代,`for...of` 当场抛,
// 而这个模块跑在 `derive-precheck` 里 —— 一次抛异常会带走整条 derive,给的还是一个和缺声明
// 毫无关系的报错。一个 report-only 的判据没有资格让任何一次 derive 失败。
// 字符串更阴:`for...of "nope"` 不抛,它逐字符遍历,悄悄把噪声当成标签。所以判 `isArray`。
const listOf = value => (Array.isArray(value) ? value : []);

function surfaceLabels(payload) {
  const app = payload?.app ?? payload ?? {};
  const labels = [];
  for (const view of listOf(app.views)) {
    labels.push(view?.title, view?.id);
    // 与实体上的 `requestTerm` 同一件事,在视图上:产品不说请求的语言时(英文界面、中文
    // 请求),「进度分析」永远包含不进「Progress analytics」。作者在视图上写下请求自己的那个
    // 词,这道判据就认;`open-shell.mjs` 的投影不带它,所以它到不了契约和页面。
    const terms = view?.requestTerm;
    for (const term of Array.isArray(terms) ? terms : [terms]) labels.push(term);
  }
  for (const entry of listOf(app.navigation)) labels.push(entry?.label, entry?.group);
  for (const entity of listOf(app.entities)) {
    labels.push(entity?.label, entity?.name);
    const terms = entity?.requestTerm;
    for (const term of Array.isArray(terms) ? terms : [terms]) labels.push(term);
  }
  for (const action of listOf(app.actions)) labels.push(action?.label);
  for (const workflow of listOf(app.workflows)) labels.push(workflow?.label);
  for (const report of listOf(app.reports)) labels.push(report?.label);
  for (const document of listOf(app.documents)) labels.push(document?.label);
  return labels.filter(value => typeof value === 'string' && value.trim() !== '').map(value => value.trim());
}

// 双向包含,因为模块名和页面标题谁长谁短都有:「招标机会展示」⊃「招标机会」,
// 而「通知」⊂「通知中心」。两个字以下不比 —— 一个字的包含什么都能命中。
// 「<某个东西> + 一个面词」就是那个东西的面。
//
// 这一条是跨语言那一半的答案。模块名写在**请求**的语言里(「员工管理」),而产品的标签写在
// **产品**的语言里(「Employés」)——两串字符永远不会互相包含。`requestTerm` 正是为这件事
// 存在的:作者逐个实体声明过「请求管这个叫员工」。可是光有词还不够,还得知道
// 「员工管理」是员工的**面**,而「用户认证与授权」不是用户的面 —— 差别就在后缀。
//
// 实测两道题各证一半:JobbrLink(法语产品/中文请求)里「员工管理」「工地模块」「企业设置」
// 三条被判成没建,而它们各自都有实体、视图和导航;LicitaIA 里「用户认证与授权」必须**不**
// 被 User 实体吞掉(它是登录,由脚手架的门承接)。只放宽长度会修好前者、弄坏后者;认后缀
// 两者都对。
const SURFACE_SUFFIX = /^(管理|模块|列表|设置|中心|面板|档案|台账|看板|视图|页面|维护|清单|一览)$/u;

// 方向不对称,故意的。`label ⊇ name`(「通知中心」⊇「通知」)对短名字也成立,因为那是
// 「这一页就是这个模块」。反过来 `name ⊇ label`(「招标机会展示」⊇「招标机会」)只有在
// label 本身够长时才成立 —— 否则一个两字的实体标签「用户」会吞掉「用户认证与授权」,
// 把一个真的没建的模块判成建好了。短标签走上面那条后缀规则,不走这条。
function covers(label, name) {
  const a = label.toLowerCase();
  const b = name.toLowerCase();
  if (b.length < 2) return false;
  if (a.includes(b)) return true;
  if (b.startsWith(a) && SURFACE_SUFFIX.test(b.slice(a.length))) return true;
  return a.length >= 3 && b.includes(a);
}

export function moduleCoverage(request, payload) {
  if (!pageSectionIsSilent(request)) return null;
  const items = listItems(sectionLines(request, MODULE_SECTION));
  if (items.length === 0) return null;
  const labels = surfaceLabels(payload);
  const covered = [];
  const shipped = [];
  const uncovered = [];
  const adminSurface = hasRoleScopedSurface(payload);
  const languageMenu = hasLanguageMenu(payload);
  const judge = (name, item) => {
    if (name.length < 2) return;
    const hit = labels.find(label => covers(label, name));
    if (hit) { covered.push({ module: name, by: hit }); return; }
    if (ADMIN_SURFACE.test(name) && adminSurface) {
      shipped.push({ module: name, by: '按角色收窄的入口(navigation.roles / 分角色写权限)' });
      return;
    }
    if (LANGUAGE_MENU.test(name) && languageMenu) {
      shipped.push({ module: name, by: '`translations` 声明的第二套标签与外壳自带的语言菜单' });
      return;
    }
    const stock = SHIPPED.find(entry => entry.test.test(name));
    if (stock) { shipped.push({ module: name, by: stock.by }); return; }
    uncovered.push({ module: name, quote: item.length > 90 ? `${item.slice(0, 90)}…` : item });
  };
  for (const item of items) {
    const name = moduleName(item);
    // 占位词不是模块名。真正的模块在它的描述里,逐个当作自己的模块判。
    if (FILLER.test(name)) {
      // 占位词里逐个拆出来的模块,各自带着自己那一小段原文判「是不是已经说了不做」。
      for (const part of fragments(item)) {
        const clause = item.split(/[、，,;；]/u).find(piece => piece.includes(part)) ?? item;
        if (OUT_OF_SCOPE.test(clause)) continue;
        judge(part, item);
      }
      continue;
    }
    if (OUT_OF_SCOPE.test(item)) continue;
    judge(name, item);
  }
  return { items: items.length, covered, shipped, uncovered };
}

export function moduleCoverageFinding(request, payload) {
  const coverage = moduleCoverage(request, payload);
  if (!coverage || coverage.uncovered.length === 0) return null;
  return {
    severity: 'warn',
    code: 'NOCODE_REQUESTED_MODULES_UNSURFACED',
    detail: `请求的功能模块清单有 ${coverage.items} 条，其中 ${coverage.uncovered.length} 条在这份 `
      + 'payload 里既没有实体也没有视图承接。§7「页面与信息架构」没有列出页面，所以 '
      + '`journey-coverage` 那道门在这份请求上读不到任何页面 —— 这份清单是作者唯一逐条写下过'
      + '「这个产品要有什么」的地方。',
    uncovered: coverage.uncovered,
    coveredCount: coverage.covered.length,
    ...(coverage.shipped.length > 0 ? { shippedByScaffold: coverage.shipped } : {}),
    fix: '在这份 payload 里给每条真的要有的模块一个面：一个实体加一张 `EntityList`，'
      + '或者一条 `documents` 版式（提案/异议/凭单这类「生成一份文件」的模块），'
      + '或者一张已有 View 上的 `actions` 命令。这是最后一次免费声明的机会 —— scaffold '
      + '之后同样的补充要走 `extend`，改域要走 `redomain`。',
    doNot: '不要为了让这张表变短去改视图标题。模块名和页面标题本来就不必同名，这道判据也'
      + '**不会拦**任何东西：真的不做的模块（请求自己写了「当前 v1 范围外」的那种），'
      + '在交付说明里说清楚就是正确答案。',
    why: '标定：101 份真实请求里 49 份的 §7 是样板句，`journey-coverage` 在这一半上完全沉默；'
      + '其中 40 份的 §5 逐条列着功能模块（中位 8 条）。实测一份招标聚合 PRD —— §5 点名的'
      + '「提案和异议文档生成」「第三方集成」一个面都没建，而 brief / derive / verify / '
      + 'judge --business 四道门全绿：`verify.capabilities` 只看已声明实体的动词，这些模块'
      + '连实体都没有。按冻结 rubric 逐条实测，这三条各 0 分，吃掉最终分的 0.98/10。',
  };
}
