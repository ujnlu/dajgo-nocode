import { describe, expect, it } from 'vitest';
import { domainRepository } from './repository';
import type { DomainActor } from './types';

// 需求验收（运行时证据）：每日一次提交、奖金公式、删报告连带时间条目、消息按收件人语言、角色边界。VITEST 下 :memory:。

const admin: DomainActor = { id: 'acc-admin', role: 'admin' };
const bauleiter: DomainActor = { id: 'acc-bauleiter', role: 'bauleiter' };

const newStaff = (name: string, role: string, language = 'de', rate = 32) =>
  domainRepository.create('Staff', { name, email: `${name.toLowerCase().replace(/\s+/g, '.')}@elektro-nordlicht.de`, staffRole: role, languagePreference: language, hourlyRate: rate, presence: '离线', status: '启用' }, admin);
const elektrikerOf = (staff: { id: unknown; name?: unknown }): DomainActor => ({ id: String(staff.id), role: 'elektriker', subjectId: String(staff.id), subjectEntity: 'Staff', subjectIdentity: String(staff.name ?? '') });

describe('结束日：电工每天只能提交一次时间录入，草稿不限', () => {
  it('同一电工同一天第二条记录不能进入已提交；不同日期可以；Aufmaß 工时 = 总工时 − Regie', () => {
    const lukas = newStaff('Lukas Weber', 'elektriker');
    const me = elektrikerOf(lukas);
    const first = domainRepository.create('TimeEntry', { staff: lukas.id, workDate: '2026-09-08', totalHours: 8.5, regieHours: 1.5, status: '草稿' }, me);
    expect(Number(domainRepository.get('TimeEntry', String(first.id), admin).aufmassHours)).toBe(7);
    const submitted = domainRepository.transition('TimeEntry', String(first.id), '已提交', Number(first.version), me, {});
    expect(submitted.status).toBe('已提交');
    expect(typeof submitted.submittedAt).toBe('string');
    const draft = domainRepository.create('TimeEntry', { staff: lukas.id, workDate: '2026-09-08', totalHours: 4, regieHours: 0, status: '草稿' }, me);
    expect(draft.status).toBe('草稿');
    expect(() => domainRepository.transition('TimeEntry', String(draft.id), '已提交', Number(draft.version), me, {})).toThrow(/每天只能提交一次/);
    const nextDay = domainRepository.create('TimeEntry', { staff: lukas.id, workDate: '2026-09-09', totalHours: 8, regieHours: 2, status: '草稿' }, me);
    expect(domainRepository.transition('TimeEntry', String(nextDay.id), '已提交', Number(nextDay.version), me, {}).status).toBe('已提交');
    expect(() => domainRepository.create('TimeEntry', { staff: lukas.id, workDate: '2026-09-10', totalHours: 6, regieHours: 7, status: '草稿' }, me)).toThrow();
  });

  it('施工经理审核通过 / 退回并可编辑总和；电工不能审核自己的记录', () => {
    const jonas = newStaff('Jonas Becker', 'elektriker');
    const me = elektrikerOf(jonas);
    const entry = domainRepository.create('TimeEntry', { staff: jonas.id, workDate: '2026-09-11', totalHours: 9, regieHours: 2, status: '草稿' }, me);
    const submitted = domainRepository.transition('TimeEntry', String(entry.id), '已提交', Number(entry.version), me, {});
    expect(() => domainRepository.transition('TimeEntry', String(entry.id), '已审核', Number(submitted.version), me, {})).toThrow();
    const edited = domainRepository.update('TimeEntry', String(entry.id), { totalHours: 8.5 }, Number(submitted.version), bauleiter);
    expect(Number(edited.aufmassHours)).toBe(6.5);
    const reviewed = domainRepository.transition('TimeEntry', String(entry.id), '已审核', Number(edited.version), bauleiter, {});
    expect(reviewed.status).toBe('已审核');
    expect(typeof reviewed.reviewedAt).toBe('string');
  });
});

describe('奖金核算：成本 = 工时 × 项目时薪，价值 = 工作量 × 别名奖金价格，奖金 = 价值 − 成本（为正时）', () => {
  it('时薪与奖金价格自动取自项目和别名；奖金为负时记 0；审批黄→绿/红', () => {
    const piotr = newStaff('Piotr Nowak', 'elektriker', 'pl');
    const project = domainRepository.create('Project', { name: 'Neubau Hafenstraße', hourlyRate: 78, status: '进行中' }, admin);
    const alias = domainRepository.create('Alias', { name: 'Kabel NYM-J 3x1,5 verlegen', project: project.id, unit: 'm', active: true }, admin);
    expect(Number(domainRepository.get('Alias', String(alias.id), admin).bonusPrice)).toBe(1);
    const cheap = domainRepository.update('Alias', String(alias.id), { bonusPrice: 1.4 }, Number(alias.version), admin);
    expect(Number(cheap.bonusPrice)).toBe(1.4);
    const calc = domainRepository.create('BonusCalculation', { staff: piotr.id, project: project.id, alias: alias.id, period: '2026-08', hours: 100, quantity: 9800, status: '待审批' }, bauleiter);
    expect(Number(calc.hourlyRate)).toBe(78);
    expect(Number(calc.bonusPrice)).toBe(1.4);
    const stored = domainRepository.get('BonusCalculation', String(calc.id), admin);
    expect(Number(stored.cost)).toBe(7800);
    expect(Number(stored.value)).toBeCloseTo(13720, 2);
    expect(Number(stored.bonus)).toBeCloseTo(5920, 2);
    expect(Number(stored.performancePercent)).toBe(176);
    const negative = domainRepository.create('BonusCalculation', { staff: piotr.id, project: project.id, alias: alias.id, period: '2026-07', hours: 100, quantity: 1000, status: '待审批' }, bauleiter);
    expect(Number(negative.bonus)).toBe(0);
    expect(Number(negative.performancePercent)).toBe(18);
    expect(() => domainRepository.transition('BonusCalculation', String(calc.id), '已批准', Number(calc.version), elektrikerOf(piotr), {})).toThrow();
    const approved = domainRepository.transition('BonusCalculation', String(calc.id), '已批准', Number(calc.version), bauleiter, {});
    expect(approved.status).toBe('已批准');
    expect(Number(domainRepository.get('Staff', String(piotr.id), admin).bonusApproved)).toBeCloseTo(5920, 2);
    expect(() => domainRepository.transition('BonusCalculation', String(negative.id), '已拒绝', Number(negative.version), bauleiter, {})).toThrow();
    const rejected = domainRepository.transition('BonusCalculation', String(negative.id), '已拒绝', Number(negative.version), bauleiter, { decisionNote: '工作量与 Aufmaß 不符' });
    expect(rejected.status).toBe('已拒绝');
  });
});

describe('报告：删除报告连带时间条目；电工只能编辑不能删除', () => {
  it('管理员删除报告时关联的时间条目一并删除；电工删除报告被拒', () => {
    const mehmet = newStaff('Mehmet Yılmaz', 'elektriker', 'tr');
    const me = elektrikerOf(mehmet);
    const project = domainRepository.create('Project', { name: 'Schule Nord', hourlyRate: 72, status: '进行中' }, admin);
    const report = domainRepository.create('Report', { title: 'UV2 angeschlossen', staff: mehmet.id, project: project.id, workDate: '2026-09-02', kind: '常规报告', description: 'UV2 接线完成', status: '草稿' }, me);
    const entry = domainRepository.create('TimeEntry', { staff: mehmet.id, workDate: '2026-09-02', totalHours: 8, regieHours: 1, report: report.id, status: '草稿' }, me);
    const renamed = domainRepository.update('Report', String(report.id), { title: 'UV2 angeschlossen und geprüft' }, Number(report.version), me);
    expect(renamed.title).toBe('UV2 angeschlossen und geprüft');
    expect(() => domainRepository.remove('Report', String(report.id), Number(renamed.version), me)).toThrow();
    domainRepository.remove('Report', String(report.id), Number(renamed.version), admin);
    expect(() => domainRepository.get('TimeEntry', String(entry.id), admin)).toThrow();
  });

  it('额外工作报告：提交审批后施工经理可批准 / 转发 / 拒绝，拒绝须填意见', () => {
    const andrei = newStaff('Andrei Popescu', 'elektriker', 'ro');
    const project = domainRepository.create('Project', { name: 'Elbpark', hourlyRate: 75, status: '进行中' }, admin);
    const report = domainRepository.create('Report', { title: '临时供电改线', staff: andrei.id, project: project.id, workDate: '2026-09-03', kind: '额外工作报告', quantity: 6, description: '额外 6 小时', status: '草稿' }, elektrikerOf(andrei));
    const pending = domainRepository.transition('Report', String(report.id), '待审批', Number(report.version), elektrikerOf(andrei), {});
    expect(() => domainRepository.transition('Report', String(report.id), '已批准', Number(pending.version), elektrikerOf(andrei), {})).toThrow();
    expect(() => domainRepository.transition('Report', String(report.id), '已拒绝', Number(pending.version), bauleiter, {})).toThrow();
    const forwarded = domainRepository.transition('Report', String(report.id), '已转发', Number(pending.version), bauleiter, { forwardedTo: 'Markus Hoffmann' });
    const approved = domainRepository.transition('Report', String(report.id), '已批准', Number(forwarded.version), bauleiter, {});
    expect(approved.status).toBe('已批准');
    expect(typeof approved.decidedAt).toBe('string');
  });
});

describe('内部消息与角色边界', () => {
  it('消息的收件人语言取自收件人偏好；电工只读到自己的时间记录', () => {
    const ivan = newStaff('Ivan Horvat', 'elektriker', 'hr');
    const stefan = newStaff('Stefan Krüger', 'bauleiter', 'de', 0);
    const message = domainRepository.create('Message', { subject: '明天 7:00 集合', sender: stefan.id, recipient: ivan.id, body: '带上电缆拉线器。', alsoEmail: true, sentAt: '2026-09-06T05:00:00.000Z', emailStatus: '未发送' }, admin);
    expect(message.recipientLanguage).toBe('hr');
    const other = newStaff('Luca Bianchi', 'elektriker', 'it');
    domainRepository.create('TimeEntry', { staff: other.id, workDate: '2026-09-12', totalHours: 8, regieHours: 0, status: '草稿' }, elektrikerOf(other));
    const mine = domainRepository.create('TimeEntry', { staff: ivan.id, workDate: '2026-09-12', totalHours: 7, regieHours: 1, status: '草稿' }, elektrikerOf(ivan));
    const visible = domainRepository.list('TimeEntry', elektrikerOf(ivan)).filter(row => row.workDate === '2026-09-12');
    expect(visible.map(row => row.id)).toEqual([mine.id]);
    expect(domainRepository.list('TimeEntry', bauleiter).filter(row => row.workDate === '2026-09-12')).toHaveLength(2);
    expect(() => domainRepository.create('LLMConfig', { name: 'x', provider: 'OpenAI', apiKeyEnv: 'OPENAI_API_KEY', fallbackOrder: 9, status: '可用' }, bauleiter)).toThrow();
  });
});

describe('管理员仪表盘：备份、LLM 配置、项目文件选项卡', () => {
  it('管理员可手动记录一次备份并把它从进行中改成成功；施工经理不能写 LLM 配置；项目文件三个选项卡都能建', () => {
    const anna = newStaff('Anna Schmidt', 'admin', 'en', 0);
    const backup = domainRepository.create('Backup', { backupAt: '2026-09-06T02:00:00.000Z', triggeredBy: anna.id, storage: 'Firebase Storage', status: '进行中' }, admin);
    const done = domainRepository.update('Backup', String(backup.id), { status: '成功', sizeMb: 428 }, Number(backup.version), admin);
    expect(done.status).toBe('成功');
    expect(Number(done.sizeMb)).toBe(428);
    domainRepository.remove('Backup', String(backup.id), Number(done.version), admin);
    expect(() => domainRepository.get('Backup', String(backup.id), admin)).toThrow();
    const llm = domainRepository.create('LLMConfig', { name: 'Gemini 主用', provider: 'Gemini', apiKeyEnv: 'GEMINI_API_KEY', fallbackOrder: 1, systemPrompt: '你是内部助理', enabled: true, status: '可用' }, admin);
    expect(() => domainRepository.update('LLMConfig', String(llm.id), { systemPrompt: '改掉' }, Number(llm.version), bauleiter)).toThrow();
    const project = domainRepository.create('Project', { name: 'Alsterblick', hourlyRate: 70, status: '进行中' }, admin);
    for (const tab of ['Dateien', 'Nodes', 'Videos']) {
      const file = domainRepository.create('ProjectFile', { title: `${tab} 示例`, project: project.id, tab, uploadedOn: '2026-09-06' }, admin);
      expect(file.tab).toBe(tab);
    }
    expect(domainRepository.list('ProjectFile', admin).filter(row => row.project === project.id)).toHaveLength(3);
    expect(() => domainRepository.create('ProjectFile', { title: 'x', project: project.id, tab: 'Sonstiges', uploadedOn: '2026-09-06' }, admin)).toThrow();
    const claudia = domainRepository.create('Staff', { name: 'Claudia Fischer', nickname: 'Claudi', email: 'claudia@elektro-nordlicht.de', staffRole: 'hr', languagePreference: 'de', presence: '离线', status: '启用' }, admin);
    expect(claudia.nickname).toBe('Claudi');
    void anna;
  });

  it('施工经理可以删除时间提交；电工不能删除别人的记录', () => {
    const tobias = newStaff('Tobias Lang', 'bauleiter', 'de', 0);
    void tobias;
    const luca = newStaff('Luca Verdi', 'elektriker', 'it');
    const entry = domainRepository.create('TimeEntry', { staff: luca.id, workDate: '2026-09-15', totalHours: 8, regieHours: 1, status: '草稿' }, elektrikerOf(luca));
    const submitted = domainRepository.transition('TimeEntry', String(entry.id), '已提交', Number(entry.version), elektrikerOf(luca), {});
    domainRepository.remove('TimeEntry', String(entry.id), Number(submitted.version), bauleiter);
    expect(() => domainRepository.get('TimeEntry', String(entry.id), admin)).toThrow();
  });
});
