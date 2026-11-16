// LicitaIA 的业务规则：契约表达不了的那部分。
//   1. 「立即同步」建的 SyncRun：按配置的 UF 与关键词模拟一次 AlertaLicitação 拉取（1 次/秒限速），
//      写入获取/新增条数，把新增的招标机会落库并归到该客户，配置的 lastSyncAt 前移，给客户用户发通知。
//   2. 「生成报告」建的 Report：按招标机会渲染一份 PDF（文本+表格行+特殊字符），存到 file 列，
//      状态置「已生成」，给客户用户发「报告已生成」通知。
//   3. 招标机会缺 status 时默认「新增」。
import { createHash } from 'node:crypto';
import type { MutationAuthorizationContext } from './mutation-authorization';
import { domainDatabase } from './database';
import { DomainRepositoryError } from './error';
import type { DomainActor, StoredDomainRecord } from './types';
import type { ScheduledJob } from './scheduled-job-types';
export type { ScheduledJob } from './scheduled-job-types';
export { DomainRepositoryError };

export type BusinessRuleContext = { readonly entity: string; readonly actor: DomainActor; readonly record?: StoredDomainRecord; readonly to?: string; readonly values?: Readonly<Record<string, unknown>> };
type Values = Record<string, unknown>;
export type BusinessRules = {
  readonly scheduledJobs?: readonly ScheduledJob[];
  authorizeMutation?(context: MutationAuthorizationContext): boolean;
  beforeCreate?(input: Values, context: BusinessRuleContext): Values | void;
  afterCreate?(record: StoredDomainRecord, context: BusinessRuleContext): void;
  beforeUpdate?(input: Values, context: BusinessRuleContext): Values | void;
  afterUpdate?(record: StoredDomainRecord, context: BusinessRuleContext): undefined;
  afterRemove?(record: StoredDomainRecord, context: BusinessRuleContext): undefined;
  afterDelete?(record: StoredDomainRecord, context: BusinessRuleContext): void;
  beforeTransition?(context: BusinessRuleContext): void;
  afterTransition?(record: StoredDomainRecord, context: BusinessRuleContext): void;
};

type Row = { id: string } & Record<string, unknown>;
function rowsOf(entity: string): Row[] {
  const rows = domainDatabase.prepare('SELECT id, data FROM manus_records WHERE entity = ?').all(entity) as readonly { id: string; data: string }[];
  return rows.map(row => ({ ...(JSON.parse(row.data) as Record<string, unknown>), id: row.id }));
}
function relatedRow(entity: string, reference: unknown, primaryField: string): Row | null {
  if (typeof reference !== 'string' || reference === '') return null;
  for (const row of rowsOf(entity)) if (row.id === reference || row[primaryField] === reference) return row;
  return null;
}
const same = (value: unknown, row: Row | null, primaryField: string): boolean => !!row && (value === row.id || value === row[primaryField]);
function patchRow(entity: string, id: string, patch: Record<string, unknown>): void {
  const row = domainDatabase.prepare('SELECT data FROM manus_records WHERE entity = ? AND id = ?').get(entity, id) as { data: string } | undefined;
  if (!row) return;
  domainDatabase.prepare('UPDATE manus_records SET data = ?, version = version + 1, updated_at = ? WHERE entity = ? AND id = ?')
    .run(JSON.stringify({ ...(JSON.parse(row.data) as Record<string, unknown>), ...patch }), Date.now(), entity, id);
}
// 直接插一行：与种子同一张表、同一种形状；只在钩子里用（工作流建的记录已经过了授权）。
function insertRow(entity: string, data: Record<string, unknown>): string {
  const id = `rule-${entity.toLowerCase()}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const now = Date.now();
  domainDatabase.prepare('INSERT INTO manus_records (entity, id, data, version, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)').run(entity, id, JSON.stringify(data), now, now);
  return id;
}
const blank = (value: unknown): boolean => value === undefined || value === null || value === '';
const list = (value: unknown): string[] => Array.isArray(value) ? value.map(String) : typeof value === 'string' && value ? value.split(/[,，、\s]+/u).filter(Boolean) : [];
const isoDay = (offset = 0): string => { const d = new Date(); d.setUTCDate(d.getUTCDate() + offset); return d.toISOString().slice(0, 10); };
function nextCode(entity: string, prefix: string, width: number): string {
  let highest = 0;
  for (const row of rowsOf(entity)) { const m = /(\d+)$/u.exec(String(row.code ?? '')); if (m) highest = Math.max(highest, Number(m[1])); }
  return `${prefix}${String(highest + 1).padStart(width, '0')}`;
}
function notifyCompanyUsers(company: unknown, title: string, body: string, kind: string): void {
  const target = relatedRow('Company', company, 'name');
  for (const user of rowsOf('User')) {
    if (user.role !== 'client' || !same(user.company, target, 'name')) continue;
    insertRow('Notification', { title, body, user: user.id, kind, createdOn: new Date().toISOString(), status: '未读' });
  }
}

// ---- PDF：单页、Helvetica、ASCII 安全（非 ASCII 字符替换为 ?），带表格行与特殊字符 ------------
const esc = (s: string): string => s.replace(/[^\x20-\x7e]/gu, '?').replace(/\\/gu, '\\\\').replace(/\(/gu, '\\(').replace(/\)/gu, '\\)');
export function pdfDataUrl(name: string, lines: readonly string[]): string {
  const content = ['BT', '/F1 14 Tf', '50 790 Td', ...lines.flatMap((line, i) => [i === 0 ? '' : '0 -18 Td', `(${esc(line)}) Tj`]).filter(Boolean), 'ET'].join('\n');
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>', `<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let out = '%PDF-1.4\n'; const offsets: number[] = [];
  objs.forEach((body, i) => { offsets.push(Buffer.byteLength(out, 'latin1')); out += `${i + 1} 0 obj\n${body}\nendobj\n`; });
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const bytes = Buffer.from(out, 'latin1');
  return `data:application/pdf;name=${name};sha256=${createHash('sha256').update(bytes).digest('hex')};base64,${bytes.toString('base64')}`;
}

const MOCK_TITLES = ['Aquisição de equipamentos', 'Contratação de serviços especializados', 'Reforma e adequação de unidade', 'Fornecimento continuado', 'Execução de obra pública'];

function settleSyncRun(record: StoredDomainRecord): void {
  const region = relatedRow('CompanyRegion', record.region, 'name');
  const states = list(record.states ?? region?.states);
  const keywords = list(record.keywords ?? region?.keywords);
  if (states.length === 0) {
    patchRow('SyncRun', record.id, { status: '失败', fetched: 0, inserted: 0, rateLimited: 0, message: '同步规则要求按 UF 过滤，配置没有 UF，拒绝全量查询。' });
    return;
  }
  // 模拟：每个 UF 一次请求（1 次/秒限速），每个 UF 落 1 条命中关键词的新机会。
  const inserted: string[] = [];
  const existing = rowsOf('Tender');
  states.forEach((uf, i) => {
    const keyword = keywords[i % Math.max(1, keywords.length)] ?? '';
    const title = `${MOCK_TITLES[(existing.length + i) % MOCK_TITLES.length]} — ${keyword} (${uf})`;
    if (existing.some(row => row.title === title)) return;
    const code = nextCode('Tender', 'LIC-', 5);
    insertRow('Tender', { code, title, agency: `Prefeitura (${uf})`, state: uf, modality: list(region?.modalities)[0] ?? '待定', keywords: keyword, description: `AlertaLicitação 同步（${record.code ?? ''}）命中关键词「${keyword}」。`, sourceUrl: `https://alertalicitacao.com.br/licitacao/${Date.now() % 100000000}${i}`, publishedAt: isoDay(0), deadline: isoDay(21), estimatedValue: 250000 + i * 75000, company: region?.company ?? null, region: region?.id ?? null, status: '新增' });
    inserted.push(code);
  });
  patchRow('SyncRun', record.id, { status: '成功', startedAt: blank(record.startedAt) ? new Date().toISOString() : record.startedAt, fetched: states.length * 12, inserted: inserted.length, rateLimited: Math.max(0, states.length - 1), message: `按 UF 逐州查询（${states.join('、')}），1 次/秒限速；新增 ${inserted.length} 条：${inserted.join('、') || '无'}。` });
  if (region) patchRow('CompanyRegion', region.id, { lastSyncAt: new Date().toISOString() });
  if (region?.company) notifyCompanyUsers(region.company, `同步完成：新增 ${inserted.length} 条机会`, `${String(region.name)} 同步完成（${states.join('、')}），新增 ${inserted.length} 条招标机会。`, '同步完成');
}

function settleReport(record: StoredDomainRecord): void {
  const tender = relatedRow('Tender', record.tender, 'code');
  if (!tender) { patchRow('Report', record.id, { status: '失败', message: '找不到招标机会。' }); return; }
  const company = record.company ?? tender.company ?? null;
  const code = String(record.code ?? nextCode('Report', 'RPT-', 5));
  const value = Number(tender.estimatedValue ?? 0);
  const lines = ['LicitaIA - Relatorio de Licitacao', `Codigo: ${String(tender.code ?? '')}`, `Titulo: ${String(tender.title ?? '')}`, `Orgao: ${String(tender.agency ?? '')}`, `UF: ${String(tender.state ?? '')}   Modalidade: ${String(tender.modality ?? '')}`, `Publicacao: ${String(tender.publishedAt ?? '')}   Prazo: ${String(tender.deadline ?? '')}`, `Valor estimado: R$ ${value.toLocaleString('pt-BR')}`, `Palavras-chave: ${String(tender.keywords ?? '')}`, `Fonte: ${String(tender.sourceUrl ?? '')}`, '', 'Tabela: Item | Descricao | Valor', ` 1 | ${String(tender.title ?? '').slice(0, 40)} | R$ ${value.toLocaleString('pt-BR')}`, '', `Gerado em ${new Date().toISOString()} por LicitaIA (mock Puppeteer, caracteres especiais: & % # <>)`];
  patchRow('Report', record.id, { file: pdfDataUrl(`${code}.pdf`, lines), pages: 1, generatedAt: new Date().toISOString(), company, status: '已生成', message: 'PDF 渲染完成（文本、表格行、特殊字符）。' });
  notifyCompanyUsers(company, `报告 ${code} 已生成`, `「${String(tender.title ?? '')}」的 PDF 报告已生成，可在 PDF 报告页下载。`, '报告已生成');
}

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    if (context.entity === 'Tender' && blank(input.status)) return { ...input, status: '新增' };
    if (context.entity === 'SyncRun') { const next: Values = { ...input }; if (blank(next.startedAt)) next.startedAt = new Date().toISOString(); if (blank(next.triggeredBy)) next.triggeredBy = '手动'; if (blank(next.status)) next.status = '进行中'; return next; }
    return undefined;
  },
  afterCreate(record, context) {
    if (context.entity === 'SyncRun' && record.status === '进行中') settleSyncRun(record);
    if (context.entity === 'Report' && record.status === '生成中') settleReport(record);
  },
};
