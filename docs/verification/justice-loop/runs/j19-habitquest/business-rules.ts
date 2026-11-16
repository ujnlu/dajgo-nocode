// HabitQuest 的业务规则：契约表达不了的那部分。
//   1. 打卡记录缺日期时盖今天；缺 XP 时取所属习惯的 XP；缺玩家时取习惯的玩家。
//   2. 每次打卡后重算：习惯的完成次数、玩家的总 XP / 等级 / 下一级所需 / 进度，
//      并把等级已达到的奖励指南解锁（150 XP 一级：等级 = 1 + floor(xp / 150)）。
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
  afterUpdate?(record: StoredDomainRecord, context: BusinessRuleContext): void;
  beforeRemove?(record: StoredDomainRecord, context: BusinessRuleContext): void;
  afterRemove?(record: StoredDomainRecord, context: BusinessRuleContext): void;
  beforeTransition?(record: StoredDomainRecord, context: BusinessRuleContext): void;
  afterTransition?(record: StoredDomainRecord, context: BusinessRuleContext): void;
};

type Row = { id: string } & Record<string, unknown>;
function rowsOf(entity: string): Row[] {
  const rows = domainDatabase.prepare('SELECT id, data FROM manus_records WHERE entity = ?').all(entity) as readonly { id: string; data: string }[];
  return rows.map(row => ({ ...(JSON.parse(row.data) as Record<string, unknown>), id: row.id }));
}
// 关系值两个键都认：种子写的是主字段值，表单写的是 id。少认一个，规则就对一半的记录失效。
function relatedRow(entity: string, reference: unknown, primaryField: string): Row | null {
  if (typeof reference !== 'string' || reference === '') return null;
  for (const row of rowsOf(entity)) if (row.id === reference || row[primaryField] === reference) return row;
  return null;
}
const same = (value: unknown, row: Row | null, primaryField: string): boolean => !!row && (value === row.id || value === row[primaryField]);
function patchRow(entity: string, id: string, patch: Record<string, unknown>): void {
  const row = domainDatabase.prepare('SELECT data FROM manus_records WHERE entity = ? AND id = ?').get(entity, id) as { data: string } | undefined;
  if (!row) return;
  domainDatabase.prepare('UPDATE manus_records SET data = ?, version = version + 1, updated_at = ? WHERE entity = ? AND id = ?')
    .run(JSON.stringify({ ...(JSON.parse(row.data) as Record<string, unknown>), ...patch }), Date.now(), entity, id);
}
const num = (value: unknown): number => { const n = typeof value === 'number' ? value : Number(String(value ?? '').replace(/[,\s]/g, '')); return Number.isFinite(n) ? n : 0; };
const today = (): string => new Date().toISOString().slice(0, 10);

const XP_PER_LEVEL = 150;
const levelOf = (xp: number): number => 1 + Math.floor(Math.max(0, xp) / XP_PER_LEVEL);

/** 一个玩家的 XP / 等级 / 进度全部从其打卡记录重算，再解锁等级已到的指南。 */
function recomputePlayer(player: Row): void {
  const xp = rowsOf('Completion').filter(row => same(row.player, player, 'name')).reduce((sum, row) => sum + num(row.xp), 0);
  const level = levelOf(xp);
  const progress = Math.round(((xp - (level - 1) * XP_PER_LEVEL) / XP_PER_LEVEL) * 100);
  patchRow('Player', player.id, { xp, level, nextLevelXp: level * XP_PER_LEVEL, progress });
  for (const reward of rowsOf('Reward')) {
    if (reward.status !== 'Unlocked' && num(reward.level) <= level) patchRow('Reward', reward.id, { status: 'Unlocked' });
  }
}
function recomputeHabit(habit: Row): void {
  const count = rowsOf('Completion').filter(row => same(row.habit, habit, 'name') && row.result !== 'Skipped').length;
  patchRow('Habit', habit.id, { completionCount: count });
}
function settle(completion: Record<string, unknown>): void {
  const habit = relatedRow('Habit', completion.habit, 'name');
  if (habit) recomputeHabit(habit);
  const player = relatedRow('Player', completion.player, 'name') ?? (habit ? relatedRow('Player', habit.player, 'name') : null);
  if (player) recomputePlayer(player);
}

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    if (context.entity !== 'Completion') return;
    const next: Values = { ...input };
    const habit = relatedRow('Habit', input.habit, 'name');
    if (!habit) throw new DomainRepositoryError('BAD_REQUEST', `Habit ${String(input.habit)} was not found`);
    if (habit.status === 'Paused') throw new DomainRepositoryError('BAD_REQUEST', `${String(habit.name)} is paused — resume it before checking in`);
    if (next.completedOn === undefined || next.completedOn === null || next.completedOn === '') next.completedOn = today();
    if (next.result === undefined || next.result === null || next.result === '') next.result = 'Done';
    if (next.xp === undefined || next.xp === null || next.xp === '') next.xp = next.result === 'Skipped' ? 0 : num(habit.xpReward);
    if (next.player === undefined || next.player === null || next.player === '') next.player = habit.player;
    return next;
  },
  afterCreate(record, context) {
    if (context.entity === 'Completion') settle(record);
  },
  afterUpdate(record, context) {
    if (context.entity === 'Completion') { settle(record); if (context.record) settle(context.record); }
  },
  afterRemove(record, context) {
    if (context.entity === 'Completion') settle(record);
  },
};
