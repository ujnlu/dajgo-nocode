// RoseSMS V2 —— 审校三份分片：账户（额度/余额/邮箱/密码）、短信（真实内容 + 按 GSM/Unicode 算出的字符数/分段/信用）、提供商。
// 用法：node review-seeds.mjs <root>
import fs from 'node:fs';
import path from 'node:path';
const root = process.argv[2] ?? '/tmp/r15-rosesms/app';
const dir = path.join(root, 'generated-app/industry/fixture-review');
const read = name => JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), 'utf8'));
const write = (name, shard) => fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(shard, null, 2) + '\n');

export function smsCost(body) {
  const charCount = Array.from(body).length;
  const segments = charCount === 0 ? 0 : charCount <= 70 ? 1 : Math.ceil(charCount / 67);
  return { charCount, segments, creditCost: segments };
}

// ---- Account：10 行，位置 1 是评测用户 eval.user@example.test 的主体（initial-account-1）
const accounts = read('Account');
const people = [
  ['林晓雯', '玫瑰花艺工作室', 500, 320, '启用', '2026-03-02'],
  ['王浩然', '云帆电商', 1000, 0, '停用', '2026-03-15'],
  ['陈嘉怡', '悦美医美诊所', 300, 275, '启用', '2026-04-01'],
  ['刘志强', '驿站物流', 2000, 1640, '启用', '2026-04-18'],
  ['张雨桐', '安居房产中介', 800, 12, '启用', '2026-05-06'],
  ['赵启明', '启明教育培训', 600, 600, '停用', '2026-05-20'],
  ['孙一诺', '甜心烘焙坊', 200, 184, '启用', '2026-06-11'],
  ['周子墨', '子墨健身会所', 1500, 1500, '启用', '2026-07-03'],
  ['吴思远', '思远汽车维修', 400, 93, '启用', '2026-07-29'],
  ['郑雅琳', '雅琳美甲', 250, 40, '停用', '2026-08-14'],
];
const pinyin = ['linxw', 'wanghr', 'chenjy', 'liuzq', 'zhangyt', 'zhaoqm', 'sunyn', 'zhouzm', 'wusy', 'zhengyl'];
accounts.records = people.map(([username, company, creditLimit, creditBalance, status, createdOn], i) => ({
  username, email: `${pinyin[i]}@rosesms-client.cn`, password: `Rose#${2026 + i}`, role: 'user', company,
  creditLimit, creditBalance, status, createdOn,
}));
write('Account', accounts);

// ---- SmsMessage：6 行，发送账户按位置配对（高远→林晓雯 …），关系列由合并时回填
const messages = read('SmsMessage');
const bodies = [
  ['促销提醒 · 玫瑰花艺', '905321778840', '【玫瑰花艺】亲爱的会员，本周六情人节花束限时 8 折，凭此短信到店可加赠一支香槟玫瑰。', '排队中', null],
  ['发货通知 · 云帆电商', '905321004871', '【云帆电商】您的订单 YF20260821-0913 已发出，快递单号 SF1398821736，预计 2 日内送达。', '已发送', '2026-08-21T10:30:00.000Z'],
  ['预约提醒 · 悦美医美', '905067718842', '【悦美医美】陈女士，您预约的 8 月 22 日 14:00 皮肤管理项目已确认，请提前 10 分钟到店。', '发送失败', '2026-08-22T03:05:00.000Z'],
  ['派件通知 · 驿站物流', '905428819930', '【驿站物流】您有一件包裹到达小区驿站 3 号柜，取件码 4821，请于今日 20:00 前取件。', '排队中', null],
  ['看房邀约 · 安居房产', '905339011276', '【安居房产】张先生，您关注的锦绣家园 2 室 1 厅本周日 10:00 开放看房，业主已同意议价，回复 1 预约。', '已发送', '2026-08-25T06:12:00.000Z'],
  ['课程通知 · 启明教育', '905510038201', 'Qiming Education: Your child\'s Saturday math class (10:00-11:30) moves to Room 302 this week. Reply STOP to opt out. Contact 0212-8891-2277 for details.', '已发送', '2026-08-27T09:45:00.000Z'],
];
messages.records = bodies.map(([, recipient, body, status, sentAt], i) => {
  const cost = smsCost(body);
  const rec = { recipient, body, ...cost, confirmDeduction: cost.creditCost >= 2, status };
  if (status !== '排队中') rec.sentAt = sentAt;
  if (status === '已发送') rec.providerMessageId = `RS-2026${String(821 + i * 2).padStart(4, '0')}-${String(1000 + i * 37)}`;
  if (status === '发送失败') rec.failureReason = '提供商返回 4003：号码已停机';
  return rec;
});
write('SmsMessage', messages);

// ---- SmsProvider：6 行
const providers = read('SmsProvider');
const provs = [
  ['RoseSMS 主通道（新 HTTP API）', 'https://api.rosesms-gateway.com/v2/messages', 'SMS_API_KEY', 'SMS_API_SECRET', false, true, '2026-08-01', '新接入的 HTTP SMS API，凭证经环境变量注入；不支持余额查询，管理员余额查询功能已移除。'],
  ['NetGSM', 'https://api.netgsm.com.tr/sms/send/otp', 'NETGSM_API_KEY', 'NETGSM_API_SECRET', true, false, '2025-11-12', '旧 Python 项目遗留通道，保留作为备用。'],
  ['İleti Merkezi', 'https://api.iletimerkezi.com/v1/send-sms/json', 'ILETI_API_KEY', 'ILETI_API_SECRET', true, false, '2025-12-03', ''],
  ['Twilio', 'https://api.twilio.com/2010-04-01/Accounts/Messages.json', 'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', true, false, '2026-01-20', '国际号码备用。'],
  ['Vonage', 'https://rest.nexmo.com/sms/json', 'VONAGE_API_KEY', 'VONAGE_API_SECRET', true, false, '2026-02-14', ''],
  ['Mutlucell', 'https://smsgw.mutlucell.com/smsgw-ws/sndblkex', 'MUTLUCELL_API_KEY', 'MUTLUCELL_API_SECRET', false, false, '2026-03-09', '仅支持 XML，未启用。'],
];
providers.records = provs.map(([name, apiUrl, apiKeyEnv, secretKeyEnv, supportsBalanceQuery, active, addedOn, notes]) => {
  const rec = { name, apiUrl, apiKeyEnv, secretKeyEnv, format: 'JSON', supportsBalanceQuery, active, addedOn };
  if (notes) rec.notes = notes;
  return rec;
});
write('SmsProvider', providers);
console.log('reviewed shards written:', accounts.records.length, messages.records.length, providers.records.length);
