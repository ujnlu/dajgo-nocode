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
