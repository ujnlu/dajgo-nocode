# Barbearia Imperial — preços fixos do pedido, barbeiros reais, agenda do dia e da semana.
import json, sys, datetime as dt
d=sys.argv[1].rstrip('/')+'/'
def upd(name, rows):
    j=json.load(open(d+name+'.json',encoding='utf-8'))
    assert len(rows)==len(j['records']), (name,len(rows),len(j['records']))
    for rec,new in zip(j['records'],rows):
        for k in new.pop('_drop',[]): rec.pop(k,None)
        rec.update(new)
    json.dump(j,open(d+name+'.json','w',encoding='utf-8'),ensure_ascii=False,indent=1); return len(j['records'])
IMG='https://images.unsplash.com/'
upd('Servico',[
 dict(nome='Corte',preco=45,duracaoMin=30,foto=f'{IMG}photo-1503951914875-452162b0f3f1?auto=format&fit=crop&w=900&q=70',descricao='Corte na tesoura ou máquina, lavagem e finalização com pomada.'),
 dict(nome='Barba',preco=35,duracaoMin=20,foto=f'{IMG}photo-1621605815971-fbc98d665033?auto=format&fit=crop&w=900&q=70',descricao='Toalha quente, navalha, óleo e balm para finalizar.'),
 dict(nome='Corte+Barba',preco=70,duracaoMin=45,foto=f'{IMG}photo-1585747860715-2ba37e788b70?auto=format&fit=crop&w=900&q=70',descricao='O combo da casa: corte completo mais barba na navalha, com desconto.')])
upd('Barbeiro',[
 dict(nome='Rafael Imperial',especialidade='Degradê e navalha',foto=f'{IMG}photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=800&q=70',horario='Ter a sáb, 09h–20h',bio='Dono da casa, 12 anos de barbearia clássica.'),
 dict(nome='Diego Nunes',especialidade='Corte social e infantil',foto=f'{IMG}photo-1522075469751-3a6694fb2f61?auto=format&fit=crop&w=800&q=70',horario='Ter a sex, 10h–19h',bio='Especialista em corte social e atendimento de crianças.'),
 dict(nome='Bruno Alencar',especialidade='Barboterapia',foto=f'{IMG}photo-1519085360753-af0119f7cbe7?auto=format&fit=crop&w=800&q=70',horario='Qua a sáb, 12h–20h',bio='Toalha quente, navalha e cuidado com a pele.')])
TODAY=dt.date(2026,9,6)
def day(n): return (TODAY+dt.timedelta(days=n)).isoformat()
A=[('Lucas Ferreira','+55 11 98811-2201','Corte+Barba','Rafael Imperial',0,'09:00','confirmado','Primeira vez na casa.'),
 ('Thiago Martins','+55 11 98811-2202','Corte','Diego Nunes',0,'10:00','confirmado',''),
 ('André Souza','+55 11 98811-2203','Barba','Bruno Alencar',0,'14:00','confirmado','Alergia a mentol.'),
 ('Pedro Henrique','+55 11 98811-2204','Corte','Rafael Imperial',0,'16:00','confirmado',''),
 ('Marcos Vinícius','+55 11 98811-2205','Corte+Barba','Rafael Imperial',1,'09:00','confirmado','Casamento no sábado.'),
 ('Felipe Rocha','+55 11 98811-2206','Corte','Diego Nunes',1,'11:00','confirmado',''),
 ('Gustavo Lima','+55 11 98811-2207','Barba','Bruno Alencar',2,'15:00','confirmado',''),
 ('Rodrigo Alves','+55 11 98811-2208','Corte+Barba','Diego Nunes',3,'10:00','confirmado','Trazer o filho junto.'),
 ('Vinícius Barros','+55 11 98811-2209','Corte','Rafael Imperial',4,'18:00','confirmado',''),
 ('Caio Mendes','+55 11 98811-2210','Corte','Bruno Alencar',-1,'17:00','atendido','Cliente semanal.'),
 ('Bruno Teixeira','+55 11 98811-2211','Corte+Barba','Rafael Imperial',-2,'19:00','atendido',''),
 ('Igor Nascimento','+55 11 98811-2212','Barba','Diego Nunes',-3,'12:00','cancelado','Cancelou por telefone.')]
PRICE={'Corte':45,'Barba':35,'Corte+Barba':70}
rows=[]
for i,(c,tel,sv,bb,off,hora,stt,obs) in enumerate(A):
    r=dict(codigo=f'AG-{(TODAY+dt.timedelta(days=off)).strftime("%Y%m%d")}-{i+1:03d}',cliente=c,telefone=tel,servico=sv,barbeiro=bb,
           data=day(off),hora=hora,preco=PRICE[sv],status=stt,_drop=[] if obs else ['observacoes'])
    if obs: r['observacoes']=obs
    rows.append(r)
upd('Agendamento',rows)
print('shards edited')
