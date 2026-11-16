// 「这一列是读时算出来的」—— 一处定义，两道判据共用。
//
// 派生列（rollup / formula / valueTemplate / 由 workflow 步骤盖章的那些）**不落库**。
// `rollup-fields.ts` 与 `formula-fields.ts` 都在每一次读上求值，`value-template-fields.ts`
// 的文件头写得最直白：「derived strings are never persisted」。所以 `manus_records.data` 里
// 那一格是 null 是**设计**，不是缺陷 —— 屏幕上有值。
//
// 两道判据都不知道这件事，各自误报一次：
//
//   * `business-score.mjs` 的 `emptyColumns` 数 `fixtures` 门的「column no record fills」
//     笔记。实测一份内部管理后台：17 条笔记，17/17 全是 `derived`，屏幕上分别印着
//     ¥72,727,272.00 / 9,089 / 1。它是那道门唯一的 major，而它的建议文案（「`--review` 是
//     写进这个事实的那一遍」）会把作者引向**给派生列填静态种子值** —— 一个从此不再跟随数据
//     变化的数，比一个空格子坏得多。
//   * `fixture-quality.mjs` 的「一值两列」是纯字符串相等。`workflow-values.ts` 的
//     `slugify()` 刻意不音译 CJK（「transliterating somebody's name into ASCII is a worse
//     answer than leaving it in the language it was written in」），所以
//     `{{ $record.fullName | slug }}` 在中文人名上**必然**逐字节等于源列，于是 `verify` 的
//     `fixtures` 门被一条声明式派生给阻断，要人工绕过。
//
// 为什么是一份而不是两份：这个仓库已经因为「同一语义两份实现」翻过四次车（mapper 与 audit
// 对 View 的 kind 不一致、客户端画 `zFlow` 而服务端驱动 `aFlow`、`compileField` 白名单丢掉
// `rollup`、`min`/`max` 只到浏览器不到服务端）。所以「怎么算派生列」在这个包里只有这一处。
//
// ## 派生不等于不看
//
// 这里给的是**豁免的理由**，不是豁免整列。库里没值是正常的，公式算错、rollup 指错宿主
// 都不是 —— 那些由别的判据继续拦：`derive` 的 `derived-field-nothing-writes` 拦「声明了
// `derived` 却没有任何东西写它」，`formula-fields.ts` 自己的解析器把读不懂的表达式判成
// `null`，`fixture-declared-bounds` 拦越界的数。这个模块只回答一句话：**这一格的值该由
// 服务端在读的时候给出，还是该由种子给出**。

/** 一列由服务端读时计算，而不是由种子提供 —— 按声明分类，不猜。 */
export function derivationOf(field) {
  if (!field || typeof field !== 'object') return null;
  // 声明的形状按具体到笼统排，报出来的那句话才说得出「为什么」。`rollup` 与 `formula` 通常
  // 也带着 `derived: true`（`projectContract` 与 `compileField` 都把它们投成 `derived`），
  // 所以先问具体的那两个。
  if (field.rollup) return 'rollup';
  if (field.formula) return 'formula';
  if (typeof field.valueTemplate === 'string' && field.valueTemplate.trim()) return 'valueTemplate';
  // 编译后的 `contract.ts` 只留下 `derived`（`open-shell.mjs` 的白名单把上面三个键都折进了
  // 这一个），所以读一份编译产物时命中的通常是这一支。
  if (field.derived === true) return 'derived';
  // 谁写这一列：workflow 的 `update_record` 步骤。`open-shell.mjs` 的
  // `createGeneratedFields` 已经把这件事从 `workflows[].steps[].values` 读出来并投成
  // `generatedOnCreate: true`，所以编译后的契约上这一支是现成的 —— 不必再解一遍 workflow。
  if (field.generatedOnCreate === true) return 'generatedOnCreate';
  if (String(field.sourceType ?? '') === 'autonumber') return 'autonumber';
  return null;
}

export const isDerivedColumn = field => derivationOf(field) !== null;

/**
 * 一份未编译的载荷（`app.workflows[].steps[].values`）声明的「谁写哪一列」。
 *
 * 编译后的契约不需要它 —— `generatedOnCreate` 就是这一步的产物。留着是为了在
 * `app-definition.json` 这一侧问同一个问题，键的算法逐字抄 `derive-domain.mjs` 的
 * `writtenByWorkflow`（含 `step.entity` 覆盖触发实体的那一支），不是近似。
 */
export function workflowWrittenColumns(app) {
  const written = new Map();
  const mark = (entity, field) => {
    if (!entity || !field) return;
    if (!written.has(entity)) written.set(entity, new Set());
    written.get(entity).add(field);
  };
  for (const workflow of app?.workflows ?? []) {
    if (workflow?.enabled === false) continue;
    const entity = workflow?.trigger?.entity;
    for (const step of workflow?.steps ?? []) {
      if (step?.field) mark(step.entity ?? entity, step.field);
      for (const name of Object.keys(step?.values ?? {})) mark(step.entity ?? entity, name);
    }
  }
  return written;
}

/**
 * 一个产品里所有读时计算的列：`Map<entity, Map<field, reason>>`。
 *
 * `source` 两种形状都认：编译后的契约（`{ entities: [...] }`，字段带 `derived` /
 * `generatedOnCreate`）与未编译的载荷（`{ app: { entities, workflows } }`）。两种都是同一
 * 个问题的同一个答案 —— 一道判据读契约、另一道读计划，而它们必须同意。
 */
export function derivedColumns(source) {
  const app = source?.app ?? source ?? {};
  const written = workflowWrittenColumns(app);
  const byEntity = new Map();
  for (const entity of app.entities ?? []) {
    const name = entity?.name ?? entity?.id;
    if (!name) continue;
    const columns = new Map();
    for (const field of entity?.fields ?? []) {
      if (!field?.name) continue;
      const why = derivationOf(field)
        ?? (written.get(name)?.has(field.name) ? 'workflowStep' : null);
      if (why) columns.set(field.name, why);
    }
    if (columns.size > 0) byEntity.set(name, columns);
  }
  return byEntity;
}

/** 那 17 条笔记指的是哪一列 —— `fixture-integrity` 自己那句话的第一个反引号。 */
export function columnNamedIn(note) {
  return /^`([^`]+)`/u.exec(String(note?.detail ?? ''))?.[1] ?? null;
}

/**
 * 一条「column no record fills」笔记说的是不是一个读时计算的列。
 *
 * `derived` 为空（判据拿不到契约）时一律答 `false`：一道判据在缺少证据时静默豁免，就是把
 * 自己变成了 no-op，而那是这两条缺陷的另一半。
 */
export function noteIsDerivedColumn(note, derived) {
  if (!derived || derived.size === 0) return false;
  const column = columnNamedIn(note);
  if (!column) return false;
  const columns = derived.get(note?.entity);
  return Boolean(columns?.has(column));
}

// ## 种子不该带哪些列
//
// 上面的 `derivedColumns()` 回答的是「这一格该由谁给出」，而造数器要问的是它的子集：**哪些列
// 写进种子就是错的**。两个集合不相等，差在三种「运行时也写、但只在真实创建时写」的列：
//
//   * `autonumber` —— 服务端只在 `create` 时盖章（`applyCreateGeneratedFields`），种子行走的
//     是 `demo-fixtures.ts`，那条路不盖；而且 `data[entity.primaryField] === undefined` 的
//     种子行会被那里**整行丢掉**。编号列常常就是主字段，所以种子必须自己写编号，运行时的
//     `nextAutonumber` 再接着种子的形状往下数（`JA-0001` → `JA-0013`）。
//   * `workflowStep` / `generatedOnCreate` —— `seededWorkflowValues` 只在种子那一格**空着或是
//     占位串**时才补（`seedValueReplaceable`），而且只跑 `record_created` 的步骤。状态机上
//     `set_state` 写的那一列往往就是状态列，撤掉它等于把每一行都塌回初始状态，
//     `expectedStates` 的覆盖全没了；`state_changed` 之类触发写的列，运行时对种子行根本
//     不会跑。
//
// 剩下的四种才是「读的时候算」：`rollup-fields.ts` / `formula-fields.ts` 每次读都求值，
// `value-template-fields.ts` 明写 derived strings are never persisted，编译后的 `derived: true`
// 是这三个再加 `trackVisits` 折成的一个键（`open-shell.mjs` 的 `compileField`）。种子往这四种
// 列里写值，得到的是一个从此不再跟随数据变化的数：实测一个 `sum` rollup 被种成 76.5，页面按
// 子行算出 15，三道静态门只看展示值，全绿。
export const READ_TIME_DERIVATIONS = new Set(['rollup', 'formula', 'valueTemplate', 'derived']);

/**
 * 种子里不该出现的列：`Map<entity, Set<field>>`。
 *
 * 两个来源取并集，因为两边各缺一半：`industry/final-app-definition.json` 带着 `rollup` /
 * `formula` 的原声明，而 `projectContract` 是白名单，投影到 `client/src/contract.ts` 时把它们
 * 折成了一个 `derived: true`；反过来，一份手写的契约可能只有编译后的那个键。谁都不读全。
 *
 * 被 workflow 写的列**不在**这个集合里，哪怕它同时声明了 `derived: true`（`derive` 的
 * `derived-field-nothing-writes` 门允许这种「派生但由步骤盖章」的形状）—— 理由见文件头：
 * 那些列运行时只对真实创建盖章，种子撤了就永远空着。
 */
export function seedSkippedColumns(definition, contract) {
  const app = definition?.app ?? definition ?? {};
  const written = workflowWrittenColumns(app);
  const generatedOnCreate = new Map();
  for (const source of [definition, contract]) {
    for (const entity of (source?.app ?? source)?.entities ?? []) {
      const name = entity?.name ?? entity?.id;
      if (!name) continue;
      for (const field of entity?.fields ?? []) {
        if (field?.generatedOnCreate === true) {
          if (!generatedOnCreate.has(name)) generatedOnCreate.set(name, new Set());
          generatedOnCreate.get(name).add(field.name);
        }
      }
    }
  }
  const skipped = new Map();
  for (const source of [definition, contract]) {
    if (!source) continue;
    for (const [entity, columns] of derivedColumns(source)) {
      for (const [field, why] of columns) {
        if (!READ_TIME_DERIVATIONS.has(why)) continue;
        if (written.get(entity)?.has(field) || generatedOnCreate.get(entity)?.has(field)) continue;
        if (!skipped.has(entity)) skipped.set(entity, new Set());
        skipped.get(entity).add(field);
      }
    }
  }
  return skipped;
}

/**
 * 把读时计算的列从一批种子记录上摘掉 —— 是 `delete`，不是写 `null`：`demo-fixtures.ts`
 * 按键过滤，`null` 是一个「有人答了空」的键，而缺席才是「留给运行时」。
 *
 * `keep` 是这一实体上不能摘的列：主字段（种子加载器丢掉没有它的整行）与状态列（一行的生命
 * 周期位置是种子自己的事实）。返回被摘掉的 `entity.field` 清单，每列一条，不按行数重复。
 */
export function stripSeedDerivedValues(entries, skipped, keepOf = () => []) {
  const stripped = [];
  for (const entry of entries ?? []) {
    const columns = skipped.get(entry?.entity);
    if (!columns || columns.size === 0 || !Array.isArray(entry?.records)) continue;
    const keep = new Set((keepOf(entry) ?? []).filter(Boolean));
    const touched = new Set();
    for (const record of entry.records) {
      if (!record || typeof record !== 'object') continue;
      for (const column of columns) {
        if (keep.has(column) || !(column in record)) continue;
        delete record[column];
        touched.add(column);
      }
    }
    for (const column of touched) stripped.push(`${entry.entity}.${column}`);
  }
  return stripped;
}
