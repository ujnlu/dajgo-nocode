import { types } from 'node:util';
import { domainDatabase } from './database';

const insertFailures = new WeakMap<object, { entity: string; code: number }>();
const physicalCodes = new Set([5, 6, 8, 10, 13]);
let sequence = 0;

/** Internal insertion seam. Preserve the original exception on every strict path. */
export function recordInsert<T>(entity: string, run: () => T): T {
  try { return run(); }
  catch (error) {
    if (error instanceof Error) {
      const native = error as Error & { code?: unknown; errcode?: unknown };
      if (native.code === 'ERR_SQLITE_ERROR' && typeof native.errcode === 'number'
        && Number.isInteger(native.errcode) && physicalCodes.has(native.errcode & 255)) {
        insertFailures.set(error, { entity, code: native.errcode });
      }
    }
    throw error;
  }
}

type EffectContext = { entity: string; sourceEntity: string; sourceId: unknown; sourceVersion?: unknown; effect: string };
export function executeInsertEffect<T>(context: EffectContext, run: () => T):
  { status: 'applied'; value: T } | { status: 'failed'; failure: { code: number; entity: string } } {
  if (types.isAsyncFunction(run)) throw new Error('Insert effects must be synchronous');
  if (!domainDatabase.isTransaction) throw new Error('Insert effects require an active transaction');
  const savepoint = `insert_effect_${++sequence}`;
  domainDatabase.exec(`SAVEPOINT ${savepoint}`);
  try {
    const value = run();
    if (value && (typeof value === 'object' || typeof value === 'function')
      && typeof (value as { then?: unknown }).then === 'function') {
      if (types.isPromise(value)) void Promise.prototype.then.call(value, undefined, () => {});
      throw new Error('Insert effects must be synchronous');
    }
    if (!domainDatabase.isTransaction) throw new Error('Insert effect lost its transaction');
    domainDatabase.exec(`RELEASE ${savepoint}`);
    return { status: 'applied', value };
  } catch (error) {
    if (!domainDatabase.isTransaction) throw error;
    domainDatabase.exec(`ROLLBACK TO ${savepoint}`);
    domainDatabase.exec(`RELEASE ${savepoint}`);
    const failure = error instanceof Error ? insertFailures.get(error) : undefined;
    if (!failure || failure.entity !== context.entity) throw error;
    insertFailures.delete(error as Error);
    console.error('record_insert_failed', { ...context, code: failure.code, at: new Date().toISOString(), outcome: 'attempt_failed' });
    return { status: 'failed', failure };
  }
}
