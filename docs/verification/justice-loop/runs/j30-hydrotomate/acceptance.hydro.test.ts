// Regras do HydroTomate, exercitadas pelo repositório de verdade (mesmo caminho que o tRPC usa).
// Cada caso roda dentro de um SAVEPOINT e não deixa rastro; o banco de teste começa vazio, então cada
// caso cria os seus próprios clientes, lojas, produtos e pedidos.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { domainRepository } from './repository';
import { domainDatabase } from './database';

const gestor = { id: 'gestor-probe', role: 'gestor' };
const num = (value: unknown): number => Number(value) || 0;
let counter = 0;
const suffix = () => ' T' + Date.now().toString(36) + (counter++).toString(36);
const dataUrl = (name: string, mime: string, content: string): string => {
  const bytes = Buffer.from(content, 'utf8');
  return `data:${mime};name=${encodeURIComponent(name)};sha256=${createHash('sha256').update(bytes).digest('hex')};base64,${bytes.toString('base64')}`;
};
const rowsOf = (entity: string) => domainRepository.list(entity, gestor) as unknown as Array<Record<string, unknown>>;
const caixa = () => rowsOf('LancamentoCaixa');
const cliente = (regra: string, descontoPadrao = 0) => domainRepository.create('Cliente', { nome: 'Cliente' + suffix(), regraPagamento: regra, descontoPadrao }, gestor);
const loja = (clienteId: string, desconto: number) => domainRepository.create('Loja', { nome: 'Loja' + suffix(), cliente: clienteId, desconto }, gestor);
const nota = (values: Record<string, unknown>) => domainRepository.create('NotaVenda', { numero: 'NF' + suffix(), empresa: 'EXN', situacao: 'aberta', ...values }, gestor);
const imposto = (empresa: string, competencia: string) => rowsOf('ImpostoMensal').find(row => row.empresa === empresa && row.competencia === competencia);

describe('HydroTomate — regras de negócio', () => {
  beforeEach(() => { domainDatabase.exec('SAVEPOINT hydro_probe'); });
  afterEach(() => { domainDatabase.exec('ROLLBACK TO SAVEPOINT hydro_probe'); domainDatabase.exec('RELEASE SAVEPOINT hydro_probe'); });

  it('vencimento pela regra do cliente, sempre em dia útil: quinzenal, 45 dias (10/25), dia 10 seguinte, à vista', () => {
    const quinzenal = cliente('quinzenal'); const nordestao = cliente('quarenta_cinco_dias'); const mj = cliente('dia_10_seguinte'); const avista = cliente('a_vista');
    expect(nota({ cliente: quinzenal.id, dataEmissao: '2026-08-18', valorBruto: 100 }).dataVencimento).toBe('2026-08-31'); // fim do mês (segunda)
    expect(nota({ cliente: quinzenal.id, dataEmissao: '2026-08-05', valorBruto: 100 }).dataVencimento).toBe('2026-08-17'); // dia 15 cai no sábado → segunda
    expect(nota({ cliente: nordestao.id, dataEmissao: '2026-08-20', valorBruto: 100 }).dataVencimento).toBe('2026-10-12'); // +45 = 04/10 → dia 10 (sábado) → segunda 12
    expect(nota({ cliente: nordestao.id, dataEmissao: '2026-07-15', valorBruto: 100 }).dataVencimento).toBe('2026-09-10'); // +45 = 29/08 (>25) → dia 10 do mês seguinte
    expect(nota({ cliente: mj.id, dataEmissao: '2026-08-27', valorBruto: 100 }).dataVencimento).toBe('2026-09-10');
    expect(nota({ cliente: avista.id, dataEmissao: '2026-09-05', valorBruto: 100 }).dataVencimento).toBe('2026-09-07'); // sábado → segunda
  });

  it('desconto vem da loja (5% ou 15%), senão do padrão do cliente; o líquido é bruto − desconto e pode ser corrigido à mão', () => {
    const nordestao = cliente('quarenta_cinco_dias', 0); const zonaSul = loja(nordestao.id, 15);
    const nf = nota({ cliente: nordestao.id, loja: zonaSul.id, dataEmissao: '2026-08-20', valorBruto: 12000 });
    expect(num(nf.descontoPercentual)).toBe(15);
    expect(num(nf.valorDesconto)).toBe(1800);
    expect(num(nf.valorLiquido)).toBe(10200);
    const hortifruti = cliente('quinzenal', 2);
    const nf2 = nota({ cliente: hortifruti.id, dataEmissao: '2026-08-05', valorBruto: 4200 });
    expect(num(nf2.descontoPercentual)).toBe(2);
    expect(num(nf2.valorLiquido)).toBe(4116);
    const corrigida = domainRepository.update('NotaVenda', nf2.id, { valorLiquido: 4100 }, nf2.version, gestor);
    expect(num(corrigida.valorLiquido)).toBe(4100);
  });

  it('a mesma chNFe não entra duas vezes: a segunda importação é recusada e nada é gravado', () => {
    const c = cliente('a_vista');
    const chave = '35260812345678000190550010000099991000099990';
    nota({ cliente: c.id, dataEmissao: '2026-09-01', valorBruto: 500, chaveAcesso: chave });
    const before = rowsOf('NotaVenda').length;
    expect(() => nota({ cliente: c.id, dataEmissao: '2026-09-02', valorBruto: 700, chaveAcesso: chave })).toThrow(/duplicidade/u);
    expect(rowsOf('NotaVenda').length).toBe(before);
  });

  it('o XML da NF-e preenche número, chave, emissão, total e cliente, gera os itens e liga o pedido pelo xPed', () => {
    const c = domainRepository.create('Cliente', { nome: 'NORDESTAO SUPERMERCADOS LTDA' + suffix(), regraPagamento: 'quarenta_cinco_dias', descontoPadrao: 0 }, gestor);
    const pedido = domainRepository.create('Pedido', { numero: 'PED' + suffix(), cliente: c.id, produto: 'Tomate Italiano cx 20 kg', quantidade: 800, dataPedido: '2026-08-14' }, gestor);
    const xml = `<?xml version="1.0"?><nfeProc><NFe><infNFe Id="NFe35260898765432000101550010000003181000003180"><ide><nNF>318</nNF><dhEmi>2026-08-20T10:00:00-03:00</dhEmi></ide>
      <emit><CNPJ>98765432000101</CNPJ><xNome>AS AGRO LTDA</xNome></emit><dest><CNPJ>23456789000101</CNPJ><xNome>${String(c.nome)}</xNome></dest>
      <det nItem="1"><prod><xProd>Tomate Italiano cx 20 kg</xProd><qCom>500.0000</qCom><vUnCom>20.00</vUnCom><xPed>${String(pedido.numero)}</xPed></prod></det>
      <det nItem="2"><prod><xProd>Tomate Grape Sweet cx 20 kg</xProd><qCom>100.0000</qCom><vUnCom>20.00</vUnCom><xPed>${String(pedido.numero)}</xPed></prod></det>
      <total><ICMSTot><vNF>12000.00</vNF></ICMSTot></total></infNFe></NFe><protNFe><infProt><chNFe>35260898765432000101550010000003181000003180</chNFe></infProt></protNFe></nfeProc>`;
    const nf = domainRepository.create('NotaVenda', { situacao: 'aberta', arquivoXml: dataUrl('nfe-318.xml', 'application/xml', xml) }, gestor);
    expect(nf.numero).toBe('318');
    expect(nf.chaveAcesso).toBe('35260898765432000101550010000003181000003180');
    expect(nf.dataEmissao).toBe('2026-08-20');
    expect(num(nf.valorBruto)).toBe(12000);
    expect(nf.empresa).toBe('AS');
    expect(nf.cliente).toBe(c.id);
    expect(nf.pedido).toBe(pedido.id);
    const itens = rowsOf('ItemNotaVenda').filter(row => row.nota === nf.id);
    expect(itens.length).toBe(2);
    expect(itens.reduce((sum, row) => sum + num(row.valorTotal), 0)).toBe(12000);
    const pedidoDepois = domainRepository.get('Pedido', pedido.id, gestor);
    expect(num(pedidoDepois.quantidadeFaturada)).toBe(600);
    expect(num(pedidoDepois.saldoAEnviar)).toBe(200);
  });

  it('marcar como paga: desconto por antecipação de 2% ao mês pro rata, entrada no caixa pelo líquido descontado, imposto do mês refeito', () => {
    const camaroes = cliente('quinzenal', 0);
    const receitaAntes = num(imposto('EXN', '2026-08')?.receita);
    const nf = nota({ cliente: camaroes.id, empresa: 'EXN', dataEmissao: '2026-08-18', valorBruto: 8400 });
    expect(nf.dataVencimento).toBe('2026-08-31');
    const comData = domainRepository.update('NotaVenda', nf.id, { dataPagamento: '2026-08-25' }, nf.version, gestor);
    const caixaAntes = caixa().length;
    const paga = domainRepository.transition('NotaVenda', nf.id, 'paga', comData.version, gestor);
    expect(paga.situacao).toBe('paga');
    expect(num(paga.descontoAntecipacao)).toBe(33.6); // 8400 × 2% × 6/30
    const entradas = caixa().filter(row => row.notaVenda === nf.id);
    expect(entradas.length).toBe(1);
    expect(entradas[0].tipo).toBe('entrada');
    expect(num(entradas[0].valor)).toBe(8366.4);
    expect(caixa().length).toBe(caixaAntes + 1);
    const apuracao = imposto('EXN', '2026-08');
    expect(apuracao?.regime).toBe('simples_nacional');
    expect(num(apuracao?.receita)).toBe(receitaAntes + 8400);
    expect(num(apuracao?.das)).toBe(Math.round(num(apuracao?.receita) * 4) / 100);
    expect(apuracao?.vencimento).toBe('2026-09-21'); // dia 20 cai no domingo
  });

  it('nota cancelada fica na lista mas sai da receita; Lucro Presumido apura PIS/COFINS/IRPJ/CSLL com vencimentos ajustados', () => {
    const c = cliente('a_vista');
    const receitaAntes = num(imposto('AS', '2026-09')?.receita);
    const nf = nota({ cliente: c.id, empresa: 'AS', dataEmissao: '2026-09-02', valorBruto: 6000 });
    const apurada = imposto('AS', '2026-09');
    expect(num(apurada?.receita)).toBe(receitaAntes + 6000);
    expect(num(apurada?.pis)).toBe(Math.round(num(apurada?.receita) * 0.65) / 100);
    expect(num(apurada?.cofins)).toBe(Math.round(num(apurada?.receita) * 3) / 100);
    expect(num(apurada?.irpj)).toBe(Math.round(num(apurada?.receita) * 1.2) / 100);
    expect(num(apurada?.csll)).toBe(Math.round(num(apurada?.receita) * 1.08) / 100);
    expect(apurada?.vencimento).toBe('2026-10-26'); // dia 25 cai no domingo
    expect(apurada?.vencimentoTrimestral).toBe('2026-10-30'); // último dia útil de outubro
    const cancelada = domainRepository.transition('NotaVenda', nf.id, 'cancelada', nf.version, gestor);
    expect(cancelada.situacao).toBe('cancelada');
    expect(rowsOf('NotaVenda').some(row => row.id === nf.id)).toBe(true);
    expect(num(imposto('AS', '2026-09')?.receita)).toBe(receitaAntes);
  });

  it('nota de compra gera as parcelas; pagar uma parcela lança a saída; a nota só fica paga com todas as parcelas pagas', () => {
    const nc = domainRepository.create('NotaCompra', { numero: 'NC' + suffix(), fornecedor: 'Distribuidora Aurora', empresa: 'EXN', dataEmissao: '2026-08-01', valorTotal: 1000, numeroParcelas: 3, situacao: 'aberta' }, gestor);
    const parcelas = rowsOf('ParcelaCompra').filter(row => row.nota === nc.id).sort((a, b) => num(a.parcela) - num(b.parcela));
    expect(parcelas.length).toBe(3);
    expect(parcelas.map(row => num(row.valor))).toEqual([333.33, 333.33, 333.34]);
    expect(parcelas.map(row => row.dataVencimento)).toEqual(['2026-08-31', '2026-09-30', '2026-10-30']);
    expect(() => domainRepository.transition('NotaCompra', nc.id, 'paga', nc.version, gestor)).toThrow(/parcela/u);
    const saidasAntes = caixa().filter(row => row.tipo === 'saida').length;
    for (const parcela of parcelas) {
      const paga = domainRepository.transition('ParcelaCompra', String(parcela.id), 'paga', num(parcela.version), gestor);
      expect(num(paga.valorPago)).toBe(num(parcela.valor));
      expect(String(paga.dataPagamento)).toMatch(/^\d{4}-\d{2}-\d{2}/u);
    }
    expect(caixa().filter(row => row.tipo === 'saida').length).toBe(saidasAntes + 3);
    const notaDepois = domainRepository.get('NotaCompra', nc.id, gestor);
    expect(notaDepois.situacao).toBe('paga');
    expect(num(notaDepois.valorPago)).toBe(1000);
    expect(num(notaDepois.saldoDevedor)).toBe(0);
  });

  it('estoque atual é a soma dos movimentos; saída maior que o saldo (ou com estoque zerado) é recusada; estoque baixo acende no mínimo', () => {
    const produto = domainRepository.create('Produto', { nome: 'Mancozebe' + suffix(), tipo: 'defensivo', unidade: 'kg', estoqueMinimo: 5 }, gestor);
    expect(() => domainRepository.create('MovimentoEstoque', { produto: produto.id, tipo: 'saida', quantidade: 1, data: '2026-09-01' }, gestor)).toThrow(/zerado/u);
    domainRepository.create('MovimentoEstoque', { produto: produto.id, tipo: 'entrada', quantidade: 10, data: '2026-09-01' }, gestor);
    let atual = domainRepository.get('Produto', produto.id, gestor);
    expect(num(atual.estoqueAtual)).toBe(10);
    expect(atual.estoqueBaixo).toBe(false);
    expect(() => domainRepository.create('MovimentoEstoque', { produto: produto.id, tipo: 'saida', quantidade: 20, data: '2026-09-02' }, gestor)).toThrow(/maior que o estoque/u);
    domainRepository.create('MovimentoEstoque', { produto: produto.id, tipo: 'saida', quantidade: 6, data: '2026-09-02' }, gestor);
    atual = domainRepository.get('Produto', produto.id, gestor);
    expect(num(atual.estoqueAtual)).toBe(4);
    expect(atual.estoqueBaixo).toBe(true);
  });

  it('um extrato enviado vira lançamentos: CSV com valores negativos como saída, OFX por <STMTTRN>', () => {
    const csv = 'data;descricao;valor\n2026-08-28;TED DISTRIBUIDORA AURORA;-1800,00\n2026-08-29;PIX RECEBIDO CEASA;2520,50\n';
    const antes = caixa().length;
    const imp = domainRepository.create('ImportacaoExtrato', { descricao: 'Extrato' + suffix(), empresa: 'EXN', conta: 'banco', arquivo: dataUrl('extrato.csv', 'text/csv', csv) }, gestor);
    expect(num(domainRepository.get('ImportacaoExtrato', imp.id, gestor).linhasImportadas)).toBe(2);
    const linhas = caixa().filter(row => row.importacao === imp.id);
    expect(linhas.length).toBe(2);
    expect(linhas.find(row => row.descricao === 'TED DISTRIBUIDORA AURORA')?.tipo).toBe('saida');
    expect(num(linhas.find(row => row.descricao === 'PIX RECEBIDO CEASA')?.valor)).toBe(2520.5);
    expect(linhas.every(row => row.origem === 'importacao')).toBe(true);
    const ofx = 'OFXHEADER:100\n<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>\n<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260829120000<TRNAMT>-89.90<FITID>2026082901<MEMO>TARIFA PACOTE SERVICOS</STMTTRN>\n<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20260831<TRNAMT>8366.40<FITID>2026083102<MEMO>DEPOSITO CAMAROES</STMTTRN>\n</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>';
    const imp2 = domainRepository.create('ImportacaoExtrato', { descricao: 'OFX' + suffix(), empresa: 'EXN', conta: 'banco', arquivo: dataUrl('extrato.ofx', '', ofx) }, gestor);
    const linhas2 = caixa().filter(row => row.importacao === imp2.id);
    expect(linhas2.map(row => [row.data, row.tipo, num(row.valor), row.documento])).toEqual([
      ['2026-08-29', 'saida', 89.9, '2026082901'], ['2026-08-31', 'entrada', 8366.4, '2026083102'],
    ]);
    expect(caixa().length).toBe(antes + 4);
  });
  it('importar NF-e por arquivo (lote de XML): gera a nota de venda com itens e liga o pedido; o mesmo XML de novo é recusado inteiro', () => {
    const c = domainRepository.create('Cliente', { nome: 'CAMAROES HORTIFRUTI LTDA' + suffix(), regraPagamento: 'quinzenal', descontoPadrao: 0 }, gestor);
    const pedido = domainRepository.create('Pedido', { numero: 'PED' + suffix(), cliente: c.id, produto: 'Tomate Italiano cx 20 kg', quantidade: 400, dataPedido: '2026-08-12' }, gestor);
    const xml = `<nfeProc><NFe><infNFe Id="NFe35260812345678000190550010000012451000012450"><ide><nNF>1245</nNF><dhEmi>2026-08-18T08:00:00-03:00</dhEmi></ide><emit><CNPJ>12345678000190</CNPJ><xNome>EXN HORTALICAS LTDA</xNome></emit><dest><xNome>${String(c.nome)}</xNome></dest><det nItem="1"><prod><xProd>Tomate Italiano cx 20 kg</xProd><qCom>400</qCom><vUnCom>21.00</vUnCom><xPed>${String(pedido.numero)}</xPed></prod></det><total><ICMSTot><vNF>8400.00</vNF></ICMSTot></total></infNFe></NFe><protNFe><infProt><chNFe>35260812345678000190550010000012451000012450</chNFe></infProt></protNFe></nfeProc>`;
    const notasAntes = rowsOf('NotaVenda').length;
    const imp = domainRepository.create('ImportacaoNfe', { descricao: 'Lote' + suffix(), tipo: 'venda', arquivo: dataUrl('1245.xml', 'text/xml', xml) }, gestor);
    const nf = rowsOf('NotaVenda').find(row => row.numero === '1245' && row.cliente === c.id);
    expect(nf).toBeTruthy();
    expect(nf?.empresa).toBe('EXN');
    expect(nf?.dataVencimento).toBe('2026-08-31');
    expect(num(nf?.valorLiquido)).toBe(8400);
    expect(rowsOf('ItemNotaVenda').filter(row => row.nota === nf?.id).length).toBe(1);
    expect(num(domainRepository.get('Pedido', pedido.id, gestor).saldoAEnviar)).toBe(0);
    expect(String(domainRepository.get('ImportacaoNfe', imp.id, gestor).notaGerada)).toContain('1245');
    expect(() => domainRepository.create('ImportacaoNfe', { descricao: 'Lote de novo' + suffix(), tipo: 'venda', arquivo: dataUrl('1245.xml', 'text/xml', xml) }, gestor)).toThrow(/duplicidade/u);
    expect(rowsOf('NotaVenda').length).toBe(notasAntes + 1);
  });

  it('importar XML de compra (retArquivoXML/nfeProc): fornecedor é o emitente, a empresa é o destinatário, as parcelas nascem com a nota', () => {
    const xml = `<retArquivoXML><nfeProc><NFe><infNFe Id="NFe35260855555555000155550010000077771000077770"><ide><nNF>7777</nNF><dEmi>2026-08-10</dEmi></ide><emit><CNPJ>55555555000155</CNPJ><xNome>ATACADO BANDEIRANTES LTDA</xNome></emit><dest><xNome>AS AGRO LTDA</xNome></dest><total><ICMSTot><vNF>5400.00</vNF></ICMSTot></total></infNFe></NFe></nfeProc></retArquivoXML>`;
    domainRepository.create('ImportacaoNfe', { descricao: 'Compra' + suffix(), tipo: 'compra', parcelas: 2, arquivo: dataUrl('7777.xml', 'application/xml', xml) }, gestor);
    const nc = rowsOf('NotaCompra').find(row => row.numero === '7777');
    expect(nc?.fornecedor).toBe('ATACADO BANDEIRANTES LTDA');
    expect(nc?.empresa).toBe('AS');
    expect(nc?.dataEmissao).toBe('2026-08-10');
    const parcelas = rowsOf('ParcelaCompra').filter(row => row.nota === nc?.id);
    expect(parcelas.map(row => num(row.valor))).toEqual([2700, 2700]);
    expect(num(domainRepository.get('NotaCompra', String(nc?.id), gestor).saldoDevedor)).toBe(5400);
    expect(() => domainRepository.create('ImportacaoNfe', { descricao: 'Compra repetida' + suffix(), tipo: 'compra', arquivo: dataUrl('7777.xml', 'application/xml', xml) }, gestor)).toThrow(/duplicidade/u);
  });
});
