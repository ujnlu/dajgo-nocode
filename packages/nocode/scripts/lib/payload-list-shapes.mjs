// 载荷里那几个「列表」键被写成对象时会发生什么。
//
// `derive` 的载荷有五个键是数组:`entities`、`views`、`actions`、`workflows`、`queries`
// (以及 `entityPresentation`)。把其中任何一个写成映射,`derive` 不是拒绝,而是**抛一条
// 裸 `TypeError`** —— 一句 `declared.map is not a function` / `object is not iterable` /
// `entityPresentation.some is not a function`,没有键名、没有正确形状、没有修法。一轮
// 授权会话里连撞三次(`queries`、`entityPresentation`、`actions`),每次一次往返。
//
// 而这三次都不是乱写:`payload derive` 的 `views` 段当时写着「a custom command belongs in
// `actions:` at the payload's top level, **keyed by entity**」——照着读就会写成映射。文档
// 那一句同轮改掉了,但文档改不了下一个人手滑,所以这里做两件事:
//
//   1. **能无歧义还原的,还原**。`{ "Event": [ …, … ] }` 里键就是实体名,`{ "open-tasks": {…} }`
//      里键就是 id。两种映射各自只有一种读法,还原之后按数组往下走,并且**说出来** ——
//      静默接受一个错形状,下一次同一个作者还会写错。
//   2. **还原不了的,报编码过的拒绝**,而不是让它撞进某个 `.map` 里。
//
// 归一化放在 nocode 这一层而不是 forge 里,理由和 `--allow-*` 那批开关一样:这是这个技能
// 对作者的宽容,不是契约。forge 收到的永远是文档写的那个形状。

/** 一个普通对象 —— 不是数组、不是 null。 */
function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// 键名归到条目上时用哪个字段。`actions`/`workflows` 的映射有两种读法,由**值的类型**分开:
// 值是数组 → 键是实体名(一个实体下挂几条命令);值是对象 → 键是这条命令自己的 id。
const KEYED_BY = Object.freeze({
  entities: { idField: 'name' },
  views: { idField: 'id' },
  actions: { idField: 'id', groupField: 'entity' },
  workflows: { idField: 'id', groupField: 'entity' },
  queries: { idField: 'id' },
});

/**
 * 一个映射摊平成数组。返回 `null` 表示读不出来 —— 交给调用方去报拒绝。
 *
 * @param {Record<string, unknown>} map
 * @param {{ idField: string, groupField?: string }} rule
 */
function flatten(map, rule) {
  const out = [];
  for (const [key, value] of Object.entries(map)) {
    if (Array.isArray(value)) {
      // 值是数组:键是分组(实体名)。没有 `groupField` 的键不接受这种写法 —— 一个
      // `views: { "a": [ … ] }` 没有任何一种读法。
      if (!rule.groupField) return null;
      for (const item of value) {
        if (!isPlainObject(item)) return null;
        out.push({ [rule.groupField]: key, ...item });
      }
      continue;
    }
    if (!isPlainObject(value)) return null;
    // 值是对象:键是这条自己的标识。条目里已经写了同名键就以条目为准 —— 作者写下的那个
    // 更具体,而这里只是在补一个它没写的。
    out.push({ [rule.idField]: key, ...value });
  }
  return out;
}

/** `entityPresentation` 单独一条:它的条目键是 `entityName`,值可以直接是那句话。 */
function flattenPresentation(map) {
  const out = [];
  for (const [entityName, value] of Object.entries(map)) {
    if (typeof value === 'string') { out.push({ entityName, preferredPattern: value }); continue; }
    if (!isPlainObject(value)) return null;
    out.push({ entityName, ...value });
  }
  return out;
}

/**
 * 把载荷里写成映射的列表键还原成数组。
 *
 * @param {unknown} payload 已解析的载荷,原地不改 —— 返回一份新的。
 * @returns {{ payload: unknown, coerced: string[], refusals: Array<{key: string, saw: string}> }}
 */
export function normalizePayloadListShapes(payload) {
  if (!isPlainObject(payload)) return { payload, coerced: [], refusals: [] };
  const next = { ...payload };
  const coerced = [];
  const refusals = [];
  for (const [key, rule] of Object.entries(KEYED_BY)) {
    const value = next[key];
    if (value === undefined || value === null || Array.isArray(value)) continue;
    if (!isPlainObject(value)) { refusals.push({ key, saw: typeof value }); continue; }
    const flat = flatten(value, rule);
    if (flat === null) { refusals.push({ key, saw: 'object' }); continue; }
    next[key] = flat;
    coerced.push(`${key}:${flat.length}`);
  }
  const presentation = next.entityPresentation;
  if (isPlainObject(presentation)) {
    const flat = flattenPresentation(presentation);
    if (flat === null) refusals.push({ key: 'entityPresentation', saw: 'object' });
    else { next.entityPresentation = flat; coerced.push(`entityPresentation:${flat.length}`); }
  } else if (presentation !== undefined && presentation !== null && !Array.isArray(presentation)) {
    refusals.push({ key: 'entityPresentation', saw: typeof presentation });
  }
  return { payload: next, coerced, refusals };
}

/**
 * 上面那个,作用在载荷**文本**上 —— `derive` 拿到的是一段 stdin,不是一个对象。
 *
 * 解析不了就原样交回去:JSON 语法错误由下游那条既有的报错说,这里再说一遍只是把同一件事
 * 讲两遍。
 *
 * @param {string} text
 * @returns {{ text: string, findings: Array<Record<string, unknown>> }}
 */
export function normalizePayloadText(text) {
  let parsed;
  try { parsed = JSON.parse(text); } catch { return { text, findings: [] }; }
  const { payload, coerced, refusals } = normalizePayloadListShapes(parsed);
  const findings = [];
  if (refusals.length > 0) {
    findings.push({
      severity: 'block',
      code: 'NOCODE_PAYLOAD_LIST_SHAPE',
      detail: `${refusals.map(one => `\`${one.key}\``).join('、')} 是数组键,`
        + `这份载荷把它写成了 ${refusals.map(one => one.saw).join('/')},而且读不出一种无歧义的还原。`,
      fix: '写成数组:`actions: [{ id, label, entity, type }]`、'
        + '`queries: [{ id, label, source, where }]`、'
        + '`entityPresentation: [{ entityName, preferredPattern, rationale }]`。'
        + '实体名不写在键上,写在条目的 `entity` / `source` / `entityName` 里。'
        + '完整键表见 `nocode payload derive`。',
      why: '不还原就会撞进某个 `.map` / `for…of` 里,抛一条不带键名的裸 `TypeError` —— '
        + '一轮实测会话里这样撞了三次,每次一个往返。',
    });
  }
  if (coerced.length > 0) {
    findings.push({
      severity: 'warn',
      code: 'NOCODE_PAYLOAD_LIST_SHAPE_COERCED',
      detail: `${coerced.join('、')} 写成了映射,已按键名还原成数组往下走。`,
      fix: '下一次直接写数组:映射里的键归到条目的 `entity`(值是数组时)或 `id`(值是对象时)。'
        + '`entityPresentation` 的键归到 `entityName`。',
      why: '还原是这个技能对作者的宽容,不是契约 —— forge 收到的永远是文档写的那个形状,'
        + '而一个静默被改形的载荷会让下一处出错的位置离原因很远。',
    });
  }
  if (coerced.length === 0 && refusals.length === 0) return { text, findings };
  return { text: `${JSON.stringify(payload, null, 2)}\n`, findings };
}
