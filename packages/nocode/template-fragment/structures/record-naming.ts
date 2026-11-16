// Which field *names* a record, as against which one *identifies* it.
//
// `primaryField` answers the second. It is what a shareable URL carries
// (`/reports/BG-HD-2026-0815`), what `useRecord` resolves and what a relation stores, and
// it is deliberately a value that is unique. A name is not — two candidates called 王芳
// are two records — so an entity routinely declares both, and every surface in this
// renderer that wanted a label reached for the identifier, because it was the only answer
// available.
//
// Measured on a delivered HR console: the 申请 table's 候选人 column read `CAN-0009` down
// every row and its 职位 column read `JO-0009`, on a page whose whole subject is which
// person is up for which job. Neither value is wrong data — `CAN-0009` is a real 候选人编号
// and the seeder wrote it correctly — they are the answer to the wrong question. The
// contract had 姓名 and 职位名称 the whole time.
//
// A React-free module so `node --test` can load it and assert the rule's real behaviour
// over the pack corpus, rather than a regular expression over this file's source text.
// `business/records.ts` in the forge template carries the same rule for the write side (a
// relation picker's option labels); the two are deliberately not imported across the
// package boundary — this fragment ships against whatever template version an app was
// scaffolded with, the same reasoning `fileNameOf` states — and
// `tests/relation-display-name.test.mjs` asserts the copies stay identical.

/** A field whose name or label says it holds a code rather than a name. */
export const CODE_FIELD = /(?:^|[^a-z])(?:no|num|number|code|sn|serial|sku|ref|id)(?:$|[^a-z])|编号|单号|工号|代码|编码|流水号|订单号|条码|序列号/iu;

/** A field whose name or label says it holds the name of something. */
// 边界写成显式的大小写，而不是靠 `i` 标志。
//
// `/i` 会让 `[^a-z]` **同时**排除 A-Z，所以 `(?:$|[^a-z])` 这个「词尾」在驼峰面前是永远为假的：
// `nameAr`、`nameEn`、`fullNameAr` 一个都不匹配，而这正是双语产品给「名字」列起名的方式。
// 后果是显示列回落到 `primaryField`，于是每一处关系都印标识符——实测一份阿拉伯语事件管理台，
// 详情页把 نوع البلاغ 印成 `IT-0001`、الموقع 印成 `SL-0001`、مقدّم البلاغ 印成 `EMP-0001`，
// 而契约里 `nameAr` / `fullNameAr` 一直都在。
//
// 收窄的只有边界，词表一个字没加：`(?![a-z])` 读作「`name` 这个词到此为止」，所以驼峰的大写
// 驼峰头（`nameAr`）算词尾，而 `names` / `nameplate` / `surname` 照旧不算。前置边界同样写成
// `[^A-Za-z]`，`productName` / `customerName` 于是仍然被拒——那是语料标定过并**否决**过的
// 加宽方向（1453 个实体里 104 个是「关联方的名字」顶掉「记录自己的名字」），这次不碰它。
//
// 语料标定：1,470 个实体里显示列改变 **0 个**。这条修复对已发布的 416 个包完全静默，
// 它服务的是 `derive` 那条路——真实项目走的那条。
// 罗曼语与土耳其语里「名字」那几个词。
//
// 这条模式此前只认英语和中文，于是每一个 pt/es/it/nl/tr 的派生产品都在关系选择器、筛选器和
// 卡片标题上印**标识列**：一份巴西理发店的服务筛选器逐行读作 `SRV-CORTE` / `SRV-BARBA`，
// 而同一批记录的 `nome` 一列写着 Corte、Barba、Corte + Barba。
//
// 语料上标定为 **0/1470** —— 416 个包只有中英文，所以这一条今天什么都不改，只在 `derive`
// 那条真实路径上生效；`<head> name` 那次英语加宽上面写的是同一句话。
// 词界是全部的分寸：`nominalValue`、`nomenclature`、`denominação`、`autonomia` 一个都不中，
// `Ad count` 也不中（`ad` 太短且英义是广告，故意不收）。
export const NAME_FIELD = /(?:^|[^A-Za-z])(?:[Nn]ame|[Tt]itle|[Ff]ull[Nn]ame|[Dd]isplay[Nn]ame|[Ss]ubject|[Hh]eadline|[Nn]ombre|[Nn]ome|[Nn]aam|[Nn]om|[Tt]itolo|[Tt]itulo|[İIi]sim)(?![a-z])|名称|姓名|名字|标题|全名|昵称|品名/u;

// A name is prose. A `select` whose options happen to include the word 名称 is a category,
// a `date` is not a name in any language, and a `relation` called `customerName` is the
// reference this whole rule exists to resolve rather than an answer to it.
export const TEXTUAL_FIELD = /^(?:text|string|shorttext|longtext|richtext)$/iu;

export type NameableField = {
  readonly name: string;
  readonly label?: string;
  readonly type?: string;
};

/**
 * Whether this field names a record.
 *
 * Both halves are required. `orderNo` / `订单号` must not read as a name, and neither must
 * `customerName` / `客户编号` — a field whose label says 编号 is an identifier whatever its
 * name suggests, and the corpus declares both spellings.
 */
export function namesARecord(field: NameableField): boolean {
  const said = `${field.name ?? ''} ${field.label ?? ''}`;
  return NAME_FIELD.test(said) && !CODE_FIELD.test(said);
}

/**
 * The field a person reads to know *which* record this is, given the entity's fields and
 * the name of its identity field.
 *
 * The identifier wins when it is already a name, which is the ordinary case: over the
 * 1,453 entities the 416 shipped packs declare, this moves the displayed field for 48 of
 * them and leaves 1,405 exactly as they were. Every one of the 48 reads better —
 * `routeNo(线路号)` → `routeName(线路名称)`, `caseNo(案号)` → `caseTitle(案由)`,
 * `partNo(备件号)` → `name(备件名称)`, `email(邮箱)` → `name(姓名)`. The corpus pass is an
 * assertion in `tests/relation-display-name.test.mjs`, so a widened pattern has to stay
 * clean over it.
 *
 * Never invents a field: an entity with no name-shaped field of its own keeps its
 * identifier, and an entity with neither keeps whatever was passed in.
 */
export function displayFieldIn(
  fields: readonly NameableField[],
  identity: string | undefined,
): string | undefined {
  const declared = fields.find(field => field.name === identity);
  if (declared && namesARecord(declared)) return declared.name;
  const named = fields.find(
    field => TEXTUAL_FIELD.test(String(field.type ?? 'text')) && namesARecord(field),
  );
  return named?.name ?? identity;
}
