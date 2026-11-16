import fs from 'node:fs';
// `--apply --reviewed` 读的是 `industry/planning-response.json`（`fixture-plan.json` 是它写出来的
// 结果，先改后者会被 apply 原样盖掉 —— 实测过一次，12 条种子全部退回占位值）。
const p = process.argv[2] || '/home/ubuntu/lhs/dajago/justice-apps/it04-r3/app/generated-app/industry/planning-response.json';
const doc = JSON.parse(fs.readFileSync(p, 'utf8'));
const plan = doc.fixtures;
const E = n => plan.entities.find(x => x.entity === n);
const set = (n, records) => Object.assign(E(n), { mode: 'initial-data', records });

const USERS = [
  ['yamil', 'Yamil Ferreyra', 'technician'],
  ['tomas', 'Tomás Bordón', 'technician'],
  ['adrian', 'Adrián Sosa', 'technician'],
  ['martin', 'Martín Cabrera', 'technician'],
  ['ignacio', 'Ignacio Duarte', 'technician'],
  ['cristian', 'Cristian Villalba', 'technician'],
  ['isaias', 'Isaías Mendoza', 'technician'],
  ['diegoll', 'Diego Llamas', 'technician'],
  ['ian', 'Ian Peralta', 'admin'],
  ['ricardo', 'Ricardo Ayala', 'admin'],
  ['diegoc', 'Diego Cáceres', 'admin'],
  ['marcelo', 'Marcelo Ruiz', 'superadmin'],
];
set('User', USERS.map(([username, fullName, role]) => ({
  username, fullName, role, password: 'EvalOnly!2026', accountStatus: '启用',
})));

// 日期时间列存的就是请求写死的那个串：DD/MM/YYYY HH:MM（`{{ $now | dmy }} {{ $now | time }}`
// 在新建时写的也是这个形状），所以种子必须逐字同形，否则列表里两种写法并存。
const stamp = (day, month, hh, mm) =>
  `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/2026 ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;

// 顺序有意义：生成的 CRUD 探针照抄第一条种子的字段值，第一条若是 closed，
// 探针会先建一个终态记录再去更新它，被终态锁拒绝，product-tests 整支变红。
// 未关闭的排在前面，已关闭的排在末尾。
const TICKETS = [
  ['SIR-OS- 000244', 17, 8, 10, 40, '销售部', '销售二组整排工位断网，其余工位正常。', ['有线网络', '布线'], 'open', null, null, null, null, null, null, null],
  ['SIR-OS- 000245', 19, 8, 16, 22, '行政部', '会议室投屏设备连不上访客网络，提示认证失败。', ['配置无线网络'], 'open', null, null, null, null, null, null, null],
  ['SIR-OS- 000246', 21, 8, 8, 55, '仓储物流部', '仓库手持扫码枪在 B 区频繁掉线，A 区正常。', ['无线网络'], 'open', null, null, null, null, null, null, null],
  ['SIR-OS- 000247', 24, 8, 13, 18, '研发中心', '实验室新增六个工位没有网口，需要从楼层配线间敷设线缆。', ['布线'], 'open', null, null, null, null, null, null, null],
  ['SIR-OS- 000248', 26, 8, 9, 30, '客户服务部', '呼叫中心坐席软电话语音断续，通话质量投诉集中在下午。', ['有线网络', '其他'], 'open', null, null, null, null, null, null, null],
  ['SIR-OS- 000249', 28, 8, 11, 7, '法务合规部', '归档服务器映射盘符打开缓慢，复制大文件时中断。', ['有线网络'], 'open', null, null, null, null, null, null, null],
  ['SIR-OS- 000250', 31, 8, 15, 44, '市场部', '展厅临时展位需要一条独立网络，展会期间使用两周。', ['布线', '配置无线网络'], 'open', null, null, null, null, null, null, null],
  ['SIR-OS- 000251', 2, 9, 10, 3, '采购部', '打印服务器无法被新装工位发现，需要重新加入打印网段。', ['其他'], 'open', null, null, null, null, null, null, null],
  ['SIR-OS- 000252', 4, 9, 14, 51, '总经理办公室', '视频会议终端接入内网后无法呼出，防火墙侧疑似拦截。', ['有线网络', '配置无线网络'], 'open', null, null, null, null, null, null, null],
  ['SIR-OS- 000253', 5, 9, 17, 26, '生产车间', '车间工控机网口松动导致产线数据上传中断。', ['有线网络', '布线'], 'open', null, null, null, null, null, null, null],
  ['SIR-OS- 000242', 8, 8, 9, 12, '财务部', '三楼财务区五台工位无法访问共享盘，交换机端口指示灯常亮不闪。', ['有线网络'], 'closed', 'yamil',
    '更换三楼配线间 SW-03 的 8 号端口跳线，重做水晶头并复测链路，共享盘恢复访问。', '端口锈蚀明显，建议年内整批更换该配线架跳线。', 8, 8, 11, 40],
  ['SIR-OS- 000243', 12, 8, 14, 5, '人力资源部', '招聘面试间无线信号只有一格，视频面试频繁掉线。', ['无线网络', '配置无线网络'], 'closed', 'tomas',
    '在面试间加装 AP-2F-07，重新规划 5GHz 信道并把功率调到 14dBm，实测下行 320Mbps。', '原 AP 距离过远且被承重墙遮挡。', 13, 8, 10, 25],
];
set('Ticket', TICKETS.map(([code, d, m, hh, mm, department, faultDescription, faultTypes, status, technician, workDone, remarks, cd, cm, chh, cmm]) => {
  const record = { code, openedAt: stamp(d, m, hh, mm), department, faultDescription, faultTypes, status };
  if (technician) record.technician = technician;
  if (workDone) record.workDone = workDone;
  if (remarks) record.remarks = remarks;
  if (cd) record.closedAt = stamp(cd, cm, chh, cmm);
  return record;
}));

doc.mode = 'initial-data';
plan.mode = 'initial-data';
plan.pendingEntityNames = [];
const rel = plan.relationships?.find(r => r.key === 'Ticket-technician-User');
if (rel) rel.coverage = TICKETS.filter(t => t[9]).map(t => ({ source: t[0], target: t[9] }));
fs.writeFileSync(p, JSON.stringify(doc, null, 2));
console.log('plan written', plan.entities.map(e => `${e.entity}:${e.records.length}`).join(' '));
