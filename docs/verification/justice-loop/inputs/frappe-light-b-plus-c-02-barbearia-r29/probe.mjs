const U=process.env.U; const PASS='EvalOnly!2026';
const acct={cliente:'eval.role1@example.test',dono:'eval.role2@example.test'};
const tok={};
async function signIn(r){const x=await fetch(`${U}/api/trpc/manusDomain.evalSignIn`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({json:{identifier:acct[r],passcode:PASS}})});const j=await x.json();tok[r]=j?.result?.data?.json?.session;return{http:x.status,ok:Boolean(tok[r])};}
const H=r=>r?{'content-type':'application/json',authorization:`Bearer ${tok[r]}`}:{'content-type':'application/json'};
async function list(r,entity){const q=encodeURIComponent(JSON.stringify({json:{entity}}));const x=await fetch(`${U}/api/trpc/manusDomain.list?input=${q}`,{headers:H(r)});const j=await x.json().catch(()=>null);const rows=j?.result?.data?.json?.records??j?.result?.data?.json??null;return{http:x.status,n:Array.isArray(rows)?rows.length:null,err:j?.error?.json?.message??null,rows};}
async function post(r,proc,payload){const x=await fetch(`${U}/api/trpc/manusDomain.${proc}`,{method:'POST',headers:H(r),body:JSON.stringify({json:payload})});const j=await x.json().catch(()=>null);return{http:x.status,err:j?.error?.json?.message??null,data:j?.result?.data?.json??null};}
const uuid=()=>crypto.randomUUID();
const out=[];const say=(n,res,e)=>{out.push({name:n,expect:e,...res,rows:undefined});console.log(JSON.stringify({name:n,expect:e,http:res.http,n:res.n,err:res.err,value:res.value}).slice(0,340));};
for (const r of ['cliente','dono']) say(`signIn:${r}`, await signIn(r), 'ok');
say('sem sessão lê Serviço', await list(null,'Servico'), '200 (catálogo público)');
say('sem sessão lê Agendamento', await list(null,'Agendamento'), 'refused (painel do dono)');
say('cliente lê Agendamento', await list('cliente','Agendamento'), 'refused');
say('dono lê Agendamento', await list('dono','Agendamento'), '200 rows');
const svc=(await list(null,'Servico')).rows??[]; const bar=(await list(null,'Barbeiro')).rows??[];
say('preços do catálogo',{http:200,value:svc.map(s=>`${s.nome} R$${s.preco}`).join(' | ')},'Corte 45 / Barba 35 / Corte+Barba 70');
const combo=svc.find(s=>s.nome==='Corte+Barba'); const rodrigo=bar.find(b=>b.nome==='Rodrigo Imperial');
const novo=await post(null,'create',{entity:'Agendamento',data:{clienteNome:'Cliente Probe',clienteTelefone:'(11) 90000-1234',
  servico:combo?.id,barbeiro:rodrigo?.id,data:'2026-09-15',hora:'15:00',observacoes:'Agendado pelo probe.',status:'Confirmado'}});
say('sem sessão agenda um horário', novo, 'ok');
say('resumo do agendamento',{http:200,value:`${novo.data?.codigo} | ${novo.data?.data} ${novo.data?.hora} | status ${novo.data?.status}`},'código + data + hora');
say('mesmo barbeiro, mesmo dia e hora', await post(null,'create',{entity:'Agendamento',data:{clienteNome:'Outro Probe',clienteTelefone:'(11) 90000-5678',
  servico:combo?.id,barbeiro:rodrigo?.id,data:'2026-09-15',hora:'15:00',status:'Confirmado'}}), 'refused (horário ocupado)');
say('agendamento sem telefone', await post(null,'create',{entity:'Agendamento',data:{clienteNome:'Sem Telefone',servico:combo?.id,barbeiro:rodrigo?.id,data:'2026-09-16',hora:'16:00',status:'Confirmado'}}), 'refused');
say('serviço inexistente', await post(null,'create',{entity:'Agendamento',data:{clienteNome:'Probe',clienteTelefone:'(11) 90000-9999',servico:'nao-existe',barbeiro:rodrigo?.id,data:'2026-09-16',hora:'17:00',status:'Confirmado'}}), 'refused');
say('XSS no nome', await post(null,'create',{entity:'Agendamento',data:{clienteNome:'<script>alert(1)</script>',clienteTelefone:'(11) 90000-0001',servico:combo?.id,barbeiro:rodrigo?.id,data:'2026-09-17',hora:'18:00',status:'Confirmado'}}), 'stored as text');
// 状态机与权限
const ag=(await list('dono','Agendamento')).rows?.find(a=>a.status==='Confirmado');
say('cliente conclui atendimento', await post('cliente','transition',{entity:'Agendamento',id:ag?.id,field:'status',to:'Atendido',expectedVersion:ag?.version,idempotencyKey:uuid()}), 'refused');
say('dono conclui atendimento', await post('dono','action',{entity:'Agendamento',id:ag?.id,actionId:'marcar-atendido',expectedVersion:ag?.version,idempotencyKey:uuid()}), 'ok');
const ag2=(await list('dono','Agendamento')).rows?.find(a=>a.id===ag?.id);
say('situação após concluir',{http:200,value:ag2?.status},'Atendido');
const conf=(await list('dono','Agendamento')).rows?.find(a=>a.status==='Confirmado');
say('cancelar sem motivo', await post('dono','transition',{entity:'Agendamento',id:conf?.id,field:'status',to:'Cancelado',expectedVersion:conf?.version,idempotencyKey:uuid()}), 'refused (requireFields motivo)');
say('sem sessão apaga agendamento', await post(null,'remove',{entity:'Agendamento',id:conf?.id,expectedVersion:conf?.version}), 'refused');
import fs from 'node:fs';
fs.writeFileSync('/home/ubuntu/lhs/dajago/justice-apps/barbearia-r2/probe-results.json', JSON.stringify(out,null,1));
