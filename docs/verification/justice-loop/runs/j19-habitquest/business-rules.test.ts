import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { domainRepository } from './repository';
import { domainDatabase } from './database';
import type { DomainActor } from './types';

const me: DomainActor = { id: 'rules-user', role: 'user' };
const read = (entity: string, id: string) => domainRepository.get(entity, id, me) as Record<string, unknown>;

function seed() {
  const player = domainRepository.create('Player', { name: 'Test player', xp: 0, level: 1, nextLevelXp: 150, progress: 0 }, me);
  const habit = domainRepository.create('Habit', { name: 'Test habit', player: player.id, category: 'Health', xpReward: 60, status: 'Active' }, me);
  const paused = domainRepository.create('Habit', { name: 'Paused habit', player: player.id, category: 'Home', xpReward: 5, status: 'Paused' }, me);
  const reward2 = domainRepository.create('Reward', { title: 'Test guide L2', level: 2, summary: 'x', status: 'Locked' }, me);
  const reward3 = domainRepository.create('Reward', { title: 'Test guide L3', level: 3, summary: 'x', status: 'Locked' }, me);
  return { player, habit, paused, reward2, reward3 };
}
const checkIn = (habit: { id: string }) => domainRepository.create('Completion', { habit: habit.id }, me);

describe('HabitQuest 业务规则', () => {
  beforeEach(() => { domainDatabase.exec('SAVEPOINT habitquest'); });
  afterEach(() => { domainDatabase.exec('ROLLBACK TO SAVEPOINT habitquest'); domainDatabase.exec('RELEASE SAVEPOINT habitquest'); });

  it('一次打卡：盖今天的日期、取习惯的 XP 与玩家，玩家总 XP 与习惯完成次数随之重算', () => {
    const s = seed();
    const row = checkIn(s.habit);
    expect(String(row.completedOn)).toMatch(/^\d{4}-\d{2}-\d{2}/u);
    expect(row.xp).toBe(60);
    expect(row.result).toBe('Done');
    expect(read('Player', s.player.id).xp).toBe(60);
    expect(read('Player', s.player.id).level).toBe(1);
    expect(read('Player', s.player.id).progress).toBe(40);
    expect(read('Habit', s.habit.id).completionCount).toBe(1);
  });

  it('累积到 150 XP 升到 2 级并解锁 2 级指南；3 级指南仍锁着', () => {
    const s = seed();
    checkIn(s.habit); checkIn(s.habit);
    expect(read('Player', s.player.id).xp).toBe(120);
    expect(read('Reward', s.reward2.id).status).toBe('Locked');
    checkIn(s.habit);
    const player = read('Player', s.player.id);
    expect(player.xp).toBe(180);
    expect(player.level).toBe(2);
    expect(player.nextLevelXp).toBe(300);
    expect(player.progress).toBe(20);
    expect(read('Reward', s.reward2.id).status).toBe('Unlocked');
    expect(read('Reward', s.reward3.id).status).toBe('Locked');
  });

  it('暂停中的习惯不能打卡；删掉一条打卡后 XP 与次数回落', () => {
    const s = seed();
    expect(() => checkIn(s.paused)).toThrow(/paused/iu);
    const row = checkIn(s.habit);
    expect(read('Habit', s.habit.id).completionCount).toBe(1);
    domainRepository.remove('Completion', row.id, row.version, me);
    expect(read('Player', s.player.id).xp).toBe(0);
    expect(read('Habit', s.habit.id).completionCount).toBe(0);
  });
});
