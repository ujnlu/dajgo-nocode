// XITT 的业务规则：契约表达不了的那部分。
//   1. 预订：总价缺省 = 套餐每人价 × 人数（仅酒店：房型每晚价 × 晚数；仅航班：票价 × 人数），
//      采购成本缺省 = 总价 × 75%，计税方式缺省差別課税；目的地/酒店/航班从套餐带下来。
//   2. 支付确认成功 → 所属预订「待支付」→「已支付」；退款 → 预订「已取消」。
//   3. 发票税务标注缺省「Sonderregelung für Reiseleistungen (§25 UStG)」。
import type { MutationAuthorizationContext } from './mutation-authorization';
import { domainDatabase } from './database';
import { DomainRepositoryError } from './error';
import type { DomainActor, StoredDomainRecord } from './types';
import type { ScheduledJob } from './scheduled-job-types';
export type { ScheduledJob } from './scheduled-job-types';
export { DomainRepositoryError };

export type BusinessRuleContext = { readonly entity: string; readonly actor: DomainActor; readonly record?: StoredDomainRecord; readonly to?: string; readonly values?: Readonly<Record<string, unknown>> };
type Values = Record<string, unknown>;
export type BusinessRules = {
  readonly scheduledJobs?: readonly ScheduledJob[];
  authorizeMutation?(context: MutationAuthorizationContext): boolean;
  beforeCreate?(input: Values, context: BusinessRuleContext): Values | void;
  afterCreate?(record: StoredDomainRecord, context: BusinessRuleContext): void;
  beforeUpdate?(input: Values, context: BusinessRuleContext): Values | void;
  afterUpdate?(record: StoredDomainRecord, context: BusinessRuleContext): undefined;
  afterRemove?(record: StoredDomainRecord, context: BusinessRuleContext): undefined;
  afterDelete?(record: StoredDomainRecord, context: BusinessRuleContext): void;
  beforeTransition?(context: BusinessRuleContext): void;
  afterTransition?(record: StoredDomainRecord, context: BusinessRuleContext): void;
};

type Row = { id: string } & Record<string, unknown>;
function rowsOf(entity: string): Row[] {
  const rows = domainDatabase.prepare('SELECT id, data FROM manus_records WHERE entity = ?').all(entity) as readonly { id: string; data: string }[];
  return rows.map(row => ({ ...(JSON.parse(row.data) as Record<string, unknown>), id: row.id }));
}
function relatedRow(entity: string, reference: unknown, primaryField: string): Row | null {
  if (typeof reference !== 'string' || reference === '') return null;
  for (const row of rowsOf(entity)) if (row.id === reference || row[primaryField] === reference) return row;
  return null;
}
function patchRow(entity: string, id: string, patch: Record<string, unknown>): void {
  const row = domainDatabase.prepare('SELECT data FROM manus_records WHERE entity = ? AND id = ?').get(entity, id) as { data: string } | undefined;
  if (!row) return;
  domainDatabase.prepare('UPDATE manus_records SET data = ?, version = version + 1, updated_at = ? WHERE entity = ? AND id = ?')
    .run(JSON.stringify({ ...(JSON.parse(row.data) as Record<string, unknown>), ...patch }), Date.now(), entity, id);
}
const num = (value: unknown): number => { const n = typeof value === 'number' ? value : Number(String(value ?? '').replace(/[,\s]/g, '')); return Number.isFinite(n) ? n : 0; };
const money = (value: number): number => Math.round(value * 100) / 100;
const blank = (value: unknown): boolean => value === undefined || value === null || value === '';
const VAT_NOTE = 'Sonderregelung für Reiseleistungen (§25 UStG)';

function settleBooking(input: Values, context: BusinessRuleContext): Values {
  const all = { ...(context.record ?? {}), ...input };
  const next: Values = { ...input };
  const pkg = relatedRow('TourPackage', all.package, 'name');
  if (pkg) {
    if (blank(all.tripType)) next.tripType = pkg.tripType;
    if (blank(all.destination)) next.destination = pkg.destination;
    if (blank(all.hotel) && !blank(pkg.hotel)) next.hotel = pkg.hotel;
    if (blank(all.flight) && !blank(pkg.flight)) next.flight = pkg.flight;
  }
  const travelers = Math.max(1, Math.floor(num(all.travelers) || 1));
  if (!blank(all.checkIn) && !blank(all.checkOut) && String(all.checkOut) < String(all.checkIn)) throw new DomainRepositoryError('BAD_REQUEST', '返程/退房日期不得早于出发/入住日期');
  if (blank(all.totalPrice)) {
    let total = 0;
    const tripType = String(next.tripType ?? all.tripType ?? '套餐');
    if (pkg && tripType !== '仅酒店') total = num(pkg.pricePerPerson) * travelers;
    if (tripType === '仅酒店' || (!pkg && !blank(all.roomType))) {
      const room = relatedRow('RoomType', all.roomType, 'name');
      const nights = !blank(all.checkIn) && !blank(all.checkOut) ? Math.max(1, Math.round((Date.parse(String(all.checkOut)) - Date.parse(String(all.checkIn))) / 86_400_000)) : num(pkg?.nights) || 1;
      if (room) total = num(room.pricePerNight) * nights;
      else if (pkg) total = num(pkg.pricePerPerson) * travelers;
    }
    if (tripType === '仅航班' && !pkg) { const flight = relatedRow('Flight', all.flight, 'flightNo'); if (flight) total = num(flight.price) * travelers; }
    if (total > 0) next.totalPrice = money(total);
  }
  const total = num(next.totalPrice ?? all.totalPrice);
  if (blank(all.cost) && total > 0) next.cost = money(total * 0.75);
  if (blank(all.vatScheme)) next.vatScheme = '差別課税（§25 UStG）';
  return next;
}

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    if (context.entity === 'Booking') return settleBooking(input, context);
    if (context.entity === 'Invoice') { const next: Values = { ...input }; if (blank(input.vatNote)) next.vatNote = VAT_NOTE; return next; }
    if (context.entity === 'Payment') { const next: Values = { ...input }; if (blank(input.amount)) { const booking = relatedRow('Booking', input.booking, 'code'); if (booking) next.amount = num(booking.totalPrice); } return next; }
    return undefined;
  },
  beforeUpdate(input, context) {
    if (context.entity === 'Booking') return settleBooking(input, context);
    return undefined;
  },
  afterTransition(record, context) {
    if (context.entity !== 'Payment') return;
    const booking = relatedRow('Booking', record.booking, 'code');
    if (!booking) return;
    if (context.to === '成功' && booking.status === '待支付') patchRow('Booking', booking.id, { status: '已支付' });
    if (context.to === '已退款' && booking.status !== '已取消') patchRow('Booking', booking.id, { status: '已取消' });
  },
};
