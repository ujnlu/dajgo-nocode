import type { MutationAuthorizationContext } from './mutation-authorization';
// Brainy Bloom Club — the two rules no payload key can state:
//   1. a calendar month holds at most N free-trial bookings (N from that month's ClubSetting
//      row, default 10); the next create is refused with the exact copy the request wants;
//   2. a time slot must fall on a Friday or Saturday between 09:00 and 17:00.
import { DomainRepositoryError } from './error';
import { domainDatabase } from './database';
import type { DomainActor, StoredDomainRecord } from './types';

import type { ScheduledJob } from './scheduled-job-types';
export type { ScheduledJob } from './scheduled-job-types';

export { DomainRepositoryError };

export type BusinessRuleContext = {
  readonly entity: string;
  readonly actor: DomainActor;
  readonly record?: StoredDomainRecord;
  readonly to?: string;
  readonly values?: Readonly<Record<string, unknown>>;
};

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

type Row = { id: string; createdAt: string } & Record<string, unknown>;

/** `manus_records.created_at` is an epoch integer; the rules compare ISO months. */
function isoOf(value: unknown): string {
  const n = Number(value);
  if (Number.isFinite(n) && n > 0) return new Date(n < 1e12 ? n * 1000 : n).toISOString();
  return typeof value === 'string' ? value : new Date().toISOString();
}

function rowsOf(entity: string): Row[] {
  const rows = domainDatabase
    .prepare('SELECT id, data, created_at FROM manus_records WHERE entity = ?')
    .all(entity) as readonly { id: string; data: string; created_at: number | string }[];
  return rows.map(row => ({ ...(JSON.parse(row.data) as Record<string, unknown>), id: row.id, createdAt: isoOf(row.created_at) }));
}

const DEFAULT_MONTHLY_LIMIT = 10;
export const FULLY_BOOKED = 'Fully Booked — Join Waitlist';

/** `YYYY-MM` of a date-ish value; the row's own creation time when it carries no date. */
function monthOf(value: unknown, fallback: string): string {
  const text = typeof value === 'string' ? value : '';
  return /^\d{4}-\d{2}/u.test(text) ? text.slice(0, 7) : fallback.slice(0, 7);
}

/** The limit the settings row for this month declares, or the club default. */
export function monthlyLimitFor(month: string): number {
  const setting = rowsOf('ClubSetting').find(row => String(row.name ?? '').startsWith(month));
  const limit = Number(setting?.monthlyLimit);
  return Number.isFinite(limit) && limit > 0 ? limit : DEFAULT_MONTHLY_LIMIT;
}

/** Bookings that count against a month: everything booked in it, whatever its status. */
export function bookingsInMonth(month: string): number {
  return rowsOf('Booking').filter(row => monthOf(row.bookedOn, row.createdAt) === month).length;
}

const WEEKDAYS = new Set(['Friday', 'Saturday']);
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/u;
function minutes(value: unknown): number | null {
  const match = TIME.exec(String(value ?? ''));
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

function checkSlot(input: Values, stored?: StoredDomainRecord) {
  const merged: Values = { ...(stored ?? {}), ...input };
  const weekday = String(merged.weekday ?? '');
  if (weekday && !WEEKDAYS.has(weekday)) {
    throw new DomainRepositoryError('BAD_REQUEST', 'Trial slots are only available on Fridays and Saturdays.');
  }
  const date = String(merged.slotDate ?? '');
  if (/^\d{4}-\d{2}-\d{2}$/u.test(date)) {
    const day = new Date(date + 'T00:00:00Z').getUTCDay();
    if (day !== 5 && day !== 6) {
      throw new DomainRepositoryError('BAD_REQUEST', `${date} is not a Friday or Saturday.`);
    }
  }
  const start = minutes(merged.startTime);
  const end = minutes(merged.endTime);
  if (start !== null && (start < 9 * 60 || start > 17 * 60)) {
    throw new DomainRepositoryError('BAD_REQUEST', 'Slots start between 09:00 and 17:00.');
  }
  if (end !== null && (end > 17 * 60 || (start !== null && end <= start))) {
    throw new DomainRepositoryError('BAD_REQUEST', 'Slots end by 17:00 and after they start.');
  }
}

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    if (context.entity === 'TimeSlot') { checkSlot(input); return; }
    if (context.entity !== 'Booking') return;
    const month = monthOf(input.bookedOn, new Date().toISOString());
    const limit = monthlyLimitFor(month);
    if (bookingsInMonth(month) >= limit) {
      throw new DomainRepositoryError('CONFLICT', FULLY_BOOKED);
    }
    // The public form does not ask for a date: stamp the booking month here so the count
    // above and the dashboard's month scope read the same column.
    return { ...input, bookedOn: typeof input.bookedOn === 'string' && input.bookedOn ? input.bookedOn : new Date().toISOString().slice(0, 10) };
  },
  beforeUpdate(input, context) {
    if (context.entity === 'TimeSlot') checkSlot(input, context.record);
  },
};
