// 学习成果提取规则的验收测试:真跑仓储与钩子,断言写在读回来的记录上。
//
// 覆盖 §6 两条规则(课程层面 3/3/3;每科目不超过 3 条且三类都覆盖)、同一描述提取结果稳定、
// 改描述重提取不留旧条目、删课程级联删除,以及缺描述被拒。
import { describe, expect, it } from 'vitest';
import { domainRepository } from './repository';
import type { DomainActor } from './types';

const user: DomainActor = { id: 'outcome-test-user', role: 'user' };
let seq = 0; const suffix = () => `${Date.now().toString(36)}${(seq += 1)}`;
const DESCRIPTION = [
  '本课程系统介绍数据科学基础，涵盖统计思维、数据处理、可视化与结果沟通，帮助学生建立以数据支持决策的能力。',
  '科目：统计学基础 —— 讲授描述统计、概率分布与假设检验。',
  '科目：Python 数据处理 —— 使用 pandas 进行数据清洗、变换与聚合。',
  '科目：数据可视化与沟通 —— 学习图表设计原则，向非技术受众传达结论。',
].join('\n');
const outcomesOf = (courseId: string) => domainRepository.list('LearningOutcome', user).filter(row => String(row.course) === courseId);
const subjectsOf = (courseId: string) => domainRepository.list('Subject', user).filter(row => String(row.course) === courseId);
const byCategory = (rows: Record<string, unknown>[]) => ({ 知识: rows.filter(r => r.category === '知识').length, 技能: rows.filter(r => r.category === '技能').length, 价值观与责任: rows.filter(r => r.category === '价值观与责任').length });

describe('学习成果提取', () => {
  it('课程层面 3/3/3,每科目恰好 3 条且三类各一,科目按「科目：」行识别', () => {
    const course = domainRepository.create('Course', { name: `课程-${suffix()}`, description: DESCRIPTION }, user);
    const outcomes = outcomesOf(course.id); const subjects = subjectsOf(course.id);
    expect(subjects.map(s => s.name)).toEqual(['统计学基础', 'Python 数据处理', '数据可视化与沟通']);
    const courseLevel = outcomes.filter(r => r.level === '课程层面');
    expect(courseLevel).toHaveLength(9);
    expect(byCategory(courseLevel)).toEqual({ 知识: 3, 技能: 3, 价值观与责任: 3 });
    for (const subject of subjects) {
      const mine = outcomes.filter(r => String(r.subject) === subject.id);
      expect(mine.length).toBeLessThanOrEqual(3);
      expect(byCategory(mine)).toEqual({ 知识: 1, 技能: 1, 价值观与责任: 1 });
    }
    expect(outcomes.every(r => !String(r.statement).includes('{topic}'))).toBe(true);
    expect(domainRepository.get('Course', course.id, user).status).toBe('已提取');
  });

  it('同一描述提取两次,类别与数量完全一致;成果文字取自描述里的主题', () => {
    const a = domainRepository.create('Course', { name: `A-${suffix()}`, description: DESCRIPTION }, user);
    const b = domainRepository.create('Course', { name: `B-${suffix()}`, description: DESCRIPTION }, user);
    const shape = (id: string) => outcomesOf(id).map(r => `${r.level}|${r.category}|${r.statement}`).sort();
    expect(shape(a.id)).toEqual(shape(b.id));
    const statements = outcomesOf(a.id).map(r => String(r.statement)).join(' ');
    expect(statements).toMatch(/数据科学基础|统计思维|数据处理|可视化|结果沟通/);
    expect(statements).not.toMatch(/系统介绍/);
  });

  it('改描述后重提取:旧条目不残留,科目与数量跟着变;删课程级联删除', () => {
    const course = domainRepository.create('Course', { name: `C-${suffix()}`, description: DESCRIPTION }, user);
    expect(outcomesOf(course.id)).toHaveLength(18);
    const updated = domainRepository.update('Course', course.id, { description: `${DESCRIPTION}\n科目：机器学习入门 —— 介绍监督学习与模型评估。` }, domainRepository.get('Course', course.id, user).version, user);
    expect(subjectsOf(updated.id)).toHaveLength(4);
    expect(outcomesOf(updated.id)).toHaveLength(21);
    domainRepository.remove('Course', course.id, domainRepository.get('Course', course.id, user).version, user);
    expect(outcomesOf(course.id)).toHaveLength(0);
    expect(subjectsOf(course.id)).toHaveLength(0);
  });

  it('没有描述不能提取', () => {
    expect(() => domainRepository.create('Course', { name: `空-${suffix()}`, description: '' }, user)).toThrow();
  });
});
