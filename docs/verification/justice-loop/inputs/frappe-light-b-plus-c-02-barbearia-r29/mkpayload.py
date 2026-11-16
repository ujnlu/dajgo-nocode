# -*- coding: utf-8 -*-
import json, os
def sel(name,label,opts,required=False,**kw):
    f={"name":name,"label":label,"type":"select","options":[{"value":o} for o in opts]}
    if required: f["required"]=True
    f.update(kw); return f
def st(name,label,opts,trans,required=True,**kw):
    f={"name":name,"label":label,"type":"status","options":opts,"transitions":trans}
    if required: f["required"]=True
    f.update(kw); return f

entities=[
{"name":"Servico","label":"Serviço","requestTerm":["服务","Corte","Barba"],"primaryField":"nome","fields":[
  {"name":"nome","label":"Serviço","type":"text","required":True},
  {"name":"preco","label":"Preço","type":"currency","required":True,"validation":{"min":0}},
  {"name":"duracaoMinutos","label":"Duração (minutos)","type":"number","required":True,"validation":{"min":10,"max":240}},
  {"name":"descricao","label":"O que está incluído","type":"longText","required":True},
  {"name":"foto","label":"Foto do serviço","type":"image"},
  {"name":"agendamentos","label":"Agendamentos","type":"number","derived":True,
   "rollup":{"entity":"Agendamento","via":"servico","aggregate":"count"}},
  st("status","Disponibilidade",[{"value":"Disponível","category":"positive"},{"value":"Fora de catálogo","category":"neutral"}],
     [{"from":"Disponível","to":"Fora de catálogo","label":"Tirar do catálogo"},
      {"from":"Fora de catálogo","to":"Disponível","label":"Voltar ao catálogo"}]),
]},
{"name":"Barbeiro","label":"Barbeiro","requestTerm":["理发师"],"primaryField":"nome","fields":[
  {"name":"nome","label":"Barbeiro","type":"text","required":True},
  {"name":"foto","label":"Foto","type":"image"},
  {"name":"especialidade","label":"Especialidade","type":"text","required":True},
  {"name":"apresentacao","label":"Apresentação","type":"longText","required":True},
  sel("diasDeAtendimento","Dias de atendimento",["Segunda a sexta","Terça a sábado","Quarta a domingo"],required=True),
  {"name":"horarioInicio","label":"Começa às","type":"text","required":True},
  {"name":"horarioFim","label":"Termina às","type":"text","required":True},
  {"name":"agendamentos","label":"Agendamentos","type":"number","derived":True,
   "rollup":{"entity":"Agendamento","via":"barbeiro","aggregate":"count"}},
  st("status","Situação",[{"value":"Atendendo","category":"positive"},{"value":"De folga","category":"warning"},{"value":"Fora da equipe","category":"neutral"}],
     [{"from":"Atendendo","to":"De folga","label":"Marcar folga"},{"from":"De folga","to":"Atendendo","label":"Voltar a atender"},
      {"from":"Atendendo","to":"Fora da equipe","label":"Sair da equipe"}]),
]},
{"name":"Agendamento","label":"Agendamento","requestTerm":["预约","日期","时间"],"primaryField":"codigo","fields":[
  {"name":"codigo","label":"Código do agendamento","type":"text","required":True,"sourceType":"autonumber",
   "autonumberFormat":{"prefix":"AG-","date":"YYYYMMDD","padding":3,"separator":"-"}},
  {"name":"clienteNome","label":"Seu nome","type":"text","required":True},
  {"name":"clienteTelefone","label":"Telefone / WhatsApp","type":"text","required":True},
  {"name":"servico","label":"Serviço","type":"relation","relationEntity":"Servico","required":True},
  {"name":"barbeiro","label":"Barbeiro","type":"relation","relationEntity":"Barbeiro","required":True},
  {"name":"data","label":"Data","type":"date","required":True},
  {"name":"hora","label":"Horário","type":"text","required":True},
  {"name":"observacoes","label":"Observações","type":"longText"},
  {"name":"motivoCancelamento","label":"Motivo do cancelamento","type":"longText"},
  st("status","Situação do agendamento",
     [{"value":"Confirmado","category":"positive"},{"value":"Atendido","category":"positive"},
      {"value":"Não compareceu","category":"warning"},{"value":"Cancelado","category":"negative"}],
     [{"from":"Confirmado","to":"Atendido","label":"Marcar como atendido","allowedRoles":["dono"]},
      {"from":"Confirmado","to":"Não compareceu","label":"Marcar falta","allowedRoles":["dono"]},
      {"from":"Confirmado","to":"Cancelado","label":"Cancelar agendamento","allowedRoles":["dono"],"requireFields":["motivoCancelamento"]}]),
]},
]
full=lambda: {"read":True,"create":True,"update":True,"delete":True,"transitions":True,"actions":True}
roles={"defaultRole":"cliente","roles":{
 "dono":{"label":"Dono da barbearia","access":"*"},
 "cliente":{"label":"Cliente","entities":{
   "Servico":{"read":True},"Barbeiro":{"read":True},"Agendamento":{"create":True}}},
}}
queries=[
 {"id":"agenda-de-hoje","label":"Agendamentos de hoje","source":"Agendamento","where":"record.status == \"Confirmado\"","sort":[{"field":"data","dir":"asc"}]},
 {"id":"atendidos","label":"Atendimentos concluídos","source":"Agendamento","where":"record.status == \"Atendido\""},
 {"id":"catalogo-ativo","label":"Serviços no catálogo","source":"Servico","where":"record.status == \"Disponível\""},
 {"id":"equipe-ativa","label":"Barbeiros atendendo","source":"Barbeiro","where":"record.status == \"Atendendo\""},
]
views=[
 {"id":"dashboard","type":"Dashboard","title":"Painel do dono","entities":["Agendamento","Servico","Barbeiro"],
  "metrics":[
   {"id":"m-hoje","label":"Agendamentos confirmados","entity":"Agendamento","aggregate":"count","query":"agenda-de-hoje"},
   {"id":"m-atendidos","label":"Atendimentos concluídos","entity":"Agendamento","aggregate":"count","query":"atendidos"},
   {"id":"m-servicos","label":"Serviços no catálogo","entity":"Servico","aggregate":"count","query":"catalogo-ativo"},
   {"id":"m-equipe","label":"Barbeiros atendendo","entity":"Barbeiro","aggregate":"count","query":"equipe-ativa"}]},
 {"id":"agendar","type":"EntityForm","title":"Agende seu horário","entity":"Agendamento","route":"/agendar","actions":["create"]},
 {"id":"servicos-publicos","type":"GalleryView","title":"Nossos serviços","entity":"Servico","route":"/servicos","actions":[]},
 {"id":"equipe","type":"GalleryView","title":"Nossos barbeiros","entity":"Barbeiro","route":"/barbeiros","actions":[]},
 {"id":"agenda-hoje","type":"EntityList","title":"Agenda de hoje e da semana","entity":"Agendamento","query":"agenda-de-hoje",
  "columns":["codigo","clienteNome","servico","barbeiro","data","hora"],"actions":["create","update","delete"]},
 {"id":"agenda-calendario","type":"CalendarView","title":"Calendário da semana","entity":"Agendamento",
  "schedule":{"dateField":"data","categoryField":"status"}},
 {"id":"agendamentos","type":"EntityList","title":"Todos os agendamentos","entity":"Agendamento",
  "columns":["codigo","clienteNome","clienteTelefone","servico","data","status"],
  "actions":["create","update","delete"],"filterFields":["status","barbeiro","servico"]},
 {"id":"quadro-agenda","type":"KanbanBoard","title":"Quadro de atendimentos","entity":"Agendamento","stateField":"status","colorField":"status"},
 {"id":"servicos","type":"EntityList","title":"Serviços e preços","entity":"Servico",
  "columns":["nome","preco","duracaoMinutos","agendamentos","status"],"actions":["create","update","delete"]},
 {"id":"barbeiros","type":"EntityList","title":"Equipe","entity":"Barbeiro",
  "columns":["nome","especialidade","diasDeAtendimento","horarioInicio","agendamentos","status"],"actions":["create","update","delete"]},
]
navigation=[
 {"label":"Agende seu horário","view":"agendar","group":"Barbearia Imperial"},
 {"label":"Nossos serviços","view":"servicos-publicos","group":"Barbearia Imperial"},
 {"label":"Nossos barbeiros","view":"equipe","group":"Barbearia Imperial"},
 {"label":"Painel do dono","view":"dashboard","group":"Painel","roles":["dono"]},
 {"label":"Agenda de hoje e da semana","view":"agenda-hoje","group":"Painel","roles":["dono"]},
 {"label":"Calendário da semana","view":"agenda-calendario","group":"Painel","roles":["dono"]},
 {"label":"Todos os agendamentos","view":"agendamentos","group":"Painel","roles":["dono"]},
 {"label":"Quadro de atendimentos","view":"quadro-agenda","group":"Painel","roles":["dono"]},
 {"label":"Serviços e preços","view":"servicos","group":"Cadastros","roles":["dono"]},
 {"label":"Equipe","view":"barbeiros","group":"Cadastros","roles":["dono"]},
]
payload={
 "name":"Barbearia Imperial",
 "subtitle":"Escolha o serviço, o barbeiro e o horário. A confirmação sai na hora.",
 "audience":"tob","locale":"pt-BR","currency":"BRL",
 "entities":entities,"roles":roles,"queries":queries,"views":views,"navigation":navigation,
 "roleLandingViews":{"dono":"dashboard","cliente":"agendar"},
 "actions":[{"id":"marcar-atendido","label":"Marcar como atendido","entity":"Agendamento","type":"run_workflow","workflowId":"wf-atendido"}],
 "workflows":[{"id":"wf-atendido","label":"Concluir atendimento","enabled":True,
   "trigger":{"type":"record_command","entity":"Agendamento","actionId":"marcar-atendido","label":"Marcar como atendido"},
   "steps":[{"id":"conclui","type":"set_state","field":"status","to":"Atendido"}]}],
 "rules":{"validation":{
   "horario-unico":{"type":"validation","entity":"Agendamento",
     "effect":{"unique":["barbeiro","data","hora"],"message":"Esse barbeiro já tem um agendamento nesse dia e horário."}}}},
 "entityPresentation":[
  {"entityName":"Servico","preferredPattern":"Cartões com foto, preço e duração — a primeira escolha do cliente","rationale":"O cliente escolhe o serviço antes de tudo."},
  {"entityName":"Barbeiro","preferredPattern":"Galeria da equipe com foto, especialidade e dias de atendimento","rationale":"O cliente escolhe por quem corta."},
  {"entityName":"Agendamento","preferredPattern":"Formulário curto no celular e, para o dono, agenda do dia e da semana em lista e calendário","rationale":"Duas leituras do mesmo registro: quem marca e quem atende."}],
 "visualSystem":{
   "colorTokens":[{"token":"canvas","value":"#0E0E10"},{"token":"surface","value":"#17171B"},
                  {"token":"text","value":"#F4F1E8"},{"token":"accent","value":"#C9A227"},{"token":"border","value":"#2C2C33"}],
   "typography":[{"role":"display","family":"Inter, system-ui, sans-serif"},
                 {"role":"body","family":"Inter, system-ui, sans-serif"},
                 {"role":"utility","family":"ui-monospace, SFMono-Regular, monospace"}],
   "density":"compact","radius":"8px"},
 "support":{"notice":"Barbearia Imperial — agendamento online. Ambiente de homologação: os registros são exemplos de aceite.",
            "feedback":{"label":"Falar no WhatsApp","url":"https://wa.me/5511988887777"}},
 "knowledge":{"industryKnowledge":{
   "entities":["Três serviços de preço fixo: Corte R$45, Barba R$35, Corte+Barba R$70.",
               "Cada agendamento junta um serviço, um barbeiro, uma data e um horário."],
   "relationships":["O agendamento aponta para o serviço e para o barbeiro escolhidos pelo cliente."],
   "processes":["O cliente agenda sem login e vê o resumo na hora; o dono acompanha a agenda do dia e da semana e conclui o atendimento."],
   "roles":["A página pública é aberta; o painel do dono fica atrás da senha."]}},
 "evalAccess":{"passcode":"EvalOnly!2026","loginPath":"/login","scope":"elevated","accounts":[
   {"identifier":"eval.role1@example.test","role":"cliente"},
   {"identifier":"eval.role2@example.test","role":"dono"}]},
}
out=os.environ.get("OUT","/home/ubuntu/lhs/dajago/justice-apps/barbearia-r2/inputs/payload.json")
json.dump(payload,open(out,"w",encoding="utf8"),ensure_ascii=False,indent=1)
print("entities",len(entities),"views",len(views),"nav",len(navigation))
