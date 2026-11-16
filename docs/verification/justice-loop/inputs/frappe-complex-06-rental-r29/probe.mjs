const U=process.env.U; const PASS='EvalOnly!2026';
const acct={admin:'eval.role1@example.test',func:'funcionario@example.test'};
const tok={};
async function signIn(r){const x=await fetch(`${U}/api/trpc/manusDomain.evalSignIn`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({json:{identifier:acct[r],passcode:PASS}})});const j=await x.json();tok[r]=j?.result?.data?.json?.session;return{role:r,http:x.status,ok:Boolean(tok[r])};}
const H=r=>r?{'content-type':'application/json',authorization:`Bearer ${tok[r]}`}:{'content-type':'application/json'};
async function list(r,entity){const q=encodeURIComponent(JSON.stringify({json:{entity}}));const x=await fetch(`${U}/api/trpc/manusDomain.list?input=${q}`,{headers:H(r)});const j=await x.json().catch(()=>null);const rows=j?.result?.data?.json?.records??j?.result?.data?.json??null;return{http:x.status,n:Array.isArray(rows)?rows.length:null,err:j?.error?.json?.message??null,rows};}
async function post(r,proc,payload){const x=await fetch(`${U}/api/trpc/manusDomain.${proc}`,{method:'POST',headers:H(r),body:JSON.stringify({json:payload})});const j=await x.json().catch(()=>null);return{http:x.status,err:j?.error?.json?.message??null,data:j?.result?.data?.json??null};}
const uuid=()=>crypto.randomUUID();
const out=[];const say=(n,res,e)=>{out.push({name:n,expect:e,...res,rows:undefined});console.log(JSON.stringify({name:n,expect:e,http:res.http,n:res.n,err:res.err,value:res.value??(res.data?JSON.stringify(res.data).slice(0,110):undefined)}).slice(0,400));};

for (const r of ['admin','func']) say(`signIn:${r}`, await signIn(r), 'ok');
// 公共区域：无会话也能提交预算请求，但读不到别的东西
say('anonymous reads Produto', await list(null,'Produto'), '200 rows (public catalogue)');
say('anonymous reads Cliente', await list(null,'Cliente'), 'refused');
say('anonymous reads Orcamento', await list(null,'Orcamento'), 'refused');
const pub=await post(null,'create',{entity:'SolicitacaoOrcamento',data:{nome:'Visitante Probe',telefone:'(11) 90000-0000',
  email:'visitante@exemplo.example',cidade:'São Paulo',dataEvento:'2026-12-20',endereco:'Rua Probe, 1',
  tipoEvento:'Aniversário',produtosDesejados:'50 cadeiras plásticas e 5 mesas redondas.',status:'Pendente'}});
say('anonymous submits a request', pub, 'ok, status Pendente');
say('submitted request status',{http:200,value:pub.data?.status+' / '+pub.data?.protocolo},'Pendente');
// RBAC：员工不能建预算
say('funcionario creates Orcamento', await post('func','create',{entity:'Orcamento',data:{cliente:(await list('admin','Cliente')).rows?.[0]?.id,emitidoEm:'2026-09-06',validade:'2026-09-20',desconto:0,frete:0,impostos:0,observacoes:'probe',status:'Rascunho'}}), 'refused');
say('admin creates Orcamento', await post('admin','create',{entity:'Orcamento',data:{cliente:(await list('admin','Cliente')).rows?.[0]?.id,emitidoEm:'2026-09-06',validade:'2026-09-20',desconto:0,frete:150,impostos:80,observacoes:'Orçamento criado pelo probe de aceite.',status:'Rascunho'}}), 'ok');
const orc=(await list('admin','Orcamento')).rows?.find(o=>String(o.observacoes||'').includes('probe de aceite'));
const prod=(await list('admin','Produto')).rows??[];
const cad=prod.find(p=>p.nome==='Cadeira Tiffany transparente');
say('add item 100 x 14', await post('admin','create',{entity:'ItemOrcamento',data:{descricao:'Cadeira Tiffany — probe',orcamento:orc?.id,produto:cad?.id,quantidade:100,valorUnitario:14}}), 'ok');
say('add item 10 x 45', await post('admin','create',{entity:'ItemOrcamento',data:{descricao:'Mesa redonda — probe',orcamento:orc?.id,produto:prod.find(p=>p.nome==='Mesa redonda 1,50 m')?.id,quantidade:10,valorUnitario:45}}), 'ok');
const orc2=(await list('admin','Orcamento')).rows?.find(o=>o.id===orc?.id);
say('subtotal and total',{http:200,value:`subtotal=${orc2?.subtotal} desconto=${orc2?.desconto} frete=${orc2?.frete} impostos=${orc2?.impostos} total=${orc2?.total}`},'1850 / 0 / 150 / 80 / 2080');
say('desconto acima do subtotal', await post('admin','update',{entity:'Orcamento',id:orc?.id,expectedVersion:orc2?.version,data:{...Object.fromEntries(Object.entries(orc2??{}).filter(([k])=>!k.startsWith('_'))),desconto:99999}}), 'refused (rule)');
// 预算状态流转
say('orcamento Rascunho -> Enviado', await post('admin','transition',{entity:'Orcamento',id:orc?.id,field:'status',to:'Enviado',expectedVersion:orc2?.version,idempotencyKey:uuid()}), 'ok');
const orc3=(await list('admin','Orcamento')).rows?.find(o=>o.id===orc?.id);
say('orcamento skip to Aprovado from Rascunho', await post('admin','transition',{entity:'Orcamento',id:(await list('admin','Orcamento')).rows?.find(o=>o.status==='Rascunho')?.id,field:'status',to:'Aprovado',expectedVersion:(await list('admin','Orcamento')).rows?.find(o=>o.status==='Rascunho')?.version,idempotencyKey:uuid()}), 'refused (no such edge)');
// 请求状态机不可跳级
const sol=(await list('admin','SolicitacaoOrcamento')).rows?.find(s=>s.status==='Pendente');
say('solicitacao Pendente -> Aprovada (skip)', await post('admin','transition',{entity:'SolicitacaoOrcamento',id:sol?.id,field:'status',to:'Aprovada',expectedVersion:sol?.version,idempotencyKey:uuid()}), 'refused');
say('solicitacao Pendente -> Em análise', await post('admin','transition',{entity:'SolicitacaoOrcamento',id:sol?.id,field:'status',to:'Em análise',expectedVersion:sol?.version,idempotencyKey:uuid()}), 'ok');
const sol2=(await list('admin','SolicitacaoOrcamento')).rows?.find(s=>s.id===sol?.id);
say('solicitacao Em análise -> Respondida sem resposta', await post('admin','transition',{entity:'SolicitacaoOrcamento',id:sol?.id,field:'status',to:'Respondida',expectedVersion:sol2?.version,idempotencyKey:uuid()}), 'refused (requireFields resposta)');
say('gerar orçamento a partir da solicitação', await post('admin','action',{entity:'SolicitacaoOrcamento',id:(await list('admin','SolicitacaoOrcamento')).rows?.find(s=>s.status==='Pendente')?.id,actionId:'gerar-orcamento',expectedVersion:(await list('admin','SolicitacaoOrcamento')).rows?.find(s=>s.status==='Pendente')?.version,idempotencyKey:uuid()}), 'ok');
// 库存：出库回写与不足拒绝
const tiff=(await list('admin','Produto')).rows?.find(p=>p.nome==='Cadeira Tiffany transparente');
say('estoque antes',{http:200,value:`${tiff?.quantidadeEstoque} (mínimo ${tiff?.quantidadeMinima}, nível ${tiff?.nivelEstoque})`},'900');
say('saída de 200 cadeiras', await post('func','create',{entity:'MovimentacaoEstoque',data:{produto:tiff?.id,tipo:'Saída',quantidade:200,data:'2026-09-06',motivo:'Probe: separação para evento',responsavel:'Probe'}}), 'ok');
const tiff2=(await list('admin','Produto')).rows?.find(p=>p.id===tiff?.id);
say('estoque depois da saída',{http:200,value:`${tiff2?.quantidadeEstoque} nível ${tiff2?.nivelEstoque}`},'700 Normal');
say('saída maior que o saldo', await post('func','create',{entity:'MovimentacaoEstoque',data:{produto:tiff?.id,tipo:'Saída',quantidade:99999,data:'2026-09-06',motivo:'Probe: saída impossível',responsavel:'Probe'}}), 'refused (estoque insuficiente)');
const tiff3=(await list('admin','Produto')).rows?.find(p=>p.id===tiff?.id);
say('estoque intacto após a recusa',{http:200,value:`${tiff3?.quantidadeEstoque}`},'700');
say('entrada de 200 cadeiras', await post('func','create',{entity:'MovimentacaoEstoque',data:{produto:tiff?.id,tipo:'Entrada',quantidade:200,data:'2026-09-06',motivo:'Probe: retorno do evento',responsavel:'Probe'}}), 'ok');
say('estoque depois da entrada',{http:200,value:`${(await list('admin','Produto')).rows?.find(p=>p.id===tiff?.id)?.quantidadeEstoque}`},'900');
// 低库存警报
const capa=(await list('admin','Produto')).rows?.find(p=>p.nome==='Capa de cadeira com laço');
say('saída que derruba abaixo do mínimo', await post('func','create',{entity:'MovimentacaoEstoque',data:{produto:capa?.id,tipo:'Saída',quantidade:150,data:'2026-09-06',motivo:'Probe: esgotar a capa',responsavel:'Probe'}}), 'ok');
const capa2=(await list('admin','Produto')).rows?.find(p=>p.id===capa?.id);
say('alerta recalculado',{http:200,value:`${capa2?.quantidadeEstoque} → ${capa2?.nivelEstoque}`},'0 → Esgotado');
// 合同 CPF
const cli=(await list('admin','Cliente')).rows?.[0];
say('contrato sem CPF', await post('admin','create',{entity:'Contrato',data:{cliente:cli?.id,orcamento:orc?.id,clausulas:'probe',emitidoEm:'2026-09-06',status:'Rascunho'}}), 'refused (CPF obrigatório)');
say('contrato com CPF mal formatado', await post('admin','create',{entity:'Contrato',data:{cliente:cli?.id,orcamento:orc?.id,cpf:'12345',clausulas:'probe',emitidoEm:'2026-09-06',status:'Rascunho'}}), 'refused (formato)');
const ctr=await post('admin','create',{entity:'Contrato',data:{cliente:cli?.id,orcamento:orc?.id,cpf:'111.222.333-44',clausulas:'1. Cláusula de teste do probe.',emitidoEm:'2026-09-06',status:'Rascunho'}});
say('contrato com CPF válido', ctr, 'ok');
say('assinatura sem assinatura digital', await post('admin','transition',{entity:'Contrato',id:ctr.data?.id,field:'status',to:'Aguardando assinatura',expectedVersion:ctr.data?.version,idempotencyKey:uuid()}), 'ok');
const ctr2=(await list('admin','Contrato')).rows?.find(c=>c.id===ctr.data?.id);
say('assinar sem assinatura', await post('admin','transition',{entity:'Contrato',id:ctr.data?.id,field:'status',to:'Assinado',expectedVersion:ctr2?.version,idempotencyKey:uuid()}), 'refused (requireFields assinaturaDigital)');
// CPF 脱敏
const ctrFunc=(await list('func','Contrato')).rows?.[0]??{};
say('funcionario lê contrato',{http:200,value:`cpf=${JSON.stringify(ctrFunc.cpf)}`},'restricted/masked');
// 引用完整性
say('apagar cliente com eventos', await post('admin','remove',{entity:'Cliente',id:cli?.id,expectedVersion:cli?.version}), 'refused (integridade)');
// 报表
async function report(role,year){const q=encodeURIComponent(JSON.stringify({json:{reportId:'fluxo-de-caixa',year}}));const x=await fetch(`${U}/api/trpc/manusDomain.report?input=${q}`,{headers:H(role)});const j=await x.json().catch(()=>null);return{http:x.status,err:j?.error?.json?.message??null,data:j?.result?.data?.json??null};}
const rep=await report('admin',2026);
say('relatório de fluxo de caixa',{http:rep.http,err:rep.err,value:JSON.stringify(rep.data).slice(0,200)},'rows com saldo');
say('funcionario lê o relatório',(await report('func',2026)),'refused');
// 注入
say('XSS no nome do cliente', await post('admin','create',{entity:'Cliente',data:{nome:'<img src=x onerror=alert(1)>',tipo:'Pessoa física',documento:'000.000.000-00',telefone:'(11) 90000-0001',cidade:'São Paulo',cadastradoEm:'2026-09-06',status:'Ativo'}}), 'stored as text');
say('SQL-ish no motivo', await post('func','create',{entity:'MovimentacaoEstoque',data:{produto:tiff?.id,tipo:'Ajuste',quantidade:900,data:"2026-09-06",motivo:"'; DROP TABLE manus_records; --",responsavel:'Probe'}}), 'stored as text, no damage');
say('tabela ainda existe',(await list('admin','Produto')),'12 rows');
import fs from 'node:fs';
fs.writeFileSync('/home/ubuntu/lhs/dajago/justice-apps/rental-r2/probe-results.json', JSON.stringify(out,null,1));
