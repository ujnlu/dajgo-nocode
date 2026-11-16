import type { MutationAuthorizationContext } from './mutation-authorization';
// The rules this business has that no contract can state -- and the one file in
// `server/manus-domain/` the compiler never rewrites.
//
// Everything else in this directory is copied out of the provider adapter on every
// `scaffold`, `force: true`, so an edit there is not overwritten so much as deleted.
// A real run learned that the expensive way: it wrote ~200 lines of a barbershop's own
// rules -- overlapping-appointment refusal, marking a slot reserved when it is booked and
// free again when the booking is cancelled, opening a profile for a new account -- into
// `repository.ts`, and then had to `cp` the file to /tmp and back around each of the two
// rebuilds that followed. Every static gate passed either way; the rules would have been
// gone on the next scaffold with nothing reporting their absence.
//
// So the rules live here and `repository.ts` calls them. That split is what lets both
// halves keep moving: the compiler goes on shipping fixes to `repository.ts` (permission
// scopes, version conflicts, the audit trail), and this file stays yours.
//
// What belongs here is what the contract cannot say: a refusal that has to read other
// rows (does this appointment overlap another one for the same barber), a value derived
// from a related record (the end time is the slot's start plus the service's duration), a
// side effect on a *different* record (the slot this booking consumes). What does not
// belong here is anything the payload can already declare -- permissions, state machines,
// assignment rules, `generatedOnCreate`, workflow steps. A rule written here is invisible
// to `verify`, so a rule the contract could have carried is one the gates stopped seeing.
//
// Refuse by throwing `DomainRepositoryError`; the code chooses the HTTP status the client
// sees -- `CONFLICT` for a double booking (409), `FORBIDDEN` for an authority the roles
// grant too broadly (403), `BAD_REQUEST` for values that do not fit each other (400).
// Anything else thrown here is a 500, which is the honest answer for a bug in a rule.
import { DomainRepositoryError } from './error';
import type { DomainActor, StoredDomainRecord } from './types';

import type { ScheduledJob } from './scheduled-job-types';
export type { ScheduledJob } from './scheduled-job-types';

export { DomainRepositoryError };

/** Which write is running, and against what. `record`/`to` are absent on a create. */
export type BusinessRuleContext = {
  readonly entity: string;
  readonly actor: DomainActor;
  /** The stored row before this write. Absent on create. */
  readonly record?: StoredDomainRecord;
  /** The state being moved to. Present on a transition, a state-moving action or primary-state update. */
  readonly to?: string;
  /** Normalized candidate values for this transition; record remains the stored row. */
  readonly values?: Readonly<Record<string, unknown>>;
};

type Values = Record<string, unknown>;

export type BusinessRules = {
  /** Optional restricted system maintenance; ordinary products schedule nothing. */
  readonly scheduledJobs?: readonly ScheduledJob[];
  authorizeMutation?(context: MutationAuthorizationContext): boolean;
  /**
   * The values a create will be prepared from. Return a replacement to derive fields the
   * client did not send (or must not choose); return nothing to leave them as submitted.
   * Runs after the permission check, so a denied actor never reaches it.
   */
  beforeCreate?(input: Values, context: BusinessRuleContext): Values | void;
  /** The record exists. Side effects on other entities go here; it is re-read afterwards. */
  afterCreate?(record: StoredDomainRecord, context: BusinessRuleContext): void;
  /** Same contract as `beforeCreate`, with `context.record` carrying the stored row. */
  beforeUpdate?(input: Values, context: BusinessRuleContext): Values | void;
  /**
   * Ordinary update is persisted; context.record is the old row, record is the new row.
   * Runs before transitioned-record workflows. Synchronous only: throwing rolls back
   * the write and same-database effects. Does not cover internal action/transition writes.
   */
  afterUpdate?(record: StoredDomainRecord, context: BusinessRuleContext): undefined;
  /**
   * Ordinary remove succeeded; record and context.record carry the deleted row.
   * Synchronous only, in the same transaction: throwing rolls back deletion and effects.
   * Queue external work in the database; never start asynchronous work in either hook.
   */
  /**
   * The row is about to be removed: authorization has passed, the referential check has
   * not run yet. This is where a rule releases what it created for this row -- an
   * afterCreate that wrote a dependent (the cleaning task a booking spawns, the ledger
   * line a sale opens) leaves a required reference behind, and without this hook every
   * such parent answers 409「还有 N 条记录引用它」forever, with no seam to let go of the
   * rows that never started. Delete or detach the dependents here; leave the ones that
   * did start and the referential check will still name them. Same transaction, so a
   * throw rolls back everything and a refusal thrown here is the answer the client sees.
   */
  beforeRemove?(record: StoredDomainRecord, context: BusinessRuleContext): void;
  afterRemove?(record: StoredDomainRecord, context: BusinessRuleContext): undefined;
  /** After a successful deletion, inside the same transaction. */
  afterDelete?(record: StoredDomainRecord, context: BusinessRuleContext): void;
  /**
   * A state move the machine allows and the roles permit. Throw to refuse it for a reason
   * only this business knows. Covers `transition`, a command whose workflow moves
   * the state, and ordinary update of the entity's primary state field.
   */
  beforeTransition?(context: BusinessRuleContext): void;
  /** The move is persisted. Side effects on other records go here. */
  afterTransition?(record: StoredDomainRecord, context: BusinessRuleContext): void;
};

// ── 读另一张表的那一步，唯一正确的写法 ─────────────────────────────────────────
//
// 这个文件的开头说它的主要用途是「a refusal that has to read other rows」，而做这件事
// 有一个会静默失败的坑，实测踩过：**一个关系字段存的值有两种形状**。
//
//   - 种子数据写的是目标的 `primaryField`（`"RES-0004"`）
//   - 表单的关系下拉写的是目标的行 id（`"initial-reservation-4"`）
//
// 只按 id 查的 `WHERE entity = ? AND id = ?` 因此**查不到大约一半的真实记录**，而且
// 失败的方向是 fail-closed：查不到 → 当成「关联行不存在」→ 拒绝这次写入。它读起来
// 完全像规则在正常工作，直到有人走到测试没覆盖的那条路径。
//
// `repository.ts` 自己从不写单键版本 —— 它每一处关系解析都是
// `row.id === reference || row[primaryField] === reference`。手写规则必须照抄这个惯例。
//
// 可照抄的写法：
//
//   import { domainDatabase } from './database';
//
//   function relatedRow(entity: string, reference: unknown, primaryField: string) {
//     if (typeof reference !== 'string' || reference === '') return null;
//     const rows = domainDatabase
//       .prepare('SELECT id, data FROM manus_records WHERE entity = ?')
//       .all(entity) as readonly { id: string; data: string }[];
//     for (const row of rows) {
//       const data = JSON.parse(row.data) as Record<string, unknown>;
//       // 两个键都认。少认一个,这条规则就会对一半的记录悄悄拒绝。
//       if (row.id === reference || data[primaryField] === reference) return { id: row.id, ...data };
//     }
//     return null;
//   }
//
//   export const businessRules: BusinessRules = {
//     beforeCreate(input, context) {
//       if (context.entity !== 'StayJournal') return;
//       const booking = relatedRow('Reservation', input.reservation, 'reservationCode');
//       // 查不到就说清楚是哪一条查不到 —— 一句 `throw` 而没有引用值,
//       // 读日志的人无法分辨「指错了」和「这条规则本身坏了」。
//       if (!booking) throw new DomainRepositoryError('BAD_REQUEST',
//         `找不到预订 ${String(input.reservation)}`);
//       if (booking.status === '已取消') throw new DomainRepositoryError('BAD_REQUEST',
//         '已取消的预订不能再写入住记录');
//     },
//   };
//
// ──────────────────────────────────────────────────────────────────────────────

// Empty, and an empty product is the correct default: a generated app with no rule of its
// own behaves exactly as it did before this seam existed. Fill in only the hooks you need.
import { randomUUID } from 'node:crypto';
import { domainDatabase } from './database';

// ── PorterOps：契约说不出口的四条运营规则 ─────────────────────────────────────
//
// 1. 预订的晚数由入住 / 退房日期算出，不由人填；退房不晚于入住、同一资产日期重叠、
//    入住人数超过资产上限，都在写入前拒绝。
// 2. 预订一经创建（非已取消），按退房日自动生成一条「待分配」清洁任务；预订取消时，
//    尚未完成的清洁任务同步取消。
// 3. 清洁费留空时按清洁伙伴的定价模型计算：每次固定 / 每卧室 × 资产卧室数 / 每小时 × 工时；明确填写的金额（议价）以填写为准。
// 4. 清洁任务「分配」给伙伴必须先指定伙伴，执行方为「自己」可直接分配；清洁费不回溯——签约日期之前的任务不计费。
// 5. 删除预订时，它自动生成而从未开始的清洁任务一并删除；已开始的仍挡住删除。

type Row = Record<string, unknown> & { id: string };

function rowsOf(entity: string): Row[] {
  const rows = domainDatabase
    .prepare('SELECT id, data FROM manus_records WHERE entity = ?')
    .all(entity) as readonly { id: string; data: string }[];
  return rows.map(row => ({ ...(JSON.parse(row.data) as Record<string, unknown>), id: row.id }));
}

// 关系字段的值有两种形状：种子写目标的 primaryField，表单写目标的行 id。两个键都认。
function relatedRow(entity: string, reference: unknown, primaryField: string): Row | null {
  if (typeof reference !== 'string' || reference === '') return null;
  for (const row of rowsOf(entity)) {
    if (row.id === reference || row[primaryField] === reference) return row;
  }
  return null;
}

function refersTo(value: unknown, row: Row, primaryField: string): boolean {
  return typeof value === 'string' && (value === row.id || value === row[primaryField]);
}

function patchRow(entity: string, id: string, patch: Record<string, unknown>): void {
  const current = domainDatabase
    .prepare('SELECT data FROM manus_records WHERE entity = ? AND id = ?')
    .get(entity, id) as { data: string } | undefined;
  if (!current) return;
  const data = { ...(JSON.parse(current.data) as Record<string, unknown>), ...patch };
  domainDatabase
    .prepare('UPDATE manus_records SET data = ?, version = version + 1, updated_at = ? WHERE entity = ? AND id = ?')
    .run(JSON.stringify(data), new Date().toISOString(), entity, id);
}

function nextCode(entity: string, prefix: string): string {
  const stamp = new Date().toISOString().slice(0, 7).replace('-', '');
  const head = `${prefix}${stamp}-`;
  let max = 0;
  for (const row of rowsOf(entity)) {
    const code = typeof row.code === 'string' ? row.code : '';
    if (code.startsWith(head)) max = Math.max(max, Number(code.slice(head.length)) || 0);
  }
  return `${head}${String(max + 1).padStart(4, '0')}`;
}

function day(value: unknown): string | null {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null;
}

function nightsBetween(checkIn: string, checkOut: string): number {
  const a = Date.UTC(Number(checkIn.slice(0, 4)), Number(checkIn.slice(5, 7)) - 1, Number(checkIn.slice(8, 10)));
  const b = Date.UTC(Number(checkOut.slice(0, 4)), Number(checkOut.slice(5, 7)) - 1, Number(checkOut.slice(8, 10)));
  return Math.round((b - a) / 86400000);
}

/** 预订写入前：算晚数、拒绝倒置日期 / 超员 / 同资产日期重叠。 */
function settleBooking(input: Values, current?: Row): Values | void {
  const checkIn = day(input.checkIn ?? current?.checkIn);
  const checkOut = day(input.checkOut ?? current?.checkOut);
  if (!checkIn || !checkOut) return;
  const nights = nightsBetween(checkIn, checkOut);
  if (nights <= 0) throw new DomainRepositoryError('BAD_REQUEST', '退房日期必须晚于入住日期');
  const property = relatedRow('Property', input.property ?? current?.property, 'name');
  const guests = Number(input.guests ?? current?.guests ?? 0);
  if (property && guests > 0 && Number(property.maxGuests) > 0 && guests > Number(property.maxGuests)) {
    throw new DomainRepositoryError('BAD_REQUEST', `入住人数 ${guests} 超过「${String(property.name)}」的上限 ${String(property.maxGuests)} 人`);
  }
  const status = String(input.status ?? current?.status ?? '已确认');
  if (property && status !== '已取消') {
    for (const other of rowsOf('Booking')) {
      if (current && other.id === current.id) continue;
      if (other.status === '已取消' || !refersTo(other.property, property, 'name')) continue;
      const otherIn = day(other.checkIn);
      const otherOut = day(other.checkOut);
      if (!otherIn || !otherOut) continue;
      if (checkIn < otherOut && otherIn < checkOut) {
        throw new DomainRepositoryError('CONFLICT', `「${String(property.name)}」在 ${otherIn} ~ ${otherOut} 已有预订 ${String(other.code ?? '')}，日期重叠`);
      }
    }
  }
  return { ...input, nights };
}

/** 清洁费：按伙伴的定价模型计算；没有伙伴就不改。 */
function cleaningAmount(input: Values, current?: Row): number | null {
  const partner = relatedRow('CleaningPartner', input.partner ?? current?.partner, 'name');
  if (!partner) return null;
  const model = String(partner.pricingModel ?? '');
  // 清洁费不回溯：签约日期之前的清洁任务不计费。
  const scheduled = day(input.scheduledDate ?? current?.scheduledDate);
  const contracted = day(partner.contractedAt);
  if (scheduled && contracted && scheduled < contracted) return 0;
  if (model === 'flat_fee_per_turnover') return Number(partner.flatFee) || 0;
  if (model === 'per_bedroom') {
    const property = relatedRow('Property', input.property ?? current?.property, 'name');
    return (Number(partner.perBedroomRate) || 0) * (Number(property?.bedrooms) || 1);
  }
  if (model === 'hourly') return (Number(partner.hourlyRate) || 0) * (Number(input.hours ?? current?.hours) || 0);
  return null;
}

// 清洁费留空就按定价模型算；明确填了金额（议价）以填写为准。
function settleCleaning(input: Values, current?: Row): Values | void {
  const explicit = input.amount !== undefined && input.amount !== null && input.amount !== '';
  if (explicit) return;
  const amount = cleaningAmount(input, current);
  if (amount === null) return;
  return { ...input, amount: Math.round(amount * 100) / 100, assignee: '清洁伙伴' };
}

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    if (context.entity === 'Booking') return settleBooking(input);
    if (context.entity === 'CleaningTask') return settleCleaning(input);
    return;
  },

  beforeUpdate(input, context) {
    const current = context.record as unknown as Row | undefined;
    if (context.entity === 'Booking') return settleBooking(input, current);
    if (context.entity === 'CleaningTask') return settleCleaning(input, current);
    return;
  },

  afterCreate(record, context) {
    if (context.entity !== 'Booking' || record.status === '已取消') return;
    const checkOut = day(record.checkOut);
    if (!checkOut) return;
    const id = `cleaningtask-${randomUUID()}`;
    const now = new Date().toISOString();
    const data = {
      code: nextCode('CleaningTask', 'CL-'),
      booking: record.id,
      property: record.property,
      scheduledDate: checkOut,
      assignee: '清洁伙伴',
      status: '待分配',
      notes: `由预订 ${String(record.code ?? '')} 自动生成（退房日清洁）`,
    };
    domainDatabase
      .prepare('INSERT INTO manus_records (entity, id, owner_id, tenant_id, version, data, created_at, updated_at) VALUES (?, ?, ?, NULL, 1, ?, ?, ?)')
      .run('CleaningTask', id, context.actor.id, JSON.stringify(data), now, now);
  },

  // 删除预订：先放掉它生出来而从未开始的清洁任务（待分配 / 已取消）；已分配及之后的任务仍会挡住删除。
  beforeRemove(record, context) {
    if (context.entity !== 'Booking') return;
    const booking = { ...(record as unknown as Record<string, unknown>), id: String(record.id) } as Row;
    for (const task of rowsOf('CleaningTask')) {
      if (!refersTo(task.booking, booking, 'code')) continue;
      if (!['待分配', '已取消'].includes(String(task.status))) continue;
      domainDatabase.prepare('DELETE FROM manus_records WHERE entity = ? AND id = ?').run('CleaningTask', task.id);
    }
  },

  beforeTransition(context) {
    if (context.entity !== 'CleaningTask' || context.to !== '已分配') return;
    // 分配给自己（执行方 = 自己）不需要伙伴；分配给清洁伙伴必须先指定伙伴。
    const assignee = context.values?.assignee ?? context.record?.assignee;
    if (assignee === '自己') return;
    const partner = context.values?.partner ?? context.record?.partner;
    if (typeof partner !== 'string' || partner === '') {
      throw new DomainRepositoryError('BAD_REQUEST', '分配给清洁伙伴前必须先指定伙伴；由自己执行请把执行方改为「自己」');
    }
  },

  afterTransition(record, context) {
    if (context.entity !== 'Booking' || record.status !== '已取消') return;
    const booking = { ...(record as unknown as Record<string, unknown>), id: String(record.id) } as Row;
    for (const task of rowsOf('CleaningTask')) {
      if (!refersTo(task.booking, booking, 'code')) continue;
      if (!['待分配', '已分配', '已确认'].includes(String(task.status))) continue;
      patchRow('CleaningTask', task.id, { status: '已取消', notes: `预订 ${String(booking.code ?? '')} 已取消，清洁任务同步取消` });
    }
  },
};
