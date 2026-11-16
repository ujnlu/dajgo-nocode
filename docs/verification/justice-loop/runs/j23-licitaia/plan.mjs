import fs from 'node:fs';
import { pdfDataUrl } from './pdf.mjs';
const p = process.argv[2] || '/tmp/j23/app/generated-app/industry/fixture-plan.json';
const plan = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : { entities: [] };
plan.entities ??= [];
const E = n => { let e = plan.entities.find(x => x.entity === n); if (!e) { e = { entity: n }; plan.entities.push(e); } return e; };
const set = (n, identityField, stateField, expectedStates, records) => Object.assign(E(n), { identityField, stateField, expectedStates, mode: 'initial-data', records });
const day = offset => { const d = new Date(Date.UTC(2026, 8, 6)); d.setUTCDate(d.getUTCDate() + offset); return d.toISOString().slice(0, 10); };
const at = (offset, h, m = 0) => `${day(offset)}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00.000Z`;
set('Company', 'name', 'status', ['启用', '停用'], [
  { name: 'Construtora Horizonte', cnpj: '12.345.678/0001-90', contactName: 'Paulo Mendes', contactEmail: 'paulo@horizonte.test', plan: '专业', status: '启用' },
  { name: 'TechServ Soluções', cnpj: '23.456.789/0001-01', contactName: 'Maria Souza', contactEmail: 'maria@techserv.test', plan: '企业', status: '启用' },
  { name: 'Limpeza Total Ltda', cnpj: '34.567.890/0001-12', contactName: 'Carla Dias', contactEmail: 'carla@limpezatotal.test', plan: '基础', status: '停用' },
]);
set('User', 'name', 'status', ['启用', '停用'], [
  { name: 'Administrador LicitaIA', login: 'admin@licitaia.test', role: 'admin', company: null, lastLoginAt: at(0, 8), status: '启用' },
  { name: 'Paulo Mendes', login: 'paulo@horizonte.test', role: 'client', company: 'Construtora Horizonte', lastLoginAt: at(-1, 15), status: '启用' },
  { name: 'Maria Souza', login: 'maria@techserv.test', role: 'client', company: 'TechServ Soluções', lastLoginAt: at(-2, 10), status: '启用' },
  { name: 'Carla Dias', login: 'carla@limpezatotal.test', role: 'client', company: 'Limpeza Total Ltda', lastLoginAt: at(-30, 9), status: '停用' },
]);
set('CompanyRegion', 'name', 'status', ['启用', '停用'], [
  { name: 'Horizonte · SP/RJ · 建筑', company: 'Construtora Horizonte', keywords: 'obra, pavimentação, construção civil', states: ['SP', 'RJ'], modalities: ['Pregão Eletrônico', 'Concorrência'], dateFrom: day(-60), dateTo: day(60), lastSyncAt: at(0, 6), status: '启用' },
  { name: 'Horizonte · MG · 桥梁', company: 'Construtora Horizonte', keywords: 'ponte, viaduto', states: ['MG'], modalities: ['Concorrência'], dateFrom: day(-30), dateTo: day(90), lastSyncAt: at(-1, 6), status: '启用' },
  { name: 'TechServ · 全国 · IT 服务', company: 'TechServ Soluções', keywords: 'software, suporte técnico, TI', states: ['SP', 'DF', 'PR', 'SC'], modalities: ['Pregão Eletrônico', 'Dispensa'], dateFrom: day(-45), dateTo: day(45), lastSyncAt: at(0, 6, 5), status: '启用' },
  { name: 'Limpeza Total · BA', company: 'Limpeza Total Ltda', keywords: 'limpeza, conservação', states: ['BA'], modalities: ['Pregão Eletrônico'], dateFrom: day(-90), dateTo: day(0), lastSyncAt: at(-20, 6), status: '停用' },
]);
const tenders = [
  ['Pavimentação asfáltica de vias urbanas', 'Prefeitura de Campinas', 'SP', 'Pregão Eletrônico', 'pavimentação', 'Construtora Horizonte', 'Horizonte · SP/RJ · 建筑', -6, 20, 1850000, '新增'],
  ['Construção de creche municipal', 'Prefeitura de Sorocaba', 'SP', 'Concorrência', 'construção civil', 'Construtora Horizonte', 'Horizonte · SP/RJ · 建筑', -12, 30, 3200000, '关注中'],
  ['Reforma de escola estadual', 'Governo do Estado do RJ', 'RJ', 'Concorrência', 'obra', 'Construtora Horizonte', 'Horizonte · SP/RJ · 建筑', -20, 10, 980000, '已投标'],
  ['Recapeamento de rodovia municipal', 'Prefeitura de Niterói', 'RJ', 'Pregão Eletrônico', 'pavimentação', 'Construtora Horizonte', 'Horizonte · SP/RJ · 建筑', -3, 25, 2450000, '新增'],
  ['Construção de ponte sobre o Rio Verde', 'DER-MG', 'MG', 'Concorrência', 'ponte', 'Construtora Horizonte', 'Horizonte · MG · 桥梁', -8, 40, 7600000, '关注中'],
  ['Recuperação estrutural de viaduto', 'Prefeitura de Belo Horizonte', 'MG', 'Concorrência', 'viaduto', 'Construtora Horizonte', 'Horizonte · MG · 桥梁', -15, 15, 1200000, '新增'],
  ['Licenciamento de software de gestão', 'Tribunal de Justiça de SP', 'SP', 'Pregão Eletrônico', 'software', 'TechServ Soluções', 'TechServ · 全国 · IT 服务', -4, 18, 640000, '新增'],
  ['Suporte técnico de infraestrutura de TI', 'Ministério da Saúde', 'DF', 'Pregão Eletrônico', 'suporte técnico', 'TechServ Soluções', 'TechServ · 全国 · IT 服务', -9, 12, 1450000, '关注中'],
  ['Contratação de serviços de TI', 'Prefeitura de Curitiba', 'PR', 'Dispensa', 'TI', 'TechServ Soluções', 'TechServ · 全国 · IT 服务', -2, 8, 180000, '新增'],
  ['Desenvolvimento de portal de transparência', 'Governo de Santa Catarina', 'SC', 'Pregão Eletrônico', 'software', 'TechServ Soluções', 'TechServ · 全国 · IT 服务', -25, -2, 520000, '已归档'],
  ['Manutenção de sistemas legados', 'Universidade Federal do Paraná', 'PR', 'Pregão Eletrônico', 'suporte técnico', 'TechServ Soluções', 'TechServ · 全国 · IT 服务', -1, 21, 390000, '新增'],
  ['Serviços de limpeza e conservação predial', 'Prefeitura de Salvador', 'BA', 'Pregão Eletrônico', 'limpeza', 'Limpeza Total Ltda', 'Limpeza Total · BA', -40, -10, 760000, '已归档'],
  ['Limpeza de unidades de saúde', 'Secretaria de Saúde da Bahia', 'BA', 'Pregão Eletrônico', 'conservação', 'Limpeza Total Ltda', 'Limpeza Total · BA', -33, -5, 410000, '已归档'],
  ['Obra de drenagem urbana', 'Prefeitura de Santos', 'SP', 'Pregão Eletrônico', 'obra', 'Construtora Horizonte', 'Horizonte · SP/RJ · 建筑', 0, 28, 2100000, '新增'],
];
set('Tender', 'code', 'status', ['新增', '关注中', '已投标', '已归档'], tenders.map(([title, agency, state, modality, keywords, company, region, pub, dl, estimatedValue, status], i) => ({ code: `LIC-${String(10001 + i)}`, title, agency, state, modality, keywords, description: `${agency} 发布的 ${modality}：${title}。命中关键词「${keywords}」。`, sourceUrl: `https://alertalicitacao.com.br/licitacao/${20260900 + i}`, publishedAt: day(pub), deadline: day(dl), estimatedValue, company, region, status })));
set('SyncRun', 'code', 'status', ['进行中', '成功', '失败'], [
  { code: 'SYNC-10001', region: 'Horizonte · SP/RJ · 建筑', triggeredBy: '定时', states: 'SP,RJ', keywords: 'obra, pavimentação, construção civil', startedAt: at(0, 6), fetched: 42, inserted: 2, rateLimited: 41, message: '按 UF 逐州查询（SP、RJ），1 次/秒；新增 2 条。', status: '成功' },
  { code: 'SYNC-10002', region: 'Horizonte · MG · 桥梁', triggeredBy: '定时', states: 'MG', keywords: 'ponte, viaduto', startedAt: at(-1, 6), fetched: 17, inserted: 0, rateLimited: 16, message: '无新增。', status: '成功' },
  { code: 'SYNC-10003', region: 'TechServ · 全国 · IT 服务', triggeredBy: '定时', states: 'SP,DF,PR,SC', keywords: 'software, suporte técnico, TI', startedAt: at(0, 6, 5), fetched: 63, inserted: 3, rateLimited: 62, message: '新增 3 条。', status: '成功' },
  { code: 'SYNC-10004', region: 'TechServ · 全国 · IT 服务', triggeredBy: '手动', states: 'SP,DF,PR,SC', keywords: 'software, suporte técnico, TI', startedAt: at(-3, 14, 20), fetched: 0, inserted: 0, rateLimited: 0, message: 'AlertaLicitação 返回 429 Too Many Requests；已记录并按 1 次/秒退避。', status: '失败' },
  { code: 'SYNC-10005', region: 'Limpeza Total · BA', triggeredBy: '定时', states: 'BA', keywords: 'limpeza, conservação', startedAt: at(-20, 6), fetched: 9, inserted: 0, rateLimited: 8, message: '配置已停用，跳过后续同步。', status: '成功' },
]);
const report = (i, tenderIndex, company, offset, status) => { const t = tenders[tenderIndex]; const code = `RPT-${String(10001 + i)}`; return { code, tender: `LIC-${String(10001 + tenderIndex)}`, company, generatedAt: at(offset, 11, i * 7), pages: 2, message: status === '已生成' ? 'Puppeteer 渲染完成，含表格与特殊字符。' : '模板渲染超时。', status, file: status === '已生成' ? pdfDataUrl(`${code}.pdf`, ['LicitaIA - Relatorio de Licitacao', `Codigo: LIC-${String(10001 + tenderIndex)}`, `Titulo: ${t[0]}`, `Orgao: ${t[1]}`, `UF: ${t[2]}   Modalidade: ${t[3]}`, `Publicacao: ${day(t[7])}   Prazo: ${day(t[8])}`, `Valor estimado: R$ ${t[9].toLocaleString('pt-BR')}`, `Cliente: ${company}`, '', 'Gerado por LicitaIA (mock Puppeteer)']) : null }; };
set('Report', 'code', 'status', ['生成中', '已生成', '失败'], [report(0, 1, 'Construtora Horizonte', -5, '已生成'), report(1, 2, 'Construtora Horizonte', -18, '已生成'), report(2, 7, 'TechServ Soluções', -6, '已生成'), report(3, 4, 'Construtora Horizonte', -1, '失败')]);
set('Notification', 'title', 'status', ['未读', '已读'], [
  { title: '报告 RPT-10001 已生成', body: '「Construção de creche municipal」的 PDF 报告已生成，可在 PDF 报告页下载。', user: 'Paulo Mendes', kind: '报告已生成', createdOn: at(-5, 11), status: '已读' },
  { title: '同步完成：新增 2 条机会', body: 'Horizonte · SP/RJ · 建筑 同步完成，新增 2 条招标机会。', user: 'Paulo Mendes', kind: '同步完成', createdOn: at(0, 6, 2), status: '未读' },
  { title: '同步完成：新增 3 条机会', body: 'TechServ · 全国 · IT 服务 同步完成，新增 3 条。', user: 'Maria Souza', kind: '同步完成', createdOn: at(0, 6, 7), status: '未读' },
  { title: '同步失败：429 限速', body: '手动同步被供应商限速，已按 1 次/秒退避，请稍后重试。', user: 'Maria Souza', kind: '同步失败', createdOn: at(-3, 14, 21), status: '已读' },
  { title: '新机会：Obra de drenagem urbana', body: 'Prefeitura de Santos 发布，截止 ' + day(28) + '。', user: 'Paulo Mendes', kind: '新机会', createdOn: at(0, 6, 3), status: '未读' },
]);
plan.pendingEntityNames = [];
fs.writeFileSync(p, JSON.stringify(plan, null, 2));
console.log('plan written', plan.entities.map(e => e.entity + ':' + e.records.length).join(' '));
