import fs from 'node:fs';
const D = process.argv[2]; const load = f => JSON.parse(fs.readFileSync(f, 'utf8')); const save = (f, o) => fs.writeFileSync(f, JSON.stringify(o, null, 1));
const ed = (e, fn) => { const o = load(`${D}/${e}.json`); o.records.forEach((r, i) => fn(r, i, o)); save(`${D}/${e}.json`, o); };
const iso = (d, h, m = 0) => new Date(Date.UTC(2026, 8, d, h, m, 0)).toISOString();

const GSM = '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
const EXT = '^{}\\[~]|€';
const metrics = (content) => { const chars = [...content]; const unicode = chars.some(c => !GSM.includes(c) && !EXT.includes(c)); const n = unicode ? chars.length : chars.reduce((s, c) => s + (EXT.includes(c) ? 2 : 1), 0); const single = unicode ? 70 : 160, multi = unicode ? 67 : 153; const seg = n === 0 ? 0 : n <= single ? 1 : Math.ceil(n / multi); return { n, seg }; };

const customers = [
  ['张伟', '905426772513', '玫瑰通讯', 500, 120, '已激活', 'zhangwei@rosesms.test', '2026-05-12'],
  ['李娜', '905321112233', '星辰电商', 300, 300, '已激活', 'lina@rosesms.test', '2026-06-03'],
  ['王强', '905339876543', '安达物流', 200, 15, '已激活', 'wangqiang@rosesms.test', '2026-06-20'],
  ['刘洋', '905551234567', '蓝海教育', 1000, 640, '已激活', 'liuyang@rosesms.test', '2026-07-01'],
  ['陈静', '905052223344', '悦读书店', 150, 0, '已停用', 'chenjing@rosesms.test', '2026-07-15'],
  ['杨帆', '905419988776', '海风旅行社', 400, 210, '已激活', 'yangfan@rosesms.test', '2026-07-28'],
  ['赵敏', '905366655443', '云顶健身', 250, 90, '已激活', 'zhaomin@rosesms.test', '2026-08-04'],
  ['周杰', '905447788990', '金桥地产', 800, 800, '已激活', 'zhoujie@rosesms.test', '2026-08-11'],
  ['吴磊', '905301122334', '快马配送', 100, 3, '已激活', 'wulei@rosesms.test', '2026-08-19'],
  ['孙丽', '905535566778', '春晖诊所', 300, 45, '已停用', 'sunli@rosesms.test', '2026-08-25'],
];
ed('Customer', (r, i) => { const c = customers[i]; r.name = c[0]; r.phone = c[1]; r.company = c[2]; r.creditLimit = c[3]; r.balance = c[4]; r.status = c[5]; r.loginEmail = c[6]; r.createdOn = c[7]; });

// 短信 i → 发送用户 i%10（位置配对）。内容真实、计费按 GSM/Unicode 规则算出。
const messages = [
  ['905426772513', 'RoseSMS test: your verification code is 482913. Valid for 10 minutes.', '已发送', 1, 'rs-9f2a1c'],
  ['905321112233', 'Merhaba! Siparisiniz kargoya verildi. Takip no: TR123456789. Tesekkurler.', '已发送', 2, 'rs-1b7e40'],
  ['905339876543', '您的包裹已到达安达物流伊斯坦布尔转运中心，预计明日派送，请保持电话畅通。', '待确认', 3, ''],
  ['905551234567', 'Blue Sea Education: your class on Saturday 10:00 is confirmed. Reply STOP to unsubscribe. Bring your student card and the workbook, please arrive 10 minutes early for check-in.', '已发送', 4, 'rs-77c0d9'],
  ['905052223344', 'Yuedu Bookstore: new arrivals this week — 20% off all novels until Sunday.', '发送失败', 5, 'rs-err-503'],
  ['905419988776', '海风旅行社提醒：您预订的卡帕多奇亚热气球行程于 9 月 12 日 05:30 集合，请准时到达酒店大堂。', '已发送', 6, 'rs-a03b11'],
  ['905366655443', 'Cloud Peak Gym: your membership renews on 15/09. Reply YES to confirm.', '已发送', 7, 'rs-5d9e22'],
  ['905447788990', 'Golden Bridge Realty: viewing appointment tomorrow 14:00 at Levent Tower, 12th floor. Please bring ID and proof of income if you wish to reserve. Parking is available on level B2. Contact 0544 778 8990 for changes.', '待确认', 8, ''],
  ['905301122334', '快马配送：骑手已取件，预计 30 分钟内送达。', '余额不足', 9, ''],
  ['905535566778', 'Chunhui Clinic: appointment reminder 09/10 09:30. Please confirm.', '已发送', 10, 'rs-c4f871'],
  ['905426772513', '玫瑰通讯：本月账单 320 信用已生成，可在用户面板查看明细。', '已发送', 11, 'rs-ee12b0'],
  ['905321112233', 'Star Commerce flash sale starts now! Use code STAR10 for 10% off. Offer valid today only, limited stock, free shipping over 500 TL, returns within 14 days as usual.', '余额不足', 12, ''],
];
ed('SmsMessage', (r, i) => { const m = messages[i]; const { n, seg } = metrics(m[1]);
  r.recipient = m[0]; r.content = m[1]; r.charCount = n; r.segments = seg; r.creditCost = seg; r.status = m[2];
  r.confirmed = m[2] === '已发送' || m[2] === '发送失败' ? true : seg < 2;
  if (m[2] === '已发送') r.sentAt = iso(1 + (i % 6), 9 + (i % 8), (i * 11) % 60); else delete r.sentAt;
  if (m[4]) r.providerRef = m[4]; else delete r.providerRef;
  r.deliveryNote = m[2] === '已发送' ? `已通过 HTTP SMS API 提交；${n} 字 · ${seg} 段 · 扣除 ${seg} 信用` : m[2] === '发送失败' ? 'API 返回 503，等待重发' : m[2] === '余额不足' ? `余额不足以扣除 ${seg} 信用，等待充值` : seg >= 2 ? `⚠ 本条短信共 ${n} 字，将拆成 ${seg} 段，扣除 ${seg} 信用；请确认后再发送。` : `${n} 字 · 1 段 · 扣除 1 信用`; });

// 流水 i → 用户 i%10、关联短信 i（位置配对）；充值/额度调整不关联短信。
const tx = [
  ['充值', 100, 120, '管理员充值'], ['扣除', 1, 299, '短信 SMS-20260906-0002'], ['充值', 15, 15, '管理员充值'], ['扣除', 2, 640, '短信 SMS-20260906-0004'],
  ['额度调整', 150, 0, '额度调整为 150'], ['扣除', 1, 210, '短信 SMS-20260906-0006'], ['扣除', 1, 90, '短信 SMS-20260906-0007'], ['充值', 300, 800, '管理员充值'],
  ['充值', 3, 3, '管理员充值'], ['扣除', 1, 45, '短信 SMS-20260906-0010'], ['扣除', 2, 120, '短信 SMS-20260906-0011'], ['充值', 200, 300, '管理员充值'],
];
ed('CreditTransaction', (r, i) => { const t = tx[i]; r.kind = t[0]; r.amount = t[1]; r.balanceAfter = t[2]; r.note = t[3]; r.occurredAt = iso(1 + (i % 6), 8 + (i % 9), (i * 7) % 60); if (t[0] !== '扣除') delete r.message; });
console.log('rosesms seeds merged');
