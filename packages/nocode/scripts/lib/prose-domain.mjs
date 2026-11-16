// 散文 PRD 的域,把「作者已经写下来但产物里没有」的那几件事读出来。
//
// ## 为什么这个模块存在
//
// R15 的五条 lane 全部合并之后,五道 R13 题的密度增益是 **0.000** —— 而查清的原因比预想的
// 靠上游整整一层:R13 五道题全是散文 PRD,一个 §9 都没有,走的是 `--draft` → `prdDraft()`。
// 而那条路上产出的域是残缺的,四行实测(99 个字段,`nocode prd-payload --draft` 的真实产物):
//
//   实测                    数字        后果
//   `options` 的唯一来源     `prdProseLifecycles` 一条正则   枚举密度 **3.0%**(出厂 22.0%)
//   `relation` 型字段        **0 个**                        `relationEdges()` 空集,`rollup` 结构上不可达
//   字段连 `name` 都没有     **57.6%**(99 里 57)            `formula`/`lookupField` 全部不可达
//   带分组键的视图           **0 个**(38 个视图全 EntityList) `colorField` 无处可挂
//
// 不是「类型推断把该闭值的列判成 text」,是**那条路上没有门**。这个模块开那几道门。
//
// ## 判据的输入集(这个模块的全部纪律)
//
// **只读结构。** 具体到这四件事,结构分别是什么:
//
//   闭值集    分隔符的种类、由它连起来的元素**个数**、每个元素的**字符长度上界**、元素是否
//             互不相同、以及那一整段**紧贴**在哪个 token 后面(零间隔)。
//   relation  一个 token 是否**等于**这份域已经声明过的某个实体标签,以及它出现在哪个子句里
//             (子句的主语是谁)。标签在这里是**标识**——指向哪个实体——不是证据。
//   看板       「恰好一个实体带状态机」这个**计数**。
//   name      标签里的 ascii 字符,以及字段在实体里的**下标**。
//
// **不读业务词、不读中文、不读字段名的语义、不堆句式正则。** 仓库里已经有 11 个读名字的
// 猜测器,这里不长第 12 个。`prose-domain.test.mjs` 把这条钉成**行为**断言:把请求里所有
// 实体名与字段名换成 `q7x`/`f0b` 之类的乱码,输出必须逐位不变(除了那些名字本身)。
// 源码断言可以被绕过,行为断言不行。
//
// ## 被量过之后**拒掉**的判据(写在这里,免得下一轮有人重新发明它)
//
// 1. **「字段标签**包含**某个实体标签」⇒ relation。** 417 个出厂包、890 个真 `relation`
//    字段的答案键上,「标签**恰好等于**目标实体标签」的召回是 62.9%,而反过来当判据用
//    (标签等于同包另一个实体的标签 ⇒ 是 relation)精确率只有 **76.4%**;把分母限制到开放
//    类型(text/relation/select/…)也只抬到 **80.3%**。远在 95% 门槛之下,假阳性是
//    119 个 `text`、36 个 `select`。所以**不用字段标签**判 relation,改用**子句**:
//    `<主语实体>…<其它实体>` 这个形状本身就是这一族 PRD 写关系摘要的方式,而 §3 的
//    `NOT_AN_OBJECT` 早就认得「关系」是文档在谈自己。R13 四份散文 PRD 上 14 条关系、
//    **0 个假阳性**。
//
// 2. **「括号里的斜杠序列」不看它贴在什么后面。** 只看括号内容的话,`销售导出（Excel/PDF）`
//    (导出格式)、`地址（省/区县）`(地址构件)、`（按姓名/墓穴编号）`(搜索键)全都命中,
//    12 个候选里只有 5 个是真的取值域 —— 42%。而要求它**紧贴在一个已声明的字段标签后面**
//    (零间隔)之后,R13 四份 PRD 上 2 个候选、2 个都对。间隔放宽到 3 个字符就立刻串味:
//    `到期日或重复到期日、频率（月/双周/年/一次性）` 里 `到期日` 会去认领 `频率` 的取值域。
//    **零间隔是判据的一部分,不是实现细节。**
//
// 3. **括号里的头 token 含有某个实体标签 ⇒ 那是那个实体的一个枚举字段。** 这是第 2 条的
//    放宽版,精确率 42%(见上),被同一组反例否掉。
import { bareLabel, splitOutsideBrackets, statedFields } from '../prd-prose.mjs';

// 一个取值(不是一个字段标签)的字符长度上界。
//
// 出厂语料 417 个包、2486 个带 `options` 的字段、10250 个选项:中文标签的 p50 是 3 字、
// p99 是 5 字、p99.9 是 12 字。取 6 是 p99 之上、字段标签的下界(`FIELD_LABEL_CEILING`
// 是 12)之下 —— 一个 12 字的 token 在这一族 PRD 里是个字段名或者一句话,不是一个取值。
// 上界收紧的直接收益是把 `（形如 `/memorial/joao-batista-da-silva`）` 这种路径示例挡在外面,
// 它的元素有 22 个字符。
const VALUE_CEILING = 6;

// 一个字段能有多少个取值。
//
// 同一份语料:每字段的选项数 p50 = 4、p99 = 7、**max = 10**、min = 2。所以下界 2(一个值
// 不是一个取值域)、上界 10(语料自己的最大值)。超出上界的括号内容是一句被斜杠切碎的话,
// 不是一个枚举。
const VALUE_COUNT_FLOOR = 2;
const VALUE_COUNT_CEILING = 10;

// 取值域的分隔符。`/` 与全角 `／`,**不含** `、`。
//
// 这不是偏好,是这一族 PRD 自己的用法,而两者混在一起就分不开了:`、` 在同一份文档里既连
// 取值(`待处理、已交付、已取消`)又连**字段**(`（含客户类型、产品选择、支付方式、预计交付
// 日期、地址、邮箱、备注）`),而 `/` 在四份 PRD 的全部括号里只连取值。用 `、` 当判据就等于
// 把「销售添加页有哪些字段」读成「销售添加是一个七值枚举」。
//
// `、` 连接的取值域仍然读得到,只是走另一扇已经存在的门:`lifecycleDeclaration` 的
// `<主语>状态：a、b、c`,它把 `、` 的歧义交给「主语以状态/生命周期结尾」去消解。
const VALUE_SEPARATORS = '/／';

// 一段紧贴在 token 后面的括号。零间隔 —— 见文件头「被拒掉的判据」第 2 条。
const ADJACENT_PARENTHETICAL = /^[（(]([^）)]{1,60})[）)]/u;

// 一个 token 的左边界:分隔符、标点、markdown 记号、空白。判据里只有「边界」这一件事,
// 边界字符是什么词无关。
const TOKEN_BOUNDARY = new Set([
  ...'、，,;；。：:（()）【】「」『』“”\'"|/／\\ \t\n\r　',
  ...'*-+>#[]',
]);

/**
 * 一段括号内容读成一个取值域,读不成就是 `null`。
 *
 * 四条,全是结构:分隔符切出 2..10 个元素、每个元素 1..6 字符、元素互不相同、且切之前那一段
 * 本身不带**别的**分隔符(带了就说明这不是一个纯粹的斜杠序列,而是一句话)。
 */
export function valueSet(inner) {
  const body = String(inner ?? '').trim();
  if (body === '') return null;
  const items = splitOutsideBrackets(body, VALUE_SEPARATORS).map(item => item.trim());
  if (items.length < VALUE_COUNT_FLOOR || items.length > VALUE_COUNT_CEILING) return null;
  if (!items.every(item => item.length >= 1 && item.length <= VALUE_CEILING)) return null;
  if (new Set(items).size !== items.length) return null;
  return items;
}

/**
 * 一个字段标签在请求正文里紧跟着的那个取值域,或者 `null`。
 *
 * `label` 是**这份域已经声明过的**字段标签 —— 这一条是判据的前提而不是过滤:这个函数不去
 * 请求里找「哪些 token 像字段」,它只回答「作者在别处有没有为这个已声明的字段列出取值」。
 * 所以它读到的每一个取值域都挂在一个已经存在的列上,不会长出新列。
 *
 * 出现多次时取**第一次**(文档序)。同一个取值域在这一族 PRD 里往往写三四遍
 * (`客户类型（个人/企业）` 在 frappe-complex-03 里出现 4 次),而它们逐字相同;真不相同时
 * 第一次是作者先说的那一次,并且这个选择让同一份输入总是得到同一份输出。
 */
export function statedValueSet(text, label) {
  const needle = bareLabel(label);
  if (!needle || needle.length < 2) return null;
  const body = String(text ?? '');
  for (let at = body.indexOf(needle); at >= 0; at = body.indexOf(needle, at + 1)) {
    // 左边界:`频率` 要认领 `（月/双周/年/一次性）`,而 `重复到期日` 里的 `到期日` 不能。
    if (at > 0 && !TOKEN_BOUNDARY.has(body[at - 1])) continue;
    const tail = ADJACENT_PARENTHETICAL.exec(body.slice(at + needle.length));
    if (!tail) continue;
    const values = valueSet(tail[1]);
    if (values) return values;
  }
  return null;
}

/**
 * 请求为这份域的字段列出的取值域,`"<实体标签>\u0000<字段标签>" -> [值]`。
 *
 * `objects` 是 `prdProseObjects` 的产物 —— 已声明的实体与它们已声明的字段。这个函数不新增
 * 字段,只给已有的字段补取值。
 */
export function statedValueSets(text, objects) {
  const found = new Map();
  for (const object of objects ?? []) {
    for (const field of object.fields ?? []) {
      const values = statedValueSet(text, field);
      if (values) found.set(`${object.label}\u0000${field}`, values);
    }
  }
  return found;
}

// 一条子句。`。；;` 分句,`，,` **也**分 —— 因为这一族 PRD 的关系摘要是拿 `，` 把几条独立的
// 关系陈述串在一行里的:「用户属于某个经销商(branch_id),销售记录关联客户、产品和支付信息,
// 活动日志记录用户操作,报价存档仅属于创建者」是**四条**陈述而不是一条。只按 `。；;` 切,
// 这一行会读成「用户 → 经销商,产品,销售,客户,支付,活动日志,报价存档」—— 一条 7 个目标的
// 假关系,而真答案是三条各 1..3 个目标的真关系。
const CLAUSE = /[。；;，,]/u;

// 子句左端的 markdown 记号与已被抹掉的字段占位。判据里只有「跳过非内容前缀」这一件事。
const CLAUSE_LEAD = /^[-*+\s\u0001]*(?:\*\*)?/u;
// 子句自己的引导语,`<不超过八字>：`。`关系：计划账单可关联账户或负债` 里的主语是 `计划账单`
// 而不是 `关系` —— 而 §3 的 `NOT_AN_OBJECT` 早就认得「关系」是文档在谈自己,所以这里只要
// 把那个前缀跳过去,不需要认识它是哪个词。
const CLAUSE_LEAD_IN = /^[^:：]{1,8}[:：]\s*/u;

/**
 * 请求在对象段里陈述的实体间关系,`{ from, to }` 一条一条。
 *
 * 判据是**子句**而不是字段标签,理由写在文件头「被拒掉的判据」第 1 条:字段标签含实体标签
 * 这个判据在 890 个真 relation 字段的答案键上精确率只有 76.4%。
 *
 * 一条子句给出一条(或几条)关系,当且仅当:
 *   1. 抹掉这份域**已声明的所有字段标签**之后,子句里还剩下两个以上不同的已声明实体标签。
 *      抹掉字段是关键的一步:`- **统计**：每一逝者页面记录访问量、蜡烛数、鲜花数、照片数、
 *      记忆数、评论数` 里 `照片数`/`记忆数`/`评论数` 都含着实体标签,不抹就是三条假关系。
 *   2. 剩下的实体不是**全部** —— 一个句子把每个实体都点一遍,那是对象枚举句
 *      (`核心对象包括：…`),不是关系陈述。这一条是计数,不是词汇。
 *   3. 主语确定:子句自己以某个实体标签开头(跳过 markdown 记号与 `<八字以内>：` 引导语),
 *      或者这一行处在某个实体的 `**标签**` 小节之下。定不下来就沉默。
 *
 * `from` 是主语,`to` 是同一子句里其余的实体。方向是子句的方向:说「A 关联 B」的是 A,
 * 所以外键落在 A 上 —— 这与出厂语料的 `relationEntity` 同向(子实体持有指向父实体的列)。
 */
export function statedRelations(objectSectionLines, objects) {
  const labels = new Map();
  for (const object of objects ?? []) {
    const bare = bareLabel(object.label);
    if (bare && bare.length >= 2 && !labels.has(bare)) labels.set(bare, object.label);
  }
  // 长的先抹,短的后抹:`计划账单` 要在 `账单` 之前被认掉。
  const fields = [...new Set((objects ?? []).flatMap(object => object.fields ?? []))]
    .sort((left, right) => right.length - left.length);
  const relations = [];
  const seen = new Set();
  let open = null;
  for (const raw of objectSectionLines ?? []) {
    const line = String(raw ?? '').trim();
    if (line === '' || line.startsWith('|')) continue;
    // 这一行开了哪个实体的小节。判据只是「行首那个 token 是不是一个已声明的实体标签」。
    const head = /^(?:[-*+]\s*)?(?:(?:\*\*|__)([^*_:：|]{1,24})(?:\*\*|__)|#{1,6}\s+([^#|]{1,24})|([^:：*]{1,24}?))\s*[:：]?/u
      .exec(line);
    const opener = bareLabel(String(head?.[1] ?? head?.[2] ?? head?.[3] ?? '').replace(/^\*+|\*+$/gu, '').trim());
    if (labels.has(opener)) open = opener;
    for (const clause of line.split(CLAUSE)) {
      if (clause.trim() === '') continue;
      // 已声明的字段标签换成一个不可能出现在正文里的占位,而不是删掉 —— 删掉会把两侧的字
      // 粘起来,粘出来的可能正好是另一个实体标签。
      let residue = clause;
      for (const field of fields) residue = residue.split(field).join('\u0001');
      const named = [...labels.keys()].filter(label => residue.includes(label));
      // 每个实体都点了一遍 ⇒ 对象枚举句。计数,不是词汇。
      if (named.length === 0 || named.length === labels.size) continue;
      const lead = residue.replace(CLAUSE_LEAD, '');
      const afterLeadIn = lead.replace(CLAUSE_LEAD_IN, '');
      // 主语:子句自己开头的那个实体,否则这一行所在小节的那个实体。定不下来就沉默。
      const subject = named.find(label => lead.startsWith(label) || afterLeadIn.startsWith(label))
        ?? (labels.has(open) ? open : null);
      if (!subject) continue;
      // 主语来自小节标题时,子句里剩下的那**一个**实体就是目标(「关联至逝者」);主语来自子句
      // 自己时,句里必须另有实体,否则这只是一句关于它自己的话。
      if (named.length === 1 && named[0] === subject) continue;
      for (const target of named) {
        if (target === subject) continue;
        const key = `${subject}\u0000${target}`;
        if (seen.has(key)) continue;
        seen.add(key);
        relations.push({ from: labels.get(subject), to: labels.get(target) });
      }
    }
  }
  return relations;
}

/**
 * 请求里写了取值域、而这份域没有任何字段能认领它的那些位置。
 *
 * 报出来而不是接上。判据的前提是「取值域紧贴在一个**已声明的**字段标签后面」,而
 * frappe-complex-03 的 §3 是一句 run-on 枚举、一个字段都没列,于是它 §5 里的
 * `客户类型（个人/企业）`、`信用卡（单次/分期）` 在这份域里无处可挂。
 *
 * 把它们当字段接上就是**凭一个括号造一列** —— 那条判据量过:只看括号内容,R13 四份 PRD 上
 * 12 个候选里 5 个是真的取值域(42%),另外 7 个是导出格式(`Excel/PDF`)、地址构件
 * (`省/区县`)与搜索键(`按姓名/墓穴编号`)。所以这里给出的是**位置**:紧贴在括号前面的那个
 * token,原样。作者(在这条路上就是下一轮)看一眼就知道要把哪个字段补进 §3。
 */
export function unclaimedValueSets(text, objects) {
  const claimed = new Set((objects ?? []).flatMap(object => (object.fields ?? []).map(field => bareLabel(field))));
  const body = String(text ?? '');
  const found = new Map();
  for (const match of body.matchAll(/[（(]([^）)]{1,60})[）)]/gu)) {
    const values = valueSet(match[1]);
    if (!values) continue;
    // 紧贴在括号前面的那个 token —— 左边界是分隔符,与 `statedValueSet` 同一条。
    const before = body.slice(0, match.index);
    let at = before.length;
    while (at > 0 && !TOKEN_BOUNDARY.has(before[at - 1])) at -= 1;
    const head = before.slice(at).trim();
    if (!head || head.length > 12 || claimed.has(head)) continue;
    if (!found.has(head)) found.set(head, values);
  }
  return [...found].map(([label, values]) => ({ label, values }));
}

// 一句请求文字点名了一个**开关控件**。
//
// 只有控件名,没有别的:复选框 / 勾选框 / 勾选 / 开关 / checkbox / toggle。不读它旁边那个
// 名词,不猜那个字段该叫什么 —— 猜出来的那一列会带着一个作者没写过的名字进路由表、进数据库、
// 进契约,而这个仓库已经为「凭一个括号造一列」翻过一次车了(见 `unclaimedValueSets`)。
const BOOLEAN_CONTROL = /复选框|勾选框|勾选|多选框|开关|checkbox|check box|toggle/iu;

/**
 * 请求点名了开关控件、而这份域里一个 `boolean` 字段都没有的那些位置。
 *
 * 这一条是**逐层量出来的**,不是猜的。frappe-light-c-only-02 的 §5 写着
 * 「账单勾选：在账单页面每个账单名称前方添加复选框」,而它的 §3 核心对象那一句
 * 「计划账单（名称、类别、预期金额、到期日或重复到期日、频率、提醒天数、关联账户/负债）」
 * 里没有这一列。逐层实测:
 *
 *   ② `prd-payload --draft` 的字段类型直方图 `boolean: 0`
 *   ③④ 于是 domain plan 与 `contract.ts` 上也是 0
 *   ⑤ 渲染器**有**这个分支 —— `entity-form.tsx` 的 `type === 'boolean' ? <Checkbox …>`
 *
 * 也就是说消费端一直就绪,断口在①声明端。把同一句话补进 §3 之后再量一次:
 * 「…、是否已支付」→ `field9:boolean`,`<Checkbox>` 就出现了。所以这里要做的**不是**从
 * 「复选框」这三个字反推一个字段名接上去,而是把这个位置报出来,让作者把那一列写进 §3。
 *
 * 为什么不自动注入:一个 `boolean` 列注入错了实体,页面上会长出一个能勾、勾了也存得住、
 * 但和产品语义无关的复选框 —— 看起来是对的,这正是 R17 明令要避免的那一类。
 *
 * 报出来的是**控件词自己所在的那一小段**(词前 12 字到词后 20 字),原样。截在词的两侧而不是
 * 取行首:一份 PRD 的 §1 范围句是一整行 run-on 枚举,取行首 40 字会把控件词本身截掉,报出来的
 * 位置里读不到它 —— 那就不是「点名」了。
 */
export function unstatedBooleanControls(text, objects) {
  const list = objects ?? [];
  // 已经有 `boolean` 的域什么都不报 —— 声明已经在了,这条判据就无话可说。
  const declared = list.some(object => (object.fields ?? [])
    .some(field => String(field?.type ?? '').toLowerCase() === 'boolean'));
  if (declared) return [];
  const found = new Map();
  for (const raw of String(text ?? '').split(/\r?\n/u)) {
    const line = raw.replace(/^[\s>*+-]+/u, '').replace(/\*\*|__/gu, '').trim();
    if (!line) continue;
    const hit = BOOLEAN_CONTROL.exec(line);
    if (!hit) continue;
    const from = Math.max(0, hit.index - 12);
    const where = line.slice(from, hit.index + hit[0].length + 20);
    if (!found.has(where)) found.set(where, hit[0]);
  }
  return [...found].map(([where, control]) => ({ where, control }));
}

// `derive` 自己合成字段名的那个式子,原样照抄。
//
// 抄而不是重新发明,是因为**两边必须给出同一个名字**。`contract-commands.mjs` 的
// `normalizeFieldNames` 对一个没有 `name` 的字段写 `asciiCamel(label) ?? field<下标+1>`,
// 而 `<下标+1>` 是字段在**实体里的位置**;这份草案会把字段重排(声明字段 → 照片 → 状态),
// 所以草案预测不出 derive 会给出的下标,于是任何引用那一列的声明(`formula` /
// `lookupField` / `rollup` / 视图 `colorField`)都指不到东西 —— 这就是这三个键在散文路径上
// 全部不可达的单一根因。草案自己把名字写下来,derive 的 `given !== ''` 分支就原样放行,
// 两边一致。
const FIELD_NAME = /^[a-z][A-Za-z0-9]*$/u;

/** `asciiCamel`,与 `contract-commands.mjs` 逐字同构。 */
export function asciiCamel(text) {
  const words = String(text ?? '')
    .replace(/[^A-Za-z0-9]+/gu, ' ')
    .trim()
    .split(/\s+/u)
    .filter(Boolean);
  if (words.length === 0) return null;
  const camel = words
    .map((word, index) => {
      const lower = word.toLowerCase();
      const kept = /^[A-Za-z][A-Za-z0-9]*$/u.test(word) && word !== word.toUpperCase() ? word : lower;
      return index === 0
        ? kept.charAt(0).toLowerCase() + kept.slice(1)
        : kept.charAt(0).toUpperCase() + kept.slice(1);
    })
    .join('');
  return FIELD_NAME.test(camel) ? camel : null;
}

/**
 * 一个字段的 ascii 名,以及名字定不下来时的诚实答案。
 *
 * 三个来源,按顺序:词典(语料自己同意的 1,137 对 label→name 之类)、标签里的 ascii、
 * 以及 `field<下标+1>` —— 最后那个与 derive 的兜底**同一个式子**,只是下标由草案自己按
 * **最终**字段顺序给出,所以两边落在同一个名字上。
 *
 * `field<n>` 不是音译。音译会把一个没人选过的英文词写进路由表、数据库和契约,像是有人选过;
 * `field3` 印在报告里,读的人一眼看出这一列的名字还没定,而**它已经可以被引用了** ——
 * 这就是这一条的全部目的。
 */
export function draftFieldNames(labels, known = new Map()) {
  const taken = new Set();
  const claim = candidate => {
    let name = candidate;
    for (let suffix = 2; taken.has(name); suffix += 1) name = `${candidate}${suffix}`;
    taken.add(name);
    return name;
  };
  const names = [];
  const synthesized = [];
  (labels ?? []).forEach((label, index) => {
    const dictionary = known.get(label) ?? known.get(bareLabel(label)) ?? null;
    const resolved = (dictionary && FIELD_NAME.test(dictionary) ? dictionary : null)
      ?? asciiCamel(bareLabel(label));
    if (resolved) { names.push(claim(resolved)); return; }
    const name = claim(`field${index + 1}`);
    names.push(name);
    synthesized.push({ name, label });
  });
  return { names, synthesized };
}

// 作者用**括号**列出来的一串字段。
//
// `（含客户类型、产品选择、支付方式、预计交付日期、地址、邮箱、备注）` —— frappe-complex-03
// §5 L23,逐字节原文。这是作者写下来的字段清单,而它在产物里一个都没有:那 9 个实体一共只声明
// 了 13 个字段,7 个各只有一个 `name`,核心销售实体 Entity4 只有 4 个。
//
// 断口在 `elaborateSection` 的 `FIELD_DECLARATION_LEAD`:那道门要求作者**字面写出「字段」
// 两个字**(字段包括 / 包含字段 / fields include)。这道门是量出来的,不是随手设的 ——
// 放宽到只要「包含/包括」两个字(`FIELD_LEAD_ONLY`)会引入 30 个假阳性,把 `销售添加`、
// `销售列表` 这些**操作名**当成字段;而收到「字面写出字段」精确率是 100%(2 行命中、16 个真
// 字段、0 个假阳性)。所以那道门是对的,不动它。
//
// 那为什么这一条又能报?因为它读的是**另一个结构**:一个由 `含 / 包含 / 包括` 开头的括号。
// 括号是作者主动划出来的边界 —— 括号里的东西是括号外那个东西的组成部分,这是标点的语义,不是
// 业务词的语义。量过:5 份 PRD 一共 6 个这样的括号,`statedFields` 自己那条「至少两项」的规则
// 免费滤掉全部 3 个单项假阳性(`（含销售区域）`、`（含金额）`、`（含“Teklif Arşivim”）`),
// 剩下 3 个各给出 5 / 2 / 7 个字段,**14 项全部是真字段,0 个假阳性,精确率 100%**。
// 其中两个还能在 PRD 别处找到逐字复述(§7 L51 把那 7 项重列了一遍,§5 L60 把那 5 项重列了
// 一遍),也就是作者说了两次而产物听漏了两次。
//
// ## 为什么只报、不注入
//
// 铁律:不自动注入猜出来的声明。这一条的精确率是 100%,但它给不出**这串字段属于哪个实体**。
// 括号挂在 `销售管理` 这个**模块名**上,而模块名到实体的映射是另一个判据(`MODULE_SUFFIX`
// 把 `销售管理` 剥成 `销售` 是对的,`销售列表页` 剥成 `销售列表` 就不是),而且一个模块的括号
// 里可能混着两个实体的列(`客户类型` 是销售上的一列还是客户上的一列?PRD §5 L25 两边都写了)。
//
// 猜错实体的代价不是「少一列」而是「多一列且看起来是对的」:一个挂错实体的 `预计交付日期`
// 会进契约、进数据库、进表单,能填能存,和产品语义无关 —— 半张着色正确的看板比不着色更糟。
// 所以给出位置和原文,让作者把 `字段` 两个字写进那一行,那道 100% 精确率的门自己就会读到它。
const PARENTHESISED_FIELDS = /[（(]\s*(?:含|包含|包括)\s*([^）)]{2,})\s*[）)]/gu;

/**
 * 作者用括号列出、而这份域里没有落地的那些字段串。
 *
 * 每条是 `{ where, fields }`:`where` 是括号所在那一行的原文(去掉 bullet 与加粗记号),
 * `fields` 是 `statedFields` 从括号里读出来的标签 —— 用的是**同一个** `statedFields`,
 * 不是另写一份,所以这里报出来的每一项都是那道门认得的形状,作者补上「字段」两个字之后
 * `elaborateSection` 会读出**一模一样**的列表。
 *
 * 已经落地的不报:一个标签在这份域的任何实体上已经有对应字段了,就从这一条里去掉 ——
 * 剩下的才是缺口。整串都落地了就整条不报。
 */
export function unstatedParenthesisedFields(text, objects) {
  const landed = new Set();
  for (const object of objects ?? []) {
    for (const field of object.fields ?? []) {
      const label = String(field?.label ?? field?.name ?? '').trim();
      if (label) landed.add(bareLabel(label));
    }
  }
  const found = new Map();
  for (const raw of String(text ?? '').split(/\r?\n/u)) {
    const line = raw.replace(/^[\s>*+-]+/u, '').replace(/\*\*|__/gu, '').trim();
    if (!line) continue;
    PARENTHESISED_FIELDS.lastIndex = 0;
    let hit;
    while ((hit = PARENTHESISED_FIELDS.exec(line))) {
      // 同一个读法,同一个「至少两项」的门槛。单项括号(`（含金额）`)在这里自然消失。
      const stated = statedFields(hit[1]);
      const missing = stated.filter(label => !landed.has(bareLabel(label)));
      if (missing.length === 0) continue;
      if (!found.has(line)) found.set(line, missing);
    }
  }
  return [...found].map(([where, fields]) => ({ where, fields }));
}
