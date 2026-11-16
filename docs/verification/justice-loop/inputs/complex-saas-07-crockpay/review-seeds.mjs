// Crockpay —— 审校八份分片。关系列按位置回填：付款人 i → 经销商 i；来源 i → 付款人 i%6；请求 i → 经销商 i、付款人 i%6；
// 支付 i → 请求 PR-000(i+1)、付款人 i%6、经销商 i、来源 i；通知 i → 经销商 i、付款人 i%6。
// 用法：node review-seeds.mjs <root>
import fs from 'node:fs';
import path from 'node:path';
const root = process.argv[2] ?? '/tmp/r15-crockpay/app';
const dir = path.join(root, 'generated-app/industry/fixture-review');
const read = name => JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), 'utf8'));
const write = (name, shard) => fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(shard, null, 2) + '\n');
const plusDays = (from, days) => { const d = new Date(`${from}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };

// ---- Dealer 12（1 号是 eval.role2 的主体）
const dealers = read('Dealer');
const DEALERS = [
  ['Rossi Auto Concessionaria', 'Rossi Auto', '#2b4c9b', 'amministrazione@rossiauto.it', '+390612345601', 5, '启用', '2025-11-03'],
  ['Bianchi Moto Srl', 'Bianchi Moto', '#c0392b', 'conti@bianchimoto.it', '+390212345602', 4.5, '启用', '2025-11-18'],
  ['Autocentro Verdi', 'Verdi', '#1e8449', 'crediti@autocentroverdi.it', '+390512345603', 6, '启用', '2025-12-02'],
  ['Elettrodomestici Ferri', 'Ferri Casa', '#7d3c98', 'recupero@ferricasa.it', '+390812345604', 5, '启用', '2025-12-15'],
  ['Palestra Fit&Go', 'Fit&Go', '#d68910', 'abbonamenti@fitandgo.it', '+390112345605', 3.5, '启用', '2026-01-09'],
  ['Studio Dentistico Sorriso', 'Sorriso', '#117a8b', 'pagamenti@sorriso.it', '+390412345606', 4, '启用', '2026-01-27'],
  ['Arredamenti Lombardi', 'Lombardi', '#6c3483', 'crediti@lombardiarredo.it', '+390312345607', 5.5, '停用', '2026-02-10'],
  ['Telefonia Neri Store', 'Neri Store', '#1f618d', 'ufficio@neristore.it', '+390712345608', 4, '启用', '2026-02-24'],
  ['Ottica Marino', 'Marino', '#a04000', 'contabilita@otticamarino.it', '+390912345609', 3, '启用', '2026-03-12'],
  ['Scuola Lingue Europa', 'Lingue Europa', '#196f3d', 'rette@lingueeuropa.it', '+391012345610', 4.5, '启用', '2026-03-30'],
  ['Idraulica Conti', 'Conti', '#2e4053', 'fatture@idraulicaconti.it', '+391112345611', 6, '停用', '2026-04-14'],
  ['Pagatu.it Demo Dealer', 'pagatu.it', '#0e6655', 'demo@pagatu.it', '+391212345612', 5, '启用', '2026-05-02'],
];
dealers.records = DEALERS.map(([name, brand, brandColor, contactEmail, contactPhone, feeRate, status, joinedOn], i) => ({
  name, brand, brandColor, contactEmail, password: `Deal#${2031 + i}`, contactPhone, role: 'dealer', feeRate, status, joinedOn,
}));
write('Dealer', dealers);

// ---- Payer 6（1 号是 eval.role1 的主体；付款人 i → 经销商 i）
const payers = read('Payer');
const PAYERS = [
  ['Marco', 'Rossi', 'Rossi Impianti Srl', 'IT01234567890', 'marco.rossi@rossiimpianti.it', '+393401234501', '活跃', null, null, '2026-02-03'],
  ['Giulia', 'Bianchi', null, 'IT02345678901', 'giulia.bianchi@gmail.com', '+393401234502', '活跃', null, null, '2026-02-20'],
  ['Luca', 'Verdi', 'Verdi Logistica Sas', 'IT03456789012', 'luca.verdi@verdilogistica.it', '+393401234503', '关闭申请中', '延迟 2 个月', '2026-11-06', '2026-03-05'],
  ['Sara', 'Ferrari', null, 'IT04567890123', 'sara.ferrari@outlook.it', '+393401234504', '活跃', null, null, '2026-03-22'],
  ['Andrea', 'Russo', 'Russo & Figli Snc', 'IT05678901234', 'andrea.russo@russoefigli.it', '+393401234505', '已关闭', '即时关闭', '2026-08-20', '2026-04-11'],
  ['Elena', 'Conti', null, 'IT06789012345', 'elena.conti@libero.it', '+393401234506', '活跃', null, null, '2026-05-08'],
];
payers.records = PAYERS.map(([nome, cognome, nomeSocieta, piva, email, phone, status, closeMode, closeOn, registeredOn], i) => {
  const rec = { displayName: `${cognome} ${nome}`, cognome, nome, piva, email, password: `Pay#${2041 + i}`, phone, role: 'payer', status, registeredOn };
  if (nomeSocieta) rec.nomeSocieta = nomeSocieta;
  if (closeMode) rec.closeMode = closeMode;
  if (closeOn) rec.closeOn = closeOn;
  return rec;
});
write('Payer', payers);

// ---- PaymentSource 12（来源 i → 付款人 i%6）：前 6 条优先级 1，后 6 条优先级 2；Rossi Marco 的优先级 1 卡模拟失败
const sources = read('PaymentSource');
const KINDS1 = ['Stripe 银行卡', 'Stripe 银行卡', 'Apple Pay', 'Stripe 银行卡', 'Google Pay', 'Stripe 银行卡'];
const KINDS2 = ['PayPal', 'Google Pay', 'PayPal', 'NFC', 'PayPal', 'Apple Pay'];
sources.records = Array.from({ length: 12 }, (_, i) => {
  const first = i < 6; const kind = first ? KINDS1[i] : KINDS2[i - 6];
  const tail = String(4010 + i * 37).slice(-4);
  return {
    label: kind.startsWith('Stripe') ? `Visa •••• ${tail}` : kind === 'PayPal' ? `PayPal · ${PAYERS[i % 6][4]}` : `${kind} · ${tail}`,
    kind, priority: first ? 1 : 2, active: i !== 10, simulateFailure: i === 0 || i === 7,
    addedOn: plusDays(PAYERS[i % 6][9], first ? 1 : 20),
  };
});
write('PaymentSource', sources);

// ---- PaymentRequest 12（请求 i → 经销商 i、付款人 i%6）
const requests = read('PaymentRequest');
//                 type    amount  inst dueDate       status                      createdOn     paidOn        description
const REQUESTS = [
  ['普通', 1200,   null, '2026-09-20', '待支付',                 '2026-09-01', null,         'Riparazione cambio e tagliando — fattura 2026/118'],
  ['分期', 3600,   12,   '2026-09-15', '已支付',                 '2026-08-10', '2026-09-02', 'Scooter Bianchi 125 — rata 1/12'],
  ['普通', 480,    null, '2026-09-10', '已支付',                 '2026-08-26', '2026-09-03', 'Sostituzione pneumatici'],
  ['订阅', 89.9,   null, '2026-09-05', '已支付',                 '2026-08-28', '2026-09-03', 'Garanzia estesa elettrodomestici — canone mensile'],
  ['订阅', 59,     null, '2026-09-01', '已支付',                 '2026-08-25', '2026-08-31', 'Abbonamento palestra settembre'],
  ['分期', 2400,   6,    '2026-09-12', '已支付',                 '2026-08-15', '2026-09-05', 'Trattamento ortodontico — rata 2/6'],
  ['普通', 1850,   null, '2026-09-18', '已支付',                 '2026-08-30', '2026-09-05', 'Divano tre posti — saldo'],
  ['分期', 999,    3,    '2026-09-08', '未付（全部来源失败）',   '2026-08-22', null,         'Smartphone — rata 2/3'],
  ['普通', 310,    null, '2026-09-06', '未付（全部来源失败）',   '2026-08-27', null,         'Occhiali progressivi'],
  ['订阅', 240,    null, '2026-09-25', '待支付',                 '2026-09-02', null,         'Corso inglese B2 — mensilità ottobre'],
  ['普通', 720,    null, '2026-09-28', '待支付',                 '2026-09-03', null,         'Intervento idraulico urgente'],
  ['普通', 150,    null, '2026-09-04', '已取消',                 '2026-08-20', null,         'Demo pagatu.it — richiesta annullata'],
];
requests.records = REQUESTS.map(([type, amount, installments, dueDate, status, createdOn, paidOn, description], i) => {
  const rec = { reference: `PR-${String(i + 1).padStart(4, '0')}`, type, amount, dueDate, status, createdOn, linkExpiresOn: plusDays(createdOn, 7), description };
  if (installments) rec.installments = installments;
  if (paidOn) { rec.paidOn = paidOn; rec.payoutDate = plusDays(paidOn, 2); }
  return rec;
});
write('PaymentRequest', requests);

// ---- Payment 12（支付 i → 请求 PR-000(i+1)、来源 i）
const payments = read('Payment');
// 生成器的关系一致性求解把第 7–12 条支付都配到了 PR-0001 / Rossi Marco / Rossi Auto（付款人池只有 6 个），
// 所以这 6 条按「PR-0001 的历次失败尝试」写：金额 1200、结果失败、日期在 9 月 6 日之前。
payments.records = REQUESTS.map(([type, amount, installments, , status, createdOn, paidOn], i) => {
  const src = sources.records[i]; const payer = payers.records[i % 6];
  if (i >= 6) {
    const day = ['2026-08-25', '2026-08-27', '2026-08-29', '2026-09-01', '2026-09-03', '2026-09-04'][i - 6];
    return { paymentReference: `PAY-${String(i + 1).padStart(4, '0')}-ROS`, amount: 1200, result: '失败',
      attempts: `优先级 1 · Stripe 银行卡「Visa •••• 4010」 → 扣款失败，自动切换下一来源\n优先级 2 · PayPal「PayPal · marco.rossi@rossiimpianti.it」 → 扣款失败（余额不足）\n全部来源失败 → 标记未付并通知付款人，可手动重试（第 ${i - 5} 次）`, paidOn: day };
  }
  const ok = status === '已支付';
  const charged = installments ? Math.round(amount / installments * 100) / 100 : amount;
  const attemptOk = `优先级 ${src.priority} · ${src.kind}「${src.label}」 → 扣款成功（da stripe）`;
  const attemptFail = `优先级 ${src.priority} · ${src.kind}「${src.label}」 → 扣款失败，自动切换下一来源\n全部来源失败 → 标记未付并通知付款人，可手动重试`;
  const rec = { paymentReference: `PAY-${String(i + 1).padStart(4, '0')}-${payer.cognome.toUpperCase().slice(0, 3)}`, amount: charged, result: ok ? '成功' : '失败', attempts: ok ? attemptOk : attemptFail, paidOn: ok ? paidOn : plusDays(createdOn, 3) };
  if (ok) rec.payoutDate = plusDays(paidOn, 2);
  return rec;
});
write('Payment', payments);

// ---- CommunicationTemplate 12（模板 i → 经销商 i）
const templates = read('CommunicationTemplate');
const CHANNELS = ['邮件', '短信', 'WhatsApp', '推送', 'App 内通知'];
const TEMPLATES = [
  ['付款请求通知', '新的付款请求 {金额} 欧元，到期 {到期日}', '您好 {付款人}，{经销商} 向您发出一笔 {金额} 欧元的付款请求，到期日 {到期日}。点击链接（7 天内有效）即可通过 CrockPay 钱包支付（da stripe）。'],
  ['到期前 3 天提醒', '还有 3 天到期：{金额} 欧元', '{付款人}，您有一笔 {金额} 欧元的付款将于 {到期日} 到期，钱包将按优先级自动尝试扣款。'],
  ['扣款失败通知', '扣款未成功，请检查支付来源', '{付款人}，本次自动扣款全部来源均失败，请在智能钱包中更新支付来源后手动重试。'],
  ['支付成功收据', '收据：已收到 {金额} 欧元', '感谢您的付款。{经销商} 已收到 {金额} 欧元，payout 日期 T+2。'],
  ['分期提醒', '分期第 {期数} 期即将扣款', '{付款人}，第 {期数} 期 {金额} 欧元将于 {到期日} 自动扣款。'],
  ['订阅续费', '订阅将于 {到期日} 续费', '{付款人}，您的订阅将于 {到期日} 自动续费 {金额} 欧元。'],
  ['账户关闭确认', '账户关闭申请已收到', '{付款人}，我们已收到您的关闭申请，已支付款项不可撤销；生效日 {生效日}。'],
  ['逾期催收 · 第一次', '付款已逾期 {逾期天数} 天', '{付款人}，{金额} 欧元的付款已逾期，请尽快处理以免产生额外费用。'],
  ['逾期催收 · 第二次', '重要：付款逾期通知', '{付款人}，这是关于 {金额} 欧元逾期付款的第二次通知。'],
  ['pagatu.it 品牌欢迎', 'Benvenuto su pagatu.it', 'Ciao {付款人}, il tuo conto pagatu.it è attivo. Tutti i pagamenti sono eseguiti da Stripe.'],
  ['手动重试成功', '重试成功：{金额} 欧元已扣款', '{付款人}，您手动重试的付款已成功，收据已生成。'],
  ['年度对账单', '{年份} 年度对账单', '{付款人}，附件为 {年份} 年度全部付款对账单（含 payout 日期）。'],
];
templates.records = TEMPLATES.map(([name, subject, body], i) => ({ name, channel: CHANNELS[i % 5], subject, body, active: i !== 8, updatedOn: plusDays('2026-06-01', i * 6) }));
write('CommunicationTemplate', templates);

// ---- NotificationLog 8（通知 i → 经销商 i、付款人 i%6）
const logs = read('NotificationLog');
const LOGS = [
  ['付款请求 PR-0001：1200 欧元，到期 2026-09-20', '短信', '支付链接 7 天内有效（至 2026-09-08）。', '2026-09-01T09:05:00.000Z', '已发送'],
  ['支付结果：成功 · PAY-0002-BIA', '邮件', '优先级 1 · Stripe 银行卡 → 扣款成功（da stripe）。收据已生成，payout 日期 2026-09-04。', '2026-09-02T10:12:00.000Z', '已发送'],
  ['账户关闭申请已收到', '邮件', '关闭方式：延迟 2 个月，生效日 2026-11-06。已支付款项不可撤销。', '2026-09-06T08:30:00.000Z', '已发送'],
  ['支付结果：成功 · PAY-0004-FER', 'App 内通知', '订阅 89.90 欧元已扣款。', '2026-09-04T07:45:00.000Z', '已发送'],
  ['到期前 3 天提醒：59 欧元', '推送', '您的健身订阅将于 2026-09-01 自动续费。', '2026-08-29T09:00:00.000Z', '失败'],
  ['支付结果：成功 · PAY-0006-CON', 'WhatsApp', '分期第 2/6 期 400 欧元已扣款。', '2026-09-05T11:20:00.000Z', '已发送'],
  ['付款请求 PR-0007：1850 欧元，到期 2026-09-18', '短信', '支付链接 7 天内有效（至 2026-09-06）。', '2026-08-30T09:00:00.000Z', '已发送'],
  ['扣款未成功，请检查支付来源 · PR-0008', '邮件', '优先级 1 · Stripe 银行卡 → 失败；全部来源失败，已标记未付，可手动重试。', '2026-08-25T09:30:00.000Z', '已发送'],
];
logs.records = LOGS.map(([title, channel, body, sentAt, delivery]) => ({ title, channel, body, sentAt, delivery }));
write('NotificationLog', logs);

// ---- PlatformFee 12
const fees = read('PlatformFee');
const FEES = [
  ['标准交易费率', 5, 0.25, '2026-01-01', true, '每笔成功支付按金额收取，另加固定费。'],
  ['分期附加费率', 1.5, 0, '2026-01-01', true, '分期请求每期附加。'],
  ['订阅费率', 4, 0.15, '2026-01-01', true, ''],
  ['失败重试费', 0, 0.1, '2026-02-01', true, '手动重试成功后收取。'],
  ['pagatu.it 品牌费率', 5, 0.25, '2026-03-01', true, '意大利品牌，功能一致。'],
  ['Apple Pay 通道费', 0.5, 0, '2026-03-15', true, 'Apple Pay 钱包通道附加。'],
  ['Google Pay 通道费', 0.6, 0, '2026-03-22', true, 'Google Pay 钱包通道附加。'],
  ['PayPal 通道费', 1.2, 0.05, '2026-04-01', true, ''],
  ['NFC 通道费', 0.3, 0, '2026-04-20', false, '试运行。'],
  ['大额折扣（>5000 欧元）', 3.5, 0.25, '2026-05-01', true, ''],
  ['经销商月费', 0, 29, '2026-06-01', true, '每租户每月。'],
  ['2025 旧费率（停用）', 6, 0.3, '2025-06-01', false, ''],
];
fees.records = FEES.map(([name, rate, fixedFee, effectiveFrom, active, notes]) => { const rec = { name, rate, fixedFee, effectiveFrom, active }; if (notes) rec.notes = notes; return rec; });
write('PlatformFee', fees);
console.log('reviewed shards written');
