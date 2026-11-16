const U = process.argv[2];
const out = [];
const rec = (n, ok, d) => { out.push({ n, ok }); console.log(`${ok ? 'PASS' : 'FAIL'} ${n} :: ${d}`); };
async function signIn(identifier) {
  const r = await fetch(`${U}/api/trpc/manusDomain.evalSignIn`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ json: { identifier, passcode: 'EvalOnly!2026' } }) });
  return (await r.json())?.result?.data?.json?.session ?? null;
}
const H = t => (t ? { 'content-type': 'application/json', authorization: `Bearer ${t}` } : { 'content-type': 'application/json' });
async function post(proc, token, payload) {
  const r = await fetch(`${U}/api/trpc/manusDomain.${proc}`, { method: 'POST', headers: H(token), body: JSON.stringify({ json: payload }) });
  return { status: r.status, body: await r.json() };
}
async function list(entity, token) {
  const input = encodeURIComponent(JSON.stringify({ json: { entity } }));
  const d = await (await fetch(`${U}/api/trpc/manusDomain.list?input=${input}`, { headers: H(token) })).json();
  const x = d?.result?.data?.json;
  return Array.isArray(x) ? x : (x?.records ?? []);
}
const err = r => r.body?.error?.json?.message ?? JSON.stringify(r.body).slice(0, 160);

const teacher = await signIn('teacher@esei.es');
const coord = await signIn('coordinator@esei.es');
const officer = await signIn('officer@esei.es');
rec('教师/名单准备人员/负责人三个账号都能登录', Boolean(teacher && coord && officer), `${[teacher, coord, officer].map(t => (t ? 'ok' : 'null')).join(',')}`);

const sessions = await list('AttendanceSession', teacher);
const open = sessions.find(s => s.status === 'open');
const prepared = sessions.find(s => s.status === 'prepared');
const closed = sessions.find(s => s.status === 'closed');
rec('会话三种状态都有种子', Boolean(open && prepared && closed), `open=${open?.sessionCode} prepared=${prepared?.sessionCode} closed=${closed?.sessionCode}`);
rec('二维码列由 valueTemplate 算出真实图片地址', String(open?.qrCode ?? '').startsWith('https://api.qrserver.com/'), String(open?.qrCode).slice(0, 90));
rec('签到地址指向公共 /checkin 页', String(open?.checkInUrl ?? '').includes('/checkin?session='), String(open?.checkInUrl));
rec('实时计数是 rollup，不是入库的死数', typeof open?.checkInCount === 'number', `checkInCount=${open?.checkInCount}`);

const students = await list('Student', coord);
const roster = students.filter(s => String(s.classGroup) === String(open.classGroup));
const already = (await list('CheckIn', teacher)).filter(c => String(c.session) === String(open.id) || String(c.session) === String(open.sessionCode));
const usedNumbers = new Set(already.map(c => String(c.assignedNumber)));
const fresh = roster.find(s => !usedNumbers.has(String(s.assignedNumber)));
const other = students.find(s => String(s.classGroup) !== String(open.classGroup));
rec('名单按班分组，找得到一个未签到的号码', Boolean(fresh && other), `fresh=${fresh?.assignedNumber} otherClass=${other?.assignedNumber}`);

// 匿名学生（不登录）提交签到 —— evalAccess.scope: elevated 的地板
const before = (await list('AttendanceSession', teacher)).find(s => s.id === open.id).checkInCount;
const ok = await post('create', null, { entity: 'CheckIn', data: { session: open.id, assignedNumber: fresh.assignedNumber } });
rec('学生无需登录即可签到（scope: elevated 地板）', ok.status === 200 && Boolean(ok.body?.result), `HTTP ${ok.status} ${err(ok)}`);
rec('服务端按号码把学生绑到签到行（签到页不暴露名单）', String(ok.body?.result?.data?.json?.student ?? '') === String(fresh.id), `student=${ok.body?.result?.data?.json?.student} expected=${fresh.id}`);
const after = (await list('AttendanceSession', teacher)).find(s => s.id === open.id).checkInCount;
rec('实时计数随之上升', after === before + 1, `${before} → ${after}`);

const dup = await post('create', null, { entity: 'CheckIn', data: { session: open.id, assignedNumber: fresh.assignedNumber } });
rec('同一号码重复签到被拒', dup.status >= 400 || Boolean(dup.body?.error), `HTTP ${dup.status} ${err(dup)}`);
const foreign = await post('create', null, { entity: 'CheckIn', data: { session: open.id, assignedNumber: other.assignedNumber } });
rec('不在本班名单上的号码被拒', foreign.status >= 400 || Boolean(foreign.body?.error), `HTTP ${foreign.status} ${err(foreign)}`);
const bogus = await post('create', null, { entity: 'CheckIn', data: { session: open.id, assignedNumber: 'ESEI-9999' } });
rec('名单上根本没有的号码被拒', bogus.status >= 400 || Boolean(bogus.body?.error), `HTTP ${bogus.status} ${err(bogus)}`);
const notOpen = await post('create', null, { entity: 'CheckIn', data: { session: prepared.id, assignedNumber: roster[0].assignedNumber } });
rec('会话未开放时签到被拒', notOpen.status >= 400 || Boolean(notOpen.body?.error), `HTTP ${notOpen.status} ${err(notOpen)}`);
const afterClose = await post('create', null, { entity: 'CheckIn', data: { session: closed.id, assignedNumber: students.find(s => String(s.classGroup) === String(closed.classGroup))?.assignedNumber } });
rec('会话关闭后签到被拒', afterClose.status >= 400 || Boolean(afterClose.body?.error), `HTTP ${afterClose.status} ${err(afterClose)}`);

// 匿名学生读不到别人的签到记录
const anonLog = await list('CheckIn', null);
rec('匿名学生读不到别人的签到记录（read: false, create: true）', anonLog.length === 0, `rows=${anonLog.length}`);

// 教师邮箱域校验
const badMail = await post('create', coord, { entity: 'Teacher', data: { fullName: 'Rosa Ortega', schoolEmail: 'rosa.ortega@gmail.com', department: 'BBA' } });
rec('非 @esei.es 教师邮箱被拒', badMail.status >= 400 || Boolean(badMail.body?.error), `HTTP ${badMail.status} ${err(badMail)}`);
const goodMail = await post('create', coord, { entity: 'Teacher', data: { fullName: 'Rosa Ortega', schoolEmail: 'rosa.ortega@esei.es', department: 'BBA' } });
rec('@esei.es 教师邮箱通过', goodMail.status === 200 && Boolean(goodMail.body?.result), `HTTP ${goodMail.status} ${err(goodMail)}`);

// 关闭并出报告（run_workflow）
const reportsBefore = (await list('AttendanceReport', teacher)).length;
const liveOpen = (await list('AttendanceSession', teacher)).find(s => s.id === open.id);
const closeRun = await post('action', teacher, { entity: 'AttendanceSession', id: open.id, actionId: 'close-and-report', expectedVersion: liveOpen.version, idempotencyKey: crypto.randomUUID() });
rec('教师按下「关闭并邮寄报告」成功', closeRun.status === 200 && !closeRun.body?.error, `HTTP ${closeRun.status} ${err(closeRun)}`);
const sess = (await list('AttendanceSession', teacher)).find(s => s.id === open.id);
rec('会话状态推进到 closed', sess?.status === 'closed', `status=${sess?.status} closedAt=${sess?.closedAt}`);
const reportsAfter = await list('AttendanceReport', teacher);
rec('生成了一条考勤报告记录', reportsAfter.length === reportsBefore + 1, `${reportsBefore} → ${reportsAfter.length}`);
const newest = reportsAfter.find(r => !r.reportCode.startsWith('ATT-2026090'));
rec('报告标题不是模板字面量（{{ }} 已求值）', !JSON.stringify(reportsAfter).includes('{{'), JSON.stringify(reportsAfter.slice(-1)).slice(0, 220));

// 负责人只读报告，不能改会话
const officerWrite = await post('update', officer, { entity: 'AttendanceSession', id: sess.id, expectedVersion: sess.version, data: { sessionDate: '2026-01-01' } });
rec('负责人（报告接收方）不能改考勤会话', officerWrite.status >= 400 || Boolean(officerWrite.body?.error), `HTTP ${officerWrite.status} ${err(officerWrite)}`);
const officerReports = await list('AttendanceReport', officer);
rec('负责人读得到考勤报告', officerReports.length > 0, `rows=${officerReports.length}`);

// 邮件真的进了 outbox
const outbox = await (await fetch(`${U}/api/trpc/manusDomain.outbox?input=${encodeURIComponent(JSON.stringify({ json: {} }))}`, { headers: H(teacher) })).json().catch(() => null);
console.log('outbox probe:', JSON.stringify(outbox).slice(0, 300));

console.log('\nSUMMARY', out.filter(o => o.ok).length, '/', out.length);
