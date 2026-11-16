// PRD 自己写下的业务规则,和产品实现了几条。
//
// 这个仓库的 D1(产品功能完整性)实测在 0.28–0.34,而 Quality 在 0.63 —— **D1 是唯一
// 有量级空间的维度**,final = D1 × Quality × D0 的乘法结构下,D1 翻倍就是分数翻倍。
// 一份 D0=1(零 console error、零失败 HTTP、两个账号都能登录)的产品仍然只有 1.77/10,
// 因为它的 D1 是 0.2833。
//
// D1 丢在哪:rubric 的 criteria 逐条问的是**业务规则** —— 已交付订单不可更改、
// 序列号重复要警告、变体创建要查库存、完工自动建子工单、缺料自动入切割队列。
// 而实测 14 个生成产物里 **9 个的 `business-rules.ts` 与模板字节完全相同**
// (md5 `e83095bf`,92 行):一条属于这个产品的规则都没有写。那 9 个的分数是
// 0.81 / 1.75 / 2.5 / 3.0 / 4.0 / 4.4 / 7.0,写了规则的是 4.3 / 5.0 / 8.0。
//
// 为什么会这样:`business-rules.ts` 是留给模型手写的文件,而它自己的注释第 23 行写着
// 「写在这里的规则对 `verify` 不可见」。**一个对分数影响最大的文件,既没人强制写,
// 写了也没人检查。**
//
// 抽取不靠词法靠结构:这批 PRD 有固定章节,第 6 章就叫「状态、规则、权限与异常」。
// 直接读那一章 —— 实测 20 题共 161 条,平均每题 8.1 条。词法抽取试过,样板句污染严重
// (6 题命中的都是「交付时必须预置账号与对应 mock 数据」这句评测模板固定文本)。
const SECTION = /^##\s*6[.、]\s*[^\n]*$/m;
const NEXT_SECTION = /^##\s*7[.、]/m;
// 每份 PRD 都有的模板句,不是这个产品的需求。
// 「本维度未由用户约束，由 Builder 自主设计」是每份 PRD 第 6 章的固定结尾。它常带一个
// 前缀(「异常处理：」「权限与异常：」「权限：」),所以判据不能只锚在行首 ——
// 101 份语料里 10 条是这个形状，其中 6 条带前缀，只有 4 条真的以它开头。
// 它进账本的代价是:一条「作者什么都没说」的句子被当成待实现的规则,
// 而 STATED_RULES 是给作者看的清单,一条假规则会让人去实现一个不存在的需求。
const BOILERPLATE = /(^|：|:)\s*(本维度未由用户|交付时必须预置账号)|由 Builder 在不改变/;

// 运维、部署与实现细节 —— 写在第 6 章里,但说的不是这个产品的业务行为。
//
// 账本是**全量**列出这一章的,所以这些句子现在就在作者要照做的清单里:「生产环境仅开放
// 22 端口」「部署仅允许 Docker,禁用 PM2」「服务器曾受 Krypto miner 感染」。一条运维句
// 进账本的代价和一条样板句一样 —— 让人去实现一个不属于产品的规则。101 份语料剪掉 13 条
// (1.5%),逐条核对无误剪。
//
// 收窄过一次:候选里原本有 `服务器` 和 `环境变量`,它们吃掉了三条**真业务规则** ——
// 「所有价格计算必须在服务器端验证/重新计算」「所有服务器操作需通过教练角色检查」
// 「创建账户时必须提供正确的邀请码」。一个词太宽就会删掉整类正确的规则,去掉这两个词
// 之后 13 条全部正确。
const INFRASTRUCTURE =
  /(SSH|sudo|Docker|PM2|[Nn]ginx|端口|防火墙|部署|password_hash|utf8mb4|连接字符集|JWT token|CI\/CD|备份策略|miner)/;

// 一章里除了规则还有别的东西：小节标题、代码围栏、表格分隔线、以及「X 字段：a、b、c」
// 这种**列名清单**。它们进不了任何契约类别，于是全部落进「未分类」，而「未分类」在报告里
// 的含义是「这条要读懂才知道往哪放」——把标题混进去，那个数就在撒谎。
//
// 实测（PT COMEX，70k 字 PRD）：不滤时抽出 233 条、209 条未分类，其中大多数是
// `### 6.1 客户与员工管理（P0）`、```` ```text ````、「客户字段：企业名称、CNPJ/CPF、…」。
// 滤掉之后未分类那个数才是真的「难的那部分」。
//
// 字段清单的判据是**形状**不是词：`……字段：` 或 `……包括：` 之后跟着三个以上顿号分隔的
// 短词，且整句不含任何动词性约束（必须/不得/自动/唯一/只有）。带约束的句子哪怕列了很多
// 名词也留下——「客户字段必须包含 CNPJ 且唯一」是规则，不是清单。
const STRUCTURAL_LINE = /^(#{1,6}\s|```|\||[-=]{3,}$|>\s)/;
const FIELD_ENUMERATION = /^[^。！？]{0,14}(字段|包括|包含|如下|清单|列表)\s*[：:]/;
const CARRIES_CONSTRAINT = /必须|必填|不得|不能|不可|禁止|只能|仅|唯一|自动|至少|最多|超过|拒绝|警告|校验|锁定|需(要|经)/;

/** 这一行是不是规则本身。标题、围栏、表格线和纯列名清单都不是。 */
function looksLikeRule(line) {
  if (STRUCTURAL_LINE.test(line)) return false;
  if (FIELD_ENUMERATION.test(line) && !CARRIES_CONSTRAINT.test(line)) {
    // 三个以上顿号/逗号分隔的短词 = 列名清单。少于三个的多半是一句话。
    const items = line.split(/[、,，]/u).length;
    if (items >= 3) return false;
  }
  return true;
}

/** PRD 第 6 章「状态、规则、权限与异常」里作者写下的条目。 */
export function statedRules(request) {
  const text = String(request || '');
  const start = text.search(SECTION);
  if (start < 0) return [];
  const rest = text.slice(start).replace(SECTION, '');
  const end = rest.search(NEXT_SECTION);
  return (end < 0 ? rest : rest.slice(0, end))
    .split('\n')
    .map(line => line.replace(/^[-*\d.、\s]+/, '').trim())
    .filter(line => line.length > 6 && !BOILERPLATE.test(line) && !INFRASTRUCTURE.test(line)
      && looksLikeRule(line));
}

// 一条规则属于哪一类,以及为什么只到「分类」为止。
//
// 实测(101 份语料 860 条;早先 20 题的 28% 是偏乐观的小样本):约 19% 能认出类别,剩下形状各异 —— 颜色映射、货币换算因子、
// PIN 超时、权限分级、枚举值定义。试过加宽正则去追,`仅Admin Ibrahim可更改` 这种因为
// 中间 13 个字符就漏掉;再宽就开始误伤。**加宽规则追不上语义**,那是 AI 那一轮的活。
//
// 而且「认出类别」≠「派生得出来」:知道这是一条唯一性规则,不等于知道**哪两个字段组合唯一**
// —— 后者仍然要读懂句子。所以这里到分类为止,分类结果作为结构化提示进 AI packet:
// 告诉模型「这几条是唯一性规则,请映射到 `unique`」,比让它自由发挥准得多,
// 而且不增加任何一轮 AI。
// 「结果需医生批准」「经主管核准后」「审批通过后自动…」是同一族:请求说某个动作要**别人签字**。
// 它在契约里有自己的位置(`rules.approval` + `approval_gate`,或一条 `allowedRoles` 只列审批
// 角色的边),此前却一个词都不认,于是作者把它并进了下一条边。实测一份检验科交付:
// 「结果需医生批准」被写成交付边上的一个文本框「Approved by doctor」,医生看板没有审批入口,
// 审批时间恒为空,验收判成 blocker。只认带**施动/时序**前缀的审批(需/由/经/待 + 审批/批准/
// 核准/签核)和「审批通过/审批后/审批流程」这种后缀,不认孤立的「审核」二字——「内容审核」
// 「资料审核」是一个栏目名,不是一道签字;「用户必须审核后点击保存」是本人复核,也不是。
// 本机 69 份真实运行标定:12 份说了审批,4 份载荷没做,其中 1 份就是那次 blocker 的同题。
export const APPROVAL_STATEMENT = /(?:需|须|需要|必须|应|由|经|待|经过|交由|提交|等待)[^，。；,;\n]{0,16}?(?:审批|批准|核准|签核|签批|审核通过)|(?:审批|批准|核准|签核|复核)(?:通过|后|流程|环节|人|链|权)|审批[链流]|[→>]\s*(?:审批|批准|核准|签核)|approv(?:al|e[sd]?)\b/iu;

const RULE_KINDS = [
  // 「状态：A 和 B」这种两值枚举也是状态机 —— 原来的判据要求至少两个顿号,
  // 于是「计划状态：draft(草稿)和 published(已发布)」漏掉了,而那是这份请求的全部状态机。
  // `标记为|设为` 是同一个动作的另外两种说法,漏掉它们会丢掉整条状态机:
  // 「自动将合同标记为“担保执行中”…并将担保品状态更新为“回收中”」「删除时 active 设为 false」
  // 「承诺…在内部审批前只能标记为待确认」。101 份语料新增 6 条,逐条核对成立。
  //
  // 同一轮里试过给 `roles` 加 `允许|开放`、给 `workflow` 加一批动词(标记/更换/归档/…),
  // **两支都否决了**:roles 那支新增 5 条全是运维句(SSH、22 端口、Docker),0 条业务授权;
  // workflow 那支新增 2 条全错(「答完自动更换」是 UI 交互,另一条句子自己写着「后续实现」)。
  ['transitions', /[\u2192>]|状态机|流转|状态[：:].{0,60}(和|与|、|,|,)|状态(改|变)为|置为|标记为|设为/],
  ['unique', /唯一|不重复|重复.{0,6}(警告|提示|禁止|报错)|组合唯一|unique|只能.{0,6}一次|同一.{0,12}(只|仅).{0,6}一/],
  ['generatedOnCreate', /格式[：:]|自动生成|编号.{0,10}[：:].{0,20}\+|[0-9]+\s*位(字母|数字)|前缀/],
  ['terminalLock', /不(可|得|能|允许)(更改|修改|编辑|撤销|删除)|已.{0,8}不可|锁定/],
  ['roles', /(仅|只有)[^，。]{0,12}(可|能|可以|才能)|只能.{0,8}自己|按.{0,8}隔离|RLS|租户|无权|不能管理|不可见|需(通过|经过).{0,10}(角色|权限|身份).{0,6}(检查|校验|验证)|角色检查/],
  ['approval', APPROVAL_STATEMENT],
  ['validation', /必填|不能为空|不(超过|得超过|能超过|低于|得低于)|至少|最多|超过.{0,8}(拒绝|警告|报错)|低于.{0,8}(拒绝|警告|报错)|防超付/],
  // 通知与提醒也是 workflow(`record_transitioned` → `create_record` 带 `recipients`,或
  // `reminders`),而这一族此前一个词都不认:一份 HR PRD 第 6 章写着「通知:『面试指定』
  // 『Offer 发放』『请假通过』三类在通知记录中可见」,STATED_RULES 把它列为无 `kinds`,
  // 作者读成「要读懂才知道往哪放」就跳过了 —— 交付的 D1 最大缺口正是这一整张通知表。
  // 只认**动作或落点**旁边的通知(发送/触发/推送/收到/站内/邮件/短信/系统 + 通知/提醒,
  // 或 通知/提醒 + 触达/记录/队列/日志/收件人),不认孤立的「通知」二字。
  // 「接受 → 生成员工档案」这种箭头后面跟着创建/生成的,是同一族里最短的写法。
  // 101 份语料:18 → 21 条,新增三条逐条核对(「支付失败邮件/短信通知」「提醒记录状态:
  // 已发送/失败」「同一账单/日期组合不重复发送提醒」)全是真规则。
  ['workflow', /自动(创建|生成|触发|同步|分配|入队|升级|发送|转录|匿名化|结算|计算)|(?:发送|触发|推送|收到|站内|邮件|短信|系统)(?:通知|提醒|消息)|(?:通知|提醒)(?:触达|记录|队列|日志|收件人)|[→>]\s*(?:创建|生成|新建|建立)/],
];

// 「不得修改认证页面、布局结构」这类说的是**别动这些代码**,不是这个产品的业务行为。
// 它带着「不得/不要」和「修改」,于是原来的 `terminalLock` 判据把它认成了「记录不可更改」——
// 一条误报会让作者去给某个实体加终态锁定,而请求要的是别碰某几个文件。
const DELIVERY_CONSTRAINT = /不(得|要|准|应)(修改|改动|变更|调整)[^。]{0,24}(页面|文件|结构|布局|目录|模块|组件|架构|配置)/;

/** 一条规则句子沾到的契约类别。空数组不是失败,是「这条要读懂才知道」。 */
export function ruleKinds(rule) {
  const text = String(rule || '');
  if (DELIVERY_CONSTRAINT.test(text)) return [];
  return RULE_KINDS.filter(([, pattern]) => pattern.test(text)).map(([kind]) => kind);
}

/** 把一章规则整理成 `{text, kinds}`,供 AI packet 直接使用。 */
export function classifyRules(rules) {
  return (Array.isArray(rules) ? rules : []).map(text => {
    const kinds = ruleKinds(text);
    return kinds.length ? { text, kinds } : { text };
  });
}

export const UNWRITTEN_RULES_CODE = 'NOCODE_BUSINESS_RULES_UNWRITTEN';

/**
 * 生成产物有没有为自己写过业务规则。
 *
 * 判据是**产品自己的 `businessRules` 还不还是那个空对象**,不是「与模板字节相同」——
 * 后者曾经把这道门锚在模板的某一个版本上,模板一改就对所有更早的产物报「写了」。
 * 零误报,而且不需要判断哪一条规则该写:一个产品当然可以合理地没有任何业务规则,
 * 这道检查只报不拦,由读的人决定。
 *
 * @param {string} generated 生成产物里 `business-rules.ts` 的内容
 * @param {string} template  仓库模板里同一个文件的内容
 */
// 判据必须读产品自己,不能只读「和模板一字不差」。
//
// 与模板比字节把判据锚在模板的某一个版本上:模板一改(哪怕只加注释),所有更早生成的
// run root 立刻变得「与模板不同」,这道门就对它们报 pass —— 说它们写了自己的规则。
// 方向是假绿,而假绿的门比没有门更坏。作者把注释删光留一个空对象,也同样骗过字节判据。
//
// 真正要问的是产品自己:`businessRules` 还是不是那个空对象。这跟模板长什么样无关。
const EMPTY_RULES = /export\s+const\s+businessRules\s*:\s*BusinessRules\s*=\s*\{\s*\}\s*;/u;

export function businessRulesUnwritten(generated, template) {
  if (typeof generated !== 'string') return false;
  if (EMPTY_RULES.test(generated)) return true;
  // 兜底:形状换了(比如拆成变量再导出)但整份仍与模板相同,同样是没写。
  if (typeof template !== 'string') return false;
  const normalise = text => text.replace(/\r\n/g, '\n').trimEnd();
  return normalise(generated) === normalise(template);
}

/**
 * 产品自己的 `business-rules.ts` 里，真正拒绝了几处。
 *
 * 上面那个 `businessRulesUnwritten` 只答「写了没有」,而这道报告过去就拿它当全部判据:一个字节
 * 不同就报 pass,并且对读的人说「产品也写了自己的 business-rules」。于是声明了二十条规则、手写
 * 一条的产品和逐条写全的产品在这份报告里一模一样 —— 而这两者的差距正是 rubric 判 blocker 的
 * 地方。实测 pt-comex 那一份:四条门禁绕过(报价未客户确认就下单、带 31 个未结 blocker 归档、
 * NCM 未录入就定稿、报价人员点得动老板的复核)一起触发「两个以上 blocker」规则,D0=0.1(乘数),
 * final 只剩 0.225 —— 而这四条里有三条正是只能写在这个文件里的跨记录前置,这道门当时报的是 pass。
 *
 * 拒绝的写法只有一种,模板自己的注释就写着:`throw new DomainRepositoryError('BAD_REQUEST', …)`
 * 在 `beforeCreate` / `beforeUpdate` / `beforeRemove` / `beforeTransition` 里。所以数得出来。
 *
 * 注释要先剥掉:模板把示例整段放在 `//` 里,不剥的话每一份产物都白得三处拒绝。
 */
const RULE_HOOKS = ['beforeCreate', 'beforeUpdate', 'beforeRemove', 'beforeTransition', 'afterTransition'];

export function businessRulesRefusals(generated) {
  if (typeof generated !== 'string') return { refusals: 0, hooks: [] };
  const bare = generated
    .replace(/\/\*[\s\S]*?\*\//gu, '')
    .split(/\r?\n/u)
    .filter(line => !/^\s*\/\//u.test(line))
    .join('\n');
  const refusals = (bare.match(/throw\s+new\s+DomainRepositoryError\s*\(/gu) ?? []).length;
  const hooks = RULE_HOOKS.filter(hook => new RegExp(`\\b${hook}\\s*[(:]`, 'u').test(bare));
  return { refusals, hooks };
}

// 生成器自己写的那两份探针,不算产品为自己写的测试。
export const GENERATED_PROBES = ['domain.behaviour.test.ts', 'contract.conformance.test.ts'];

// 一份测试有没有断言过**一次拒绝**。
//
// 三种写法都算,因为三种都在真实交付里出现过:
//   `expect(() => …).toThrow(/…/)`      —— 同步抛,最常见
//   `await expect(…).rejects.…`         —— 异步路径
//   `try { … } catch (e) { expect(…) }` —— `create` 在某些路径上同步抛,`rejects` 接不住,
//                                          j31-manerva 那份的注释逐字写着这一句
// 前两种写法漏掉第三种时,这道门会对一份**真的测了**的交付报红 —— 标定时它正是这么误报的,
// 而误报比漏报贵:它拦下的是一份本来对的交付。
const REFUSAL_ASSERTION = /toThrow|\.rejects\b|catch\s*\([\s\S]{0,400}?expect\s*\(/u;

/**
 * 手写的拒绝,产品自己断言过没有。
 *
 * 这道门的由来是 rubric 的 D3:11 份交付里 8 份被逐字判成「测试可运行且有真实数据库断言,
 * 但只覆盖通用 CRUD、唯一性、金额上限和状态边,**请求点名的关键路径一条没有**」——
 * 余额交付门禁、拆分支付、收据取消过滤、跨角色黄金流。
 *
 * 成因不在测试写得差,在**谁写的**:交付里的测试全部由 `compile-database-provider.mjs` 从
 * 契约生成(`domain.behaviour.test.ts` / `contract.conformance.test.ts`),而契约里没有的
 * 东西它当然测不到。而请求点名的那些门禁恰恰是**契约表达不了**、只能手写进
 * `business-rules.ts` 的那一类 —— `changing-generated-code.md` 自己的最后一句就写着
 * 「写在这里的规则 `nocode verify` 看不见」。于是这条链的两头同时开口:作者手写了 N 处拒绝,
 * 生成器测了 0 处,没有任何一道门问过这件事。
 *
 * 判据只问最咬得住的那一句:**手写了拒绝,而产品自己的测试一次拒绝都没断言过**。
 * 标定在本仓库 31 份真实 run 的 `business-rules.ts` 上:拦下 3 份,三份都确实零测试文件,
 * 零误报。刻意**没有**要求逐钩子覆盖 —— 那一版在同一批语料上误报 4 份(nightpos 用局部
 * helper 驱动状态、manerva 用 try/catch 断言),而漏一条比拦错一份便宜。
 *
 * @param {{refusals:number,hooks:string[]}} refusalInfo `businessRulesRefusals` 的返回
 * @param {{name:string,source:string}[]} testFiles 产品 `server/manus-domain/` 下的测试文件
 */
export function untestedRefusalsReport(refusalInfo, testFiles) {
  const { refusals = 0, hooks = [] } = refusalInfo ?? {};
  if (refusals === 0) {
    return {
      gate: 'critical-path-tests',
      status: 'skip',
      detail: '这个产品没有手写任何拒绝，没有只能由它自己断言的关键路径',
    };
  }
  const authored = (Array.isArray(testFiles) ? testFiles : [])
    .filter(file => !GENERATED_PROBES.includes(file?.name));
  const asserting = authored.filter(file => REFUSAL_ASSERTION.test(String(file?.source ?? '')));
  if (asserting.length > 0) {
    return {
      gate: 'critical-path-tests',
      status: 'pass',
      detail: `\`business-rules.ts\` 拒绝了 ${refusals} 处，产品自己的 `
        + `${asserting.map(file => `\`${file.name}\``).join(' / ')} 断言了拒绝`,
    };
  }
  return {
    gate: 'critical-path-tests',
    status: 'fail',
    detail: `\`business-rules.ts\` 手写了 ${refusals} 处拒绝`
      + `（${hooks.length ? hooks.join(' / ') : '无钩子'}），而产品自己`
      + (authored.length === 0
        ? '**一份测试文件都没有** —— 交付里的测试全是生成器从契约写出来的两份探针。'
        : `的 ${authored.map(file => `\`${file.name}\``).join(' / ')} 里一次拒绝都没有断言。`),
    why: '这 ' + refusals + ' 处正是请求点名、而契约表达不了的那些门禁 —— 它们只住在这个文件里，'
      + '所以生成器的两份探针照定义就测不到。rubric 的 D3 逐字判过这一幕：11 份交付里 8 份'
      + '被判「测试可运行且有真实数据库断言，但只覆盖通用 CRUD、唯一性、金额上限和状态边，'
      + '关键余额交付门禁、拆分支付、收据取消过滤、跨角色黄金流没有测试覆盖」。'
      + '一处没有测试驱动过的拒绝，和一处没写的拒绝在交付里是同一件事：都没有证据。'
      + '实测过一份把 20 处拒绝写全、却把状态机那一条写在读不到的分支里的交付 —— '
      + '静态门全绿，是那条手写测试第一次把它打红的。',
    decide: '给这些拒绝补一份 `server/manus-domain/<产品>-rules.test.ts`：`import '
      + "{ domainRepository } from './repository'`，用真 actor 建真记录，驱动那个钩子，"
      + '断言**读回来的记录**而不是返回值。反例和正例各一条 —— 只断言被拒不能证明这条路'
      + '本来走得通。同步抛的路径用 `try/catch` 接，`await expect().rejects` 接不住。'
      + '写法与四个可用的驱动动作见 `references/changing-generated-code.md` 的'
      + '「手写的拒绝要自己带一条测试」。',
    refusals,
    hooks,
    authoredTests: authored.map(file => file.name),
  };
}

export function statedRulesReport(request, generated, template) {
  const rules = statedRules(request);
  const classified = classifyRules(rules);
  const byKind = {};
  for (const row of classified) {
    for (const kind of row.kinds ?? []) byKind[kind] = (byKind[kind] ?? 0) + 1;
  }
  const unwritten = businessRulesUnwritten(generated, template);
  if (!rules.length) {
    return { gate: 'stated-rules', status: 'skip', detail: '请求里没有可读的规则章节' };
  }
  const unclassified = classified.filter(row => !row.kinds).length;
  const { refusals, hooks } = businessRulesRefusals(generated);
  if (!unwritten && refusals >= unclassified) {
    return {
      gate: 'stated-rules',
      status: 'pass',
      detail: `请求写下 ${rules.length} 条规则，其中 ${unclassified} 条只能手写，`
        + `产品的 \`business-rules.ts\` 拒绝了 ${refusals} 处`
        + `（${hooks.length ? hooks.join(' / ') : '无钩子'}）`,
    };
  }
  if (!unwritten) {
    // 写了,但没写够。和「一条都没写」是同一件事的两个程度。
    return {
      gate: 'stated-rules',
      status: 'warn',
      detail: `请求的「状态、规则、权限与异常」一章写下 ${rules.length} 条规则，其中 `
        + `${unclassified} 条词法路由不到契约、只能写在 \`business-rules.ts\` 里，`
        + `而那个文件一共只拒绝了 ${refusals} 处`
        + `（${hooks.length ? `钩子：${hooks.join(' / ')}` : '一个钩子都没实现'}）。`
        + '这道报告过去只问「写了没有」，一个字节不同就报 pass —— 于是写一条和写全'
        + '在这里读起来一模一样。',
      why: '差距落在 D0 上，而 D0 是乘数。实测 pt-comex 那一份：报价未经客户确认就能生成已确认'
        + '订单、带 31 个未结 blocker 能归档、NCM 未录入就能定稿、报价人员点得动「老板资料复核'
        + '通过」—— 四条一起触发「两个以上 blocker」规则，D0=0.1，那一份其余所有得分被乘掉九成，'
        + 'final 只剩 0.225。四条里有三条是跨记录前置：`transitions` 的 `condition` 只读同一条'
        + '记录的列，声明不出「上游那条记录必须先到某个状态」，所以它们只能写在这个文件里。'
        + '而这道门当时报的是 pass。',
      decide: '逐条对照下面那一章，把只能手写的那些补成 `beforeTransition` / `beforeCreate` 里的'
        + "一次 `throw new DomainRepositoryError('BAD_REQUEST', …)`。前置要读上游记录的状态时，"
        + '用这个文件自带的 `relatedRecord(entity, reference, primaryField)` 按关系列取那条记录'
        + '再判 —— 契约表达不了的就是这个文件存在的理由。'
        + '拒绝的句子要说得出缺的是什么，读的人才清得掉。',
      statedRules: rules.slice(0, 20),
      ...(rules.length > 20 ? { andMore: rules.length - 20 } : {}),
      ruleKinds: classified.slice(0, 20).map(row => row.kinds ?? []),
      rulesByKind: byKind,
      unclassified,
      refusals,
      hooks,
    };
  }
  return {
    gate: 'stated-rules',
    status: 'warn',
    detail: `请求的「状态、规则、权限与异常」一章写下了 ${rules.length} 条规则，`
      + '而这个产品的 `business-rules.ts` 与模板**字节完全相同** —— 一条属于它自己的规则都没有。',
    why: 'rubric 的 D1 逐条问的就是这些规则（不可更改、重复要警告、库存要检查、完工要自动建单）。'
      + 'D1 是乘法里唯一有量级空间的一项：实测一份 D0=1、零 console error 的产品仍然只有 1.77/10，'
      + '因为它的 D1 是 0.2833。14 个生成产物里 9 个是这个形状，它们的分数明显低于写了规则的那几个。'
      + '这个文件是留给作者手写的，而它自己的注释就写着「写在这里的规则对 verify 不可见」——'
      + '一个对分数影响最大的文件，既没人强制写，写了也没人检查。这道报告补的是后半句。',
    decide: '优先把能进契约的写进契约（`validation` 的 refuse、`transitions` 的 guard、'
      + '`workflow` 的 create_record/notify、`formula`/`rollup`）—— 那些 `verify` 看得见。'
      + '契约表达不了的（跨实体不变量、需要人判断的守恒）才写进 `business-rules.ts`。'
      + '下面是请求自己写下的那一章，逐条对照，不要凭印象。'
      + '每条带 `kinds` 的，契约里有位置（`transitions` / `validation` / `unique` / `roles` / '
      + '`workflow` / `approval` / `generatedOnCreate` / `terminalLock`），写进去 `verify` 之后看得见；'
      + '`unclassified` 那些**不是「不用做」**，是词法路由不到、要读懂才知道往哪放的那部分——'
      + '抽样看过，它们是「人工覆盖必须填写依据并保留覆盖前后值」这一类真规则，不是标题。',
    // 逐条带上它沾到的契约类别，而不是一份平铺的句子清单。
    //
    // `classifyRules` 早就在了，但只喂给 `semantic-repair` 的 AI packet；读这份报告的人拿到
    // 的一直是二十句没有分类的话，于是「这条该进契约还是该手写」这个**最费时间的决定**要
    // 一条一条重新做。带上 `kinds` 之后它变成看一眼的事：有 `kinds` 的那些契约有位置
    // （`transitions` / `validation` / `unique` / `roles` / `workflow` / `generatedOnCreate` /
    // `terminalLock`），`verify` 之后也看得见；没有 `kinds` 的才是 `business-rules.ts` 的活。
    //
    // 空 `kinds` **不是**「这条不用做」——是「这条要读懂才知道往哪放」。词法只认得出它认得
    // 的那几族，剩下的靠人；把它说成「无需处理」会正好丢掉最难的那部分。
    // `statedRules` 保持**字符串数组**：它是这份报告最早的字段，改它的类型会悄悄弄坏
    // 每一个已有的读者。分类另开一个键，两者行对行对应。
    statedRules: rules.slice(0, 20),
    ...(rules.length > 20 ? { andMore: rules.length - 20 } : {}),
    ruleKinds: classified.slice(0, 20).map(row => row.kinds ?? []),
    rulesByKind: byKind,
    unclassified: classified.filter(row => !row.kinds).length,
  };
}
