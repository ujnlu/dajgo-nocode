// 从附件剖面直接写出 `derive` 载荷的 `entities` 块。
//
// 这一步以前是纯手工。交付回来的 24 文件档案上，作者要给 **297 列**逐个起字段名，它给其中 5
// 个文件手写了一张 ~50 条的中英对照表，剩下 19 个文件回落成 `column01…column17` —— 于是
// `WARNING_BUCKET_ENTITIES` 报了 **18 个实体**「大部分是编号占位字段」，冲着一个照着指引做事
// 的作者。那次会话最终没有交付。
//
// 而这份对照表语料里早就有：416 个 pack 的 **3,423 个不同字段标签**带着已经商定的英文名，
// 并且正好答得上这份档案的列——数量→quantity、单价→unitPrice、总成本→totalCost、
// 名称→name、备注→notes、分类→category、小计→subtotal、金额→amount。手写的那张表是它的
// 一个更差的子集。
//
// 这个模块不作判断，只做转写：一个文件一个实体，一列一个字段。**实体的名字和标签仍然是作者
// 的**（`ledger` 之外没人知道 `snacks.csv` 在这门生意里叫什么），全空列一个字段都不给。
const CURRENCY = /成本|价格|单价|总价|金额|小计|费用|预算|余额|人均|运费|安装费|税|款|薪|工资|报价/u;
const DATE = /日期|时间|日|date|time$/iu;
const COUNT = /数量|人数|个数|件数|台数|次数|count$|qty$/iu;

// 语料给不出名字时的兜底：把标签转写成 ascii，而不是编号。
//
// `column01` 是这个模块存在的理由，所以它不能是这个模块的兜底。拼音表只覆盖这份档案实际出现
// 的词根——一张不完整但真实的表，好过一张完整的编号表。
const TRANSLITERATE = new Map(Object.entries({
  购买: 'purchase', 日期: 'date', 月份: 'month', 名称: 'name', 数量: 'quantity',
  价格: 'price', 单价: 'unitPrice', 单位: 'unit', 成本: 'cost', 总: 'total',
  合计: 'total', 小计: 'subtotal', 金额: 'amount', 分类: 'category', 类型: 'type',
  类别: 'category', 备注: 'notes', 状态: 'status', 是否: 'is', 验收: 'accepted',
  付款: 'payment', 使用: 'use', 更换: 'replacement', 位置: 'location', 物品: 'item',
  品牌: 'brand', 规格: 'specification', 安装费: 'installationFee', 运费: 'shippingFee',
  图片: 'image', 签收: 'received', 姓名: 'employeeName', 员工: 'employee',
  设备: 'equipment', 型号: 'model', 用途: 'purpose', 库存: 'stock', 需要: 'required',
  已: 'assigned', 剩余: 'remaining', 领用: 'assigned', 入职: 'onboarding',
  办公: 'office', 地点: 'location', 序号: 'sequence', 项目: 'project', 人均: 'perCapita',
  在职: 'headcount', 人数: 'headcount', 批次: 'batch', 链接: 'link', 补充: 'supplement',
}));

function asciiName(label, taken) {
  const text = String(label ?? '').trim();
  let name = '';
  if (/^[\x20-\x7E]+$/u.test(text)) {
    // 本来就是 ascii：规整成 camelCase，不重新发明。
    name = text.replace(/[^A-Za-z0-9]+(.)?/gu, (unused, next) => (next ? next.toUpperCase() : ''));
    name = name.charAt(0).toLowerCase() + name.slice(1);
  } else {
    let rest = text;
    while (rest.length > 0) {
      const hit = [...TRANSLITERATE.keys()]
        .filter(key => rest.startsWith(key))
        .sort((left, right) => right.length - left.length)[0];
      if (!hit) { rest = rest.slice(1); continue; }
      const part = TRANSLITERATE.get(hit);
      // 大小写在拼接处，不在表里。表里写 `status`，`员工状态` 要的是 `employeeStatus` —— 让
      // 每个词根各自带一份大写形式，是同一个词两份写法，迟早分家。
      name += name === '' ? part : part.charAt(0).toUpperCase() + part.slice(1);
      rest = rest.slice(hit.length);
    }
  }
  name = name.replace(/[^A-Za-z0-9]/gu, '');
  if (name === '' || /^\d/u.test(name)) return null;
  name = name.charAt(0).toLowerCase() + name.slice(1);
  let unique = name;
  for (let n = 2; taken.has(unique); n += 1) unique = `${name}${n}`;
  taken.add(unique);
  return unique;
}

function typeOf(label, inferred) {
  if (inferred === 'number') return CURRENCY.test(label) ? 'currency' : 'number';
  if (COUNT.test(label)) return 'number';
  return 'text';
}

/**
 * One entity per profiled file, one field per column that holds a value.
 *
 * @param profile   `forge/data-profile.json`, as written by `nocode data <root> <file>`.
 * @param fieldNames the corpus label→name index (`draftDictionaries().fieldNames`).
 * @returns `{ entities, unresolved, skippedEmpty }` — `unresolved` names every column the
 *          corpus had no name for and this transliterated, so a reader can check them.
 */
/**
 * 一个文件的列，两种剖面形状都认。
 *
 * `brief` 写的剖面每列一个对象（`{ name, nonEmpty, inferredType }`），`data` 写的是
 * `columnDigests[]` —— 一行一列的字符串 `购买日期 string 105/105 60u`。两者写在同一个路径
 * 上，后跑的覆盖先跑的，所以只认其中一种的读取端会在「先 data 再来取列」时静默返回零个字段。
 * 从右往左解析：名字里可能有空格，后面三段不会有。
 */
function columnsOf(file) {
  if (Array.isArray(file?.columns) && file.columns.length > 0) return file.columns;
  return (Array.isArray(file?.columnDigests) ? file.columnDigests : []).map(digest => {
    const parts = String(digest ?? '').trim().split(/\s+/u);
    // 锚在 `填充/总行` 那一段上，不数位置。摘要的尾巴不是定长的——一列唯一时后面还会多一个
    // `unique`，按「倒数第二段是填充」去数，名字会被切成 `购买日期 date`，而且填充读成 `3u`
    // 变 NaN。实测撞到过，只是恰好没在输出上翻车。
    const fillAt = parts.findIndex(part => /^\d+\/\d+$/u.test(part));
    if (fillAt < 1) return { name: String(digest ?? '') };
    return {
      name: parts.slice(0, fillAt - 1).join(' '),
      inferredType: parts[fillAt - 1],
      nonEmpty: Number(parts[fillAt].split('/')[0]),
    };
  });
}

export function attachmentEntities(profile, fieldNames = new Map()) {
  const entities = [];
  const unresolved = [];
  let skippedEmpty = 0;
  for (const file of profile?.files ?? []) {
    const stem = String(file?.path ?? '').replace(/\.[^.]+$/u, '');
    const taken = new Set();
    const fields = [];
    for (const column of columnsOf(file)) {
      const label = String(column?.name ?? '');
      // 全空列不给字段：给了就是每条记录都空的一列，也正是让实体读起来像 bucket 的东西。
      // 同 `columnInventory`：只认显式的 0。没有填充统计的剖面不等于每列都空。
      if (column?.nonEmpty === 0) { skippedEmpty += 1; continue; }
      const known = fieldNames.get(label);
      const name = (known && !taken.has(known) && (taken.add(known), known))
        || asciiName(label, taken);
      if (!name) { skippedEmpty += 0; continue; }
      if (!known) unresolved.push(`${file.path}:${label} → ${name}`);
      fields.push({ name, label, type: typeOf(label, column?.inferredType) });
    }
    if (fields.length === 0) continue;
    entities.push({
      // ascii、由文件名而来，作者要改的就是这两个键。
      name: stem.replace(/[^A-Za-z0-9]+(.)?/gu, (unused, next) => (next ? next.toUpperCase() : ''))
        .replace(/^./u, first => first.toUpperCase()) || 'Ledger',
      label: stem,
      primaryField: fields[0].name,
      // 台账天然会重：同一天买两次同样的东西是两行，不是一行。
      primaryFieldRepeats: true,
      fields,
    });
  }
  return { entities, unresolved, skippedEmpty };
}
