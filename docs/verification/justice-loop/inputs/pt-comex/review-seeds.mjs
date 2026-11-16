#!/usr/bin/env node
// PT COMEX 审校种子：按分片逐条写真值。合并是位置对齐的 —— 行数与键集必须与分片一致。
import fs from 'node:fs';
import path from 'node:path';

const root = process.argv[2] ?? '/tmp/r15-comex/app';
const dir = path.join(root, 'generated-app/industry/fixture-review');
const load = name => JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), 'utf8'));
const save = (name, shard) => fs.writeFileSync(path.join(dir, `${name}.json`), `${JSON.stringify(shard, null, 2)}\n`);
const written = [];
// 按分片给定的行数与键集重写：多的行截掉，键不在分片里的丢掉，分片里有而这里没写的保留原值。
function fill(name, rows) {
  const shard = load(name);
  const keys = Object.keys(shard.records[0] ?? {});
  shard.records = shard.records.map((original, index) => {
    const source = rows[index % rows.length];
    const record = {};
    for (const key of keys) record[key] = source[key] !== undefined ? source[key] : original[key];
    return record;
  });
  save(name, shard);
  written.push(`${name}:${shard.records.length}`);
}

fill('Employee', [
  { employeeNo: 'EMP-001', name: '陈立群', role: 'owner', department: '管理层', title: '总经理 / 老板', active: true, joinedOn: '2019-03-04' },
  { employeeNo: 'EMP-002', name: '刘思远', role: 'sales', department: '商务部', title: '高级客户经理', active: true, joinedOn: '2020-07-15' },
  { employeeNo: 'EMP-003', name: '周雨欣', role: 'service', department: '客户服务部', title: '客服主管', active: true, joinedOn: '2021-01-11' },
  { employeeNo: 'EMP-004', name: '黄志强', role: 'product', department: '产品与合规部', title: 'NCM 分析师', active: true, joinedOn: '2020-09-28' },
  { employeeNo: 'EMP-005', name: '林佳怡', role: 'quote', department: '报价中心', title: '报价专员', active: true, joinedOn: '2021-05-06' },
  { employeeNo: 'EMP-006', name: '吴建国', role: 'logistics', department: '物流与清关部', title: '物流主管', active: true, joinedOn: '2019-11-19' },
  { employeeNo: 'EMP-007', name: '郑晓敏', role: 'finance', department: '财务部', title: '财务经理', active: true, joinedOn: '2020-02-24' },
  { employeeNo: 'EMP-008', name: 'Ana Beatriz Rocha', role: 'sales', department: '圣保罗办事处', title: '巴西端客户经理', active: true, joinedOn: '2022-04-18' },
  { employeeNo: 'EMP-009', name: 'Carlos Menezes', role: 'logistics', department: '圣保罗办事处', title: '清关跟进', active: true, joinedOn: '2022-08-01' },
  { employeeNo: 'EMP-010', name: '沈亦航', role: 'product', department: '产品与合规部', title: '认证与监管专员', active: true, joinedOn: '2023-03-13' },
  { employeeNo: 'EMP-011', name: '许若男', role: 'finance', department: '财务部', title: '应收会计', active: true, joinedOn: '2023-06-26' },
  { employeeNo: 'EMP-012', name: '高鹏', role: 'sales', department: '商务部', title: '客户经理（已离职）', active: false, joinedOn: '2021-09-02' },
]);

fill('Customer', [
  { customerNo: 'CUS-0001', status: '正常', name: 'Ferragens Andrade Ltda.', taxId: '12.345.678/0001-90', contactName: 'Rodrigo Andrade', phone: '+55 11 98123-4471', assignReason: '2022 年首单由刘思远开发，持续跟进', region: '圣保罗州 (SP)', createdOn: '2024-03-12' },
  { customerNo: 'CUS-0002', status: '正常', name: 'Casa & Cia Utilidades S.A.', taxId: '23.456.789/0001-11', contactName: 'Patrícia Nogueira', phone: '+55 41 99745-2210', assignReason: '展会名片转入，按地区分配给圣保罗办事处', region: '巴拉那州 (PR)', createdOn: '2024-06-02' },
  { customerNo: 'CUS-0003', status: '正常', name: 'Eletro Sul Importadora Ltda.', taxId: '34.567.890/0001-32', contactName: 'Marcos Vinícius Lima', phone: '+55 47 98860-7714', assignReason: '老客户续单，归属不变', region: '圣卡塔琳娜州 (SC)', createdOn: '2023-10-25' },
  { customerNo: 'CUS-0004', status: '待分配', name: 'Norte Verde Agroindustrial Ltda.', taxId: '45.678.901/0001-53', contactName: 'Juliana Farias', phone: '+55 92 99612-3388', assignReason: '官网询盘转入，等待老板指派主负责人', region: '亚马逊州 (AM)', createdOn: '2026-08-21' },
  { customerNo: 'CUS-0005', status: '归属冲突', name: 'Mundi Ferramentas EIRELI', taxId: '56.789.012/0001-74', contactName: 'Fernando Baptista', phone: '+55 21 98411-5527', assignReason: '两名销售同时报备同一 CNPJ，等待老板定案', region: '里约热内卢州 (RJ)', createdOn: '2026-07-30' },
  { customerNo: 'CUS-0006', status: '正常', name: 'Lar Brasil Móveis Ltda.', taxId: '67.890.123/0001-95', contactName: 'Simone Duarte', phone: '+55 31 99230-8802', assignReason: '按行业分配给家居线客户经理', region: '米纳斯吉拉斯州 (MG)', createdOn: '2025-01-16' },
  { customerNo: 'CUS-0007', status: '正常', name: 'TecnoPeças Distribuidora Ltda.', taxId: '78.901.234/0001-16', contactName: 'Alexandre Pontes', phone: '+55 51 98177-4093', assignReason: '客户指定由 Ana Beatriz 对接葡语沟通', region: '南里奥格兰德州 (RS)', createdOn: '2025-04-09' },
  { customerNo: 'CUS-0008', status: '已停用', name: 'Atacado Boa Vista Ltda.', taxId: '89.012.345/0001-37', contactName: 'Marcelo Tavares', phone: '+55 95 98033-6641', assignReason: '两年无业务且欠款已结清，转停用', region: '罗赖马州 (RR)', createdOn: '2023-05-30' },
  { customerNo: 'CUS-0009', status: '正常', name: 'Vida Saúde Equipamentos Ltda.', taxId: '90.123.456/0001-58', contactName: 'Renata Coelho', phone: '+55 61 99504-1176', assignReason: '医疗器械线，需 ANVISA 支持，分配给合规较强的客户经理', region: '联邦区 (DF)', createdOn: '2025-08-14' },
  { customerNo: 'CUS-0010', status: '正常', name: 'Pesca Litoral Comércio Ltda.', taxId: '01.234.567/0001-79', contactName: 'Diego Sampaio', phone: '+55 71 98268-9930', assignReason: '客户从竞对转入，老板亲自参与首轮沟通', region: '巴伊亚州 (BA)', createdOn: '2025-11-27' },
  { customerNo: 'CUS-0011', status: '待分配', name: 'Agro Cerrado Insumos Ltda.', taxId: '11.223.344/0001-05', contactName: 'Tiago Mendonça', phone: '+55 65 99871-2264', assignReason: '农业货物涉及 MAPA，等待确认由谁承接', region: '马托格罗索州 (MT)', createdOn: '2026-09-01' },
  { customerNo: 'CUS-0012', status: '正常', name: 'Solar Nordeste Energia Ltda.', taxId: '22.334.455/0001-26', contactName: 'Camila Ribeiro', phone: '+55 85 98745-3319', assignReason: '光伏配件长期客户，年度框架价', region: '塞阿拉州 (CE)', createdOn: '2024-09-19' },
]);

fill('IntakeDocument', [
  { docNo: 'DOC-0001', status: '已归属', channel: '微信', fileName: 'Andrade-2026-08-清单-v1.xlsx', fileHash: 'a41f9c02b7d5', receivedAt: '2026-08-03T09:12:00.000Z', purpose: '初始清单', assignReason: '客户首次发来的整柜清单，新建业务单 BC-0001' },
  { docNo: 'DOC-0002', status: '已归属', channel: '微信', fileName: 'Andrade-商品图片-1.pdf', fileHash: 'b73e5510cc84', receivedAt: '2026-08-03T09:14:00.000Z', purpose: '补充资料', assignReason: '同一次微信发来的图片资料，归到同一业务单' },
  { docNo: 'DOC-0003', status: '已归属', channel: 'WhatsApp', fileName: 'CasaCia-lista-inicial.xlsx', fileHash: 'c1284af0d669', receivedAt: '2026-08-05T13:40:00.000Z', purpose: '初始清单', assignReason: '巴西端联系人直接发来，新建业务单 BC-0002' },
  { docNo: 'DOC-0004', status: '待归属', channel: '邮件', fileName: 'EletroSul-nova-lista.xlsx', fileHash: 'd90bb3417e52', receivedAt: '2026-09-02T02:31:00.000Z', purpose: '待选择', assignReason: '尚未确认是新业务还是 BC-0003 的修订版' },
  { docNo: 'DOC-0005', status: '重复疑似', channel: '微信', fileName: 'EletroSul-nova-lista(1).xlsx', fileHash: 'd90bb3417e52', receivedAt: '2026-09-02T02:47:00.000Z', purpose: '待选择', assignReason: '与 DOC-0004 文件指纹相同，先标重复疑似不做合并' },
  { docNo: 'DOC-0006', status: '已归属', channel: '线下交接', fileName: 'LarBrasil-packing-final.pdf', fileHash: 'e5c7712ab803', receivedAt: '2026-08-18T06:05:00.000Z', purpose: '最终装箱单', assignReason: '仓库封柜后交接的最终装箱单，绑定 BC-0006' },
  { docNo: 'DOC-0007', status: '已归属', channel: '邮件', fileName: 'TecnoPecas-revisao-2.xlsx', fileHash: 'f2a6690de447', receivedAt: '2026-08-22T11:20:00.000Z', purpose: '客户修订', assignReason: '客户删掉两行电动工具，作为修订版归入 BC-0007' },
  { docNo: 'DOC-0008', status: '归属冲突', channel: 'WhatsApp', fileName: 'Mundi-lista-mista.xlsx', fileHash: '0b4419dd6c71', receivedAt: '2026-08-28T15:52:00.000Z', purpose: '待选择', assignReason: '两名销售各自认领同一份文件，等待老板改归属' },
  { docNo: 'DOC-0009', status: '已归属', channel: '邮件', fileName: 'VidaSaude-catalogo.pdf', fileHash: '1d8802fe35aa', receivedAt: '2026-08-11T08:44:00.000Z', purpose: '仅归档参考', assignReason: '产品目录仅作参考，不进入商品分析' },
  { docNo: 'DOC-0010', status: '已归属', channel: '微信', fileName: 'SolarNordeste-lista-v3.xlsx', fileHash: '2e91b4470fc8', receivedAt: '2026-08-25T01:18:00.000Z', purpose: '客户修订', assignReason: '第三版清单，替代 v2 并触发报价重算' },
  { docNo: 'DOC-0011', status: '待归属', channel: '线下交接', fileName: 'PescaLitoral-fotos.zip', fileHash: '3fa5c6621b09', receivedAt: '2026-09-03T07:26:00.000Z', purpose: '待选择', assignReason: '客户当面交接的照片包，等待销售确认用途' },
  { docNo: 'DOC-0012', status: '已归属', channel: '邮件', fileName: 'AgroCerrado-invoice-draft.pdf', fileHash: '4c0de7783a15', receivedAt: '2026-09-04T10:03:00.000Z', purpose: '补充资料', assignReason: '形式发票草稿，补充到 BC-0011 用于 MAPA 判定' },
]);

fill('BusinessCase', [
  { caseNo: 'BC-0001', status: '可报价', title: 'Andrade 五金工具整柜（40HQ，圣保罗港）', targetPort: '桑托斯港 (Santos)', expectedCbm: 62, createdOn: '2026-08-03' },
  { caseNo: 'BC-0002', status: '码头评估', title: 'Casa & Cia 家居百货混柜（40GP）', targetPort: '巴拉那瓜港 (Paranaguá)', expectedCbm: 55, createdOn: '2026-08-05' },
  { caseNo: 'BC-0003', status: '分析中', title: 'Eletro Sul 小家电与配件（20GP 试单）', targetPort: '伊塔雅伊港 (Itajaí)', expectedCbm: 24, createdOn: '2026-08-08' },
  { caseNo: 'BC-0004', status: '等待资料', title: 'Norte Verde 农业机具询价', targetPort: '桑托斯港 (Santos)', expectedCbm: 38, createdOn: '2026-08-21' },
  { caseNo: 'BC-0005', status: '草稿', title: 'Mundi 手动工具补单（待确认归属）', targetPort: '里约热内卢港 (Rio de Janeiro)', expectedCbm: 18, createdOn: '2026-08-28' },
  { caseNo: 'BC-0006', status: '可报价', title: 'Lar Brasil 板式家具配件整柜', targetPort: '纳韦甘蒂斯港 (Navegantes)', expectedCbm: 68, createdOn: '2026-07-14' },
  { caseNo: 'BC-0007', status: '可报价', title: 'TecnoPeças 电动工具与备件（客户修订二版）', targetPort: '巴拉那瓜港 (Paranaguá)', expectedCbm: 44, createdOn: '2026-07-22' },
  { caseNo: 'BC-0008', status: '已关闭', title: 'Atacado Boa Vista 杂货试单（客户停用前最后一单）', targetPort: '桑托斯港 (Santos)', expectedCbm: 21, createdOn: '2025-11-06' },
  { caseNo: 'BC-0009', status: '分析中', title: 'Vida Saúde 医疗耗材（含 ANVISA 判定）', targetPort: '桑托斯港 (Santos)', expectedCbm: 16, createdOn: '2026-08-11' },
  { caseNo: 'BC-0010', status: '客户放弃', title: 'Pesca Litoral 渔具整柜（客户转向本地采购）', targetPort: '伊塔雅伊港 (Itajaí)', expectedCbm: 33, createdOn: '2026-06-19' },
  { caseNo: 'BC-0011', status: '等待资料', title: 'Agro Cerrado 灌溉配件（MAPA/Vigiagro 待判定）', targetPort: '桑托斯港 (Santos)', expectedCbm: 47, createdOn: '2026-09-01' },
  { caseNo: 'BC-0012', status: '码头评估', title: 'Solar Nordeste 光伏支架与线缆（第三版清单）', targetPort: '纳韦甘蒂斯港 (Navegantes)', expectedCbm: 71, createdOn: '2026-08-25' },
  { caseNo: 'BC-0013', status: '分析中', title: 'Andrade 第二柜：园艺工具补货', targetPort: '桑托斯港 (Santos)', expectedCbm: 29, createdOn: '2026-08-30' },
  { caseNo: 'BC-0014', status: '可报价', title: 'Casa & Cia 圣诞季家居备货（急单）', targetPort: '巴拉那瓜港 (Paranaguá)', expectedCbm: 52, createdOn: '2026-08-27' },
]);

fill('ListRevision', [
  { revisionNo: 'LR-0001', status: '已生效', kind: '初始清单', lineCount: 128, totalAmount: 86420, receivedOn: '2026-08-03', diffNote: '首版，无对比基线', errorLines: 0, missingLines: 4, duplicateLines: 2, importNote: '4 行缺材质、2 行品名重复，已由客户补齐后生效' },
  { revisionNo: 'LR-0002', status: '已被新版本替代', kind: '初始清单', lineCount: 96, totalAmount: 51380, receivedOn: '2026-08-05', diffNote: '被 LR-0003 的客户修订版替代', errorLines: 3, missingLines: 6, duplicateLines: 0, importNote: '3 行单价为文本格式导致解析异常，人工修正后导入' },
  { revisionNo: 'LR-0003', status: '已生效', kind: '客户修订', lineCount: 91, totalAmount: 49760, receivedOn: '2026-08-19', diffNote: '较 LR-0002 删除 5 行陶瓷制品，金额下降 1,620 USD', errorLines: 0, missingLines: 0, duplicateLines: 0, importNote: '全部行通过校验' },
  { revisionNo: 'LR-0004', status: '待确认', kind: '初始清单', lineCount: 42, totalAmount: 18930, receivedOn: '2026-08-08', diffNote: '首版，等待客户确认型号口径', errorLines: 1, missingLines: 9, duplicateLines: 1, importNote: '9 行缺电压参数，影响 NCM 判定，已回问客户' },
  { revisionNo: 'LR-0005', status: '映射中', kind: '初始清单', lineCount: 77, totalAmount: 34210, receivedOn: '2026-09-01', diffNote: '首版，字段映射进行中', errorLines: 0, missingLines: 12, duplicateLines: 0, importNote: '客户表头为葡语，正在映射到标准字段' },
  { revisionNo: 'LR-0006', status: '解析失败', kind: '初始清单', lineCount: 0, totalAmount: 0, receivedOn: '2026-09-02', diffNote: '未生成有效行', errorLines: 63, missingLines: 0, duplicateLines: 0, importNote: 'PDF 为扫描件且倾斜，无法结构化，已要求客户补 Excel' },
  { revisionNo: 'LR-0007', status: '已生效', kind: '最终装箱单', lineCount: 118, totalAmount: 84990, receivedOn: '2026-08-18', diffNote: '较 LR-0001 少 10 行、总额少 1,430 USD，触发 NCM 与报价重算', errorLines: 0, missingLines: 0, duplicateLines: 0, importNote: '仓库封柜后交接，作为申报与结算依据' },
  { revisionNo: 'LR-0008', status: '已上传', kind: '客户修订', lineCount: 65, totalAmount: 27840, receivedOn: '2026-09-03', diffNote: '待与 LR-0004 逐行比对', errorLines: 0, missingLines: 3, duplicateLines: 0, importNote: '刚上传，尚未开始映射' },
  { revisionNo: 'LR-0009', status: '已生效', kind: '初始清单', lineCount: 54, totalAmount: 61250, receivedOn: '2026-07-14', diffNote: '首版并直接生效', errorLines: 0, missingLines: 1, duplicateLines: 0, importNote: '1 行缺净重，客户当日补齐' },
  { revisionNo: 'LR-0010', status: '已生效', kind: '客户修订', lineCount: 49, totalAmount: 57180, receivedOn: '2026-07-22', diffNote: '较 LR-0009 删 5 行电动工具，客户改为下一柜再走', errorLines: 0, missingLines: 0, duplicateLines: 0, importNote: '修订版生效，旧版本保留只读' },
  { revisionNo: 'LR-0011', status: '待确认', kind: '最终装箱单', lineCount: 47, totalAmount: 56010, receivedOn: '2026-08-29', diffNote: '与 LR-0010 差 2 行数量，等待老板确认是否重审', errorLines: 0, missingLines: 0, duplicateLines: 2, importNote: '两行同型号分开装箱，需合并口径' },
  { revisionNo: 'LR-0012', status: '已生效', kind: '初始清单', lineCount: 83, totalAmount: 72640, receivedOn: '2026-08-25', diffNote: '第三版清单，客户确认为准', errorLines: 2, missingLines: 0, duplicateLines: 0, importNote: '2 行 HS 编码位数不足，已由产品分析补正' },
]);

fill('ProductItem', [
  { itemNo: 'PI-0001', ncmStatus: '已确认', productName: '碳钢活动扳手 250mm', model: 'AW-250', material: '碳钢镀铬', quantity: 2400, unitPrice: 3.85, ncmCode: '8204.12.00', ncmSource: '商品库复用', declarationScope: '需报关申报', excludeReason: '', certRequired: false },
  { itemNo: 'PI-0002', ncmStatus: '已确认', productName: '棘轮套筒组套 46 件', model: 'RS-46', material: '铬钒钢', quantity: 800, unitPrice: 12.4, ncmCode: '8204.20.00', ncmSource: '商品库复用', declarationScope: '需报关申报', excludeReason: '', certRequired: false },
  { itemNo: 'PI-0003', ncmStatus: '官方校验', productName: '无刷角磨机 900W', model: 'AG-900B', material: '工程塑料 + 铝合金', quantity: 600, unitPrice: 26.9, ncmCode: '8467.29.91', ncmSource: 'AI 候选 + 人工确认', declarationScope: '需报关申报', excludeReason: '', certRequired: true },
  { itemNo: 'PI-0004', ncmStatus: '核实中', productName: '便携式蓝牙测距仪', model: 'LD-60', material: 'ABS 外壳', quantity: 350, unitPrice: 18.6, ncmCode: '9015.30.00', ncmSource: 'AI 候选 + 人工确认', declarationScope: '待确认', excludeReason: '', certRequired: true },
  { itemNo: 'PI-0005', ncmStatus: '待核实', productName: '不锈钢厨房挂杆套装', model: 'KH-120', material: '304 不锈钢', quantity: 1500, unitPrice: 4.2, ncmCode: '', ncmSource: '待定', declarationScope: '待确认', excludeReason: '', certRequired: false },
  { itemNo: 'PI-0006', ncmStatus: '待补资料', productName: '陶瓷釉面装饰盘', model: 'CP-30', material: '陶瓷', quantity: 900, unitPrice: 2.75, ncmCode: '', ncmSource: '待定', declarationScope: '待确认', excludeReason: '', certRequired: false },
  { itemNo: 'PI-0007', ncmStatus: '认证缺失阻断', productName: '家用电煮锅 1.5L', model: 'EC-15', material: '不锈钢内胆', quantity: 700, unitPrice: 9.8, ncmCode: '8516.60.00', ncmSource: 'AI 候选 + 人工确认', declarationScope: '需报关申报', excludeReason: '', certRequired: true },
  { itemNo: 'PI-0008', ncmStatus: '核实后仍无法确定', productName: '多功能组合工具（含刀片与电子模块）', model: 'MT-9X', material: '混合材质', quantity: 240, unitPrice: 15.3, ncmCode: '', ncmSource: 'AI 候选 + 人工确认', declarationScope: '待确认', excludeReason: '', certRequired: true },
  { itemNo: 'PI-0009', ncmStatus: '已确认', productName: '随柜赠送的纸质产品目录', model: 'CAT-2026', material: '铜版纸', quantity: 500, unitPrice: 0.35, ncmCode: '4911.10.00', ncmSource: '商品库复用', declarationScope: '不纳入申报', excludeReason: '随货宣传品，无商业价值且客户不销售，附形式发票说明', certRequired: false },
  { itemNo: 'PI-0010', ncmStatus: '已确认', productName: '光伏支架铝型材 3m', model: 'PV-AL30', material: '6063 铝合金', quantity: 3200, unitPrice: 7.6, ncmCode: '7604.29.20', ncmSource: '商品库复用', declarationScope: '需报关申报', excludeReason: '', certRequired: false },
  { itemNo: 'PI-0011', ncmStatus: '官方校验', productName: '滴灌带 16mm（农业用）', model: 'DL-16', material: 'PE', quantity: 12000, unitPrice: 0.42, ncmCode: '8424.82.21', ncmSource: 'AI 候选 + 人工确认', declarationScope: '需报关申报', excludeReason: '', certRequired: true },
  { itemNo: 'PI-0012', ncmStatus: '已确认', productName: '一次性医用检查手套（丁腈）', model: 'NG-100', material: '丁腈橡胶', quantity: 20000, unitPrice: 0.06, ncmCode: '4015.19.00', ncmSource: '商品库复用', declarationScope: '需报关申报', excludeReason: '', certRequired: true },
]);

fill('CertAsset', [
  { certNo: 'CERT-0001', status: '已有效', agency: 'INMETRO', lpcoNote: '不涉及 LPCO；按 INMETRO 强制认证目录执行', goodsKind: '工业品', holder: 'Ningbo Powertools Co., Ltd.', scopeDesc: '角磨机 AG-900B 全系列', issuedOn: '2025-04-10', validUntil: '2028-04-09', evidenceNote: '证书原件 PDF 存客户档案 / CERT/2025/INM-0417' },
  { certNo: 'CERT-0002', status: '已有效', agency: 'ANATEL', lpcoNote: '无线模块需 LPCO 前置审批，已随报关资料交接', goodsKind: '电子与通信', holder: 'Shenzhen Laser Instruments Ltd.', scopeDesc: '蓝牙测距仪 LD-60（2.4GHz 模块）', issuedOn: '2026-01-22', validUntil: '2029-01-21', evidenceNote: 'ANATEL homologação 编号 01234-26-01234' },
  { certNo: 'CERT-0003', status: '办理中', agency: 'INMETRO', lpcoNote: '认证完成前不可放行，本柜暂缓电煮锅', goodsKind: '工业品', holder: 'Zhongshan Home Appliance Co., Ltd.', scopeDesc: '电煮锅 EC-15（220V）', issuedOn: '2026-06-05', validUntil: '2027-06-04', evidenceNote: '实验室测试中，预计 45 天出结果' },
  { certNo: 'CERT-0004', status: '需要认证', agency: 'ANVISA', lpcoNote: '需 LPCO + 进口许可，装运前须完成注册', goodsKind: '医疗器械与食品接触', holder: 'Vida Saúde Equipamentos Ltda.', scopeDesc: '一次性医用检查手套', issuedOn: '2026-08-14', validUntil: '2027-08-13', evidenceNote: '已提交注册申请，等待 ANVISA 受理号' },
  { certNo: 'CERT-0005', status: '待判定', agency: 'MAPA / Vigiagro', lpcoNote: '需确认是否属于植物检疫范围；如是则需 LPCO 与装运前熏蒸证明', goodsKind: '农业、植物、动物及食品', holder: 'Agro Cerrado Insumos Ltda.', scopeDesc: '滴灌带与配件（是否含植物性包装材料待确认）', issuedOn: '2026-09-01', validUntil: '2027-09-01', evidenceNote: '已向 Vigiagro 咨询，等待书面答复' },
  { certNo: 'CERT-0006', status: '已过期', agency: 'INMETRO', lpcoNote: '过期证书不可复用，需重新认证', goodsKind: '工业品', holder: 'Jiangsu Hardware Group', scopeDesc: '手动工具组套（2021 版目录）', issuedOn: '2021-03-18', validUntil: '2024-03-17', evidenceNote: '旧证书归档，历史订单继续使用当时快照' },
  { certNo: 'CERT-0007', status: '不适用', agency: '其他', lpcoNote: '无监管要求', goodsKind: '工业品', holder: 'Ferragens Andrade Ltda.', scopeDesc: '活动扳手、套筒等非强制认证类手动工具', issuedOn: '2026-08-04', validUntil: '2030-08-03', evidenceNote: '产品分析判定不属于强制认证目录，附判定说明' },
  { certNo: 'CERT-0008', status: '已有效', agency: 'ANATEL', lpcoNote: '模块级证书可复用于同模块整机', goodsKind: '电子与通信', holder: 'Espressif Systems (Shanghai) Co., Ltd.', scopeDesc: 'Wi-Fi/BLE 模组 ESP32-C3（供多款整机复用）', issuedOn: '2025-09-30', validUntil: '2030-09-29', evidenceNote: '模块证书复用需在报价中注明整机型号' },
  { certNo: 'CERT-0009', status: '办理中', agency: 'ANVISA', lpcoNote: '食品接触材料需注册，LPCO 随后申请', goodsKind: '医疗器械与食品接触', holder: 'Casa & Cia Utilidades S.A.', scopeDesc: '不锈钢厨房用具（食品接触面）', issuedOn: '2026-07-11', validUntil: '2027-07-10', evidenceNote: '材质报告已提交，等待技术审评' },
  { certNo: 'CERT-0010', status: '已有效', agency: 'INMETRO', lpcoNote: '无', goodsKind: '工业品', holder: 'Solar Nordeste Energia Ltda.', scopeDesc: '光伏支架结构件（自愿性认证）', issuedOn: '2026-02-27', validUntil: '2029-02-26', evidenceNote: '自愿认证，用于客户端投标资料' },
  { certNo: 'CERT-0011', status: '需要认证', agency: 'INMETRO', lpcoNote: '装运前须取得认证编号，否则不得发货', goodsKind: '工业品', holder: 'Zhejiang Garden Tools Co., Ltd.', scopeDesc: '电动绿篱机（220V）', issuedOn: '2026-08-30', validUntil: '2027-08-29', evidenceNote: '已选定实验室，样品寄送中' },
  { certNo: 'CERT-0012', status: '待判定', agency: '其他', lpcoNote: '待确认是否涉及 IBAMA 或其他机构', goodsKind: '其他', holder: 'Mundi Ferramentas EIRELI', scopeDesc: '含锂电池的手持工具（运输与监管边界待定）', issuedOn: '2026-08-28', validUntil: '2027-08-27', evidenceNote: '等待客户提供电池 UN38.3 报告' },
]);

fill('PortScenario', [
  { scenarioNo: 'PS-0001', port: '桑托斯港 (Santos)', terminal: 'BTP — Brasil Terminal Portuário', declaredValueRef: 462800, taxTotal: 174900, terminalCost: 18600, recommended: true, chosenReason: '综合税费与码头成本最低，且客户仓库在 SP，内陆运费最短', dataFetchedAt: '2026-08-14T03:20:00.000Z' },
  { scenarioNo: 'PS-0002', port: '巴拉那瓜港 (Paranaguá)', terminal: 'TCP — Terminal de Contêineres de Paranaguá', declaredValueRef: 462800, taxTotal: 176300, terminalCost: 16400, recommended: false, chosenReason: '码头费更低但内陆运输多 620km，综合更贵', dataFetchedAt: '2026-08-14T03:22:00.000Z' },
  { scenarioNo: 'PS-0003', port: '伊塔雅伊港 (Itajaí)', terminal: 'Portonave', declaredValueRef: 268400, taxTotal: 101700, terminalCost: 12900, recommended: true, chosenReason: '客户在 SC，免柜期 14 天优于其他两个方案', dataFetchedAt: '2026-08-16T05:41:00.000Z' },
  { scenarioNo: 'PS-0004', port: '桑托斯港 (Santos)', terminal: 'Santos Brasil — Tecon Santos', declaredValueRef: 268400, taxTotal: 100900, terminalCost: 15800, recommended: false, chosenReason: '税费略低但堆存费高，且当周拥堵', dataFetchedAt: '2026-08-16T05:44:00.000Z' },
  { scenarioNo: 'PS-0005', port: '纳韦甘蒂斯港 (Navegantes)', terminal: 'Portonave — Navegantes', declaredValueRef: 519600, taxTotal: 195400, terminalCost: 17200, recommended: true, chosenReason: '家具配件走 SC 清关经验成熟，查验率低', dataFetchedAt: '2026-08-19T02:05:00.000Z' },
  { scenarioNo: 'PS-0006', port: '里约热内卢港 (Rio de Janeiro)', terminal: 'ICTSI Rio', declaredValueRef: 137500, taxTotal: 52800, terminalCost: 11300, recommended: false, chosenReason: '客户在 RJ 但船期少，ETA 晚 11 天', dataFetchedAt: '2026-08-29T08:33:00.000Z' },
  { scenarioNo: 'PS-0007', port: '桑托斯港 (Santos)', terminal: 'DP World Santos', declaredValueRef: 137500, taxTotal: 52100, terminalCost: 13700, recommended: true, chosenReason: '船期密集，可赶上客户圣诞季备货', dataFetchedAt: '2026-08-29T08:36:00.000Z' },
  { scenarioNo: 'PS-0008', port: '巴拉那瓜港 (Paranaguá)', terminal: 'TCP — Terminal de Contêineres de Paranaguá', declaredValueRef: 391200, taxTotal: 148600, terminalCost: 15100, recommended: true, chosenReason: '电动工具历史查验记录良好，且客户接受 PR 清关', dataFetchedAt: '2026-08-21T04:12:00.000Z' },
  { scenarioNo: 'PS-0009', port: '桑托斯港 (Santos)', terminal: 'BTP — Brasil Terminal Portuário', declaredValueRef: 76300, taxTotal: 31200, terminalCost: 9800, recommended: true, chosenReason: '医疗类货物需 ANVISA 联检，Santos 通道最成熟', dataFetchedAt: '2026-08-26T06:50:00.000Z' },
  { scenarioNo: 'PS-0010', port: '伊塔雅伊港 (Itajaí)', terminal: 'Itajaí — APM Terminals', declaredValueRef: 76300, taxTotal: 31600, terminalCost: 10400, recommended: false, chosenReason: 'ANVISA 现场审核排期长，本单不采用', dataFetchedAt: '2026-08-26T06:53:00.000Z' },
  { scenarioNo: 'PS-0011', port: '桑托斯港 (Santos)', terminal: 'Santos Brasil — Tecon Santos', declaredValueRef: 214700, taxTotal: 83100, terminalCost: 14200, recommended: true, chosenReason: '农业货物 Vigiagro 查验点在 Santos，避免二次转运', dataFetchedAt: '2026-09-04T01:15:00.000Z' },
  { scenarioNo: 'PS-0012', port: '纳韦甘蒂斯港 (Navegantes)', terminal: 'Portonave — Navegantes', declaredValueRef: 214700, taxTotal: 84400, terminalCost: 13100, recommended: false, chosenReason: '码头便宜但无 Vigiagro 查验点，需转运', dataFetchedAt: '2026-09-04T01:18:00.000Z' },
]);

fill('QuoteVersion', [
  { quoteNo: 'QT-0001', previousTotal: 0, changeReason: '初版：按 LR-0001 与桑托斯方案首次报价', status: '已被客户接受', fxRate: 5.42, costTotal: 512400, customerTotal: 604600, sourceFetchedAt: '2026-08-14T03:20:00.000Z', validUntil: '2026-08-28', reviewNote: '老板复核通过：码头方案与商品核实齐全', customerConfirmChannel: '微信文字确认 + 截图存档（2026-08-16 10:24）' },
  { quoteNo: 'QT-0002', previousTotal: 0, changeReason: '初版：按 LR-0002 首次报价', status: '已被新版本替代', fxRate: 5.38, costTotal: 508900, customerTotal: 598200, sourceFetchedAt: '2026-08-10T02:40:00.000Z', validUntil: '2026-08-24', reviewNote: '汇率与码头费用刷新后作废', customerConfirmChannel: '' },
  { quoteNo: 'QT-0003', previousTotal: 0, changeReason: '清单改版并刷新码头数据后重出', status: '已批准', fxRate: 5.45, costTotal: 342700, customerTotal: 401300, sourceFetchedAt: '2026-08-19T02:05:00.000Z', validUntil: '2026-09-02', reviewNote: '两关均通过，可生成对外 PDF', customerConfirmChannel: '' },
  { quoteNo: 'QT-0004', previousTotal: 0, changeReason: '初版：按 LR-0010 首次报价', status: '已发送客户', fxRate: 5.41, costTotal: 289600, customerTotal: 339800, sourceFetchedAt: '2026-08-21T04:12:00.000Z', validUntil: '2026-09-04', reviewNote: '已批准并由销售发出，等待客户确认', customerConfirmChannel: 'WhatsApp 发送 PDF（2026-08-22 09:11），未回复' },
  { quoteNo: 'QT-0005', previousTotal: 0, changeReason: '初版：手动工具补单首次报价', status: '待老板正式审批', fxRate: 5.47, costTotal: 176300, customerTotal: 208900, sourceFetchedAt: '2026-08-26T06:50:00.000Z', validUntil: '2026-09-09', reviewNote: '资料复核已通过，等待正式审批', customerConfirmChannel: '' },
  { quoteNo: 'QT-0006', previousTotal: 0, changeReason: '初版：农业配件首次报价', status: '待老板资料复核', fxRate: 5.44, costTotal: 231800, customerTotal: 272400, sourceFetchedAt: '2026-09-04T01:15:00.000Z', validUntil: '2026-09-18', reviewNote: '', customerConfirmChannel: '' },
  { quoteNo: 'QT-0007', previousTotal: 0, changeReason: '客户压价后调低服务费重出', status: '已退回', fxRate: 5.39, costTotal: 118400, customerTotal: 128900, sourceFetchedAt: '2026-08-29T08:36:00.000Z', validUntil: '2026-09-12', reviewNote: '退回：毛利率 8.1% 低于底线，且未附码头选择理由', customerConfirmChannel: '' },
  { quoteNo: 'QT-0008', previousTotal: 0, changeReason: '初版：杂货试单首次报价', status: '草稿', fxRate: 5.46, costTotal: 94200, customerTotal: 112700, sourceFetchedAt: '2026-09-05T02:30:00.000Z', validUntil: '2026-09-19', reviewNote: '', customerConfirmChannel: '' },
  { quoteNo: 'QT-0009', previousTotal: 0, changeReason: '初版：渔具整柜首次报价', status: '已过期', fxRate: 5.33, costTotal: 205100, customerTotal: 243600, sourceFetchedAt: '2026-07-02T03:10:00.000Z', validUntil: '2026-07-16', reviewNote: '客户未在有效期内确认，费用来源已过期', customerConfirmChannel: '邮件发送（2026-07-03），客户未回复' },
  { quoteNo: 'QT-0010', previousTotal: 537400, changeReason: '客户删减 5 行电动工具，按 LR-0010 重出', status: '已被客户接受', fxRate: 5.40, costTotal: 463900, customerTotal: 548200, sourceFetchedAt: '2026-07-15T05:25:00.000Z', validUntil: '2026-07-29', reviewNote: '老板正式审批通过并已生成对外 PDF', customerConfirmChannel: '邮件确认版本 QT-0010（2026-07-18 14:02）' },
  { quoteNo: 'QT-0011', previousTotal: 0, changeReason: '初版：按 LR-0009 首次报价', status: '已被新版本替代', fxRate: 5.36, costTotal: 455200, customerTotal: 537400, sourceFetchedAt: '2026-07-10T04:05:00.000Z', validUntil: '2026-07-24', reviewNote: '客户删减 5 行后重出版本', customerConfirmChannel: '' },
  { quoteNo: 'QT-0012', previousTotal: 0, changeReason: '圣诞季急单，按当日汇率重出', status: '已批准', fxRate: 5.43, costTotal: 387600, customerTotal: 452800, sourceFetchedAt: '2026-08-27T07:40:00.000Z', validUntil: '2026-09-10', reviewNote: '急单，老板当日完成两关审批', customerConfirmChannel: '' },
  { quoteNo: 'QT-0013', previousTotal: 0, changeReason: '初版：光伏支架首次报价', status: '已发送客户', fxRate: 5.42, costTotal: 142900, customerTotal: 169700, sourceFetchedAt: '2026-08-30T02:55:00.000Z', validUntil: '2026-09-13', reviewNote: '', customerConfirmChannel: '微信发送 PDF（2026-08-31 08:40）' },
  { quoteNo: 'QT-0014', previousTotal: 0, changeReason: '初版：医疗耗材首次报价', status: '待老板资料复核', fxRate: 5.48, costTotal: 67300, customerTotal: 79800, sourceFetchedAt: '2026-09-05T06:15:00.000Z', validUntil: '2026-09-19', reviewNote: '', customerConfirmChannel: '' },
  { quoteNo: 'QT-0015', previousTotal: 598200, changeReason: '汇率由 5.38 调到 5.44，费用来源刷新后重出', status: '已退回', fxRate: 5.44, costTotal: 312500, customerTotal: 356100, sourceFetchedAt: '2026-08-20T03:33:00.000Z', validUntil: '2026-09-03', reviewNote: '退回：两行商品 NCM 仍为待核实，不满足可发送门禁', customerConfirmChannel: '' },
  { quoteNo: 'QT-0016', previousTotal: 0, changeReason: '初版：家居混柜首次报价', status: '草稿', fxRate: 5.45, costTotal: 158700, customerTotal: 187300, sourceFetchedAt: '2026-09-05T08:02:00.000Z', validUntil: '2026-09-19', reviewNote: '', customerConfirmChannel: '' },
  { quoteNo: 'QT-0017', previousTotal: 0, changeReason: '初版：客户放弃前的唯一版本', status: '已过期', fxRate: 5.31, costTotal: 88600, customerTotal: 103400, sourceFetchedAt: '2026-06-20T01:45:00.000Z', validUntil: '2026-07-04', reviewNote: '客户放弃该业务', customerConfirmChannel: '' },
  { quoteNo: 'QT-0018', previousTotal: 0, changeReason: '初版：第三版清单对应的首次报价', status: '待老板正式审批', fxRate: 5.46, costTotal: 274800, customerTotal: 322900, sourceFetchedAt: '2026-09-03T04:20:00.000Z', validUntil: '2026-09-17', reviewNote: '资料复核通过，等待正式审批（客户催单）', customerConfirmChannel: '' },
]);

fill('ImportOrder', [
  { orderNo: 'ORD-0001', status: '执行中', port: '桑托斯港 (Santos)', etd: '2026-08-24', eta: '2026-10-02', finalPackingAdopted: true, shipmentLocked: true, blockNote: '' },
  { orderNo: 'ORD-0002', status: '待结算', port: '巴拉那瓜港 (Paranaguá)', etd: '2026-07-28', eta: '2026-09-04', finalPackingAdopted: true, shipmentLocked: true, blockNote: '' },
  { orderNo: 'ORD-0003', status: '已归档', port: '伊塔雅伊港 (Itajaí)', etd: '2026-05-19', eta: '2026-06-27', finalPackingAdopted: true, shipmentLocked: true, blockNote: '' },
  { orderNo: 'ORD-0004', status: '已确认', port: '桑托斯港 (Santos)', etd: '2026-09-18', eta: '2026-10-26', finalPackingAdopted: false, shipmentLocked: false, blockNote: '等待客户支付 30% 预付款后订舱' },
  { orderNo: 'ORD-0005', status: '结算阻断', port: '纳韦甘蒂斯港 (Navegantes)', etd: '2026-06-30', eta: '2026-08-07', finalPackingAdopted: true, shipmentLocked: true, blockNote: '码头堆存费发票未到，实际费用不齐，暂不进入最终结算' },
  { orderNo: 'ORD-0006', status: '暂停', port: '里约热内卢港 (Rio de Janeiro)', etd: '2026-08-12', eta: '2026-09-20', finalPackingAdopted: false, shipmentLocked: false, blockNote: '客户要求暂停，等待其巴西端仓库腾空' },
  { orderNo: 'ORD-0007', status: '已取消', port: '伊塔雅伊港 (Itajaí)', etd: '2026-07-05', eta: '2026-08-13', finalPackingAdopted: false, shipmentLocked: false, blockNote: '客户改为本地采购，订单取消，已收预付款转下一单' },
  { orderNo: 'ORD-0008', status: '执行中', port: '桑托斯港 (Santos)', etd: '2026-09-02', eta: '2026-10-11', finalPackingAdopted: true, shipmentLocked: true, blockNote: '' },
  { orderNo: 'ORD-0009', status: '已归档', port: '巴拉那瓜港 (Paranaguá)', etd: '2026-04-14', eta: '2026-05-23', finalPackingAdopted: true, shipmentLocked: true, blockNote: '' },
  { orderNo: 'ORD-0010', status: '待结算', port: '纳韦甘蒂斯港 (Navegantes)', etd: '2026-07-11', eta: '2026-08-19', finalPackingAdopted: true, shipmentLocked: true, blockNote: '' },
  { orderNo: 'ORD-0011', status: '已确认', port: '桑托斯港 (Santos)', etd: '2026-09-25', eta: '2026-11-02', finalPackingAdopted: false, shipmentLocked: false, blockNote: '一行商品 INMETRO 认证办理中，发货前须完成' },
  { orderNo: 'ORD-0012', status: '执行中', port: '巴拉那瓜港 (Paranaguá)', etd: '2026-08-29', eta: '2026-10-06', finalPackingAdopted: true, shipmentLocked: true, blockNote: '' },
]);

fill('Shipment', [
  { shipmentNo: 'SHP-0001', status: '在途', rateFrozenAt: '2026-08-20T02:10:00.000Z', fxAtBooking: 5.42, carrier: 'Maersk', bookingNo: 'MAEU-2608-77412', rateAmount: 2380, rateValidUntil: '2026-08-31', blNumber: 'MAEU241800931', containerNo: 'MSKU7841203', containerType: '40HQ', sealNo: 'BR8841207', externalAlias: 'AND-2608-A', etd: '2026-08-24', eta: '2026-10-02' },
  { shipmentNo: 'SHP-0002', status: '已到港', rateFrozenAt: '2026-07-24T03:30:00.000Z', fxAtBooking: 5.38, carrier: 'MSC', bookingNo: 'MEDU-2607-33108', rateAmount: 2140, rateValidUntil: '2026-08-15', blNumber: 'MEDUJS274150', containerNo: 'MSCU4417820', containerType: '40GP', sealNo: 'BR7730415', externalAlias: 'CC-2607-B', etd: '2026-07-28', eta: '2026-09-04' },
  { shipmentNo: 'SHP-0003', status: '已到港', rateFrozenAt: '2026-05-15T01:20:00.000Z', fxAtBooking: 5.29, carrier: 'CMA CGM', bookingNo: 'CMDU-2605-11947', rateAmount: 1980, rateValidUntil: '2026-06-30', blNumber: 'CMDUSHA0918733', containerNo: 'CMAU6620144', containerType: '20GP', sealNo: 'BR6612840', externalAlias: 'ES-2605-C', etd: '2026-05-19', eta: '2026-06-27' },
  { shipmentNo: 'SHP-0004', status: '待订舱',  carrier: 'Hapag-Lloyd', bookingNo: 'HLCU-2609-77201', rateAmount: 2460, rateValidUntil: '2026-12-20', blNumber: '', containerNo: '', containerType: '40HQ', sealNo: '', externalAlias: '', etd: '2026-09-18', eta: '2026-10-26' },
  { shipmentNo: 'SHP-0005', status: '已订舱', rateFrozenAt: '2026-09-21T04:05:00.000Z', fxAtBooking: 5.46, carrier: 'Maersk', bookingNo: 'MAEU-2609-80233', rateAmount: 2510, rateValidUntil: '2026-09-30', blNumber: '', containerNo: '', containerType: '40GP', sealNo: '', externalAlias: 'SN-2609-D', etd: '2026-09-25', eta: '2026-11-02' },
  { shipmentNo: 'SHP-0006', status: '待装柜', rateFrozenAt: '2026-09-24T06:40:00.000Z', fxAtBooking: 5.44, carrier: 'MSC', bookingNo: 'MEDU-2609-41260', rateAmount: 2295, rateValidUntil: '2026-09-28', blNumber: '', containerNo: 'MSCU5583091', containerType: '40HQ', sealNo: '', externalAlias: '', etd: '2026-09-29', eta: '2026-11-06' },
  { shipmentNo: 'SHP-0007', status: '已装柜', rateFrozenAt: '2026-09-25T02:55:00.000Z', fxAtBooking: 5.45, carrier: 'COSCO', bookingNo: 'COSU-2609-55178', rateAmount: 2205, rateValidUntil: '2026-09-26', blNumber: 'COSU6398441207', containerNo: 'CSNU8830471', containerType: '40GP', sealNo: 'BR9920318', externalAlias: 'LB-2609-E', etd: '2026-09-30', eta: '2026-11-08' },
  { shipmentNo: 'SHP-0008', status: '甩柜', rateFrozenAt: '2026-08-26T07:15:00.000Z', fxAtBooking: 5.41, carrier: 'CMA CGM', bookingNo: 'CMDU-2608-29910', rateAmount: 2180, rateValidUntil: '2026-09-05', blNumber: '', containerNo: 'CMAU7104582', containerType: '40HQ', sealNo: 'BR8830127', externalAlias: '', etd: '2026-08-31', eta: '2026-10-09' },
  { shipmentNo: 'SHP-0009', status: '延误', rateFrozenAt: '2026-07-07T05:50:00.000Z', fxAtBooking: 5.36, carrier: 'Hapag-Lloyd', bookingNo: 'HLCU-2607-63044', rateAmount: 2060, rateValidUntil: '2026-08-10', blNumber: 'HLCUSH2408417', containerNo: 'HLXU3320798', containerType: '20GP', sealNo: 'BR7719203', externalAlias: 'TP-2607-F', etd: '2026-07-11', eta: '2026-08-19' },
  { shipmentNo: 'SHP-0010', status: '在途', rateFrozenAt: '2026-08-28T03:25:00.000Z', fxAtBooking: 5.43, carrier: 'MSC', bookingNo: 'MEDU-2609-70551', rateAmount: 2420, rateValidUntil: '2026-09-15', blNumber: 'MEDUJS391044', containerNo: 'MSCU6641907', containerType: '40HQ', sealNo: 'BR9017744', externalAlias: 'AND-2609-G', etd: '2026-09-02', eta: '2026-10-11' },
  { shipmentNo: 'SHP-0011', status: '已到港', rateFrozenAt: '2026-04-09T02:35:00.000Z', fxAtBooking: 5.24, carrier: 'COSCO', bookingNo: 'COSU-2604-18820', rateAmount: 1890, rateValidUntil: '2026-05-10', blNumber: 'COSU6291177403', containerNo: 'CSNU7719044', containerType: '40GP', sealNo: 'BR5540118', externalAlias: 'BV-2604-H', etd: '2026-04-14', eta: '2026-05-23' },
  { shipmentNo: 'SHP-0012', status: '在途', rateFrozenAt: '2026-08-25T08:10:00.000Z', fxAtBooking: 5.42, carrier: 'Maersk', bookingNo: 'MAEU-2608-91077', rateAmount: 2340, rateValidUntil: '2026-09-08', blNumber: 'MAEU241902288', containerNo: 'MSKU8830177', containerType: '40HQ', sealNo: 'BR9104477', externalAlias: 'CC-2608-I', etd: '2026-08-29', eta: '2026-10-06' },
  { shipmentNo: 'SHP-0013', status: '待订舱',  carrier: 'Evergreen', bookingNo: 'EGLV-2608-30119', rateAmount: 2280, rateValidUntil: '2026-08-22', blNumber: '', containerNo: '', containerType: '20GP', sealNo: '', externalAlias: '', etd: '2026-10-06', eta: '2026-11-14' },
  { shipmentNo: 'SHP-0014', status: '已订舱', rateFrozenAt: '2026-10-05T01:45:00.000Z', fxAtBooking: 5.47, carrier: 'ONE', bookingNo: 'ONEY-2609-30416', rateAmount: 2395, rateValidUntil: '2026-10-02', blNumber: '', containerNo: '', containerType: '40HQ', sealNo: '', externalAlias: 'VS-2609-J', etd: '2026-10-09', eta: '2026-11-17' },
  { shipmentNo: 'SHP-0015', status: '已装柜', rateFrozenAt: '2026-06-26T04:20:00.000Z', fxAtBooking: 5.33, carrier: 'MSC', bookingNo: 'MEDU-2606-22087', rateAmount: 2150, rateValidUntil: '2026-07-05', blNumber: 'MEDUJS118902', containerNo: 'MSCU3390188', containerType: '40GP', sealNo: 'BR6641029', externalAlias: 'MF-2606-K', etd: '2026-06-30', eta: '2026-08-07' },
  { shipmentNo: 'SHP-0016', status: '待装柜', rateFrozenAt: '2026-09-30T03:15:00.000Z', fxAtBooking: 5.46, carrier: 'CMA CGM', bookingNo: 'CMDU-2609-64432', rateAmount: 2270, rateValidUntil: '2026-10-01', blNumber: '', containerNo: 'CMAU9917033', containerType: '40HQ', sealNo: '', externalAlias: '', etd: '2026-10-04', eta: '2026-11-12' },
]);

fill('DeclarationList', [
  { declNo: 'DL-0001', status: '已导出线下交接', itemCount: 118, generatedOn: '2026-09-20', exportFormat: 'PDF + Excel', handoverTo: 'Despachante Aduaneiro Vasques & Cia', exportedAt: '2026-09-20T11:30:00.000Z', followUpNote: '报关行确认收到，DI 登记中；系统不代表已申报' },
  { declNo: 'DL-0002', status: '已导出线下交接', itemCount: 91, generatedOn: '2026-08-27', exportFormat: 'PDF', handoverTo: 'Comex Log Assessoria Aduaneira', exportedAt: '2026-08-27T09:05:00.000Z', followUpNote: '通道：绿色，已放行（第三方口头反馈，待补证据）' },
  { declNo: 'DL-0003', status: '已生成清单', itemCount: 47, generatedOn: '2026-09-04', exportFormat: 'Excel', handoverTo: 'Despachante Aduaneiro Vasques & Cia', exportedAt: '2026-09-04T02:10:00.000Z', followUpNote: '' },
  { declNo: 'DL-0004', status: '待准备', itemCount: 0, generatedOn: '2026-09-05', exportFormat: 'PDF + Excel', handoverTo: '待指定', exportedAt: '2026-09-05T00:00:00.000Z', followUpNote: '最终装箱单尚未采用，暂不可生成' },
  { declNo: 'DL-0005', status: '清单失效待重生', itemCount: 83, generatedOn: '2026-08-22', exportFormat: 'PDF', handoverTo: 'Comex Log Assessoria Aduaneira', exportedAt: '2026-08-22T13:44:00.000Z', followUpNote: '来源装箱单被新版本替代，本清单失效，须按 LR-0012 重生成' },
  { declNo: 'DL-0006', status: '已导出线下交接', itemCount: 54, generatedOn: '2026-06-12', exportFormat: 'PDF + Excel', handoverTo: 'Trans Aduana Serviços Ltda.', exportedAt: '2026-06-12T10:22:00.000Z', followUpNote: '已放行并提柜，证据存文件区' },
  { declNo: 'DL-0007', status: '已生成清单', itemCount: 65, generatedOn: '2026-09-05', exportFormat: 'PDF', handoverTo: '待指定', exportedAt: '2026-09-05T05:30:00.000Z', followUpNote: '' },
  { declNo: 'DL-0008', status: '待准备', itemCount: 0, generatedOn: '2026-09-05', exportFormat: 'Excel', handoverTo: '待指定', exportedAt: '2026-09-05T00:00:00.000Z', followUpNote: '两行商品申报范围仍为待确认，阻断生成' },
  { declNo: 'DL-0009', status: '已导出线下交接', itemCount: 49, generatedOn: '2026-08-05', exportFormat: 'PDF + Excel', handoverTo: 'Vasques & Cia', exportedAt: '2026-08-05T08:14:00.000Z', followUpNote: '黄色通道，已补交材质报告' },
  { declNo: 'DL-0010', status: '清单失效待重生', itemCount: 42, generatedOn: '2026-08-14', exportFormat: 'PDF', handoverTo: 'Comex Log Assessoria Aduaneira', exportedAt: '2026-08-14T07:55:00.000Z', followUpNote: '一行商品 NCM 重新确认，清单须重生成' },
  { declNo: 'DL-0011', status: '已生成清单', itemCount: 77, generatedOn: '2026-09-05', exportFormat: 'PDF + Excel', handoverTo: 'Trans Aduana Serviços Ltda.', exportedAt: '2026-09-05T06:40:00.000Z', followUpNote: '' },
  { declNo: 'DL-0012', status: '已导出线下交接', itemCount: 128, generatedOn: '2026-05-28', exportFormat: 'PDF + Excel', handoverTo: 'Vasques & Cia', exportedAt: '2026-05-28T09:18:00.000Z', followUpNote: '历史订单，已归档；清单保留原快照' },
]);

fill('DeliveryResult', [
  { resultNo: 'DR-0001', status: '已签收', containerNo: 'CSNU7719044', pickupAt: '2026-05-30T12:20:00.000Z', warehouse: 'Armazém Andrade — Guarulhos (SP)', receivedBy: 'Rodrigo Andrade', damageNote: '', sourceEvidence: '第三方运输公司签收单 PDF + 仓库照片 3 张（2026-05-31）' },
  { resultNo: 'DR-0002', status: '已签收', containerNo: 'CMAU6620144', pickupAt: '2026-07-01T09:45:00.000Z', warehouse: 'CD Eletro Sul — Joinville (SC)', receivedBy: 'Marcos Vinícius Lima', damageNote: '', sourceEvidence: 'WhatsApp 签收照片 + 运输公司回单编号 TR-99412' },
  { resultNo: 'DR-0003', status: '配送中', containerNo: 'MSCU4417820', pickupAt: '2026-09-08T14:10:00.000Z', warehouse: 'CD Casa & Cia — Curitiba (PR)', receivedBy: '待签收', damageNote: '', sourceEvidence: '提柜单据由报关行转发（2026-09-08）' },
  { resultNo: 'DR-0004', status: '已回录提柜', containerNo: 'MSCU3390188', pickupAt: '2026-08-11T07:30:00.000Z', warehouse: '待指定卸货仓（提柜后安排）', receivedBy: '尚未签收', damageNote: '', sourceEvidence: '码头放行单扫描件（第三方提供，2026-08-11）' },
  { resultNo: 'DR-0005', status: '待回录提柜', containerNo: 'MSKU7841203', pickupAt: '2026-10-05T00:00:00.000Z', warehouse: '待指定卸货仓（提柜后安排）', receivedBy: '尚未签收', damageNote: '', sourceEvidence: '尚无第三方回录；不得据此登记为已提柜' },
  { resultNo: 'DR-0006', status: '破损', containerNo: 'HLXU3320798', pickupAt: '2026-08-21T10:05:00.000Z', warehouse: 'CD TecnoPeças — Porto Alegre (RS)', receivedBy: 'Alexandre Pontes', damageNote: '3 箱外包装浸水，内件 12 件电动工具外壳变形', sourceEvidence: '现场照片 8 张 + 运输公司异常记录 OC-2026-441' },
  { resultNo: 'DR-0007', status: '短少', containerNo: 'CSNU8830471', pickupAt: '2026-08-19T11:40:00.000Z', warehouse: 'Armazém Lar Brasil — Contagem (MG)', receivedBy: 'Simone Duarte', damageNote: '实收比装箱单少 2 箱把手配件，已开异常', sourceEvidence: '清点表签字件 + 仓库监控截图（2026-08-19）' },
  { resultNo: 'DR-0008', status: '配送失败', containerNo: 'MSCU5583091', pickupAt: '2026-09-01T08:00:00.000Z', warehouse: 'CD Norte Verde — Manaus (AM)', receivedBy: '未签收', damageNote: '', sourceEvidence: '承运方回单：仓库地址无人接收，货物退回临时仓（2026-09-01）' },
  { resultNo: 'DR-0009', status: '已签收', containerNo: 'MSCU6641907', pickupAt: '2026-10-14T13:25:00.000Z', warehouse: 'Armazém Andrade — Guarulhos (SP)', receivedBy: 'Rodrigo Andrade', damageNote: '', sourceEvidence: '电子签收单 ES-2026-1187' },
  { resultNo: 'DR-0010', status: '配送中', containerNo: 'MSKU8830177', pickupAt: '2026-10-09T09:15:00.000Z', warehouse: 'CD Casa & Cia — Curitiba (PR)', receivedBy: '待签收', damageNote: '', sourceEvidence: '运输公司出车记录 TR-10233' },
  { resultNo: 'DR-0011', status: '待回录提柜', containerNo: 'CMAU7104582', pickupAt: '2026-10-12T00:00:00.000Z', warehouse: '待指定卸货仓（提柜后安排）', receivedBy: '尚未签收', damageNote: '', sourceEvidence: '甩柜后重新配船，提柜时间未定' },
  { resultNo: 'DR-0012', status: '已回录提柜', containerNo: 'CMAU9917033', pickupAt: '2026-11-16T06:50:00.000Z', warehouse: '待指定卸货仓（提柜后安排）', receivedBy: '尚未签收', damageNote: '', sourceEvidence: '报关行提供的 D/O 与提柜凭证（2026-11-16）' },
  { resultNo: 'DR-0013', status: '已签收', containerNo: 'CSNU7719044', pickupAt: '2026-06-02T15:30:00.000Z', warehouse: 'Armazém Boa Vista — Boa Vista (RR)', receivedBy: 'Marcelo Tavares', damageNote: '', sourceEvidence: '历史订单签收单（归档）' },
  { resultNo: 'DR-0014', status: '破损', containerNo: 'MSCU4417820', pickupAt: '2026-09-10T16:05:00.000Z', warehouse: 'CD Casa & Cia — Curitiba (PR)', receivedBy: 'Patrícia Nogueira', damageNote: '1 箱陶瓷制品碎裂 6 件，已按保险流程留证', sourceEvidence: '开箱视频 + 保险公司受理号 SIN-2026-3390' },
]);

fill('Charge', [
  { chargeNo: 'CHG-0001', status: '已批准', name: '海运费（Santos，40HQ）', category: '海运费', direction: '成本', party: '应付供应商', bearer: '客户承担', amount: 12896, purposeNote: '付 Maersk，账号见供应商档案；对应 SHP-0001 采用快照', quoteLineRef: 'QL-FRT-001', occurredAt: '2026-08-24T02:00:00.000Z' },
  { chargeNo: 'CHG-0002', status: '已批准', name: '码头与港杂费（BTP）', category: '码头与港杂', direction: '成本', party: '应付供应商', bearer: '客户承担', amount: 18600, purposeNote: '付 Brasil Terminal Portuário，含 THC 与文件费', quoteLineRef: 'QL-TRM-002', occurredAt: '2026-10-03T09:00:00.000Z' },
  { chargeNo: 'CHG-0003', status: '已批准', name: '进口税费（II/IPI/PIS/COFINS）', category: '税费', direction: '成本', party: '应付供应商', bearer: '客户承担', amount: 174900, purposeNote: '由报关行代缴，凭 DARF 回执入账', quoteLineRef: 'QL-TAX-003', occurredAt: '2026-10-05T11:20:00.000Z' },
  { chargeNo: 'CHG-0004', status: '已批准', name: '清关服务费', category: '清关服务费', direction: '收入', party: '应收客户', bearer: '客户承担', amount: 9800, purposeNote: '向 Ferragens Andrade 收取，含单证与代理服务', quoteLineRef: 'QL-SRV-004', occurredAt: '2026-10-06T08:30:00.000Z' },
  { chargeNo: 'CHG-0005', status: '已批准', name: '国内配送（Santos → Guarulhos）', category: '国内配送', direction: '成本', party: '应付供应商', bearer: '客户承担', amount: 4350, purposeNote: '付 Transportadora Vale Sul，含卸货', quoteLineRef: 'QL-DLV-005', occurredAt: '2026-10-08T14:00:00.000Z' },
  { chargeNo: 'CHG-0006', status: '待老板审批', name: '码头滞期费（免堆期超 6 天）', category: '自定义附加费', direction: '成本', party: '应付供应商', bearer: '内部承担', amount: 5280, purposeNote: '付 Portonave；因我司提柜安排延误，内部承担不转嫁客户', quoteLineRef: '', occurredAt: '2026-09-06T03:10:00.000Z' },
  { chargeNo: 'CHG-0007', status: '待老板审批', name: '客户加急提柜费', category: '自定义附加费', direction: '收入', party: '应收客户', bearer: '客户承担', amount: 3400, purposeNote: '向 Casa & Cia 收取；客户书面要求周末提柜，WhatsApp 确认存档', quoteLineRef: '', occurredAt: '2026-09-05T12:45:00.000Z' },
  { chargeNo: 'CHG-0008', status: '已拒绝', name: '“加快通关”现场费用', category: '自定义附加费', direction: '成本', party: '应付供应商', bearer: '内部承担', amount: 2600, purposeNote: '收款方与用途不清，疑似不当支付，老板拒绝入账', quoteLineRef: '', occurredAt: '2026-09-02T10:00:00.000Z' },
  { chargeNo: 'CHG-0009', status: '已批准', name: '海运费（Paranaguá，40GP）', category: '海运费', direction: '成本', party: '应付供应商', bearer: '客户承担', amount: 11556, purposeNote: '付 MSC，对应 SHP-0002 采用快照', quoteLineRef: 'QL-FRT-009', occurredAt: '2026-07-28T01:30:00.000Z' },
  { chargeNo: 'CHG-0010', status: '已批准', name: '仓储与理货（到港后 5 天）', category: '码头与港杂', direction: '成本', party: '应付供应商', bearer: '客户承担', amount: 3120, purposeNote: '付 TCP Paranaguá，含理货与查验配合', quoteLineRef: 'QL-TRM-010', occurredAt: '2026-09-06T09:40:00.000Z' },
  { chargeNo: 'CHG-0011', status: '已批准', name: '清关服务费（医疗类附加审核）', category: '清关服务费', direction: '收入', party: '应收客户', bearer: '客户承担', amount: 6400, purposeNote: '向 Vida Saúde 收取，含 ANVISA 资料准备', quoteLineRef: 'QL-SRV-011', occurredAt: '2026-09-01T07:15:00.000Z' },
  { chargeNo: 'CHG-0012', status: '待老板审批', name: '装箱差异重算服务费', category: '自定义附加费', direction: '收入', party: '应收客户', bearer: '客户承担', amount: 1800, purposeNote: '向 Lar Brasil 收取；最终装箱单差异导致 NCM 与报价重算，邮件确认存档', quoteLineRef: '', occurredAt: '2026-08-30T05:20:00.000Z' },
]);

fill('Payment', [
  { paymentNo: 'PAY-0001', status: '已收款', kind: '客户预付款', amount: 181380, method: '电汇 TT', dueOn: '2026-08-18', paidOn: '2026-08-17', evidenceNote: '30% 预付款，银行水单 TT-2026-08-1177' },
  { paymentNo: 'PAY-0002', status: '已收款', kind: '客户补款', amount: 423220, method: '电汇 TT', dueOn: '2026-10-10', paidOn: '2026-10-09', evidenceNote: '尾款，凭结算单 STL-0001 收取' },
  { paymentNo: 'PAY-0003', status: '部分收款', kind: '客户预付款', amount: 60000, method: 'PIX', dueOn: '2026-09-10', paidOn: '2026-09-04', evidenceNote: '客户先付 60,000，余款 40,340 承诺 9/12 前补齐' },
  { paymentNo: 'PAY-0004', status: '待收款', kind: '客户补款', amount: 40340, method: 'PIX', dueOn: '2026-09-12', paidOn: '2026-09-16', evidenceNote: '等待客户 PIX 到账' },
  { paymentNo: 'PAY-0005', status: '逾期', kind: '客户补款', amount: 88760, method: 'Boleto', dueOn: '2026-08-25', paidOn: '2026-09-08', evidenceNote: '已逾期 12 天，客服每周跟进，客户承诺月底付清' },
  { paymentNo: 'PAY-0006', status: '待退款', kind: '客户退款', amount: 15200, method: '电汇 TT', dueOn: '2026-09-20', paidOn: '2026-09-24', evidenceNote: '订单取消，预付款扣除已发生费用后退回' },
  { paymentNo: 'PAY-0007', status: '已收款', kind: '客户预付款', amount: 164460, method: '电汇 TT', dueOn: '2026-07-20', paidOn: '2026-07-19', evidenceNote: '30% 预付款，水单 TT-2026-07-0934' },
  { paymentNo: 'PAY-0008', status: '已收款', kind: '供应商付款', amount: 12896, method: '电汇 TT', dueOn: '2026-08-26', paidOn: '2026-08-25', evidenceNote: '付 Maersk 海运费，凭 CHG-0001' },
  { paymentNo: 'PAY-0009', status: '已收款', kind: '供应商付款', amount: 174900, method: 'Boleto', dueOn: '2026-10-07', paidOn: '2026-10-05', evidenceNote: '税费由报关行代缴后报销，凭 DARF 回执' },
  { paymentNo: 'PAY-0010', status: '待收款', kind: '客户预付款', amount: 96840, method: '电汇 TT', dueOn: '2026-09-22', paidOn: '2026-09-26', evidenceNote: '订舱前置条件，未到账不订舱' },
  { paymentNo: 'PAY-0011', status: '部分收款', kind: '客户补款', amount: 120000, method: '电汇 TT', dueOn: '2026-09-15', paidOn: '2026-09-03', evidenceNote: '客户分两笔支付，第一笔 120,000 已到' },
  { paymentNo: 'PAY-0012', status: '已收款', kind: '供应商付款', amount: 4350, method: 'PIX', dueOn: '2026-10-09', paidOn: '2026-10-08', evidenceNote: '付 Transportadora Vale Sul 国内配送费' },
]);

fill('Settlement', [
  { settlementNo: 'STL-0001', status: '已归档', quotedTotal: 598200, receivedTotal: 604600, revenueTotal: 604600, costTotal: 512400, commissionRate: 12, customsActualPrice: 468300, priceSource: '结算当日由报关行提供的海关实际价格（2026-10-12 09:30，DI 2610-4471880）', settledOn: '2026-10-12' },
  { settlementNo: 'STL-0002', status: '已结算', quotedTotal: 401300, receivedTotal: 401300, revenueTotal: 401300, costTotal: 342700, commissionRate: 12, customsActualPrice: 271900, priceSource: '海关实际价格由 Vasques & Cia 提供（2026-09-08 14:10）', settledOn: '2026-09-08' },
  { settlementNo: 'STL-0003', status: '待结算', quotedTotal: 339800, receivedTotal: 180000, revenueTotal: 339800, costTotal: 289600, commissionRate: 10, customsActualPrice: 0, priceSource: '等待结算当日海关实际价格，未取得前不得结算', settledOn: '2026-09-12' },
  { settlementNo: 'STL-0004', status: '结算阻断', quotedTotal: 243600, receivedTotal: 154900, revenueTotal: 243600, costTotal: 205100, commissionRate: 10, customsActualPrice: 168400, priceSource: '价格已取得（2026-08-20），但码头堆存费发票缺失，实际费用不齐', settledOn: '2026-08-20' },
  { settlementNo: 'STL-0005', status: '已归档', quotedTotal: 537400, receivedTotal: 548200, revenueTotal: 548200, costTotal: 463900, commissionRate: 12, customsActualPrice: 402700, priceSource: 'Comex Log 提供（2026-08-22 10:05），含 DI 编号与截图', settledOn: '2026-08-22' },
  { settlementNo: 'STL-0006', status: '已结算', quotedTotal: 187300, receivedTotal: 187300, revenueTotal: 187300, costTotal: 158700, commissionRate: 8, customsActualPrice: 129800, priceSource: '报关行书面回复（2026-09-01 16:40）', settledOn: '2026-09-01' },
  { settlementNo: 'STL-0007', status: '待结算', quotedTotal: 272400, receivedTotal: 120000, revenueTotal: 272400, costTotal: 231800, commissionRate: 10, customsActualPrice: 0, priceSource: '配送尚未签收，价格与实际费用均未齐', settledOn: '2026-09-30' },
  { settlementNo: 'STL-0008', status: '已归档', quotedTotal: 112700, receivedTotal: 112700, revenueTotal: 112700, costTotal: 94200, commissionRate: 8, customsActualPrice: 78900, priceSource: 'Trans Aduana 提供（2026-06-30 11:15）', settledOn: '2026-06-30' },
  { settlementNo: 'STL-0009', status: '结算阻断', quotedTotal: 169700, receivedTotal: 88760, revenueTotal: 169700, costTotal: 142900, commissionRate: 10, customsActualPrice: 0, priceSource: '一笔自定义附加费仍待老板审批，未获批前不得结算', settledOn: '2026-09-15' },
  { settlementNo: 'STL-0010', status: '已结算', quotedTotal: 452800, receivedTotal: 452800, revenueTotal: 452800, costTotal: 387600, commissionRate: 12, customsActualPrice: 331500, priceSource: 'Vasques & Cia 提供（2026-09-05 09:50）', settledOn: '2026-09-05' },
  { settlementNo: 'STL-0011', status: '待结算', quotedTotal: 322900, receivedTotal: 96840, revenueTotal: 322900, costTotal: 274800, commissionRate: 10, customsActualPrice: 0, priceSource: '货物在途，结算日价格尚不可得', settledOn: '2026-10-20' },
  { settlementNo: 'STL-0012', status: '已归档', quotedTotal: 79800, receivedTotal: 79800, revenueTotal: 79800, costTotal: 67300, commissionRate: 8, customsActualPrice: 55200, priceSource: '历史订单归档快照（2026-05-30）', settledOn: '2026-05-30' },
]);

fill('CommunicationLog', [
  { logNo: 'COM-0001', status: '已确认对客口径', channel: '微信', summary: '客户询问能否把两行陶瓷制品并入本柜，并问是否影响 NCM', customerAsk: '希望不加钱并入本柜', commitment: '并柜可行，但需重出报价版本；老板确认不额外收并柜费', nextStep: '报价中心出 QT-0002 的修订版', occurredAt: '2026-08-08T02:15:00.000Z' },
  { logNo: 'COM-0002', status: '已确认对客口径', channel: 'WhatsApp', summary: '客户确认接受 QT-0001 报价版本并要求 8 月底前开船', customerAsk: '8 月 24 日前订舱', commitment: '按 QT-0001 执行，订舱后 24 小时内回传 Booking', nextStep: '物流按 SHP-0001 订舱', occurredAt: '2026-08-16T10:24:00.000Z' },
  { logNo: 'COM-0003', status: '待内部确认', channel: '电话', summary: '客户口头要求把清关服务费降 1,500 BRL', customerAsk: '降价 1,500', commitment: '仅告知会内部评估，未作任何价格承诺', nextStep: '提交老板确认后再回复客户', occurredAt: '2026-09-04T07:30:00.000Z' },
  { logNo: 'COM-0004', status: '口径冲突待老板定案', channel: '微信', summary: '销售告知客户可走 Paranaguá，老板此前已确认走 Santos', customerAsk: '希望走离仓库更近的港口', commitment: '两份说法并存，未对外统一', nextStep: '老板定案后由客服统一回复客户', occurredAt: '2026-08-29T09:05:00.000Z' },
  { logNo: 'COM-0005', status: '已确认对客口径', channel: '邮件', summary: '通知客户最终装箱单少 10 行，需重算报价与申报', customerAsk: '要求说明差异明细', commitment: '提供逐行差异表，并按 LR-0007 重算，价格差异事先告知', nextStep: '重出报价并重走两步审批', occurredAt: '2026-08-19T03:40:00.000Z' },
  { logNo: 'COM-0006', status: '待内部确认', channel: '面谈', summary: '客户在圣保罗办公室提出年度框架价与账期 45 天', customerAsk: '框架价 + 45 天账期', commitment: '记录诉求，未承诺账期', nextStep: '财务测算风险后由老板答复', occurredAt: '2026-09-02T13:00:00.000Z' },
  { logNo: 'COM-0007', status: '已确认对客口径', channel: 'WhatsApp', summary: '告知客户电煮锅 INMETRO 认证办理中，本柜不装该品', customerAsk: '希望本柜先发', commitment: '认证未完成不发货，下一柜优先安排', nextStep: '产品分析跟进认证进度并每周回报', occurredAt: '2026-08-27T06:10:00.000Z' },
  { logNo: 'COM-0008', status: '已确认对客口径', channel: '电话', summary: '通知客户货柜被甩，重新配船 ETA 顺延 8 天', customerAsk: '要求赔偿滞期损失', commitment: '船司甩柜非我司责任，协助索赔但不承诺赔付', nextStep: '物流提供船司甩柜证明供客户索赔', occurredAt: '2026-09-01T11:25:00.000Z' },
  { logNo: 'COM-0009', status: '口径冲突待老板定案', channel: '邮件', summary: '客服答复可退全部预付款，销售此前已告知需扣除已发生费用', customerAsk: '取消订单并全额退款', commitment: '两种说法冲突，暂缓对外确认', nextStep: '老板定案退款口径并由客服统一回复', occurredAt: '2026-08-31T08:50:00.000Z' },
  { logNo: 'COM-0010', status: '已确认对客口径', channel: '微信', summary: '客户确认第三版清单为准，前两版作废', customerAsk: '以 v3 为准', commitment: '按 LR-0012 出报价，前版本保留只读', nextStep: '报价中心出新版本并提交复核', occurredAt: '2026-08-25T01:50:00.000Z' },
  { logNo: 'COM-0011', status: '待内部确认', channel: 'WhatsApp', summary: '客户询问能否代付其巴西端仓储费用', customerAsk: '由我司代付仓储费', commitment: '未承诺；中国境内仓储与客户直接结算费用默认不进我司应收应付', nextStep: '财务确认边界后回复', occurredAt: '2026-09-03T04:35:00.000Z' },
  { logNo: 'COM-0012', status: '已确认对客口径', channel: '面谈', summary: '老板与客户当面确认年度目标 6 柜与付款条件 30/70', customerAsk: '年度 6 柜、价格锁定', commitment: '30/70 付款条件确认；价格随费用来源浮动，不锁定最终结算价', nextStep: '销售整理会议纪要并录入业务单', occurredAt: '2026-08-13T09:00:00.000Z' },
]);

fill('Task', [
  { taskNo: 'TSK-0001', status: '待办', title: '催收 Norte Verde 的形式发票与商品参数', kind: '资料催收', sourceRef: 'BC-0004', dueOn: '2026-09-09', resolution: '待补齐后回填' },
  { taskNo: 'TSK-0002', status: '处理中', title: '销售与老板对 Mundi 的港口口径不一致，待定案', kind: '口径冲突处理', sourceRef: 'COM-0004', dueOn: '2026-09-07', resolution: '已整理双方原话，等待老板确认走桑托斯还是巴拉那瓜' },
  { taskNo: 'TSK-0003', status: '已完成', title: '最终装箱单 LR-0007 生效，重审 NCM 与报价', kind: '装箱差异重审', sourceRef: 'LR-0007', dueOn: '2026-08-20', resolution: '已重出 QT-0010 并完成两步审批，差异 10 行已告知客户' },
  { taskNo: 'TSK-0004', status: '待办', title: 'Casa & Cia 尾款 40,340 未到账，本周跟进', kind: '付款跟进', sourceRef: 'PAY-0004', dueOn: '2026-09-12', resolution: '待客户答复后回填' },
  { taskNo: 'TSK-0005', status: '已升级', title: 'Atacado Boa Vista 逾期 12 天仍未付款', kind: '付款跟进', sourceRef: 'PAY-0005', dueOn: '2026-08-28', resolution: '已升级给老板，等待决定是否暂停后续发货' },
  { taskNo: 'TSK-0006', status: '处理中', title: '电煮锅 INMETRO 认证办理中，跟踪实验室进度', kind: '认证跟进', sourceRef: 'CERT-0003', dueOn: '2026-09-20', resolution: '实验室已收样，预计 45 天出结果' },
  { taskNo: 'TSK-0007', status: '待办', title: 'MSKU7841203 预计 10-02 到港，准备清关资料', kind: '到港与提柜', sourceRef: 'SHP-0001', dueOn: '2026-09-29', resolution: '待到港后回填提柜安排' },
  { taskNo: 'TSK-0008', status: '已完成', title: 'CSNU7719044 提柜与配送签收回录', kind: '到港与提柜', sourceRef: 'DR-0001', dueOn: '2026-05-31', resolution: '已签收，签收单与照片存文件区' },
  { taskNo: 'TSK-0009', status: '处理中', title: 'ORD-0005 码头堆存费发票缺失，结算被阻断', kind: '结算阻断处理', sourceRef: 'STL-0004', dueOn: '2026-09-10', resolution: '已向 Portonave 索取发票，等待开具' },
  { taskNo: 'TSK-0010', status: '待办', title: 'ORD-0009 仍有一笔调整项待老板审批', kind: '结算阻断处理', sourceRef: 'STL-0009', dueOn: '2026-09-08', resolution: '待老板批准或拒绝后回填' },
  { taskNo: 'TSK-0011', status: '已取消', title: 'Pesca Litoral 渔具柜资料催收', kind: '资料催收', sourceRef: 'BC-0010', dueOn: '2026-07-05', resolution: '客户放弃该业务，任务取消' },
  { taskNo: 'TSK-0012', status: '待办', title: 'MAPA/Vigiagro 是否适用滴灌带，等待书面答复', kind: '认证跟进', sourceRef: 'CERT-0005', dueOn: '2026-09-15', resolution: '待 Vigiagro 回复后回填' },
]);

fill('GlossaryTerm', [
  { termNo: 'TRM-001', term: '收件批次', definition: '客户在同一次微信、WhatsApp、邮件或线下交接中发来的一份或多份原始文件集合；只表示同次收到，不表示同一业务或同一清单版本链。', domainArea: '客户与文件', updatedOn: '2026-08-01' },
  { termNo: 'TRM-002', term: '进口业务单', definition: '上传初始清单后创建的工作载体，用于分析、报价和审批；尚不等同于正式订单。', domainArea: '客户与文件', updatedOn: '2026-08-01' },
  { termNo: 'TRM-003', term: '清单版本', definition: '初始清单、客户修订清单或仓库最终装箱单的不可覆盖版本。', domainArea: '客户与文件', updatedOn: '2026-08-01' },
  { termNo: 'TRM-004', term: '最终装箱单', definition: '国内仓库完成装柜封门后提供的实际货物清单，是最终申报复核和结算重算的重要依据。', domainArea: '订单与物流', updatedOn: '2026-08-02' },
  { termNo: 'TRM-005', term: '报价版本', definition: '针对某次清单版本、码头方案、汇率和费用快照生成的内部成本与客户报价。', domainArea: '报价与审批', updatedOn: '2026-08-02' },
  { termNo: 'TRM-006', term: '正式订单', definition: '客户接受有效报价并通过经营准入后，由进口业务单转化产生的执行记录。', domainArea: '报价与审批', updatedOn: '2026-08-02' },
  { termNo: 'TRM-007', term: '运输批次', definition: '正式订单下的一次订舱和运输执行，可包含多个集装箱和提单。', domainArea: '订单与物流', updatedOn: '2026-08-03' },
  { termNo: 'TRM-008', term: '码头方案', definition: '针对同柜全部商品，在某一巴西进口港或码头下形成的申报参考值、税费和运营成本组合。', domainArea: '商品与合规', updatedOn: '2026-08-03' },
  { termNo: 'TRM-009', term: '认证资产', definition: '已完成或正在办理的 INMETRO、ANATEL、ANVISA、MAPA 等认证或许可记录及文件。', domainArea: '商品与合规', updatedOn: '2026-08-03' },
  { termNo: 'TRM-010', term: '需申报清单版本', definition: '绑定最终装箱单和 NCM 或申报范围结论、供线下异步报关交接的不可覆盖商品清单；不表示已向海关申报。', domainArea: '清关与配送', updatedOn: '2026-08-04' },
  { termNo: 'TRM-011', term: '结算单', definition: '按最终装箱、实际费用、已收款和调整项生成的最终客户结算文件。', domainArea: '财务与结算', updatedOn: '2026-08-04' },
  { termNo: 'TRM-012', term: '调整项', definition: '结算前新增的自定义附加费或折扣，必须区分收入与成本、应收与应付、客户与内部承担，并一律经老板审批；不得直接改写原报价行或结算总额。', domainArea: '财务与结算', updatedOn: '2026-08-05' },
]);

fill('PermissionEntry', [
  { entryNo: 'PRM-001', navDomain: '工作台', pages: '管理看板、审批工作台、订单阶段看板', allowedRoles: '全部内部角色（按数据范围过滤）', dataScope: '全部', sensitiveFields: '利润、佣金、内部申报参考值', keyActions: '打开通知深链、下钻子域阻断', updatedOn: '2026-08-06' },
  { entryNo: 'PRM-002', navDomain: '客户与业务', pages: '客户档案、收件箱与归属、业务单、清单版本', allowedRoles: '销售、客服、老板、超级管理员', dataScope: '本人负责', sensitiveFields: '客户银行账号、内部备注', keyActions: '新建客户、归属收件文件、采用清单版本', updatedOn: '2026-08-06' },
  { entryNo: 'PRM-003', navDomain: '客户与业务', pages: '沟通时间线、记录沟通与承诺', allowedRoles: '销售、客服、老板', dataScope: '协作业务', sensitiveFields: '未审批价格承诺', keyActions: '记录沟通、标记口径冲突、老板定案', updatedOn: '2026-08-07' },
  { entryNo: 'PRM-004', navDomain: '商品与合规', pages: '预订单商品核实、认证与监管', allowedRoles: '产品分析、老板、超级管理员', dataScope: '全部', sensitiveFields: '风险意见、AI 候选原始响应', keyActions: '复用商品库 NCM、确认最终 NCM 与申报范围', updatedOn: '2026-08-07' },
  { entryNo: 'PRM-005', navDomain: '商品与合规', pages: '码头方案', allowedRoles: '报价人员、老板（可查看纠正）', dataScope: '全部', sensitiveFields: '申报参考值、成本构成', keyActions: '采用或否决码头方案、发货前换港', updatedOn: '2026-08-08' },
  { entryNo: 'PRM-006', navDomain: '报价与审批', pages: '报价版本、审批工作台', allowedRoles: '报价人员（编制）、老板（两步审批）', dataScope: '全部', sensitiveFields: '内部成本、毛利、底价', keyActions: '提交资料复核、老板资料复核、老板正式审批', updatedOn: '2026-08-08' },
  { entryNo: 'PRM-007', navDomain: '订单与物流', pages: '正式订单、运输批次与货柜、船期与到港', allowedRoles: '物流、销售、老板', dataScope: '全部', sensitiveFields: '运价快照、船司协议价', keyActions: '创建正式订单、确认订舱并冻结运价快照', updatedOn: '2026-08-09' },
  { entryNo: 'PRM-008', navDomain: '订单与物流', pages: '需申报清单、提柜与配送结果', allowedRoles: '物流与清关跟进、产品分析、老板', dataScope: '全部', sensitiveFields: '第三方报关行联系方式', keyActions: '生成需申报清单、导出并登记线下交接、记录第三方结果', updatedOn: '2026-08-09' },
  { entryNo: 'PRM-009', navDomain: '财务与结算', pages: '费用与调整项、收付款', allowedRoles: '财务、老板', dataScope: '全部', sensitiveFields: '银行账号、供应商结算价', keyActions: '录入调整项、老板批准或拒绝调整项、登记到账', updatedOn: '2026-08-10' },
  { entryNo: 'PRM-010', navDomain: '财务与结算', pages: '结算与归档', allowedRoles: '财务（生成）、老板（确认佣金快照）', dataScope: '全部', sensitiveFields: '最终毛利、佣金、佣金归属', keyActions: '生成结算版本与 PDF、老板确认佣金快照并归档', updatedOn: '2026-08-10' },
  { entryNo: 'PRM-011', navDomain: '系统与配置', pages: '员工与角色、功能权限与数据范围', allowedRoles: '超级管理员', dataScope: '全部', sensitiveFields: '账号、角色、集成凭证', keyActions: '维护员工与角色、发布配置版本', updatedOn: '2026-08-11' },
  { entryNo: 'PRM-012', navDomain: '系统与配置', pages: '业务术语表', allowedRoles: '全部内部角色（只读）、产品分析（维护）', dataScope: '部门', sensitiveFields: '无', keyActions: '维护术语与定义', updatedOn: '2026-08-11' },
]);

console.log(JSON.stringify({ status: 'ok', written }));
