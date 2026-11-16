import { createHash } from 'node:crypto';
const U = process.argv[2];
const out = [];
const rec = (name, ok, detail) => { out.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name} :: ${detail}`); };

async function signIn(identifier) {
  const r = await fetch(`${U}/api/trpc/manusDomain.evalSignIn`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ json: { identifier, passcode: 'EvalOnly!2026' } }),
  });
  const d = await r.json();
  return d?.result?.data?.json?.session ?? null;
}
const H = t => ({ 'content-type': 'application/json', authorization: `Bearer ${t}` });
async function post(proc, token, payload) {
  const r = await fetch(`${U}/api/trpc/manusDomain.${proc}`, { method: 'POST', headers: H(token), body: JSON.stringify({ json: payload }) });
  return { status: r.status, body: await r.json() };
}
async function list(entity, token) {
  const input = encodeURIComponent(JSON.stringify({ json: { entity } }));
  const r = await fetch(`${U}/api/trpc/manusDomain.list?input=${input}`, { headers: H(token) });
  const d = await r.json();
  const x = d?.result?.data?.json;
  return Array.isArray(x) ? x : (x?.records ?? []);
}
const err = res => res.body?.error?.json?.message ?? res.body?.error?.message ?? JSON.stringify(res.body).slice(0, 200);

// A 1x1 transparent PNG is not a signature; this is a small real PNG drawn as strokes.
function signaturePng() {
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAGQAAAAyCAYAAACqNX6+AAAAAXNSR0IArs4c6QAAAWJJREFUeF7t3EEKwjAQheG3'
    + 'k4jgQg/gATyAB/AAHsADeAAP4AE8gAfwAB7AA3gAD+ABPICLLtxIQaEUOplMkiZ58EOhTZP5vpk0aQsQEREREREREREREREREREREZG'
    + '/pQF2wBHYA1tgA6yBFbAEFsAcmAEzYApMgAkwBsbACBgBQ2AIDIABMAD6QB/oAT2gC3SBDtABOkAbaAEtoAk0gQbQAOpAHagBNaAKVIEK'
    + 'UAbKQAkoAUWgCBSAApAH8kAeyAE5IAtkgSyQATJAGkgDKSAFJIEkkAASQBz+AGKcpwZmy0dQAAAAAElFTkSuQmCC', 'base64');
  const sha = createHash('sha256').update(png).digest('hex');
  return `data:image/png;name=${encodeURIComponent('firma-cliente.png')};sha256=${sha};base64,${png.toString('base64')}`;
}

const yamil = await signIn('yamil');
const ian = await signIn('ian');
const marcelo = await signIn('marcelo');
rec('三个角色都能用 PRD 公布的用户名 + EvalOnly!2026 登录', Boolean(yamil && ian && marcelo), `yamil/ian/marcelo tokens: ${[yamil, ian, marcelo].map(t => (t ? 'ok' : 'null')).join(',')}`);

// 1. 管理员建单：编号自动递增到 SIR-OS- 000254，日期时间是 DD/MM/YYYY HH:MM
const created = await post('create', ian, { entity: 'Ticket', data: {
  department: '工程技术部', faultDescription: '会议室 3 的网络机柜风扇异响，交换机偶发重启。',
  faultTypes: ['有线网络', '其他'], status: 'open' } });
const madeCode = created.body?.result?.data?.json?.code;
const madeAt = created.body?.result?.data?.json?.openedAt;
const madeId = created.body?.result?.data?.json?.id;
rec('管理员建单 → 编号按 SIR-OS- 前缀续到 000254', madeCode === 'SIR-OS- 000254', `code=${madeCode}`);
rec('建单时系统写入 DD/MM/YYYY HH:MM 的日期时间', /^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/.test(String(madeAt)), `openedAt=${madeAt}`);
const second = await post('create', ian, { entity: 'Ticket', data: {
  department: '安保部', faultDescription: '门禁读卡器与主机之间链路不稳。', faultTypes: ['布线'], status: 'open' } });
rec('编号继续递增（连号）', second.body?.result?.data?.json?.code === 'SIR-OS- 000255', `code=${second.body?.result?.data?.json?.code}`);

// 2. 技术员建单被拒（仅管理员可创建）
const denied = await post('create', yamil, { entity: 'Ticket', data: { department: 'x', faultDescription: 'y', faultTypes: ['布线'], status: 'open' } });
rec('技术员建单被服务端拒绝', denied.status >= 400 || Boolean(denied.body?.error), `HTTP ${denied.status} ${err(denied)}`);

// 3. 未签名关单被拒
const tickets = await list('Ticket', yamil);
const target = tickets.find(t => t.status === 'open' && t.code === 'SIR-OS- 000244');
const noSig = await post('transition', yamil, { entity: 'Ticket', id: target.id, to: 'closed', expectedVersion: target.version,
  idempotencyKey: crypto.randomUUID(), data: { workDone: '只填了工作，没有签名' } });
rec('未采集客户签名时关单被拒（requireFields）', noSig.status >= 400 || Boolean(noSig.body?.error), `HTTP ${noSig.status} ${err(noSig)}`);

// 4. 技术员填写 + 手写签名 → 关单成功，技术员姓名与关闭时间由服务端盖章
const closed = await post('transition', yamil, { entity: 'Ticket', id: target.id, to: 'closed', expectedVersion: target.version,
  idempotencyKey: crypto.randomUUID(), data: {
    workDone: '更换销售二组配线架 12–19 号端口跳线，重打水晶头并用测线仪逐口复测，链路全部恢复。',
    remarks: '建议下季度整体更换该配线架。',
    customerSignature: signaturePng() } });
const closedRow = closed.body?.result?.data?.json;
rec('技术员带签名关单成功', closed.status === 200 && closedRow?.status === 'closed', `HTTP ${closed.status} status=${closedRow?.status} signature=${String(closedRow?.customerSignature).slice(0, 40)}`);
rec('关单时服务端记录处理该工单的技术员', String(closedRow?.technician ?? '').length > 0, `technician=${closedRow?.technician}`);
rec('关闭时间同样是 DD/MM/YYYY HH:MM', /^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/.test(String(closedRow?.closedAt)), `closedAt=${closedRow?.closedAt}`);

// 5. 管理员驱动关单被拒（allowedRoles）
const t2 = (await list('Ticket', ian)).find(t => t.status === 'open');
const adminClose = await post('transition', ian, { entity: 'Ticket', id: t2.id, to: 'closed', expectedVersion: t2.version,
  idempotencyKey: crypto.randomUUID(), data: { workDone: 'x', customerSignature: signaturePng() } });
rec('管理员驱动「关闭工单」这条边被拒（allowedRoles 只给技术员与总管理员）', adminClose.status >= 400 || Boolean(adminClose.body?.error), `HTTP ${adminClose.status} ${err(adminClose)}`);

// 6. 已关闭工单不可再编辑（终态锁）
const after = (await list('Ticket', yamil)).find(t => t.id === target.id);
const editClosed = await post('update', yamil, { entity: 'Ticket', id: after.id, expectedVersion: after.version, data: { remarks: '事后追加' } });
rec('已关闭工单不能再编辑（terminalType 终态锁）', editClosed.status >= 400 || Boolean(editClosed.body?.error), `HTTP ${editClosed.status} ${err(editClosed)}`);

// 7. 技术员读不到密码列，也进不了用户管理面板
const usersAsTech = await list('User', yamil);
const leaked = usersAsTech.some(u => 'password' in u);
rec('技术员读用户时拿不到密码列（readFields）', !leaked && usersAsTech.length > 0, `rows=${usersAsTech.length} keys=${Object.keys(usersAsTech[0] ?? {}).filter(k => !k.startsWith('_')).join(',')}`);
const techCreateUser = await post('create', yamil, { entity: 'User', data: { username: 'intruso', fullName: 'X', password: 'p', role: 'admin', accountStatus: '启用' } });
rec('技术员建账号被拒', techCreateUser.status >= 400 || Boolean(techCreateUser.body?.error), `HTTP ${techCreateUser.status} ${err(techCreateUser)}`);

// 8. 管理员建账号成功，但建不出总管理员（manageRoles）
const okUser = await post('create', ian, { entity: 'User', data: { username: 'lucia', fullName: 'Lucía Ramírez', password: 'EvalOnly!2026', role: 'technician', accountStatus: '启用' } });
rec('管理员在用户面板建技术员账号成功', okUser.status === 200 && Boolean(okUser.body?.result), `HTTP ${okUser.status} ${err(okUser)}`);
const badUser = await post('create', ian, { entity: 'User', data: { username: 'suplantador', fullName: 'X', password: 'EvalOnly!2026', role: 'superadmin', accountStatus: '启用' } });
rec('管理员建不出总管理员账号（manageRoles）', badUser.status >= 400 || Boolean(badUser.body?.error), `HTTP ${badUser.status} ${err(badUser)}`);

// 9. 停用的账号登录不了（activeWhen）
const disable = await post('update', marcelo, { entity: 'User', id: (await list('User', marcelo)).find(u => u.username === 'lucia').id, expectedVersion: 1, data: { accountStatus: '停用' } });
const luciaToken = await signIn('lucia');
rec('停用账号无法登录（activeWhen）', luciaToken === null, `disable HTTP ${disable.status}, sign-in session=${luciaToken}`);

console.log('\nSUMMARY', out.filter(o => o.ok).length, '/', out.length);
process.exit(out.every(o => o.ok) ? 0 : 1);
