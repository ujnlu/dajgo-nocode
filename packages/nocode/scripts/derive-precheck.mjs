// Answer, at `derive` time, a question that otherwise costs a whole scaffold round.
//
// `forge scaffold` refuses with `REQUIREMENT_INTERACTION_GAP` when the request names a
// command and no `action:` / `workflow:` contract key performs it. That verdict needs
// `requirement.contractKeys`, which the requirement→contract mapper fills in during
// scaffold — so the real gate cannot run any earlier, and this does not try to
// reimplement it.
//
// What it does instead is the cheap half, from two files that already exist the moment
// `derive` is invoked: `selection.json` (written by `brief`) says which requirements
// are `kind: "action-workflow"`, and the payload on stdin says whether it declares any
// `actions` or `workflows` at all. Zero of the latter against some of the former is not
// a proof of the gap, but it is the shape that produces it, and it is knowable before
// a single row is compiled.
//
// Measured on a real 17.8-minute run: the payload was finished at 5.9 minutes and the
// gap was reported at 7.1, a full derive-plus-scaffold apart — for a mismatch that was
// already visible on disk when `derive` started. Everything else about that run was
// seconds.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { droppedFields, fieldCeiling } from './request-fields.mjs';
import {
  SCOPE_VALUES, VERBS, declaredRoleScopes, entitiesRequestedPerPerson, ownershipSentences,
  ownershipTitledSurfaces, unevaluableGrants, unscopedReaders,
} from './row-scope.mjs';
import { isConfigurationSubject } from './photo-library.mjs';
import { forgeRoot, sharedAssetsRoot } from './lib/assets.mjs';
import { placeholderFields } from './unfillable-fields.mjs';
import { declarationGaps } from './lib/structural-declaration.mjs';
import { surfaceKindsNamed } from './surface-kind.mjs';
import { TYPE_MAP } from './archetype-map.mjs';
import {
  blockingRows, rolesFromPayload, unreadableRelationTargets,
} from './lib/relation-readability.mjs';
import { hostChildrenUngranted } from './lib/child-create-grants.mjs';
import { subjectReadsUnnarrowedViaHost } from './lib/subject-host-chain.mjs';
// 同一个谓词导进来,不重写一份。`entityForDeclaredKind` 是「这个视图种类结构上要求什么」
// 的唯一定义(`CalendarView` 要一个 `date`/`dateRange` 列,`KanbanBoard` 要一个带
// `transitions` 的 `status` 列),第二份实现会在「`dateRange` 算不算日期」这种事上分岔 ——
// 而那正是 R15 Lane C 量到的唯一一个错答案的成因。这个文件只读它,不改它。
import { entityForDeclaredKind } from './prd-draft.mjs';
import { roleDenialsAgainstContract, roleStatement } from './lib/lifecycle-statement.mjs';
import { APPROVAL_STATEMENT } from './lib/stated-rules.mjs';

async function readJson(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

// One of these blocks and the rest report, and which is which is decided by what the check
// can actually tell apart. `fieldCeiling` recognises a shape no authored domain produces —
// several entities stopping at one maximum the request out-declares — so a false positive
// costs a flag and a true one costs the whole product's schema. Everything else here is a
// warning, because the payload may legitimately declare the same thing in words this cannot
// see: a renamed field, a command in a pack supplement, a later `forge extend`.

// A `charts` block on a View that is not a chart.
//
// `shipped-contract.mjs` projects `charts` into the contract and `ChartView` reads the axes
// off it — but only a View that *is* a chart is routed to `ChartView`. So three charts
// declared on a Dashboard reach the contract intact and draw nothing, which is the same
// silent shape `metrics` had before it was documented: the declaration is honoured
// everywhere except where it would be visible.
//
// Reported rather than repaired. Turning each entry into a synthesized View would invent
// routes, navigation entries and page files the payload never asked for, and a chart is a
// surface — where it belongs on the page is the author's decision, not a compiler's.
function inertCharts(payload) {
  const inert = [];
  for (const view of payload?.views ?? []) {
    const charts = Array.isArray(view?.charts) ? view.charts : [];
    if (charts.length === 0) continue;
    const kind = String(view.type ?? '');
    // A `Chart` View draws every entry it declares, one panel each — so nothing on it is
    // inert, however many there are. A `Dashboard` draws them too, under its tiles and
    // scoped to the page's month (`DeclaredDashboardCharts` in `dashboard-view.tsx`) —
    // this warning used to name it, and an author who believed it moved a 「本月各分类
    // 次数」 chart off the home page onto a separate all-time Chart View to quiet it.
    if (kind === 'Chart' || kind === 'ChartView' || kind === 'Dashboard' || kind === 'DashboardView') continue;
    inert.push({ view: view.id, type: kind || '(inferred)', ignored: charts.length });
  }
  return inert;
}

// 声明了一个动词,而它落到的那个组件没有画它的控件。
//
// 判据不是新写的:`capability-coverage.mjs` 的 `capabilityGaps().undrawable` 一直算得对,
// 它读的是组件的**能力表**而不是动词的名字——所以一个 `List` 声明 update/delete 不会被拦,
// 一个只画 create 的 `Form` 声明 update 会。这里原封不动借过来对 `{ app: payload }` 跑一遍,
// 和 `unreachableStateCommands` 借 forge 的判据是同一种做法:重写一份判据是这个文件反复
// 警告过的那件事,两份判据会用同一种方式漂移。
//
// 改的只是**什么时候问**与**多大声**。`verify` 里它是 warn,而 verify 跑在 scaffold 之后 ——
// 那时候 brief 已经把这个动词印出来当能力、浏览器门已经会去按它、读者已经被告知这个页面
// 能改。声明了却画不出来不是「可能在别处声明过」的那类警告,它是这份契约自己内部的矛盾,
// 编译期就该拒绝:`derive` 是声明还能被改的最后时刻。
async function undrawableVerbs(payload) {
  const views = payload?.views;
  if (!Array.isArray(views) || views.length === 0) return [];
  let gaps = null;
  try {
    const { capabilityGaps } = await import('./capability-coverage.mjs');
    gaps = capabilityGaps({ app: payload });
  } catch {
    return []; // 判据取不到就不猜一个,和 forge 解析不到时一样。
  }
  const undrawable = Array.isArray(gaps?.undrawable) ? gaps.undrawable : [];
  if (undrawable.length === 0) return [];
  return [{
    severity: 'block',
    code: 'NOCODE_VIEW_VERB_UNDRAWABLE',
    detail: `${undrawable.length} 个 View 声明了它落到的组件画不出来的动词。这不是预测,`
      + '判据是 `verify` 的 `capabilities.undrawable` 原封不动的那一份,只是早了一次 scaffold。',
    views: undrawable.slice(0, 8).map(entry => ({
      view: entry.view,
      kind: entry.kind,
      declared: entry.declared,
      undrawable: entry.undrawable,
    })),
    ...(undrawable.length > 8 ? { andMore: undrawable.length - 8 } : {}),
    fix: '把画不出来的动词挪到同一个实体上画得出它的 View(`List` / `Detail` 都画得出 '
      + 'update / delete),或者从这个 View 的 `actions` 里去掉它。两条都是一处改动。'
      + '展开写法见 `references/derive-payload.md` 的「The shapes `derive` refuses, before you send it」。',
    doNot: '不要把 `actions` 整块删掉来过这道门。动词是请求要求的能力,删掉之后 '
      + '`capabilities.unsurfaced` 立刻接手报同一个实体缺入口 —— 换一个 code 付一轮 redomain。',
    why: '声明了却画不出来,交付出去是一个「被告知能改而按不动」的页面:brief 会把这个动词'
      + '印出来当能力,浏览器门会去按它,而组件上没有那个控件。`verify` 报的是 warn,但它跑在 '
      + 'scaffold 之后 —— 那时候契约、fixture plan 与种子记录都已经按这份声明生成完了。',
  }];
}

// 一条把记录推进终态的边,旁边有一列只为它存在,而整个实体的状态机从没要求填过。
//
// 能力早就在:`repository.ts` 的 `evaluateTransitionConstraints()` 每次移动都强制
// `requireFields`,transition 控件与命令的 `set_state` 两条路都过它。缺的只是声明。
// 后果不是「少一个校验」——取消不带原因也返 200,而那一列被播种器填成一句编出来的话
// (「客户放弃购买」),交付出去看起来像业务数据。
//
// 判据只用**声明形状**,不认「原因/理由」这类词。四条:
//   1. 实体声明了 `transitions`,而 `requireFields` 在它**所有**边上一次都没出现 —— 不是
//      某条边缺,是这个状态机从没用过这个键。作者写过一次,整个实体就不再被问。
//   2. 这个状态机**只有一个终态**(没有出边的目标状态)。
//   3. 那个终态由**两个以上**的状态汇入。
//   4. 实体上有非必填的自由文本列 —— 一条边不填它也能走,而终态之后没有下一步再补。
//
// 第 2、3 条一起才是这条判据的性质,而不是两个凑出来的旋钮:**结局既没编码在「走到哪个
// 终态」里,也没编码在路径里**。多终态的机器(approved / rejected)光看停在哪就知道结果;
// 线性的 draft→review→published(单终态、汇入 1)答案在那条唯一的路上。而几条不同的路
// 汇到同一个唯一出口,停下来之后「它为什么停在这」从数据里答不出来 —— 那个答案只能落在
// 某一列上,而没有一列被要求填。
//
// 量过才留:417 包里第 1+4 条单独用命中 226 包(54.2%),那是墙纸不是信号 —— 这个仓库
// 已经为同一个理由否掉过 64.5% 与 24.0% 两条门槛。加上第 2、3 条落到 21 包(5.0%),
// 和被采纳的 `category` 那条(1.9%)同一个量级。
function transitionRequireFieldsUnsaid(payload) {
  const entities = Array.isArray(payload?.entities) ? payload.entities : [];
  const flagged = [];
  for (const entity of entities) {
    const fields = Array.isArray(entity?.fields) ? entity.fields : [];
    const stateFields = fields.filter(field => Array.isArray(field?.transitions) && field.transitions.length > 0);
    if (stateFields.length === 0) continue;
    // 1. 作者写过一次就够了 —— 整个实体不再被问。
    const everRequires = stateFields.some(field =>
      field.transitions.some(edge => Array.isArray(edge?.requireFields) && edge.requireFields.length > 0));
    if (everRequires) continue;
    const stateNames = new Set(stateFields.map(field => field.name));
    // 4. 只为某条边存在的那一列:非必填的自由文本,且不是状态列本身。
    const candidates = fields
      .filter(field => !field?.required
        && !stateNames.has(field?.name)
        && (field?.type === 'longtext' || field?.type === 'text'))
      .map(field => field.name);
    if (candidates.length === 0) continue;

    for (const field of stateFields) {
      const leaving = new Set(field.transitions.map(edge => edge?.from).filter(Boolean));
      const inDegree = new Map();
      for (const edge of field.transitions) {
        if (!edge?.to) continue;
        inDegree.set(edge.to, (inDegree.get(edge.to) ?? 0) + 1);
      }
      const sinks = [...new Set(field.transitions.map(edge => edge?.to).filter(Boolean))]
        .filter(to => !leaving.has(to));
      // 2. 只有一个终态。3. 它由两个以上的状态汇入。
      if (sinks.length !== 1) continue;
      const [sink] = sinks;
      if ((inDegree.get(sink) ?? 0) < 2) continue;
      for (const edge of field.transitions) {
        if (edge?.to !== sink) continue;
        flagged.push({
          entity: entity.name,
          field: field.name,
          from: edge.from,
          to: edge.to,
          ...(edge.label ? { label: edge.label } : {}),
          candidates,
        });
      }
    }
  }
  if (flagged.length === 0) return [];
  return [{
    severity: 'warn',
    code: 'NOCODE_TRANSITION_REQUIRE_FIELDS_UNSAID',
    detail: `${flagged.length} 条边把记录推进到这个状态机唯一的终态,而它由多条不同的路汇入 `
      + '—— 停下来之后「为什么停在这」既不在终态里也不在路径里,而这些实体的状态机一次都没'
      + '写过 `requireFields`,旁边那一列非必填的自由文本不填也能走完。',
    transitions: flagged.slice(0, 8),
    ...(flagged.length > 8 ? { andMore: flagged.length - 8 } : {}),
    fix: '在这些边上写 `requireFields: ["<列名>"]`。强制那一步已经在了'
      + '(`evaluateTransitionConstraints()` 每次移动都读它),这里补的只是声明。'
      + '展开写法见 `references/derive-payload.md` 的「A terminal edge may require the column that explains it」。',
    doNot: '不要改成把那一列设成 `required` 来过这道门。那会让**每一条**路径都必须填它,'
      + '包括根本走不到这个终态的创建与普通更新 —— 一列只为一条边存在,就只该被那条边要求。',
    why: '取消不带原因也返 200,而那一列被播种器填成一句编出来的话,交付出去看起来像业务'
      + '数据。判据只用声明形状:唯一终态、多路汇入、有非必填的自由文本列,而整个实体从没'
      + '用过这个键。',
    note: '一个提示而不是拦门:「只为这条边存在」这一半仍然是推断出来的 —— 一列可选备注'
      + '和一列必须写的取消原因在声明上读起来一样。417 包里命中 21 包(5.0%)。',
  }];
}

// 子行的钱逐条累加到父记录的一列上限上,而没有一条规则说累加过头要拒。
//
// `frappe-complex-03` 两个模型各塌在这条缝的一头:一头是总额 140000 的销售在 40000+100000
// 之后还收得进第 4 笔 ₺1(bakiye 变成 -₺1),另一头是只付了 40000/140100 就能把销售推到完成。
// 同一个缺口,超和欠各一次 —— 说明缺的不是某一侧的判断,而是「这一列是那一列的上限」这句话
// 本身从来没被写下来。两轮 final 是 0.041 / 0.033。
//
// 强制那一步早就在了:`totalConstraintsOf()` 把这条规则编译成每次写子行都跑的守卫,形状是
//   `{ entity: <子实体>, effect: { total: { via, field, aggregate }, refuse: "> parent.<上限列>" } }`
// 其中 `via` 是子实体指向父的那个关系列,`field` 是被累加的金额列,`refuse` 只写右半边。
// 缺的只有声明:417 个出厂包里 `effect.total` 是 **0 条**,这道守卫在真实产物上从没开过口。
//
// 判据要求两列**同量纲**,否则配出来的是噪音而不是信号。实测按「父子各有数字列」量是 105 包
// (25.2%),收紧到「父还有带 transitions 的状态列」是 70 包(16.8%) —— 两者都是墙纸,而且抽
// 出来的对根本配错:`Category.sortOrder ← Resource.viewCount`、`Pond.areaMu ←
// StockingBatch.quantity`。所以两侧都必须是 `currency`,且父列读得出总额、子列读得出分期。
// 收到 7 包(1.7%),和被采纳的 `category` 那条(1.9%)同一个量级,抽出来的对是
// `BookingOrder.totalAmount ← Payment.amount`、`ExpenseClaim.claimedTotal ← ExpenseLine.amount`、
// `ExpenseReport.totalAmount ← Reimbursement.amount` —— 正是评测里塌掉的那个形状。
//
// 这里读字段名。同一个文件里 `unreachableStateCommands` 明确「一个字段名都不读」,那是因为
// 它判的是集合差,名字进来只会让它误报(实测 4 条未知状态里 3 条是误报)。这条判的是两列能不能
// 相加,而量纲在声明里没有别的落点 —— 去掉名字就退回 25.2% 那张墙纸。
//
// 四条边界,越过任何一条都会变成噪音:
//   · payload 里任何一条规则已经写了 `effect.total` 就整份安静 —— 作者已经在想这件事了。
//   · 子实体必须**只有一个**指向父的关系列。两个以上时「累加到哪一个上限」是业务判断,
//     不是声明形状能答的。
//   · 父实体必须有带 `transitions` 的状态列。没有完成门的父记录上,一列总额是台账不是上限,
//     累加过头也没有哪一步会因此放行。
//   · 两侧都必须是 `currency`。`int`/`number` 收进来就会把件数、人数、排序号配成金额对。
function amountCeilingUnsaid(payload) {
  const entities = Array.isArray(payload?.entities) ? payload.entities : [];
  if (entities.length === 0) return [];
  // `effect.total` 只让**它自己覆盖的那一对**安静,不是整份安静。原来是整份:载荷里任何一条
  // 规则写了 `effect.total`,别的每一对都跟着不说话了。那句「作者已经在想这件事了」对写了的那
  // 一对成立,对没写的那一对不成立 —— 一份契约给报价明细配了上限、给销售收款没配,过去这道门
  // 一个字都不说,而服务端照收。判词:「总额 140000 的销售在 40000+100000 后继续接受额外 1 元」。
  //
  // 417 个出厂包里 `effect.total` 是 0 条,所以这一改在语料上一个字都不动,只影响手写了它的载荷,
  // 而在那里逐对判是严格更准的。
  const totalRules = (Array.isArray(payload?.rules) ? payload.rules : [])
    .filter(rule => rule && typeof rule === 'object' && rule?.effect?.total);
  const cappedByTotal = (childName, viaField) => totalRules.some(rule => {
    const total = rule.effect.total;
    if (rule?.entity && rule.entity !== childName) return false;
    const via = total?.via;
    return typeof via !== 'string' || via === '' || via === viaField;
  });

  const CAP = /total|amount|sum|grand|payable|receivable|toplam|tutar|valor|monto|importe|总额|金额|合计|应付|应收|总价|货款/iu;
  const PAY = /amount|paid|pay|installment|receipt|tutar|valor|pago|abono|金额|付款|已付|收款|分期|回款/iu;
  const isCurrency = field => {
    const type = String(field?.type ?? field?.logicalType ?? '').toLowerCase();
    return type === 'currency' || type === 'money';
  };
  const relationTarget = field => {
    const relation = field?.relation ?? field?.relationEntity;
    return typeof relation === 'object' && relation !== null ? relation?.entity : relation;
  };

  const byName = new Map(entities.filter(entity => entity?.name).map(entity => [entity.name, entity]));
  const rules = Array.isArray(payload?.rules) ? payload.rules : [];
  // 第二条同样有效的路:父上一列 `rollup: { entity: <子>, via, aggregate: "sum", field }`,
  // 再加一条引用那一列的记录不变量。`repository.ts` 已经把这条不变量补成从子侧回检 —— 插入
  // 子行会改变被比较的值而不写父行一个字节,以前那一侧是瞎的。走这条路的契约已经解决了问题,
  // 判据必须闭嘴,否则它会拦下一份正确的交付。光有 rollup 不算:那只是显示一个数,没有拒绝。
  //
  // 「没有拒绝」这句以前只写在注释里:代码只看某条规则的文本**提到过** rollup 那一列没有,而
  // 文本里还并进了 `condition` 和 `expression`。于是一条「`paidTotal` 变化时记一条活动」也算
  // 已守 —— 提到了那一列,却一次都不拒。现在按注释说的判:必须真有一句拒绝,而且那条规则得同时
  // 说得出**累加出来的那一列**和**上限那一列** —— 一条真的上限规则必然两列都要提,少一列的那
  // 种拒的是别的事。
  //
  // 拒绝有两种写法,两种都要认:`refuse` 是一句表达式(比较写在它自己里),或者 `refuse: true` 是
  // 一个标志(比较写在 `condition` 里)。只认前者会把后者那条正当路径拦下来。
  const guardedByRollup = (parent, childName, capName) => {
    const parentFields = Array.isArray(parent?.fields) ? parent.fields : [];
    const rolled = parentFields.filter(field => field?.rollup?.entity === childName
      && typeof field?.rollup?.via === 'string' && typeof field?.name === 'string');
    if (rolled.length === 0) return false;
    return rules.some(rule => {
      if (rule?.entity && rule.entity !== parent?.name) return false;
      const refuses = rule?.effect?.refuse ?? rule?.refuse;
      const spelled = typeof refuses === 'string' && refuses.trim() !== '';
      if (refuses !== true && !spelled) return false;
      const text = [rule?.condition, rule?.expression, spelled ? refuses : '']
        .filter(part => typeof part === 'string').join(' ');
      return text.includes(capName) && rolled.some(field => text.includes(field.name));
    });
  };
  const flagged = [];
  for (const child of entities) {
    const childFields = Array.isArray(child?.fields) ? child.fields : [];
    const amount = childFields.find(field => isCurrency(field) && PAY.test(String(field?.name ?? '')));
    if (!amount) continue;
    const relations = childFields.filter(field => byName.has(relationTarget(field)));
    if (relations.length !== 1) continue;
    const parent = byName.get(relationTarget(relations[0]));
    const parentFields = Array.isArray(parent?.fields) ? parent.fields : [];
    const cap = parentFields.find(field => isCurrency(field) && CAP.test(String(field?.name ?? '')));
    if (!cap) continue;
    if (!parentFields.some(field => Array.isArray(field?.transitions) && field.transitions.length > 0)) continue;
    if (cappedByTotal(child.name, relations[0].name)) continue;
    if (guardedByRollup(parent, child.name, cap.name)) continue;
    // 第三条路,而且是专用的那条:`createAggregate` 在父实体上直接说清「子行要几条」和
    // 「哪两列合计必须相等」,服务端 `repository.ts` 强制、`record-form-dialog.tsx` 画拒绝。
    // 用了它就是已经解决,判据必须闭嘴 —— 否则这道门对一份正确的契约恒红。
    const aggregate = parent?.createAggregate;
    const equalTotals = Array.isArray(aggregate?.equalTotals) ? aggregate.equalTotals : [];
    if (equalTotals.some(pair => [pair?.left, pair?.right]
      .some(side => typeof side === 'string' && side.includes(cap.name)))) continue;
    flagged.push({
      child: child.name, via: relations[0].name, field: amount.name, parent: parent.name, cap: cap.name,
    });
  }
  if (flagged.length === 0) return [];

  const [first] = flagged;
  return [{
    severity: 'block',
    code: 'NOCODE_AMOUNT_CEILING_UNSAID',
    detail: `${flagged.length} 组子行把钱逐条累加到父记录的一列上限上`
      + `(${flagged.slice(0, 3).map(row => `${row.child}.${row.field} → ${row.parent}.${row.cap}`).join('、')}`
      + `${flagged.length > 3 ? ' 等' : ''}),而这份契约一条 \`effect.total\` 都没写 —— `
      + '累加到超过那一列、以及远远不到那一列,服务端都会照收并返 200。',
    pairs: flagged.slice(0, 8),
    ...(flagged.length > 8 ? { andMore: flagged.length - 8 } : {}),
    fix: '首选 `createAggregate` —— 它是这件事的专用声明,写在父实体上:'
      + `\`{ "createAggregate": { "children": [{ "entity": "${first.child}", "via": "${first.via}", "min": 1 }], `
      + `"equalTotals": [{ "left": "sum(${first.child}.${first.field})", "right": "${first.cap}" }] } }\``
      + '。`min` 顺带把「一条子行都没有就推进」也堵掉。或者在 `rules[]` 里写一条:'
      + `\`{ "entity": "${first.child}", "effect": { "total": { "via": "${first.via}", "field": "${first.field}", `
      + `"aggregate": "sum" }, "refuse": "> parent.${first.cap}", "message": "收款合计不能超过${first.parent}的${first.cap}" } }\``
      + '。`refuse` 只写右半边,左边永远是那个合计。强制那一步已经在了'
      + '(`totalConstraintsOf()` 每次写子行都读它),这里补的只是声明。'
      + '展开写法见 `references/derive-payload.md` 的「A child row that spends a parent budget」。',
    doNot: '不要改成把子行金额列设 `max`。`max` 是**单条**的上界,而这里超出的是**合计** —— '
      + '140000 的销售被 40000+100000+1 付爆时,没有任何一笔单独越过任何一个单条上界。'
      + '也不要只写 `condition` 里的散文:`totalConstraintsOf()` 只读 `effect.total`,'
      + '一句读不懂的话编译不出守卫,门是绿的而钱是错的。',
    why: '这条按 block 而不是 warn,因为 warn 在这个仓库里对同一族缺陷已经失效过:'
      + '`NOCODE_TRANSITION_REQUIRE_FIELDS_UNSAID` 是 warn,而 `requireFields` 在 3982 条'
      + '出厂迁移上的声明率是 1.6%,`effect.total` 是 0%。守卫在、执行在、测试在,唯独没有人'
      + '写那句声明 —— 一道不拦的门等于没有门。绕过它只要一行:把那条规则写下来,'
      + '或者确实没有上限时把父记录那一列改成读不出总额的名字。',
  }];
}

// 契约声明了一个审计形状的业务实体,而没有任何视图开 `activity: true`。
//
// 这是 24 份评测里最反复的一条:21 份丢了 D4.1「操作审计持久化」,加权损失 3.18,判词两次
// 是同一句 ——「服务端 manus_audit 确实持久化责任人、动作和时间,刷新后 activity API 可读;
// 但『全流程操作审计』页面仍只显示 12 条预置 AuditRecord,没有本轮操作,追溯需要绕过页面
// 调用 API」。另一份写「『操作审计』页面展示的是固定 AuditLog 业务记录,未呈现本次真实操作」。
//
// 能力早就是完整的:`ViewRenderer.tsx` 在 `view.activity === true` 时挂 `ActivityFeed`,
// 它读 `trpc.manusDomain.activity`,也就是服务端 `manus_audit` —— 运行时每一次 insert /
// update / 推进都已经记在那里,15 秒轮询、按 id 去重、`actor_id` 在服务端解析成人名。写入
// 从来不需要声明,`activity` 只决定哪一页把它显示出来。
//
// 而这个键在整个 Skill 里出现次数是 **0**:references 没写、SKILL.md 没写、fixtures 和测试
// 里也没有一个样例。作者无从知道它存在,于是改去声明一个 `AuditLog` 实体、种 12 行、挂到
// 导航上叫「操作审计」—— 417 个出厂包里 80 包(19.2%)正是这么做的,其中 78 包字面就叫
// `AuditLog`。所以这一条的根因是文档缺一节,这道门只是那一节的兜底。
//
// 同一条判据还盖住 `defect_key=audit.trail.incomplete-mutable` 那半边:声明成实体就会拿到
// 普通 CRUD 授权,于是审计本身可编辑可删除。`manus_audit` 没有任何写入面,这正是审计该有的
// 性质。
//
// 两条边界:
//   · 任何一个视图开了 `activity: true` 就整份安静 —— 真实账本已经在页面上了,这时同时还有
//     一个领域自己的复核实体(理赔复核、质量审核)是正当的,判据不该管。
//   · 只认「审计」这一族词,不认 `Review` / `Inspection` / `Approval`。后者是领域自己的业务
//     记录,有人填、有状态、有结论,和运行时账本不是一件事;收进来会把正当实体判成缺陷。
function auditEntityInsteadOfActivityFeed(payload) {
  const entities = Array.isArray(payload?.entities) ? payload.entities : [];
  if (entities.length === 0) return [];
  const views = Array.isArray(payload?.views) ? payload.views : [];
  if (views.some(view => view?.activity === true)) return [];

  const AUDIT = /audit|activitylog|activity_log|oplog|operationlog|changelog|审计|操作日志|操作记录|变更记录|活动日志/iu;
  const flagged = entities
    .filter(entity => AUDIT.test(`${entity?.name ?? ''} ${entity?.label ?? ''}`))
    .map(entity => ({ entity: entity.name, label: entity.label ?? null }));
  if (flagged.length === 0) return [];

  return [{
    severity: 'block',
    code: 'NOCODE_AUDIT_ENTITY_INSTEAD_OF_ACTIVITY',
    detail: `${flagged.map(row => `\`${row.entity}\``).join('、')} 是审计形状的业务实体,`
      + '而没有任何视图开 `activity: true`。业务实体只有你自己写进去的行 —— 页面会永远只显示'
      + '种子那几条,评测那一轮的真实操作一条都不在上面,除非绕过页面直接调 API。'
      + '运行时其实一直在 `manus_audit` 里记责任人、动作和时间,只是没有哪一页把它显示出来。',
    entities: flagged,
    fix: '删掉这个实体,改成在那一页上开旗标:'
      + '`{ "id": "audit", "title": "操作审计", "activity": true }`。'
      + '`ActivityFeed` 会读 `trpc.manusDomain.activity`(即 `manus_audit`),'
      + '15 秒轮询、按 id 去重、演员名服务端已解析,写入侧不需要任何声明。'
      + '展开写法见 `references/derive-payload.md` 的'
      + '「The audit trail is a view flag, not an entity you declare」。',
    doNot: '不要保留实体再额外开旗标 —— 那样导航上会有两个「操作审计」,一个是真的一个是种子,'
      + '而读页面的人无从分辨哪个是账本。也不要指望给这个实体设只读授权就够了:'
      + '只读的种子表依然不含本轮操作,而 D4.1 判的是「本次真实操作能不能在页面上追溯」。'
      + '领域自己的复核记录(理赔复核、质量审核)是另一件事,保留它自己的名字'
      + '(`ClaimReview`),不要叫审计。',
    why: '这是 24 份评测里最反复的一条:21 份丢了 D4.1,加权损失 3.18,仅次于 D0。'
      + '能力、写入、演员解析全都在,缺的只有「哪一页显示」这一个布尔值 —— 而这个键在'
      + '整个 Skill 的文档、fixtures 和测试里出现次数是 0,作者无从知道它存在。',
  }];
}

// 行项实体既自动出现在父记录详情里,又各占一个一级导航项。
//
// D8.1「Product Logic & Information Architecture」在 22/24 份被扣,判词一致到可以并成一句:
// 「销售 42 页、老板 67 页的实体级菜单过长,核心旅程入口被大量基础表页稀释」「25-39 项长侧栏
// 偏实体目录化」「销售明细、支付记录、报价明细等底层实体入口过多,核心工作被拆散」「销售主
// 对象、商品行、支付和状态被拆成多个同级导航项,核心工作的聚合度不足」。同一个根还压着 D2.1
// (17 份):「下方待办风险、经营日历和多组通用面板占据大量篇幅,重点层级被明显稀释」。
//
// 这是 no-code 的招牌形状:一个实体 → 一个视图 → 一个一级导航项。于是行项表(明细、付款、
// 报价行)和主对象平级站在侧栏里。实测 417 包里 193 个行项实体有 174 个(90%)被抬成了独立
// 入口。
//
// 而它们本来就不需要入口。`record-detail-dialog.tsx` 无条件挂 `RelatedRecords`,后者用
// `inboundRelationsTo()` 从契约自己推导入向关系 —— 一张销售单的条目和付款,点开销售的任何
// 一行就在那里,不需要声明任何东西。那个文件的注释里记着上一次为此付的学费:一份经销商
// 系统因为「产品与付款必须从各自的顶层页面添加,销售详情不回显它们」拿了 D8.2 0.25 分、
// 权重 20%。那一半已经修好了,剩下的是镜像问题 —— 子行进了详情,入口却没撤。
//
// 按 warn 而不是 block,和前两条不同,因为这一条不是静默的错:
//   · 「所有付款」这类跨父对账页是**正当**的一级需求,哪怕 Payment 是个行项。判成缺陷会拦下
//     一份合理的设计,而这条判据管的是信息架构的密度,不是正确性。
//   · 所以只在真的被稀释时才响:视图总数 > 12 且行项入口 >= 3。实测 29/417 = 7.0%,命中的
//     是长侧栏那一类;单独一个对账页按设计放过。
function lineItemEntitiesPromotedToNav(payload) {
  const entities = Array.isArray(payload?.entities) ? payload.entities : [];
  const views = Array.isArray(payload?.views) ? payload.views : [];
  if (views.length <= 12) return [];

  const declared = new Set(entities.filter(entity => entity?.name).map(entity => entity.name));
  const relationTarget = field => {
    const relation = field?.relation ?? field?.relationEntity;
    return typeof relation === 'object' && relation !== null ? relation?.entity : relation;
  };
  const lineItems = new Map();
  for (const entity of entities) {
    const fields = Array.isArray(entity?.fields) ? entity.fields : [];
    const parents = fields
      .map(relationTarget)
      .filter(target => declared.has(target) && target !== entity.name);
    if (parents.length !== 1) continue;
    if (fields.some(field => Array.isArray(field?.transitions) && field.transitions.length > 0)) continue;
    lineItems.set(entity.name, parents[0]);
  }
  const promoted = views
    .filter(view => lineItems.has(view?.entity))
    .map(view => ({ view: view.id ?? null, entity: view.entity, parent: lineItems.get(view.entity) }));
  if (promoted.length < 3) return [];

  return [{
    severity: 'warn',
    code: 'NOCODE_LINE_ITEM_VIEWS_DILUTE_NAV',
    detail: `${views.length} 个视图里有 ${promoted.length} 个是行项实体的独立入口`
      + `(${promoted.slice(0, 4).map(row => `\`${row.entity}\`→\`${row.parent}\``).join('、')}`
      + `${promoted.length > 4 ? ' 等' : ''})。这些行没有自己的状态机,也只属于一个父记录 —— `
      + '它们已经自动出现在父记录详情里了,再各占一个一级导航项只会把核心旅程的入口挤散。',
    promoted: promoted.slice(0, 8),
    ...(promoted.length > 8 ? { andMore: promoted.length - 8 } : {}),
    fix: '删掉这些视图。`record-detail-dialog` 无条件挂 `RelatedRecords`,'
      + '它用 `inboundRelationsTo()` 从契约推导入向关系 —— 点开父记录的任何一行,'
      + '条目和付款就在那里,不需要声明。要留的话请留成跨父对账页(「所有待结算付款」),'
      + '并给它一个 `where` 把范围说清楚,而不是一张全表。'
      + '展开写法见 `references/derive-payload.md` 的'
      + '「A line item is reachable without a nav entry」。',
    doNot: '不要改成把这些视图藏进导航分组的二级里当作解决 —— 判词点的是'
      + '「实体级菜单过长」和「核心工作被拆散」,一个 42 项的侧栏分成 6 组还是 42 项。'
      + '也不要顺手把父实体的视图一起删:父是核心旅程的入口,它必须在一级。',
    why: 'D8.1 在 22/24 份被扣,同一个根还压着 D2.1(17 份)。'
      + '417 包里 193 个行项实体有 174 个被抬成了独立入口,而 `RelatedRecords` 早就把它们'
      + '装进父详情了 —— 上一轮修的是「详情里看不到子行」,这一轮是它的镜像。',
  }];
}

// `documents[]` 一条都没声明 `roles`,而同一份契约的 `reports[]` 每条都声明了。
//
// 取件路由按 `roles` gate `reports`,而 `documents` 没有这个键时只按实体的读权限判 ——
// 于是每个读得到这张表的角色都取得到那张收据。判据是**同族键之间的不对称**:同一份契约
// 里一族逐条说了谁能取、另一族一条都没说。这不是业务判断,是声明形状本身的矛盾。
//
// 三条边界:`documents` 里任何一条写了 `roles` 就安静(作者已经在想这件事了);没有
// `reports` 可比就安静(没有不对称可言,而「谁能取」的默认答案得由作者自己给);只有一个
// 角色的产品也安静 —— 那句话没有内容,要求写它只是噪音。
function documentRolesUnsaid(payload) {
  const documents = Array.isArray(payload?.documents) ? payload.documents : [];
  if (documents.length === 0) return [];
  const gated = documents.filter(doc => Array.isArray(doc?.roles) && doc.roles.length > 0);
  if (gated.length > 0) return [];
  const reports = Array.isArray(payload?.reports) ? payload.reports : [];
  if (reports.length === 0) return [];
  // 对照的那一族必须**逐条**都声明了,才谈得上不对称。
  if (!reports.every(report => Array.isArray(report?.roles) && report.roles.length > 0)) return [];
  const roles = payload?.roles?.roles ?? payload?.roles ?? {};
  if (Object.keys(roles).length < 2) return [];
  return [{
    severity: 'warn',
    code: 'NOCODE_DOCUMENT_ROLES_UNSAID',
    detail: `这份契约的 ${reports.length} 条 \`reports\` 每条都声明了 \`roles\`,而 `
      + `${documents.length} 条 \`documents\` 一条都没有。取件路由对没有 \`roles\` 的布局`
      + '只按实体读权限判,于是每个读得到这张表的角色都取得到它。',
    documents: documents.slice(0, 8).map(doc => doc?.id).filter(Boolean),
    ...(documents.length > 8 ? { andMore: documents.length - 8 } : {}),
    fix: '在每条 `documents` 上写 `roles: ["<角色 id>"]`,和同一份契约里 `reports` 已经在'
      + '用的那个写法一致。真的对所有角色开放的布局,把每个角色都列出来 —— 写出来和'
      + '默认全开的区别是,前者是一个决定。'
      + '展开写法见 `references/derive-payload.md` 的「Record documents, reports and post-save navigation」。',
    doNot: '不要靠收紧实体的读权限来代替它。那会连列表页一起关掉,而请求要的是'
      + '「看得到这张表、取不到那张收据」。',
    why: '同一份契约里两族同类键,一族逐条说了谁能取,另一族一条都没说 —— 而那一族恰好是'
      + '带金额的收据。缺的是声明,不是实现。',
  }];
}

// scaffold 装了库,而契约里没有一条声明用得上它。
//
// 这两条是同一个形状的两对键,所以判据写在一处:一边读 `generated-app/package.json` 的
// `dependencies`(scaffold **实际装了什么**),另一边读 payload 的声明。装了发信客户端而
// 没有一条集成声明成发信;装了 PDF/表格生成库而一条 `documents`/`reports` 都没声明。
//
// 刻意不认「邮件」「导出」这类**请求里的词** —— 那是词表,会把每一个提到「通知」的产品
// 都染红。两侧都是声明:装了什么,和契约说了什么,矛盾就是矛盾,和行业无关。
//
// `generated-app/package.json` 在 scaffold 之前不存在,所以未 scaffold 的根上这两条自然
// 安静 —— 它们要抓的正是「scaffold 跑完、依赖装上了、而声明没跟上」这个中间态。
const MAIL_CLIENTS = Object.freeze(['nodemailer', '@sendgrid/mail', 'resend', 'postmark', 'mailgun.js']);
const MAIL_KINDS = Object.freeze(['smtp', 'email', 'mail', 'sendgrid', 'postmark', 'mailgun', 'resend']);
const EXPORT_LIBRARIES = Object.freeze([
  { dependency: 'pdf-lib', key: 'documents' },
  { dependency: 'pdfkit', key: 'documents' },
  { dependency: 'xlsx', key: 'reports' },
  { dependency: 'exceljs', key: 'reports' },
]);

async function scaffoldContradictions(root, payload) {
  let installed = {};
  try {
    const text = await readFile(path.join(root, 'generated-app/package.json'), 'utf8');
    installed = JSON.parse(text)?.dependencies ?? {};
  } catch {
    return []; // 未 scaffold 的根:没有「装了什么」这一侧可读,不猜。
  }
  const findings = [];

  const mailInstalled = MAIL_CLIENTS.filter(name => Object.hasOwn(installed, name));
  if (mailInstalled.length > 0) {
    const integrations = Array.isArray(payload?.integrations) ? payload.integrations : [];
    const declared = integrations.map(entry => String(entry?.kind ?? '')).filter(Boolean);
    const sendsMail = declared.some(kind => MAIL_KINDS.includes(kind.toLowerCase()));
    if (!sendsMail) {
      findings.push({
        severity: 'warn',
        code: 'NOCODE_INTEGRATION_KIND_CONTRADICTS_SCAFFOLD',
        detail: `scaffold 装了 ${mailInstalled.join('、')},而 `
          + (declared.length > 0
            ? `\`integrations[].kind\` 写的是 ${declared.map(kind => `\`${kind}\``).join('、')}`
            : '契约里一条 `integrations` 都没有')
          + ' —— 没有一条声明成发信,于是产品一封邮件也发不出。',
        installed: mailInstalled,
        declared,
        fix: '把那条集成的 `kind` 改成 `"smtp"`(或删掉这个依赖,如果这个产品确实不发信)。'
          + '差的是一个词。'
          + '展开写法见 `references/derive-payload.md` 的「`integrations[].kind` is what the runtime dispatches on」。',
        doNot: '不要靠在别处补一段发信代码来绕过它。`kind` 是运行时挑适配器的依据,'
          + '写着 `webhook` 的集成不会走发信那条路,补多少实现都按不出东西。',
        why: '每一道静态门都是绿的:依赖装了、集成声明编译得过、UI 上按钮也在。'
          + '只有真按下去才发现什么都没发生 —— 而那已经是交付之后。',
      });
    }
  }

  const demanded = EXPORT_LIBRARIES.filter(entry => Object.hasOwn(installed, entry.dependency));
  if (demanded.length > 0) {
    const missingKeys = [...new Set(demanded.map(entry => entry.key))]
      .filter(key => !(Array.isArray(payload?.[key]) && payload[key].length > 0));
    if (missingKeys.length > 0) {
      const blame = demanded.filter(entry => missingKeys.includes(entry.key));
      findings.push({
        severity: 'warn',
        code: 'NOCODE_EXPORT_SURFACE_UNDECLARED',
        detail: `scaffold 装了 ${blame.map(entry => entry.dependency).join('、')},而契约里 `
          + `${missingKeys.map(key => `\`${key}\``).join(' 与 ')} 一条都没声明 —— `
          + 'UI 上的导出按钮点下去没有产物。',
        installed: blame.map(entry => entry.dependency),
        missingKeys,
        fix: '声明要导出的东西:一张可打印布局写成 `documents[]`(`{ id, entity, label, kind, '
          + 'roles, fields }`),一张周期报表写成 `reports[]`(`{ id, label, roles, sources, '
          + 'columns }`)。装了库不等于声明了产物。'
          + '展开写法见 `references/derive-payload.md` 的「Record documents, reports and post-save navigation」。',
        doNot: '不要把依赖删掉来过这道门。请求要的是「能打印」,删掉依赖之后按钮还在、'
          + '产物还是没有,只是矛盾从两侧变成了一侧。',
        why: '缺的是声明而不是实现:生成器照 `documents`/`reports` 生成路由与取件过程,'
          + '一条都没有就一个产物都没有 —— 而依赖、按钮、编译全都是绿的。',
      });
    }
  }

  return findings;
}

// 评测协议写死了每个账号的落点，而 `roleLandingViews` 可以静默把它送到别处。
//
// 这 101 份请求的末尾都带着同一张表：「登录入口 `/login`」，以及每个评测账号的**预期落点**，
// 几乎总是 `/dashboard`。评审就是照着这张表走的：用 role1 登录，看落在哪。
//
// 实测一份会计台账：`roleLandingViews` 把 accountant 送到 `journal-entries`、approver1 送到
// `approval-board`，两个都是**这个产品自己认为更合适的首页**，而且理由成立 —— 一个会计人员
// 每天先看分录。协议不关心那个理由。评审输入 `eval.role1@example.test`，落在 `/journal-entries`，
// 逐字对不上 `/dashboard`。产品没有坏，声明也没有错，两句话只是从没被放在一起读过。
//
// 报的是矛盾，不是「不许声明 roleLandingViews」：一个协议没点名的角色想去哪就去哪。只有被
// 评测账号绑定的那几个角色受这张表约束。
//
// 落点存在与否决定级别：协议要的那条路由这份 payload 画得出来 → 拒绝（改一行 `roleLandingViews`
// 就好）；画不出来 → 警告（要先加一个视图，那是一个产品决定，不该在这里替作者做）。
// `autonumberFormat` 写成一个字符串模板，会被收下、写进契约，然后没有任何一处兑现它。
//
// 文档和运行时的形状都是对象：`{ prefix, date, padding, separator, scope }`。而
// `"ETA-{YYYYMM}-{0000}"` 是模型自然会写的那一种，它一路无声地走完全程：
//
//   * `derive` 收下并原样写进 `plan.ts`；
//   * 生成的 `plan.ts` 因此**过不了自己的 typecheck**（TS2559：string 与那个对象类型没有公共
//     属性），而 `verify` 把 `plan.ts` 归类成「生成器或模板的缺陷，不是这次运行的」——
//     一句在别处为真、在这里恰好为假的话；
//   * `fixtures` 读 `format.prefix` 得到 `undefined`，回落到自己的缩写，于是种子里是
//     `CON-0001` 而服务端新建的是 `SZ-2026-001` —— 同一张表里两种单号；
//   * 而单号格式往往是请求**逐字写下来的**那种要求（「报价编号 ETA-YYYYMM-NNNN」）。
//
// 三处静默失败来自同一个错类型的值，唯一的信号是一句被归错责任的 typecheck 警告。这里拒绝
// 它：`derive` 是它还能被改对的最后一刻，而改法是把模板拆成那四个键。
// `requireFields` 指着一个 `derived` 列，那条边就永远走不过去。
//
// 派生列是**读时算出来的**，从不入库：`rollup`、`formula`、`lookupField` 三种都一样。而
// 生命周期的必填检查读的是那条记录**存下来的**样子，于是这一列在它眼里永远缺席 ——
// 无论页面上显示着多大的数字。
//
// 实测一份土耳其 CRM：`onaylandi` 这条边写了 `requireFields: ["customer","quoteDate",
// "lineTotal"]`，而 `lineTotal` 是一个 rollup，页面上明明白白写着 ₺7.360,00。点「Onayla」
// 回来一句 `Transition required field is missing: lineTotal`，状态不动、合同不开、借方不记
// —— 整条审批链被一个看得见值的列挡住，而每一道静态门都是绿的。
//
// 这是拒绝而不是警告：一条永远走不过去的边不是一个可以权衡的产品决定。
// `queries[]` 的条目自带一个 `definition`，编译器会把它再包一层。
//
// 文档写的是**平的**：`[{ id, label, source, where?, sort?, measures? }]`。编译器把每条包成
// `{ id, definition: {...} }`，所以作者自己写的 `definition` 会落到
// `definition.definition` —— 运行时读 `definition.where` 得到 `undefined`，于是
// **这条查询匹配所有行**，声明的 `measures` 也一个都不算。
//
// 静默得彻底：scaffold 收下、verify 全绿，而首页那块「待处理请求」印的是**全部** 12 条，
// 标签上还写着「· 待处理请求」，旁边看板同时显示待处理 3 条。读者看到的是两个互相矛盾的
// 数字，而没有任何一处说过为什么。同一份 payload 的另外几条查询把 `where` 写在顶层，编译得
// 完全正确 —— 两种拼法就在一个文件里并排放着，只有跑起来才分得出。
// 关系字段却叫作用域列的名字。与 forge `derive-domain.mjs` 的 `tenantNamedRelations` 同一判据,
// 在这里重述而不是导入:这份检查在 derive 之前跑,不该为三行判据去加载整个 derive 模块。
export function tenantNamedRelationFields(payload) {
  return (payload?.entities ?? []).flatMap(entity => (entity?.fields ?? [])
    .filter(field => field && String(field.type ?? '').toLowerCase() === 'relation'
      && /^tenant(?:id)?$/iu.test(String(field.name ?? '')))
    .map(field => `${entity.name}.${field.name}`));
}

// 授权表达式里 `record.<字段> == user.tenantId` 的字段不是作用域列。见上面那条判据的注释。
export function tenantExpressionsOnNonScopeFields(payload) {
  const source = payload?.roles?.roles && typeof payload.roles.roles === 'object'
    ? payload.roles.roles : payload?.roles;
  if (!source || typeof source !== 'object' || Array.isArray(source)) return [];
  const roles = Object.entries(source).filter(([id, definition]) => id !== 'defaultRole' && definition && typeof definition === 'object');
  const declaredTenantFields = new Set(['tenant', 'tenantId', 'tenant_id']);
  for (const [, definition] of roles) {
    const field = definition?.subject?.tenantField;
    if (typeof field === 'string' && field.trim()) declaredTenantFields.add(field.trim());
  }
  const rows = [];
  for (const [role, definition] of roles) {
    const grants = definition?.entities && typeof definition.entities === 'object' ? definition.entities : {};
    for (const [entity, grant] of Object.entries(grants)) {
      for (const verb of ['read', 'update', 'delete']) {
        const value = grant?.[verb];
        if (typeof value !== 'string') continue;
        for (const match of value.matchAll(/record\.([A-Za-z_$][\w$]*)\s*==\s*user\.tenantId/gu)) {
          if (!declaredTenantFields.has(match[1])) rows.push({ role, entity, verb, field: match[1] });
        }
      }
    }
  }
  return rows;
}

export function nestedQueryDefinitions(payload) {
  const app = payload?.app ?? payload ?? {};
  const problems = [];
  for (const query of app.queries ?? []) {
    const nested = query?.definition;
    if (!nested || typeof nested !== 'object' || Array.isArray(nested)) continue;
    const keys = Object.keys(nested).filter(key => key !== 'entity' && key !== 'id' && key !== 'label');
    problems.push(`${query.id ?? '(无 id)'}: definition 里还有 ${keys.join('、') || '（空）'}`);
  }
  if (problems.length === 0) return [];
  return [{
    severity: 'error',
    code: 'NOCODE_QUERY_DEFINITION_NESTED',
    detail: `${problems.length} 条 \`queries\` 自带 \`definition\`，而编译器会再包一层 —— `
      + '运行时读 `definition.where` 得到 `undefined`，这条查询于是**匹配所有行**，'
      + '声明的 `measures` 一个都不算。',
    problems: problems.slice(0, 8),
    ...(problems.length > 8 ? { andMore: problems.length - 8 } : {}),
    fix: '把 `source` / `where` / `sort` / `measures` 提到条目顶层，和 `id`、`label` 并排：'
      + '`{ "id": "pending", "label": "待处理", "source": "Budget", "where": "status == \\"pending\\"" }`。'
      + '展开写法见 `references/derive-payload.md` 的「`queries` 是平的，不要自己写 `definition`」。',
    why: '实测一份租赁台账：首页「待处理请求」印 12（全部），而旁边看板同时显示待处理 3 条 —— '
      + '两个互相矛盾的数字，scaffold 与 verify 全绿。同一份 payload 里写在顶层的那几条查询'
      + '编译得完全正确，两种拼法并排放着，只有跑起来才分得出。',
  }];
}

export function unsatisfiableRequireFields(payload) {
  const app = payload?.app ?? payload ?? {};
  const problems = [];
  for (const entity of app.entities ?? []) {
    const derived = new Set((entity?.fields ?? [])
      .filter(field => field?.derived === true || field?.rollup || field?.formula || field?.lookupField)
      .map(field => field?.name));
    if (derived.size === 0) continue;
    for (const field of entity?.fields ?? []) {
      for (const edge of field?.transitions ?? []) {
        for (const required of edge?.requireFields ?? []) {
          if (!derived.has(required)) continue;
          problems.push(`${entity.name}.${field.name} → ${edge.to}: requireFields 里的 `
            + `\`${required}\` 是派生列，从不入库`);
        }
      }
    }
  }
  if (problems.length === 0) return [];
  return [{
    severity: 'error',
    code: 'NOCODE_REQUIRE_FIELDS_DERIVED',
    detail: `${problems.length} 条状态机边把一个 \`derived\` 列写进了 \`requireFields\`。`
      + '派生列是读时算出来的、从不入库，而必填检查读的是存下来的记录 —— 这条边永远走不过去，'
      + '无论页面上显示着多大的数字。',
    problems: problems.slice(0, 8),
    ...(problems.length > 8 ? { andMore: problems.length - 8 } : {}),
    fix: '把这些派生列从 `requireFields` 里去掉。要守的如果是「金额必须算得出来」，'
      + '就守它的**来源**列（子行的数量与单价，或算式的操作数），那些是真的存进库的。'
      + '展开写法见 `references/derive-payload.md` 的「`requireFields` 只认存进库的列」。',
    why: '实测一份土耳其 CRM：`onaylandi` 边要求 `lineTotal`（一个 rollup），页面上写着 '
      + '₺7.360,00，点「Onayla」回来 `Transition required field is missing: lineTotal` —— '
      + '状态不动、合同不开、借方不记，而每一道静态门都是绿的。',
  }];
}

export function autonumberFormatShapes(payload) {
  const app = payload?.app ?? payload ?? {};
  const problems = [];
  for (const entity of app.entities ?? []) {
    for (const field of entity?.fields ?? []) {
      const format = field?.autonumberFormat;
      if (format === undefined || format === null) continue;
      if (typeof format === 'object' && !Array.isArray(format)) continue;
      problems.push(`${entity.name}.${field.name}: ${JSON.stringify(format)}`);
    }
  }
  if (problems.length === 0) return [];
  return [{
    severity: 'error',
    code: 'NOCODE_AUTONUMBER_FORMAT_NOT_AN_OBJECT',
    detail: `${problems.length} 个 \`autonumberFormat\` 是字符串模板，而这个键的形状是对象。`
      + '它会被收下、写进契约，然后没有任何一处兑现它 —— 生成的 `plan.ts` 过不了自己的 '
      + 'typecheck，种子里的单号是回落缩写，服务端新建的是别的样子，同一张表里两种编号。',
    problems: problems.slice(0, 8),
    ...(problems.length > 8 ? { andMore: problems.length - 8 } : {}),
    fix: '把模板拆成键：`ETA-YYYYMM-NNNN` 是 '
      + '`{ "prefix": "ETA", "date": "YYYYMM", "padding": 4, "separator": "-" }`，'
      + '`SZ-YYYY-X` 是 `{ "prefix": "SZ", "date": "YYYY", "padding": 3, "separator": "-" }`。'
      + '`date` 只认 `YYYYMMDD` / `YYYYMM` / `YYYY`，`padding` 是 1–12。'
      + '展开写法见 `references/derive-payload.md` 的「`autonumberFormat` 是一个对象，不是一段模板」。',
    why: '实测一份土耳其 CRM：请求逐字写着「报价编号 ETA-YYYYMM-NNNN，合同编号 SZ-YYYY-X」，'
      + '两个都声明了、都被收下，而种子里是 `QUO-0001` 与 `CON-0001`。',
  }];
}

// 声明成账号的实体，建出来的行登得进去吗。
//
// 一个角色写了 `subject: { entity: X }`，说的就是「X 的行是人，这些人自己登进来」。而运行时判
// 一个实体能不能当账号的判据在 `account-sign-in.ts:346`：**同时**要有登录标识字段和口令字段。
// 标识那半几乎总在（`email` → `phone` → 兜底 `primaryField`）；口令那半只能按名字找 —— 契约里
// 没有 `password` 类型，一个初始密码就是一个 `text`。找不到时运行时**故意沉默**（原话：「一个
// 没有口令字段的实体不是账号，而『任何人输对邮箱就能进』比登不进去坏得多，宁可这扇门对这个产品
// 沉默」）。
//
// 沉默是对的，但代价落在这里：载荷同时说了两句互相矛盾的话 —— 「X 的行是账号」和「X 没有口令
// 列」。于是产品里那条「建一个能登录的人」的路建出来的是一行数据，不是一个账号，而没有任何一层
// 会报错。实测一份交付因此拿了 D0=0.5：「黄金流程的第一步要求教练创建可登录客户账号，而产品
// 只能创建无法认证的客户记录」。
//
// 第三个条件（有人能 create X）是把这道门和「只用预置行」的那种载荷分开：评测账号是靠
// `evalAccess.passcode` 进来的，不碰实体的口令列，所以只预置、不新建的产品没有这个矛盾 ——
// 那时候开口就是墙纸。
const PASSCODE_HINTS = ['password', 'passcode', 'passwd', 'pwd', '密码', '密碼', '口令'];

export function accountEntityCannotAuthenticate(payload) {
  const app = payload?.app ?? payload ?? {};
  const entities = Array.isArray(app?.entities) ? app.entities : [];
  const roleTable = app?.roles?.roles ?? app?.roles ?? {};
  if (!roleTable || typeof roleTable !== 'object') return [];

  const problems = [];
  for (const [roleId, definition] of Object.entries(roleTable)) {
    const subject = definition?.subject?.entity;
    if (typeof subject !== 'string' || subject === '') continue;
    const entity = entities.find(row => row?.name === subject);
    if (!entity) continue;

    const fields = Array.isArray(entity.fields) ? entity.fields : [];
    const passcode = fields.find(field => {
      const haystack = `${field?.name ?? ''} ${field?.label ?? ''}`.toLocaleLowerCase('en');
      return PASSCODE_HINTS.some(hint => haystack.includes(hint));
    });
    if (passcode) continue;

    // 有人能在运行时建 X 的行吗。能建才有「建出来的账号登不进去」这件事。
    const creators = Object.entries(roleTable)
      .filter(([, other]) => other?.entities?.[subject]?.create === true)
      .map(([id]) => id);
    if (creators.length === 0) continue;

    problems.push({ role: roleId, entity: subject, creators });
  }
  if (problems.length === 0) return [];

  return [{
    severity: 'block',
    code: 'NOCODE_ACCOUNT_ENTITY_CANNOT_AUTHENTICATE',
    problems,
    detail: problems.map(row =>
      `角色 \`${row.role}\` 声明 \`subject.entity: '${row.entity}'\` —— 这句话的意思是 `
      + `${row.entity} 的行是自己登进来的人。但 ${row.entity} 上没有任何一个名字或标签里带 `
      + `${PASSCODE_HINTS.slice(0, 3).map(hint => `\`${hint}\``).join(' / ')} / \`密码\` 的字段，`
      + `而运行时判一个实体是不是账号要同时看登录标识和口令两个字段，缺一个就整条路不存在（`
      + `\`account-sign-in.ts\` 的 \`passcodeFieldOf\`，找不到时故意沉默，因为「任何人输对邮箱`
      + `就能进」比登不进去坏得多）。同时 ${row.creators.join('、')} 有 ${row.entity} 的 `
      + `create 权限，也就是产品里确实有一条「建一个人」的路 —— 那条路建出来的是一行数据，`
      + `不是一个账号，而没有任何一层会报错。`).join(' '),
    fix: `给 ${problems.map(row => row.entity).join('、')} 加一个口令字段（名字里带 `
      + '`password` / `passcode` / `密码` 都认，类型就是 `text`），新建的行才拿得到初始密码、'
      + '登录页才找得到它。如果这些行本来就不该自己登录，那删掉角色上的 `subject` —— '
      + '两句话留一句，别两句都留。'
      + '见 `references/derive-payload.md` 的「登得进来的只有两种人，两种都要自己声明」。',
  }];
}

// 一条 `condition` 不能按作者的写法判：要么谁都走不过去，要么门对谁都开。
//
// 与 `derive-domain.mjs:1805` 的 `transition-condition-never-true` 保持同一判据。forge 早就
// 拦这四种,nocode 一道都没有:同一份契约在 forge 里被拦下,在这里静静地生成一条坏边。
//
// `conditionRefusal` 是故意严的 —— 它不认识的运算符会**拒绝**这次流转,而不是读成「条件不满足」。
// 四种拼法都会造出一条坏边,而四种都在载荷里看得见,趁作者还拿着它:
//
//   · 八个之外的运算符。`lt` 写成这样最常见,因为它旁边的 `in` / `not_in` 是词,而比较是符号。
//   · `in` / `not_in` 的 `value` 不是数组。`"value": "held"` 看着对,一行都匹配不上。
//   · 一个这张表没声明的列。`record[field]` 于是每行都是 `undefined`,`!=` / `not_in`
//     往往让门对每行都开,其余运算符让每行都关 —— 同一个缺陷换了个相反的答案。
//   · 带点的路径(`quote.status`)。作者想说的是「上游那条记录必须先到某个状态」,而
//     `conditionRefusal` 只读 `record[field]`,读到的是名字里带点的那一列 —— 不存在,于是同上。
//     跨记录的前置在契约里表达不出来,它是 `business-rules.ts` 的活。
//
// 只讲载荷里的事实:一列**装得下**的值能不能满足这个比较,是关于数据的问题,在这里回答它会拦下
// 正当的契约。出厂的 417 个包里带 `condition` 的边是 0 条,所以这道门在语料上一个字都不说。
const CONDITION_OPERATORS = ['==', '!=', 'in', 'not_in', '<', '<=', '>', '>='];

export function transitionConditionNeverTrue(payload) {
  const app = payload?.app ?? payload ?? {};
  const findings = [];
  const entities = Array.isArray(app.entities) ? app.entities : [];
  for (const entity of entities) {
    if (!entity || typeof entity !== 'object') continue;
    const fields = Array.isArray(entity.fields) ? entity.fields : [];
    const columns = new Set(fields.map(field => field?.name).filter(Boolean));
    for (const field of fields) {
      const transitions = Array.isArray(field?.transitions) ? field.transitions : [];
      for (const transition of transitions) {
        const condition = transition?.condition;
        if (!condition || typeof condition !== 'object') continue;
        const edge = `${entity.name}.${field.name} ${transition.from ?? '?'} → ${transition.to ?? '?'}`;
        const dotted = typeof condition.field === 'string' && condition.field.includes('.');
        const cause = !condition.field || !condition.operator
          ? '它既没有 `field` 也没有 `operator`，没有东西可以判'
          : !CONDITION_OPERATORS.includes(condition.operator)
            ? `\`${condition.operator}\` 不在这八个里：${CONDITION_OPERATORS.join(' ')}`
            : (condition.operator === 'in' || condition.operator === 'not_in')
                && !Array.isArray(condition.value)
              ? `\`${condition.operator}\` 要一个数组 \`value\`，而这条是 `
                + `${JSON.stringify(condition.value ?? null)}`
              : !columns.has(condition.field)
                ? dotted
                  ? `\`${condition.field}\` 是一条带点的路径，而 \`conditionRefusal\` 只读 `
                    + '`record[field]` —— 它去找的是一列名字里真带着点的列，找不到，于是每行都是 '
                    + '`undefined`'
                  : `\`${condition.field}\` 不是 ${entity.name} 的列，服务端每行都读到 \`undefined\``
                : null;
        if (!cause) continue;
        findings.push({
          severity: 'block',
          code: 'NOCODE_TRANSITION_CONDITION_NEVER_TRUE',
          entity: entity.name,
          transition: edge,
          detail: `${edge} 上的 condition 不可能按作者写的列正确判断：${cause}。`
            + '`conditionRefusal` 只会拿这个结果继续比较：有的运算符会把这条边变成生命周期死局，'
            + '有的会让前置门对每行都开；两种答案都不是请求写下的规则。',
          fix: dotted
            ? '跨记录的前置在契约里表达不出来：`condition` 只读同一条记录的列。'
              + '把它写成 `business-rules.ts` 的 `beforeTransition` 里的一次 '
              + "`throw new DomainRepositoryError('BAD_REQUEST', …)`，用这个文件自带的 "
              + '`relatedRecord(entity, reference, primaryField)` 按关系列取上游记录再判。'
              + '它同时认行 `id` 与 `primaryField`，不会让种子和表单写出的关系各走一套答案。'
              + '见 `references/derive-payload.md` 的「走不过去或拦不住人的边」。'
            : '把 `condition` 改成这张表真有的列加八个运算符之一（`in` / `not_in` 要数组 '
              + '`value`），或者整条去掉 —— 一条没有门的边好过一条谁都走不过去的边。'
              + '见 `references/derive-payload.md` 的「走不过去或拦不住人的边」。',
        });
      }
    }
  }
  return findings;
}

// 请求点名的页面地址，交付里答不出来 —— 评审打开就是 404。
//
// 请求里有一节专门定这件事,九份里九份都有这个标题:「页面与信息架构」。它有两种写法,而两种都
// 是明确的:要么写「本维度未由用户约束,由 Builder 自主设计」(那就随作者),要么逐条点名地址:
//
//     ## 7. 页面与信息架构
//     - /chart-of-account：科目表页面,显示账户列表,包含 debit 和 credit 列。
//     - /trial-balance-report：试算平衡表页面,显示各账户的 debit 和 credit 余额...
//
// 点名了就是硬要求。实测一份交付因此拿了 D0=0.1(乘数):「即使用交付 README 的 owner 账号绕行,
// /bills、/reminders、/calendar 三个黄金流程入口仍全部 404」;同一份的 D8.1 判词从另一头说了
// 同一件事:「只提供仪表盘、交易、预算设置和分类,完全没有账单、提醒或专属日历」。也就是说这不是
// 路由没接上,是请求点名的三个模块被整块丢了,而没有任何一层数过。
//
// 只读这一节,不扫全文。全文里的 `/` 字样还有别的来历 —— j40-fluxo 的 §8 写着「依赖
// /tasks/my-ip 接口获取IP」,那是外部依赖不是本产品的页面;`/login` 是评测入口,由
// `evalLandingContradictions` 管。少报,不多报。
//
// 「答得出来」按 forge 里那个唯一的解析器算(`contract-commands.mjs` 的 `viewRoutePaths`):
// 声明的 `route` / `path` 赢过默认,没声明的答在 `/<asciiSlug(id)>`。撞名时默认那个会被加后缀
// 顶开,这里不复刻那一步 —— 那只会让这道门少说一句,方向是对的。
const IA_HEADING =
  /^#{1,4}\s*\d*\.?\s*(页面与信息架构|信息架构|页面结构|页面清单|页面与导航|information\s+architecture|pages)\s*$/iu;
const ROUTE_IN_LINE = /(?:^|[\s`（(【「,、:：])(\/[a-z][a-z0-9\-_/]*)/giu;

function requestedRoutes(request) {
  const lines = String(request ?? '').split(/\r?\n/u);
  const routes = new Map();
  let inside = false;
  for (const line of lines) {
    if (/^#{1,4}\s/u.test(line)) {
      inside = IA_HEADING.test(line.trim());
      continue;
    }
    if (!inside) continue;
    for (const match of line.matchAll(ROUTE_IN_LINE)) {
      const route = match[1].replace(/\/+$/u, '') || '/';
      if (route === '/login' || route === '/') continue;
      if (!routes.has(route)) routes.set(route, line.trim());
    }
  }
  return routes;
}

export function requestedRoutesUnanswered(request, payload) {
  const requested = requestedRoutes(request);
  if (requested.size === 0) return [];
  const app = payload?.app ?? payload ?? {};
  const views = Array.isArray(app?.views) ? app.views : [];

  const answered = new Set();
  for (const view of views) {
    if (!view || typeof view !== 'object') continue;
    const declared = view.route ?? view.path;
    if (declared != null && String(declared).trim() !== '') {
      answered.add(String(declared).trim().replace(/\/+$/u, ''));
      continue;
    }
    const slug = asciiSlug(view.id);
    if (slug) answered.add(`/${slug}`);
  }

  const missing = [...requested.keys()].filter(route => !answered.has(route));
  if (missing.length === 0) return [];

  return [{
    severity: 'block',
    code: 'NOCODE_REQUESTED_ROUTE_UNANSWERED',
    missing,
    detail: `请求的「页面与信息架构」一节点名了 ${requested.size} 个地址，其中 `
      + `${missing.length} 个这份 payload 答不出来：${missing.join('、')}。`
      + `点名的原话是：${missing.slice(0, 3).map(route => `「${requested.get(route)}」`).join('；')}。`
      + '评审是照这一节逐个打开的,答不出来就是 404 —— 而 404 判的是 D0,D0 是乘数,'
      + '这一份其余所有得分都被乘掉。实测一份交付的判词:「/bills、/reminders、/calendar '
      + '三个黄金流程入口仍全部 404」,同一份的 D8.1 从另一头说了同一件事:'
      + '「完全没有账单、提醒或专属日历」—— 不是路由没接上,是这几个模块被整块丢了。',
    fix: '给点名的每个地址补一个 View,并在 View 上把地址写死：'
      + '`{ id: "bills", type: "EntityList", entity: "Bill", route: "/bills", label: "账单" }`。'
      + '不写 `route` 时它答在 `/<id 的 slug>`,和请求点名的地址往往差一个字。'
      + '这一节写着「未由用户约束,由 Builder 自主设计」的请求不受这道门管。'
      + '见 `references/derive-payload.md` 的「请求点名的地址，一个都不能 404」。',
  }];
}

// 请求的角色表说这个角色只看得到一部分，payload 却把整张表给了它。
//
// 判据两头都是**声明**，一头都不靠猜：
//   请求那头  角色表里那一列（「数据范围」一类）写着 `本商户` / `本门店` —— 不是散文里的一句话，
//             是一列，nightpos 那份请求还在概念表里专门给这一列下了定义。
//   payload 那头  这个角色对某个实体的 `read` 是**字面 `true`**，既没有 `scope`，也不是一条表达式。
//
// `NOCODE_OWNERSHIP_SCOPE_MISSING` 管不到这里：它的前置条件是 `ownershipSentences(request)` 非空，
// 而实测那份请求返回 **0 句** —— 分区口径根本不在散文里。于是「员工和商户管理员均取得跨商户 12
// 店数据，员工还能结账其他门店订单」一路绿灯:D0 判 0.1（乘数，其余分被乘掉九成），D5.1 判 0。
//
// 收窄写得出来，不是机制缺失：`recordPermissionExpressionMatches` 的右值白名单里有 `user.tenantId`
// （`record.tenantId` 会落到 `record._tenantId ?? record.tenantId`），`SCOPE_VALUES` 也收了
// `'tenant'`。所以这是作者少写了一句，不是运行时做不到。
//
// 角色靠**标签逐字相等**去认（表里写「服务员」，payload 的角色 `label` 也得是「服务员」）。认不上
// 就跳过 —— 宁可少报：这一列只有 PRD 形态的请求才有（实测 11 份里 1 份），少报的代价是回到今天
// 的状态，误报的代价是拦掉一份本来对的交付。
export function roleScopeWiderThanRequested(request, payload) {
  const declared = declaredRoleScopes(request);
  if (declared.size === 0) return [];
  const app = payload?.app ?? payload ?? {};
  const roleTable = app?.roles?.roles ?? app?.roles ?? {};
  if (!roleTable || typeof roleTable !== 'object') return [];

  const problems = [];
  for (const [role, definition] of Object.entries(roleTable)) {
    if (role === 'defaultRole' || !definition || typeof definition !== 'object') continue;
    const said = declared.get(typeof definition.label === 'string' ? definition.label : role)
      ?? declared.get(role);
    if (!said?.narrowed) continue;

    if (definition.access === '*') {
      problems.push({ role, said: said.cell, entities: ['*'] });
      continue;
    }
    const grants = definition.entities && typeof definition.entities === 'object'
      ? definition.entities
      : {};
    const wide = Object.entries(grants)
      .filter(([, policy]) => policy?.read === true && !SCOPE_VALUES.has(policy?.scope))
      .map(([entity]) => entity);
    if (wide.length > 0) problems.push({ role, said: said.cell, entities: wide });
  }
  if (problems.length === 0) return [];

  return [{
    severity: 'block',
    code: 'NOCODE_ROLE_SCOPE_WIDER_THAN_REQUESTED',
    problems,
    detail: problems.map(row => (row.entities[0] === '*'
      ? `请求的角色表写着 \`${row.role}\` 的数据范围是「${row.said}」，payload 给它 `
        + '`access: "*"` —— 那是整个产品的每一行。'
      : `请求的角色表写着 \`${row.role}\` 的数据范围是「${row.said}」，payload 给它的 `
        + `${row.entities.join('、')} 上 \`read\` 是字面 \`true\`：没有 \`scope\`，也不是一条`
        + `表达式，于是它读到的是**所有商户所有门店**的行。`)).join(' ')
      + ' 这一列不是散文里的一句话，是请求自己开的一列；`NOCODE_OWNERSHIP_SCOPE_MISSING` 读的是'
      + '散文跨度，对这种请求返回 0 句，所以那道门不会替你拦。',
    fix: '把这些 `read` 换成收窄：按门店/商户维度写 `read: "record.<dim> == user.tenantId"`'
      + '（运行时把 `record.tenantId` 读成 `record._tenantId ?? record.tenantId`），'
      + '或者角色声明了 `subject` 时用 `scope: "own"` / `scope: "tenant"`。'
      + '范围写着「全平台」那一档的角色不受这道门管。'
      + '见 `references/derive-payload.md` 的「角色表的数据范围那一列，是一条口径」。',
  }];
}


// 哪些 finding 拦住这一轮。
//
// 分级只有两档能拦：`block` 和 `error`。它们的差别是**说法**而不是**后果** —— `block` 说的是
// 「这份载荷缺声明」，`error` 说的是「这份载荷自相矛盾」，两者都不是可以权衡的产品决定，都得改。
//
// 抽成一处是因为它真的漂过：`payload-lint` 一直按 `block || error` 报 blocked，还逐字告诉作者
// 「它们每一条都会让 derive 或 scaffold 拒绝一次」；而 derive 那一侧只认 `block`。于是五道
// `error` 门在 lint 里是红的、在 derive 里是一行打印，作者照着 lint 的话以为自己被拦住了，
// 实际上 scaffold 已经拿着这份载荷往下跑了。漏出去的那五道里有两道正好是评测里 D0 判死的根：
//
//   `NOCODE_QUERY_DEFINITION_NESTED`   `definition` 被包两层 → `where` 读成 undefined →
//                                      那条查询匹配**所有行**。判词:「同页出现两套不一致结果」。
//   `NOCODE_REQUIRE_FIELDS_DERIVED`    `requireFields` 指着派生列 → 那条边永远走不过去。
//                                      它自己的注释写着「这是拒绝而不是警告」,但它是 `error`。
//
// 两侧都改成读这个函数，别再各写一遍。
export function refusesRun(finding) {
  return finding?.severity === 'block' || finding?.severity === 'error';
}


// 协议表的一行：… | `标识` | … | `/route` | …。标识与落点都带反引号，这是这张表的写法。
// 实测 11 份请求里 8 份带这张表，解析出来清一色是 `eval.role1@example.test` / `role2` /
// `role3`，没有一行杂质；剩下 3 份一行都不出。所以下面两道门都可以拿它当硬判据。
function protocolAccessTable(request) {
  const expected = new Map();
  for (const line of String(request ?? '').split(/\r?\n/u)) {
    if (!line.includes('|')) continue;
    const identifier = /`([^`\s|]+@[^`\s|]+)`/u.exec(line)?.[1];
    const route = /`(\/[A-Za-z0-9\-_/]*)`/u.exec(line)?.[1];
    if (identifier && route) expected.set(identifier, route);
  }
  return expected;
}

// 协议表点名的标识，登得进去吗。
//
// 评审是照这张表逐个登进去的。而 `domain-plan.mjs` 的 `evalAccess()` 是白名单投影：`accounts`
// 一行都不剩时，它编出一套**按角色命名**的默认账号加一个**随机口令**。也就是说载荷不写
// `evalAccess`、或者写成了别的标识，静态门全绿、verify / smoke / judge 也全绿（它们走 persona
// 头），而协议表上的每一个标识在登录页都是 401。
//
// 实测一份交付因此拿了 D0=0.1 —— D0 是乘数，这一份的其余得分被乘掉九成：「协议指定的唯一评测
// 账号无法登录；即使用交付 README 的 owner 账号绕行，/bills、/reminders、/calendar 三个黄金
// 流程入口仍全部 404」。后半句是覆盖缺口，前半句就是这里。
//
// 和 `NOCODE_EVAL_ACCESS_SHAPE` 不重叠：那道门管**写错形状**被逐键重建时丢掉，只在 `accounts`
// 非空时才看得见；这道门管**没写**和**写成协议没点的标识**。
export function evalAccountsUnreachable(request, payload) {
  const app = payload?.app ?? payload ?? {};
  const expected = protocolAccessTable(request);
  if (expected.size === 0) return [];
  const rows = Array.isArray(app?.evalAccess?.accounts) ? app.evalAccess.accounts : [];
  const declared = new Set(rows
    .map(row => (typeof row?.identifier === 'string' ? row.identifier.trim() : ''))
    .filter(Boolean));
  const missing = [...expected.keys()].filter(identifier => !declared.has(identifier));
  if (missing.length === 0) return [];
  return [{
    severity: 'block',
    code: 'NOCODE_EVAL_ACCOUNT_NOT_SEEDED',
    missing,
    detail: `交付协议点名了 ${expected.size} 个评测标识，其中 ${missing.length} 个 `
      + `\`evalAccess.accounts\` 没有声明：${missing.join('、')}。`
      + (declared.size === 0
        ? '载荷根本没写 `evalAccess`，编译器会编出一套按角色命名的默认账号加随机口令 —— '
          + '协议表上的每个标识在登录页都是 401。'
        : `已声明的是 ${[...declared].join('、')} —— 评审不会输入这些，他照协议表输入。`)
      + ' 登不进去时 D0 直接判死，而 D0 是乘数：这一份的其余所有得分都被乘掉。'
      + 'verify / smoke / judge 不会发现，它们走 persona 头进来，从不碰登录页。',
    fix: '把协议表上的每一个标识都写进 `evalAccess`：'
      + '`evalAccess: { passcode: "<shared>", accounts: [{ identifier: "eval.role1@example.test", '
      + 'role: "<role id>", subject?: { entity, id } }] }`。'
      + '角色比协议表少时也要每个都给，就近映射到最接近的角色 —— 评审照表输入，不看你有几个角色。'
      + '见 `references/derive-payload.md` 的「登得进来的只有两种人，两种都要自己声明」。',
  }];
}

export function evalLandingContradictions(request, payload) {
  const app = payload?.app ?? payload ?? {};
  const accounts = app?.evalAccess?.accounts ?? [];
  if (!Array.isArray(accounts) || accounts.length === 0) return [];
  const expected = protocolAccessTable(request);
  if (expected.size === 0) return [];

  const views = Array.isArray(app.views) ? app.views : [];
  const routeOf = view => {
    if (typeof view?.route === 'string' && view.route) return view.route;
    return view?.id ? `/${view.id}` : null;
  };
  const byId = new Map(views.map(view => [view?.id, view]).filter(([id]) => id));
  const declaredRoutes = new Set(views.map(routeOf).filter(Boolean));
  const landings = app.roleLandingViews ?? {};

  const problems = [];
  const unbuildable = [];
  for (const account of accounts) {
    const want = expected.get(account?.identifier);
    if (!want || !account?.role) continue;
    const landing = landings[account.role];
    // 没声明落点时走导航第一项，那一项由编译器挑；这道门只对**声明了**的情况说话，
    // 因为只有那时才有一句 payload 里的话与协议矛盾。
    if (typeof landing !== 'string' || !landing) continue;
    const actual = routeOf(byId.get(landing)) ?? `/${landing}`;
    if (actual === want) continue;
    (declaredRoutes.has(want) ? problems : unbuildable).push(
      `${account.identifier}（${account.role}）：协议写 ${want}，roleLandingViews 送到 ${actual}`);
  }
  const findings = [];
  if (problems.length > 0) {
    findings.push({
      severity: 'error',
      code: 'NOCODE_EVAL_LANDING_CONTRADICTS_PROTOCOL',
      detail: `${problems.length} 个评测账号的落点与请求末尾那张交付协议表逐字对不上。`
        + '评审照着那张表走：用这个标识登录，看落在哪。',
      problems: problems.slice(0, 8),
      ...(problems.length > 8 ? { andMore: problems.length - 8 } : {}),
      fix: '把这些角色的 `roleLandingViews` 指向协议要的那条路由所属的视图（它已经在这份 '
        + 'payload 的 `views` 里）。协议没点名的角色不受这条约束，可以继续留在原来的落点。'
        + '展开写法见 `references/derive-payload.md` 的「评测协议的落点压过 `roleLandingViews`」。',
      why: '实测一份会计台账：`roleLandingViews` 把会计人员送到分录列表、审批人送到审批看板，'
        + '两个都是这个产品自己更合适的首页，而协议逐字要求 `/dashboard`。产品没有坏，声明也'
        + '没有错 —— 这两句话只是从没被放在一起读过，而评审读的是协议那一句。',
    });
  }
  if (unbuildable.length > 0) {
    findings.push({
      severity: 'warn',
      code: 'NOCODE_EVAL_LANDING_ROUTE_ABSENT',
      detail: `${unbuildable.length} 个评测账号的协议落点在这份 payload 里没有对应视图。`,
      problems: unbuildable.slice(0, 8),
      fix: '要么加一个走那条 `route` 的视图，要么承认这条协议行交付不了并在交付说明里写清。'
        + '这里只报不拒：加哪个视图是产品决定。'
        + '展开写法见 `references/derive-payload.md` 的「评测协议的落点压过 `roleLandingViews`」。',
    });
  }
  return findings;
}

// 判据本体。`findings` 由外层传进来 —— 一条判据把自己搞崩时，外层要交出**崩溃之前
// 已经收集到的那些**，而不是一个空数组。
async function collectPrecheckFindings(findings, root, payloadText, {
  allowFieldLoss = false, allowUnstatedPolarity = false, allowAmbiguousPageSubject = false,
  allowUncoveredJourney = false, allowUnboundSubject = false, allowSingleLanguage = false, allowFlattenedJourney = false,
  allowForeignPlatform = false,
  allowHandEnteredAmounts = false, allowTrpcOnlyApi = false, allowUnwiredPayment = false,
} = {}) {
  const interaction = await interactionGap(root, payloadText);
  if (interaction) findings.push({ severity: 'warn', ...interaction });

  let payload = null;
  try {
    payload = JSON.parse(payloadText);
  } catch {
    return; // derive itself reports an unparseable payload, and better than this can.
  }
  // Asked before the request text is read, because this one does not need it — a payload
  // derived without a brief still has the same defect.
  const unreachable = await unreachableStateCommands(payload);
  if (unreachable.length > 0) {
    findings.push({
      severity: 'warn',
      code: 'NOCODE_COMMAND_STATE_UNREACHABLE',
      detail: `${unreachable.length} 条命令要把记录移到状态机到不了的状态。这不是预测，是 `
        + '`nocode verify` 的 `contract-defects` 门等下会逐字打出来的同一批句子——它读编译后的'
        + '契约，所以最早也要等 scaffold 跑完；判据本身只用到这份 payload 里已经有的三样东西。',
      problems: unreachable.slice(0, 8),
      ...(unreachable.length > 8 ? { andMore: unreachable.length - 8 } : {}),
      fix: '在这些 `status` 字段上补 `transitions`（`[{ from, to, label }]`），把命令走的每一步'
        + '都声明出来；或者把命令指向状态机已经能到的状态。 展开写法见 `references/derive-payload.md` 的「The shapes `derive` refuses, before you send it」。',
      doNot: '不要为了过这道门把 `actions` / `workflows` 整块删掉。删掉之后请求里那些 '
        + '`kind: "action-workflow"` 的要求就没有东西承接，`scaffold` 立刻换成 '
        + '`REQUIREMENT_INTERACTION_GAP` 拒绝——一次实测正是这么走的，两个缺口各付一轮 '
        + '`redomain`，而它们本来是同一份 payload 上的一处改动。',
      why: '实测一份行政管理 payload：四条 `run_workflow` 命令各带一步 `set_state`，而 '
        + '`Contract.status` 一条 `transitions` 都没声明。derive 在第 7 分钟收下它，verify 在第 '
        + '27 分钟才报出来，中间隔着一次 scaffold、一次 2367 行的 data 导入和两轮 fixtures；'
        + '答完这条又付了两轮 redomain。整趟 35m48s 里只有 40.2s 在命令里。',
    });
  }
  // 同一个模块里的另外两个 workflow 判据。分开报是因为它们是两句不同的话，
  // 但**同一轮**报完是这次接线的全部意义：修完一层才暴露下一层，就是一层一轮 redomain。
  findings.push(...await workflowDefects(payload));
  findings.push(...await visualSystemDefects(payload));
  // 能新建这条记录、却读不到必填那一格要选的东西——业务在这里整条断掉。
  //
  // 判据与两处排除写在 `lib/relation-readability.mjs`，连同它在 417 个包上的标定。这里只
  // 决定分档:`create` + `required` 是 block(这个角色建不出这条记录),其余是 warn(那一格是个
  // 禁用框,记录还是建得出来)。
  const unreadable = unreadableRelationTargets(rolesFromPayload(payload));
  if (unreadable.length > 0) {
    const blocked = blockingRows(unreadable);
    const byRole = new Map();
    for (const row of blocked) byRole.set(row.role, (byRole.get(row.role) ?? 0) + 1);
    findings.push({
      severity: blocked.length > 0 ? 'block' : 'warn',
      code: 'NOCODE_RELATION_TARGET_UNREADABLE',
      ...(blocked.length > 0 ? {
        headline: `${[...byRole.keys()].join(' / ')} 建不出 `
          + `${[...new Set(blocked.map(row => row.entityLabel))].join(' / ')}：`
          + '这些实体上的必填关系字段，指向的实体这个角色**读不到**，'
          + '所以表单里那一格是个空的禁用框，选不了，提交上去被服务端拒。',
      } : {}),
      detail: `${unreadable.length} 个关系字段的目标实体，对一个能写这条记录的角色不可读`
        + `${blocked.length > 0 ? `，其中 ${blocked.length} 个是**必填**且该角色能新建 —— `
          + '那条业务这个角色走不通' : ''}。`
        + '`useRelationOptions` 在发请求之前先问 `permissions[target].canRead`，读不到的目标'
        + '根本不问服务端，`EntityForm` 把那一格画成禁用输入框，而 `missingRequiredChoices` '
        + '故意放行——按不动的控件不该把整张表单锁死。于是提交发生、服务端拒、静态门全绿。',
      // 全量、按角色分组、一格一行。原来 `slice(0, 10)` 加 `andMore`：实测（2026-09-07，
      // Masader）15 格只显示 10 格，visitor 那一格正好在被截掉的 5 格里，作者修完 10 格再跑
      // 一轮才看见它。一格一行比一格一个对象省 token，也比截断省一轮。
      cellsByRole: Object.fromEntries([...new Set(unreadable.map(row => row.role))].map(role => [
        role,
        unreadable.filter(row => row.role === role).map(row =>
          `${row.entity}.${row.field} → ${row.target}`
          + `${row.required ? ' (required' : ' (optional'}, ${row.verb}; `
          + `target grant ${row.grant})`),
      ])),
      fix: '三条路，按这条关系在业务上到底是什么来选：'
        + '(1) 给这个角色补上目标实体的读授权 —— 全表是 `{ read: true }`，只该看自己那一片就写'
        + '行级表达式 `{ read: "record.<field> == user.tenantId" }`，**行级表达式一样能选**，'
        + '判据只把 `false` 和缺席算作选不出来；'
        + '(2) 这一列本来就该由系统填而不是由人选 —— 指向登录身份自己那张表时给角色写 '
        + '`subject: { entity: "<目标实体>" }`（服务端写这一列，表单连控件都不画），'
        + '或者写一条 `assignment` 规则把它填上；'
        + '(3) 这个角色本来就不该新建这条记录 —— 把它在这个实体上的 `create` 收掉。'
        + ' 展开写法见 `references/derive-payload.md` 的「一个角色能新建的记录，它必填的每一格都要选得出来」。',
      doNot: '不要把这个字段的 `required` 去掉了事。必填是产品的意思，去掉之后建出来的是一条'
        + '关系为空的记录，列表里那一列印一个横杠，问题从「建不出来」变成「建出来是坏的」。',
      why: '一份智慧医养产物的验收把它记成唯一的 D0 Major：「`clinical_staff` 无权读取 '
        + '`Staff` 和 `ServicePackage`，导致评估、服务计划、医嘱、查房、病历等 5 个必填关系'
        + '字段无法选择」—— 五个模块，一个角色，一条读授权。'
        + '这道判据只问「读不读得到」。「读得到但候选集里只有本人」是另一件事，归 '
        + '`assignment-reachability` —— 那要数实际播下的行，这里量不到。',
    });
  }
  // 能建宿主、建不了它的必填子行 —— 判据与理由在 `lib/child-create-grants.mjs`。
  const childless = hostChildrenUngranted(rolesFromPayload(payload));
  if (childless.length > 0) {
    findings.push({
      severity: 'warn',
      code: 'NOCODE_CHILD_CREATE_UNGRANTED',
      detail: `${childless.length} 格:角色能新建宿主记录,却不能新建由必填关系挂在它下面的子记录。`
        + '宿主的详情页照样画子记录区,这个角色点「新增」填完提交,服务端答 403 '
        + '`Role is not allowed to create <子实体>`。一张只有表头、填不进明细的记录不是业务上的记录。',
      cellsByRole: Object.fromEntries([...new Set(childless.map(row => row.role))].map(role => [
        role,
        childless.filter(row => row.role === role).map(row =>
          `${row.host}(${row.hostLabel}).create 有,${row.child}(${row.childLabel}).create 无 —— 经 ${row.child}.${row.via}`),
      ])),
      fix: '两条路,按业务选:(1) 给这个角色补上子实体的 `create`(通常连 `update`/`delete` 一起,'
        + '作用域与宿主一致 —— 宿主是 `scope: "own"` 子实体也写 `scope: "own"`,子行会沿必填关系'
        + '继承宿主的归属与租户);(2) 这个角色真的只开表头、明细由别人补 —— 那就在交付说明里写明,'
        + '并把宿主详情页的子记录区对它只读。'
        + ' 展开写法见 `references/derive-payload.md` 的「一个角色能新建的宿主记录，它的明细谁来建」。',
      doNot: '不要为了让它闭嘴而把子实体上的必填关系改成可选:那会让子行脱离宿主,作用域继承也一起断掉。',
      why: '外部评审(2026-09-09,经销商销售台)把它记成 D0 blocker:「Personel 保存销售单后点击新增'
        + '商品……提交返回 403 Role is not allowed to create SaleItem」。同一份契约在这里一条警告都没有:'
        + '每道判据只看一个实体,没有一道问「这个角色建出来的记录,它的子行谁来建」。',
    });
  }
  // 关系列叫 `tenant` / `tenantId`。这个名字是运行时的作用域列:`resolveCreateAuthority` 把
  // 演员的租户盖进去,而演员的租户(`demo-tenant-…`、`probe-tenant`)在关系目标那张表里没有
  // 一行 —— 每一次 create 都答 `<字段>: reference is unavailable`。`derive` 一直把它报成
  // MUST_READ 警告;实测(2026-09-07,Masader 多租户捐赠 CRM)作者读到了、照旧往下走,第一次
  // verify 就红在 product-tests 的这句话上,改名花了一次 redomain,外加整份已复核的种子重写。
  // 决定得在载荷还是一份文件时做,所以在这里挡住。
  const tenantNamed = tenantNamedRelationFields(payload);
  if (tenantNamed.length > 0) {
    findings.push({
      severity: 'block',
      code: 'NOCODE_TENANT_NAMED_RELATION',
      headline: `${tenantNamed.length} 个关系字段叫 \`tenant\` / \`tenantId\`（${tenantNamed.join('、')}），`
        + '这个名字是运行时的作用域列，服务端会在每次新建时把演员的租户写进去，而那个值在目标实体里没有对应的行。',
      detail: '`resolveCreateAuthority` / `applyCreateAuthorityFields` 把 `actor.tenantId`（演示身份是 '
        + '`demo-tenant-…`，生成的测试是 `probe-tenant`）盖进名为 `tenant` / `tenantId` 的列；'
        + '列是 relation 时这就是一个指向不存在行的引用，写入答 `reference is unavailable`。'
        + '`verify` 的 `product-tests` 门第一次跑就红，`smoke` 的每一条新建流程也红，而静态门全绿。',
      fields: tenantNamed,
      fix: '把关系列改名成它指向的业务对象（`charity`、`company`、`merchant`、`account`）。'
        + '要按租户隔离行的话，作用域维度另起一列：**普通 `text` 列，名字叫 `tenant`**，不必填、'
        + '没有 options；授权写 `record.tenant == user.tenantId`；播种器会给它两个不同的值，'
        + '`fixtures --review` 里可以把它改成与关系同名。'
        + '展开写法见 `references/derive-payload.md` 的「The scope column is a plain `text` column, never a relation」。',
      doNot: '不要保留这个名字然后指望 `derive` 的 WARNING 只是警告 —— 它警告的正是这条会红的路径。',
      why: '一份多租户捐赠平台把 9 个实体的 `tenant` 都写成 relation：verify 报 '
        + '`tenant: reference is unavailable`，改名一次 redomain（13s）加上重新审校 85 条种子值。',
    });
  }
  // 拿一个不是作用域列的字段去比 `user.tenantId`。演员那一侧是 `demo-tenant-…` 哈希（persona
  // 由 `personaTenantPlan` 绑定，真登录没有租户），只有名叫 `tenant` / `tenantId` 的列、或角色
  // `subject.tenantField` 点名的列，运行时才拿盖章 `_tenantId` 去对；别的字段是字面比较，恒假。
  // 实测（2026-09-07，Masader）：`Tenant: { read: "record.name == user.tenantId" }` 让
  // charityAdmin 一行 Tenant 都读不到，表单里关系选择框为空、生成测试红在
  // `charity: reference is unavailable`，一次 redomain。derive 文档里「行级表达式一样能选」
  // 说的是能选，没说哪些字段能比，所以在这里挡。
  const nonScopeTenantClauses = tenantExpressionsOnNonScopeFields(payload);
  if (nonScopeTenantClauses.length > 0) {
    findings.push({
      severity: 'block',
      code: 'NOCODE_TENANT_EXPRESSION_ON_NON_SCOPE_FIELD',
      headline: `${nonScopeTenantClauses.length} 条授权拿不是作用域列的字段去比 \`user.tenantId\`（`
        + `${nonScopeTenantClauses.slice(0, 4).map(row => `${row.role}: ${row.entity}.${row.field}`).join('、')}`
        + `${nonScopeTenantClauses.length > 4 ? '…' : ''}），这个比较对每一行都为假。`,
      detail: '`user.tenantId` 是租户身份哈希，只与名叫 `tenant` / `tenantId` 的列（或角色 `subject.tenantField` '
        + '点名的列）比较时才会同时对盖章 `_tenantId`；其他字段做的是字面比较，名字、编号、关系 id 都不可能等于它。'
        + '结果是这个角色对该实体读到 0 行，静态门全绿，表单里指向它的关系选择框为空。',
      clauses: nonScopeTenantClauses,
      fix: '要按租户收窄，把作用域列命名为 `tenant`（text，不必填）并写 `record.tenant == user.tenantId`；'
        + '目标实体本身就是租户表（Tenant / Company / Branch）时，租户角色对它写 `{ read: true }`——'
        + '它需要读到这张表才能在表单里选自己；真要按行收窄租户表，声明 `subject: { entity, tenantField }`。'
        + '载荷是 `prd-payload` 编出来的话，别手写这条表达式：PRD 在实体下写了 `- 租户范围：` 行、'
        + '或 `组织ID` 一类列的定义栏写着「数据租户」，重编一次就会带出 `tenant` 列和 `scope: "tenant"`；'
        + '§4 数据范围写「全组织 / 跨门店」的角色不会被收窄。'
        + '展开写法见 `references/derive-payload.md` 的「The scope column is a plain `text` column, never a relation」。',
      doNot: '不要为了让它匹配而把租户名写进作用域列再拿别的字段比——运行时比的是哈希，不是名字。',
    });
  }
  const renamedQueries = renamedQueryReferences(payload);
  if (renamedQueries.length > 0) {
    findings.push({
      severity: 'block',
      code: 'NOCODE_QUERY_ID_RENAMED_REFERENCE',
      detail: `${renamedQueries.length} 个查询的 id 编译时会被改名,而引用它的那一处**解析不到**`
        + '改名后的 id。视图那一侧下一层会答 '
        + '`DERIVE_INVALID: view … reads query "…", which this payload does not declare`;'
        + '度量那一侧不报错 —— `projectContract` 把整个 `query` 键丢掉,瓦片改数全表,'
        + '标签还是作者写的那一句。',
      queries: renamedQueries.slice(0, 8),
      ...(renamedQueries.length > 8 ? { andMore: renamedQueries.length - 8 } : {}),
      why: '视图 id 被改名时导航是跟着走的(`defaults.viewIds` 还会报出来),查询这一侧'
        + '没有对称处理。作者手上的 payload 看起来完全自洽,代价是一次往返 —— 度量那一侧'
        + '连往返都没有,直接印一个错数字。'
        + '(只报解析不到的那些:`assertQueryReferences` 对视图的引用**补一次 `asciiSlug`**,'
        + '所以 `open_tickets` 引 `open_tickets` 是能跑通的写法,实跑下游确认过,不再报它。)',
      fix: '把这些 `queries[].id` 写成 kebab-case ascii(`unanalysed-ideas`),'
        + '并同步 `views[].query` 与 `metrics[].query` 里的引用。中文属于 `label` —— '
        + '瓦片印在数字下面的口径读的就是它。'
        + ' 展开写法见 `references/derive-payload.md` 的「A Dashboard\'s figures are declared, or they are guessed」。',
    });
  }
  const inertValues = actionValuesNothingExecutes(payload);
  if (inertValues.length > 0) {
    findings.push({
      severity: 'block',
      code: 'NOCODE_ACTION_VALUES_NOT_EXECUTED',
      detail: `${inertValues.length} 条 \`actions[]\` 在动作本身上写了 \`values\`。动作级的 \`values\` 没有执行者:`
        + '投影不带它,\`runAction\` 对 \`update_record\` / \`create_record\` 类型的动作只开表单,按下去返回 200、'
        + '记录一个字段都不变 —— 又一个静默 200。\`"$record.stock + 1"\` 这类赋值只在 **workflow 的 update_record 步骤**里执行。',
      actions: inertValues.slice(0, 8),
      fix: '把动作改成 \`{ "type": "run_workflow", "workflowId": "wf-restock" }\`,值写进 \`workflows[].steps[]\` 的 '
        + '\`{ "type": "update_record", "values": { "stock": "$record.stock + 1" } }\`。'
        + ' 展开写法见 `references/derive-payload.md` 的「The shapes `derive` refuses, before you send it」。',
      why: '实测一份商店 payload:\`{ type: "update_record", values: { stock: "$record.stock + 1" } }\` 编译通过、'
        + '服务端给每行盖了 \`_actions\`、按钮画出来、按下去 200,库存 12 还是 12;改成工作流一步后 12 → 13。',
    });
  }
  const narrowed = subjectReadsNarrowed(payload);
  if (narrowed.length > 0) {
    findings.push({
      severity: 'warn',
      code: 'NOCODE_SUBJECT_READ_NARROWED',
      detail: `${narrowed.length} 个格子的 \`true\` 会被编译器改写成「只看自己」:`
        + narrowed.map(row => ` ${row.role} 在 ${row.entity} 上的 ${row.verbs.join('/')} → \`${row.becomes}\``).join(';')
        + '。角色声明了 `subject`,带关系指向主体实体的表就按本人收窄 —— 对订单/预约是对的,对一个所有人都该看到的'
        + '公开列表(市场、目录、公告)是错的:每个人只看到自己的行,列表空了,静态门全绿。',
      rows: narrowed,
      fix: '本人记录:什么都不用改。公开列表:给该角色的 `subject` 加 `"bindRelations": false`,然后把要收窄的表自己写成'
        + ' `read: "record.<字段> == user.subjectId"`(或 `read: true, scope: "own"`),公开的表保留 `read: true`。 展开写法见 `references/derive-payload.md` 的「First: is the payload already written?」。',
    });
  }
  const selfRead = subjectSelfReadsUnscoped(payload);
  if (selfRead.length > 0) {
    findings.push({
      severity: 'warn',
      code: 'NOCODE_SUBJECT_SELF_READ_UNSCOPED',
      detail: `${selfRead.length} 个角色**是** \`${selfRead[0].entity}\` 里的一行，却拿着整张表的 `
        + `\`read: true\`：${selfRead.map(row => `${row.role} 在 ${row.entity} 上的 ${row.verbs.join('/')}`).join('；')}。`
        + '这是编译器唯一**不**替你收窄的一格 —— 没声明这张表时它补的是 '
        + '`read: "record.id == user.subjectId"`（只读自己那一行），而声明了就原样保留，'
        + '因为「公开目录」是个正当的决定，平台不替作者推翻它。'
        + (selfRead[0].exposes.length > 0
          ? `于是每个 ${selfRead[0].role} 都读得到所有人的：${selfRead[0].exposes.join('、')}。`
          : ''),
      rows: selfRead,
      why: '两种意思写出来一模一样，而中间差着一整张表的私人数据。实测一份 AI SaaS 交付：'
        + '`guest` 与 `member` 的 `subject` 都是 `User`，两个角色都写着 `User: { read: true }`，'
        + '于是一个游客打开 `/users` 读到全部 10 个人的邮箱与积分余额。三道门全绿 —— 契约自洽、'
        + '`smoke` 按契约验权也是对的、`judge --business` 同理，没有一处会说「你可能不是这个意思」。',
      fix: '只读自己那一行：把这一格写成 `"read": "record.id == user.subjectId"`'
        + '（`update` / `delete` 同理），运行时两个引用都认（行 id 与播种写的标识串）。'
        + '确实是公开通讯录：保留 `read: true`，这条告警就是它的记录。'
        + '整个角色都不按本人收窄：给 `subject` 加 `"bindRelations": false`。'
        + ' 展开写法见 `references/derive-payload.md` 的「角色**是**这张表里的一行时，它自己那一格不会被替你收窄」。',
    });
  }
  const viaHost = subjectReadsUnnarrowedViaHost(payload);
  if (viaHost.length > 0) {
    findings.push({
      severity: 'warn',
      code: 'NOCODE_SUBJECT_READ_UNNARROWED_VIA_HOST',
      detail: `${viaHost.length} 张表挂在主体实体的**两跳之外**，收窄不到，`
        + `\`read: true\` 会原样留下整表可读：`
        + viaHost.map(row => `${row.role} 读 ${row.entity}（${row.entity}`
          + row.path.map(step => ` -${step.via}→ ${step.host}`).join('') + '）').join('；')
        + '。`NOCODE_SUBJECT_READ_NARROWED` 说的是编译器**会**替你收窄的格子，这一条正相反 —— '
        + '编译器在这些格子上一言不发：它只改写直接指向主体实体的关系列，隔着一层宿主就够不着了。',
      rows: viaHost,
      why: '实测一份私教 SaaS 交付，外部评审记成 D0 blocker `core.client-plan-scope-and-isolation`：'
        + '客户打开 `/routines` 与 `/nutrition-plans` 是「无权访问」，打开 `/routine-items` 读到 12 条'
        + '并列出另外三位客户的计划明细 —— 宿主那层关得死死的，而计划的内容全在明细里。'
        + '运行时没有一道门会补救：`repository.ts` 的 `allowed()` 第一句 `value === true` 就短路了，'
        + '专门用来堵裸 `true` 的 `scopeConflict` 只在角色声明了 `tenantField` 时才立得起来，'
        + '而 `hostRowsReadable` 是「能读宿主就能读子行」的**放宽**，方向相反。'
        + '静态门也全绿：契约自洽，按契约验权的 `smoke` 与 `judge --business` 同理。',
      fix: '两条路，都实测过。**跟着宿主走**：在这一格加 `"parentScope": "<指向宿主的关系列>"`，'
        + '运行时每次读子行都先问一遍宿主行读不读得到（`repository.ts` 的 `parentScopeAllowed`，'
        + '在 `value === true` 短路之**前**执行）—— 前提是宿主那一格本身给了读，'
        + '否则明细跟着一起全黑；评审那份载荷缺的正是这后半句（`/routines` 是「无权访问」）。'
        + '**或者让编译器够得着**：给这张表加一列直接指向主体实体的关系，标成 '
        + '`"required": true, "assignedOnCreate": true`（表单不问，创建时盖上），'
        + '这一格就会被改写成 `record.<新列> == user.subjectId`。'
        + '确实是所有人都该看到的公开台账（广场、目录、排行榜）：保留 `read: true`，这条告警就是它的记录。'
        + '整个角色都不按本人收窄：给 `subject` 加 `"bindRelations": false`。'
        + ' 展开写法见 `references/derive-payload.md` 的'
        + '「A subject role\'s row scope reaches one hop, and detail tables usually sit two」。',
    });
  }
  const misplacedDefault = misplacedDefaultRole(payload);
  if (misplacedDefault) {
    findings.push({
      severity: 'block',
      code: 'NOCODE_DEFAULT_ROLE_MISPLACED',
      detail: `顶层 \`defaultRole: "${misplacedDefault.declared}"\` 不在编译器读的位置:\`roles\` 写成了按 id 的映射(形状 b),`
        + '而 \`defaultRole\` 只在包装形 \`{ defaultRole, roles }\` 里被读到。顶层那一个被静默丢掉,'
        + `默认角色落成第一个声明的角色(\`${misplacedDefault.fallsBackTo}\`) —— 一份把顾客写成默认角色的商店,`
        + '匿名访客和 toc 首页都以管理员身份渲染,每道静态门全绿。',
      fix: `写成 \`"roles": { "defaultRole": "${misplacedDefault.declared}", "roles": { … } }\`,去掉顶层的 \`defaultRole\`。`
        + ' 展开写法见 `references/derive-payload.md` 的「The shapes `derive` refuses, before you send it」。',
      why: '实测一份 pt-PT 商店 payload:顶层 defaultRole=customer 被丢,编译出 defaultRole=admin;管理员登录后落在'
        + ' toc 首页而不是协议要求的 /dashboard,顾客反而被重定向 —— 三轮探针才定位到这一个键。',
    });
  }
  const unreadableWhere = unreadableWhereClauses(payload);
  if (unreadableWhere.length > 0) {
    findings.push({
      severity: 'block',
      code: 'NOCODE_WHERE_CLAUSE_UNREADABLE',
      detail: `${unreadableWhere.length} 条 \`where\` 写成了运行时读不懂的形状。\`queries[].where\` 是一句表达式字符串,`
        + '一个对象会被逐字存进契约、求值恒为 false —— 那张列表、那块地图、那个指标从此**永远为空**;'
        + '\`rollup.where\` 是 \`{ field, equals | in | notIn | gt | gte | lt | lte }\`,少了 \`field\` 整条子句被当作没写,'
        + '合计静默退回「每一行都算」。两种都编译得过、每道静态门都绿,只有页面上的 0 说话。',
      clauses: unreadableWhere.slice(0, 8),
      ...(unreadableWhere.length > 8 ? { andMore: unreadableWhere.length - 8 } : {}),
      fix: '查询写 \`"where": "record.status == \\"published\\""\`(\`&&\` / \`||\` / \`!=\` 都认);'
        + 'rollup 写 \`"where": { "field": "status", "equals": "published" }\`。'
        + ' 展开写法见 `references/derive-payload.md` 的「`queries` 是平的，不要自己写 `definition`」。',
      why: '实测一份洪水观测 payload:\`where: { status: "published" }\` 被 derive 收下、scaffold 通过、'
        + 'verify 全绿,预览里地图与列表各印 0 条,两个角色都一样;顺手把两条 rollup 也写成同一个形状,'
        + '合计静默变成全表计数。三处同源,一轮 redomain。',
    });
  }
  findings.push(...autonumberFormatShapes(payload));
  findings.push(...unsatisfiableRequireFields(payload));
  findings.push(...nestedQueryDefinitions(payload));
  const inertDerived = inertDerivedDeclarations(payload);
  if (inertDerived.length > 0) {
    findings.push({
      severity: 'block',
      code: 'NOCODE_DERIVED_OBJECT_UNREAD',
      detail: `${inertDerived.length} 个字段把派生写成 \`derived: { type: … }\` 这个对象,`
        + '而编译器读的是字段上的字符串 `formula`、对象 `rollup`、或布尔 `derived: true` —— '
        + '一个对象三样都不是。那一列会编译成普通的可空列,播种器往里写一个造出来的数,'
        + '页面照着印,而每一道静态门都是绿的。',
      fields: inertDerived.slice(0, 8),
      ...(inertDerived.length > 8 ? { andMore: inertDerived.length - 8 } : {}),
      why: '实测一份五金店 POS:`iva` 声明 `subtotal * 0.16`,`subtotal` 是 1200,'
        + '页面上的 IVA 印的是 **2830**。那道题的验收场景第 9 条逐字写着'
        + '「主页产品列表的 16% 税额计算正确」。`derived` 那个对象在 '
        + '`final-app-definition.json` 里看得见,在 `domain-plan.json` 里没有。',
      fix: '把每一条按上面 `rewrite` 里的形状改成字段自己的键:算式写 '
        + '`"formula": "subtotal * 0.16"`,跨行汇总写 '
        + '`"rollup": { "entity": "<子实体>", "via": "<关系字段>", "aggregate": "sum", "field": "<列>" }`。'
        + '「这一列由服务端写、表单不收」是第三件事,那个才是 `"derived": true`。'
        + ' 展开写法见 `references/derive-payload.md` 的「A field the product computes is `derived`, not an input」。',
    });
  }
  const halfTranslated = untranslatedSlots(payload);
  if (halfTranslated.length > 0) {
    findings.push({
      severity: 'warn',
      code: 'NOCODE_TRANSLATION_SLOTS_INCOMPLETE',
      detail: `声明了 \`translations\`,但每份译表都缺几格 —— 切过去的读者会同屏看到两种文字。`
        + '`contract-translation.ts` 读十一个槽位,而 `derive` 的多语言拒绝信只列了四个,'
        + '`payload derive` 一个都没列:照着文档写出来的译表必然是半份。',
      locales: halfTranslated,
      fix: '在每个语言的译表里补上这些键,与已经写好的 `entities` / `views` / `navigation` 并列:'
        + '`{ name, subtitle, entities: { <E>: { label, fields, optionLabels: { <field>: { <value>: 标签 } } } }, '
        + 'views: { <viewId>: 标题 }, navigation: { <viewId>: 条目 }, navigationGroups: { <分组名>: 分组 }, '
        + 'metrics: { <瓦片 label>: 标签 }, roles: { <roleId>: 角色名 }, actions: { <actionId>: 按钮 }, '
        + 'transitions: { <边的 label>: 按钮 }, charts: { <图表 id>: 标题 }, reports: { <reportId>: { label, columns } } }`。'
        + '`metrics` 与 `transitions` 用的是**原文标签**作键,不是 id —— 渲染器就是这么查的。'
        + '展开写法见 `references/derive-payload.md` 的「一份译表是十一格，不是文档里列出的那四格」。',
      note: '状态值本身不翻:它是服务端存的字符串,换语言不该改数据。要让读者看到译文,'
        + '用实体下的 `optionLabels`,那一层只换显示。',
    });
  }
  const stamped = assignmentStampsRelation(payload);
  if (stamped.length > 0) {
    const unbound = stamped.filter(problem => !problem.boundBySubject);
    findings.push({
      severity: unbound.length > 0 ? 'block' : 'warn',
      code: 'NOCODE_ASSIGNMENT_STAMPS_RELATION',
      detail: `${stamped.length} 条 assignment 规则把 \`$user.id\` 写进一个 relation 列。`
        + '服务端 create 时先由 `applyCreatePolicyValues` 填上这个值，再由 '
        + '`relationWriteProblem` 要求它能解析成目标实体的一条真记录——一个登录身份的 id '
        + '不是，于是每次新建都答 `<field>: reference is unavailable`，400，一行都写不进去。',
      rules: stamped.slice(0, 8),
      ...(stamped.length > 8 ? { andMore: stamped.length - 8 } : {}),
      why: '这条缺陷只有 scaffold 生成的 `domain.behaviour.test.ts` 会说话，而它是 `verify` '
        + '的最后一道门：实测里先付了 scaffold、fixtures 和一整轮人工种子评审，才看见'
        + '「create 一条都写不进去」。derive 这一刻同样的三样东西就在 payload 上。',
      ...(unbound.length === 0 ? {
        note: '目标实体已被某个角色声明为 `subject`，所以这里降为 warn：那种产品里 '
          + '`actor.id` 确实是那张表的一行。仍然要确认每个能创建的角色都绑定了 subject，'
          + '没绑定的那个角色一次也创建不成。',
      } : {}),
      fix: '把这条规则删掉，让作者在表单里选那个人（关系列本来就画选择器）；'
        + '或者把它改成盖在一个**非关系**列上（`ownerId` 这类平铺字段，`assignment` 的例子'
        + '写的就是它）；或者给这个角色声明 `subject: { entity: "<目标实体>", roleField: … }`'
        + '——登录身份本身就是那张表的一行时，`actor.id` 才解析得到。'
        + '展开写法见 `references/derive-payload.md` 的「`assignment` 盖不到关系列上」。',
    });
  }
  const charts = inertCharts(payload);
  if (charts.length > 0) {
    findings.push({
      severity: 'warn',
      code: 'NOCODE_CHARTS_NOT_DRAWN',
      detail: `${charts.length} View(s) declare \`charts\` that nothing will draw. A chart is `
        + 'rendered by a View that *is* a chart: `{"type": "Chart", "entity": …, "charts": '
        + '[{"xField": …, "yField": …, "aggregate": "sum"|"average"|"count"}]}` — one panel '
        + 'per entry, so several on one Chart View is fine. On any other View the block '
        + 'reaches the contract and no page reads it.',
      views: charts.slice(0, 8),
      fix: 'Declare each chart as its own `Chart` View beside the dashboard. A trend over an '
        + "entity's own timeline and a share of a grand total are already drawn without any "
        + 'declaration — see `TrendCard` and `CompositionCard` — so this is for the readings '
        + 'those two do not cover. 展开写法见 `references/derive-payload.md` 的「A Dashboard\'s figures are declared, or they are guessed」。',
    });
  }
  const photographedConfiguration = configurationPhotographs(payload);
  if (photographedConfiguration.length > 0) {
    findings.push({
      severity: 'warn',
      code: 'NOCODE_CONFIGURATION_PHOTOGRAPH',
      detail: `${photographedConfiguration.length} entit(ies) look like system configuration `
        + 'and declare an `image` field. A configuration row is not a thing anybody looks at, '
        + 'so there is no photograph of it to seed — and a declared image field draws a slot '
        + 'on the page whether or not one is found.',
      entities: photographedConfiguration.slice(0, 8),
      ...(photographedConfiguration.length > 8
        ? { andMore: photographedConfiguration.length - 8 } : {}),
      why: 'Reported off a delivered 宴会 console as 「有图还给错了」. The seed generator\'s '
        + 'photo ladder asks the entity first and the *product* second, so 「微信支付通道」 — '
        + 'which matches nothing on its own — took the product tier of 「宴策通酒店餐饮与宴会一体'
        + '化运营系统」, matched 餐饮, and was handed the same photograph id its 菜品 records '
        + 'were using: a payment channel illustrated with a salad bowl. That specific failure '
        + 'is now closed (a configuration entity resolves to the neutral texture and can never '
        + 'reach the product tier), but a texture is still a picture of nothing standing in a '
        + 'slot the contract asked for.',
      fix: 'Drop the `image` field from these entities, or type it `text` if the value is an '
        + 'identifier rather than a picture — `prd-payload` already does exactly that for an '
        + 'entity a PRD marks `settings-aggregate`. Keep it only if these records really do '
        + 'carry a photograph somebody uploads, in which case seed it through '
        + '`nocode fixtures <root> --review`, where a person chooses the image. 展开写法见 `references/derive-payload.md` 的「图片完整显示」。',
      note: 'A warning, never a refusal, and calibrated: over the 416-pack corpus this rule '
        + 'names 0 of the 202 entities that declare an image field, and an early draft naming '
        + '模板 / 策略 / channel took the picture away from 视频模板·预览图 and 渠道预览·预览图, '
        + 'which are previews somebody is meant to look at.',
    });
  }

  const flatNavigation = ungroupedNavigation(payload);
  if (flatNavigation) {
    findings.push({
      severity: 'warn',
      code: 'NOCODE_NAVIGATION_UNGROUPED',
      detail: `${flatNavigation.destinations} navigation destination(s) and not one carries a `
        + '`group`, so they render as one flat run. `navigation-shape.mjs` names three things a '
        + 'navigation past twelve owes its reader — a search input, a coverage count, grouped '
        + 'destinations. The renderer ships the first two unasked; the third only the payload '
        + 'can state.',
      counts: flatNavigation,
      why: 'An acceptance review of a delivered console scored it 「30 项导航是功能清单，不是工作'
        + '模型」, with 13 of the entries below the fold on desktop. `ViewNav` draws headings the '
        + 'moment entries carry a group and clusters nothing on its own — grouping entity names '
        + 'by guess would be structure that is not in the contract.',
      fix: 'Add `"group": "<heading>"` to the `navigation` entries and derive again, grouping by '
        + 'the reader\'s task rather than by entity (总览与告警 / 长者与入住 / 健康与照护 / '
        + '财务与仓库 / 系统管理). Entries left without one keep their place in declared order, '
        + 'so a partial grouping is a valid answer. A payload `prd-payload` compiled takes its groups '
        + 'from the document — a `- 导航：分组 > 页面` line, §3\'s `CAP-X · 标签` capability rows, or '
        + 'a module row\'s 「X下的独立叶子能力」 — so for one of those, state the tree in the PRD and '
        + 'compile again rather than editing hundreds of entries by hand; its '
        + '`report.surfaces.navigation.sources` names which statement it found. '
        + '展开写法见 `references/derive-payload.md` 的「First: is the payload already written?」。',
      note: 'Threshold is the renderer\'s own `LARGE_NAVIGATION = 12`. Calibrated over the 416 '
        + 'shipped packs: 4 declare a navigation that large at all, so this is quiet on the '
        + 'corpus and speaks on the shape `derive` produces — a view per capability.',
    });
  }

  // Asked here because it is answerable here, and answering it later costs a rebuild:
  // `fixtures --apply` reports these as 「value is the unresolved placeholder, and renders
  // verbatim」, three stages and one scaffold after the payload that decided them.
  const placeholders = placeholderFields(payload);
  if (placeholders.length > 0) {
    findings.push({
      severity: 'warn',
      code: 'NOCODE_SEED_PLACEHOLDER_FIELDS',
      detail: `${placeholders.length} required field(s) will hold 「待补充」 on every seeded `
        + 'record. The seed vocabulary has no key for these names, and a required field cannot '
        + 'be left absent the way an optional one is — the plan validator refuses a record that '
        + 'omits it — so the generator writes its unresolved marker, and the marker renders: in '
        + 'the table, in the detail dialog, and in the edit form.',
      fields: placeholders.slice(0, 12),
      ...(placeholders.length > 12 ? { andMore: placeholders.length - 12 } : {}),
      fix: 'Declare the closed set the field actually holds — `"options": [{"value": "已办结"}, '
        + '…]` — and the generator cycles it, which is also the honest domain statement for a '
        + '状态 / 类型 / 结果 column. Where the value is genuinely free text nobody can predict, '
        + 'drop `required` instead and the column goes honestly absent rather than dishonestly '
        + 'full — but only where the request itself does not mark the field 必填: a PRD-required '
        + 'field whose `required` is dropped to quiet this warning is a validation contract the '
        + 'product no longer enforces, and an acceptance review scores that under data integrity '
        + '(measured: 149 of 1,018 required fields dropped on one run, D3 0.6). A `nocode fixtures <root> --review` pass is the third answer, and the '
        + 'expensive one: it is a person writing each value. 展开写法见 `references/derive-payload.md` 的「The shapes `derive` refuses, before you send it」。',
      why: 'Measured on the 59-module 宴喜楼 run: this predicate named `status` on seven '
        + 'read-model entities and `subjectId` / `actionType` / `result` on `AuditEvent` — the '
        + 'same 10 fields, and only those, that `fixtures --apply` reported after the scaffold. '
        + 'That run answered them with `options` and paid a `redomain` to do it.',
      note: 'A warning, never a refusal. Over the 416-pack corpus the same probe names 388 '
        + 'fields across 151 packs, so this is a real and common shape rather than a rare '
        + 'defect — and it is the payload, not this rule, that decides whether a marker on '
        + 'that column is worse than an absent one.',
    });
  }

  // 身份列本身就是播种器不写的那一类，而别的表指着它。
  //
  // `providerStripsField` 无条件丢掉 email / phone / sensitive / derived / rollup / formula
  // 这几类列的种子值 —— 「演示里不带真实联系方式」是一条刻意的决定，不是缺口。当这一列恰好是
  // 实体的 `primaryField` 时，记录连个名字都没有，整张表被判成 `empty-state`：一行不种。
  //
  // 一张自己空着的表是合法的 —— 等访客来填的候补名单就是这个形状，语料里 25 个 `email` 身份
  // 列全是它。而一旦**另一张表用关系指着它**，那些关系就悬空了：`fixtures --apply` 以
  // `seed-coverage-zero` 整个挡下，产品一条种子记录都拿不到，`verify` 之后的每一道门量的都是
  // 一个空产品。
  //
  // 实测一份 HR 载荷：`Candidate.primaryField = "email"`，JobApplication 与 ReferralRecord
  // 各有一列指向 Candidate。`fixtures --apply` 挡住 → 读夹具审校文档 → 读三个分片 → 一趟
  // `redomain`，89 秒，而修法是改一个键。这一句在这里说，改的是同一个键，代价是 0。
  //
  // 标定：417 个出厂包、1470 个实体，这条判据命中 **0** —— 25 个 `primaryField` 是 `email`
  // 的实体全是没人指向的候补名单，一个都不落进这道门。所以它敢 block。
  {
    const strips = field => field?.sensitive === true
      || ['email', 'phone'].includes(String(field?.type ?? '').toLowerCase())
      || field?.derived === true || Boolean(field?.rollup) || Boolean(field?.formula);
    const entities = payload?.entities ?? [];
    const inbound = new Map();
    for (const entity of entities) {
      for (const field of entity?.fields ?? []) {
        const target = field?.relationEntity;
        if (String(field?.type ?? '').toLowerCase() !== 'relation' || !target || target === entity.name) continue;
        inbound.set(target, [...(inbound.get(target) ?? []), `${entity.name}.${field.name}`]);
      }
    }
    const stranded = [];
    for (const entity of entities) {
      const identity = (entity?.fields ?? []).find(field => field?.name === entity?.primaryField);
      if (!identity || !strips(identity)) continue;
      const pointedAt = inbound.get(entity.name) ?? [];
      if (pointedAt.length === 0) continue;
      stranded.push({ entity: entity.name, primaryField: entity.primaryField,
        type: identity.sensitive === true ? 'sensitive' : String(identity.type ?? ''), pointedAt });
    }
    if (stranded.length > 0) {
      findings.push({
        severity: 'block',
        code: 'NOCODE_SEED_IDENTITY_UNWRITABLE',
        detail: `${stranded.length} 个实体的 \`primaryField\` 是播种器无条件不写的那一类列`
          + `（${stranded.map(row => `${row.entity}.${row.primaryField}:${row.type}`).join('、')}），`
          + '而别的实体用关系指着它们'
          + `（${stranded.map(row => row.pointedAt.join('、')).join('；')}）。`
          + '记录没有身份值就一行都种不出来，指向它的关系随之悬空，`fixtures --apply` 会以 '
          + '`seed-coverage-zero` 把整次播种挡下 —— 之后每一道门量的都是一个没有数据的产品。',
        entities: stranded,
        why: '`providerStripsField` 丢掉 email / phone / sensitive / derived / rollup / formula '
          + '的种子值，这是「演示不带真实联系方式」的刻意决定。落在普通列上只是那一列空着；'
          + '落在身份列上是整张表空着。实测一份 HR 载荷把 `Candidate.primaryField` 写成 '
          + '`email`，代价是读文档、读三个审校分片、一趟 `redomain`，89 秒 —— 而修法是改一个键。',
        fix: '把身份换成播种器写得出来的那一列：给实体加一个 `text` 的编号列'
          + '（`candidateNo` / `employeeNo`）并让 `primaryField` 指向它，联系方式仍旧作为普通'
          + '字段留在表单与详情里。**不要靠删掉指向它的关系来让这道门闭嘴** —— 那是把两张表之间'
          + '真实存在的联系拆掉。展开写法见 `references/derive-payload.md` 的「The shapes `derive` refuses, before you send it」。',
        note: '标定于 417 个出厂包 1470 个实体：命中 0。25 个身份列是 `email` 的实体全是没有'
          + '任何关系指向的候补名单 —— 那种表本来就该空着，这道门不碰它们。',
      });
    }
  }

  // 必填的联系方式列：播种器一定不写，浏览器一定拦。
  //
  // `providerStripsField` 无条件丢掉 email / phone 的种子值（「演示不带真实联系方式」是刻意
  // 决定），于是每条种子记录这两类列都是空的。这一列若同时 `required`，后果不止「一列空着」：
  // 审校分片里写的邮箱在 `--apply --reviewed` 时照样被剥掉；`fixtures --apply` 报 78 条
  // unresolved；每张列表把这一列摘掉；而在渲染器放松之前，修改表单会因空的必填控件被浏览器
  // 在提交前拦下 —— 改一个无关字段也存不了。实测（2026-09-07，HR 交付）：`smoke` 报
  // `update-not-submitted`（candidateEmail / candidatePhone「请填写此字段」），模型为此付了
  // 一趟 `redomain` 把 8 列改成 `text`，随后归档携带又丢了 5 个实体。这里改是 0 秒。
  //
  // 标定：417 个出厂包里 157 个（38%）带这样的列，所以是 warn 不是 block —— 一个只当登录
  // 标识、演示里不必显示的邮箱留着是对的。这句话要说清的是**代价**，让作者在这一步选。
  {
    const contact = [];
    for (const entity of payload?.entities ?? []) {
      for (const field of entity?.fields ?? []) {
        const type = String(field?.type ?? '').toLowerCase();
        if (field?.required !== true || !['email', 'phone'].includes(type)) continue;
        if (field?.name === entity?.primaryField) continue; // NOCODE_SEED_IDENTITY_UNWRITABLE 管它
        contact.push({ entity: entity.name, field: field.name, label: field.label ?? field.name, type });
      }
    }
    if (contact.length > 0) {
      findings.push({
        severity: 'warn',
        code: 'NOCODE_REQUIRED_CONTACT_UNSEEDED',
        detail: `${contact.length} 个必填的 email / phone 列，播种器无条件不写`
          + `（${contact.map(row => `${row.entity}.${row.field}`).join('、')}）。`
          + '每条种子记录这一格都空着：列表把它摘掉，`fixtures --review` 里写的值在 apply 时照样'
          + '被剥掉，`fixtures --apply` 每条记录报一次 unresolved。修改表单对打开时就空的必填格'
          + '一律不强制（任何类型），所以改别的字段不受影响，但这个值本身在演示里永远不出现。',
        fields: contact,
        fix: '演示里要看得见的联系方式，在这里就写 `"type": "text"`（少的只是一层格式提示）；'
          + '只作登录标识、演示里不必显示的，留 `email` 但去掉 `required`。**不要**试图在 '
          + '`fixtures --review` 里补邮箱 —— `providerStripsField` 在入库时无条件丢掉它。'
          + '展开写法见 `references/derive-payload.md` 的「The shapes `derive` refuses, before you send it」。',
        why: '实测一份 HR 载荷：Candidate / JobApplication / Interview / JobOffer / Employee 各有'
          + '必填 email，`smoke` 报 `update-not-submitted`，改成 `text` 付了一趟 `redomain`，'
          + '而携带回来的计划又丢了 5 个实体 —— 全部可在这一步用一个键决定。',
        note: '标定于 417 个出厂包：157 个带必填联系方式列（38%），所以是报告不是拒绝。',
      });
    }
  }

  // 允许重名的身份，又被别的表指着：种子里的关系按身份串解析，重名就是二义。
  //
  // `primaryFieldRepeats: true` 是给「业务上本来就会重复的名字」用的（同一辆车登记两次），
  // 而 `fixtures --apply --reviewed` 的校验器在**关系目标**上不认它：Interview.application
  // 存的是 JobApplication 的身份串，两条记录共用「傅晨曦」时那个引用指不到唯一一行，整份
  // 审校文件被拒（`repeats the identity … cannot be honoured here`）。实测（2026-09-07，
  // HR 交付）：6 条拒绝、一轮额外审校，模型把姓名改成「傅晨曦（二次投递）」才过 —— 那是把
  // 身份写坏来迁就校验。正解是给这类实体一个自己的身份列。标定：417 个出厂包里声明
  // `primaryFieldRepeats` 的实体为 0，所以这句只在 derive 载荷上说话。
  {
    const entities = payload?.entities ?? [];
    const pointedAt = new Map();
    for (const entity of entities) {
      for (const field of entity?.fields ?? []) {
        const target = field?.relationEntity;
        if (String(field?.type ?? '').toLowerCase() !== 'relation' || !target || target === entity.name) continue;
        pointedAt.set(target, [...(pointedAt.get(target) ?? []), `${entity.name}.${field.name}`]);
      }
    }
    const ambiguous = entities
      .filter(entity => entity?.primaryFieldRepeats === true && (pointedAt.get(entity.name) ?? []).length > 0)
      .map(entity => ({ entity: entity.name, primaryField: entity.primaryField ?? null, pointedAt: pointedAt.get(entity.name) }));
    if (ambiguous.length > 0) {
      findings.push({
        severity: 'warn',
        code: 'NOCODE_REPEATING_IDENTITY_IS_A_RELATION_TARGET',
        detail: `${ambiguous.length} 个实体声明了 \`primaryFieldRepeats\`，而别的实体用关系指着它`
          + `（${ambiguous.map(row => `${row.entity} ← ${row.pointedAt.join('、')}`).join('；')}）。`
          + '种子里的关系按目标的身份串解析，两条记录共用一个身份时那个引用就是二义的：'
          + '`fixtures --apply --reviewed` 会拒掉整份审校文件（`repeats the identity … cannot be honoured here`）。',
        entities: ambiguous,
        fix: '给它一个自己的身份列 —— `{ "name": "applicationNo", "type": "text", "required": true }` '
          + '并让 `primaryField` 指向它（或 `sourceType: "autonumber"`），姓名留作普通列，'
          + '`primaryFieldRepeats` 随之去掉。不要靠把姓名改成「张三（二次）」来过校验。'
          + '展开写法见 `references/derive-payload.md` 的「A repeating identity cannot be a relation target」。',
        why: '实测一份 HR 载荷：JobApplication 以候选人姓名为身份并允许重复，Interview 与 JobOffer '
          + '指着它，审校 apply 被拒 6 次、多付一轮。',
      });
    }
  }

  // 播种器给第 N 行发什么，在载荷这一步就能算出来 —— 两条轮转规则，都在 `fixtures.mjs` 里：
  //   状态列：`states[i % states.length]`，而 `states` 先被 `activeFirstStates` 把
  //           `activeWhen.values` 里的状态挪到最前（同一个文件，`4159` 行与 `4291` 行）。
  //   其余闭集列（`roleField` 就是一个）：`options[i % options.length]`，声明顺序（`1193` 行）。
  // 行 id 是位置式的 `initial-<实体小写>-<序号>`，序号从 1 起。
  //
  // 于是「第 2 行是谁、能不能登进来」是一道算术题，不是一次猜测。下面这个助手把它算出来，
  // 上下两道门共用：一道用它给出**每个账号自己**的正确序号，一道用它判出绑错的那些。
  const seedCycleFor = (entityName, roleDefinition, entities) => {
    const entity = (Array.isArray(entities) ? entities : []).find(item => item?.name === entityName);
    if (!entity) return null;
    const fields = Array.isArray(entity.fields) ? entity.fields : [];
    const values = field => (Array.isArray(field?.options) ? field.options : [])
      .map(option => (typeof option === 'string' ? option : option?.value))
      .filter(value => typeof value === 'string' && value !== '');
    const subject = roleDefinition && typeof roleDefinition === 'object' ? roleDefinition.subject : null;
    const roleField = fields.find(field => field?.name === subject?.roleField) ?? null;
    // 角色列这一半从不被重排：`activeFirstStates` 按 `activeWhen.values` 过滤，而那些值是状态，
    // 落不到角色列的取值上，`first` 为空时它原样返回。所以它永远是声明顺序。
    const roleValues = roleField ? values(roleField) : [];
    const activeWhen = subject && typeof subject.activeWhen === 'object' ? subject.activeWhen : null;
    const activeValues = Array.isArray(activeWhen?.values) ? activeWhen.values.map(String) : [];
    const activeField = activeValues.length > 0
      ? fields.find(field => field?.name === activeWhen.field) ?? null
      : null;
    const declared = activeField ? values(activeField) : [];
    // 计划挑哪一列当 `stateField` 这一步复现不了，而它只改一件事：被挑中的那一列会先过
    // `activeFirstStates`（把 `activeWhen.values` 挪到最前），没被挑中的按声明顺序轮转。
    //
    // 所以不按「有歧义就闭嘴」处理 —— 那会把大量算得准的载荷放过去。列出**两种读法**，
    // 只在它们给出同一个答案时开口：`activeWhen` 的那些值本来就在最前时两种读法本就相同，
    // 而它们不同的时候，这道门无从知道是哪一种，闭嘴才是对的。
    const lifecycles = fields.filter(field => Array.isArray(field?.transitions) && field.transitions.length > 0);
    const reordered = (() => {
      if (declared.length === 0 || activeValues.length === 0) return declared;
      const active = declared.filter(value => activeValues.includes(value));
      return active.length ? [...active, ...declared.filter(value => !activeValues.includes(value))] : declared;
    })();
    const couldBeState = activeField ? lifecycles.some(field => field.name === activeField.name) : false;
    const couldBeOther = lifecycles.length > 1 || (lifecycles.length === 1 && !couldBeState) || lifecycles.length === 0;
    const orderings = [];
    if (couldBeState) orderings.push(reordered);
    if (couldBeOther) orderings.push(declared);
    if (orderings.length === 0) orderings.push(declared);
    if (roleValues.length === 0 && declared.length === 0) return null;
    const roleAt = position => (roleValues.length > 0 ? roleValues[(position - 1) % roleValues.length] : null);
    // 两种读法一致时给出那个答案，不一致时返回 `undefined` —— 调用方据此闭嘴。
    const stateAt = position => {
      if (declared.length === 0) return null;
      const seen = new Set(orderings.map(order => order[(position - 1) % order.length]));
      return seen.size === 1 ? [...seen][0] : undefined;
    };
    const fits = (position, expectedRole) => {
      const role = roleAt(position);
      const state = stateAt(position);
      if (role !== null && typeof expectedRole === 'string' && role !== expectedRole) return false;
      // 读不准的位次不推荐给作者，哪怕它可能是对的。
      if (activeValues.length > 0 && state === undefined) return false;
      if (activeValues.length > 0 && state !== null && !activeValues.includes(state)) return false;
      return true;
    };
    // 24 是搜索上限而不是行数保证：轮转周期是两列长度的最小公倍数，闭集列在语料里从没长到
    // 让它绕不回来。找不到就说找不到，不编一个序号出来。
    const firstFitFor = expectedRole => {
      for (let position = 1; position <= 24; position += 1) if (fits(position, expectedRole)) return position;
      return null;
    };
    return { roleAt, stateAt, fits, firstFitFor, roleField, roleValues, activeValues, activeField };
  };

  // 评测账号钉在一条根本不存在的种子行上。
  //
  // `evalAccess.accounts[].subject.id` 绑的是**播种器写出来的那一行**，而播种器的行 id 是位置
  // 式的：`initial-<实体小写>-<序号>`（`JobLevel` → `initial-joblevel-1`）。业务编号
  // （`EMP-1003`）是生成器自己发明的，载荷作者在这一步根本无从知道它 —— 写下去只能靠运气对上。
  //
  // 对不上的时候没有任何一道静态门会说话：契约自洽，`verify` 全绿，`judge --business` 也绿。
  // 只有 `smoke` 开口，而它在 `scaffold` + `fixtures` + `preview` 之后 —— 于是一次猜错要付
  // 一整趟 `redomain`。实测一份 HR 载荷连付两趟：第一趟 `EMP-1003` 不存在
  // （`role-tamper-unreadable`），第二趟 `initial-employee-4` 存在但状态是「离职」
  // （`persona-unbound`），两趟合计 3 分 46 秒。
  {
    const app = payload?.app ?? payload ?? {};
    const accounts = Array.isArray(app?.evalAccess?.accounts) ? app.evalAccess.accounts : [];
    const slug = name => String(name ?? '').toLowerCase().replace(/[^a-z0-9]/gu, '');
    const payloadEntities = Array.isArray(app?.entities) ? app.entities : [];
    const payloadRoles = app?.roles?.roles && typeof app.roles.roles === 'object'
      ? app.roles.roles
      : (app?.roles && typeof app.roles === 'object' ? app.roles : {});
    // 每个账号自己的正确序号，而不是所有账号共用一个 `-1`。两个账号要绑两行不同的记录时，
    // 「都写 -1」是一句不可能被执行的建议 —— 实测那份载荷有三个角色，这条 fix 只对一个成立。
    const expectedIdFor = account => {
      const entity = account?.subject?.entity;
      const role = typeof account?.role === 'string' ? account.role : null;
      const cycle = role ? seedCycleFor(entity, payloadRoles?.[role], payloadEntities) : null;
      const fit = cycle ? cycle.firstFitFor(role) : null;
      return `initial-${slug(entity)}-${fit ?? 1}`;
    };
    const invented = [];
    for (const account of accounts) {
      const entity = account?.subject?.entity;
      const id = account?.subject?.id;
      if (typeof entity !== 'string' || typeof id !== 'string' || id.trim() === '') continue;
      if (new RegExp(`^initial-${slug(entity)}-[1-9][0-9]*$`, 'u').test(id.trim())) continue;
      invented.push({ role: account?.role ?? '', entity, id, expected: expectedIdFor(account) });
    }
    if (invented.length > 0) {
      findings.push({
        severity: 'block',
        code: 'NOCODE_EVAL_SUBJECT_ID_INVENTED',
        detail: `${invented.length} 个评测账号把 \`subject.id\` 写成了播种器不会产生的值`
          + `（${invented.map(row => `${row.role}→${row.entity}/${row.id}`).join('、')}）。`
          + '种子行的 id 是位置式的 `initial-<实体小写>-<序号>`，业务编号由生成器自己发明，'
          + '载荷这一步无从知道 —— 绑不上的账号登进去 `subjectId` 为空，'
          + '按 `record.<字段> == user.subjectId` 收窄的每一页都读到 0 行。',
        accounts: invented,
        why: '对不上的时候没有一道静态门会说话：契约自洽，`verify` 与 `judge --business` 全绿，'
          + '只有 `smoke` 报 `role-tamper-unreadable` / `persona-unbound` —— 而它在 scaffold、'
          + 'fixtures、preview 之后，改 `evalAccess` 要一整趟 `redomain`。实测一份 HR 载荷连付'
          + '两趟：`EMP-1003` 不存在，改成 `initial-employee-4` 又撞上「离职」那一行，3 分 46 秒。',
        fix: `写 \`"subject": { "entity": "<实体>", "id": "initial-<实体小写>-1" }\`（如 `
          + `\`${invented[0].expected}\`），或者整个去掉 \`subject.id\`、只在角色上声明 `
          + '`subject: { entity, roleField }` 让运行时自己解析出那一行。'
          + '**主体实体有终态时还要再走一步**：状态按声明顺序轮流分给记录，'
          + '`initial-<实体>-1` 拿到的是声明的第一个状态。要让第一行登得进来，'
          + '在角色的 `subject` 上写 `activeWhen: { field: "<状态列>", values: ["<能登录的状态>"] }` —— '
          + '播种器会把这些状态排到最前，每个声明状态照旧各有一条记录。'
          + '展开写法见 `references/derive-payload.md` 的「First: is the payload already written?」。',
      });
    }
  }

  // 账号绑的那一行**存在**，但它不是这个角色的行，或者它登不进来。
  //
  // 上面那道门只看形状：`initial-user-2` 长得对，它就闭嘴。而播种器发给第 2 行的东西是算得出
  // 来的 —— 角色列按声明顺序轮转（`guest, member, admin` → 第 2 行是 `member`），状态列也按
  // 声明顺序轮转（`正常, 已禁用` → 第 2 行是 `已禁用`）。于是一个绑在第 2 行的 `member` 账号
  // 角色是对的、状态是「已禁用」，而 `activeWhen: { values: ["正常"] }` 把它挡在门外。
  //
  // 实测：一份 AI SaaS 载荷正是这样写的（`member → initial-user-2`）。它没被任何一道门拦下，
  // 是作者自己在读种子分片时顺手推出来的 —— 换一次没读分片的运行，账号就带着「登不进去」
  // 交付出去，`smoke` 在三个阶段之后报 `persona-unbound`，读起来像缺了个按钮，其实是缺了个身份。
  // 上面那道门的实测记录里，第二趟 `initial-employee-4` 撞上「离职」，就是同一件事。
  //
  // 只在算得准的时候开口：生命周期列不止一条就跳过（`stateField` 的挑法这里复现不了）。
  {
    const app = payload?.app ?? payload ?? {};
    const accounts = Array.isArray(app?.evalAccess?.accounts) ? app.evalAccess.accounts : [];
    const entities = Array.isArray(app?.entities) ? app.entities : [];
    const roles = app?.roles?.roles && typeof app.roles.roles === 'object'
      ? app.roles.roles
      : (app?.roles && typeof app.roles === 'object' ? app.roles : {});
    const slug = name => String(name ?? '').toLowerCase().replace(/[^a-z0-9]/gu, '');
    const misbound = [];
    for (const account of accounts) {
      const entity = account?.subject?.entity;
      const id = typeof account?.subject?.id === 'string' ? account.subject.id.trim() : '';
      const role = typeof account?.role === 'string' ? account.role : null;
      if (typeof entity !== 'string' || !role || id === '') continue;
      const matched = new RegExp(`^initial-${slug(entity)}-([1-9][0-9]*)$`, 'u').exec(id);
      if (!matched) continue;
      const cycle = seedCycleFor(entity, roles?.[role], entities);
      if (!cycle) continue;
      const position = Number(matched[1]);
      const seededRole = cycle.roleAt(position);
      const seededState = cycle.stateAt(position);
      const wrongRole = typeof seededRole === 'string' && seededRole !== role;
      // `undefined` 是「两种读法不一致」，不是「不活跃」——那种位次这道门不表态。
      const inactive = cycle.activeValues.length > 0
        && typeof seededState === 'string'
        && !cycle.activeValues.includes(seededState);
      if (!wrongRole && !inactive) continue;
      const fit = cycle.firstFitFor(role);
      misbound.push({
        role,
        entity,
        id,
        seededRole,
        seededState,
        why: wrongRole ? 'role' : 'inactive',
        expected: fit === null ? null : `initial-${slug(entity)}-${fit}`,
      });
    }
    if (misbound.length > 0) {
      findings.push({
        severity: 'block',
        code: 'NOCODE_EVAL_SUBJECT_POSITION_MISBOUND',
        detail: `${misbound.length} 个评测账号绑的那一行存在，但不是它能用的那一行：`
          + `${misbound.map(row => (row.why === 'role'
            ? `${row.role}→${row.id} 播出来是「${row.seededRole}」的行`
            : `${row.role}→${row.id} 播出来的状态是「${row.seededState}」，不在 activeWhen 里`)).join('；')}。`
          + '播种器按声明顺序轮转：角色列第 N 行拿 `options[(N-1) % 列数]`，'
          + '状态列同理（`activeWhen` 里的状态会被挪到最前）。',
        accounts: misbound,
        why: '形状对、行也存在，所以上面那道门不响；契约自洽，`verify` 与 `judge --business` 全绿。'
          + '只有 `smoke` 会说话，而它在 scaffold、fixtures、preview 之后 —— 改 `evalAccess` '
          + '要一整趟 `redomain`。绑到禁用行的账号登不进来，绑到别人角色那一行的账号'
          + '`subjectId` 指向另一个人，按 `user.subjectId` 收窄的每一页读的都是那个人的数据。',
        fix: (misbound.every(row => row.expected)
          ? `把序号改成这些：${misbound.map(row => `${row.role} → \`${row.expected}\``).join('、')}。`
            + '或者整个去掉 `subject.id`，只在角色上声明 `subject: { entity, roleField }`，'
            + '让运行时按登录账号自己解析出那一行。'
          : '这个实体的轮转里没有一行同时满足「角色对」和「状态能登录」。'
            + '要么去掉 `subject.id` 让运行时自己解析，要么让该角色在 `roleField` 的声明顺序里'
            + '与能登录的状态对上（两列的声明顺序都由载荷决定）。')
          + ' 展开写法见 `references/derive-payload.md` 的「评测账号绑的是**第几行**，而第几行是什么算得出来」。',
      });
    }
  }

  // 一个 `image` 字段都没有 —— 这是扣分项，不是中性选择。
  //
  // `derive` 的 `photographs` 块说「A records-only back office legitimately has none」，
  // 而验收评分不这么算：没有图片的产品在质量维度上直接失分，而不是被当作「这个业务不需要」。
  // 这道门在载荷这一步说，因为过了这一步再加就要 `redomain`：`image` 是字段类型，不是样式。
  {
    const entities = payload?.entities ?? [];
    const hasImage = entities.some(entity => (entity?.fields ?? [])
      .some(field => String(field?.type ?? '').toLowerCase() === 'image'));
    if (entities.length > 0 && !hasImage) {
      findings.push({
        severity: 'warn',
        code: 'NOCODE_NO_IMAGE_FIELD',
        detail: '这份载荷没有任何一个 `image` 字段，产品渲染不出一张图片 —— 而图片是验收评分里的'
          + '扣分项：没有就是失分，不是「这个业务不需要」。',
        fix: '给读者会去**看**而不是**读**的那个实体加 `{"name":"photo","label":"照片","type":"image"}`'
          + '（人、房间、车辆、菜品、展品、工位），`fixtures --apply` 会给每条记录种一张照片。'
          + '确实是纯台账（费用行、流水、审计条目）就留着这条警告 —— 它是报告，不是拒绝。'
          + ' 展开写法见 `references/derive-payload.md` 的「Images are record data, not decoration」。',
        note: '标定于 417 个出厂包：242 个（58%）一个 `image` 字段都没有。语料自己就欠着这一项，'
          + '所以它响得很勤 —— 这是评分信号，不是缺陷计数，别为了让它安静去放宽判据。',
      });
    }
  }

  const moduleLabels = moduleShapedLabels(payload);
  if (moduleLabels.length >= 2) {
    findings.push({
      severity: 'warn',
      code: 'NOCODE_MODULE_SHAPED_LABEL',
      detail: `${moduleLabels.length} of ${(payload.entities ?? []).length} entity label(s) are `
        + 'menu names rather than record names — they end in 管理 / 设置 / 列表 / 配置. A label is '
        + 'what every table heading, form title, column header and relation cell prints, so these '
        + 'entities introduce themselves to the reader as modules of the product.',
      labels: moduleLabels.slice(0, 10),
      ...(moduleLabels.length > 10 ? { andMore: moduleLabels.length - 10 } : {}),
      why: 'The usual cause is the echo refusal above it. `derive` requires a quarter of the '
        + 'labels (or names) to appear in the request, and the cheapest way to satisfy it is to '
        + 'copy the request\'s own table of contents: 养老服务合同 becomes 合同管理, 员工 becomes '
        + '人员管理, 库存作业 becomes 仓库基础设置. Every gate downstream then passes, because they '
        + 'measure the product against this payload — and the delivered console prints a module '
        + 'name where a business noun belongs. An acceptance review of one scored it 「AI 模板感'
        + '明显」.',
      fix: 'Give the entity a record noun as its `label` (合同, 员工, 出入库单) and put the '
        + 'request\'s own word in `requestTerm` — the echo check reads that key, nothing else '
        + 'does, and `derive` strips it before the pack is written, so the floor is met without '
        + 'the label paying for it. (`name` is matched too and costs every reference to it in '
        + 'the payload.) A module name is right only when the records really are settings rows '
        + '(系统设置). 展开写法见 `references/derive-payload.md` 的「The label is the product\'s language; the `name` is the request\'s」。',
      note: 'Calibrated over the 416 shipped packs: 5 carry such a label at all, 4 of them exactly '
        + 'one and each a real record (系统设置, 等待列表). Two at once is the shape this reports.',
    });
  }

  // 这两道门只读 payload。它们本来在下面那个「读不到 request 就整体返回」的早退之后，
  // 于是一份没有 brief 的 payload —— 或任何 `forge/user-prompt.md` 缺席的根 —— 会静默
  // 少掉它们，而它们要报的缺陷跟请求文本毫无关系。
  // 谁给记录起名字。payload 不说，编译器就替它决定 —— 而那个决定印在每张列表的每一行上。
  const inferred = await inferredIdentities(payload);
  if (inferred.length > 0) {
    findings.push({
      severity: 'warn',
      code: 'NOCODE_IDENTITY_FIELD_INFERRED',
      detail: `${inferred.length} entity(s) declare no \`primaryField\`, so the compiler picks `
        + 'one. That field is what every list row, every card title, every relation cell and '
        + 'every record page prints as the record\'s name.',
      entities: inferred.slice(0, 8),
      ...(inferred.length > 8 ? { andMore: inferred.length - 8 } : {}),
      why: 'The inference takes the first field that can carry an identity, which is a shape '
        + 'rule and not a judgment about the product: on a 训练项目 whose fields start with two '
        + 'relations and a 训练日, it lands on 组数, so the rows of that page are titled `4` and '
        + '`3`. Until this was measured the fallback was worse than uninformative — the plan '
        + 'recorded `id`, a field no entity declares, and the seeder\'s '
        + '`data[entity.primaryField] === undefined` rule then discarded every record of every '
        + 'such entity. On a 41-minute fitness-console run that was 7 of 14 entities, first '
        + 'visible at `verify` after scaffold, and `derive` refuses to run on a scaffolded '
        + 'root — so the only way out was a full re-scaffold.',
      fix: 'Declare `primaryField` on each entity above, naming the field a person would read '
        + 'the row by. This is the cheap moment: after scaffold the identity is in the '
        + 'contract, the fixture plan and the seeded records, and `--review` refuses to change '
        + 'it (`identityField` is in its `doNotChange` list). 展开写法见 `references/derive-payload.md` 的「The shapes `derive` refuses, before you send it」。',
      note: 'A warning, not a refusal: an inferred identity now always names a field the '
        + 'entity really declares, so the product works either way — it just may be titled by '
        + 'the wrong column.',
    });
  }

  // 声明了 `primaryField`，播种器却不认它。上面那道门只筛「没声明」，恰好在声明了却被
  // 否决时闭嘴 —— 而这两种情况在页面上长得一模一样。
  const overridden = await overriddenIdentities(payload);
  if (overridden.length > 0) {
    findings.push({
      severity: 'warn',
      code: 'NOCODE_IDENTITY_FIELD_OVERRIDDEN',
      detail: `${overridden.length} entity(s) declare a \`primaryField\` the seeder will not `
        + 'use, because that field carries `options`. The contract keeps the declared field '
        + 'and the fixture plan picks a different one, so the record is named by one column '
        + 'and seeded by another.',
      entities: overridden.slice(0, 8),
      ...(overridden.length > 8 ? { andMore: overridden.length - 8 } : {}),
      why: 'Two copies of "which field names a record" disagree on exactly this case. '
        + '`domain-plan.mjs`\'s `inferredIdentityField` honours a declared `primaryField` '
        + 'unconditionally and writes it into the contract; '
        + '`generation-governance.mjs`\'s `fixtureIdentityField` rejects one carrying '
        + '`options` -- a closed list cycles, and two records sharing an identity is a hard '
        + 'refusal -- and falls through to the first field that can hold one. Measured on a '
        + '30-minute restaurant run: every entity declared a `primaryField`, so the '
        + 'inferred-identity gate stayed silent, and the plan came back keyed by `price`, '
        + '`capacity` and `seatTotal` -- a 菜单 whose rows were titled `1200`. Nothing says '
        + 'so until `--review` prints `identityField`, two `redomain` rounds later.',
      fix: 'Drop `options` from the field named by `primaryField`. A closed list cannot name '
        + 'a record anyway: the seeder needs one value per row and an options list repeats. '
        + 'Author the real names in `fixtures --review` instead, which is the pass that '
        + 'exists for values only this business can supply. 展开写法见 `references/derive-payload.md` 的「The shapes `derive` refuses, before you send it」。',
      note: 'A warning, not a refusal: the product still compiles, and an entity whose rows '
        + 'genuinely repeat a closed label is the author\'s call. What it cannot be is '
        + 'invisible.',
    });
  }

  // 结构上蕴含、声明里没有的那几样能力。只读这份 payload,所以和上面几条一样待在
  // 「读不到 request 就整体返回」的早退**之前**——它要报的东西跟请求文本毫无关系。
  const gaps = declarationGaps(payload);
  if (gaps.length > 0) {
    const byKey = gaps.reduce((counts, gap) => {
      counts[gap.declaration] = (counts[gap.declaration] ?? 0) + 1;
      return counts;
    }, {});
    // 四类里只有一类拒绝,而选中它的是**误报率**,不是它有多重要。
    //
    //   category    1%  ← 拒绝。882 个声明了 `transitions` 的字段里,不带 `category` 的只有
    //                     16 个 / 5 包。作者亲手声明过这一列有生命周期,那么它的每个取值落在
    //                     生命周期的哪一头也只有作者知道 —— 而渲染器没有这个信息时按**声明
    //                     下标**取色,于是「已取消」是第三个就渲染成第三种颜色。
    //   rollup     12%   ← 不拒绝
    //   formula    15%   ← 不拒绝
    //   colorField 18%   ← 不拒绝
    //
    // 后三类不升级,理由是同一个数字的另一面:一份不带 `rollup` / `formula` / `colorField`
    // 的域**是能工作的**,它只是少了一个可选能力。拿 12–18% 的假红去换它,那道门第一次被
    // 撞上就会被永久绕过——`request-gap.mjs` 里量过这条:一道在 10 个普通请求里拦住 8 个的
    // 门不是门,放行开关每次都会被打上,剩下的只有摩擦。
    //
    // 为什么门在 `derive`:这是声明**还能被加上**的最后时刻。scaffold 之后 `category` 已经
    // 进了契约、fixture 计划和播种记录,而 `derive` 拒绝在已 scaffold 的根上跑——唯一剩下的
    // 路是整轮重来。R14 已经证过在这之前的每一层都不管用:`payload-help` 详述了 `rollup` 与
    // `formula`,作者照样在 61 个字段上只写 1 个声明键。文档改变不了行为,stderr 比文档更弱。
    //
    // 放行不是消音。`--allow-unstated-polarity` 之后这一条照旧报出来,只是带上
    // `acknowledged: true` 不再拦路 —— 先例是 `NOCODE_FIELDS_TRUNCATED` 与
    // `--allow-field-loss`:「省略是一个决定」和「省略是一次疏忽」在盘上必须长得不一样。
    const unstatedPolarity = gaps.filter(gap => gap.declaration === 'category');
    const blocks = unstatedPolarity.length > 0 && !allowUnstatedPolarity;
    findings.push({
      severity: blocks ? 'block' : 'warn',
      ...(unstatedPolarity.length > 0 && allowUnstatedPolarity ? { acknowledged: true } : {}),
      code: 'NOCODE_DECLARATION_STRUCTURAL_GAP',
      detail: (blocks
        ? `**拒绝**:${unstatedPolarity.length} 个字段声明了 \`transitions\`(作者亲手说过这一列`
          + '有生命周期),而它们的取值一个 `category` 都没带。渲染器没有极性时按**声明下标**'
          + '取色——「已取消」排第三就渲染成第三种颜色,而这是一个编译得过、每道静态门全绿、'
          + '看起来完全正常的错误页面。`derive` 是这个键还能被加上的最后一刻。'
        : '')
        + `${gaps.length} 处能力在这份域的**结构**里已经成立,而没有任何声明把它说出来:`
        + `${Object.entries(byKey).map(([key, count]) => `${key} ${count}`).join(' / ')}。`
        + '这不是缺陷,是缺声明——每一处都编译得过、每一道静态门都是绿的,而渲染器在这些位置'
        + '各退回一个猜测器:摘要行按类型排序猜哪几列要紧,看板列头按声明下标取色,一列本该是'
        + '合计的数字干脆不存在。',
      gaps: gaps.slice(0, 12),
      ...(gaps.length > 12 ? { andMore: gaps.length - 12 } : {}),
      fix: '在这些位置补上 `declaration` 指的那个键:父实体上 `"rollup": {"entity": "<子实体>", '
        + '"via": "<关系字段>", "aggregate": "sum", "field": "<货币列>"}`;派生列上 '
        + '`"formula": "<结束日 - 开始日>"`;枚举取值上 `"category": "positive"|"negative"|'
        + '"warning"|"pending"|"info"|"neutral"`;分组视图上 `"colorField": "<那一列>"`。'
        + '每一条都是**一个键**,而它们是这份域里唯一还没被说出来的东西。'
        + (unstatedPolarity.length > 0
          ? ' `category` 那几条是**拦路的那一类**:在上面点名的每个 `options[]` 取值上写一个 '
            + '`"category"`,然后重跑 derive。这些取值真的没有极性(城市、型号、部门)、或者'
            + '极性确实由作者判断为不必声明时,用 `--allow-unstated-polarity` 重跑——它把'
            + '这次省略记成一个**决定**而不是一次疏忽,和 `--allow-field-loss` 同一个形状。'
            + '不要为了过门去猜:猜反一个 `category`,「已取消」就是绿色的。'
          : '')
        + ' 展开写法见 `references/derive-payload.md` 的「`NOCODE_DECLARATION_STRUCTURAL_GAP` — the second gate that refuses, and `--allow-unstated-polarity`」。',
      doNot: '不要为了让这道门安静而补一个猜的值。一个 `rollup` 的 `where` 猜错,整列静默变成 '
        + '0——R12-B 为此定过一条规矩:`where` 读不懂就当没写,而不是算成 0。一个 `category` '
        + '猜反,「已取消」会渲染成绿色。这道门指的是**哪里缺一句话**,那句话的内容只有作者知道。'
        + '也不要用 `--allow-unstated-polarity` 当默认开关:它存在是为了让「这一列真的没有极性」'
        + '这句话说得出口,不是为了让这道门闭嘴。',
      why: 'R13 的 A/B 双跑量出来的:五道题里四道的授权 pack 各只带 1 个或 2 个声明键,字段最'
        + '多的那道题 61 个字段、1 个声明键,而唯一过了 0.6 的那道带 48 个。R12-B 在 416 个出厂 '
        + 'pack 上量到同一件事:360 对「子实体持有指向父的关系 + 自带金额列」的结构分布在 142 个 '
        + 'pack 里,只有 6 个 pack 在父上声明了合计。结构遍地都是,声明没人写——而这一步是唯一'
        + '还改得动它的地方:scaffold 之后声明已经进了契约、fixture 计划和播种记录,`derive` '
        + '拒绝在 scaffold 过的根上跑,只剩整轮重来。'
        + 'R14 把这条判据造出来时它只写 stderr,而 `payload-help` 早就详述了 `rollup` 与 '
        + '`formula`,作者照样只写 1 个声明键——文档改变不了行为,一句 stderr 警告比文档更弱。'
        + '所以 `category` 那一类现在拒绝,而整份清单落在 `forge/declaration-gap.json` 上,'
        + '下一次 derive 会把它读回来。',
      note: '四类里只有 `category` 拒绝,而选中它的是**误报率**:417 个出厂 pack 上 category '
        + '只命中 5 包(1%),rollup 45 包(12%)、formula 64 包(15%)、colorField 73 包(18%)。'
        + '后三类留作警告,因为一份不带它们的域**是能工作的**,拿 12–18% 的假红换一个可选能力,'
        + '那道门第一次被撞上就会被永久绕过。判据只读四样东西——字段 `type`、'
        + '`options`/`transitions` 的有无、关系边的方向、视图的分组列;一个字段名都不读'
        + '(测试把这条钉住:名字换成随机串后拒绝与否逐位相同)。朴素门槛下这四条分别是 '
        + '35%/15%/92%/47%,压到这里是为了让这份清单值得读完。',
    });
  }

  // 声明了 `where` 却在运行时不生效的那些 rollup。这一条替换掉 `derive-domain.mjs` 那侧
  // 那句会冤枉正确声明的话:判据逐条对齐运行时的 `rollupWhere`,所以 `gte`/`in` 这些
  // R15 用浏览器证过的写法在这里是**通过**的,而 `gte: NaN` / `in: []` 这些运行时真的丢掉
  // 的照旧报出来。见 `inertRollupWhere` 上面那段。
  const inertWhere = await inertRollupWhere(payload);
  if (inertWhere.length > 0) {
    findings.push({
      severity: 'warn',
      code: 'NOCODE_ROLLUP_WHERE_INERT',
      detail: `${inertWhere.length} 条 \`rollup.where\` 在运行时读不出任何判据,于是那一列`
        + '静默退回「每一行都算」—— 一个作者以为自己过滤过的合计。取消一笔销售不会让总额变小,'
        + '而每一道静态门都是绿的。',
      declarations: inertWhere.slice(0, 8),
      ...(inertWhere.length > 8 ? { andMore: inertWhere.length - 8 } : {}),
      fix: '按上面每一条的说法改:`{field, equals}` / `{field, notIn: [...]}` / '
        + '`{field, in: [...]}`(非空)/ `{field, gte|gt|lte|lt: <有限数字>}`,可以并写几条 —— '
        + '「已确认且金额达到 1000」是一句话,不是两条规则。`where.field` 是**子实体**上的列名。 展开写法见 `references/derive-payload.md` 的「A closed list\'s values carry their polarity, and a view says which column colours it」。',
      note: '数值范围与集合判据(`gt`/`gte`/`lt`/`lte`/`in`)是**受支持**的,不在这条报告里。'
        + 'R15 用真 Chromium 证过:四条明细 8000/1200/6000/900,`{field:"amount", gte:5000}` '
        + '渲染成 `2`。`derive` 自己那份回执(`integrityByDeclaration`)当时只认 `notIn` 与 '
        + '`equals`,把这三种判据一起报成「不过滤」—— 那是一条会拦住正确声明的假警报,'
        + '而这道门是按运行时 `rollupWhere` 的接受条件逐条重算的。',
    });
  }

  // 一个页面是关于哪些记录的 —— 结构答不出来的那些。**拒绝**,理由在 `ambiguousPageSubjects`
  // 上面那段:六条 tie-breaker 最高 47.6%,而绑错了渲染出来是一整个填满的、完全像样的月历。
  const ambiguous = ambiguousPageSubjects(payload);
  if (ambiguous.length > 0) {
    const blocks = !allowAmbiguousPageSubject;
    findings.push({
      severity: blocks ? 'block' : 'warn',
      ...(blocks ? {} : { acknowledged: true }),
      code: 'NOCODE_PAGE_SUBJECT_AMBIGUOUS',
      detail: (blocks ? '**拒绝**:' : '')
        + `${ambiguous.length} 个视图声明了自己的种类,而这份域里有**多个**实体满足那个种类的`
        + '结构要求,视图自己又没说 `entity` —— 所以这个页面是关于哪些记录的,没有人说过。'
        + '而它不会渲染成一个空页面:一个日历绑到「交易」而不是「计划账单」,画出来是一整个'
        + '填满的、完全像样的月历,静默地关于错的记录。编译得过,每一道静态门全绿,读的人'
        + '也分不出来。',
      pages: ambiguous.slice(0, 8),
      ...(ambiguous.length > 8 ? { andMore: ambiguous.length - 8 } : {}),
      fix: '在上面每个视图上写一个 `"entity": "<候选之一>"`,然后重跑 derive —— 候选列表已经'
        + '逐条列在 `pages[].candidates` 里,答这道门就是从里面点一个名字。这些页面真的不是'
        + '关于任何一个具体实体的、或者作者判断由编译器随便挑一个也无所谓时,用 '
        + '`--allow-ambiguous-page-subject` 重跑 —— 它把这次省略记成一个**决定**而不是一次'
        + '疏忽,和 `--allow-field-loss` / `--allow-unstated-polarity` 同一个形状。 展开写法见 `references/derive-payload.md` 的「First: is the payload already written?」。',
      doNot: '不要为了过门随便挑一个候选。R15 在语料上量过六条只读结构的 tie-breaker —— 也带'
        + '金额列 21.7% / 没有状态机 21.4% / 日期列最多 47.6% / 关系入度最高 39.3% / 关系出度'
        + '最高 32.4% / 声明顺序第一 36.0% —— **没有一条过 50%**。一个 40% 准确的绑定严格坏于'
        + '这个洞,因为洞是看得见的,而错的月历不是。',
      why: '结构本身答不了这个问题,所以它必须回到撰写轮 —— 这不是准确率不够,是信息量不够:'
        + '两个都带日期列的实体,在契约里逐位同构,区别全在业务里。而 `derive` 是这个键还能'
        + '被加上的最后一刻:scaffold 之后视图已经进了契约、路由和页面文件,`derive` 拒绝在'
        + '已 scaffold 的根上跑,唯一剩下的路是整轮重来。',
      note: '判据是 `prd-draft.mjs` 的 `entityForDeclaredKind`,导进来的那一份而不是重写的 —— '
        + '它对没有结构要求的种类(`EntityList`)返回 null,所以这道门在普通列表页上一个字都'
        + '不说。视图自己声明了 `entity` 时同样沉默:作者已经答过了。',
    });
  }

  // 转移图上两类结构可判的作者笔误。finding,不拒绝 —— 见 `transitionGraphDefects` 上面那段。
  const machine = transitionGraphDefects(payload);
  if (machine.orphanOptions.length > 0 || machine.unknownStates.length > 0) {
    findings.push({
      severity: 'warn',
      code: 'NOCODE_TRANSITION_GRAPH_DEFECT',
      detail: [
        machine.orphanOptions.length > 0
          ? `${machine.orphanOptions.length} 个取值在自己那张转移图里是**孤立点**(既不是任何`
            + '一条边的起点,也不是终点):渲染器把它画进下拉框,而没有任何一条边能把一条记录'
            + '送到那里。'
          : '',
        machine.unknownStates.length > 0
          ? `${machine.unknownStates.length} 条转移引用了这一列**没有声明过**的取值:服务端只能`
            + '答「非法转移」,而那个值永远不会出现在下拉框里 —— 一次拼写,一条永远走不通的边。'
          : '',
      ].filter(Boolean).join(''),
      ...(machine.orphanOptions.length > 0
        ? { orphanOptions: machine.orphanOptions.slice(0, 12) } : {}),
      ...(machine.orphanOptions.length > 12
        ? { andMoreOrphans: machine.orphanOptions.length - 12 } : {}),
      ...(machine.unknownStates.length > 0
        ? { unknownStates: machine.unknownStates.slice(0, 12) } : {}),
      ...(machine.unknownStates.length > 12
        ? { andMoreUnknown: machine.unknownStates.length - 12 } : {}),
      fix: '引用不存在取值的那几条:对一下拼写,`transitions` 的 `from`/`to` 必须是这一列 '
        + '`options` 里真的有的值。孤立的那几个:补一条走到它的边,或者把那个取值删掉 —— '
        + '一个到不了的状态和一个不存在的状态,在页面上是同一件事。 展开写法见 `references/derive-payload.md` 的「The shapes `derive` refuses, before you send it」。',
      note: '警告,不是拒绝:一个孤立的终态可以是作者有意留的入口(由导入或工作流直接写入),'
        + '而这道门分不出那和一个笔误。判据只读集合差 —— 取值的集合与转移端点的集合 —— '
        + '一个字段名都不读。前提是这一列声明过 `transitions`:一个下拉框的取值本来就不在'
        + '任何图里(城市、型号、部门),对它们出声就是对整个语料出声。'
        + '`from` 的三种合法形状都按运行时读:单值、数组、以及 `"*"`(从任何状态出发,'
        + '它不是一个状态名,而是把每一个取值都碰到了)。',
      why: 'R15 在 417 个出厂 pack 上量到这两类各 16 个 / 3 个。R17 在同一份语料上复核时'
        + '未知状态实测是 4 条,而其中 3 条是**误报** —— `from: "*"` 被当成拼错的状态名、'
        + '`from: ["a","b"]` 被 `String()` 拼成 `"a,b"` 这个没人写过的名字。判据按运行时的'
        + '三种形状收紧之后,未知状态 4 → 0、孤立点 16 → 15,而剩下的 15 条抽查 10 条'
        + '逐条都是真孤立(`options` 里有、没有任何一条边能走到)。'
        + '在这之前没有任何一道门读过它们 —— 两类都编译得过,每一道静态门都是绿的。',
    });
  }

  // 下面五条都不读 brief。按这个文件已有的纪律(见上面 `unreachableStateCommands` 的
  // 「Asked before the request text is read」),不需要请求文本的判据要排在读取之前 ——
  // 一份没有 brief 的 payload 有的是同一个缺陷,不该因为缺一份文本就静默。
  findings.push(...await undrawableVerbs(payload));
  findings.push(...transitionRequireFieldsUnsaid(payload));
  findings.push(...amountCeilingUnsaid(payload));
  findings.push(...auditEntityInsteadOfActivityFeed(payload));
  findings.push(...lineItemEntitiesPromotedToNav(payload));
  findings.push(...documentRolesUnsaid(payload));
  findings.push(...approverCollectedAsText(payload));
  findings.push(...transitionClaimsResultWithoutEffect(payload));
  findings.push(...limitColumnNothingEnforces(payload));
  findings.push(...administrativeCascadeLost(payload));
  findings.push(...cancellationReasonUncollected(payload));
  findings.push(...await scaffoldContradictions(root, payload));

  // The request as `brief` wrote it down, which is the same text `derive`'s own
  // `domainEcho` reads. Absent (a payload derived without a brief) means there is nothing
  // to compare against, not that nothing was lost.
  let request = '';
  try {
    request = await readFile(path.join(root, 'forge/user-prompt.md'), 'utf8');
  } catch {
    return;
  }

  findings.push(...transitionConditionNeverTrue(payload));
  findings.push(...requestedRoutesUnanswered(request, payload));
  findings.push(...roleScopeWiderThanRequested(request, payload));
  findings.push(...accountEntityCannotAuthenticate(payload));
  findings.push(...evalAccountsUnreachable(request, payload));
  findings.push(...evalLandingContradictions(request, payload));
  findings.push(...approvalStatedNotDeclared(request, payload));
  findings.push(...approvalDeciderUnnamed(request, payload));

  // 字段名撞上记录自己的系统列。
  //
  // 每条记录在 API 上都带 `id` / `version` / `createdAt` / `updatedAt`(`version` 是乐观锁的整数),
  // 投影时系统列盖在数据之上。实测一份审核台:App 声明 `version`(版本号 "1.2.0"),库里存的对,
  // API 返回 `"version":1`,列表印成 `1`,详情也是 `1`;seeds/verify/judge 全绿 —— 没有一道门读 API。
  const RESERVED_FIELD_NAMES = new Set(['id', 'version', 'createdat', 'updatedat', 'ownerid', 'tenantid', 'entity']);
  for (const entity of payload?.entities ?? []) {
    const clashes = (entity?.fields ?? []).filter(field => RESERVED_FIELD_NAMES.has(String(field?.name ?? '').toLowerCase()));
    if (clashes.length === 0) continue;
    findings.push({
      severity: 'block',
      code: 'NOCODE_RESERVED_FIELD_NAME',
      entity: entity.name,
      fields: clashes.map(field => field.name),
      detail: `${entity.name} declares ${clashes.map(f => `\`${f.name}\``).join(', ')}, which is the name of a system column `
        + 'every record already carries (`id`, `version`, `createdAt`, `updatedAt`, `ownerId`, `tenantId`). The stored value survives; '
        + 'the read projection overwrites it with the system value, so a text `version` of "1.2.0" reads back as the integer 1.',
      fix: 'Rename the field — `appVersion`, `releaseVersion`, `recordId` — keep the label, and derive again. '
        + '展开写法见 `references/derive-payload.md` 的「The shapes `derive` refuses, before you send it」。',
    });
  }

  // `evalAccess` 写错形状会被静默丢掉。`domain-plan.mjs` 的 `evalAccess()` 是白名单投影:只认
  // `{ passcode | passcodeHash, accounts: [{ identifier, role, subject?, passcode? }] }`,一行没有
  // `identifier` + `role` 就整行不要,一个都不剩时编出按角色命名的默认账号和随机口令。实测一份
  // ERP:作者按直觉写成 accounts[{ id, password, label, subject }],derive 一声不吭,交付说明里的
  // 三个评测账号在登录页全部 401,而 verify / smoke / judge 全绿——它们走的是 persona 头。
  {
    const app = payload?.app ?? payload ?? {};
    const given = app?.evalAccess;
    const accounts = Array.isArray(given?.accounts) ? given.accounts : [];
    const dropped = accounts.filter(row => typeof row?.identifier !== 'string' || row.identifier.trim() === ''
      || typeof row?.role !== 'string' || row.role.trim() === '');
    const secret = row => typeof row?.passcode === 'string' || typeof row?.passcodeHash === 'string';
    const noPasscode = accounts.length > 0 && !secret(given) && !accounts.every(secret);
    if (dropped.length > 0 || noPasscode) {
      findings.push({
        severity: 'block',
        code: 'NOCODE_EVAL_ACCESS_SHAPE',
        dropped: dropped.map(row => Object.keys(row ?? {})),
        detail: `evalAccess ${dropped.length > 0
          ? `has ${dropped.length} account row(s) without \`identifier\` + \`role\` (keys seen: ${dropped.map(row => Object.keys(row ?? {}).join('/')).join(', ')})`
          : 'declares accounts but no `passcode` (shared or per account)'}. `
          + 'The compiler rebuilds this block key by key and drops what it does not recognise, so these accounts would '
          + 'silently not exist: the login page answers 401 to every identifier the handover promises, while verify, '
          + 'smoke and judge stay green because they enter through the persona header instead.',
        fix: 'Write `evalAccess: { passcode: "<shared>", accounts: [{ identifier: "<login id>", role: "<role id>", '
          + 'subject?: { entity, id } }] }` — `identifier`, not `id`; `passcode` on the block (or per account), not `password`. '
          + '展开写法见 `references/derive-payload.md` 的「The shapes `derive` refuses, before you send it」。',
      });
    }
  }

  // 一个实体两台状态机、没说哪台是生命周期。
  //
  // `lifecycleMachineFor` 会挑一台当「这条记录的生命周期」:行内与详情里的迁移按钮、看板列、
  // 步进条都只画那一台。实测一份处方台:Order 同时有 paymentStatus(2 态)与 status(7 态),
  // 载荷没写 `stateField`,渲染器挑了 paymentStatus —— 医生在任何面上都找不到「Rezept erstellen」,
  // 整条开方链路只剩看板拖拽;每道静态门都绿。这一句在这里说,改一个键就够。
  for (const entity of payload?.entities ?? []) {
    const machines = (entity?.fields ?? []).filter(field => String(field?.type ?? '').toLowerCase() === 'status'
      && Array.isArray(field?.transitions) && field.transitions.length > 0);
    if (machines.length < 2 || typeof entity?.stateField === 'string') continue;
    findings.push({
      severity: 'warn',
      code: 'NOCODE_LIFECYCLE_AMBIGUOUS',
      entity: entity.name,
      machines: machines.map(field => field.name),
      detail: `${entity.name} declares ${machines.length} status fields with transitions (${machines.map(f => f.name).join(', ')}) `
        + 'and no `stateField`. The renderer draws transition controls, board columns and the lifecycle stepper for '
        + 'one of them only, chosen by inference — the other machine can only be driven by editing the field.',
      fix: `Add \`"stateField": "<the field that is this record's lifecycle>"\` to the entity and derive again. `
        + 'The secondary machine keeps its transitions on the server; drive it with a command (`actions` + `run_workflow` '
        + '`set_state`) or a Board whose `stateField` names it. '
        + '展开写法见 `references/derive-payload.md` 的「A closed list\'s values carry their polarity, and a view says which column colours it」。',
    });
  }

  // 请求点名了一种页面形态,载荷却一个都没声明。
  //
  // `verify` 的 surface-kind 门会为此 **blocked**,但它跑在 scaffold 之后:实测一份销售管理台
  // 「报表:总销售额及周/月/年图表」,derive 一声不响,scaffold 40s,verify 才说「点名 4 处 Chart,
  // 兑现 0 处」,再 extend 一个 ChartView、再 verify。这一句话在这里就能说,而这里改一行载荷
  // 就够。判据只读请求里的形态词与载荷里视图的 `type`,不猜该画哪个实体 —— 那是作者的决定。
  //
  // 从「只认图表」推广到整张词表,因为拦住下一趟运行的不是图表。实测一份 PT COMEX 交付:请求
  // 写着「统一业务时间线」,载荷 32 个视图里没有一个 Timeline,这里一声不响,`scaffold` 16.8s、
  // `fixtures --apply`、`verify` 才说「请求点名了 1 处页面形态,产物呈现 0 处」,答它要一整趟
  // `redomain`(18.8s 加重播种子)。图表那一条当时已经写在这儿了,而它只认图表 —— 同一个道理,
  // 少写了五个词族。
  //
  // 词表与路径剔除都借 `surfaceKindsNamed`,也就是 `verify` 那道门读的同一份:重写一份判据
  // 是这个文件反复警告过的那件事,而两处词表若各自演化,早说的这一句就会和晚拦的那一道对不上。
  // 归一用 `TYPE_MAP` 直接读作者写下的 `type`,不走 `canonicalKindFor` 的降级:那条路要问
  // `supportsKind`(读 `entities` 与 `stateMachines`),而一份 payload 的状态机写在字段的
  // `transitions` 里 —— 拿它去问,一个明明声明了 `KanbanBoard` 的载荷会被读成「没有 Board」,
  // 于是这条提醒对着已经答过的作者再喊一遍。声明了就算答了;降不降级是 `verify` 的问题。
  // 「科目表」不是图表、`/dashboard` 不是一张仪表盘 —— 两条剔除都在 `surfaceKindsNamed` 里，
  // 也就是门读的那一份，所以这里不再自己剔一遍。
  const kindsNamed = surfaceKindsNamed(request);
  if (kindsNamed.length > 0) {
    const declaredKinds = new Set((payload?.views ?? []).flatMap(view => {
      const kind = TYPE_MAP[String(view?.type ?? '')] ?? null;
      // 一个带 `charts` 名单的视图就是图表,不管 `type` 怎么写 —— 原来那条这么读,保留。
      return [kind, ...(Array.isArray(view?.charts) && view.charts.length > 0 ? ['Chart'] : [])];
    }).filter(Boolean));
    const missing = kindsNamed.filter(kind => !declaredKinds.has(kind));
    if (missing.length > 0) {
      findings.push({
        severity: 'warn',
        code: 'NOCODE_SURFACE_KIND_UNDECLARED',
        kinds: missing,
        detail: `请求点名了 ${missing.join('、')}，而这份载荷的 ${(payload?.views ?? []).length} 个视图里`
          + `没有一个声明成它${missing.length > 1 ? '们' : ''}`
          + `${declaredKinds.size > 0 ? `（声明到的种类：${[...declaredKinds].sort().join('、')}）` : ''}。`
          + '`verify` 的 `surface-kind` 门在 scaffold 之后会为此 **blocked**；在这里它是一行载荷。',
        fix: '给 `views` 加一条 `{ "id": "<id>", "title": "<标题>", "type": "<形态>", "entity": "<这一页讲的实体>" }`'
          + '——Dashboard / KanbanBoard / CalendarView / ChartView / GalleryView / TimelineView / EntityDetail'
          + '各对应一种，再从 `navigation` 引一次，然后重新 derive。'
          + '这道门问的是「产品里有没有这种页面」，不是「哪一页该是这种形态」——'
          + '把一张已经对的页面改成别的形态只会让门变绿、产品变坏。 '
          + '展开写法见 `references/derive-payload.md` 的「A Dashboard\'s figures are declared, or they are guessed」。',
        why: '实测两趟。一份销售管理台：brief → derive → scaffold（40s）→ verify blocked → extend → verify，'
          + '为一张请求第一段就点名的页面多付两个阶段。一份 PT COMEX 交付：请求写着「统一业务时间线」，'
          + '载荷 32 个视图没有一个 Timeline，直到 verify 才说「点名 1 处，呈现 0 处」，答它付了一整趟 `redomain`。',
        note: '词表和路径剔除与 `verify` 的 `surface-kind` 门读的是同一份（`surfaceKindsNamed`），'
          + '所以这里说的和那里拦的是同一批字。`/dashboard` 这种**地址**不算点名，'
          + '「详情」默认也不算——那两条的标定写在 `scripts/surface-kind.mjs` 里。',
      });
    }
  }

  // 「声明够不够」——这道门问的是别的每一道门都没问过的那一问。
  //
  // 它必须落在 `derive`,因为**那是声明还能被加上的最后时刻**:scaffold 之后声明已经进了
  // 契约、fixture plan 与种子记录,而 `derive` 拒绝在已 scaffold 的根上运行。放到 verify
  // 就只剩下「报告一个已经交付出去的产品缺一页」。
  //
  // 严格意义上这不是一道结构自洽门:它拿**请求声明的页面清单**去对 payload 的 `views[]`,
  // 而在它之前的每一道门都以「作者写了一句话」为前提。所以它是这个仓库里第一道
  // 「作者根本没写」的门。级别与阈值的量法见 `journey-coverage.mjs` 的 `BLOCKING_SHAPES`。
  {
    const { coreJourneys, journeyCoverage, journeyGapFinding } =
      await import('./lib/journey-coverage.mjs');
    const coverage = journeyCoverage(coreJourneys(request, payload), payload);
    const finding = journeyGapFinding(coverage, { allowUncoveredJourney });
    if (finding) findings.push(finding);
  }

  // 「谁来当这个 subject」——行级收窄声明了,而没有任何身份能满足它时,那一页开局全空。
  // 不是拒绝,是空列表;每一道静态门都绿着。标定与两条出路见 `lib/subject-binding.mjs`。
  {
    const { subjectBindingFinding } = await import('./lib/subject-binding.mjs');
    const finding = subjectBindingFinding(payload, { allowUnboundSubject });
    if (finding) findings.push(finding);
  }

  // 「请求点名的功能模块,有几个连一个面都没有」——只在 §7 什么都没列的时候问。
  //
  // 上面那道门读的是 §7「页面与信息架构」。在 101 份真实请求上量过:49 份的 §7 是
  // 「本维度未由用户明确约束」这句样板,于是它一条页面都读不到 —— 而这 49 份里有 40 份的
  // §5 逐条列着功能模块(中位 8 条)。最需要一份页面清单的那一半请求,恰好是现有判据完全
  // 沉默的那一半。标定与豁免见 `lib/module-coverage.mjs`。
  {
    const { moduleCoverageFinding } = await import('./lib/module-coverage.mjs');
    const finding = moduleCoverageFinding(request, payload);
    if (finding) findings.push(finding);
  }

  // 「请求要了几门语言」——`interface-copy` 门问的是「声明的那一门补齐了没有」,
  // 两问不同,而只有后者有门。多语言需求因此被静默降级成单语言,标定见
  // `lib/request-languages.mjs`。和上面那道门同理,它必须落在 `derive`:
  // scaffold 之后 locale 已经进了契约、界面文案与种子记录。
  {
    const { languageGapFinding } = await import('./lib/request-languages.mjs');
    const finding = languageGapFinding(request, payload, { allowSingleLanguage });
    if (finding) findings.push(finding);
  }

  // 「请求要的是不是一条流程」——这一问在这道门之前没有任何地方问过,而它决定的是
  // 产品的**形态**而不是它的字段。形态错了,后面每一条字段级修复的天花板都是
  // 「这不是我要的产品」。标定与出路见 `lib/funnel-journey.mjs`。
  {
    const [{ funnelGapFinding }, { viewShape }] = await Promise.all([
      import('./lib/funnel-journey.mjs'),
      import('./lib/journey-coverage.mjs'),
    ]);
    const finding = funnelGapFinding(request, payload, viewShape, { allowFlattenedJourney });
    if (finding) findings.push(finding);
  }

  // 「请求要系统自己算的钱,契约有没有把它声明成算出来的」。求值器一直都在,
  // 缺的是没人在 derive 时声明。标定见 `lib/computed-amounts.mjs`。
  {
    const { computedAmountFinding } = await import('./lib/computed-amounts.mjs');
    const finding = computedAmountFinding(request, payload, { allowHandEnteredAmounts });
    if (finding) findings.push(finding);
  }

  // 「请求点名的是一个低代码平台吗」。和下面那道 REST 的门同构,也同一个理由:请求要的东西
  // 这个流程给不了,而唯一便宜的时刻是现在。标定与那 16 分的来历见 `request-stack.mjs`。
  {
    const { platformStackFinding } = await import('./request-stack.mjs');
    const finding = platformStackFinding(request, { allowForeignPlatform });
    if (finding) findings.push(finding);
  }

  // 「请求要的对外接口存在吗」。未声明的路径不会 404,它返回 200 加一份 SPA 外壳 ——
  // 没有任何一道现有的门看得见这件事。标定见 `lib/external-api.mjs`。
  {
    const { externalApiFinding } = await import('./lib/external-api.mjs');
    const finding = externalApiFinding(request, payload, { allowTrpcOnlyApi });
    if (finding) findings.push(finding);
  }

  // 「请求要按日期盯着一件事吗」。`reminders` / `integrations` / 工作流的 `notify` 三样
  // 平台早就有,渲染器还有一个提醒收件箱面 —— 缺的是没人在 derive 时声明。
  // 98 份语料里 6 份点名日期看守,标定与豁免见 `lib/reminder-coverage.mjs`。
  {
    const { reminderGapFinding } = await import('./lib/reminder-coverage.mjs');
    const finding = reminderGapFinding(request, payload);
    if (finding) findings.push(finding);
  }

  // 「请求要把一条记录变成一份单据吗」。列表级导出渲染器出厂就有,单张记录的排版由
  // `documents` 声明、整页报告由 `reports` 声明 —— 两者不能互相顶替。
  // 98 份语料里 18 份点名,标定与豁免见 `lib/printable-coverage.mjs`。
  {
    const { printableGapFinding } = await import('./lib/printable-coverage.mjs');
    const finding = printableGapFinding(request, payload);
    if (finding) findings.push(finding);
  }

  // 「请求要一个算出来的数吗」。`rollup`(子行聚合,读时算)、`formula`(本行自己的列,
  // 表单上实时预览)、视图的 `metrics` / `charts[].axes` 三样平台都有,三个键也都过得了
  // 契约投影 —— 缺的是没人声明。417 个包里有金额列的 290 个,声明过任何一处计算的 1 个;
  // 声明过指标或图表口径的 0 个。标定与豁免见 `lib/computation-coverage.mjs`。
  {
    const { computationGapFinding } = await import('./lib/computation-coverage.mjs');
    const finding = computationGapFinding(request, payload);
    if (finding) findings.push(finding);
  }

  // 「这么多张表,彼此之间一条线都没有吗」。关系列、反向子面板、关系下拉、以及 rollup 的
  // `via` 全都挂在它上面 —— 没有关系时这些是够不着的死代码。标定:417 个包联动率 73.7%,
  // ≥6 实体且 <25% 的只有 2/85,是离群不是常态。见 `lib/linkage-coverage.mjs`。
  {
    const { linkageGapFinding } = await import('./lib/linkage-coverage.mjs');
    const finding = linkageGapFinding(payload, request);
    if (finding) findings.push(finding);
  }

  // 「点名的支付网关接上了吗」。只拦支付:通知类第三方现有 adapter 已经覆盖,
  // 一起拦会删掉整类正确的产品。标定见 `lib/payment-gateway.mjs`。
  {
    const { paymentGatewayFinding } = await import('./lib/payment-gateway.mjs');
    const finding = paymentGatewayFinding(request, payload, { allowUnwiredPayment });
    if (finding) findings.push(finding);
  }

  const ceiling = fieldCeiling(payload, request);
  if (ceiling && !allowFieldLoss) {
    findings.push({
      severity: 'block',
      code: 'NOCODE_FIELDS_TRUNCATED',
      detail: `${ceiling.entitiesAtCeiling} entities in this payload declare exactly `
        + `${ceiling.ceiling} fields — the most any entity here has — and the request `
        + `declares more than that for ${ceiling.outDeclaredByRequest.length} of them. That `
        + 'is a cap applied while the payload was built, not a domain: unrelated entities do '
        + 'not independently stop at one number.',
      entities: ceiling.outDeclaredByRequest.slice(0, 8),
      ...(ceiling.outDeclaredByRequest.length > 8
        ? { andMore: ceiling.outDeclaredByRequest.length - 8 } : {}),
      why: 'A dropped field is gone from the schema, the API, every form and every column, '
        + 'and nothing downstream reports it — the contract compiles and every static gate '
        + 'passes on the fields that remain. A delivered console was scored '
        + '「客户回访核心字段未完整落地（评分、投诉、处理链路等）」 for exactly this: the '
        + 'request declared 23 fields on that entity and the payload carried 12.',
      fix: 'Declare every field the request names for these entities and derive again. If a '
        + 'field genuinely does not belong in the product, leave it out deliberately and '
        + 'rerun with `--allow-field-loss`, which records that the omission was a decision. 展开写法见 `references/derive-payload.md` 的「The pack has to carry the request, and often does not」。',
    });
  }

  // Reported rather than blocking, and the reason is in the check: an author who declares
  // 售价 as `price` with an English label has dropped nothing, and this cannot tell that
  // apart from an author who dropped it. What it can say is which of the request's own
  // words reach no field on the entity the request wrote them under.
  const dropped = droppedFields(payload, request);
  if (dropped.length > 0) {
    const total = dropped.reduce((sum, entry) => sum + entry.missing.length, 0);
    findings.push({
      severity: 'warn',
      code: 'NOCODE_REQUEST_FIELDS_UNDECLARED',
      detail: `${total} field name(s) the request writes into an entity's own field table `
        + `reach no field on that entity in this payload, across ${dropped.length} entity(s).`,
      entities: dropped.slice(0, 6).map(entry => ({
        entity: entry.entity,
        declaredInRequest: entry.declaredInRequest,
        declaredInPayload: entry.declaredInPayload,
        missing: entry.missing.slice(0, 10),
      })),
      ...(dropped.length > 6 ? { andMore: dropped.length - 6 } : {}),
      note: 'A renamed field reads as a missing one here, so this is a list to read rather '
        + 'than a count to drive to zero. What it must not contain is a fact the product is '
        + 'supposed to record.',
    });
  }

  // Two questions about the role grants, in the order of how sure they are.
  //
  // The first needs no request at all — it is a spelling the runtime cannot honour — but it
  // sits below the `request` read above because that read is what returns early on a payload
  // derived without a brief, and a malformed grant is worth reporting in that case too. It
  // is checked against the payload alone, so it moves up here rather than into a branch.
  const dead = unevaluableGrants(payload);
  if (dead.length > 0) {
    findings.push({
      severity: 'warn',
      code: 'NOCODE_GRANT_NOT_EVALUABLE',
      detail: `${dead.length} role grant(s) are written in a spelling the runtime cannot `
        + 'evaluate. Each one is silently wrong at runtime and green in every static gate.',
      grants: dead.slice(0, 8),
      ...(dead.length > 8 ? { andMore: dead.length - 8 } : {}),
      why: '`allowed()` accepts a grant of `true`, `false`, a value containing `owner` or '
        + '`tenant`, or an expression `record.<field> == user.id`. `read: "own"` is none of '
        + 'them — it is what somebody writes after seeing `scope: "own"` — and it evaluates '
        + 'false for every row, so the role cannot read its own records either and the page '
        + 'ships empty. A `scope` value other than `own` / `tenant` fails the other way: it '
        + 'is ignored and the grant stays unscoped.',
      fix: 'Use one of the spellings that work: `{ read: true }` for everyone\'s rows, '
        + '`{ read: true, scope: "own" }` for the actor\'s own rows by creation, '
        + '`{ read: "record.<field> == user.subjectId" }` where the field points at the '
        + 'record the actor *is* (an assignee, a client, a coach — the one that keeps '
        + 'working when somebody else assigns the row to them), or '
        + '`{ read: "record.<field> == user.id" }` where the column really holds a user id. '
        + '`user.id` on a **relation** column is the trap: a relation holds the target '
        + "record's id, so the comparison is false on every row and only the `_ownerId` "
        + 'fallback survives — and that records who created the row, never who it was '
        + 'assigned to. 展开写法见 `references/derive-payload.md` 的「First: is the payload already written?」。',
    });
  }

  // The second is a judgment the payload cannot make on its own, so both halves have to be
  // true: the request says these records belong to one person, *and* some role can still
  // read all of them.
  //
  // `request` is passed to `unscopedReaders` now, and that argument is what lets an
  // `access: '*'` role be named — for the request-named entities only. Without it the check
  // was structurally blind to the shape that shipped a major: a dealer console's 报价存档 had
  // no role grant at all, so the only roles that could reach it were the two wildcard ones,
  // which `unscopedReaders` skipped outright. Two accounts read the same 12 rows and this
  // finding never fired. See the long note on `unscopedReaders`.
  // 请求的角色表说「不可审批 Offer」「仅可读被分配的面试」「仅本人请假单」,而 payload 给了。
  // 这是 `semantic-proof` 在 scaffold 之后会逐条判成 needs-ai 的同一批句子(它读同一份解析),
  // 也是验收会记成 major 的越权;在 payload 还能改的这一刻说出来,一轮 `redomain` 就省下了。
  // 只报角色行里**否定/收窄**子句被授了的那些;正向陈述(「全部 HR 数据读写」)不在这里判。
  const denials = roleDenialsContradicted(request, payload);
  if (denials.length > 0) {
    findings.push({
      severity: 'warn',
      code: 'NOCODE_ROLE_DENIAL_CONTRADICTED',
      detail: `${denials.length} 处请求的角色表说这个角色**做不到**的事,这份 payload 授了它:`
        + denials.map(row => `${row.roleId}「${row.clause}」— ${row.why}`).join('；'),
      rows: denials.slice(0, 12),
      fix: '审批类:把那条边的 `allowedRoles` 收到请求点名的审批角色,或把该角色在这个实体上的 '
        + '`transitions` 从 `true` 改成只列它能走的边的标签;只读类:去掉该角色在这个实体上的 '
        + 'create/update/delete;仅本人类:把 `read: true` 改成 `read: "record.<关系列> == user.subjectId"` '
        + '或 `scope: "own"`(角色要声明 `subject`)。 展开写法见 `references/derive-payload.md` 的「角色表说这个角色做不到的事，payload 不能授给它」。',
      why: '实测一份 HR 交付:请求写「HR User…不可审批 Offer」,payload 给 hr-user 的 JobOffer '
        + '`transitions: true`,于是 HR 专员按得动「批准」。契约门全绿 —— 没有一道门读过角色表的否定句;'
        + '`semantic-proof` 在 scaffold 之后把这一行判成 needs-ai,而 AI 修复轮对授权族无话可答。',
    });
  }
  const sentences = ownershipSentences(request);
  const readers = unscopedReaders(payload, request);
  const requestedPerPerson = entitiesRequestedPerPerson(payload, request);
  // Which of the request-named entities has row scope declared on it by **nobody**.
  //
  // Asked per entity and not contract-wide, and the difference is the case that lost the
  // major. That console *did* declare row scope — `record.branch == user.tenantId` on its
  // sales entity — so a contract-wide 「declares scope anywhere」 question answers yes and
  // says nothing about 报价存档, which had no grant at all and shipped every owner's rows to
  // every reader. Scope is per entity, so the question is per entity.
  //
  // Read off the same two facts `allowed()` uses — `SCOPE_VALUES`, and an expression on one
  // of `VERBS` — imported from `row-scope.mjs` rather than restated, so this cannot drift
  // away from the check above it.
  const roleDefinitions = Object.entries(payload?.roles?.roles ?? payload?.roles ?? {})
    .filter(([role, definition]) => role !== 'defaultRole' && definition
      && typeof definition === 'object')
    .map(([, definition]) => definition);
  const scopedSomewhere = entity => roleDefinitions.some(definition => {
    const policy = definition.entities?.[entity];
    if (!policy || typeof policy !== 'object') return false;
    return SCOPE_VALUES.has(policy.scope)
      || VERBS.some(verb => typeof policy[verb] === 'string' && policy[verb].trim() !== '');
  });
  const unscopedPerPerson = [...requestedPerPerson].filter(entity => !scopedSomewhere(entity));
  // 第二个来源:payload 自己的 View 标题。
  //
  // 上面那一路的前置是 `sentences.length > 0` —— 请求散文说过归属。而丢掉 D0 的那两份交付里
  // 散文一个字都没说,说这句话的是作者自己写下的 View 标题「我的事件」「我的分配事件」,判词
  // 逐字写着这两页「均返回全部事件」。所以这一路必须能**独立**开口,否则它要等的那个前置正是
  // 它要补的那个缺口。判据与它为什么只读标题、不放宽散文,写在 `row-scope.mjs` 的
  // `ownershipTitledSurfaces` 头上。
  const titled = ownershipTitledSurfaces(payload)
    .filter(row => !scopedSomewhere(row.entity));
  const titledEntities = [...new Set(titled.map(row => row.entity))];
  if ((sentences.length > 0 && readers.length > 0) || titled.length > 0) {
    // Loud when the request names an entity as one person's and **no role** declares row scope
    // on it: nothing downstream will narrow it, and every static gate stays green over the
    // result. That case is a block — see `note`; the rest stay warnings.
    const unsaid = unscopedPerPerson.length > 0 || titled.length > 0;
    findings.push({
      // `unsaid` 是 block,其余是 warn。分档的理由写在下面的 `note` 里:作者写了
      // `read: true` 可能正是对的,而一条 grant 都没写意味着契约对「谁的行」一个字都没答。
      severity: unsaid ? 'block' : 'warn',
      code: 'NOCODE_OWNERSHIP_SCOPE_MISSING',
      ...(unsaid ? {
        // 两个来源说的是同一件事，但**说这句话的人不同**，所以措辞要分开：一个是请求，
        // 一个是作者自己写下的页面标题。把标题那一路也说成「请求说」，作者会去请求里找一句
        // 不存在的话 —— 实测过一轮就是这么绕掉的。
        headline: '每人只看自己的：'
          + [
            unscopedPerPerson.length > 0
              ? `请求把 ${unscopedPerPerson.join(' / ')} 说成只属于某一个人`
              : '',
            titled.length > 0
              ? `这份 payload 自己有 ${titled.length} 个页面叫`
                + `${[...new Set(titled.map(row => `「${row.title}」`))].slice(0, 3).join('')}`
                + `，标题就是在说这一页只列本人的 ${titledEntities.join(' / ')}`
              : '',
          ].filter(Boolean).join('；')
          + '，而这份契约里**没有任何角色**在这些实体上声明过 `scope` —— 不是拼错，是一条都没有。'
          + '交付出去的结果是每个读得到它的角色都读到所有人的行，标题上写着「我的」的那一页'
          + '列出所有人的行，而每一道静态门都是绿的。',
      } : {}),
      detail: `The request describes records that belong to one person in ${sentences.length} `
        + `place(s), and ${readers.length} role(s) in this payload hold an unscoped `
        + '`read: true` — every row of those entities, including other people\'s.'
        + (unscopedPerPerson.length > 0
          ? ` No role declares row scope on ${unscopedPerPerson.join(' / ')} at all, so nothing `
            + 'narrows it: every role that can reach it reads every owner\'s rows.'
          : '')
        + (titled.length > 0
          ? ` ${titled.length} View(s) title themselves as one person's `
            + `(${[...new Set(titled.map(row => row.title))].slice(0, 4).join(' / ')}) over `
            + `${titledEntities.join(' / ')}, and no role scopes those either — the page `
            + 'promises 我的 in its own title and lists every owner\'s rows under it.'
          : ''),
      ...(titled.length > 0
        ? { surfacesTitledAsOnePersons: titled.slice(0, 8) }
        : {}),
      request: sentences.slice(0, 4).map(line => line.slice(0, 100)),
      ...(sentences.length > 4 ? { andMoreSentences: sentences.length - 4 } : {}),
      // The entities the request itself placed inside an ownership span, matched against the
      // payload's own `label` / `name`. Named separately from `roles` because this is the list
      // an author acts on, and because a role holding `access: '*'` reaches an entity it
      // declares no grant for — so the entity can be missing from every `roles` entry.
      ...(requestedPerPerson.size > 0
        ? { entitiesRequestNamesAsOnePersons: [...requestedPerPerson].slice(0, 8) } : {}),
      // The subset with no `scope` anywhere. This is the actionable list; the one above is
      // context, since an entity already scoped by some role needs nothing done to it.
      ...(unsaid ? { andNoRoleScopesThese: unscopedPerPerson.slice(0, 8) } : {}),
      roles: readers.slice(0, 6).map(entry => ({
        role: entry.role,
        label: entry.label,
        ...(entry.access === '*' ? { access: '*' } : {}),
        // Named separately because it is the actionable half: a role reading every row of a
        // table it also writes rows into is reading rows other people wrote.
        readsAndWrites: entry.alsoCreates.slice(0, 8),
        readsOnly: entry.entities.filter(name => !entry.alsoCreates.includes(name)).slice(0, 8),
      })),
      why: 'The server has resolved reads per row all along — the list endpoint filters '
        + 'through the same `allowed()` the mutations use, and the client draws or withholds '
        + 'each row\'s 编辑/删除 from `_canUpdate` / `_canDelete` stamped beside it. Nothing '
        + 'was missing except the contract saying so. Two acceptance reviews scored the '
        + 'result: 「客户可以读取全部训练、营养计划，未严格限定为自己的计划，存在隐私边界问题」 '
        + 'and 「客户却能看到排班、客户、账号、后台仪表盘等不属于自己的入口」. A third was scored '
        + 'a major: 报价存档 declared 「仅属于创建者」 in its own PRD, two different accounts read '
        + 'the same 12 rows with `identicalSets: true`, and writing two different owners into '
        + 'the seed changed nothing — because the contract said `scope` nowhere.',
      fix: 'On each grant that should be per-person, either add `scope: "own"` beside '
        + '`read: true` (matches on the `_ownerId` the server stamps at create, so it needs '
        + 'no field), or write `read: "record.<field> == user.id"` naming the entity\'s own '
        + 'relation to that person. Roles that legitimately see everything — an operator, an '
        + 'auditor, an admin — keep `read: true` and this stays reported rather than fixed.'
        + (unsaid
          ? ' An entity only a wildcard (`access: "*"`) role reaches needs an explicit grant '
            + 'written for it before a `scope` has anywhere to live: name the entity under '
            + 'that role\'s `entities` and put `{"read": true, "create": true, "scope": "own"}` '
            + 'on it. `access: "*"` grants every verb and carries no scope, so there is no '
            + 'entry for a `scope` to sit beside until one is written.'
          : '')
        + ' 展开写法见 `references/derive-payload.md` 的「First: is the payload already written?」。',
      doNot: 'Do not add `scope: "own"` to a shared catalogue to make this quiet. `scope` '
        + 'matches the `_ownerId` the server stamps at create; seeded rows carry '
        + '`system-initial-data`, so a catalogue scoped this way ships an **empty** list with '
        + 'every static gate green — the same failure shape as `read: "own"`, and worse than '
        + 'not narrowing at all. This names only the entities the request itself calls one '
        + 'person\'s, or that one of this payload\'s own View titles does — 「我的市场」 is a '
        + 'place and not a record kind, so it is deliberately not named here, and neither is '
        + 'anything the closed noun list cannot read as a record kind.',
      note: 'A warning on a small sample: calibrated over the 13 requests on disk, where both '
        + 'requests behind the reviews above fire and the other six distinct ones stay silent. '
        + 'A 个人中心 that is only a profile page reads the same as one that is not. Not a '
        + 'block, because a small team\'s shared ledger is a product where everybody reading '
        + 'every row is correct, and no property separates it from a leak.'
        + (unsaid
          ? ' —— 除了 `unsaid` 这一档,它是 block。上面那句话说的是「作者写了 `read: true`,'
            + '而那可能正是对的」;`unsaid` 说的是另一件事:这个实体上**一条 grant 都没有**,'
            + '所以 `scope` 连一个能待的位置都还没有。那不是一个可能正确的决定,是契约对'
            + '「谁的行」这一问一个字都没答,而请求自己点名了它属于某一个人。报价存档那条 '
            + 'major 正是这一档:两个账号读到同一批 12 行,`identicalSets: true`,把两个不同'
            + '的 owner 写进种子什么都没变。这一档拦得住,也过得去 —— 补一条写着 '
            + '`{"read": true, "scope": "own"}` 的 grant 就行,而这恰好是作者本来就要做的事。'
          : ''),
    });
  }

  return;
}

// 一条 `assignment` 规则把 `$user.id` 盖到一个 **relation** 列上——服务端每次 create 都拒。
//
// `applyCreatePolicyValues` 在写入前把 `effect.set` 里的每个洞填成 `actor.id`，
// 而 `relationWriteProblem` 紧接着要求关系列的值能解析成目标实体的一条真记录：
// 解析不到就是 `<field>: reference is unavailable`，400，什么都没写进去。
// 一个登录身份的 id 不是一条 Employee 记录的引用，所以这条规则覆盖到的每个角色、
// 每一次新建都失败——按钮在、权限在、字段在，静态门全绿。
//
// 实测（ar-SA 事件管理台）：`{"type":"assignment","entity":"Incident",
// "effect":{"set":{"reporter":"$user.id"}}}`。scaffold 生成的 `domain.behaviour.test.ts`
// 是唯一说话的那一个，而它是 `verify` 的最后一道门——先付了 scaffold、fixtures 和
// 一整轮人工种子评审，才看见「create 一条都写不进去」。
//
// 例外只有一个：这个关系指向的实体正是某个角色的 `subject`。那种产品里登录身份**就是**
// 那张表的一行，`actor.id` 解析得到，规则是对的。所以有 subject 绑定时降为 warn。
function assignmentStampsRelation(payload) {
  const entities = new Map((payload?.entities ?? [])
    .filter(entity => entity?.name)
    .map(entity => [entity.name, entity]));
  const subjectEntities = new Set(Object.values(payload?.roles?.roles ?? payload?.roles ?? {})
    .filter(definition => definition && typeof definition === 'object')
    .map(definition => definition?.subject?.entity)
    .filter(Boolean));
  const problems = [];
  for (const [id, rule] of Object.entries(payload?.rules?.assignment ?? {})) {
    if (rule?.type !== 'assignment') continue;
    const set = rule?.effect?.set;
    if (!set || typeof set !== 'object' || Array.isArray(set)) continue;
    const entity = entities.get(rule.entity);
    if (!entity) continue;
    for (const [name, value] of Object.entries(set)) {
      const field = (entity.fields ?? []).find(item => item?.name === name);
      if (field?.type !== 'relation') continue;
      if (typeof value !== 'string' || !value.startsWith('$user')) continue;
      problems.push({
        rule: id,
        entity: rule.entity,
        field: name,
        target: field.relationEntity ?? null,
        value,
        boundBySubject: subjectEntities.has(field.relationEntity),
      });
    }
  }
  return problems;
}

// 语言切换器把每一格都换成另一门语言 —— 除了作者没写的那几格。
//
// `contract-translation.ts` 读的槽位有十一个:`name`、`subtitle`、`entities`(含 `fields`
// 与 `optionLabels`)、`views`、`navigation`、`navigationGroups`、`metrics`、`roles`、
// `actions`、`transitions`、`charts`、`queries`、`reports`。而 `derive` 的多语言拒绝信里
// 只列了四个(`subtitle` / `entities` / `views` / `navigation`),`payload derive` 里一个字
// 都没有 —— 于是照着文档写出来的 payload 必然只翻四格。
//
// 实测(ar-SA 事件管理台,请求点名 ar + en):切到 English 之后导航条目与页面标题是英文,
// 而产品名、分组标题(「المتابعة العامة」)、仪表盘瓦片标签(「إجمالي البلاغات」)和角色名
// 全是阿拉伯语,同屏两种文字两种方向。rubric 的 D2.1 逐字问的就是「切换后导航、表单、状态和
// 反馈保持同义且无混杂」。
//
// 只报作者**有东西可翻**的那几格:payload 没写 `actions` 就不谈 `actions`。
function untranslatedSlots(payload) {
  const translations = payload?.translations;
  if (!translations || typeof translations !== 'object') return [];
  const has = value => Array.isArray(value) ? value.length > 0 : !!value;
  const navigationGroups = [...new Set((payload?.navigation ?? [])
    .map(entry => entry?.group).filter(Boolean))];
  const metricLabels = (payload?.views ?? []).flatMap(view => (view?.metrics ?? [])
    .map(metric => metric?.label).filter(Boolean));
  const transitionLabels = (payload?.entities ?? []).flatMap(entity => (entity?.fields ?? [])
    .flatMap(field => (field?.transitions ?? []).map(edge => edge?.label).filter(Boolean)));
  const optionCarriers = (payload?.entities ?? []).filter(entity => (entity?.fields ?? [])
    .some(field => (field?.options ?? []).length > 0));
  const roleIds = Object.keys(payload?.roles?.roles ?? payload?.roles ?? {})
    .filter(role => role !== 'defaultRole');
  const wanted = [
    ['name', has(payload?.name), 'the product name in the sidebar rail'],
    ['subtitle', has(payload?.subtitle), 'the line under the product name'],
    ['navigationGroups', navigationGroups.length > 0, `the ${navigationGroups.length} navigation heading(s) this payload declares`],
    ['metrics', metricLabels.length > 0, `the ${metricLabels.length} dashboard tile label(s)`],
    ['roles', roleIds.length > 0, `the ${roleIds.length} role name(s) the signed-in reader sees`],
    ['actions', (payload?.actions ?? []).length > 0, `the ${(payload?.actions ?? []).length} command button label(s)`],
    ['transitions', transitionLabels.length > 0, `the ${transitionLabels.length} state-move button label(s)`],
    ['charts', (payload?.views ?? []).some(view => (view?.charts ?? []).length > 0), 'the chart titles'],
    ['reports', (payload?.reports ?? []).length > 0, 'the report and column labels'],
  ];
  const findings = [];
  for (const [tag, table] of Object.entries(translations)) {
    if (!table || typeof table !== 'object') continue;
    const missing = wanted.filter(([key, present]) => present && !has(table[key])).map(([key, , what]) => ({ key, what }));
    // `optionLabels` 挂在实体下面,单独问一句。
    const entities = table.entities ?? {};
    const optionsMissing = optionCarriers
      .filter(entity => !entities[entity.name]?.optionLabels)
      .map(entity => entity.name);
    if (missing.length > 0 || optionsMissing.length > 0) {
      findings.push({ locale: tag, missing, ...(optionsMissing.length > 0 ? { optionLabelsMissing: optionsMissing.slice(0, 6) } : {}) });
    }
  }
  return findings;
}

// `derived: { type: "formula", … }` 写法**一个读者都没有**。
//
// `payload derive` 的 shape 那一行把 `derived?` 列在字段键里,于是照着文档写出来的是
// `derived: { type: "formula", formula: "subtotal * 0.16" }`。而 `compileField`
// (`domain-plan.mjs`)读的是三样别的东西:字符串 `formula`、对象 `rollup`、以及布尔
// `derived === true`。一个对象三样都不是 —— 连 `derived: true` 这个标记都不会被打上。
//
// 结果:那一列编译成一个普通的可空数字列,播种器往里写一个造出来的数,页面照着印。
// 实测一份五金店 POS:`iva` 声明 `subtotal * 0.16`,`subtotal` 是 1200,页面上的 IVA 是
// **2830** —— 而那道题的验收场景第 9 条逐字写着「主页产品列表的 16% 税额计算正确」。
// 契约里 `derived` 那个对象原样躺着,`final-app-definition.json` 里看得见,
// `domain-plan.json` 里没有,所有静态门都是绿的。
//
// 报成 block 而不是替作者改写:`derived: true` 是另一件事(「这一列由服务端写」),
// 把对象猜成哪一种都可能猜错。这里只说清楚该写哪个键。
function inertDerivedDeclarations(payload) {
  const problems = [];
  for (const entity of payload?.entities ?? []) {
    for (const field of entity?.fields ?? []) {
      const derived = field?.derived;
      if (!derived || typeof derived !== 'object' || Array.isArray(derived)) continue;
      const kind = String(derived.type ?? '');
      problems.push({
        entity: entity.name,
        field: field.name,
        declared: derived,
        reads: kind === 'rollup' ? 'rollup' : (kind === 'formula' ? 'formula' : null),
        rewrite: kind === 'rollup'
          ? { rollup: { entity: derived.entity ?? '<子实体>', via: derived.via ?? '<关系字段>',
              aggregate: derived.aggregate ?? 'sum', field: derived.field ?? '<被汇总的列>' } }
          : (kind === 'formula'
            ? { formula: derived.formula ?? '<这条记录自己的列之间的算式>' }
            : null),
      });
    }
  }
  return problems;
}

// 查询 id 会被改名,而引用它的视图不会跟着走。
//
// `queries[].id` 和 `views[].id` 一样被规范成 kebab-case ascii —— 一个中文 id 变成
// `idea-query` / `api` 这类名字。视图 id 被改名时导航是跟着改的(`defaults.viewIds` 还会
// 报出来),查询这一侧没有对称处理:`views[].query` 里的原名原样留着,于是 `derive` 在下一层
// 答 `DERIVE_INVALID: view … reads query "未分析想法", which this payload does not declare`。
//
// 实测代价是一次往返:改名发生在编译里,而作者手上的 payload 看起来完全自洽。
//
// —— 但「id 不是 kebab-case」并**不足以**推出下游会拒。两个引用点的解析规则不一样,而这里
// 从前对两边用同一条 `KEBAB_ID` 判据,于是对视图那一侧报出了一整类假拒绝。逐个实跑下游确认
// 过(`normalizeContractEntries` → `assertQueryReferences`,复刻 `derive-domain.mjs:3620`
// 的真实顺序):
//
//   `queries[].id: "open_tickets"` + `views[].query: "open_tickets"`   → **不 throw**
//   `queries[].id: "residentVehicles"` + 同拼引用                       → **不 throw**
//   `queries[].id: "未分析想法"` + 同拼引用                              → throw
//
// 前两种不 throw 的理由写在 `contract-commands.mjs:291` 的 `assertQueryReferences` 里:
// 它对**引用侧也补一次 `asciiSlug`**,`open_tickets` 和编译出来的 `open-tickets` 因此对得上,
// 而且它就地把 `view.query` 改写成解析后的 id。一次假拒绝就是作者一次重来,所以视图这一侧
// 只在 `asciiSlug` 之后**仍然**落不到任何编译后 id 时才报 —— 中文 id 就是那一种。
//
// 度量那一侧照旧全报,而且它是真的:`open-shell.mjs:97` 的 `declaredMetricQuery` 用
// `candidate?.id === metric.query` **只按字面**比编译后的名单,一次 slug 都不补。实测一份
// `queries[].id: "open_tickets"` + `metrics[].query: "open_tickets"` 的载荷:编译后 query id
// 是 `open-tickets`,`projectContract` 投影出来的 metric 是
// `{"label":"未处理数","entity":"Ticket","aggregate":"count"}` —— `query` 键整个消失,瓦片
// 改数全表,而标签还是作者写的那一句。derive 自己那条 `metric-query-undeclared` 拦不住它:
// 它比的是**未编译**的 `payload.queries`,同拼引用在那里是命中的。
//
// 两个站点共用的前提是「引用**字面命中**某个已声明的拼法」——也就是「这个查询存在,只是它的
// 名字被改了」。引用谁都命不中(纯手误)不是这一条:视图那种由 `payload-shape.mjs` 的
// `NOCODE_VIEW_QUERY_UNDECLARED` 说(它主动把字面命中的情形让给这里),度量那种由 derive 的
// `metric-query-undeclared` 说。三条判据各管一段,不重叠。
const SLUG = /^[a-z0-9][a-z0-9-]*$/u;

/** `contract-commands.mjs:12` 的 `asciiSlug`,逐字复刻。 */
function asciiSlug(name) {
  const ascii = String(name ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-+|-+$/gu, '');
  return SLUG.test(ascii) ? ascii : null;
}

/**
 * 编译后的查询名单:`{ spelled, id }[]`。
 *
 * 逐字复刻 `normalizeContractEntries`(`asciiSlug(id)` → `asciiSlug(label)` →
 * `<entity>-query` → `query-<序号>`,撞名补 `-2`)。比只判 `KEBAB_ID` 多认出的那一种是撞名:
 * 两个 id 编成同一个 slug 时,第二个变成 `…-2`,而它的引用照旧写着原名。
 */
function compiledQueryEntries(queries) {
  const taken = new Set();
  const compiled = [];
  for (const [index, entry] of (Array.isArray(queries) ? queries : []).entries()) {
    const item = typeof entry === 'string' ? { label: entry } : (entry ?? {});
    const entity = item.entity ?? item.source ?? null;
    const base = asciiSlug(item.id)
      ?? asciiSlug(item.label)
      ?? (entity ? `${asciiSlug(entity)}-query` : `query-${index + 1}`);
    let id = base;
    for (let suffix = 2; taken.has(id); suffix += 1) id = `${base}-${suffix}`;
    taken.add(id);
    compiled.push({ spelled: String(item.id ?? ''), id });
  }
  return compiled;
}

function renamedQueryReferences(payload) {
  const compiled = compiledQueryEntries(payload?.queries);
  if (compiled.length === 0) return [];
  const compiledIds = new Set(compiled.map(row => row.id));
  // 作者按字面写下的那些拼法。引用命不中其中任何一个就不是「改名」,是手误 —— 别人报。
  const spelled = new Set(compiled.map(row => row.spelled).filter(Boolean));
  const referencing = new Map();
  const note = (id, where) => {
    const rows = referencing.get(id) ?? [];
    rows.push(where);
    referencing.set(id, rows);
  };
  for (const view of payload?.views ?? []) {
    const viewRef = typeof view?.query === 'string' ? view.query : null;
    // 视图侧:字面比,比不中再按 `asciiSlug` 比一次 —— `assertQueryReferences` 就这么做。
    if (viewRef && spelled.has(viewRef) && !compiledIds.has(viewRef)) {
      const slug = asciiSlug(viewRef);
      if (!slug || !compiledIds.has(slug)) note(viewRef, `${view?.id ?? '?'}`);
    }
    // 度量侧:只按字面比 —— `declaredMetricQuery` 就这么做,一次 slug 都不补。
    for (const metric of view?.metrics ?? []) {
      const ref = typeof metric?.query === 'string' ? metric.query : null;
      if (!ref || !spelled.has(ref) || compiledIds.has(ref)) continue;
      note(ref, `${view?.id ?? '?'} (metric ${metric?.id ?? metric?.label ?? ''})`);
    }
  }
  return [...referencing.entries()].map(([id, views]) => ({ query: id, referencedBy: views }));
}

// `where` 的两种拼法,各自只认一种形状;错拼的那一种编译得过、静默为空。
//
// `queries[].where` 在运行时是 `conditionMatches(definition.where, record)` 读的一句
// `record.<field> <op> <literal>` 表达式,contract-runtime.ts 对非字符串恒答 false;
// `rollup.where` 是 rollup-fields.ts 的 `rollupWhere` 读的 `{ field, equals|in|notIn|gt|gte|lt|lte }`,
// 没有 `field` 或一个判据都没有就整条丢掉 —— 那条合计退回「每一行都算」。
export function unreadableWhereClauses(payload) {
  const found = [];
  for (const query of payload?.queries ?? []) {
    const where = query?.where;
    if (where === undefined || where === null) continue;
    if (typeof where !== 'string' || where.trim() === '') {
      found.push({ at: `queries.${query?.id ?? '?'}.where`, given: typeof where === 'object' ? JSON.stringify(where).slice(0, 120) : String(where), expects: 'expression string' });
    }
  }
  const BOUNDS = ['equals', 'in', 'notIn', 'gt', 'gte', 'lt', 'lte'];
  for (const entity of payload?.entities ?? []) {
    for (const field of entity?.fields ?? []) {
      const where = field?.rollup?.where;
      if (where === undefined || where === null) continue;
      const shaped = where && typeof where === 'object' && !Array.isArray(where)
        && typeof where.field === 'string' && where.field !== ''
        && BOUNDS.some(key => where[key] !== undefined);
      if (!shaped) {
        found.push({ at: `${entity?.name ?? '?'}.${field?.name ?? '?'}.rollup.where`, given: typeof where === 'object' ? JSON.stringify(where).slice(0, 120) : String(where), expects: '{ field, equals | in | notIn | gt | gte | lt | lte }' });
      }
    }
  }
  return found;
}

// 动作级的 `values` 没有执行者:只有 workflow 步骤里的 update_record/create_record 会写值。
export function actionValuesNothingExecutes(payload) {
  return (payload?.actions ?? [])
    .filter(action => action && typeof action === 'object' && action.values && typeof action.values === 'object'
      && String(action.type ?? '') !== 'run_workflow')
    .map(action => ({ id: action.id ?? '?', entity: action.entity ?? '?', type: action.type ?? '?', values: Object.keys(action.values) }));
}

// 顶层 `defaultRole` 只有在 `roles` 是包装形 `{ defaultRole, roles }` 时才有意义;`roles` 写成
// 按 id 的映射时,那个键没有任何读者,默认角色静默落成第一个声明的角色。
// subject 角色的 `read: true` 会被编译器改写成「只看自己」。
//
// `domain-plan.mjs` 的 `scopeSubjectRoleReads`:角色声明了 `subject: { entity: E }` 时,凡是带一个
// `relation → E` 字段的实体,该角色上的 `read/update/delete: true` 都被改写成
// `record.<rel> == user.subjectId`。对订单、预约这类「本人的记录」是对的;对**公开列表**是错的:
// 一份 C 端市场(Anuncio.cliente → Cliente)把 `read: true` 写给客户角色,编译出来每个客户只看得到
// 自己的广告,市场空了,静态门全绿,验收测试第一次跑才红。这里把会被改写的格子列出来,作者要么
// 接受(本人记录),要么写 `subject.bindRelations: false` 并自己写表达式,要么给公开表写显式 `true`
// 以外的读法。report-only:改写本身是对的默认,错的是没人说。
// 角色**是**这张表里的一行，却拿到了整张表的 `read: true`。
//
// 这是 `scopeSubjectRoleReads` 唯一**不**替作者收窄的一格，而且是有意的：没声明这张表的授权
// 时，编译器补一句 `read: 'record.id == user.subjectId'`（「可以读自己是的那一行」，它自己的
// 注释解释过 —— 少了它，每个引用主体实体的关系标签都要 403）；而**声明了**的授权原样保留，
// 因为「公开目录」是个正当的产品决定，平台不该替作者推翻它。
//
// 于是这一格的两种意思写出来一模一样，而它们差着一整张表的私人数据：
//   `read: true`                          → 每个人都能读到**所有人**的行
//   `read: 'record.id == user.subjectId'`  → 每个人只读到自己那一行
//
// 实测一份 AI SaaS 交付：`guest` 与 `member` 的 `subject` 都是 `User`，两个角色都拿着
// `User: { read: true }`。游客打开 `/users` 读到全部 10 个人的邮箱与积分余额 —— 只读，
// 但那是这张表里每个人的联系方式。三道门全绿：契约自洽（作者确实这么声明了），`smoke` 按
// 契约验权也是对的，`judge --business` 同理。没有任何一处会说「你可能不是这个意思」。
//
// 所以这里只报不拦：一个 `read: true` 的员工通讯录是对的，一个 `read: true` 的账号表不是，
// 而这两者的区别只有作者知道。把两种拼法和这张表会暴露的列名一起说出来，让他挑。
export function subjectSelfReadsUnscoped(payload) {
  const roles = payload?.roles?.roles && typeof payload.roles.roles === 'object' ? payload.roles.roles : payload?.roles;
  if (!roles || typeof roles !== 'object' || Array.isArray(roles)) return [];
  const entities = Array.isArray(payload?.entities) ? payload.entities : [];
  const out = [];
  for (const [roleId, role] of Object.entries(roles)) {
    if (roleId === 'defaultRole' || !role || typeof role !== 'object') continue;
    const subject = role.subject && typeof role.subject === 'object' ? role.subject : null;
    const subjectEntity = typeof subject?.entity === 'string' && subject.entity !== '' ? subject.entity : null;
    // `bindRelations: false` 是「这个角色不按本人收窄」的总开关，编译器在函数第一行就据此
    // 整条返回。作者已经说过话了，这里不必再说一遍。
    if (!subjectEntity || subject.bindRelations === false) continue;
    const grants = role.entities && typeof role.entities === 'object' ? role.entities : {};
    const grant = grants[subjectEntity];
    if (!grant || typeof grant !== 'object' || Array.isArray(grant)) continue;
    // 只认裸的 `true`。作者自己写了表达式（无论哪一种）就是他已经想过这一格了。
    const verbs = ['read', 'update', 'delete'].filter(verb => grant[verb] === true);
    if (!verbs.includes('read')) continue;
    const entity = entities.find(item => item?.name === subjectEntity);
    const primary = typeof entity?.primaryField === 'string' ? entity.primaryField : null;
    const exposes = (Array.isArray(entity?.fields) ? entity.fields : [])
      .filter(field => field?.name && field.name !== primary)
      .map(field => field.label || field.name)
      .slice(0, 8);
    out.push({ role: roleId, entity: subjectEntity, verbs, exposes });
  }
  return out;
}

export function subjectReadsNarrowed(payload) {
  const roles = payload?.roles?.roles && typeof payload.roles.roles === 'object' ? payload.roles.roles : payload?.roles;
  if (!roles || typeof roles !== 'object' || Array.isArray(roles)) return [];
  const entities = Array.isArray(payload?.entities) ? payload.entities : [];
  const out = [];
  for (const [roleId, role] of Object.entries(roles)) {
    if (roleId === 'defaultRole' || !role || typeof role !== 'object') continue;
    const subjectEntity = role.subject && typeof role.subject === 'object' ? role.subject.entity : null;
    if (typeof subjectEntity !== 'string' || subjectEntity === '' || role.subject.bindRelations === false) continue;
    const grants = role.entities && typeof role.entities === 'object' ? role.entities : {};
    for (const [entityName, grant] of Object.entries(grants)) {
      if (entityName === subjectEntity || !grant || typeof grant !== 'object' || grant.parentScope) continue;
      const entity = entities.find(item => item?.name === entityName);
      const pointing = (entity?.fields ?? []).filter(field => field?.type === 'relation' && field?.relationEntity === subjectEntity).map(field => field.name);
      // 与 `domain-plan.mjs` 的 `scopeSubjectRoleReads` 同一条:`actorFields` 点名了哪几列代表本人,
      // `[]` 就是「没有一列是本人」,读侧不收窄,这里也不报。
      const links = Array.isArray(grant.actorFields) ? pointing.filter(field => grant.actorFields.includes(field)) : pointing;
      if (links.length === 0) continue;
      const verbs = ['read', 'update', 'delete'].filter(verb => grant[verb] === true);
      if (verbs.length === 0) continue;
      out.push({ role: roleId, entity: entityName, verbs, via: links, becomes: links.map(field => `record.${field} == user.subjectId`).join(' || ') });
    }
  }
  return out;
}

export function misplacedDefaultRole(payload) {
  const declared = payload?.defaultRole;
  if (typeof declared !== 'string' || declared === '') return null;
  const roles = payload?.roles;
  if (!roles || typeof roles !== 'object' || Array.isArray(roles)) return null;
  const wrapped = roles.roles && typeof roles.roles === 'object' && !Array.isArray(roles.roles);
  if (wrapped) return null;
  const ids = Object.keys(roles);
  if (!ids.includes(declared)) return null;
  return { declared, fallsBackTo: ids[0] };
}

// 命令要去的状态，机器到不了。
//
// 判据是 forge 自己的 `unreachableCommandTargets`，原封不动借过来对 `{ app: payload }` 跑一遍：
// 一条 action 的 workflow 把记录 `set_state` 到某个值，而那个字段的 `transitions` 里没有这一步，
// 服务端只能答 `400 Invalid action state transition`。它要的三样东西——`actions`、workflow 的
// `set_state` 步骤、实体字段的 `transitions`——payload 上全都有，所以这里跑的和 verify 那里跑的
// 是同一份代码、同一批句子，只是早了一次 scaffold。重写一份判据是这个文件反复警告过的那件事。
//
// 没有 `actions` 就没有命令可查，也就不打扰；forge 解析不到同样返回空，而不是猜一个。
async function unreachableStateCommands(payload) {
  if ((payload?.actions ?? []).length === 0) return [];
  return contractDefect(payload, 'unreachableCommandTargets');
}

// 工作流的 `$record.<列>` 指向触发实体根本没声明的那一列。
//
// 兄弟那两条判据都问不到这一格：`unwritableWorkflowRecords` 问的是「目标实体的必填列，这一步
// 给没给」——键**在**，所以它闭嘴；`unresolvableWorkflowValues` 读的是 `{{ }}` 管道那一族，
// 而这里的写法是平的 `"$record.nextAction"`。于是替换解析成空串，键在、值没有，服务端在插入
// 那一刻按必填拒绝。
//
// 实测一份 PT COMEX 交付：`record_created` 触发在 `BusinessCase` 上，`create_record` 往
// `Notification` 写 `summarySnapshot: "$record.nextAction"`，而 `nextAction` 是 `ImportOrder`
// 的列，`BusinessCase` 没有。载荷期两道 workflow 判据全程沉默，`derive` ok、`scaffold` ok，
// 直到 `verify` 的 `product-tests` 打出 `Error: Notification.summarySnapshot is required` ——
// 一个操作者根本没在编辑的实体上的字段名。那一轮为此付了一整趟 `redomain`。
//
// 源永远是**触发的那条记录**，`create_record` 往别处写也一样：`$record.` 读的是触发实体。
// 系统列不算缺（每条记录都带 `id` / `version` / `createdAt` / `updatedAt` / `ownerId` /
// `tenantId`），`$user.` 与 `$now` 不是这条的事。
const RECORD_REFERENCE = /\$record\.([A-Za-z_][A-Za-z0-9_]*)/gu;
const SYSTEM_COLUMNS = new Set(['id', 'version', 'createdat', 'updatedat', 'ownerid', 'tenantid']);

export function workflowRecordFieldsUnknown(payload) {
  const entities = Array.isArray(payload?.entities) ? payload.entities : [];
  const fieldsOf = new Map(entities.map(entity => [entity?.name,
    new Set((Array.isArray(entity?.fields) ? entity.fields : [])
      .map(field => String(field?.name ?? '')).filter(Boolean))]));
  const requiredOf = new Map(entities.map(entity => [entity?.name,
    new Set((Array.isArray(entity?.fields) ? entity.fields : [])
      .filter(field => field?.required === true)
      .map(field => String(field?.name ?? '')).filter(Boolean))]));
  const out = [];
  for (const workflow of Array.isArray(payload?.workflows) ? payload.workflows : []) {
    const source = workflow?.trigger?.entity;
    const declared = fieldsOf.get(source);
    // 触发实体不在这份载荷里，就没有名单可比 —— 那是别的判据的事，不是这条的。
    if (!declared) continue;
    for (const step of Array.isArray(workflow?.steps) ? workflow.steps : []) {
      const values = step?.values && typeof step.values === 'object' ? step.values : null;
      if (!values) continue;
      // `create_record` 写别的实体，`update_record` 写触发实体自己。必填与否要按被写的那张表问。
      const target = step?.type === 'create_record' ? step?.entity : source;
      for (const [column, expression] of Object.entries(values)) {
        if (typeof expression !== 'string') continue;
        for (const match of expression.matchAll(RECORD_REFERENCE)) {
          const named = match[1];
          if (declared.has(named) || SYSTEM_COLUMNS.has(named.toLowerCase())) continue;
          out.push({
            workflow: workflow?.id ?? '',
            step: step?.id ?? '',
            source,
            reference: `$record.${named}`,
            writes: `${target ?? '?'}.${column}`,
            // 落在必填列上的那些，是 `verify` 的 `product-tests` 等下会逐字打出来的红。
            required: (requiredOf.get(target) ?? new Set()).has(column),
          });
        }
      }
    }
  }
  return out;
}

// 同一个模块里紧挨着导出的另外两个 workflow 判据，成组调用而不是点名一个。
//
// 一趟实测付了 **5 轮 redomain**：每轮 `derive` 都答 `status: ok`，紧随的 `verify` 又被
// `contract-defects` 门拦住，而拦住它的每轮都是**换了一层**的同源缺陷 ——
// `unresolvableWorkflowValues` 17 条 → 同判据换来源 9 条 → `unwritableWorkflowRecords`
// 1 条 → 过。17→9→1→0 不是无效重试，是一次只报一层。
//
// 这三个判据同源同形：入参都是 `{ app }`，读的都是这份 payload 自带的
// `entities[].fields` 与 `workflows[].steps[].values`，没有一个需要编译后的契约。所以这里
// 是补调用点，不是新写判据 —— 判据本身仍然只有 forge 那一份，误报和 verify 那边逐字相同。
//
// `unreachableCommandTargets` 单独留在上面，因为它的前提是 `actions`（一条命令都没有就没有
// 命令可查），而这两条的前提是 `workflows` —— 一份只有 `record_created` 触发器、没有任何
// action 的 payload 照样能写坏工作流值。
const WORKFLOW_DEFECTS = Object.freeze([
  {
    predicate: 'unresolvableWorkflowValues',
    code: 'NOCODE_WORKFLOW_VALUES_UNRESOLVABLE',
    detail: (count) => `${count} 条工作流写入值解析不出来——`
      + '值表达式引用的源字段目标实体没声明，或者管道函数运行时没有。'
      + '洞解析成空而不是解析成它自己的语法，所以症状是一列空白，没有人能把它追回那个拼写。'
      + '这不是预测，是 `nocode verify` 的 `contract-defects` 门等下会逐字打出来的同一批句子。',
    fix: '在目标实体上补这些字段，或者把 `{{ }}` 里的 `$record.<field>` 改成该实体真的声明了的'
      + '那一列。写入的是 `image` / `url` / `file` / `video` 列时，值必须是一个地址，不是一个 id。 展开写法见 `references/derive-payload.md` 的「Durable state-change records」。',
  },
  {
    predicate: 'unwritableWorkflowRecords',
    code: 'NOCODE_WORKFLOW_RECORD_UNWRITABLE',
    detail: (count) => `${count} 条工作流创建的记录服务端插不进去——`
      + '目标实体某个 required 的列，这一步不给、也没有别的东西替它填。'
      + '而操作者看到的不是「命令失败」：前面的步骤已经跑过了，状态动了，'
      + '报出来的却是一个他根本没在编辑的实体上的字段名。',
    fix: '在 `create_record` 步骤的 `values` 里补上这些列，或者把它们在目标实体上的 `required` '
      + '去掉——如果这条记录本来就是工作流凭空造的，那这一列没有人能填。'
      + '（`autonumber`、带 `default` 的列、以及 `record_created` 工作流会盖的列不算缺。） 展开写法见 `references/derive-payload.md` 的「Durable state-change records」。',
  },
  {
    predicate: 'malformedWorkflowRecipients',
    code: 'NOCODE_WORKFLOW_RECIPIENTS_UNRESOLVABLE',
    detail: (count) => `${count} 条工作流的 \`recipients\` 服务端解析不出来——`
      + '点名的角色没有 `subject: { entity, roleField }`，或 `field` 不是指向那个账号实体的关系列。'
      + '它不是「通知没发出去」：解析发生在触发它的那条迁移**同一个事务**里，于是整条迁移被拒、'
      + '记录留在原地，操作者在交付对话框上读到的是一句关于 workflow recipients 的 400。'
      + '实测一份检验科交付：交付结果这条黄金流程整个走不通，验收判成 blocker。',
    fix: '`recipients.role` 指向声明了 `subject: { entity, roleField }` 的角色，`recipients.field` '
      + '指向被创建实体上目标为该 subject 实体的 `relation` 列。角色没有 subject 就没有可寻址的人：'
      + '给它一个，或去掉 `recipients`、把收件人用 `$record.<关系列>` 写进 `values`。 '
      + '展开写法见 `references/derive-payload.md` 的「Durable state-change records」。',
  },
]);

// 一条判据崩了，不该让另外一百多条一起消失。
//
// 这条包装是从一次实测里长出来的:一份把 `transitions` 写成对象（而不是
// `[{from,to}]`）的载荷让 `approverCollectedAsText` 抛 `object is not iterable`，
// 于是 `derivePrecheck` 整个抛出。它是在第二十几条判据之后崩的 —— 前面所有 finding
// 全部丢失，而 `nocode.mjs` 的调用点没有 try，所以作者看到的是一段 stack trace，
// 不是「你的 transitions 形状不对」。一个专门用来检查载荷缺陷的工具，被一份有缺陷的
// 载荷搞崩,并且把它已经查出来的东西一起带走。
//
// 崩溃本身报成一条 `block`:它不是警告。判据没跑完就意味着这一轮的「全绿」是假的，
// 而这正是这个仓库反复吃亏的那种假绿 —— 区别只在于这次它有名字。
export async function derivePrecheck(root, payloadText, options = {}) {
  const findings = [];
  try {
    await collectPrecheckFindings(findings, root, payloadText, options);
  } catch (error) {
    findings.push({
      severity: 'block',
      code: 'NOCODE_PRECHECK_CRASHED',
      detail: `判据在跑到一半时抛了异常：${error?.message ?? error}。`
        + `崩溃之前已经查出 ${findings.length} 条，之后的判据一条都没跑。`,
      why: '这一轮没有「全绿」可言 —— 判据根本没跑完。最常见的成因是载荷里某个键的**形状**'
        + '和判据预期的不一样（把数组写成了对象，或反过来），而判据在读它时才发现。'
        + '实测过一次：`transitions` 写成 `{ from: [to] }` 而不是 `[{ from, to }]`，'
        + '`derive` 直接抛 `object is not iterable`，作者读到的是一段 stack trace。',
      // `stack` 排在 `fix` 前面是有原因的:`fix-points-to-doc-section` 那道元测试按「下一个
      // 同级键」切出整段 fix,而它的终止符名单里没有 `stack` —— 排在后面会让它把这一行也
      // 吃进去,于是「文档引用在不在 fix 末尾」问的就不是同一段文本了。
      stack: String(error?.stack ?? '').split('\n').slice(0, 4).join('\n'),
      fix: '按报错里的函数名找到那条判据读的键，对照文档确认它的形状。'
        + '形状对了这条就消失，而它之后那些没跑到的判据也会开口。'
        + ' 展开写法见 `references/derive-payload.md` 的「Durable state-change records」。',
    });
  }
  return findings;
}

// An authored `visualSystem` that will not compile, said here rather than lost at scaffold.
//
// `create-vite-app.mjs` compiles the recommendation into `client/src/business-theme.css`
// inside a `try`, and its `catch` re-throws **only** when the mode is `compile-tokens`.
// Every other mode — including the `recommendation-advisory` a derived pack gets —
// swallows it: no theme file, no warning, `scaffold` exits 0, and the product ships
// without the 50 `--business-color-*` / `--business-status-*` variables `status-tone.tsx`,
// `design-system.ts` and the rail palette all read. The whole palette layer, gone quietly.
//
// Measured while authoring one: the recommendation wanted typography roles
// `display | body | utility` and the payload wrote `mono` — the name the *resolver* uses
// internally for the same stack. One wrong word, and the product lost its entire theme
// with every gate green. The compiler's own message names the reason exactly, so this
// runs it here, where the payload can still be edited, and prints what it said.
//
// Only fires on an authored `visualSystem`: a payload that declares none takes the
// resolver's, which is built to compile by construction.
async function visualSystemDefects(payload) {
  if (!payload?.visualSystem) return [];
  let compileThemeCss;
  try {
    const root = await sharedAssetsRoot();
    ({ compileThemeCss } = await import(`file://${path.join(root, 'scripts/compile-theme.mjs')}`));
  } catch {
    return [];
  }
  if (typeof compileThemeCss !== 'function') return [];
  try {
    compileThemeCss({ sourceName: payload.name ?? 'authored', visualSystem: payload.visualSystem },
      { locale: payload.locale ?? null });
    return await unfetchedFontFamilies(payload);
  } catch (error) {
    return [{
      severity: 'error',
      code: 'NOCODE_VISUAL_SYSTEM_UNCOMPILABLE',
      detail: `the authored \`visualSystem\` does not compile: ${error.message}`,
      fix: 'Five `colorTokens` — `canvas`, `surface`, `text`, `accent`, `border` — each a '
        + '`#rrggbb`; three `typography` roles — `display`, `body`, `utility` (**not** `mono`); '
        + '`density` one of compact|spacious|airy and `radius` one of sharp|small|medium|soft. '
        + 'Drop the key entirely to take the resolver\'s palette, which always compiles. '
        + '展开写法见 `references/derive-payload.md` 的「产品自己的调色板与字体：`visualSystem`」。',
      why: 'scaffold compiles this into `client/src/business-theme.css` inside a `try` whose '
        + '`catch` only re-throws for `compile-tokens` mode. A derived pack is '
        + '`recommendation-advisory`, so the throw is swallowed: no theme file, no message, '
        + 'exit 0, and every `--business-color-*` variable in the product is undefined.',
    }];
  }
}

// A declared family that compiles but is never fetched.
//
// `compileFontLinks` only emits a `<link>` for families in `GOOGLE_FONT_FAMILIES` (53 of
// them, curated). A stack naming anything else still compiles — it has a comma and a
// generic fallback, which is all `compileFontStack` asks — so the CSS variable carries a
// family the browser was never given, every glyph renders in the next entry of the stack,
// and nothing anywhere says so. Measured on a restaurant site that declared `Nunito` for
// body and utility: the theme compiled, the link block held only `Playfair Display`, and
// the body text was the system sans. The neighbouring family `Nunito Sans` *is* on the
// list, which is what makes this quiet rather than obvious.
//
// A warning, not an error: an unlisted family is a legal way to say「先用系统字体」, and
// the first entry of the stack is also where a self-hosted face would go.
async function unfetchedFontFamilies(payload) {
  const roles = Array.isArray(payload?.visualSystem?.typography) ? payload.visualSystem.typography : [];
  if (roles.length === 0) return [];
  let families;
  try {
    const root = await sharedAssetsRoot();
    const source = await readFile(path.join(root, 'scripts/compile-theme.mjs'), 'utf8');
    const at = source.indexOf('GOOGLE_FONT_FAMILIES = new Set(');
    if (at < 0) return [];
    families = new Set([...source.slice(at, source.indexOf(']);', at)).matchAll(/"([^"]+)"/gu)]
      .map(match => match[1]));
  } catch {
    return [];
  }
  if (families.size === 0) return [];
  const unfetched = [];
  for (const role of roles) {
    const stack = typeof role?.family === 'string' ? role.family : '';
    const first = stack.split(',')[0]?.trim().replace(/^["']|["']$/gu, '') ?? '';
    if (first === '' || families.has(first)) continue;
    // A generic keyword as the first entry is a deliberate "use the system stack".
    if (/^(?:ui-)?(?:sans-serif|serif|monospace|system-ui|cursive|fantasy)$/iu.test(first)) continue;
    unfetched.push({ role: role?.role ?? '(unnamed)', family: first });
  }
  if (unfetched.length === 0) return [];
  return [{
    severity: 'warn',
    code: 'NOCODE_FONT_FAMILY_NOT_FETCHED',
    detail: `${unfetched.length} declared font famil(y/ies) compile but are never loaded: `
      + `${unfetched.map(entry => `${entry.role}=${entry.family}`).join('、')}`,
    fix: 'Name a family `compileFontLinks` knows (`GOOGLE_FONT_FAMILIES` in '
      + 'assets/manus-web-dev/scripts/compile-theme.mjs — e.g. `Nunito Sans` rather than '
      + '`Nunito`), or leave the stack starting at a generic keyword so the fallback is the '
      + 'declaration rather than an accident. '
      + '展开写法见 `references/derive-payload.md` 的「产品自己的调色板与字体：`visualSystem`」。',
    why: 'the family reaches `--business-font-*` either way, so the theme gate passes and the '
      + 'page renders the *next* entry of the stack. Nothing else in the pipeline compares the '
      + 'declared family against the ones actually fetched.',
  }];
}

async function workflowDefects(payload) {
  if ((payload?.workflows ?? []).length === 0) return [];
  const findings = [];
  for (const { predicate, code, detail, fix } of WORKFLOW_DEFECTS) {
    const problems = await contractDefect(payload, predicate);
    if (problems.length === 0) continue;
    findings.push({
      severity: 'warn',
      code,
      detail: detail(problems.length),
      problems: problems.slice(0, 8),
      ...(problems.length > 8 ? { andMore: problems.length - 8 } : {}),
      fix,
      why: '判据是 forge 自己的 `contract-defects.mjs` 那一份，原封不动借过来对 `{ app: payload }` '
        + '跑一遍——和 verify 那道门跑的是同一份代码、同一批句子，只是早了一次 scaffold。'
        + '一趟实测的行政管理运行，这三层缺陷（写入值引用不存在的字段、创建时缺 required 列、'
        + '命令走向到不了的状态）按层依次暴露，每层各付一轮 `redomain`，五轮里没有一轮的 '
        + '`derive` 说过一个字——而三层的判据当时都已经导出在同一个模块里了。',
      note: '警告，不是拒绝。这些判据 verify 那边是 fail，所以这里报出来的每一条等下都会拦住 '
        + '`verify`——现在答掉它们，比 scaffold 之后再答便宜一整轮。',
    });
  }
  // forge 的三条判据都问不到的那一格：键在、值解析成空。见 `workflowRecordFieldsUnknown`。
  const unknown = workflowRecordFieldsUnknown(payload);
  if (unknown.length > 0) {
    const blocking = unknown.filter(row => row.required);
    findings.push({
      severity: 'warn',
      code: 'NOCODE_WORKFLOW_RECORD_FIELD_UNKNOWN',
      detail: `${unknown.length} 处工作流写入值引用了触发实体没有的列——`
        + `${unknown.slice(0, 4).map(row => `${row.reference}（${row.source} 没有这一列）→ ${row.writes}`).join('、')}`
        + `${unknown.length > 4 ? `，还有 ${unknown.length - 4} 处` : ''}。`
        + '替换解析成空串，所以键在、值没有：症状不是「命令失败」，是一列空白，'
        + '或者一个操作者根本没在编辑的实体上的字段名。',
      problems: unknown.slice(0, 8),
      ...(unknown.length > 8 ? { andMore: unknown.length - 8 } : {}),
      ...(blocking.length > 0
        ? {
          willBlockVerify: blocking.map(row => `${row.writes} 是必填列，${row.reference} 解析成空 `
            + `→ product-tests 报 \`${row.writes.split('.').pop()} is required\``),
        }
        : {}),
      fix: '把 `$record.<列>` 改成触发实体真的声明了的那一列，或者在触发实体上补这一列。'
        + '（`$record.id` 这类系统列不算缺，每条记录都带。）'
        + ' 展开写法见 `references/derive-payload.md` 的「Durable state-change records」。',
      why: '实测一份 PT COMEX 交付：`record_created` 触发在 `BusinessCase` 上，`create_record` 往 '
        + '`Notification` 写 `summarySnapshot: "$record.nextAction"`，而 `nextAction` 是 '
        + '`ImportOrder` 的列。载荷期两道 workflow 判据全程沉默——一条问「键给没给」（键在），'
        + '另一条读的是 `{{ }}` 管道那一族（这里是平写法）——`derive` ok、`scaffold` ok，'
        + '直到 `verify` 的 `product-tests` 打出 `Notification.summarySnapshot is required`，'
        + '为此付了一整趟 `redomain`。',
      note: '警告，不是拒绝。落在**必填**列上的那些（见 `willBlockVerify`）是 `verify` 等下'
        + '一定会拦住的；落在可选列上的不拦，但那一列在产品里永远是空的。',
    });
  }
  return findings;
}

// 判据只有 forge 那一份。解析不到 forge、或者那个版本没导出这个名字，就返回空而不是猜一个。
async function contractDefect(payload, predicate) {
  try {
    const root = await forgeRoot();
    const module = await import(`file://${path.join(root, 'scripts/contract-defects.mjs')}`);
    const check = module?.[predicate];
    if (typeof check !== 'function') return [];
    return check({ app: payload }) ?? [];
  } catch {
    return [];
  }
}

// The rule the compiler will actually apply, imported rather than restated: a fourth copy of
// "which field names a record" is what produced the defect this check exists to forestall.
// Unresolvable assets mean no finding rather than a guess — this file may run from a
// packaged install, a sibling skill or the dev tree, and `sharedAssetsRoot` knows all three.
// 声明了 primaryField、却会被播种规则否决的实体。断言的是 *播种器* 那条规则
// (`fixtureIdentityField`)，不是 contract 那条 —— 两者只在这一个 case 上分歧，
// 用宽松的那条去查严格那条的否决，永远查不出来。
async function overriddenIdentities(payload) {
  const entities = (payload?.entities ?? []).filter(entity => entity?.name && entity.primaryField);
  if (entities.length === 0) return [];
  let fixtureIdentityField;
  try {
    const root = await sharedAssetsRoot();
    ({ fixtureIdentityField } = await import(
      `file://${path.join(root, 'scripts/generation-governance.mjs')}`
    ));
  } catch {
    return [];
  }
  if (typeof fixtureIdentityField !== 'function') return [];
  return entities
    .map(entity => {
      const seededBy = fixtureIdentityField(entity);
      if (seededBy === entity.primaryField) return null;
      const declared = (entity.fields ?? []).find(item => item?.name === entity.primaryField);
      const chosen = (entity.fields ?? []).find(item => item?.name === seededBy);
      return {
        entity: entity.name,
        label: entity.label ?? entity.name,
        declared: entity.primaryField,
        ...(declared?.label ? { declaredLabel: declared.label } : {}),
        seededBy,
        ...(chosen?.label ? { seededByLabel: chosen.label } : {}),
      };
    })
    .filter(Boolean);
}

async function inferredIdentities(payload) {
  const entities = (payload?.entities ?? []).filter(entity => entity?.name && !entity.primaryField);
  if (entities.length === 0) return [];
  let inferredIdentityField;
  try {
    const root = await sharedAssetsRoot();
    ({ inferredIdentityField } = await import(`file://${path.join(root, 'scripts/domain-plan.mjs')}`));
  } catch {
    return [];
  }
  if (typeof inferredIdentityField !== 'function') return [];
  return entities.map(entity => {
    const chosen = inferredIdentityField(entity);
    const field = (entity.fields ?? []).find(item => item?.name === chosen);
    return {
      entity: entity.name,
      label: entity.label ?? entity.name,
      willBeNamedBy: chosen,
      ...(field?.label ? { fieldLabel: field.label } : {}),
    };
  });
}

// Which entities are configuration *and* asked for a photograph.
//
// `isConfigurationSubject` is imported rather than restated: the seed generator applies the
// same predicate when it refuses to hand a config row the product's own subject, and two
// copies of "what counts as configuration" is how the two answers drift apart.
const IMAGE_TYPES = new Set(['image', 'photo', 'picture']);

// 一个实体的标签是「机构管理」，那这张表的表头、每张表单的标题、每个关系列印出来的都是「机构管理」。
//
// 这不是笔误，是回声门买来的。`derive` 的 `domainEcho` 要求实体标签（或 name）在请求里出现
// 过，floor 25%；一次实测运行连撞三次，最后按请求的**目录**改标签过门：养老服务合同 →
// 合同管理、员工 → 人员管理、库存作业 → 仓库基础设置。之后每道静态门全绿——它们比对的是
// payload，而 payload 现在自称是一份菜单。评审看到的是「AI 模板感明显」。
//
// 语料标定（416 个包的实体标签，后缀取 管理|设置|列表|配置）：只有 5 个包命中，其中 4 个各命中
// 一条且都是真实的记录名（系统设置、等待列表）；唯一的例外是 smart-eldercare-platform 的
// 25/78——那个包本身就是这么写坏的。所以门槛取 2：两个互不相关的实体同时以模块后缀收尾，是
// 改名过门的形状，不是一个领域。
// 一条 30 项的扁平导航是一份功能清单，不是一个工作模型。
//
// 「30 项导航是功能清单，不是工作模型」「桌面端约 13 项入口初始不可见」——一份养老控制台的
// 验收评审。`navigation-shape.mjs` 早就点名了一条超过十二项的导航欠读者三样东西：搜索框、
// 覆盖计数、分组的目的地。渲染器不用问就给了前两样；第三样只有作者能给——`ViewNav` 只在条目
// 自己带 `group` 时才画标题，因为把实体名聚成组是把猜测当结构。
//
// 而 `group` 这个键在 `payload-help` 的 navigation 一行里根本没写（现在写了）：编译器收、
// 渲染器画、唯一会读的那份文档不提，于是从来没人declare 过。
//
// 阈值就是渲染器自己的 `LARGE_NAVIGATION = 12`。语料标定：416 个包里只有 4 个导航超过十二项
// （包本身大多是十来个实体），所以这条在语料上几乎不出声，而它出声的那个形状——derive 出来的
// 三十个视图——正是评审读到的那个。
const LARGE_NAVIGATION = 12;

function ungroupedNavigation(payload) {
  const navigation = Array.isArray(payload?.navigation) ? payload.navigation : [];
  const views = Array.isArray(payload?.views) ? payload.views : [];
  // 声明少于视图数时以视图数为准：`navigation` 省略或写短，每个 View 最后都会拿到一个条目，
  // 读者面对的是那个数字，不是 payload 写下的那个。
  const destinations = Math.max(navigation.length, views.length);
  if (destinations <= LARGE_NAVIGATION) return null;
  const grouped = navigation
    .filter(entry => typeof entry?.group === 'string' && entry.group.trim() !== '').length;
  if (grouped > 0) return null;
  return { destinations, declaredEntries: navigation.length, views: views.length };
}

const MODULE_SHAPED_LABEL = /(管理|设置|列表|配置)$/u;

function moduleShapedLabels(payload) {
  return (payload?.entities ?? [])
    .map(entity => ({ entity: entity?.name, label: String(entity?.label ?? '').trim() }))
    .filter(entry => entry.label && MODULE_SHAPED_LABEL.test(entry.label));
}

function configurationPhotographs(payload) {
  return (payload?.entities ?? [])
    .filter(entity => isConfigurationSubject(`${entity?.label ?? ''} ${entity?.name ?? ''}`))
    .map(entity => ({
      entity: entity.name,
      label: entity.label ?? entity.name,
      fields: (entity.fields ?? [])
        .filter(field => IMAGE_TYPES.has(String(field?.type ?? '').toLowerCase()))
        .map(field => field.label ?? field.name),
    }))
    .filter(entry => entry.fields.length > 0);
}

// The original check, unchanged, now one finding among several.
async function interactionGap(root, payloadText) {
  const selection = await readJson(path.join(root, 'selection.json'));
  const requirements = selection?.requirements ?? [];
  if (requirements.length === 0) return null;

  const interaction = requirements.filter(entry => entry?.kind === 'action-workflow');
  if (interaction.length === 0) return null;

  let payload = null;
  try {
    payload = JSON.parse(payloadText);
  } catch {
    return null; // derive itself reports an unparseable payload, and better than this can.
  }
  const declared = (payload?.actions ?? []).length + (payload?.workflows ?? []).length;
  if (declared > 0) return null;

  return {
    code: 'NOCODE_INTERACTION_GAP_LIKELY',
    detail: `${interaction.length} requirement(s) from the request are commands `
      + '(`kind: "action-workflow"`), and this payload declares no `actions` and no '
      + '`workflows`. `forge scaffold` refuses that combination with '
      + 'REQUIREMENT_INTERACTION_GAP — this is the same mismatch, named now instead of '
      + 'one scaffold round later.',
    requirements: interaction.slice(0, 5).map(entry => ({
      id: entry.id,
      text: String(entry.text ?? '').slice(0, 80),
    })),
    ...(interaction.length > 5 ? { andMore: interaction.length - 5 } : {}),
    fix: 'Add one entry to the payload\'s top-level `actions` for each command the request '
      + 'names — `{ id, label, entity, type: "create_record" | "update_record" | '
      + '"run_workflow" }` — and a `workflows` entry for any that does more than write one '
      + 'record. `nocode derive --help` prints both shapes. 展开写法见 `references/derive-payload.md` 的「First: is the payload already written?」。',
    note: 'A warning, not a refusal: derive continues. Scaffold remains the authority, and '
      + 'a payload whose commands arrive from a pack supplement can pass it with none here.',
  };
}

// ── 一条 `rollup.where` 在运行时到底读不读得懂 ─────────────────────────────────
//
// 这道门原本说错了话,而说错话的代价是**拦住一个正确的声明**。
//
// `derive` 那一侧(`derive-domain.mjs` 的 `integrityByDeclaration`)只认 `notIn` 与
// `equals`,于是对 `rollup.where {field:'amount', gte:5000}` 报「既没有 `notIn` 也没有
// `equals`,读出来是「不过滤」」。而 R15 Lane D 用真 Chromium 证过:四条明细
// 8000/1200/6000/900,那条声明渲染成 `2` —— 声明是对的,像素是对的,那句话是假的。
// 实测这条假警报还不止 `gte`:`in: [...]` 被同一句话一起冤枉。
//
// 判据的来处是运行时那一份,不是印象。`rollup-fields.ts` 的 `rollupWhere` 逐个读:
//
//   gt / gte / lt / lte   必须是 number 且有限
//                         —— `NaN` 是 number,而和 `NaN` 比大小恒为 false,所以有限数才算
//   in                    必须是数组且非空
//                         —— 空集合是一句读不懂的声明,不是「什么都不算」
//   notIn                 必须是数组
//   equals                只要不是 `undefined`
//
// 最后一行数的是判据条数:一个字段名加**零个**判据才是「什么也没说」。
// 所以「读出来是不过滤」这句话只对 `{field}` 单独出现时成立。
//
// 上面这张表是**给读的人看的说明,不是判据本身** —— 判据只有一份,在共享模块里。
// 一段照抄代码的注释就是第三份实现:它会和代码一起被信任,却不会和代码一起被改。
//
// **R16 在这里抄了第二份这四行,R17 把它收掉了。** 那一版的注释自己写下了这笔债:
// 「真正的修法是让 `derive-domain.mjs` 那一侧也读同一份判据」。现在两侧都从
// `new-sKills/scripts/lib/rollup-where-clauses.mjs` 读 —— 那是这条规则在 `.mjs` 一侧的
// 唯一落点,依赖方向和 `forgeRoot()` 一致(nocode → forge,从不反向)。运行时权威仍然是
// `rollup-fields.ts` 的 `rollupWhere()`,那份是 TypeScript,裸 node 进程 import 不了,
// 所以共享模块是**第二份**表达同一条规则的代码 —— 但只有第二份,不再有第三份。
// 惰性解析,不是顶层 `await`:`forgeRoot()` 会在三种安装布局里找 forge,而这个模块被
// `nocode.mjs` 动态 import。放在顶层会把「forge 没装」从一条 finding 变成一次模块加载失败,
// 于是这道门连它自己的错误消息都说不出来 —— R17-PLAN 第 5 条(一道拒绝而无法放行的门比
// 没有门更糟)的同一个形状。
let clauseReader = null;
async function rollupWhereClauses() {
  if (!clauseReader) {
    clauseReader = await import(pathToFileURL(
      path.join(await forgeRoot(), 'scripts/lib/rollup-where-clauses.mjs')).href);
  }
  return clauseReader;
}

// 声明了 `where` 却在运行时不生效的那些。三种成因分开说,因为它们是三句不同的话,
// 而作者要改的东西各不相同。
async function inertRollupWhere(payload) {
  const { whereClausesRead, unreadableClauseReason } = await rollupWhereClauses();
  const entities = (payload?.entities ?? []).filter(entity => entity?.name);
  const byName = new Map(entities.map(entity => [entity.name, entity]));
  const fieldNamesOf = name => new Set((byName.get(name)?.fields ?? [])
    .map(field => String(field?.name ?? '')));
  const inert = [];
  for (const entity of entities) {
    for (const field of entity.fields ?? []) {
      const rollup = field?.rollup;
      if (!rollup || typeof rollup !== 'object') continue;
      const rule = rollup.where;
      if (rule === undefined) continue;
      const at = `${entity.name}.${field.name}.rollup.where`;
      const child = String(rollup.entity ?? '');
      if (!rule || typeof rule !== 'object' || typeof rule.field !== 'string' || rule.field === '') {
        inert.push({ at, because: '形状读不懂 —— 需要一个 `field`,再加至少一个判据' });
        continue;
      }
      // 子实体或那一列不存在时,这条 `where` 在运行时永远匹配不上 —— 这一半是原本那道门
      // 就答对了的,修范围判据的时候不许把它弄丢。
      if (!byName.has(child)) {
        inert.push({ at, because: `子实体 \`${child}\` 这份 payload 没有声明` });
        continue;
      }
      if (!fieldNamesOf(child).has(rule.field)) {
        inert.push({ at, because: `\`${child}\` 上没有字段 \`${rule.field}\`` });
        continue;
      }
      const read = whereClausesRead(rule);
      if (read.length > 0) continue;
      // 键写了、值读不出来。`gte: NaN` 与 `in: []` 都落在这里,而两者都会让那一列静默
      // 退回「每一行都算」—— 一个作者以为自己过滤过的合计。这句话和 `derive` 那一侧
      // 逐字相同,因为它们说的是同一件事。
      inert.push({ at, because: unreadableClauseReason(rule) });
    }
  }
  return inert;
}

// ── 一个页面到底是关于哪些记录的 ────────────────────────────────────────────────
//
// R15 Lane C 实测:一个视图声明了自己的种类、而这份域里多个实体都满足那个种类的结构要求时,
// 六条只读结构的 tie-breaker 没有一条过 50%:
//
//   也带金额列        21.7%       关系入度最高      39.3%
//   没有状态机        21.4%       关系出度最高      32.4%
//   日期列最多        47.6%       声明顺序第一      36.0%
//
// 一次抛硬币,抛了六种花样。**结构本身答不了这个问题**,所以它必须回到撰写轮。
//
// 而这道门必须**拒绝**,理由不是判据有多准,是答错的代价形状:一个日历绑到 `交易` 而不是
// `计划账单`,渲染出来是一整个填满的、完全像样的月历,静默地关于错的记录 —— 编译得过、
// 每一道静态门全绿、读的人也分不出来。一个 40% 准确的绑定**严格坏于**这个洞。这和
// `category` 猜反让「已取消」渲染成绿色是同一类缺陷,而 R15 Lane B 已经为这一类立好了
// 先例:block 加一个显式放行开关,省略是一个决定就留下痕迹。
//
// 判据是 `entityForDeclaredKind`,从 `prd-draft.mjs` 导进来的那一份。它对没有结构要求的
// 种类(`EntityList`)返回 null,所以这道门在普通列表页上一个字都不说 —— 一道对每一个
// 列表页出声的门等于没有门。
function ambiguousPageSubjects(payload) {
  const entities = (payload?.entities ?? []).filter(entity => entity?.name);
  if (entities.length === 0) return [];
  const ambiguous = [];
  for (const view of payload?.views ?? []) {
    if (!view || typeof view !== 'object') continue;
    // 作者已经答过这个问题了。一道对答过的问题再问一遍的门是纯摩擦。
    if (String(view.entity ?? '').trim() !== '') continue;
    const kind = String(view.type ?? '').trim();
    if (kind === '') continue;
    const resolved = entityForDeclaredKind(kind, entities);
    if (!resolved?.candidates) continue;
    ambiguous.push({
      view: String(view.id ?? ''),
      kind,
      candidates: resolved.candidates,
    });
  }
  return ambiguous;
}

// ── 转移图上两类结构可判的作者笔误 ──────────────────────────────────────────────
//
// R15 Lane E 在语料上报了两类没人管的缺陷:**16 个选项在转移图里是孤立点**(既进不去也
// 出不来)、**3 个转移引用了不存在的状态**(笔误)。两类都只读结构 —— 选项取值的集合与
// 转移端点的集合之间的**差集**,一个字段名都不读,一个业务词都不读。
//
// 前提是这一列声明过 `transitions`:一个下拉框的取值本来就不在任何图里(城市、型号、部门),
// 对它们出声就是对整个语料出声。作者亲手画过一张图,那张图接不上才是缺陷。
//
// 报成 finding 而不是拒绝:一个孤立的终态可以是作者有意留的入口(由导入或工作流直接写入),
// 而这里分不出那和一个笔误。判据够硬的那一半是「引用了一个不存在的状态」—— 那一条没有
// 善意解释,但它和孤立点同源同形,分两条报会让读的人以为是两道门。
//
// 真正该收下这两条的是 `structural-declaration.mjs` 的 `declarationGaps()`,而那个文件不在
// 这一轮的范围里,所以这里先在 `derive-precheck` 侧报出来(见报告的「想改但没改」)。
//
// ## R17 在 417 个出厂包上复核这道门,收紧了两处
//
// R15 报的数字(孤立 16 / 未知 3)是在**收紧之前**的判据上量的。R17 重跑同一份语料,
// 未知状态实测是 **4** 条,而逐条抽查后其中 **3 条是误报**,成因是两个:
//
// 1. **`from: '*'` 是「从任何状态出发」,不是一个状态名。** 运行时在四个地方都这样读
//    (`repository.ts`、`state-move-authority.ts`、`available-commands.ts`、
//    `declared-state.ts` 全是 `from.includes('*') || from.includes(current)`)。
//    出厂语料里 3 条边这样写,而这道门把 `*` 当成一个拼错的状态名报出来 —— 报的是一条
//    运行时完全正常的边。这一条同时污染孤立点那一侧:`{from:'*', to:'blocked'}` 本该让
//    每一个取值都算「被碰到过」。
// 2. **`from` 可以是一个数组。** `precompute.mjs` 自己写着「索引里 `from` 是数组,pack
//    里是单值」并在那里归一化,所以两种形状都合法。这道门用 `String(edge[end])` 读,
//    于是 `from: ['待审核','已联系']` 被拼成 `'待审核,已联系'` 这个不存在的状态名报出来。
//
// 两处都不是「判据太松」,是**判据读错了声明的形状** —— 而误报的代价在这里格外高:
// 这道门指名一个字段说它写错了,作者去看,发现那一行是对的。第二次之后这道门就没人读了。
//
// 一条边的起点集合。三种合法形状,逐个对齐运行时:
//   `from: 'draft'`            单值
//   `from: ['a','b']`          数组 —— `precompute.mjs` 归一化的那两种形状
//   `from: '*'` / `['*']`      从任何状态出发,不是一个状态名
// `'*'` 不进「引用过的状态名」集合(它不是名字),但要让**每一个**取值都算被碰到过。
const ANY_STATE = '*';

function edgeEndpoints(edge, end) {
  const given = edge?.[end];
  const list = Array.isArray(given) ? given : [given];
  return list
    .map(value => String(value ?? ''))
    .filter(value => value !== '');
}

function transitionGraphDefects(payload) {
  const orphanOptions = [];
  const unknownStates = [];
  for (const entity of (payload?.entities ?? []).filter(item => item?.name)) {
    for (const field of entity.fields ?? []) {
      const transitions = Array.isArray(field?.transitions) ? field.transitions : [];
      if (transitions.length === 0) continue;
      const options = (Array.isArray(field?.options) ? field.options : [])
        .map(option => (option && typeof option === 'object' ? option.value : option))
        .filter(value => String(value ?? '') !== '')
        .map(value => String(value));
      if (options.length === 0) continue;
      const declared = new Set(options);
      const touched = new Set();
      const at = `${entity.name}.${field.name}`;
      for (const edge of transitions) {
        if (!edge || typeof edge !== 'object') continue;
        for (const end of ['from', 'to']) {
          for (const state of edgeEndpoints(edge, end)) {
            // 「从任何状态出发」把每一个取值都碰到了,而它自己不是一个状态名 ——
            // 报它「不存在于 options 里」报的是一条运行时完全正常的边。
            if (state === ANY_STATE) {
              for (const option of options) touched.add(option);
              continue;
            }
            touched.add(state);
            // 一条边指向一个这一列根本没有的取值。服务端只能答「非法转移」,而下拉框里
            // 永远不会出现那个值 —— 一次拼写,一条永远走不通的边。
            if (!declared.has(state)) unknownStates.push(`${at}: ${state}`);
          }
        }
      }
      // 既不是任何一条边的起点也不是终点。渲染器把它画进下拉框,而没有任何一条边能把
      // 一条记录送到那里。
      for (const option of options) {
        if (!touched.has(option)) orphanOptions.push(`${at}: ${option}`);
      }
    }
  }
  return { orphanOptions, unknownStates };
}


/**
 * 请求里每一行角色陈述的否定/收窄子句,对着 payload 的角色授权逐条查;返回被授了的那些。
 * 纯函数,给 `payload-lint` 和测试用。
 */
export function roleDenialsContradicted(request, payload) {
  const source = payload?.roles?.roles ?? payload?.roles ?? {};
  const roles = Array.isArray(source)
    ? new Map(source.map(role => [role?.id ?? role?.name, role]).filter(([id]) => id))
    : new Map(Object.entries(source).filter(([id]) => !['accessPolicy', 'defaultRole'].includes(id)));
  const entities = new Map((payload?.entities ?? []).filter(entity => entity?.name).map(entity => [entity.name, entity]));
  if (roles.size === 0 || entities.size === 0) return [];
  const out = [];
  const seen = new Set();
  for (const line of String(request ?? '').split('\n')) {
    const statement = roleStatement(line, roles);
    if (!statement) continue;
    const verdict = roleDenialsAgainstContract(statement, entities, roles.get(statement.roleId));
    for (const row of verdict.contradicted) {
      const key = `${statement.roleId}|${row.clause}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ roleId: statement.roleId, clause: row.clause, verb: row.verb, entity: row.entity, why: row.why,
        ...(row.edges ? { edges: row.edges } : {}), line: line.trim().slice(0, 120) });
    }
  }
  return out;
}


// ---------------------------------------------------------------------------
// 请求说「结果需医生批准」,载荷里却没有一道审批。
//
// 实测一份检验科交付(Pioneer):PRD 写「结果需医生批准…余额为零且结果已交付」,载荷把审批
// 并进了交付边——医生看板对一条未审批记录只有「交付结果」一个按钮,交付对话框用一个文本框
// 收「Approved by doctor」,审批时间恒为「—」。验收把它判成 D0 的 blocker
// (「指定医生审批并交付结果的黄金流程无法完成」),整份分数乘以 0.5。
//
// 审批在契约里有三种合法形状,任一即算声明:`rules.approval`(配 workflow 的 `approval_gate`)、
// 一条 `to` 落在「已批准/核准/签核/审批通过」状态上的边、或状态机里有那样一个状态。
// 「审批中」「待审批」不算——那是送审,不是签字;`precheck-role-denials` 的测试早就钉过
// 「送审的边不是审批边」。
// 载荷的状态词常常不是请求的语言（请求是中文译文、产品是葡语/西语/土语），所以这里认几种
// 常见语言里的「已批准」；「待批准 / aguardando aprovação」靠下一行剔除。
const APPROVED_STATE = /批准|核准|签核|审批通过|审核通过|复核通过|复核无差错|approved|aprovad|aprobad|approuv|onayland|genehmigt|承認済|승인/iu;
const NOT_YET_APPROVED = /待|未|中$|驳回|拒绝|退回|reject|pending|awaiting/iu;

function approvalRuleObjects(rules) {
  if (!rules) return [];
  if (Array.isArray(rules)) return rules.filter(rule => rule && typeof rule === 'object');
  if (typeof rules !== 'object') return [];
  const out = [];
  for (const group of Object.values(rules)) {
    if (Array.isArray(group)) out.push(...group.filter(rule => rule && typeof rule === 'object'));
    else if (group && typeof group === 'object') {
      if (typeof group.type === 'string') out.push(group);
      else out.push(...Object.values(group).filter(rule => rule && typeof rule === 'object'));
    }
  }
  return out;
}

const approvedValue = value => typeof value === 'string'
  && APPROVED_STATE.test(value) && !NOT_YET_APPROVED.test(value);

export function approvalDeclared(payload) {
  const app = payload?.app ?? payload ?? {};
  if (approvalRuleObjects(app.rules).some(rule => rule.type === 'approval')) return 'rules.approval';
  for (const workflow of app.workflows ?? []) {
    if ((workflow?.steps ?? []).some(step => step?.type === 'approval_gate')) return `workflow ${workflow.id}`;
  }
  for (const entity of app.entities ?? []) {
    for (const field of entity?.fields ?? []) {
      if (field?.type !== 'status') continue;
      for (const option of field.options ?? []) {
        const value = typeof option === 'string' ? option : option?.value;
        if (approvedValue(value)) return `${entity.name}.${field.name} = ${value}`;
      }
      for (const edge of field.transitions ?? []) {
        if (approvedValue(edge?.to) || approvedValue(edge?.label)) {
          return `${entity.name}.${field.name} → ${edge.to}`;
        }
      }
    }
  }
  return null;
}

export function approvalSentences(request) {
  const seen = new Set();
  const out = [];
  for (const raw of String(request ?? '').split(/\n|。/u)) {
    const sentence = raw.replace(/^[\s|>*-]+|[\s|]+$/gu, '').trim();
    if (!sentence || !APPROVAL_STATEMENT.test(sentence)) continue;
    // 带反引号的是评测协议的账号表、代码、标识符，从来不是一条业务规则。
    if (sentence.includes('`')) continue;
    if (seen.has(sentence)) continue;
    seen.add(sentence);
    out.push(sentence.slice(0, 120));
  }
  return out;
}

export function approvalStatedNotDeclared(request, payload) {
  const sentences = approvalSentences(request);
  if (sentences.length === 0) return [];
  if (approvalDeclared(payload)) return [];
  return [{
    severity: 'warn',
    code: 'NOCODE_APPROVAL_STATED_NOT_DECLARED',
    detail: `请求有 ${sentences.length} 句说某个动作要**别人签字**（审批/批准/核准），`
      + '而这份 payload 没有一条 `rules.approval`、没有一个 `approval_gate`、状态机里也没有'
      + '「已批准」这样的状态或边。审批要么被并进了下一条边（交付、发放、结算），要么根本没做。',
    sentences: sentences.slice(0, 6),
    ...(sentences.length > 6 ? { andMore: sentences.length - 6 } : {}),
    fix: '审批是它**自己的一条边**：`已完成 → 已批准`（`allowedRoles` 只列审批角色，或 '
      + '`rules.approval` 配工作流的 `approval_gate`；指定审批人写 `effect.approverField`，'
      + '指向一条关系列）；下一步另起一条边 `已批准 → 已交付`，余额为零这类门（`condition`）'
      + '挂在那条边上。审批时间用 `record_transitioned { to: "已批准" } → update_record '
      + '{ approvedAt: "{{ $now }}", approvedBy: "$user.id" }` 盖章。不要把审批并进交付边，'
      + '也不要用 `requireFields` 的文本列让操作者自己打「谁批准的」。 '
      + '展开写法见 `references/derive-payload.md` 的「审批是自己的一条边」。',
    why: '实测一份检验科交付：请求写「结果需医生批准」，载荷把审批并进交付边——医生看板对未审批'
      + '记录只有「交付结果」，交付对话框用文本框收「Approved by doctor」，审批时间恒为「—」。'
      + '验收判成 D0 的 blocker（黄金流程无法完成），整份分数乘以 0.5。',
  }];
}

// 审批那条边在，但没有任何人被指定去批 —— 于是提交的人自己就能批。
//
// 上面那条判的是「审批整个没做」,只要状态机里出现一个「已批准」它就闭嘴。而空着执行者的审批不是
// 审批:`approval-policy.ts` 自己写明「An empty `approverRoles` admits anybody」,
// `transitionAllowedRoles` 读不到 `roles` / `allowedRoles` 时那条边对每个持有 `transitions`
// 授权的角色都开。判词是 pt-comex 的 `core.approval-role-bypass`,和另外三条一起把 D0 打到 0.1
// (乘数,那一份 final 只剩 0.225):「以 报价人员 登录时,QV-0013 上那个可见的『老板资料复核通过』
// 动作返回 HTTP 200;SQLite 审计记录 actor_id=persona-quote」。步骤名里就写着「老板」,而这份契约
// 一个字都没说只有老板能走。
//
// 判据的收窄全在请求那一侧,和上面那条共用 `approvalSentences`:实测 11 份真实请求只有 2 份提到
// 审批。光看载荷是一张墙纸 —— 417 个出厂包里 116 包有审批决定步骤,其中 **115 包**没指定任何
// 审批人(99.1%),报出来只会教作者忽略这条判据。请求说了要别人签字,才有「别人」是谁这个问题。
function approvalDecisionEdges(payload) {
  const app = payload?.app ?? payload ?? {};
  const edges = [];
  for (const entity of app.entities ?? []) {
    for (const field of entity?.fields ?? []) {
      if (field?.type !== 'status') continue;
      for (const edge of field.transitions ?? []) {
        if (!edge || typeof edge !== 'object') continue;
        if (approvedValue(edge.to) || approvedValue(edge.label)) {
          edges.push({ entity: entity.name, field: field.name, edge });
        }
      }
    }
  }
  return edges;
}

/** 这条边上「谁来批」说出口了没有。四种写法,任一种成立就算说了。 */
function deciderNamed(payload, edge) {
  const app = payload?.app ?? payload ?? {};
  const roles = edge?.roles ?? edge?.allowedRoles;
  if (Array.isArray(roles) && roles.some(role => typeof role === 'string' && role !== '')) return true;
  if (edge?.ownerOnly === true) return true;
  const named = value => Array.isArray(value)
    ? value.some(role => typeof role === 'string' && role !== '')
    : typeof value === 'string' && value !== '';
  for (const rule of approvalRuleObjects(app.rules)) {
    if (rule.type !== 'approval') continue;
    const effect = rule.effect ?? rule;
    if (named(effect.approverRoles) || named(effect.approvers) || named(effect.approverField)) return true;
  }
  for (const workflow of app.workflows ?? []) {
    for (const step of workflow?.steps ?? []) {
      if (step?.type !== 'approval_gate') continue;
      if (named(step.approverRoles) || named(step.approvers) || named(step.roles)) return true;
    }
  }
  // 角色那一侧也能说:一个角色被点名授了 `transitions`,就是在说只有它走得了这些边。
  const roleList = Array.isArray(app.roles)
    ? app.roles
    : Object.entries(app.roles?.roles ?? {}).map(([id, value]) => ({ id, ...value }));
  return roleList.some(role => named(role?.transitions) || named(role?.actions));
}

export function approvalDeciderUnnamed(request, payload) {
  const sentences = approvalSentences(request);
  if (sentences.length === 0) return [];
  // 上面那条已经在报「审批整个没做」,不重复说同一件事。
  if (!approvalDeclared(payload)) return [];
  const edges = approvalDecisionEdges(payload);
  if (edges.length === 0) return [];
  const unnamed = edges.filter(row => !deciderNamed(payload, row.edge));
  if (unnamed.length !== edges.length) return [];

  const spell = row => `${row.entity}.${row.field} → ${row.edge.to ?? row.edge.label}`;
  return [{
    severity: 'block',
    code: 'NOCODE_APPROVAL_DECIDER_UNNAMED',
    detail: `请求有 ${sentences.length} 句说某个动作要别人签字，这份 payload 也确实有 `
      + `${edges.length} 条审批决定边（${edges.slice(0, 3).map(spell).join('、')}`
      + `${edges.length > 3 ? ' 等' : ''}），但没有一条说得出**谁**来批：既没有 `
      + '`allowedRoles`，也没有 `rules.approval` 的 `approverRoles` / `approverField`，'
      + '也没有 `approval_gate` 点名审批角色，角色那一侧也没人被单独授 `transitions`。'
      + '空着执行者的审批不是审批 —— `approval-policy.ts` 写明「空的 `approverRoles` 放行任何人」，'
      + '于是提交的人自己就能批自己那一条。',
    edges: unnamed.slice(0, 6).map(spell),
    ...(unnamed.length > 6 ? { andMore: unnamed.length - 6 } : {}),
    fix: '把审批角色写在那条边上：`{ from: "待复核", to: "已复核", label: "老板资料复核通过", '
      + '`allowedRoles`: ["owner"] }`。要指定**某一个人**（而不是某一类角色）批，'
      + '写 `rules.approval` 的 `effect.approverField`，指向一条到身份表的关系列。'
      + '见 `references/derive-payload.md` 的「审批那条边要说得出谁来批」。',
    why: '实测 pt-comex 那一份:以 报价人员 登录时,「老板资料复核通过」这个动作可见、点下去返回 '
      + 'HTTP 200,审计记录里 actor_id=persona-quote。判官把它连同另外三条门禁绕过一起判成 '
      + 'blocker,D0=0.1 —— D0 是乘数,那一份其余所有得分都被乘掉九成,final 只剩 0.225。',
  }];
}

// 审批人被当成一个文本框收。
//
// 同一份交付的另一半：交付边的 `requireFields` 里放了一个 `text` 列「Approved by doctor」，
// 对话框让操作者打字——打医生的名字、打医生的邮箱，服务端一律不认，因为没有任何东西读那
// 一格。谁批准的是服务端从**当前登录人**盖下来的（`$user.id`），或是 `approverField` 指向的
// 关系列；一个自由文本列既证明不了身份，也让「指定医生」这个词落空。
const APPROVER_COLUMN = /approv|审批人|批准人|核准人|签核人|审核人|审批医生|批准医生|签字人/iu;
const FREE_TEXT = new Set(['text', 'textarea', 'string', 'email', 'richtext', 'longtext']);

export function approverCollectedAsText(payload) {
  const app = payload?.app ?? payload ?? {};
  const problems = [];
  for (const entity of app.entities ?? []) {
    const byName = new Map((entity?.fields ?? []).filter(field => field?.name).map(field => [field.name, field]));
    for (const field of entity?.fields ?? []) {
      for (const edge of field?.transitions ?? []) {
        for (const required of edge?.requireFields ?? []) {
          const column = byName.get(required);
          if (!column || !FREE_TEXT.has(String(column.type ?? 'text'))) continue;
          if (!APPROVER_COLUMN.test(`${column.name} ${column.label ?? ''}`)) continue;
          problems.push(`${entity.name}.${field.name} → ${edge.to}${edge.label ? `（${edge.label}）` : ''}: `
            + `requireFields 里的 \`${required}\`（${column.label ?? required}）是 ${column.type ?? 'text'} 列`);
        }
      }
    }
  }
  if (problems.length === 0) return [];
  return [{
    severity: 'warn',
    code: 'NOCODE_APPROVER_COLLECTED_AS_TEXT',
    detail: `${problems.length} 条边让操作者在对话框里**打字填审批人**。`
      + '一个自由文本列证明不了任何身份：打名字、打邮箱，服务端都不会拿它去核对谁在键盘前，'
      + '「指定医生审批」这个需求就落空了。',
    problems: problems.slice(0, 8),
    ...(problems.length > 8 ? { andMore: problems.length - 8 } : {}),
    fix: '把这一列从 `requireFields` 里去掉。谁批准的由服务端盖：审批边上挂 '
      + '`record_transitioned → update_record { approvedBy: "$user.id", approvedAt: "{{ $now }}" }`；'
      + '要**指定**某位医生才能签，写 `rules.approval.effect.approverField`，指向一条到医生账号实体的关系列。 '
      + '展开写法见 `references/derive-payload.md` 的「审批是自己的一条边」。',
    why: '实测一份检验科交付：交付对话框要求填「Approved by doctor」，输入 Dr. Evaluation 或'
      + '医生邮箱后服务端均拒绝，记录保持已完成且未审批——验收判成 blocker。',
  }];
}

// 一条边的名字宣称了一个结果，而它只挪了状态列。
//
// 移动状态列不是结果。「结账」「验收入库」「结算完成并归档」这些名字说的是**别处的数据**发生了
// 变化，而运行时一直有两种声明可以让它真的发生：同一行用边上的 `ln`（`sideEffects`），别的行用
// `record_transitioned` 工作流的 `create_record` / `update_record`——后者和状态变更同一个事务，
// 某一步失败就整条边回滚，所以不存在「结了一半的账」。
//
// 但量出来是：417 份出厂包的 3978 条状态边，声明了任意一种的是 **0 条**；49 份真实 payload 的
// 548 条边里有 75 条带 `ln`，而带 `record_transitioned` 的只有 4 份、`create_record` /
// `update_record` 步骤全语料合计 **1 个**。forge 那一侧的全部文档更是一次都没提过
// `record_transitioned`——能力在共享运行时里，作者无从知道。
//
// 代价是两份交付的整个分数：
//
//   D0.2 | nightpos-pressure-plus
//     结账只改变订单状态，Payment 仍「确认中」、Commission 仍「未确认」，税额、服务费、手续费、
//     应收总额全空
//   D0.3 | nightpos-pressure-plus
//     调拨完成后 InventoryMovement 12 条不变、InventoryBalance 不变
//   D0.4 | pt-comex-pressure-plus
//     「结算完成并归档」缺价格来源与佣金快照
//
// D0 是乘在总分上的档位，那两份 final 分别是 0 和 0.03。
//
// 判据只认「名字自己许了一个状态列以外的诺」，两侧都收窄过，实测 548 条真实边命中 24 条：
//  - 只认**结果动词**（结账/入库/发货/开票/退款/归档/发放/核销/结算/调拨……）。只做重新分类的边
//    ——开始处理、暂停、恢复、退回、驳回、提交复核——一个都不碰，它们本来就该什么都不声明。
//    这不是猜的：那 6 个词在出厂包里是最高频的边名（开始处理 228 次、取消 221 次）。
//  - 「标记…」「记录…」「登记…」开头的排掉。那种边记的是**外部已经发生**的事（标记已开票、
//    标记已支付、标记已生成），它本身不产生那个结果。
//  - 名字里有「阻断/失败/驳回/拒绝/无效」的排掉。那是拒绝边，落到一个终态本来就没有结果。
const RESULT_VERB = /(结账|收款|付款|支付|退款|入库|出库|发货|收货|签收|发放|开票|归档|扣减|扣款|核销|结算|派发|转账|退货|调拨|盘点|充值|提现|释放|生成|发送)/u;
const RECORDS_AN_OUTSIDE_FACT = /^\s*(标记|记录|登记)/u;
const REFUSAL_EDGE = /(阻断|失败|驳回|拒绝|无效|作废)/u;

export function transitionClaimsResultWithoutEffect(payload) {
  const app = payload?.app ?? payload ?? {};
  const transitioned = new Set();
  for (const workflow of app.workflows ?? []) {
    const trigger = workflow?.trigger ?? {};
    if (trigger?.type !== 'record_transitioned') continue;
    if (typeof trigger.entity === 'string' && trigger.entity) transitioned.add(trigger.entity);
  }
  const problems = [];
  for (const entity of app.entities ?? []) {
    for (const field of entity?.fields ?? []) {
      for (const edge of field?.transitions ?? []) {
        const label = String(edge?.label ?? '');
        if (label === '' || !RESULT_VERB.test(label)) continue;
        if (RECORDS_AN_OUTSIDE_FACT.test(label) || REFUSAL_EDGE.test(label)) continue;
        if (edge?.ln || edge?.sideEffects) continue;
        if (transitioned.has(entity.name)) continue;
        problems.push(`${entity.name}.${field.name} → ${edge.to}（${label}）`);
      }
    }
  }
  if (problems.length === 0) return [];
  return [{
    severity: 'warn',
    code: 'NOCODE_TRANSITION_CLAIMS_RESULT_WITHOUT_EFFECT',
    detail: `${problems.length} 条边的名字宣称了一个结果，而它只会挪状态列。`
      + '「结账」不是把订单改成「已结账」，是那笔款、那笔佣金、那几个金额一起落定；'
      + '「验收入库」不是把调拨单改成「已完成」，是库存流水多出对应的行。'
      + '只改状态列的话，操作者看到成功、报表看到空。',
    problems: problems.slice(0, 8),
    ...(problems.length > 8 ? { andMore: problems.length - 8 } : {}),
    fix: '同一行要盖的列写在边上的 `ln`（`{"approvedAt":"{{ $now }}"}`）；'
      + '别的行挂一条 `record_transitioned` 工作流，用 `create_record` 写流水、'
      + '`update_record { entity, via }` 改关联行——它和状态变更同一个事务，'
      + '某一步失败整条边回滚，不会留下结了一半的账。'
      + '展开写法见 `references/derive-payload.md` 的「Durable state-change records」。',
    why: '实测两份压力交付：结账后 Payment 仍「确认中」、Commission 仍「未确认」，税额与应收总额'
      + '全空；调拨完成后 12 条库存流水与余额一行未动。两条都被判 D0，而 D0 是乘数——那两份的'
      + 'final 是 0 和 0.03。',
  }];
}

// 声明了一个上限，却没有任何规则读它。
//
// 一份压力交付的 Merchant 上有 `storeLimit = 10`。连着开第 8、9、10、11 家门店，七次 create
// 全部 200，读回 11 家。另一份把同一列叫 `storeQuota`，同样没人读。判官给的是 D0——而 D0 是
// 乘在总分上的档位，那两份 final 是 0 和 0.03。
//
// 缺的不是运行时。`record-invariants.ts` 的 `totalConstraintsOf` / `totalConflict` 早就支持
//   { effect: { total: { via, field, aggregate: 'count' }, refuse: '> parent.storeLimit' } }
// 这条规则一声明，第 11 家门店就会被拒。问题是契约从来不声明它：417 份出厂包里 9 份有数值
// 上限列，其中 8 份没有任何规则读那一列。
//
// 判据是**结构**的，不读散文——上一版判据「规则句里点了状态词加前置词」在 49 份真实 payload 上
// 6 条命中 6 条误报（终态锁、模板套话、UI 描述、实体枚举），所以那一版没有实现。这一版只问两件
// 能直接查的事：
//
//   1. 这一列的名字以 limit / quota / allowance / cap / 上限 / 额度 / 配额 / 限额 **结尾**；
//   2. 契约的规则那一侧（policies / workflows / stateMachines，不含 entities 与夹具）
//      整段文本里一次都没出现过这个列名。
//
// 两侧都收窄过，实测零误报：
//  - **必须是数值类型**。`SyncRun.rateLimited` 是个布尔标志，只因为 "rateLimited" 里有 limit
//    就被上一版判据勾中——那是唯一一条误报，收紧类型之后它自己掉出去了。
//  - **词尾要对齐**，`(…)$` 而不是到处找子串。`limited` / `capped` / `exceeded` / `reached`
//    这类过去分词单独排掉：它们是「已经越界了」这个事实，不是那条界本身。
//  - **只报「没人读」，不规定用哪种规则**。这一条是这道门最要紧的边界。上限有两种完全不同的
//    形状：`Tenant.employeeLimit` 是聚合（子表行数不得超过父上的数），`Berth.maxLoa` 是逐条
//    比较（一条船的船长不得超过泊位的数）。要求前者会把后者逼成错的规则。而 `CompPlan.quota`
//    根本不是上限——销售配额是个要去超过的目标，给它加拒绝就是把功能做反。所以门只说「这一列
//    没有任何规则读」，让作者决定它是要拦、还是本来只用于展示。
//  - **`warn` 而不是 error**。正因为上一条：判据说得准的是「没人读」，说不准的是「该不该拦」。
//
// 出厂包 417 份里命中 8 份（1.9%），另有 1 份确实声明了读那一列的规则——所以这不是「默认值没
// 写」那类 417/417 全中的假检查，是一条真的会放过大多数、只逮住少数的门。
const CAP_COLUMN = /(limit|quota|allowance|cap|上限|额度|配额|限额)$/i;
const CAP_IS_ALREADY_A_FACT = /(limited|capped|exceeded|reached)$/i;
const CAP_NUMERIC = new Set(['number', 'integer', 'int', 'decimal', 'currency', 'float', 'money']);
function ruleSideText(app) {
  const out = [];
  const walk = value => {
    if (typeof value === 'string') out.push(value);
    else if (Array.isArray(value)) for (const item of value) walk(item);
    else if (value && typeof value === 'object') for (const item of Object.values(value)) walk(item);
  };
  // entities 自己不算「读」——列声明在那里，重复出现只是它自己的定义。夹具与视图同理。
  for (const [key, value] of Object.entries(app ?? {})) {
    if (['entities', 'fixtures', 'fixturePlan', 'seed', 'views', 'pages'].includes(key)) continue;
    walk(value);
  }
  return out.join(' ');
}
export function limitColumnNothingEnforces(payload) {
  const app = payload?.app ?? payload ?? {};
  const rules = ruleSideText(app);
  const problems = [];
  for (const entity of app.entities ?? []) {
    for (const field of entity?.fields ?? []) {
      const name = String(field?.name ?? '');
      if (name === '' || !CAP_COLUMN.test(name) || CAP_IS_ALREADY_A_FACT.test(name)) continue;
      if (!CAP_NUMERIC.has(String(field?.type ?? '').toLowerCase())) continue;
      if (rules.includes(name)) continue;
      problems.push(`${entity.name}.${name}`);
    }
  }
  if (problems.length === 0) return [];
  return [{
    severity: 'warn',
    code: 'NOCODE_LIMIT_COLUMN_UNENFORCED',
    detail: `${problems.length} 列声明了一个上限，而契约里没有任何规则读它。`
      + '这样的一列在界面上看得见、在库里存得下，唯一不会发生的事就是它拦住谁：'
      + '写着上限 10，第 11 条照样 201 Created。',
    problems: problems.slice(0, 8),
    ...(problems.length > 8 ? { andMore: problems.length - 8 } : {}),
    fix: '要按「子表行数不得超过父上的数」拦，就声明 '
      + '`{ effect: { total: { via, aggregate: "count" }, refuse: "> parent.<列名>" } }`；'
      + '按金额累计拦就补上 `field` 用 `sum`。'
      + '若这一列是逐条比较（一条船的船长不得超过泊位上限），写成那条子记录自己的校验规则。'
      + '若它本来只是展示用的目标值（销售配额是要去超过的，不是不许越过的），'
      + '在列的说明里写明它不拦——这道门只要求这一列有人读，不规定用哪种规则。'
      + '展开写法见 `references/derive-payload.md` 的「A declared ceiling needs a rule that reads it」。',
    why: '实测：`Merchant.storeLimit = 10` 的那份，连开第 8 到第 11 家门店七次 create 全部 200，'
      + '读回 11 家；另一份把同一列叫 `storeQuota`，同样没人读。两条都被判 D0，'
      + '而 D0 是乘在总分上的档位——那两份的 final 是 0 和 0.03。',
  }];
}

// 行政区划的粗一级是闭集、细一级是自由文本 —— 两级的联动关系在契约里就已经断了。
//
// 声明为「省市联动」的一对输入，交付出来是两个互不相干的文本框：选完省，市那一格既不收窄
// 也不校验，一个 MS 省的记录填得进 GO 省的城市。这一条判的不是渲染器缺一个级联控件，而是
// **契约本身已经说不出那个依赖了** —— `fields[]` 上没有任何键能表达「B 的取值集合由 A 决定」
// （`field-render.tsx` 与 `record-form-dialog.tsx` 都不读这样的键），所以粗一级一旦写成闭集、
// 细一级写成开放文本，两级之间就只剩下同表相邻这一个巧合。
//
// 判据要的是**两级同时在一张表上、且恰好一紧一松**：粗的那一列有闭集（`status`/`select`/
// `relation` 或自带 `options`），细的那一列没有。反过来两列都是自由文本时缺的是别的东西
// （闭集本身），两列都是闭集时联动仍然缺但至少每一格都拦得住非法值，那是渲染器的欠账而不是
// 契约的谎；只有一紧一松这一种形状，是「粗的看起来做对了，于是没人再看细的那一格」。
//
// `transitions` 是排除项而不是修饰：这个语料里 `Estado` / `status` 绝大多数是**生命周期**，
// 不是联邦州 —— j30-inspecao 的 `Feature.status`「Estado」取值是 NA / NF / Desconhecido，
// 配上同表的 `city`「Cidade」时按纯词表判会误报两次。带 `transitions` 的那一列是这张表的状态
// 机，不可能是行政区划，先排掉它误报就归零。
//
// 语料标定（72 份 derive 载荷 605 个实体 + 417 个出厂 pack 1470 个实体 = 2075 个实体）：
// 满足「同表同时有粗细两级」的实体 **1 个**，命中 **1 个**；出厂 pack 命中 0 个。
// 命中的那一个是 complex-saas-23-auroque 的 `Produtor`：`state`「UF」是 `status` 带 MS/MT/GO
// 等 6 个取值的闭集，`city`「Município」是 `text`、没有 options、也没有任何东西把它绑到 UF 上。
// 不排 `transitions` 的话同一批语料上是 3 个命中 2 个误报——误报率 67%，这道门就不能要。
//
// `Estado` / `State` 故意不在粗一级词表里。这两个词在同一批语料里出现 29 次，**全部**是生命
// 周期（New/In review/Quoted、online/offline/em manutenção、NA/NF/Desconhecido…）；真的是联邦
// 州的那三列，作者写的标签是 `UF`、`州（UF）`、`州`。收进词表换不来任何命中，只会把误报搬回来。
const ADMIN_COARSE = /^(省|省份|所在省|uf|province|州)$|省份$|所在省$/iu;
const ADMIN_FINE = /^(市|城市|所在市|地市|city|municipio|município|cidade)$|城市$|所在市$|地市$/iu;
/** 取值被关住了的列 —— 与 `approverCollectedAsText` 的 `FREE_TEXT` 互为反面。 */
const CLOSED_SET_TYPES = new Set(['status', 'select', 'multiselect', 'relation']);

const fieldWords = field => [String(field?.label ?? '').trim(), String(field?.name ?? '').trim()];
const closedSet = field => CLOSED_SET_TYPES.has(String(field?.type ?? '').toLowerCase())
  || (Array.isArray(field?.options) && field.options.length > 0);

export function administrativeCascadeLost(payload) {
  const app = payload?.app ?? payload ?? {};
  const problems = [];
  for (const entity of app.entities ?? []) {
    const fields = Array.isArray(entity?.fields) ? entity.fields : [];
    // 带状态机的那一列是生命周期,不是行政区划。
    const coarse = fields.filter(field => !Array.isArray(field?.transitions)
      && fieldWords(field).some(word => ADMIN_COARSE.test(word)));
    const fine = fields.filter(field => !coarse.includes(field)
      && fieldWords(field).some(word => ADMIN_FINE.test(word)));
    for (const outer of coarse) {
      for (const inner of fine) {
        if (!closedSet(outer) || closedSet(inner)) continue;
        problems.push(`${entity.name}.${outer.name}（${outer.label ?? outer.name}，`
          + `${outer.type}，${(outer.options ?? []).length} 个取值）→ `
          + `${entity.name}.${inner.name}（${inner.label ?? inner.name}，${inner.type}，无取值）`);
      }
    }
  }
  if (problems.length === 0) return [];
  return [{
    severity: 'warn',
    code: 'NOCODE_ADMINISTRATIVE_CASCADE_LOST',
    detail: `${problems.length} 对行政区划列是「粗的一级是闭集、细的一级是自由文本」。`
      + '声明为联动的一对输入，交付出来是两个互不相干的框：粗的那一格选完，细的那一格既不'
      + '收窄也不校验，于是一条 MS 省的记录填得进另一个省的城市，而每一道静态门都是绿的。',
    problems: problems.slice(0, 8),
    ...(problems.length > 8 ? { andMore: problems.length - 8 } : {}),
    fix: '契约里没有「B 的取值由 A 决定」这个键，所以只有两条路能真的把关系留住：'
      + '把细的那一级也声明成闭集（`options` 写全，取值里带上它属于哪一个粗级，'
      + '例如 `"MS / Campo Grande"`），一格就同时说清了两级；'
      + '或者把细的那一级提成自己的实体、`relation` 指过去，并在那张表上放一列指向粗级的'
      + '`relation` —— 关系边是这份契约唯一能表达从属的东西。'
      + '要是这一对本来就不联动（两个独立的自由填写字段），把粗的那一级的 `options` 也去掉，'
      + '让两格一样松：现在这个形状的问题正是**看起来**联动。'
      + '展开写法见 `references/derive-payload.md` 的'
      + '「联动的两级，要么两级都是闭集，要么提成一张表」。',
    why: '实测一份巴西畜牧台：`Produtor` 的 UF 是 MS/MT/GO 六选一的闭集，Município 是一个'
      + '空文本框。验收按「省市联动」这一条去点，看到的是两个各自为政的输入，'
      + '声明里的联动关系一个字都没剩下。',
  }];
}

// 取消要填的那个原因，没有任何一条边要它。
//
// 这一条与 `transitionRequireFieldsUnsaid` 判的是**同一件事的另一半**，而那一半漏掉它有两个
// 各自成立的理由，都是在语料上量出来的：
//
// 1. 那条判据要求终态**只有一个**（`sinks.length !== 1` 就跳过）。一份定制家具订单
//    `CustomOrder` 有两个终态 —— `Delivered` 和 `Cancelled` —— 于是整个实体不再被问，
//    而它明明声明了 `cancelReason`「Cancellation reason」这一列。
// 2. 那条判据只要作者在**任意一条**边上写过一次 `requireFields` 就整个实体放行
//    （`everRequires`）。
//
// 这里判的是更硬的一种矛盾：这张表上有一列，它的名字**同时**说了「原因」和「取消/驳回/作废」
// 这个具体动作 —— `cancelReason`、`rejectReason`、`Motivo da suspensão`。这样一列只为那一次
// 动作存在，别的时候永远是空的。而如果走进那个状态的边不要求它，那一列就是个摆设：
// 对话框直接跳确认，点完记录就变成 已取消，原因那一格从头到尾没出现过，服务端
// （`repository.ts` 的 `transition.requireFields` 检查）也没有任何东西会拦。
//
// 只判**走进**取消态的边，不判**离开**它的。`Rejected → Draft`「退回修改」是一条恢复边，
// 它当然不该要求驳回原因 —— j29-accounting 那一份按「边的标签里有取消词」判会把这条恢复边
// 报出来，而它是对的。改成看 `to` 之后误报归零。
//
// 语料标定（72 份 derive 载荷 + 417 个出厂 pack）：
// * 按「凡是取消边都得要原因」判：808 条边里 792 条会被报出来 —— 98% 的命中率就是噪音，
//   因为绝大多数取消本来就不需要理由。这条判据被否掉了。
// * 按「表上有 `原因` 列的取消边」判：38 条边 22 条报出 —— 58%，还是太宽，
//   `备注`/`说明` 这类通用列会被当成取消原因。
// * 按现在这条（原因列的名字点了那个具体动作、且只看走进取消态的边）判：13 条边命中 **1** 条，
//   另外 12 条都**正确地**在 `requireFields` 里写了它。出厂 pack 命中 0 条。
//   命中的那一条就是上面的 `CustomOrder`。
const CANCELLING_ACT = /取消|作废|退单|驳回|拒绝|暂停|停用|suspens|cancel|reject|refus|void|declin|iptal|anulad|recusad/iu;
const EXPLAINS_WHY = /原因|理由|事由|reason|motivo|gerekçe|neden|raison|razón|justificativa/iu;

export function cancellationReasonUncollected(payload) {
  const app = payload?.app ?? payload ?? {};
  const problems = [];
  for (const entity of app.entities ?? []) {
    const fields = Array.isArray(entity?.fields) ? entity.fields : [];
    // 名字同时说了「原因」和那个具体动作的列 —— 它只为那一次动作存在。
    const dedicated = fields.filter(field => {
      const words = fieldWords(field).join(' ');
      return EXPLAINS_WHY.test(words) && CANCELLING_ACT.test(words);
    });
    if (dedicated.length === 0) continue;
    for (const field of fields) {
      for (const edge of field?.transitions ?? []) {
        const to = String(edge?.to ?? '');
        if (!CANCELLING_ACT.test(to)) continue;
        // 离开取消态的是恢复边（`已驳回 → 草稿`「退回修改」），它不该要求驳回原因。
        const from = Array.isArray(edge?.from) ? edge.from : [edge?.from];
        if (from.some(state => state && CANCELLING_ACT.test(String(state)))) continue;
        const required = (edge?.requireFields ?? []).map(name => String(name));
        if (required.some(name => EXPLAINS_WHY.test(name))) continue;
        problems.push(`${entity.name}.${field.name} → ${to}`
          + `${edge?.label ? `（${edge.label}）` : ''}：这张表声明了 `
          + `\`${dedicated.map(item => item.name).join('`、`')}\`，而这条边的 requireFields 是 `
          + `${required.length === 0 ? '空的' : `\`${required.join('`、`')}\`，里面没有它`}`);
      }
    }
  }
  if (problems.length === 0) return [];
  return [{
    severity: 'warn',
    code: 'NOCODE_CANCELLATION_REASON_UNCOLLECTED',
    detail: `${problems.length} 条走进取消态的边，没有要求那张表专门为它声明的原因列。`
      + '那一列的名字点了「取消/驳回」这个具体动作，所以它只为这一次动作存在；'
      + '边不要它，对话框就直接跳确认 —— 点完记录已经取消，原因那一格从头到尾没出现过，'
      + '而那一列在库里永远是空的。',
    problems: problems.slice(0, 8),
    ...(problems.length > 8 ? { andMore: problems.length - 8 } : {}),
    fix: '在这条边上写 `"requireFields": ["<那一列>"]`。服务端 `repository.ts` 读它，'
      + '缺值就拒绝这次流转；`record-form-dialog.tsx` 因此会在确认之前把那一格画出来。'
      + '要是取消原因本来是**选一个**加上「选了其他再填文本」，那就声明两列：'
      + '一列带 `options` 的闭集放进 `requireFields`，另一列自由文本承接「其他」；'
      + '契约表达不了「选了其他才必填」，所以闭集那一列是必填的那一个。'
      + '要是这次取消真的不需要理由，把那一列删掉 —— 一个永远空着的列比没有这一列更糟。'
      + '展开写法见 `references/derive-payload.md` 的'
      + '「A terminal edge may require the column that explains it」。',
    why: '实测一份定制家具订单台：`CustomOrder` 声明了 `cancelReason`「Cancellation reason」，'
      + '八个状态里 `Cancelled` 是终态之一，而「Cancel」那条边的 requireFields 是空的。'
      + '验收按「取消要填原因、选了其他要填文本」去点，看到的是一个直接跳出来的确认框，'
      + '声明里那两个输入一个都没出现。'
      + '既有的 `NOCODE_TRANSITION_REQUIRE_FIELDS_UNSAID` 看不见它：那条判据要求终态只有一个，'
      + '而这张表有 `Delivered` 和 `Cancelled` 两个。',
  }];
}
