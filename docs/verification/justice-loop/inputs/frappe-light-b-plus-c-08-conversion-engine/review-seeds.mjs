// Conversion Engine —— 审校四份分片：变体（4 个 v 参数 + 2 个派生版）、州特定内容（12 州）、线索（8 条，四种状态）、漏斗事件（12 条）。
// 关系列（variant / state）由合并时按位置回填：事件 i → 变体 (i % 6)+1；线索 i → 变体 (i % 6)+1、州 i+1。
// 用法：node review-seeds.mjs <root>
import fs from 'node:fs';
import path from 'node:path';
const root = process.argv[2] ?? '/tmp/r15-conversion/app';
const dir = path.join(root, 'generated-app/industry/fixture-review');
const read = name => JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), 'utf8'));
const write = (name, shard) => fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(shard, null, 2) + '\n');

const CTA = 'Check My Eligibility';

// ---- LandingVariant：6 行，标识是 title
const variants = read('LandingVariant');
variants.records = [
  ['Enrollment（默认，无 v 参数）', 'enrollment', 'Final Expense Coverage Made Simple', '60 秒完成资格核验，持牌顾问 24 小时内回电。', true, true, '2026-05-06'],
  ['Gap（v=gap）', 'gap', 'Is There a Gap in Your Final Expense Coverage?', '先看看你现有保障还差多少，再决定要不要补齐。', false, true, '2026-06-02'],
  ['Plain Form（v=plain）', 'plain', 'Final Expense Coverage — Quick Form', '一页表单，不分步，适合桌面端广告流量。', false, true, '2026-06-18'],
  ['Typeform（v=typeform）', 'typeform', 'Let\'s Check Your Eligibility, One Question at a Time', '一屏一问的对话式表单，邮编填完自动进入下一步。', false, true, '2026-07-09'],
  ['Enrollment · 州特定版（state=XX）', 'enrollment', 'Final Expense Coverage in {州名}', '标题与咨询电话按 UTM state 参数替换为对应州内容。', false, true, '2026-07-30'],
  ['Gap · 移动端优化', 'gap', 'Cover the Gap Before It Costs Your Family', '合并姓名步骤、月/日/年下拉、更醒目的下一步按钮。', false, false, '2026-08-20'],
].map(([title, key, headline, subheadline, isDefault, active, launchedOn]) => ({ title, key, headline, subheadline, ctaText: CTA, isDefault, active, launchedOn }));
write('LandingVariant', variants);

// ---- StateContent：12 行（不含 NY）
const states = read('StateContent');
const STATES = [
  ['TX', 'Texas', '+12145550142'], ['FL', 'Florida', '+13055550188'], ['CA', 'California', '+12135550127'], ['GA', 'Georgia', '+14045550163'],
  ['OH', 'Ohio', '+16145550119'], ['PA', 'Pennsylvania', '+12155550174'], ['NC', 'North Carolina', '+17045550136'], ['MI', 'Michigan', '+13135550151'],
  ['AZ', 'Arizona', '+16025550198'], ['TN', 'Tennessee', '+16155550107'], ['IL', 'Illinois', '+13125550145'], ['DC', 'District of Columbia', '+12025550170'],
];
states.records = STATES.map(([stateCode, stateName, phone], i) => ({
  stateCode, stateName, headline: `Final Expense Coverage in ${stateName}`, phone, active: true,
  addedOn: `2026-0${3 + Math.floor(i / 4)}-${String(2 + (i % 4) * 7).padStart(2, '0')}`,
  ...(i === 0 ? { notes: 'UTM 参数 state=TX 命中本行：主标题显示 “in Texas”，呼叫按钮拨本州电话。' } : {}),
}));
write('StateContent', states);

// ---- Lead：8 行，四种状态都要出现；变体/州按位置配对
const leads = read('Lead');
const LEADS = [
  ['Mary Johnson', '75201', '1958-03-14', '+12145550101', 'Robert Johnson', '配偶', 'bluebird58', 'facebook', 'FE-Q3-TX', 'Adset A · Seniors 60+', '新线索', null, '2026-09-01'],
  ['James Williams', '33101', '1955-11-02', '+13055550102', 'Linda Williams', '子女', 'oakstreet', 'google', 'FE-Q3-FL', 'Adset B · Retirees', '已联系', null, '2026-09-01'],
  ['Patricia Brown', '90012', '1961-07-21', '+12135550103', 'Michael Brown', '配偶', 'sunset61', 'facebook', 'FE-Q3-CA', 'Adset A · Seniors 60+', '已预约回电', '2026-09-08T15:00:00.000Z', '2026-09-02'],
  ['Robert Davis', '30303', '1952-01-09', '+14045550104', 'Jennifer Davis', '子女', 'peachtree', 'facebook', 'FE-Q3-GA', 'Adset C · Gap Coverage', '已关闭', null, '2026-09-02'],
  ['Linda Miller', '43215', '1959-05-30', '+16145550105', 'David Miller', '兄弟姐妹', 'buckeye59', 'google', 'FE-Q3-OH', 'Adset B · Retirees', '新线索', null, '2026-09-03'],
  ['William Wilson', '19103', '1950-09-17', '+12155550106', 'Susan Wilson', '配偶', 'libertybell', 'facebook', 'FE-Q3-PA', 'Adset C · Gap Coverage', '已联系', null, '2026-09-04'],
  ['Barbara Moore', '28202', '1963-12-05', '+17045550107', 'Thomas Moore', '父母', 'tarheel63', 'google', 'FE-Q3-NC', 'Adset A · Seniors 60+', '已预约回电', '2026-09-09T18:30:00.000Z', '2026-09-04'],
  ['Richard Taylor', '48226', '1956-04-23', '+13135550108', 'Karen Taylor', '其他', 'motorcity', 'facebook', 'FE-Q3-MI', 'Adset B · Retirees', '新线索', null, '2026-09-05'],
];
leads.records = LEADS.map(([fullName, zip, birthDate, phone, beneficiaryName, beneficiaryRelation, securityKeyword, utmSource, utmCampaign, utmAdset, status, callbackAt, submittedOn]) => {
  const rec = { fullName, zip, birthDate, phone, beneficiaryName, beneficiaryRelation, securityKeyword, utmSource, utmCampaign, utmAdset, status, submittedOn };
  if (callbackAt) rec.callbackAt = callbackAt;
  return rec;
});
write('Lead', leads);

// ---- FunnelEvent：12 行；事件 i 归到变体 (i % 6)+1
const events = read('FunnelEvent');
const STEPS = ['landing_view', 'landing_view', 'landing_view', 'zip_entered', 'landing_view', 'name_entered', 'submitted', 'zip_entered', 'beneficiary_entered', 'keyword_entered', 'cta_call', 'submitted'];
const ADSETS = ['Adset A · Seniors 60+', 'Adset B · Retirees', 'Adset C · Gap Coverage'];
const CAMPAIGNS = ['FE-Q3-TX', 'FE-Q3-FL', 'FE-Q3-CA', 'FE-Q3-GA', 'FE-Q3-OH', 'FE-Q3-PA'];
events.records = STEPS.map((step, i) => ({
  sessionId: `s-${(0x7f3a + i * 977).toString(16)}`, step,
  utmCampaign: CAMPAIGNS[i % 6], utmAdset: ADSETS[i % 3],
  occurredAt: `2026-09-0${1 + Math.floor(i / 3)}T${String(9 + (i % 3) * 3).padStart(2, '0')}:${String(5 + i * 4).padStart(2, '0')}:00.000Z`,
}));
write('FunnelEvent', events);
console.log('reviewed shards written:', variants.records.length, states.records.length, leads.records.length, events.records.length);
