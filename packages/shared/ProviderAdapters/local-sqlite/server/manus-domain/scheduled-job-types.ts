/**
 * A calendar cadence: the job runs once per occurrence, catches up a missed occurrence once
 * after downtime (the latest one only), and never repeats within it. `at` defaults to `00:00`
 * in the job's `timezone`. `dayOfMonth` is required for `month` and capped at 28 so every
 * month has the day; `dayOfWeek` is required for `week` (`0` = Sunday … `6` = Saturday).
 */
export type ScheduledJobSchedule = {
  readonly every: 'day' | 'week' | 'month';
  readonly at?: string;
  readonly dayOfMonth?: number;
  readonly dayOfWeek?: number;
};

export type ScheduledJob = {
  readonly id: string;
  /** Legacy shorthand for `schedule: { every: 'day', at }`. Declare exactly one of the two. */
  readonly dailyAt?: string;
  readonly schedule?: ScheduledJobSchedule;
  readonly timezone: string;
  readonly entity: string;
  readonly where: readonly (
    { readonly field: string; readonly operator: 'dateBeforeToday' }
    | { readonly field: string; readonly operator: 'notIn'; readonly values: readonly string[] }
  )[];
  /** Restricted maintenance: non-identity enum/date fields only; constrained/account entities are rejected. Not equivalent to repository mutations. */
  readonly set: Readonly<Record<string, string | number | boolean | null | { readonly clock: 'iso' }>>;
  readonly auditAction: string;
};
