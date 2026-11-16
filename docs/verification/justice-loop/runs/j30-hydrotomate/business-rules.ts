import type { MutationAuthorizationContext } from './mutation-authorization';
import { DomainRepositoryError } from './error';
import { domainDatabase } from './database';
import type { DomainActor, StoredDomainRecord } from './types';
import type { ScheduledJob } from './scheduled-job-types';
import { randomUUID } from 'node:crypto';
export type { ScheduledJob } from './scheduled-job-types';
export { DomainRepositoryError };

/** Which write is running, and against what. `record`/`to` are absent on a create. */
export type BusinessRuleContext = {
  readonly entity: string;
  readonly actor: DomainActor;
  readonly record?: StoredDomainRecord;
  readonly to?: string;
  readonly values?: Readonly<Record<string, unknown>>;
};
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

// Regras de negócio do HydroTomate — o que o contrato declarativo não sabe dizer:
//  1. vencimento e desconto de uma NF-e de venda saem da regra de pagamento do cliente e do desconto da loja;
//  2. marcar uma nota como paga calcula o desconto por antecipação (2% ao mês) e lança a entrada no caixa;
//  3. chNFe é único — a mesma NF-e importada duas vezes é recusada; o XML preenche a nota e gera os itens;
//  4. uma nota de compra gera as suas parcelas; pagar a última parcela paga a nota; a saída vai para o caixa;
//  5. o estoque atual de um produto é a soma dos movimentos e uma saída maior do que o estoque é recusada;
//  6. a apuração mensal de impostos por empresa/regime é refeita a cada nota de venda (canceladas ficam fora);
//  7. um extrato OFX/CSV enviado vira lançamentos de caixa.
// Datas são calendários puros (AAAA-MM-DD) tratados em UTC; fim de semana é sempre empurrado para a segunda.
type Row = { id: string } & Record<string, unknown>;
const selectRows = domainDatabase.prepare('SELECT id, data FROM manus_records WHERE entity = ?');
const writeRow = domainDatabase.prepare('UPDATE manus_records SET data = ?, version = version + 1, updated_at = ? WHERE entity = ? AND id = ?');
const insertRow = domainDatabase.prepare('INSERT INTO manus_records (entity, id, owner_id, tenant_id, version, data, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?)');
const rowsOf = (entity: string): Row[] => (selectRows.all(entity) as { id: string; data: string }[])
  .map(row => ({ ...(JSON.parse(row.data) as Record<string, unknown>), id: row.id }));
const saveRow = (entity: string, row: Row): void => { const { id, ...data } = row; writeRow.run(JSON.stringify(data), Date.now(), entity, id); };
const addRow = (entity: string, data: Record<string, unknown>, actor: DomainActor): Row => {
  const id = randomUUID(); const now = Date.now();
  insertRow.run(entity, id, actor.id ?? null, (actor as { tenantId?: string | null }).tenantId ?? null, JSON.stringify(data), now, now);
  return { ...data, id };
};
const num = (value: unknown): number => (typeof value === 'number' ? value : Number(value) || 0);
const money = (value: number): number => Math.round(value * 100) / 100;
const text = (value: unknown): string => (value === null || value === undefined ? '' : String(value)).trim();
/** Uma referência de relação chega como id da linha ou como o primaryField do alvo: os dois valem. */
const sameRecord = (row: Row, reference: unknown, identity: string): boolean => {
  const key = text(reference); return key !== '' && (row.id === key || text(row[identity]) === key);
};
const findRow = (entity: string, reference: unknown, identity: string): Row | undefined => rowsOf(entity).find(row => sameRecord(row, reference, identity));

// ---- calendário -------------------------------------------------------------------------------
const day = (iso: unknown): Date | null => { const m = /^(\d{4})-(\d{2})-(\d{2})/u.exec(text(iso)); return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null; };
const isoOf = (date: Date): string => date.toISOString().slice(0, 10);
const addDays = (date: Date, days: number): Date => new Date(date.getTime() + days * 86_400_000);
const monthEnd = (year: number, month0: number): Date => new Date(Date.UTC(year, month0 + 1, 0));
/** Sábado e domingo caem na segunda-feira seguinte. */
export const nextBusinessDay = (date: Date): Date => { const w = date.getUTCDay(); return w === 6 ? addDays(date, 2) : w === 0 ? addDays(date, 1) : date; };
export const lastBusinessDay = (year: number, month0: number): Date => { let d = monthEnd(year, month0); while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d = addDays(d, -1); return d; };
const todayIso = (): string => isoOf(new Date());

/** Vencimento pela regra de pagamento do cliente, a partir da emissão. */
export function dueDateFor(rule: string, issued: Date): Date {
  const y = issued.getUTCFullYear(), m = issued.getUTCMonth(), d = issued.getUTCDate();
  let due: Date;
  switch (rule) {
    case 'quinzenal': // Camarões: paga no dia 15 ou no último dia do mês, o primeiro depois da emissão
      due = d < 15 ? new Date(Date.UTC(y, m, 15)) : monthEnd(y, m); break;
    case 'quarenta_cinco_dias': { // Nordestão: 45 dias, ajustado para o dia 10 ou 25 seguinte
      const base = addDays(issued, 45); const by = base.getUTCFullYear(), bm = base.getUTCMonth(), bd = base.getUTCDate();
      due = bd <= 10 ? new Date(Date.UTC(by, bm, 10)) : bd <= 25 ? new Date(Date.UTC(by, bm, 25)) : new Date(Date.UTC(by, bm + 1, 10)); break;
    }
    case 'dia_10_seguinte': due = new Date(Date.UTC(y, m + 1, 10)); break; // MJ de Gois
    default: due = issued; // à vista
  }
  return nextBusinessDay(due);
}

// ---- nota de venda ------------------------------------------------------------------------------
const xmlTag = (xml: string, tag: string): string => { const m = new RegExp(`<${tag}(?:\\s[^>]*)?>([^<]*)</${tag}>`, 'u').exec(xml); return m ? m[1].trim() : ''; };
const xmlBlock = (xml: string, tag: string): string => { const m = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'u').exec(xml); return m ? m[1] : ''; };
const decodeUpload = (value: unknown): string | null => {
  const raw = text(value); const cut = raw.indexOf(';base64,');
  if (!raw.startsWith('data:') || cut < 0) return null;
  try { return Buffer.from(raw.slice(cut + 8), 'base64').toString('utf8'); } catch { return null; }
};
type NfeItem = { descricao: string; quantidade: number; valorUnitario: number; pedido: string };
/** O que uma NF-e traz: chave, número, emissão, total, destinatário, nº do pedido e os itens. */
export function parseNfe(xml: string) {
  const items: NfeItem[] = [];
  for (const det of xml.match(/<det(?:\s[^>]*)?>[\s\S]*?<\/det>/gu) ?? []) {
    const prod = xmlBlock(det, 'prod');
    items.push({ descricao: xmlTag(prod, 'xProd'), quantidade: num(xmlTag(prod, 'qCom')), valorUnitario: num(xmlTag(prod, 'vUnCom')), pedido: xmlTag(prod, 'xPed') });
  }
  const ide = xmlBlock(xml, 'ide'); const emit = xmlBlock(xml, 'emit'); const dest = xmlBlock(xml, 'dest');
  return {
    chave: xmlTag(xml, 'chNFe') || (/Id="NFe(\d{44})"/u.exec(xml)?.[1] ?? ''),
    numero: xmlTag(ide, 'nNF'), emissao: xmlTag(ide, 'dhEmi').slice(0, 10) || xmlTag(ide, 'dEmi').slice(0, 10),
    total: num(xmlTag(xmlBlock(xml, 'ICMSTot'), 'vNF')), emitente: xmlTag(emit, 'xNome'), emitenteCnpj: xmlTag(emit, 'CNPJ'),
    destinatario: xmlTag(dest, 'xNome'), destinatarioCnpj: xmlTag(dest, 'CNPJ'),
    pedido: items.map(item => item.pedido).find(Boolean) ?? '', items,
  };
}
/** Uma NF-e recém-enviada preenche o que a nota ainda não diz. Nunca sobrescreve o que a pessoa digitou. */
function fillFromXml(input: Values): Values {
  const xml = decodeUpload(input.arquivoXml); if (!xml || !/<(?:NFe|nfeProc|infNFe)\b/u.test(xml)) return input;
  const nfe = parseNfe(xml); const out: Values = { ...input };
  if (!text(out.numero) && nfe.numero) out.numero = nfe.numero;
  if (!text(out.chaveAcesso) && nfe.chave) out.chaveAcesso = nfe.chave;
  if (!text(out.dataEmissao) && nfe.emissao) out.dataEmissao = nfe.emissao;
  if (!num(out.valorBruto) && nfe.total) out.valorBruto = nfe.total;
  if (!text(out.cliente) && nfe.destinatario) {
    const cliente = rowsOf('Cliente').find(row => text(row.nome).toLowerCase() === nfe.destinatario.toLowerCase() || (nfe.destinatarioCnpj && text(row.cnpj).replace(/\D/gu, '') === nfe.destinatarioCnpj));
    if (cliente) out.cliente = cliente.id;
  }
  if (!text(out.empresa) && nfe.emitente) out.empresa = /\bAS\b/u.test(nfe.emitente) ? 'AS' : /EXN/u.test(nfe.emitente) ? 'EXN' : out.empresa;
  if (!text(out.pedido) && nfe.pedido) { const pedido = findRow('Pedido', nfe.pedido, 'numero'); if (pedido) out.pedido = pedido.id; }
  return out;
}
/** Vencimento pela regra do cliente, desconto pela loja (ou padrão do cliente), líquido = bruto − desconto. */
function priceInvoice(values: Values, previous?: Row): Values {
  const merged: Values = { ...(previous ?? {}), ...values };
  const out: Values = { ...values };
  const cliente = findRow('Cliente', merged.cliente, 'nome'); const loja = findRow('Loja', merged.loja, 'nome');
  const issued = day(merged.dataEmissao);
  if (!text(merged.dataVencimento) && cliente && issued) out.dataVencimento = isoOf(dueDateFor(text(cliente.regraPagamento), issued));
  if (merged.descontoPercentual === undefined || merged.descontoPercentual === null || merged.descontoPercentual === '') {
    const pct = loja && loja.desconto !== undefined && loja.desconto !== null && loja.desconto !== '' ? num(loja.desconto) : cliente ? num(cliente.descontoPadrao) : 0;
    out.descontoPercentual = pct; merged.descontoPercentual = pct;
  }
  const liquidUntouched = !('valorLiquido' in values) || values.valorLiquido === undefined || values.valorLiquido === null || values.valorLiquido === '' || num(values.valorLiquido) === 0;
  if (liquidUntouched && (previous === undefined || 'valorBruto' in values || 'descontoPercentual' in values || 'loja' in values || 'cliente' in values)) {
    out.valorLiquido = money(num(merged.valorBruto) * (1 - num(merged.descontoPercentual) / 100));
  }
  return out;
}
/** Desconto por antecipação: 2% ao mês (pro rata por dia) sobre o líquido, pelos dias pagos antes do vencimento. */
export function earlyPaymentDiscount(net: number, due: Date | null, paid: Date | null): number {
  if (!due || !paid) return 0;
  const daysEarly = Math.floor((due.getTime() - paid.getTime()) / 86_400_000);
  return daysEarly > 0 ? money(net * 0.02 * daysEarly / 30) : 0;
}
function cashEntry(actor: DomainActor, data: Record<string, unknown>): void {
  addRow('LancamentoCaixa', data, actor);
}

// ---- impostos -----------------------------------------------------------------------------------
const RATES = { pis: 0.0065, cofins: 0.03, irpj: 0.012, csll: 0.0108, simples: 0.04 } as const;
const regimeOf = (empresa: string): 'simples_nacional' | 'lucro_presumido' => (empresa === 'AS' ? 'lucro_presumido' : 'simples_nacional');
/** Refaz a apuração de uma empresa numa competência a partir das notas de venda não canceladas emitidas nela. */
export function recomputeTax(empresa: string, competencia: string, actor: DomainActor): Row | null {
  if (!/^\d{4}-\d{2}$/u.test(competencia) || !empresa) return null;
  const receita = money(rowsOf('NotaVenda')
    .filter(nota => text(nota.empresa) === empresa && text(nota.situacao) !== 'cancelada' && text(nota.dataEmissao).startsWith(competencia))
    .reduce((sum, nota) => sum + num(nota.valorLiquido), 0));
  const regime = regimeOf(empresa);
  const [y, m] = competencia.split('-').map(Number); const month0 = m - 1;
  const simples = regime === 'simples_nacional';
  const taxes = simples
    ? { das: money(receita * RATES.simples), pis: 0, cofins: 0, irpj: 0, csll: 0 }
    : { das: 0, pis: money(receita * RATES.pis), cofins: money(receita * RATES.cofins), irpj: money(receita * RATES.irpj), csll: money(receita * RATES.csll) };
  // DAS vence no dia 20 do mês seguinte; PIS/COFINS no dia 25; IRPJ/CSLL no último dia útil do mês seguinte ao trimestre.
  const vencimento = isoOf(nextBusinessDay(new Date(Date.UTC(y, month0 + 1, simples ? 20 : 25))));
  const quarterEnd0 = Math.floor(month0 / 3) * 3 + 2;
  const vencimentoTrimestral = simples ? '' : isoOf(lastBusinessDay(y, quarterEnd0 + 1));
  const referencia = `${empresa} ${competencia}`;
  const existing = rowsOf('ImpostoMensal').find(row => text(row.empresa) === empresa && text(row.competencia) === competencia);
  const data: Record<string, unknown> = { ...(existing ?? {}), referencia, empresa, regime, competencia, receita, ...taxes, vencimento, vencimentoTrimestral, situacao: text(existing?.situacao) || 'apurado' };
  if (existing) { saveRow('ImpostoMensal', { ...data, id: existing.id } as Row); return { ...data, id: existing.id } as Row; }
  if (receita === 0) return null;
  return addRow('ImpostoMensal', data, actor);
}
const competenciaOf = (nota: Row | Values): string => text(nota.dataEmissao).slice(0, 7);

// ---- estoque ------------------------------------------------------------------------------------
const stockOf = (produto: Row): number => rowsOf('MovimentoEstoque')
  .filter(mov => sameRecord(produto, mov.produto, 'nome'))
  .reduce((sum, mov) => sum + (text(mov.tipo) === 'saida' ? -num(mov.quantidade) : num(mov.quantidade)), 0);
function refreshStock(reference: unknown): void {
  const produto = findRow('Produto', reference, 'nome'); if (!produto) return;
  const estoqueAtual = stockOf(produto);
  saveRow('Produto', { ...produto, estoqueAtual, estoqueBaixo: estoqueAtual <= num(produto.estoqueMinimo) });
}

// ---- extrato OFX/CSV ----------------------------------------------------------------------------
type Statement = { data: string; descricao: string; valor: number; documento: string };
export function parseStatement(content: string): Statement[] {
  const out: Statement[] = [];
  if (/<STMTTRN>/iu.test(content)) {
    for (const block of content.match(/<STMTTRN>[\s\S]*?<\/STMTTRN>/giu) ?? []) {
      const tag = (name: string): string => (new RegExp(`<${name}>([^<\\r\\n]*)`, 'iu').exec(block)?.[1] ?? '').trim();
      const posted = tag('DTPOSTED'); const amount = Number(tag('TRNAMT').replace(',', '.'));
      if (!/^\d{8}/u.test(posted) || !Number.isFinite(amount) || amount === 0) continue;
      out.push({ data: `${posted.slice(0, 4)}-${posted.slice(4, 6)}-${posted.slice(6, 8)}`, descricao: tag('MEMO') || tag('NAME') || 'Lançamento importado', valor: amount, documento: tag('FITID') });
    }
    return out;
  }
  const lines = content.split(/\r?\n/u).map(line => line.trim()).filter(Boolean);
  const separator = (lines[0] ?? '').includes(';') ? ';' : (lines[0] ?? '').includes('\t') ? '\t' : ',';
  for (const line of lines) {
    const cells = line.split(separator).map(cell => cell.replace(/^"|"$/gu, '').trim());
    if (cells.length < 3) continue;
    const dateCell = cells.find(cell => /^\d{4}-\d{2}-\d{2}$|^\d{2}\/\d{2}\/\d{4}$/u.test(cell)); if (!dateCell) continue;
    const iso = /^\d{2}\//u.test(dateCell) ? `${dateCell.slice(6, 10)}-${dateCell.slice(3, 5)}-${dateCell.slice(0, 2)}` : dateCell;
    const amountCell = [...cells].reverse().find(cell => cell !== dateCell && /^-?\d[\d.]*(?:,\d+)?$|^-?\d+(?:\.\d+)?$/u.test(cell)); if (!amountCell) continue;
    const amount = Number(amountCell.includes(',') ? amountCell.replace(/\./gu, '').replace(',', '.') : amountCell);
    if (!Number.isFinite(amount) || amount === 0) continue;
    const descricao = cells.find(cell => cell !== dateCell && cell !== amountCell && cell !== '') ?? 'Lançamento importado';
    out.push({ data: iso, descricao, valor: amount, documento: '' });
  }
  return out;
}


// ---- criação de notas (o formulário e a importação por arquivo passam pelo mesmo caminho) ----
function prepareNotaVenda(input: Values, previousId?: string): Values {
  const filled = fillFromXml(input);
  const missing = [['numero', 'número'], ['cliente', 'cliente'], ['dataEmissao', 'data de emissão'], ['valorBruto', 'valor bruto']]
    .filter(([key]) => (key === 'valorBruto' ? !num(filled[key]) : !text(filled[key]))).map(([, label]) => label);
  if (missing.length > 0) {
    throw new DomainRepositoryError('BAD_REQUEST', `Envie o XML da NF-e ou informe ${missing.join(', ')} — a nota não pode ser gravada sem isso`);
  }
  const chave = text(filled.chaveAcesso);
  if (chave && rowsOf('NotaVenda').some(row => row.id !== previousId && text(row.chaveAcesso) === chave)) {
    throw new DomainRepositoryError('CONFLICT', `NF-e já importada: a chave ${chave} pertence a outra nota de venda (duplicidade recusada)`);
  }
  return priceInvoice(filled);
}
function afterNotaVenda(row: Row, actor: DomainActor): void {
  const xml = decodeUpload(row.arquivoXml);
  if (xml) {
    const nfe = parseNfe(xml);
    for (const item of nfe.items) {
      if (!item.descricao) continue;
      const pedido = item.pedido ? findRow('Pedido', item.pedido, 'numero') : undefined;
      addRow('ItemNotaVenda', { descricao: item.descricao, nota: row.id, pedido: pedido?.id ?? (text(row.pedido) || undefined), quantidade: item.quantidade, valorUnitario: item.valorUnitario }, actor);
    }
  }
  recomputeTax(text(row.empresa), competenciaOf(row), actor);
}
/** Uma nota de compra também nasce de um XML: o emitente é o fornecedor, o destinatário diz qual das nossas empresas comprou. */
function prepareNotaCompra(input: Values, previousId?: string): Values {
  const xml = decodeUpload(input.arquivoXml); const out: Values = { ...input };
  if (xml && /<(?:NFe|nfeProc|infNFe|retArquivoXML)\b/u.test(xml)) {
    const nfe = parseNfe(xml);
    if (!text(out.numero) && nfe.numero) out.numero = nfe.numero;
    if (!text(out.chaveAcesso) && nfe.chave) out.chaveAcesso = nfe.chave;
    if (!text(out.fornecedor) && nfe.emitente) out.fornecedor = nfe.emitente;
    if (!text(out.dataEmissao) && nfe.emissao) out.dataEmissao = nfe.emissao;
    if (!num(out.valorTotal) && nfe.total) out.valorTotal = nfe.total;
    if (!text(out.empresa) && nfe.destinatario) out.empresa = /\bAS\b/u.test(nfe.destinatario) ? 'AS' : /EXN/u.test(nfe.destinatario) ? 'EXN' : out.empresa;
  }
  if (!num(out.numeroParcelas)) out.numeroParcelas = 1;
  const missing = [['numero', 'número'], ['fornecedor', 'fornecedor'], ['dataEmissao', 'data de emissão'], ['valorTotal', 'valor total'], ['empresa', 'empresa']]
    .filter(([key]) => (key === 'valorTotal' ? !num(out[key]) : !text(out[key]))).map(([, label]) => label);
  if (missing.length > 0) throw new DomainRepositoryError('BAD_REQUEST', `Envie o XML da nota ou informe ${missing.join(', ')}`);
  const chave = text(out.chaveAcesso);
  if (chave && rowsOf('NotaCompra').some(row => row.id !== previousId && text(row.chaveAcesso) === chave)) {
    throw new DomainRepositoryError('CONFLICT', `Nota já importada: a chave ${chave} pertence a outra nota de compra (duplicidade recusada)`);
  }
  return out;
}
function afterNotaCompra(row: Row, actor: DomainActor): void {
  const n = Math.max(1, Math.min(12, Math.round(num(row.numeroParcelas)) || 1));
  const total = money(num(row.valorTotal)); const base = money(Math.floor(total / n * 100) / 100);
  const issued = day(row.dataEmissao) ?? new Date();
  for (let k = 1; k <= n; k++) {
    const valor = k === n ? money(total - base * (n - 1)) : base;
    addRow('ParcelaCompra', { numero: `${text(row.numero)} ${k}/${n}`, nota: row.id, parcela: k, dataVencimento: isoOf(nextBusinessDay(addDays(issued, 30 * k))), valor, situacao: 'aberta', valorPago: 0 }, actor);
  }
}

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    switch (context.entity) {
      case 'NotaVenda': return prepareNotaVenda(input);
      case 'NotaCompra': return prepareNotaCompra(input);
      case 'MovimentoEstoque': {
        if (text(input.tipo) !== 'saida') return input;
        const produto = findRow('Produto', input.produto, 'nome'); if (!produto) return input;
        const available = stockOf(produto);
        if (available <= 0) throw new DomainRepositoryError('BAD_REQUEST', `Estoque zerado: ${text(produto.nome)} não tem saldo para saída`);
        if (num(input.quantidade) > available) throw new DomainRepositoryError('BAD_REQUEST', `Saída maior que o estoque: ${text(produto.nome)} tem ${available} ${text(produto.unidade)} disponíveis`);
        return input;
      }
      case 'ImportacaoExtrato': return { ...input, linhasImportadas: 0 };
      case 'ImportacaoNfe': {
        if (!decodeUpload(input.arquivo)) throw new DomainRepositoryError('BAD_REQUEST', 'Envie o arquivo XML da NF-e');
        return { ...input, notaGerada: '' };
      }
      case 'ParcelaCompra': return { ...input, valorPago: text(input.situacao) === 'paga' ? num(input.valor) : 0 };
      default: return input;
    }
  },
  afterCreate(record, context) {
    const row = record as Row;
    switch (context.entity) {
      case 'NotaVenda': afterNotaVenda(row, context.actor); return;
      case 'NotaCompra': afterNotaCompra(row, context.actor); return;
      case 'MovimentoEstoque': refreshStock(row.produto); return;
      case 'ImportacaoExtrato': {
        const content = decodeUpload(row.arquivo); if (!content) return;
        const entries = parseStatement(content);
        for (const entry of entries) {
          cashEntry(context.actor, { descricao: entry.descricao, empresa: row.empresa, conta: row.conta, tipo: entry.valor < 0 ? 'saida' : 'entrada', data: entry.data, valor: money(Math.abs(entry.valor)), origem: 'importacao', documento: entry.documento, importacao: row.id });
        }
        saveRow('ImportacaoExtrato', { ...row, linhasImportadas: entries.length });
        return;
      }
      // Um XML enviado vira a nota inteira — de venda (com itens) ou de compra (com parcelas) — pelo mesmo caminho do formulário.
      // Uma chave repetida derruba a importação inteira (a transação desfaz esta linha também), que é o que「去重」pede.
      case 'ImportacaoNfe': {
        const shared = { arquivoXml: row.arquivo, situacao: 'aberta', ...(text(row.empresa) ? { empresa: row.empresa } : {}) };
        if (text(row.tipo) === 'compra') {
          const values = prepareNotaCompra({ ...shared, ...(num(row.parcelas) ? { numeroParcelas: num(row.parcelas) } : {}) });
          const nota = addRow('NotaCompra', values, context.actor); afterNotaCompra(nota, context.actor);
          saveRow('ImportacaoNfe', { ...row, notaGerada: `Nota de compra ${text(nota.numero)} — ${text(nota.fornecedor)}` });
        } else {
          const values = prepareNotaVenda(shared);
          const nota = addRow('NotaVenda', values, context.actor); afterNotaVenda(nota, context.actor);
          saveRow('ImportacaoNfe', { ...row, notaGerada: `NF-e ${text(nota.numero)} — ${text(findRow('Cliente', nota.cliente, 'nome')?.nome ?? '')}` });
        }
        return;
      }
      default: return;
    }
  },
  beforeUpdate(input, context) {
    switch (context.entity) {
      case 'NotaVenda': {
        const chave = text(input.chaveAcesso);
        if (chave && rowsOf('NotaVenda').some(row => row.id !== context.record?.id && text(row.chaveAcesso) === chave)) {
          throw new DomainRepositoryError('CONFLICT', `NF-e já importada: a chave ${chave} pertence a outra nota de venda (duplicidade recusada)`);
        }
        return priceInvoice(input, context.record as Row | undefined);
      }
      case 'NotaCompra': {
        const chave = text(input.chaveAcesso);
        if (chave && rowsOf('NotaCompra').some(row => row.id !== context.record?.id && text(row.chaveAcesso) === chave)) {
          throw new DomainRepositoryError('CONFLICT', `Nota já importada: a chave ${chave} pertence a outra nota de compra (duplicidade recusada)`);
        }
        return input;
      }
      case 'Produto': {
        if (!context.record || !('estoqueMinimo' in input)) return input;
        const estoqueAtual = num((context.record as Row).estoqueAtual);
        return { ...input, estoqueBaixo: estoqueAtual <= num(input.estoqueMinimo) };
      }
      default: return input;
    }
  },
  afterUpdate(record, context) {
    const row = record as Row;
    if (context.entity === 'NotaVenda') {
      recomputeTax(text(row.empresa), competenciaOf(row), context.actor);
      const before = context.record as Row | undefined;
      if (before && (text(before.empresa) !== text(row.empresa) || competenciaOf(before) !== competenciaOf(row))) recomputeTax(text(before.empresa), competenciaOf(before), context.actor);
    }
    if (context.entity === 'MovimentoEstoque') { refreshStock(row.produto); const before = context.record as Row | undefined; if (before && text(before.produto) !== text(row.produto)) refreshStock(before.produto); }
    return undefined;
  },
  afterDelete(record, context) {
    const row = record as Row;
    if (context.entity === 'MovimentoEstoque') refreshStock(row.produto);
    if (context.entity === 'NotaVenda') recomputeTax(text(row.empresa), competenciaOf(row), context.actor);
  },
  beforeTransition(context) {
    if (context.entity === 'NotaCompra' && context.to === 'paga' && context.record) {
      const open = rowsOf('ParcelaCompra').filter(p => sameRecord(context.record as Row, p.nota, 'numero') && text(p.situacao) !== 'paga');
      if (open.length > 0) throw new DomainRepositoryError('BAD_REQUEST', `Ainda há ${open.length} parcela(s) em aberto: marque cada parcela como paga primeiro`);
    }
  },
  afterTransition(record, context) {
    const row = record as Row;
    if (context.entity === 'NotaVenda' && context.to === 'paga') {
      const paidOn = text(row.dataPagamento) || todayIso();
      const net = num(row.valorLiquido);
      const desconto = earlyPaymentDiscount(net, day(row.dataVencimento), day(paidOn));
      saveRow('NotaVenda', { ...row, dataPagamento: paidOn, descontoAntecipacao: desconto });
      cashEntry(context.actor, { descricao: `Recebimento NF-e ${text(row.numero)}`, empresa: row.empresa, conta: 'banco', tipo: 'entrada', data: paidOn, valor: money(net - desconto), origem: 'nota_venda', documento: text(row.numero), notaVenda: row.id });
    }
    if (context.entity === 'NotaVenda' && context.to === 'cancelada') recomputeTax(text(row.empresa), competenciaOf(row), context.actor);
    if (context.entity === 'ParcelaCompra' && context.to === 'paga') {
      const paidOn = text(row.dataPagamento) || todayIso();
      saveRow('ParcelaCompra', { ...row, dataPagamento: paidOn, valorPago: num(row.valor) });
      const nota = findRow('NotaCompra', row.nota, 'numero');
      cashEntry(context.actor, { descricao: `Pagamento ${text(row.numero)}${nota ? ` — ${text(nota.fornecedor)}` : ''}`, empresa: nota?.empresa ?? 'EXN', conta: 'banco', tipo: 'saida', data: paidOn, valor: num(row.valor), origem: 'parcela_compra', documento: text(row.numero), parcela: row.id });
      if (nota && text(nota.situacao) === 'aberta') {
        const open = rowsOf('ParcelaCompra').filter(p => p.id !== row.id && sameRecord(nota, p.nota, 'numero') && text(p.situacao) !== 'paga');
        if (open.length === 0) saveRow('NotaCompra', { ...nota, situacao: 'paga' });
      }
    }
  },
};
