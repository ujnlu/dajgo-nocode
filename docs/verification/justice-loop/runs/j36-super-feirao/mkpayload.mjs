import fs from 'node:fs';
const t=(name,label,extra={})=>({name,label,type:'text',...extra});
const long=(name,label,extra={})=>({name,label,type:'longText',...extra});
const num=(name,label,extra={})=>({name,label,type:'number',validation:{min:0},...extra});
const money=(name,label,extra={})=>({name,label,type:'currency',...extra});
const st=(value,label,category)=>({value,label,category});
const WA_GROUP='https://chat.whatsapp.com/FeiraoLimpaPatio';
const WA_CHAT='https://wa.me/5511999990000?text=Quero%20participar%20do%20Super%20Feir%C3%A3o';
const entities=[
 {name:'Veiculo',label:'Veículos do feirão',requestTerm:['车辆','400+ veículos','abaixo da FIPE','estoque limitado'],primaryField:'modelo',fields:[
  t('modelo','Modelo',{required:true}),t('marca','Marca',{required:true}),num('ano','Ano',{required:true}),{name:'foto',label:'Foto',type:'image'},
  money('precoFipe','Preço na tabela FIPE'),money('precoFeirao','Preço no feirão',{required:true}),
  {name:'descontoFipe',label:'Desconto abaixo da FIPE',type:'currency',derived:true,formula:'precoFipe - precoFeirao'},
  num('parcelas','Parcelas'),money('parcelaMensal','Parcela a partir de'),long('destaque','Destaque da oferta')]},
 {name:'Depoimento',label:'Depoimentos e avaliações (testimonial)',requestTerm:['评价','证言','社会证明','depoimento'],primaryField:'cliente',fields:[
  t('cliente','Cliente',{required:true}),t('cidade','Cidade'),num('nota','Nota (rating, 1 a 5)',{required:true,validation:{min:1,max:5}}),long('texto','Depoimento',{required:true})]},
 {name:'Pergunta',label:'FAQ — Perguntas frequentes',requestTerm:['FAQ','常见问题','手风琴'],primaryField:'pergunta',fields:[
  t('pergunta','Pergunta',{required:true}),long('resposta','Resposta',{required:true}),num('ordem','Ordem')]},
 {name:'Beneficio',label:'Por Que Comprar no Feirão?',requestTerm:['利益区块','Estoque variado','Facilidade no financiamento'],primaryField:'titulo',fields:[
  t('titulo','Benefício',{required:true}),long('descricao','Descrição',{required:true}),num('ordem','Ordem')]},
 {name:'Passo',label:'Como Funciona — passo a passo',requestTerm:['四步','运作方式','时间线','PASSO 1','Cadastre-se'],primaryField:'titulo',fields:[
  t('titulo','Passo',{required:true}),long('descricao','O que acontece',{required:true}),num('ordem','Ordem',{required:true}),{name:'quando',label:'Quando',type:'date',required:true},t('marco','Etapa')]},
 {name:'Lead',label:'Cadastro para o feirão',requestTerm:['线索表单','Nome','WhatsApp','Cidade','Veículo desejado','QUERO PARTICIPAR DO FEIRÃO'],primaryField:'nome',fields:[
  t('nome','Nome',{required:true}),t('whatsapp','WhatsApp',{required:true}),t('cidade','Cidade',{required:true}),t('veiculoDesejado','Veículo desejado',{required:true}),{name:'dataCadastro',label:'Data do cadastro',type:'date'},
  {name:'etapa',label:'Etapa',type:'status',required:true,options:[st('cadastrado','PASSO 1 — Cadastre-se','info'),st('ofertas_enviadas','PASSO 2 — Receba as melhores ofertas','info'),st('veiculo_escolhido','PASSO 3 — Escolha seu veículo','warning'),st('aprovado','PASSO 4 — Saia aprovado','positive')],
   transitions:[{from:'cadastrado',to:'ofertas_enviadas',label:'Enviar ofertas'},{from:'ofertas_enviadas',to:'veiculo_escolhido',label:'Veículo escolhido'},{from:'veiculo_escolhido',to:'aprovado',label:'Aprovado',terminalType:'completed'}]},
  long('observacoes','Observações')]},
];
const SECOES=[
 {id:'hero',type:'hero',title:'O Super Feirão Que Vai Limpar o Pátio Com Ofertas Abaixo da FIPE',subtitle:'Taxas reduzidas, facilidade na aprovação e centenas de veículos com condições exclusivas nos dias 28, 29, 30 e 31 de maio.',
  items:[{title:'✅ Veículos abaixo da tabela FIPE'},{title:'✅ Aprovação facilitada'},{title:'✅ Entrada parcelada'},{title:'✅ Taxas especiais no evento'},{title:'✅ Estoque limitado'},
   {title:'400+ veículos',badge:'🔥 EVENTO AUTOMOTIVO IMPERDÍVEL'},{title:'Condição exclusiva'},{title:'Aprovação facilitada'}],
  actions:['QUERO RECEBER AS OFERTAS','FALAR NO WHATSAPP']},
 {id:'urgencia',type:'stats',title:'Quem chega primeiro encontra as melhores oportunidades.',
  items:[{title:'🚗 +400 veículos',description:'Pátio completo, com estoque limitado durante os quatro dias do evento.'},{title:'💰 Taxas reduzidas',description:'Condições de financiamento negociadas só para o feirão.'},
   {title:'🔥 Ofertas abaixo da FIPE',description:'Veículos com preço abaixo da tabela FIPE enquanto durar o estoque.'},{title:'📄 Aprovação rápida',description:'Análise facilitada, com entrada parcelada e resposta no mesmo dia.'}]},
 {id:'lead-form',type:'lead-form',title:'Receba as Melhores Ofertas Antes de Todo Mundo',subtitle:'Preencha seus dados e nossa equipe entrará em contato com as melhores oportunidades disponíveis no feirão.',actions:['QUERO PARTICIPAR DO FEIRÃO']},
 {id:'como-funciona',type:'features',title:'Como Funciona',subtitle:'Quatro passos do cadastro à aprovação.',
  items:[{title:'PASSO 1 — Cadastre-se',description:'Preencha o formulário ou entre no grupo do WhatsApp para receber as ofertas.',badge:'PASSO 1'},{title:'PASSO 2 — Receba as melhores ofertas',description:'Nossa equipe envia os veículos e condições que combinam com o que você procura.',badge:'PASSO 2'},
   {title:'PASSO 3 — Escolha seu veículo',description:'Compare os veículos do pátio, com preço abaixo da FIPE e parcelas reduzidas.',badge:'PASSO 3'},{title:'PASSO 4 — Saia aprovado',description:'Aprovação facilitada, entrada parcelada e o carro liberado ainda no evento.',badge:'PASSO 4'}]},
 {id:'escassez',type:'cta',title:'⚠️ As melhores oportunidades acabam primeiro.',subtitle:'Os veículos com maior desconto possuem estoque limitado durante o evento.',actions:['GARANTIR MINHA PARTICIPAÇÃO']},
 {id:'cta-final',type:'cta',title:'Seu Próximo Carro Pode Estar Aqui.',subtitle:'Não espere o estoque acabar. Cadastre-se agora e receba as melhores oportunidades do feirão.',actions:['QUERO PARTICIPAR','CHAMAR NO WHATSAPP']},
];
const views=[
 {id:'home',route:'/',title:'SUPER FEIRÃO LIMPA PÁTIO',type:'PageSection',entities:['Veiculo','Beneficio','Passo','Depoimento','Pergunta','Lead'],landing:{entity:'Veiculo'},sections:SECOES},
 {id:'veiculos',route:'/veiculos',title:'Veículos do feirão',type:'EntityList',entity:'Veiculo',readOnly:true,columns:['foto','modelo','marca','ano','precoFipe','precoFeirao','descontoFipe','parcelaMensal'],filterFields:['marca','ano']},
 {id:'cadastro',route:'/cadastro',title:'QUERO PARTICIPAR DO FEIRÃO',type:'EntityForm',entity:'Lead',actions:['create'],columns:['nome','whatsapp','cidade','veiculoDesejado']},
 {id:'como-funciona',route:'/como-funciona',title:'Como Funciona — os quatro passos do feirão',type:'TimelineView',entity:'Passo',columns:['ordem','titulo','quando','descricao']},
];
const payload={name:'SUPER FEIRÃO LIMPA PÁTIO',
 subtitle:'Taxas reduzidas, facilidade na aprovação e centenas de veículos com condições exclusivas nos dias 28, 29, 30 e 31 de maio.',
 audience:'toc',locale:'pt-BR',languages:['pt'],currency:'BRL',
 roles:{defaultRole:'visitante',roles:{visitante:{label:'Visitante',entities:{Veiculo:{read:true},Depoimento:{read:true},Pergunta:{read:true},Beneficio:{read:true},Passo:{read:true},Lead:{read:true,create:true}}},equipe:{label:'Equipe do feirão',entities:{Veiculo:{read:true,create:true,update:true},Depoimento:{read:true},Pergunta:{read:true},Beneficio:{read:true},Passo:{read:true,create:true,update:true},Lead:{read:true,create:true,update:true,transitions:true,actions:true}}}}},
 views,navigation:[{label:'Início',view:'home'},{label:'Veículos',view:'veiculos'},{label:'Como Funciona',view:'como-funciona'},{label:'Quero participar',view:'cadastro'}],
 support:{notice:'SUPER FEIRÃO LIMPA PÁTIO — 28, 29, 30 e 31 de maio. Veículos abaixo da tabela FIPE, taxas especiais e estoque limitado.',
  feedback:{label:'CHAMAR NO WHATSAPP',url:WA_CHAT}},
 visualSystem:{colorTokens:[{token:'canvas',value:'#0d0d0f'},{token:'surface',value:'#17171b'},{token:'text',value:'#f5f5f7'},{token:'accent',value:'#e10600'},{token:'border',value:'#2c2c33'}],
  typography:[{role:'display',family:'"Poppins", "Inter", system-ui, -apple-system, sans-serif'},{role:'body',family:'"Inter", system-ui, -apple-system, "Segoe UI", sans-serif'},{role:'utility',family:'"Inter", ui-monospace, SFMono-Regular, monospace'}],density:'spacious',radius:'soft'},
 entityPresentation:[
  {entityName:'Veiculo',preferredPattern:'Photo-first vehicle cards with FIPE price crossed by the feirão price',rationale:'The pátio is the offer'},
  {entityName:'Depoimento',preferredPattern:'Testimonial wall with star rating and quote',rationale:'Social proof band'},
  {entityName:'Pergunta',preferredPattern:'FAQ accordion, one question per row',rationale:'Named as an accordion in the request'},
  {entityName:'Beneficio',preferredPattern:'Benefit cards under “Por Que Comprar no Feirão?”',rationale:'Benefit band'},
  {entityName:'Passo',preferredPattern:'Four numbered steps on a timeline rail, from cadastro to aprovação',rationale:'The request asks for a visual timeline of the four steps'},
  {entityName:'Lead',preferredPattern:'Lead form with the four-step journey the record moves through',rationale:'The page’s conversion goal'}],
 entities};
fs.writeFileSync('/home/ubuntu/lhs/jt-runs/feirao/payload.json',JSON.stringify(payload,null,1));
console.log('entities',entities.length,'views',views.length,'sections',SECOES.length);
