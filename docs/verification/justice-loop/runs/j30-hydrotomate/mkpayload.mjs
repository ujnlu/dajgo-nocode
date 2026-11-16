import fs from 'node:fs';
const t=(name,label,extra={})=>({name,label,type:'text',...extra});
const opt=(name,label,options,extra={})=>({name,label,type:'text',options,...extra});
const num=(name,label,extra={})=>({name,label,type:'number',validation:{min:0},...extra});
const money=(name,label,extra={})=>({name,label,type:'currency',...extra});
const date=(name,label,extra={})=>({name,label,type:'date',...extra});
const rel=(name,label,relationEntity,extra={})=>({name,label,type:'relation',relationEntity,...extra});
const formula=(name,label,type,formula)=>({name,label,type,derived:true,formula});
const auto=(name,label,prefix)=>({name,label,type:'text',required:true,sourceType:'autonumber',autonumberFormat:{prefix,date:'YYYY',padding:4,separator:'-'}});
const EMPRESA=opt('empresa','Empresa',[{value:'EXN',label:'EXN (Simples Nacional)'},{value:'AS',label:'AS (Lucro Presumido)'}],{required:true});
const CONTA=opt('conta','Conta',[{value:'banco',label:'Banco'},{value:'caixa',label:'Caixa'}],{required:true});
const st=(value,label,category)=>({value,label,category});
const entities=[
 {name:'Estufa',label:'Estufa',requestTerm:['温室','greenhouses'],primaryField:'nome',fields:[
  t('nome','Nome da estufa',{required:true}), num('area','Área (m²)'),
  opt('situacao','Situação',[st('ativa','Ativa','positive'),st('inativa','Inativa','neutral')],{required:true}),
  t('observacoes','Observações',{type:'longText'})]},
 {name:'Plantio',label:'Plantio',requestTerm:['种植','种植计划','plantings'],primaryField:'cultura',primaryFieldRepeats:true,fields:[
  t('cultura','Cultura / variedade',{required:true}), rel('estufa','Estufa','Estufa',{required:true}), date('dataPlantio','Data do plantio',{required:true}),
  num('plantas','Nº de plantas'),
  {name:'situacao',label:'Situação',type:'status',required:true,options:[st('em_andamento','Em andamento','info'),st('encerrado','Encerrado','neutral')],
   transitions:[{from:'em_andamento',to:'encerrado',label:'Encerrar plantio'}]},
  t('observacoes','Observações',{type:'longText'})]},
 {name:'AplicacaoCalda',label:'Aplicação de calda',requestTerm:['Calda','混合液','施肥'],primaryField:'numero',fields:[
  auto('numero','Nº da calda','CALDA'), rel('plantio','Plantio','Plantio',{required:true}), rel('produto','Produto aplicado','Produto',{relationQuery:'insumos-calda'}), date('data','Data da aplicação',{required:true}),
  t('composicao','Composição da calda',{type:'longText',required:true}), num('volumeLitros','Volume (L)')]},
 {name:'Colheita',label:'Registro de produção',requestTerm:['收获','丢弃','生产记录','harvests'],primaryField:'numero',fields:[
  auto('numero','Nº do registro','COL'), rel('plantio','Plantio','Plantio',{required:true}), date('data','Data',{required:true}),
  opt('tipo','Tipo',[st('colheita','Colheita','positive'),st('descarte','Descarte','negative')],{required:true}),
  num('quantidadeCaixas','Quantidade (caixas)',{required:true}), num('pesoBruto','Peso bruto (kg)'), num('pesoCaixa','Peso da caixa (kg)'),
  formula('pesoLiquido','Peso líquido (kg)','number','pesoBruto - pesoCaixa'), t('observacoes','Observações',{type:'longText'})]},
 {name:'Produto',label:'Produto',requestTerm:['产品','products','防御性','叶面肥'],primaryField:'nome',fields:[
  t('nome','Nome do produto',{required:true}),
  opt('tipo','Tipo',[st('defensivo','Defensivo','warning'),st('fertilizante_foliar','Fertilizante foliar','positive'),st('outro','Outro','neutral')],{required:true}),
  opt('unidade','Unidade',['L','kg','un'],{required:true}),
  {name:'estoqueAtual',label:'Estoque atual',type:'number',derived:true}, num('estoqueMinimo','Estoque mínimo'),
  {name:'estoqueBaixo',label:'Estoque baixo',type:'boolean',derived:true}, t('fornecedor','Fornecedor')]},
 {name:'MovimentoEstoque',label:'Movimento de estoque',requestTerm:['库存移动','进出库','stock_movements'],primaryField:'numero',fields:[
  auto('numero','Nº do movimento','MOV'), rel('produto','Produto','Produto',{required:true}),
  opt('tipo','Tipo',[st('entrada','Entrada','positive'),st('saida','Saída','negative')],{required:true}),
  num('quantidade','Quantidade',{required:true}), date('data','Data',{required:true}), rel('plantio','Plantio de destino','Plantio'),
  t('observacoes','Observações',{type:'longText'})]},
 {name:'Cliente',label:'Cliente',requestTerm:['客户','Camaroes','Nordestão','MJ DE GOIS'],primaryField:'nome',fields:[
  t('nome','Nome do cliente',{required:true}), t('cnpj','CNPJ'),
  opt('regraPagamento','Regra de pagamento',[st('quinzenal','Quinzenal (dias 15 e 30)','info'),st('quarenta_cinco_dias','45 dias, ajustado para 10 ou 25','info'),st('dia_10_seguinte','Dia 10 do mês seguinte','info'),st('a_vista','À vista','neutral')],{required:true}),
  {name:'descontoPadrao',label:'Desconto padrão (%)',type:'percent',validation:{min:0,max:100}}, t('contato','Contato')]},
 {name:'Loja',label:'Loja',requestTerm:['门店','stores'],primaryField:'nome',fields:[
  t('nome','Nome da loja',{required:true}), rel('cliente','Cliente','Cliente',{required:true}),
  {name:'desconto',label:'Desconto da loja (%)',type:'percent',validation:{min:0,max:100}}, t('cidade','Cidade')]},
 {name:'NotaVenda',label:'Nota fiscal de venda',requestTerm:['应收发票','应收款','NF-e','receivable_invoices','销售发票'],primaryField:'numero',fields:[
  {name:'arquivoXml',label:'XML da NF-e (preenche a nota)',type:'file'}, t('numero','Nº da NF-e (nNF)'), t('chaveAcesso','Chave de acesso (chNFe)'),
  EMPRESA, rel('cliente','Cliente','Cliente'), rel('loja','Loja','Loja'), rel('pedido','Pedido do cliente','Pedido'),
  date('dataEmissao','Data de emissão'), date('dataVencimento','Vencimento'),
  money('valorBruto','Valor bruto',{validation:{min:0}}), {name:'descontoPercentual',label:'Desconto (%)',type:'percent',validation:{min:0,max:100}},
  formula('valorDesconto','Valor do desconto','currency','valorBruto * descontoPercentual / 100'),
  money('valorLiquido','Valor líquido'), {name:'descontoAntecipacao',label:'Desconto por antecipação',type:'currency',derived:true},
  date('dataPagamento','Data do pagamento'),
  {name:'situacao',label:'Situação',type:'status',required:true,options:[st('aberta','Em aberto','pending'),st('paga','Paga','positive'),st('cancelada','Cancelada','negative')],
   transitions:[{from:'aberta',to:'paga',label:'Marcar como paga'},{from:'aberta',to:'cancelada',label:'Cancelar nota'}]},
  t('observacoes','Observações',{type:'longText'})]},
 {name:'ItemNotaVenda',label:'Item da nota de venda',requestTerm:['发票项','receivable_invoice_items'],primaryField:'descricao',primaryFieldRepeats:true,fields:[
  t('descricao','Produto vendido (descrição da NF-e)',{required:true}), rel('nota','Nota fiscal','NotaVenda',{required:true}), rel('pedido','Pedido','Pedido'),
  num('quantidade','Quantidade (caixas)',{required:true}), money('valorUnitario','Valor unitário',{required:true,validation:{min:0}}),
  formula('valorTotal','Valor total','currency','quantidade * valorUnitario')]},
 {name:'Pedido',label:'Pedido do cliente',requestTerm:['订单','订单管理','customer_orders','发货缺口'],primaryField:'numero',fields:[
  t('numero','Nº do pedido',{required:true}), rel('cliente','Cliente','Cliente',{required:true}), rel('loja','Loja','Loja'), t('produto','Produto pedido (descrição)',{required:true}),
  num('quantidade','Quantidade pedida (caixas)',{required:true}), date('dataPedido','Data do pedido',{required:true}),
  {name:'quantidadeFaturada',label:'Quantidade faturada',type:'number',derived:true,rollup:{entity:'ItemNotaVenda',via:'pedido',aggregate:'sum',field:'quantidade'}},
  formula('saldoAEnviar','Saldo a enviar','number','quantidade - quantidadeFaturada'), t('observacoes','Observações',{type:'longText'})]},
 {name:'NotaCompra',label:'Nota de compra',requestTerm:['应付发票','应付款','采购发票','payable_invoices'],primaryField:'numero',fields:[
  t('numero','Nº da nota',{required:true}), t('chaveAcesso','Chave de acesso (chNFe)'), t('fornecedor','Fornecedor',{required:true}), EMPRESA, date('dataEmissao','Data de emissão',{required:true}),
  money('valorTotal','Valor total',{required:true,validation:{min:0}}), {name:'numeroParcelas',label:'Nº de parcelas',type:'number',required:true,validation:{min:1,max:12}},
  {name:'valorPago',label:'Valor pago',type:'currency',derived:true,rollup:{entity:'ParcelaCompra',via:'nota',aggregate:'sum',field:'valorPago'}},
  formula('saldoDevedor','Saldo devedor','currency','valorTotal - valorPago'), {name:'arquivoXml',label:'XML da nota',type:'file'},
  {name:'situacao',label:'Situação',type:'status',required:true,options:[st('aberta','Em aberto','pending'),st('paga','Paga','positive'),st('cancelada','Cancelada','negative')],
   transitions:[{from:'aberta',to:'paga',label:'Marcar como paga'},{from:'aberta',to:'cancelada',label:'Cancelar nota'}]}]},
 {name:'ParcelaCompra',label:'Parcela a pagar',requestTerm:['分期','分期付款','payable_bills'],primaryField:'numero',fields:[
  t('numero','Parcela',{required:true}), rel('nota','Nota de compra','NotaCompra',{required:true}), num('parcela','Nº da parcela',{required:true}),
  date('dataVencimento','Vencimento',{required:true}), money('valor','Valor',{required:true,validation:{min:0}}),
  {name:'situacao',label:'Situação',type:'status',required:true,options:[st('aberta','Em aberto','pending'),st('paga','Paga','positive')],
   transitions:[{from:'aberta',to:'paga',label:'Marcar como paga'}]},
  date('dataPagamento','Data do pagamento'), {name:'valorPago',label:'Valor pago',type:'currency',derived:true}]},
 {name:'LancamentoCaixa',label:'Lançamento de caixa',requestTerm:['现金流','手工条目','cash_flow_lancamentos','cash_flow_contas'],primaryField:'descricao',primaryFieldRepeats:true,fields:[
  t('descricao','Descrição',{required:true}), EMPRESA, CONTA,
  opt('tipo','Tipo',[st('entrada','Entrada','positive'),st('saida','Saída','negative')],{required:true}),
  date('data','Data',{required:true}), money('valor','Valor',{required:true,validation:{min:0}}),
  opt('origem','Origem',[st('manual','Manual','neutral'),st('nota_venda','Nota de venda','positive'),st('parcela_compra','Parcela de compra','negative'),st('importacao','Importação OFX/CSV','info')]),
  t('documento','Documento de referência'), rel('notaVenda','Nota de venda','NotaVenda'), rel('parcela','Parcela de compra','ParcelaCompra'), rel('importacao','Importação de extrato','ImportacaoExtrato')]},
 {name:'ImportacaoExtrato',label:'Importação de extrato',requestTerm:['OFX','CSV','文件上传'],primaryField:'descricao',fields:[
  t('descricao','Descrição',{required:true}), {name:'arquivo',label:'Arquivo OFX ou CSV',type:'file',required:true}, EMPRESA, CONTA,
  {name:'linhasImportadas',label:'Lançamentos importados',type:'number',derived:true}, t('observacoes','Observações',{type:'longText'})]},
 {name:'ImportacaoNfe',label:'Importação de NF-e (XML)',requestTerm:['导入 NF-e','上传 XML','解析 XML','导入采购发票','XML'],primaryField:'descricao',primaryFieldRepeats:true,fields:[
  t('descricao','Descrição do lote',{required:true}), {name:'arquivo',label:'Arquivo XML da NF-e',type:'file',required:true,batchUpload:'records'},
  opt('tipo','Tipo de nota',[st('venda','Venda (gera conta a receber)','positive'),st('compra','Compra (gera conta a pagar e parcelas)','negative')],{required:true}),
  opt('empresa','Empresa',[{value:'EXN',label:'EXN (Simples Nacional)'},{value:'AS',label:'AS (Lucro Presumido)'}]), {name:'parcelas',label:'Nº de parcelas (compra)',type:'number',validation:{min:1,max:12}},
  {name:'notaGerada',label:'Nota gerada',type:'text',derived:true}, t('observacoes','Observações',{type:'longText'})]},
 {name:'ImpostoMensal',label:'Apuração mensal de impostos',requestTerm:['税收','税金','月度税收','Simples','Lucro Presumido','IRPJ','CSLL'],primaryField:'referencia',fields:[
  t('referencia','Referência',{required:true}), EMPRESA,
  opt('regime','Regime tributário',[st('simples_nacional','Simples Nacional','info'),st('lucro_presumido','Lucro Presumido','info')],{required:true}),
  t('competencia','Competência (AAAA-MM)',{required:true}), money('receita','Receita recebida'),
  money('das','DAS (Simples 4%)'), money('pis','PIS 0,65%'), money('cofins','COFINS 3%'), money('irpj','IRPJ 1,2%'), money('csll','CSLL 1,08%'),
  formula('totalImpostos','Total de impostos','currency','das + pis + cofins + irpj + csll'),
  date('vencimento','Vencimento (ajustado)'), date('vencimentoTrimestral','Vencimento IRPJ/CSLL (trimestral)'),
  opt('situacao','Situação',[st('apurado','Apurado','pending'),st('pago','Pago','positive')])]},
];
const queries=[
 {id:'insumos-calda',label:'Defensivos e fertilizantes foliares',source:'Produto',where:"record.tipo in ['defensivo','fertilizante_foliar']"},
 {id:'impostos-exn',label:'EXN — Simples Nacional',source:'ImpostoMensal',where:"record.empresa == 'EXN'",sort:[{field:'competencia',dir:'desc'}]},
 {id:'impostos-as',label:'AS — Lucro Presumido',source:'ImpostoMensal',where:"record.empresa == 'AS'",sort:[{field:'competencia',dir:'desc'}]},
 {id:'notas-por-emissao',label:'Notas por emissão (mais recente primeiro)',source:'NotaVenda',sort:[{field:'dataEmissao',dir:'desc'}]},
 {id:'parcelas-por-vencimento',label:'Parcelas por vencimento',source:'ParcelaCompra',sort:[{field:'dataVencimento',dir:'asc'}]},
 {id:'caixa-por-data',label:'Caixa por data',source:'LancamentoCaixa',sort:[{field:'data',dir:'desc'}]},
 {id:'producao-por-data',label:'Produção por data',source:'Colheita',sort:[{field:'data',dir:'desc'}]},
];
const grant={read:true,create:true,update:true,delete:true,transitions:true,actions:true};
const list=(id,title,entity,columns,filterFields,extra={})=>({id,route:'/'+id,title,type:'EntityList',entity,actions:['create','update','delete'],columns,filterFields,...extra});
const views=[
 {id:'dashboard',route:'/dashboard',title:'Painel HydroTomate',type:'Dashboard',entities:['NotaVenda','ParcelaCompra','Colheita','Produto'],metrics:[
  {id:'notas',label:'Notas de venda',entity:'NotaVenda',aggregate:'count'},
  {id:'faturado',label:'Valor líquido faturado',entity:'NotaVenda',field:'valorLiquido',aggregate:'sum'},
  {id:'caixas',label:'Caixas registradas',entity:'Colheita',field:'quantidadeCaixas',aggregate:'sum'},
  {id:'parcelas',label:'Parcelas a pagar',entity:'ParcelaCompra',aggregate:'count'}]},
 list('estufas','Estufas','Estufa',['nome','area','situacao'],['situacao']),
 list('plantios','Plantios','Plantio',['cultura','estufa','dataPlantio','plantas','situacao'],['estufa','situacao'],{colorField:'situacao'}),
 list('caldas','Aplicações de calda','AplicacaoCalda',['numero','plantio','produto','data','composicao','volumeLitros'],['plantio','produto','data']),
 list('producao','Registros de produção','Colheita',['numero','plantio','data','tipo','quantidadeCaixas','pesoBruto','pesoCaixa','pesoLiquido'],['plantio','tipo','data'],{query:'producao-por-data'}),
 {id:'producao-calendario',route:'/producao-calendario',title:'Calendário de colheitas',type:'CalendarView',entity:'Colheita',schedule:{dateField:'data',amountField:'quantidadeCaixas',categoryField:'tipo'}},
 list('produtos','Produtos','Produto',['nome','tipo','unidade','estoqueAtual','estoqueMinimo','estoqueBaixo','fornecedor'],['tipo','estoqueBaixo']),
 list('movimentos','Movimentos de estoque','MovimentoEstoque',['numero','produto','tipo','quantidade','data','plantio'],['produto','tipo','data']),
 list('clientes','Clientes','Cliente',['nome','cnpj','regraPagamento','descontoPadrao','contato'],['regraPagamento']),
 list('lojas','Lojas','Loja',['nome','cliente','desconto','cidade'],['cliente']),
 list('notas-venda','Notas fiscais de venda','NotaVenda',['numero','cliente','loja','empresa','dataEmissao','dataVencimento','valorBruto','valorDesconto','valorLiquido','dataPagamento','situacao'],['cliente','empresa','situacao','dataEmissao'],{colorField:'situacao',query:'notas-por-emissao'}),
 list('itens-nota','Itens das notas','ItemNotaVenda',['descricao','nota','pedido','quantidade','valorUnitario','valorTotal'],['nota','pedido']),
 list('pedidos','Pedidos','Pedido',['numero','cliente','loja','produto','quantidade','quantidadeFaturada','saldoAEnviar','dataPedido'],['cliente','dataPedido']),
 list('notas-compra','Notas de compra','NotaCompra',['numero','fornecedor','empresa','dataEmissao','valorTotal','numeroParcelas','valorPago','saldoDevedor','situacao'],['empresa','situacao'],{colorField:'situacao'}),
 list('parcelas','Parcelas a pagar','ParcelaCompra',['numero','nota','parcela','dataVencimento','valor','situacao','dataPagamento','valorPago'],['nota','situacao','dataVencimento'],{colorField:'situacao',query:'parcelas-por-vencimento'}),
 list('fluxo-caixa','Fluxo de caixa','LancamentoCaixa',['descricao','empresa','conta','tipo','data','valor','origem','documento','notaVenda','parcela'],['empresa','conta','tipo','data'],{query:'caixa-por-data'}),
 {id:'fluxo-grafico',route:'/fluxo-grafico',title:'Entradas e saídas',type:'Chart',entity:'LancamentoCaixa',charts:[
  {id:'por-tipo',title:'Entradas × saídas',entity:'LancamentoCaixa',xField:'tipo',yField:'valor',chartType:'bar',aggregate:'sum'},
  {id:'por-empresa',title:'Movimento por empresa',entity:'LancamentoCaixa',xField:'empresa',yField:'valor',chartType:'bar',aggregate:'sum'}]},
 list('importacoes','Importações OFX/CSV','ImportacaoExtrato',['descricao','empresa','conta','linhasImportadas'],['empresa']),
 list('importacoes-nfe','Importar NF-e (XML)','ImportacaoNfe',['descricao','tipo','empresa','notaGerada','parcelas'],['tipo','empresa']),
 list('impostos-exn','Impostos EXN — Simples Nacional (DAS)','ImpostoMensal',['referencia','competencia','receita','das','totalImpostos','vencimento','situacao'],['situacao'],{query:'impostos-exn'}),
 list('impostos-as','Impostos AS — Lucro Presumido','ImpostoMensal',['referencia','competencia','receita','pis','cofins','irpj','csll','totalImpostos','vencimento','vencimentoTrimestral','situacao'],['situacao'],{query:'impostos-as'}),
];
const nav=[['Painel','dashboard'],
 ['Estufas','estufas','Produção'],['Plantios','plantios','Produção'],['Caldas','caldas','Produção'],['Produção','producao','Produção'],['Calendário','producao-calendario','Produção'],
 ['Produtos','produtos','Estoque'],['Movimentos','movimentos','Estoque'],
 ['Importar NF-e','importacoes-nfe','Contas a receber'],['Notas de venda','notas-venda','Contas a receber'],['Itens das notas','itens-nota','Contas a receber'],['Pedidos','pedidos','Contas a receber'],
 ['Notas de compra','notas-compra','Contas a pagar'],['Parcelas','parcelas','Contas a pagar'],
 ['Fluxo de caixa','fluxo-caixa','Caixa e impostos'],['Gráfico','fluxo-grafico','Caixa e impostos'],['Importações OFX/CSV','importacoes','Caixa e impostos'],['Impostos EXN','impostos-exn','Caixa e impostos'],['Impostos AS','impostos-as','Caixa e impostos'],
 ['Clientes','clientes','Cadastros'],['Lojas','lojas','Cadastros']].map(([label,view,group])=>group?{label,view,group}:{label,view});
const pres={Estufa:'Button-like cards, one per greenhouse, showing its active plantings',Plantio:'List grouped by greenhouse with crop, planting date and status',AplicacaoCalda:'Numbered log of spray mixes under their planting',Colheita:'Editable production ledger with gross/box/net weights',Produto:'Inventory table with current stock and a low-stock flag',MovimentoEstoque:'Numbered in/out ledger per product',Cliente:'Customer table with its payment rule and standard discount',Loja:'Stores under their customer with the store discount',NotaVenda:'Invoice ledger with due date, discount, net and payment status; expandable detail',ItemNotaVenda:'Quantity × unit price lines under their invoice',Pedido:'Order table with ordered, invoiced and remaining quantities',NotaCompra:'Purchase invoice with installments, paid and outstanding totals',ParcelaCompra:'Installment ledger with due date and payment status',LancamentoCaixa:'Cash ledger with company, account, type and amount',ImportacaoExtrato:'Upload record with how many entries it produced',ImportacaoNfe:'Upload record that became one invoice (sale or purchase) and its lines or installments',ImpostoMensal:'Monthly tax table per company regime with adjusted due dates'};
const payload={name:'HydroTomate',subtitle:'Gestão de estufas, estoque, notas fiscais, caixa e impostos para produtores de tomate',audience:'tob',locale:'pt-BR',currency:'BRL',
 roles:{defaultRole:'gestor',roles:{gestor:{label:'Gestor da estufa',entities:Object.fromEntries(entities.map(e=>[e.name,{...grant}]))}}},
 views,queries,navigation:nav,roleLandingViews:{gestor:'dashboard'},
 entityPresentation:entities.map(e=>({entityName:e.name,preferredPattern:pres[e.name],rationale:'Named in the request as a core table'})),
 evalAccess:{passcode:'EvalOnly!2026',loginPath:'/login',accounts:[{identifier:'eval.role1@example.test',role:'gestor'}]},
 entities};
fs.writeFileSync('/home/ubuntu/lhs/jt-runs/hydro12/payload.json',JSON.stringify(payload,null,1));
console.log('entities',entities.length,'fields',entities.reduce((n,e)=>n+e.fields.length,0),'views',views.length);
