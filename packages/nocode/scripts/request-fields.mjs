// What the request itself declares a field, so a payload cannot quietly carry fewer.
//
// `derive` is where a model turns a request into a domain, and the one thing it must not
// do is drop half of it. Measured on a real 59-module 宴请酒店 PRD: the document declares
// 898 fields across 38 entity sections — `客户回访` alone declares 23 — and the payload
// authored from it carried twelve per entity, because the script that built it ended its
// field loop with `if (fields.length >= 12) break;`. Nothing anywhere said so. The
// contract compiled, every static gate passed, and the delivered product was scored
// 「客户回访核心字段未完整落地（评分、投诉、处理链路等）」 — 评分/投诉/处理结果/回访时间
// are fields 13 through 23 of that entity.
//
// The skill could see it the whole time: `forge/user-prompt.md` holds the request verbatim
// at derive time, which is the same text `derive`'s own `domainEcho` already reads to
// refuse a payload whose *entity labels* the request never mentions. This is that check in
// the other direction — the request names a field and the payload does not — and it is the
// direction that loses work rather than inventing it.
//
// `droppedFields` can only fire on a request that literally enumerates fields in a table.
// Measured across every request text in this repo: 38 tables on the PRD above, **zero** on
// the others. A prose request produces nothing it can compare against label by label —
// measured directly, 95 of 160 prose-stated labels come back "missing" from payloads that
// dropped nothing, because a delivered domain splits and renames as it goes. So that check
// stays tabular, and the *count* question below (`fieldCeiling`) is the one extended to
// prose: a rename cannot fake a count and a split can only raise it.

import { bareLabel, prdPersonaLabels, prdProseObjects } from './prd-prose.mjs';

// A table is a field table when its first column says so. The PRD above also carries
// relation tables (`| 来源 | 关系 | 目标 |`) and state-machine tables (`| 转换 | 触发 |`),
// and neither is a field list — the header is what tells them apart, so nothing else has
// to.
const FIELD_HEADER = /^(字段|栏位|属性|参数|列名|field|attribute|property|column)$/i;

// Chrome a scraped PRD records beside the fields, because it was reading a rendered page.
// Every one of these is in the 宴请酒店 document: a search box's placeholder, a pager, a
// select-all checkbox, an operations column, and the seven weekday headers of a calendar.
// Demanding a payload declare them would make the check unsatisfiable, which is the same
// as making it ignorable.
const NOT_A_FIELD = [
  /^(id|tenantid|storeid|createdat|updatedat|_.*)$/i,
  /^(操作|页码|页|序号|全部|合计|小计|备注列|select all|actions?|no\.?)$/i,
  /^(请输入|请选择|search|请搜索)/,
  // A single CJK character is a column heading in a grid (一 二 三 … 日), never a field
  // name. Two is: 姓名, 金额, 状态.
  /^[一-鿿]$/,
];

const isField = name => name.length > 0 && !NOT_A_FIELD.some(rule => rule.test(name));

// The one excluded column that states a *policy* rather than chrome. `tenantId` is not a
// field anybody types into — which is why it is dropped above, and that stays right — but
// a table declaring it is the document saying this entity's rows belong to a tenant, and
// every module of the 宴请酒店 PRD repeats it in prose: 「RLS 强制 tenantId」. Dropping the
// column threw the sentence away with it: 38 entities, 402 seeded rows, not one tenant
// value, and eight roles reading every row of every other hotel. An acceptance review
// scored it 「无法证明不同酒店之间不会越权」.
//
// Reported rather than kept as a field: what the domain needs from it is one boolean per
// entity, and `prd-payload` turns that into the `tenant` field the runtime already knows
// how to stamp, seed and scope by.
const TENANT_COLUMN = /^(tenantid|tenant|租户id|租户)$/i;
// The same policy, stated the other two ways this family of documents states it: a line
// under the entity heading — 「- 租户范围：按租户、组织树、品牌与门店权限过滤」, on 703 of 703
// entities of the replication PRD — and an id column whose 定义 cell says what it scopes
// (「`组织ID` | string | 是 | … | 数据租户与组织范围」). Neither names a column called 租户,
// and with only the column rule read, that document compiled to 703 entities with no
// tenant column, 3,675 rows with `tenant_id` NULL, and a store operator reading every
// organisation's rows — the one Blocker its acceptance review found.
const TENANT_SCOPE_LINE = /^-\s*租户范围[:：]\s*(.+)$/u;
const TENANT_SCOPE_NONE = /^(无|不适用|不隔离|平台级|全局|全平台|n\/?a|none|global)/iu;
const TENANT_DEFINED_ID = /(id|编号|编码)$/iu;
const TENANT_WORD = /租户|tenant/iu;

const cellsOf = row => row.split('|').slice(1, -1).map(cell => cell.trim().replace(/`/g, ''));

/**
 * Every field table in a request, each tagged with the heading it sits under.
 *
 * The heading is how a table is attached to an entity: the PRD writes
 * `### 客户回访 · \`entity-customer-follow-up\`` and the payload's entity is labelled
 * 客户回访, so the section text is what the two have in common. A table under no heading
 * belongs to no entity and is dropped rather than guessed at.
 */
export function requestFieldTables(text) {
  const lines = String(text ?? '').split('\n');
  const tables = [];
  let heading = '';
  let scopedByLine = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const title = /^#{1,6}\s+(.*)$/.exec(line);
    if (title) { heading = title[1].trim(); scopedByLine = false; continue; }
    const scopeLine = TENANT_SCOPE_LINE.exec(line.trim());
    if (scopeLine) { scopedByLine = !TENANT_SCOPE_NONE.test(scopeLine[1].trim()); continue; }
    if (!line.trim().startsWith('|')) continue;
    const head = cellsOf(line);
    // The separator row is what makes it a table rather than a line with pipes in it.
    if (head.length < 2 || !FIELD_HEADER.test(head[0]) || !/^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] ?? '')) continue;
    const names = [];
    let tenantScoped = scopedByLine;
    // The whole row beside the name, because the same table carries the field's declared
    // type and whether it is required, and `prd-payload.mjs` compiles a domain out of
    // exactly those columns. `fields` stays what it was -- the names, deduplicated, which
    // is all `droppedFields` below ever reads -- so adding this changes nothing for the
    // check this file was written for.
    const rows = [];
    let j = i + 2;
    for (; j < lines.length && lines[j].trim().startsWith('|'); j += 1) {
      const cells = cellsOf(lines[j]);
      const name = cells[0];
      if (name && (TENANT_COLUMN.test(name)
        || (TENANT_DEFINED_ID.test(name) && cells.slice(1).some(cell => TENANT_WORD.test(cell))))) {
        tenantScoped = true;
      }
      if (name && isField(name)) { names.push(name); rows.push({ name, cells, head }); }
    }
    if (names.length > 0) tables.push({ heading, fields: [...new Set(names)], rows, head, tenantScoped });
    i = j - 1;
  }
  return tables;
}

/**
 * Per entity: what the request declared, what the payload carries, and what was lost.
 *
 * Matched on the entity's own label appearing in the section heading, because that is the
 * only thing the two documents share — a payload's `name` is ascii the request never
 * contains. An entity the request has no table for is not reported: the check answers
 * "was this truncated", and it cannot answer that about a table it does not have.
 */
export function droppedFields(payload, requestText) {
  const tables = requestFieldTables(requestText);
  if (tables.length === 0) return [];
  const dropped = [];
  for (const entity of payload?.entities ?? []) {
    const label = String(entity?.label ?? '').trim();
    if (label.length < 2) continue;
    // Exactly, before loosely. `包含` picks the first heading the label appears anywhere
    // inside, and 服务任务 appears inside 「服务任务类型 · `entity-service-task-type`」 — so
    // `ServiceTask` was measured against `ServiceTaskType`'s table and reported five fields
    // missing that belong to a different entity, while its own 31 went unchecked. The tell
    // was in the finding itself: `declaredInRequest 11, declaredInPayload 31`, a payload
    // carrying three times the fields of the table it was being held to.
    //
    // A heading in this family of documents is `<label> · \`entity-x\``, so the label is
    // everything before the separator and comparing that is exact. The loose match stays as
    // the fallback for a document that writes its headings some other way.
    const headingLabel = candidate => candidate.heading.split('·')[0].trim().replace(/`/g, '');
    const table = tables.find(candidate => headingLabel(candidate) === label)
      ?? tables.find(candidate => candidate.heading.includes(label));
    if (!table) continue;
    // Both halves of the payload's own naming, because an author who wrote the label into
    // `name` and left `label` off has still declared the field.
    const carried = new Set((entity.fields ?? []).flatMap(field => [
      String(field?.label ?? '').trim(), String(field?.name ?? '').trim(),
    ].filter(Boolean)));
    const missing = table.fields.filter(name => !carried.has(name));
    if (missing.length > 0) {
      dropped.push({
        entity: entity.name ?? label,
        label,
        declaredInRequest: table.fields.length,
        declaredInPayload: (entity.fields ?? []).length,
        missing,
      });
    }
  }
  return dropped;
}

/**
 * How many fields the request declares for each entity label, tables or prose.
 *
 * Tables first, unchanged. When there are none — measured across every request text in
 * this repository, and across the eight-PRD evaluation set, that is *every* request a
 * person wrote — the prose reader answers instead: 「患者：阿拉伯语名、英语名、…」 states
 * eight fields for 患者 as plainly as a table row does.
 *
 * A count and not the labels, and that limit is measured rather than conservative. The
 * label-level comparison `droppedFields` makes was run over the eight delivered payloads
 * against their own prose requests: **95 of 160 stated labels came back "missing"**, and
 * hand-checking them found two causes neither of which is a defect — the delivered domain
 * splits one prose object into several entities (供应商 became `Supplier` *and*
 * `SupplierPayment`, so both were measured against 供应商's four labels), and it renames
 * as it goes (全名 → 逝者全名, 提交者姓名 → 提交人姓名). A check that is wrong 59% of the
 * time on good payloads is a check nobody reads. The count survives both: a rename does
 * not change it, and a split only ever raises it.
 */
export function requestStatedFieldCounts(text) {
  const tables = requestFieldTables(text);
  if (tables.length > 0) {
    return new Map(tables.map(table => [
      table.heading.split('·')[0].trim().replace(/`/g, ''), table.fields.length,
    ]));
  }
  return new Map(prdProseObjects(text, { excluded: prdPersonaLabels(text) })
    .map(object => [bareLabel(object.label), object.fields.length]));
}

// How many entities have to share one field count before it is a ceiling rather than a
// coincidence, and not a number picked by taste: on the 44-entity `yms-payload-v3` — a
// payload authored from the same PRD by hand — field counts run 3..15 and only one entity
// holds the maximum, so nothing here fires. What the truncated payload has that this one
// does not is a *shared* maximum: a ceiling is the value several entities stop at and
// nothing exceeds. Three unrelated entities stacked on a maximum the request out-declares
// is already a shape no domain produces.
const CEILING_MIN_ENTITIES = 3;

/**
 * A field cap, told apart from a domain that happens to be shallow.
 *
 * `droppedFields` says which labels were lost and cannot tell a truncation from a rename —
 * an author who calls 售价 `price` has dropped nothing. This asks a different question that
 * renaming cannot fake: do several unrelated entities stop at the *same* count, is that
 * count the largest in the whole payload, and does the request declare more for each of
 * them? That is a `break` in the loop that built the payload, and it is the shape the
 * 宴请酒店 run shipped — 38 entities, a ceiling of 12, a request declaring up to 80.
 */
export function fieldCeiling(payload, requestText) {
  const entities = (payload?.entities ?? []).filter(entity => Array.isArray(entity?.fields));
  if (entities.length < CEILING_MIN_ENTITIES) return null;
  const ceiling = Math.max(...entities.map(entity => entity.fields.length));
  // One entity is allowed to be the biggest; that is just the biggest entity.
  const at = entities.filter(entity => entity.fields.length === ceiling);
  if (at.length < CEILING_MIN_ENTITIES) return null;
  // Tables when the request has them, its own prose when it does not. Calibrated on the
  // eight delivered payloads: with the prose source wired in, this returns `null` for all
  // eight requests — each one's largest entity is the only entity at its maximum,
  // which is what a hand-authored domain looks like. Against the same payloads truncated
  // to a shared cap it fires at 2 and 3 fields per entity, naming 4-5 entities the request
  // out-declares. Weaker on prose than on tables (a prose request states 2-8 fields where
  // a table states 23) and never wrong, which is the trade this check is already built for.
  const declared = requestStatedFieldCounts(requestText);
  if (declared.size === 0) return null;
  const declaredFor = entity => {
    const label = String(entity?.label ?? '').trim();
    if (label.length < 2) return 0;
    if (declared.has(label)) return declared.get(label);
    // The loose fallback the table path has always used, kept for a request whose
    // headings are written some other way. Exact first, so 服务任务 is not measured
    // against 服务任务类型.
    for (const [candidate, count] of declared) {
      if (candidate.length >= 2 && candidate.includes(label)) return count;
    }
    return 0;
  };
  const outDeclared = at.filter(entity => declaredFor(entity) > ceiling);
  if (outDeclared.length < CEILING_MIN_ENTITIES) return null;
  return {
    ceiling,
    entitiesAtCeiling: at.length,
    outDeclaredByRequest: outDeclared.map(entity => ({
      entity: entity.name ?? entity.label,
      label: entity.label,
      declaredInRequest: declaredFor(entity),
    })),
  };
}
