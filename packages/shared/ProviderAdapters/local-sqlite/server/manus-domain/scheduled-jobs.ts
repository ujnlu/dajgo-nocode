import { domainDatabase as db } from './database';
import { randomUUID } from 'node:crypto';
import { domainPlan } from './plan';
import { fieldValueProblem } from './field-values';
import { businessRules } from './business-rules';
import type { ScheduledJob, ScheduledJobSchedule } from './scheduled-job-types';
// Earlier protected business-rule seams do not declare this optional extension.
const configuredJobs = () => (businessRules as { readonly scheduledJobs?: readonly ScheduledJob[] }).scheduledJobs ?? [];

type Completed = { id: string; day: string; affected: number };
type Failed = { id: string; error: string };

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function localTime(now: number, timezone: string) {
  const parts = new Intl.DateTimeFormat('en-US-u-ca-iso8601-nu-latn', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short',
  }).formatToParts(now);
  const get = (name: string) => parts.find(part => part.type === name)!.value;
  return {
    day: `${get('year')}-${get('month')}-${get('day')}`,
    minute: Number(get('hour')) * 60 + Number(get('minute')),
    weekday: WEEKDAYS.indexOf(get('weekday')),
  };
}
type LocalTime = ReturnType<typeof localTime>;

const HHMM = /^(?:[01]\d|2[0-3]):[0-5]\d$/u;
const minutes = (at: string) => { const [hour, minute] = at.split(':').map(Number); return hour * 60 + minute; };
/** Pure calendar arithmetic on a local `YYYY-MM-DD`; the day is already in the job's timezone. */
function calendarDay(year: number, monthIndex: number, day: number): string {
  return new Date(Date.UTC(year, monthIndex, day)).toISOString().slice(0, 10);
}
/**
 * The most recent occurrence at or before `local`, as the local day it was scheduled on. That
 * day is the ledger key: one row per occurrence is what "runs once, catches up once, never
 * repeats" means, and a restart after downtime sees the same key a live tick would have.
 */
function occurrenceDay(schedule: Required<Pick<ScheduledJobSchedule, 'every' | 'at'>> & ScheduledJobSchedule, local: LocalTime): string {
  const [year, month, day] = local.day.split('-').map(Number);
  const reached = local.minute >= minutes(schedule.at);
  if (schedule.every === 'day') return reached ? local.day : calendarDay(year, month - 1, day - 1);
  if (schedule.every === 'week') {
    const back = (local.weekday - schedule.dayOfWeek! + 7) % 7;
    return calendarDay(year, month - 1, day - (back === 0 && !reached ? 7 : back));
  }
  const target = schedule.dayOfMonth!;
  return calendarDay(year, month - (day > target || (day === target && reached) ? 1 : 2), target);
}
/** `dailyAt` is the legacy spelling of `schedule: { every: 'day', at }`; both normalise to one shape. */
function validatedSchedule(job: ScheduledJob): Required<Pick<ScheduledJobSchedule, 'every' | 'at'>> & ScheduledJobSchedule {
  const invalid = (why: string) => new Error(`Invalid schedule: ${why} (${job.id})`);
  if ((job.dailyAt === undefined) === (job.schedule === undefined)) throw invalid('declare exactly one of dailyAt or schedule');
  if (job.dailyAt !== undefined) {
    if (typeof job.dailyAt !== 'string' || !HHMM.test(job.dailyAt)) throw new Error(`Invalid daily time: ${job.id}`);
    return { every: 'day', at: job.dailyAt };
  }
  const schedule = job.schedule as Record<string, unknown>;
  if (!schedule || typeof schedule !== 'object' || Array.isArray(schedule)) throw invalid('schedule must be an object');
  const unknown = Object.keys(schedule).find(key => !['every', 'at', 'dayOfMonth', 'dayOfWeek'].includes(key));
  if (unknown) throw invalid(`unknown key "${unknown}"; schedule takes every, at, dayOfMonth, dayOfWeek`);
  const { every, at = '00:00', dayOfMonth, dayOfWeek } = schedule;
  if (every !== 'day' && every !== 'week' && every !== 'month') throw invalid('every must be "day", "week" or "month"');
  if (typeof at !== 'string' || !HHMM.test(at)) throw invalid('at must be "HH:mm" (24-hour)');
  if (every === 'month') {
    if (!Number.isInteger(dayOfMonth) || (dayOfMonth as number) < 1 || (dayOfMonth as number) > 28) throw invalid('every: "month" requires dayOfMonth, an integer 1-28 so every month has the day');
  } else if (dayOfMonth !== undefined) throw invalid('dayOfMonth applies to every: "month" only');
  if (every === 'week') {
    if (!Number.isInteger(dayOfWeek) || (dayOfWeek as number) < 0 || (dayOfWeek as number) > 6) throw invalid('every: "week" requires dayOfWeek, an integer 0 (Sunday) to 6 (Saturday)');
  } else if (dayOfWeek !== undefined) throw invalid('dayOfWeek applies to every: "week" only');
  return { every, at, dayOfMonth: dayOfMonth as number | undefined, dayOfWeek: dayOfWeek as number | undefined };
}

function validDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/u.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}
function recordDay(value: unknown, timezone: string): string | null {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || !Number.isFinite(new Date(value).getTime())) return null;
    const day = localTime(value, timezone).day;
    return validDate(day) ? day : null;
  }
  if (typeof value !== 'string') return null;
  if (validDate(value)) return value;
  if (!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/u.test(value)
    || !validDate(value.slice(0, 10)) || !Number.isFinite(Date.parse(value))) return null;
  return localTime(Date.parse(value), timezone).day;
}
function validated(jobs: readonly ScheduledJob[], now: number) {
  if (!Number.isFinite(now)) throw new Error('Invalid scheduled-job clock');
  if (!Array.isArray(jobs)) throw new Error('Scheduled jobs must be an array');
  const ids = new Set<string>();
  return jobs.map((job: ScheduledJob) => {
    if (!job || Object.keys(job).some(key => !['id','dailyAt','schedule','timezone','entity','where','set','auditAction'].includes(key))) throw new Error('Scheduled jobs accept declarative updates only; callbacks are forbidden');
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,99}$/u.test(job.id) || ids.has(job.id)) throw new Error('Scheduled jobs require unique stable identifiers');
    ids.add(job.id);
    const schedule = validatedSchedule(job);
    if (typeof job.timezone !== 'string' || !job.timezone || typeof job.auditAction !== 'string' || !job.auditAction.trim()) throw new Error('Timezone and audit action are required');
    const local = localTime(now, job.timezone);
    const entity = domainPlan.entities.find(item => item.name === job.entity);
    if (!entity) throw new Error(`Unknown scheduled entity: ${job.entity}`);
    const field = (name: string) => {
      const definition = entity.fields.find(item => item.name === name);
      if (!definition || name.startsWith('_') || ['id','version','createdAt','updatedAt','__proto__','constructor','prototype'].includes(name)) throw new Error(`Invalid scheduled field: ${name}`);
      return definition;
    };
    if (!Array.isArray(job.where) || !job.where.length) throw new Error('Scheduled updates require predicates');
    for (const predicate of job.where) {
      const definition = field(predicate.field);
      if (predicate.operator === 'dateBeforeToday') {
        if (!['date','datetime','timestamp'].includes(definition.sourceType) && !['date','datetime'].includes(definition.logicalType)) throw new Error('dateBeforeToday requires a declared date field');
        if (Object.keys(predicate).some(key => !['field','operator'].includes(key))) throw new Error('Invalid date predicate');
      } else if (predicate.operator === 'notIn') {
        if (!Array.isArray(predicate.values) || !predicate.values.every((value: unknown) => typeof value === 'string') || Object.keys(predicate).some(key => !['field','operator','values'].includes(key))) throw new Error('Invalid notIn predicate');
      } else throw new Error('Unknown scheduled predicate');
    }
    if (!job.set || typeof job.set !== 'object' || Array.isArray(job.set) || !Object.keys(job.set).length) throw new Error('Scheduled updates require values');
    // Explicit maintenance authorization, not a repository write: reject entities
    // with declared invariants or account identity, and support only bounded enum
    // and temporal fields without ownership, relation or derived-value semantics.
    if (domainPlan.policies.some(policy => {
      const definition = policy.definition as Record<string, unknown> | undefined;
      const subject = definition?.subject as { entity?: string } | string | undefined;
      return (policy.kind === 'role' && (typeof subject === 'string' ? subject : subject?.entity) === entity.name)
        || (definition?.entity === entity.name && (policy.kind === 'rule' || definition?.type === 'validation'));
    }) || entity.lookup || entity.createAggregate || entity.requiresChildren?.length) throw new Error(`Entity requires repository invariants: ${entity.name}`);
    const changes: Record<string, unknown> = {};
    for (const [name, value] of Object.entries(job.set)) {
      const definition = field(name);
      const metadata = definition as typeof definition & { unique?: boolean; readonly?: boolean; tenant?: boolean };
      const temporal = ['date','datetime','timestamp'].includes(definition.sourceType) || ['date','datetime'].includes(definition.logicalType);
      // A declared system clock stamp is the sole derived-field exception; it
      // cannot replace formulas/rollups or accept arbitrary caller values.
      const clockStamp = temporal && value !== null && typeof value === 'object' && Object.keys(value).length === 1 && value.clock === 'iso';
      const boundedEnum = definition.logicalType === 'enum' && Boolean(definition.options?.length);
      if (name === entity.primaryField || ['tenant','tenantId','owner','ownerId','role','roleId'].includes(name)
        || metadata.unique || metadata.readonly || metadata.tenant || definition.validation?.unique
        || definition.relation || (definition.derived && !clockStamp) || definition.filledBy || definition.assignedOnCreate
        || definition.formula || definition.rollup || definition.sensitive || definition.restricted
        || (!temporal && !boundedEnum)) throw new Error(`Field is outside scheduled maintenance scope: ${name}`);
      let resolved: unknown = value;
      if (value && typeof value === 'object') {
        if (Object.keys(value).length !== 1 || !('clock' in value) || value.clock !== 'iso') throw new Error('Only the iso clock expression is supported');
        resolved = new Date(now).toISOString();
      } else if (value !== null && !['string','number','boolean'].includes(typeof value)) throw new Error('Scheduled values must be literals');
      if (!definition.nullable && (resolved === null || typeof resolved === 'string' && !resolved.trim())) throw new Error(`Required scheduled field: ${name}`);
      if (typeof resolved === 'number' && !Number.isFinite(resolved)) throw new Error('Invalid scheduled number');
      if (resolved !== null && definition.options?.length && !definition.options.some(option => String(option && typeof option === 'object' && 'value' in option ? option.value : option) === String(resolved))) throw new Error(`Invalid scheduled option: ${name}`);
      if (fieldValueProblem(definition, resolved)) throw new Error(`Invalid scheduled value: ${name}`);
      if (temporal && resolved !== null && !recordDay(resolved, job.timezone)) throw new Error(`Invalid scheduled date: ${name}`);
      changes[name] = resolved;
    }
    return { job, local, changes, schedule, occurrence: occurrenceDay(schedule, local) };
  });
}

/**
 * Local deadlines catch up after restart; the database, not process memory, deduplicates.
 * The ledger holds one row per (job, occurrence day). A tick runs a job when its latest
 * occurrence has no row: live, that is the slot just reached; after downtime it is the last
 * slot missed, run once now and keyed to its own day, so two missed months catch up as one.
 * A job with no ledger history waits for its first live slot rather than "catching up" an
 * occurrence that predates the product -- a monthly reset installed on the 15th must not
 * wipe seeded data on first boot.
 */
export function runScheduledJobs(now = Date.now()) {
  const jobs = validated(configuredJobs(), now);
  db.exec(`CREATE TABLE IF NOT EXISTS manus_scheduled_runs (
    job_id TEXT NOT NULL, local_day TEXT NOT NULL, daily_at TEXT NOT NULL,
    timezone TEXT NOT NULL, completed_at INTEGER NOT NULL, affected INTEGER NOT NULL,
    schedule TEXT,
    PRIMARY KEY (job_id, local_day)
  )`);
  // Ledgers created before `schedule` existed gain the column in place; a competing process
  // may add it first, which is the one error worth ignoring.
  if (!(db.prepare('PRAGMA table_info(manus_scheduled_runs)').all() as Array<{ name: string }>).some(column => column.name === 'schedule')) {
    try { db.exec('ALTER TABLE manus_scheduled_runs ADD COLUMN schedule TEXT'); }
    catch (error) { if (!/duplicate column/iu.test(error instanceof Error ? error.message : String(error))) throw error; }
  }
  const ledgerRow = db.prepare('SELECT 1 FROM manus_scheduled_runs WHERE job_id=? AND local_day=?');
  const ledgerAny = db.prepare('SELECT 1 FROM manus_scheduled_runs WHERE job_id=? LIMIT 1');
  const completed: Completed[] = [], failed: Failed[] = [];
  let skipped = 0;
  for (const { job, local, schedule, occurrence, changes } of jobs) {
    // Cheap pre-check outside the transaction: not due, or already run. The authoritative
    // dedup is re-read under BEGIN IMMEDIATE below.
    if (ledgerRow.get(job.id, occurrence) || (occurrence !== local.day && !ledgerAny.get(job.id))) { skipped++; continue; }
    // Nested inside an open transaction rather than refused. The only production caller is the
    // timer below, which never holds one; the callers that do are the product's own acceptance
    // tests, which wrap each case in `SAVEPOINT`/`ROLLBACK TO` so the shared database is left as
    // they found it. Refusing there made every scheduling requirement untestable -- the throw
    // fired before a single job ran, so no test could ever observe the update or the audit row.
    // `node:sqlite` rejects a second `BEGIN IMMEDIATE`, so the nested unit is a savepoint, which
    // rolls back with the caller: exactly what a test's isolation wants, and unreachable in a
    // server, where nothing calls this mid-transaction. The same idiom is in `credential-store.ts`.
    const owned = !db.isTransaction;
    const savepoint = `scheduled_${randomUUID().replaceAll('-', '')}`;
    const commit = () => db.exec(owned ? 'COMMIT' : `RELEASE SAVEPOINT ${savepoint}`);
    const undo = () => {
      if (owned) { db.exec('ROLLBACK'); return; }
      db.exec(`ROLLBACK TO SAVEPOINT ${savepoint}`);
      db.exec(`RELEASE SAVEPOINT ${savepoint}`);
    };
    let began = false;
    try {
      db.exec(owned ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${savepoint}`); began = true;
      if (ledgerRow.get(job.id, occurrence)) {
        commit(); began = false; skipped++; continue;
      }
      let affected = 0;
      const rows = db.prepare('SELECT id, data, version FROM manus_records WHERE entity=?').all(job.entity) as Array<{id:string;data:string;version:number}>;
      for (const row of rows) {
        const previous = JSON.parse(row.data) as Record<string, unknown>;
        const matches = job.where.every((predicate: ScheduledJob['where'][number]) => {
          const value = previous[predicate.field];
          if (predicate.operator === 'notIn') return typeof value === 'string' && !predicate.values.includes(value);
          const day = recordDay(value, job.timezone);
          return day !== null && day < local.day;
        });
        if (!matches) continue;
        const next = { ...previous, ...changes };
        db.prepare('UPDATE manus_records SET data=?, version=version+1, updated_at=? WHERE entity=? AND id=? AND version=?')
          .run(JSON.stringify(next), now, job.entity, row.id, row.version);
        db.prepare('INSERT INTO manus_audit(id,entity,record_id,action,actor_id,at,detail) VALUES(?,?,?,?,?,?,?)')
          .run(randomUUID(), job.entity, row.id, job.auditAction, `system:schedule:${job.id}`, now, JSON.stringify({ job: job.id, day: occurrence, before: previous, after: next }));
        affected++;
      }
      db.prepare('INSERT INTO manus_scheduled_runs(job_id,local_day,daily_at,timezone,completed_at,affected,schedule) VALUES(?,?,?,?,?,?,?)')
        .run(job.id, occurrence, schedule.at, job.timezone, now, affected, JSON.stringify(schedule));
      commit(); began = false;
      completed.push({ id: job.id, day: occurrence, affected });
    } catch (error) {
      if (began) undo();
      failed.push({ id: job.id, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return { completed, failed, skipped };
}

let timer: ReturnType<typeof setInterval> | null = null;
export function startScheduledJobs() {
  if (timer || !configuredJobs().length || process.env.VITEST || process.env.NODE_ENV === 'test' || process.env.MANUS_SCHEDULED_JOBS === '0') return null;
  const tick = () => {
    try {
      const result = runScheduledJobs();
      for (const entry of result.completed) console.info('[schedule] completed', JSON.stringify(entry));
      for (const entry of result.failed) console.warn('[schedule] failed', JSON.stringify(entry));
    } catch (error) { console.warn('[schedule] configuration or storage error', error instanceof Error ? error.message : error); }
  };
  timer = setInterval(tick, 30_000);
  timer.unref?.();
  // Wait for module initialization before following product callbacks into repository imports.
  queueMicrotask(() => { if (timer) tick(); });
  return timer;
}

export function stopScheduledJobs() {
  if (timer) clearInterval(timer);
  timer = null;
}
