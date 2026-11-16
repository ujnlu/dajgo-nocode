import fs from 'node:fs';
const t=(name,label,extra={})=>({name,label,type:'text',...extra});
const opt=(name,label,options,extra={})=>({name,label,type:'text',options,...extra});
const num=(name,label,extra={})=>({name,label,type:'number',validation:{min:0},...extra});
const dt=(name,label,extra={})=>({name,label,type:'datetime',...extra});
const rel=(name,label,relationEntity,extra={})=>({name,label,type:'relation',relationEntity,...extra});
const bool=(name,label,extra={})=>({name,label,type:'boolean',...extra});
const st=(value,label,category)=>({value,label,category});
const entities=[
 {name:'Contact',label:'Contato',requestTerm:['客户','联系人','头像','联系人导入/导出'],primaryField:'name',fields:[
  t('name','Nome',{required:true}),t('whatsappId','Código WhatsApp (ID)',{required:true}),{name:'avatar',label:'Avatar',type:'image'},t('company','Empresa'),t('city','Cidade'),
  bool('autoRepliesPaused','Respostas automáticas pausadas'),{name:'tagCount',label:'Etiquetas',type:'number',derived:true,rollup:{entity:'ContactTag',via:'contact',aggregate:'count'}},t('notes','Observações',{type:'longText'})]},
 {name:'Tag',label:'Etiqueta',requestTerm:['标签','标签管理','关联客户数'],primaryField:'name',fields:[
  t('name','Nome da etiqueta',{required:true}),opt('color','Cor',[st('verde','Verde','positive'),st('azul','Azul','info'),st('amarelo','Amarelo','warning'),st('vermelho','Vermelho','negative'),st('cinza','Cinza','neutral')],{required:true}),
  {name:'contactCount',label:'Contatos com a etiqueta',type:'number',derived:true,rollup:{entity:'ContactTag',via:'tag',aggregate:'count'}},t('description','Descrição')]},
 {name:'ContactTag',label:'Etiqueta do contato',requestTerm:['打标签','移除标签','按标签筛选'],primaryField:'label',primaryFieldRepeats:true,fields:[
  {name:'label',label:'Vínculo',type:'text',derived:true},rel('contact','Contato','Contact',{required:true}),rel('tag','Etiqueta','Tag',{required:true}),dt('taggedAt','Etiquetado em')]},
 {name:'Conversation',label:'Conversa',requestTerm:['对话','对话列表','打开/关闭/全部','聊天窗口'],primaryField:'title',fields:[
  t('title','Assunto',{required:true}),rel('contact','Contato','Contact',{required:true}),t('agent','Atendente'),
  {name:'lastMessageAt',label:'Última mensagem',type:'datetime',derived:true},{name:'unreadCount',label:'Não lidas',type:'number',derived:true},{name:'messageCount',label:'Mensagens',type:'number',derived:true,rollup:{entity:'Message',via:'conversation',aggregate:'count'}},
  {name:'status',label:'Status',type:'status',required:true,options:[st('aberta','Aberta','info'),st('fechada','Fechada','neutral')],transitions:[{from:'aberta',to:'fechada',label:'Fechar conversa'},{from:'fechada',to:'aberta',label:'Reabrir'}]}]},
 {name:'Message',label:'Mensagem',requestTerm:['消息','多媒体','链接','去重','消息发送'],primaryField:'summary',primaryFieldRepeats:true,fields:[
  {name:'summary',label:'Resumo',type:'text',derived:true},rel('conversation','Conversa','Conversation',{required:true}),
  opt('direction','Direção',[st('recebida','Recebida do cliente','info'),st('enviada','Enviada pelo atendente','positive'),st('automatica','Resposta automática','neutral')],{required:true}),
  opt('kind','Tipo',[st('texto','Texto','neutral'),st('imagem','Imagem','info'),st('video','Vídeo','info'),st('audio','Áudio','info'),st('documento','Documento','info')],{required:true}),
  t('body','Texto da mensagem',{type:'longText'}),{name:'link',label:'Link (clicável)',type:'url',derived:true},{name:'media',label:'Arquivo de mídia (imagem/vídeo/áudio/documento)',type:'file'},
  t('whatsappMessageId','ID da mensagem WhatsApp'),dt('sentAt','Enviada em'),bool('read','Lida')]},
 {name:'Broadcast',label:'Transmissão (broadcast)',requestTerm:['广播','广播消息','定时发送','立即发送','编辑广播','发送历史'],primaryField:'title',fields:[
  t('title','Título',{required:true}),t('message','Mensagem',{type:'longText',required:true}),rel('tagFilter','Filtrar por etiqueta','Tag'),
  {name:'recipientCount',label:'Destinatários',type:'number',derived:true},dt('scheduledFor','Agendar para'),dt('sentAt','Enviada em'),
  {name:'deliveredCount',label:'Entregues',type:'number',derived:true,rollup:{entity:'BroadcastDelivery',via:'broadcast',aggregate:'count'}},
  {name:'status',label:'Status',type:'status',required:true,options:[st('rascunho','Rascunho','neutral'),st('agendada','Agendada','pending'),st('enviada','Enviada','positive'),st('cancelada','Cancelada','negative')],
   transitions:[{from:'rascunho',to:'agendada',label:'Agendar envio',requireFields:['scheduledFor']},{from:'rascunho',to:'enviada',label:'Enviar agora'},{from:'agendada',to:'enviada',label:'Enviar (executar agendamento)'},{from:'agendada',to:'rascunho',label:'Voltar a rascunho'},{from:'rascunho',to:'cancelada',label:'Cancelar',terminalType:'terminated'},{from:'agendada',to:'cancelada',label:'Cancelar',terminalType:'terminated'}]}]},
 {name:'BroadcastDelivery',label:'Envio da transmissão',requestTerm:['接收人列表','发送状态'],primaryField:'label',primaryFieldRepeats:true,fields:[
  {name:'label',label:'Destinatário',type:'text',derived:true},rel('broadcast','Transmissão','Broadcast',{required:true}),rel('contact','Contato','Contact',{required:true}),
  opt('status','Status do envio',[st('entregue','Entregue','positive'),st('falhou','Falhou','negative'),st('pendente','Pendente','pending')],{required:true}),dt('deliveredAt','Entregue em')]},
 {name:'AutoReplyFlow',label:'Fluxo de resposta automática',requestTerm:['流程编辑器','自动回复','按钮菜单','欢迎','错误输入','预编程回复'],primaryField:'name',fields:[
  t('name','Nome do fluxo',{required:true}),opt('trigger','Gatilho',[st('boas_vindas','Boas-vindas (primeira mensagem)','positive'),st('menu','Menu de botões','info'),st('erro_entrada','Entrada inválida (1ª vez)','warning'),st('fora_horario','Fora do horário','neutral')],{required:true}),
  t('message','Mensagem enviada',{type:'longText',required:true}),t('buttons','Botões do menu (separados por ;)'),num('order','Ordem'),bool('active','Ativo',{required:true}),t('notes','Notas',{type:'longText'})]},
];
const full={read:true,create:true,update:true,delete:true,transitions:true,actions:true};
const rcu={read:true,create:true,update:true,transitions:true,actions:true}; const ro={read:true};
const all=(g)=>Object.fromEntries(entities.map(e=>[e.name,{...g}]));
const roles={defaultRole:'agent',roles:{
 agent:{label:'Atendente',entities:{...all(ro),Contact:{...rcu},Tag:{...full},ContactTag:{...full},Conversation:{...rcu},Message:{...rcu},Broadcast:{...rcu},BroadcastDelivery:{...ro}}},
 manager:{label:'Gestor de atendimento',entities:all(full)}}};
const list=(id,title,entity,columns,filterFields,extra={})=>({id,route:'/'+id,title,type:'EntityList',entity,actions:['create','update','delete'],columns,filterFields,...extra});
const queries=[
 {id:'abertas',label:'Conversas abertas',source:'Conversation',where:"record.status == 'aberta'",sort:[{field:'lastMessageAt',dir:'desc'}]},
 {id:'fechadas',label:'Conversas fechadas',source:'Conversation',where:"record.status == 'fechada'",sort:[{field:'lastMessageAt',dir:'desc'}]},
 {id:'mensagens-recentes',label:'Mensagens recentes',source:'Message',sort:[{field:'sentAt',dir:'desc'}]},
 {id:'broadcasts-recentes',label:'Transmissões',source:'Broadcast',sort:[{field:'sentAt',dir:'desc'}]},
];
const views=[
 {id:'dashboard',route:'/dashboard',title:'Painel de atendimento',type:'Dashboard',entities:['Conversation','Message','Broadcast','Contact'],metrics:[
  {id:'abertas',label:'Conversas',entity:'Conversation',aggregate:'count'},{id:'msgs',label:'Mensagens',entity:'Message',aggregate:'count'},{id:'contatos',label:'Contatos',entity:'Contact',aggregate:'count'},{id:'bc',label:'Transmissões',entity:'Broadcast',aggregate:'count'}]},
 list('conversas','Conversas · abertas','Conversation',['title','contact','agent','lastMessageAt','unreadCount','messageCount','status'],['contact','agent'],{colorField:'status',query:'abertas'}),
 list('conversas-fechadas','Conversas · fechadas','Conversation',['title','contact','agent','lastMessageAt','messageCount','status'],['contact','agent'],{colorField:'status',query:'fechadas'}),
 list('conversas-todas','Conversas · todas','Conversation',['title','contact','agent','lastMessageAt','unreadCount','messageCount','status'],['contact','agent','status'],{colorField:'status'}),
 list('mensagens','Mensagens (chat)','Message',['summary','conversation','direction','kind','body','link','sentAt','read'],['conversation','direction','kind'],{colorField:'direction',query:'mensagens-recentes'}),
 list('contatos','Contatos','Contact',['avatar','name','whatsappId','company','city','tagCount','autoRepliesPaused'],['city','autoRepliesPaused']),
 list('etiquetas','Etiquetas','Tag',['name','color','contactCount','description'],['color']),
 list('etiquetas-contatos','Etiquetas dos contatos','ContactTag',['label','contact','tag','taggedAt'],['tag','contact']),
 list('transmissoes','Transmissões','Broadcast',['title','tagFilter','recipientCount','scheduledFor','sentAt','deliveredCount','status'],['tagFilter','status'],{colorField:'status',query:'broadcasts-recentes'}),
 {id:'agenda-transmissoes',route:'/agenda-transmissoes',title:'Agenda de transmissões',type:'CalendarView',entity:'Broadcast',schedule:{dateField:'scheduledFor',categoryField:'status'}},
 list('envios','Envios das transmissões','BroadcastDelivery',['label','broadcast','contact','status','deliveredAt'],['broadcast','status'],{colorField:'status'}),
 list('fluxos','Fluxos de resposta automática','AutoReplyFlow',['name','trigger','message','buttons','order','active'],['trigger','active']),
 {id:'volume',route:'/volume',title:'Volume por tipo e direção',type:'Chart',entity:'Message',charts:[{id:'por-tipo',title:'Mensagens por tipo',entity:'Message',xField:'kind',yField:'read',chartType:'bar',aggregate:'count'},{id:'por-direcao',title:'Mensagens por direção',entity:'Message',xField:'direction',yField:'read',chartType:'bar',aggregate:'count'}]},
];
const nav=[['Painel','dashboard'],['Abertas','conversas','Conversas'],['Fechadas','conversas-fechadas','Conversas'],['Todas','conversas-todas','Conversas'],['Mensagens','mensagens','Conversas'],
 ['Contatos','contatos','Contatos'],['Etiquetas','etiquetas','Contatos'],['Etiquetas dos contatos','etiquetas-contatos','Contatos'],
 ['Transmissões','transmissoes','Transmissões'],['Agenda','agenda-transmissoes','Transmissões'],['Envios','envios','Transmissões'],
 ['Fluxos automáticos','fluxos','Automação'],['Volume','volume','Automação']].map(([label,view,group])=>group?{label,view,group}:{label,view});
const pres={Contact:'Contact directory with avatar and tag count',Tag:'Tag list with contact counts',ContactTag:'Join rows: which contact carries which tag',Conversation:'Inbox split into open/closed tabs, newest first',Message:'Chat transcript rows: direction, kind, body, clickable link, media',Broadcast:'Broadcast list with recipients, schedule and delivery counts',BroadcastDelivery:'Per-recipient delivery status under a broadcast',AutoReplyFlow:'Ordered auto-reply steps by trigger'};
const payload={name:'RDW Atendimento WhatsApp',subtitle:'Conversas, etiquetas, transmissões e respostas automáticas em um só painel',audience:'tob',locale:'pt-BR',languages:['pt'],currency:'BRL',roles,views,queries,navigation:nav,layout:'bottom-tabs',
 roleLandingViews:{agent:'conversas',manager:'dashboard'},
 entityPresentation:entities.map(e=>({entityName:e.name,preferredPattern:pres[e.name],rationale:'Named in the request as a core object'})),
 evalAccess:{passcode:'EvalOnly!2026',loginPath:'/login',accounts:[{identifier:'eval.role1@example.test',role:'agent'},{identifier:'eval.role2@example.test',role:'manager'}]},
 entities};
fs.writeFileSync('/home/ubuntu/lhs/jt-runs/rdw17/payload.json',JSON.stringify(payload,null,1));
console.log('entities',entities.length,'fields',entities.reduce((n,e)=>n+e.fields.length,0),'views',views.length);
