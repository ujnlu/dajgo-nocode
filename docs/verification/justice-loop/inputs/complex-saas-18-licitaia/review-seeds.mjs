// LicitaIA —— 审校六份分片。关系按位置回填：规则/通知 i → 客户 i（6）；招标 i → 客户 i、同步 i；报告 i → 招标 i、客户 i；同步 i → 客户 i。
// 用法：node review-seeds.mjs <root>
import fs from 'node:fs';
import path from 'node:path';
const root = process.argv[2] ?? '/tmp/r15-licita/app';
const dir = path.join(root, 'generated-app/industry/fixture-review');
const read = name => JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), 'utf8'));
const write = (name, shard) => fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(shard, null, 2) + '\n');
const plusDays = (from, days) => { const d = new Date(`${from}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };

// ---- Client ×12（1 号 = eval.role2 主体）
const clients = read('Client');
const CLIENTS = [
  ['Construtora Horizonte Ltda', '12.345.678/0001-90', 'Rafael Moreira', 'rafael@horizonte.com.br', '专业', '启用', '2026-01-12'],
  ['TecnoSaúde Equipamentos', '23.456.789/0001-01', 'Juliana Prado', 'juliana@tecnosaude.com.br', '专业', '启用', '2026-01-28'],
  ['Alimentos Bom Sabor', '34.567.890/0001-12', 'Carlos Menezes', 'carlos@bomsabor.com.br', '基础', '启用', '2026-02-10'],
  ['Limpeza Total Serviços', '45.678.901/0001-23', 'Patrícia Nunes', 'patricia@limpezatotal.com.br', '基础', '启用', '2026-02-24'],
  ['InfoRede Tecnologia', '56.789.012/0001-34', 'Bruno Carvalho', 'bruno@inforede.com.br', '专业', '启用', '2026-03-09'],
  ['Uniformes Brasil', '67.890.123/0001-45', 'Fernanda Lima', 'fernanda@uniformesbrasil.com.br', '基础', '停用', '2026-03-23'],
  ['Engenharia Vale Verde', '78.901.234/0001-56', 'Marcos Teixeira', 'marcos@valeverde.eng.br', '专业', '启用', '2026-04-06'],
  ['Papelaria Escolar SP', '89.012.345/0001-67', 'Ana Beatriz Rocha', 'ana@papelariaescolar.com.br', '基础', '启用', '2026-04-20'],
  ['Segurança Patrimonial Sul', '90.123.456/0001-78', 'Diego Fonseca', 'diego@segpatrimonial.com.br', '专业', '启用', '2026-05-04'],
  ['Farmácia Central Distribuidora', '01.234.567/0001-89', 'Luciana Alves', 'luciana@farmaciacentral.com.br', '专业', '启用', '2026-05-18'],
  ['Transportes Rápido Norte', '11.222.333/0001-44', 'Eduardo Santos', 'eduardo@rapidonorte.com.br', '基础', '停用', '2026-06-01'],
  ['Mobiliário Corporativo MG', '22.333.444/0001-55', 'Camila Duarte', 'camila@mobiliariomg.com.br', '专业', '启用', '2026-06-15'],
];
clients.records = CLIENTS.map(([companyName, cnpj, contactName, email, plan, status, joinedOn], i) => ({ companyName, cnpj, contactName, email, password: `Lic#${2061 + i}`, role: 'client', plan, status, joinedOn }));
write('Client', clients);

// ---- CompanyRegion ×6（规则 i → 客户 i）
const regions = read('CompanyRegion');
const REGIONS = [
  ['Obras civis — SP/MG', 'obra, construção, pavimentação, reforma', ['SP', 'MG'], 'Concorrência', true],
  ['Equipamentos hospitalares — RJ/SP', 'equipamento hospitalar, monitor, ventilador pulmonar', ['RJ', 'SP'], 'Pregão Eletrônico', true],
  ['Merenda escolar — BA/PE/CE', 'merenda, alimentos, gêneros alimentícios', ['BA', 'PE', 'CE'], 'Pregão Eletrônico', true],
  ['Serviços de limpeza — PR/SC/RS', 'limpeza, conservação, higienização', ['PR', 'SC', 'RS'], '待定（全部）', true],
  ['TI e redes — DF/GO', 'rede, servidor, switch, software', ['DF', 'GO'], 'Pregão Eletrônico', true],
  ['Uniformes — ES/RJ', 'uniforme, fardamento, camiseta', ['ES', 'RJ'], 'Tomada de Preços', false],
];
regions.records = REGIONS.map(([name, keywords, states, modality, active], i) => ({ name, keywords, states, modality, dateFrom: '2026-07-01', dateTo: '2026-12-31', active, updatedOn: plusDays('2026-07-02', i * 11) }));
write('CompanyRegion', regions);

// ---- SyncRun ×12（同步 i → 客户 i）
const syncs = read('SyncRun');
const UFS = ['SP', 'RJ', 'BA', 'PR', 'DF', 'ES', 'MG', 'SP', 'RS', 'SP', 'CE', 'MG'];
const SYNCSTAT = ['成功', '成功', '成功', '成功', '成功', '失败', '成功', '成功', '进行中', '成功', '失败', '成功'];
syncs.records = SYNCSTAT.map((status, i) => {
  const started = `2026-09-0${1 + (i % 6)}T0${3 + (i % 5)}:00:00.000Z`;
  const rec = { runId: `SYNC-${String(i + 1).padStart(4, '0')}`, triggeredBy: i % 4 === 3 ? '手动' : '定时', uf: UFS[i], keywords: REGIONS[i % 6][1].split(',')[0].trim(), rateLimitPerSecond: 1, startedAt: started, status };
  if (status === '成功') { rec.finishedAt = started.replace(':00:00', ':04:30'); rec.fetched = 40 + i * 7; rec.imported = 3 + (i % 4); rec.apiStatusCode = 200; }
  if (status === '失败') { rec.finishedAt = started.replace(':00:00', ':00:12'); rec.fetched = 0; rec.imported = 0; rec.apiStatusCode = i === 5 ? 429 : 401; rec.errorMessage = i === 5 ? 'HTTP 429 Too Many Requests — 供应商速率限制触发，已按 1 次/秒退避并记录，等待下一轮定时同步。' : 'HTTP 401 Unauthorized — Header Token 被拒绝；请检查环境变量 ALERTA_LICITACAO_API_KEY 并确认 Render 出站 IP 已加入供应商白名单。'; }
  if (status === '进行中') { rec.fetched = 12; rec.imported = 0; rec.apiStatusCode = 200; }
  return rec;
});
write('SyncRun', syncs);

// ---- Tender ×12（招标 i → 客户 i、同步 i）
const tenders = read('Tender');
const TENDERS = [
  ['Pavimentação asfáltica de vias urbanas — Lote 2', 'Prefeitura Municipal de Campinas', 'SP', 'Concorrência', 'pavimentação, obra', 2450000, '2026-09-01', '2026-10-06', 'https://alertalicitacao.com.br/licitacao/sp-campinas-2026-0912'],
  ['Aquisição de monitores multiparamétricos para UTI', 'Secretaria de Estado de Saúde do Rio de Janeiro', 'RJ', 'Pregão Eletrônico', 'monitor, equipamento hospitalar', 1180000, '2026-09-02', '2026-09-25', 'https://alertalicitacao.com.br/licitacao/rj-ses-2026-2231'],
  ['Fornecimento de gêneros alimentícios para merenda escolar', 'Secretaria Municipal de Educação de Salvador', 'BA', 'Pregão Eletrônico', 'merenda, gêneros alimentícios', 860000, '2026-09-02', '2026-09-30', 'https://alertalicitacao.com.br/licitacao/ba-salvador-2026-0417'],
  ['Serviços continuados de limpeza e conservação predial', 'Tribunal Regional do Trabalho — 9ª Região', 'PR', 'Pregão Eletrônico', 'limpeza, conservação', 540000, '2026-09-03', '2026-10-01', 'https://alertalicitacao.com.br/licitacao/pr-trt9-2026-0078'],
  ['Aquisição de switches e servidores para data center', 'Ministério da Gestão e da Inovação', 'DF', 'Pregão Eletrônico', 'switch, servidor, rede', 3900000, '2026-09-03', '2026-10-10', 'https://alertalicitacao.com.br/licitacao/df-mgi-2026-1345'],
  ['Confecção de uniformes escolares', 'Prefeitura de Vila Velha', 'ES', 'Tomada de Preços', 'uniforme, camiseta', 220000, '2026-09-04', '2026-09-28', 'https://alertalicitacao.com.br/licitacao/es-vilavelha-2026-0201'],
  ['Reforma de ponte sobre o Rio Doce', 'DER-MG', 'MG', 'Concorrência', 'reforma, obra', 5100000, '2026-09-04', '2026-10-20', 'https://alertalicitacao.com.br/licitacao/mg-der-2026-0555'],
  ['Material escolar e de expediente — registro de preços', 'Prefeitura de Guarulhos', 'SP', 'Pregão Eletrônico', 'material escolar, papelaria', 310000, '2026-09-05', '2026-09-29', 'https://alertalicitacao.com.br/licitacao/sp-guarulhos-2026-0890'],
  ['Vigilância patrimonial armada e desarmada', 'Universidade Federal do Rio Grande do Sul', 'RS', 'Pregão Eletrônico', 'vigilância, segurança', 1760000, '2026-09-05', '2026-10-03', 'https://alertalicitacao.com.br/licitacao/rs-ufrgs-2026-0312'],
  ['Aquisição de medicamentos — atenção básica', 'Consórcio Intermunicipal de Saúde do Vale', 'SP', 'Pregão Eletrônico', 'medicamentos, farmácia', 990000, '2026-09-05', '2026-09-26', 'https://alertalicitacao.com.br/licitacao/sp-cisvale-2026-0144'],
  ['Transporte escolar rural — lotes 1 a 4', 'Prefeitura de Sobral', 'CE', 'Pregão Eletrônico', 'transporte escolar', 640000, '2026-09-06', '2026-10-08', 'https://alertalicitacao.com.br/licitacao/ce-sobral-2026-0067'],
  ['Mobiliário para escolas estaduais — cadeiras e mesas', 'Secretaria de Estado de Educação de Minas Gerais', 'MG', 'Dispensa', 'mobiliário, cadeira, mesa', 148000, '2026-09-06', '2026-09-19', 'https://alertalicitacao.com.br/licitacao/mg-see-2026-0902'],
];
const TSTAT = ['新增', '关注中', '已投标', '新增', '关注中', '已放弃', '新增', '已投标', '新增', '关注中', '新增', '已放弃'];
tenders.records = TENDERS.map(([title, agency, uf, modality, keywords, estimatedValue, publishedOn, deadline, sourceUrl], i) => ({
  title, sourceUrl, uf, modality, agency, keywords, estimatedValue, publishedOn, deadline, status: TSTAT[i],
  description: `${agency} 发布的 ${modality}：${title}。对象：${keywords}。投标截止 ${deadline}，预估金额 R$ ${estimatedValue.toLocaleString('pt-BR')}。文件（edital）见来源 URL；注意特殊字符与表格附件需在报告中完整呈现。`,
}));
write('Tender', tenders);

// ---- PdfReport ×12（报告 i → 招标 i、客户 i）
const reports = read('PdfReport');
const RSTAT = ['已生成', '已生成', '已生成', '已生成', '失败', '已生成', '已生成', '已生成', '已生成', '已生成', '失败', '已生成'];
reports.records = RSTAT.map((status, i) => {
  const rec = { reportNo: `RPT-${String(i + 1).padStart(4, '0')}`, status, generatedAt: `2026-09-0${1 + (i % 6)}T1${i % 10}:20:00.000Z` };
  if (status === '已生成') { rec.fileName = `${TENDERS[i][0].normalize('NFD').replace(/[̀-ͯ]/gu, '').replace(/[^A-Za-z0-9]+/gu, '-').replace(/^-+|-+$/gu, '').toLowerCase().slice(0, 48)}-2026-09-0${1 + (i % 6)}.pdf`; rec.pages = 2 + (i % 3); }
  else { rec.notes = i === 4 ? 'Puppeteer 渲染超时（描述含超长表格），已按边界用例记录，重试后成功。' : '特殊字符（ç, ã, º）字体缺失导致渲染失败，已补充 Noto Sans 字体。'; }
  return rec;
});
write('PdfReport', reports);

// ---- Notification ×6（通知 i → 客户 i）
const notes = read('Notification');
const NOTES = [
  ['新的招标机会：Pavimentação asfáltica de vias urbanas — Lote 2', 'SP · Concorrência · 截止 2026-10-06', '2026-09-01T03:05:00.000Z', '未读'],
  ['报告 RPT-0002 已生成', '招标机会「Aquisição de monitores multiparamétricos para UTI」的 PDF 报告已生成，可在报告记录中下载。', '2026-09-02T11:21:00.000Z', '已读'],
  ['新的招标机会：Fornecimento de gêneros alimentícios para merenda escolar', 'BA · Pregão Eletrônico · 截止 2026-09-30', '2026-09-02T05:02:00.000Z', '未读'],
  ['同步 SYNC-0004 完成：4 条新机会入库', 'PR · 关键词 limpeza · API 200', '2026-09-04T06:04:30.000Z', '已读'],
  ['新的招标机会：Aquisição de switches e servidores para data center', 'DF · Pregão Eletrônico · 截止 2026-10-10', '2026-09-03T07:03:00.000Z', '未读'],
  ['同步 SYNC-0006 失败：HTTP 429', '供应商速率限制触发，已退避；下一轮定时同步自动重试。', '2026-09-06T08:00:12.000Z', '未读'],
];
notes.records = notes.records.map((_, i) => { const [title, body, sentAt, status] = NOTES[i % NOTES.length]; return { title, body, sentAt, status }; });
write('Notification', notes);
console.log('reviewed shards written');
