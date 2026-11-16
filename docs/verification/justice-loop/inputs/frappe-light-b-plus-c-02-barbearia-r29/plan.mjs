import fs from 'node:fs';
const PLAN='/home/ubuntu/lhs/dajago/justice-apps/barbearia-r2/app/generated-app/industry/planning-response.json';
const P=id=>`https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=800&q=60`;
const servicos=[
 ['Corte',45,40,'Corte na máquina e na tesoura, acabamento na navalha, lavagem e finalização com pomada.','Disponível','1503951914875-452162b0f3f1'],
 ['Barba',35,30,'Toalha quente, óleo pré-barba, alinhamento com navalha e hidratação final.','Disponível','1621605815971-fbc98d665033'],
 ['Corte+Barba',70,70,'O combo da casa: corte completo e barba na navalha, com toalha quente e finalização.','Disponível','1585747860715-2ba37e788b70'],
 ['Corte infantil',35,30,'Corte para crianças até 10 anos, com paciência e cadeira alta. Fora do catálogo na temporada.','Fora de catálogo','1622286342621-4bd786c2447c'],
].map(([nome,preco,duracaoMinutos,descricao,status,pid])=>({nome,preco,duracaoMinutos,descricao,status,foto:P(pid)}));
const barbeiros=[
 ['Rodrigo Imperial','Degradê e navalha','Fundador da casa, 18 anos de cadeira. Faz o degradê que virou marca da Imperial.','Terça a sábado','09:00','19:00','Atendendo','1493256338651-d82f7acb2b38'],
 ['Caio Andrade','Barba desenhada','Especialista em barba: toalha quente, navalha e desenho no contorno.','Terça a sábado','10:00','20:00','Atendendo','1622286342621-4bd786c2447c'],
 ['Vitor Salles','Corte clássico','Tesoura e pente. Corte social, side part e acabamento na régua.','Quarta a domingo','11:00','21:00','De folga','1599351431202-1e0f0137899a'],
 ['Anderson Régis','Pigmentação','Trabalhou dois anos na casa e saiu da equipe em julho; cadastro mantido para o histórico.','Segunda a sexta','09:00','18:00','Fora da equipe','1503951914875-452162b0f3f1'],
].map(([nome,especialidade,apresentacao,diasDeAtendimento,horarioInicio,horarioFim,status,pid])=>
  ({nome,foto:P(pid),especialidade,apresentacao,diasDeAtendimento,horarioInicio,horarioFim,status}));
const A=(n,d)=>`AG-${d.replace(/-/g,'')}-${String(n).padStart(3,'0')}`;
const ag=[
 [1,'Bruno Tavares','(11) 98811-2201','Corte+Barba','Rodrigo Imperial','2026-09-08','09:00','Primeira vez na casa.','Confirmado',null],
 [2,'Diego Martins','(11) 98811-2202','Corte','Rodrigo Imperial','2026-09-08','10:00','Degradê baixo.','Confirmado',null],
 [3,'Felipe Souza','(11) 98811-2203','Barba','Caio Andrade','2026-09-08','10:30','Alinhar o contorno.','Confirmado',null],
 [4,'Gustavo Lima','(11) 98811-2204','Corte','Caio Andrade','2026-09-09','11:00','','Confirmado',null],
 [5,'Henrique Alves','(11) 98811-2205','Corte+Barba','Rodrigo Imperial','2026-09-09','14:00','Vai a um casamento no sábado.','Confirmado',null],
 [6,'Igor Ramos','(11) 98811-2206','Corte','Rodrigo Imperial','2026-09-10','15:00','','Confirmado',null],
 [7,'João Pedro Neves','(11) 98811-2207','Barba','Caio Andrade','2026-09-11','16:00','','Confirmado',null],
 [8,'Lucas Barreto','(11) 98811-2208','Corte+Barba','Caio Andrade','2026-09-12','17:00','','Confirmado',null],
 [9,'Marcelo Dias','(11) 98811-2209','Corte','Rodrigo Imperial','2026-09-05','09:30','','Atendido',null],
 [10,'Nelson Faria','(11) 98811-2210','Corte+Barba','Caio Andrade','2026-09-05','11:30','Cliente semanal.','Atendido',null],
 [11,'Otávio Pinto','(11) 98811-2211','Barba','Rodrigo Imperial','2026-09-04','18:00','','Não compareceu',null],
 [12,'Paulo Rangel','(11) 98811-2212','Corte','Vitor Salles','2026-09-03','19:00','','Cancelado','O cliente remarcou para a semana seguinte e pediu o cancelamento por telefone.'],
].map(([n,clienteNome,clienteTelefone,servico,barbeiro,data,hora,observacoes,status,motivoCancelamento])=>{
  const r={codigo:A(n,data),clienteNome,clienteTelefone,servico,barbeiro,data,hora,status};
  if(observacoes) r.observacoes=observacoes;
  if(motivoCancelamento) r.motivoCancelamento=motivoCancelamento;
  return r;});
const BY={Servico:servicos,Barbeiro:barbeiros,Agendamento:ag};
const idField={Servico:'nome',Barbeiro:'nome',Agendamento:'codigo'};
const plan=JSON.parse(fs.readFileSync(PLAN,'utf8'));
for (const e of plan.fixtures.entities){const rows=BY[e.entity];if(!rows)continue;e.records=rows;}
for (const rel of plan.fixtures.relationships ?? []){
  const rows=BY[rel.sourceEntity]??[];const cov=[];
  for(const row of rows){const v=row[rel.sourceField];if(v==null||v==='')continue;
    cov.push({sourceRecordId:row[idField[rel.sourceEntity]],targetRecordId:v});if(cov.length>=4)break;}
  rel.sourceRecordIdField=idField[rel.sourceEntity];rel.targetRecordIdField=idField[rel.targetEntity];rel.coverage=cov;}
fs.writeFileSync(PLAN,JSON.stringify(plan,null,2));
console.log('rows:',Object.entries(BY).map(([k,v])=>`${k}=${v.length}`).join(' '));
for(const [k,v] of Object.entries(BY)){const f=idField[k];const s=new Set(v.map(r=>r[f]));if(s.size!==v.length)console.log('!! dup',k);}
