import fs from 'node:fs';
const t=(name,label,extra={})=>({name,label,type:'text',...extra});
const money=(name,label,extra={})=>({name,label,type:'currency',...extra});
const num=(name,label,extra={})=>({name,label,type:'number',validation:{min:0},...extra});
const rel=(name,label,relationEntity,extra={})=>({name,label,type:'relation',relationEntity,...extra});
const st=(value,label,category)=>({value,label,category});
const entities=[
 {name:'Servico',label:'Serviços',requestTerm:['服务','Corte','Barba','Corte+Barba','价格'],primaryField:'nome',fields:[
  t('nome','Serviço',{required:true}),money('preco','Preço',{required:true,validation:{min:0}}),num('duracaoMin','Duração (min)',{required:true}),
  {name:'foto',label:'Foto',type:'image'},t('descricao','O que inclui',{type:'longText'})]},
 {name:'Barbeiro',label:'Barbeiros',requestTerm:['理发师','选择理发师'],primaryField:'nome',fields:[
  t('nome','Barbeiro',{required:true}),t('especialidade','Especialidade',{required:true}),{name:'foto',label:'Foto',type:'image'},
  t('horario','Horário de atendimento'),t('bio','Sobre',{type:'longText'})]},
 {name:'Agendamento',label:'Agendamento',requestTerm:['预约','日期','时间','确认','摘要','当天','本周'],primaryField:'codigo',fields:[
  {name:'codigo',label:'Código do agendamento',type:'text',required:true,sourceType:'autonumber',autonumberFormat:{prefix:'AG',date:'YYYYMMDD',padding:3,separator:'-'}},
  t('cliente','Seu nome',{required:true}),t('telefone','WhatsApp / telefone',{required:true}),
  rel('servico','Serviço','Servico',{required:true}),rel('barbeiro','Barbeiro','Barbeiro',{required:true}),
  {name:'data',label:'Data',type:'date',required:true},t('hora','Horário',{required:true,options:['09:00','10:00','11:00','12:00','14:00','15:00','16:00','17:00','18:00','19:00','20:00']}),
  {name:'preco',label:'Valor',type:'currency',derived:true},t('observacoes','Observações',{type:'longText'}),
  {name:'status',label:'Situação',type:'status',required:true,options:[st('confirmado','Confirmado','positive'),st('atendido','Atendido','neutral'),st('cancelado','Cancelado','negative')],
   transitions:[{from:'confirmado',to:'atendido',label:'Marcar como atendido',allowedRoles:['owner'],terminalType:'completed'},{from:'confirmado',to:'cancelado',label:'Cancelar',allowedRoles:['owner'],terminalType:'terminated'}]}]},
];
const full={read:true,create:true,update:true,delete:true,transitions:true,actions:true};
// 公开面：可提交、不可读（否则每个陌生人都能看到别人的姓名与电话）—— round-8 的结论
const roles={defaultRole:'visitor',roles:{
 visitor:{label:'Cliente',entities:{Servico:{read:true},Barbeiro:{read:true},Agendamento:{create:true}}},
 owner:{label:'Dono da barbearia',entities:{Servico:{...full},Barbeiro:{...full},Agendamento:{...full}}}}};
const queries=[
 {id:'agenda-confirmada',label:'Agenda confirmada',source:'Agendamento',where:"record.status == 'confirmado'",sort:[{field:'data',dir:'asc'}]},
 {id:'historico',label:'Histórico',source:'Agendamento',sort:[{field:'data',dir:'desc'}]},
];
const views=[
 {id:'booking',route:'/dashboard',title:'Agende seu horário',type:'EntityForm',entity:'Agendamento',actions:['create'],
  columns:['cliente','telefone','servico','barbeiro','data','hora','observacoes']},
 {id:'services',route:'/services',title:'Nossos serviços',type:'EntityList',entity:'Servico',readOnly:true,columns:['foto','nome','preco','duracaoMin','descricao'],filterFields:[]},
 {id:'barbers',route:'/barbers',title:'Nossos barbeiros',type:'EntityList',entity:'Barbeiro',readOnly:true,columns:['foto','nome','especialidade','horario'],filterFields:[]},
 {id:'appointment-detail',route:'/appointment',routeParam:'codigo',title:'Resumo do agendamento',type:'EntityDetail',entity:'Agendamento'},
 {id:'today',route:'/appointments',title:'Agenda do dia e da semana',type:'EntityList',entity:'Agendamento',actions:['update','delete'],
  columns:['codigo','data','hora','cliente','telefone','servico','barbeiro','preco','status'],filterFields:['data','barbeiro','servico','status'],colorField:'status',query:'agenda-confirmada'},
 {id:'agenda',route:'/agenda',title:'Calendário da semana',type:'CalendarView',entity:'Agendamento',schedule:{dateField:'data',categoryField:'status'}},
 {id:'historico',route:'/historico',title:'Histórico de agendamentos',type:'EntityList',entity:'Agendamento',actions:['update','delete'],
  columns:['codigo','data','hora','cliente','servico','barbeiro','preco','status'],filterFields:['data','status','barbeiro'],colorField:'status',query:'historico'},
];
const nav=[{label:'Agendar',view:'booking'},{label:'Serviços',view:'services'},{label:'Barbeiros',view:'barbers'},
 {label:'Agenda do dia',view:'today',roles:['owner']},{label:'Resumo do agendamento',view:'appointment-detail',roles:['owner']},{label:'Calendário',view:'agenda',roles:['owner']},{label:'Histórico',view:'historico',roles:['owner']}];
const payload={name:'Barbearia Imperial',subtitle:'Agende seu corte em menos de um minuto — Corte R$45, Barba R$35, Corte+Barba R$70.',
 audience:'toc',locale:'pt-BR',languages:['pt'],currency:'BRL',roles,views,queries,navigation:nav,
 roleLandingViews:{visitor:'booking',owner:'booking'},
 visualSystem:{colorTokens:[{token:'canvas',value:'#0f0d0a'},{token:'surface',value:'#191510'},{token:'text',value:'#f3ecdf'},{token:'accent',value:'#c9a227'},{token:'border',value:'#2e2718'}],
  typography:[{role:'display',family:'"Playfair Display", Georgia, serif'},{role:'body',family:'"Inter", system-ui, -apple-system, sans-serif'},{role:'utility',family:'"Inter", ui-monospace, monospace'}],density:'spacious',radius:'small'},
 entityPresentation:[
  {entityName:'Servico',preferredPattern:'Three price cards: Corte R$45, Barba R$35, Corte+Barba R$70',rationale:'The request fixes the three services and their prices'},
  {entityName:'Barbeiro',preferredPattern:'Barber cards with photo and speciality, picked during booking',rationale:'The client chooses the barber'},
  {entityName:'Agendamento',preferredPattern:'Public booking form; the owner reads the day and the week as a dated list and a calendar',rationale:'Submitted by strangers, read only by the owner'}],
 evalAccess:{passcode:'EvalOnly!2026',loginPath:'/login',accounts:[{identifier:'eval.role1@example.test',role:'visitor'},{identifier:'eval.role2@example.test',role:'owner'}]},
 entities};
fs.writeFileSync('/home/ubuntu/lhs/jt-runs/barbearia/payload.json',JSON.stringify(payload,null,1));
console.log('entities',entities.length,'views',views.length,'roles',Object.keys(roles.roles).length);
