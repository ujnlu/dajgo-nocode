import json, sys
d=sys.argv[1].rstrip('/')+'/'
def upd(name, rows):
    j=json.load(open(d+name+'.json',encoding='utf-8'))
    assert len(rows)==len(j['records']), (name,len(rows),len(j['records']))
    for rec,new in zip(j['records'],rows):
        for k in new.pop('_drop',[]): rec.pop(k,None)
        rec.update(new)
    json.dump(j,open(d+name+'.json','w',encoding='utf-8'),ensure_ascii=False,indent=1); return len(j['records'])
blank=[]
C=[('Letícia Moraes','+55 11 98765-0137','Boutique Lele','São Paulo',False),('Rodrigo Teixeira','+55 21 99876-0182','Teixeira Distribuidora','Rio de Janeiro',False),('Gabriela Freitas','+55 31 98888-0244','—','Belo Horizonte',False),('Marcelo Dias','+55 41 97777-0301','Dias & Filhos','Curitiba',True),('Maria Clara Santos','+55 51 96666-0419','MC Revenda','Porto Alegre',False)]
upd('Contact',[dict(name=n,whatsappId=w,company=co,city=ci,autoRepliesPaused=p,notes=('Código do WhatsApp alterado em 04/09; automações pausadas até confirmação.' if p else 'Cliente ativo.')) for n,w,co,ci,p in C])
T=[('VIP','verde','Clientes com compras acima de R$ 5 mil'),('Lead','azul','Interessados ainda sem compra'),('Suporte','amarelo','Chamados técnicos abertos'),('Inadimplente','vermelho','Faturas em atraso'),('Newsletter','cinza','Aceitou receber novidades'),('Revenda','azul','Revendedores e atacado')]
upd('Tag',[dict(name=n,color=c,description=ds) for n,c,ds in T])
CT=[('Letícia Moraes','VIP'),('Letícia Moraes','Newsletter'),('Rodrigo Teixeira','Lead'),('Rodrigo Teixeira','Newsletter'),('Gabriela Freitas','Suporte'),('Gabriela Freitas','VIP'),('Gabriela Freitas','Newsletter'),('Marcelo Dias','Inadimplente'),('Maria Clara Santos','Revenda'),('Maria Clara Santos','Newsletter'),('Maria Clara Santos','Lead'),('Rodrigo Teixeira','Revenda')]
upd('ContactTag',[dict(label=f'{c} · {t}',contact=c,tag=t,taggedAt=f'2026-08-{20+i%9:02d}T10:00:00.000Z') for i,(c,t) in enumerate(CT)])
CV=[('Pedido #4512 — troca de tamanho','Letícia Moraes','Carlos Eduardo Lima','aberta','2026-09-06T08:31:00.000Z',1),('Orçamento atacado','Rodrigo Teixeira','Mariana Ribeiro','aberta','2026-09-05T15:12:00.000Z',0),
 ('Suporte: app não abre','Gabriela Freitas','Carlos Eduardo Lima','fechada','2026-09-02T11:40:00.000Z',0),('Cobrança em atraso','Marcelo Dias','Mariana Ribeiro','aberta','2026-09-06T07:05:00.000Z',1)]
upd('Conversation',[dict(title=t,contact=c,agent=a,status=s,lastMessageAt=l,unreadCount=u) for t,c,a,s,l,u in CV])
M=[('← Oi! Quero trocar o tamanho do pedido 4512, tem M? Foto: https://rdw.example/p','Pedido #4512 — troca de tamanho','recebida','texto','Oi! Quero trocar o tamanho do pedido 4512, tem M? Foto: https://rdw.example/pedido/4512','https://rdw.example/pedido/4512','wamid.HBgLNTU1MTk4NzY1MDEzNxUCABIYFDNBMDE=','2026-09-06T08:30:00.000Z',False),
 ('⚙ Boas-vindas','Pedido #4512 — troca de tamanho','automatica','texto','Bem-vindo à RDW! Escolha uma opção.\n1) Vendas\n2) Suporte\n3) Financeiro','','auto-7f3a1c20','2026-09-06T08:31:00.000Z',True),
 ('← [imagem]','Orçamento atacado','recebida','imagem','Segue a foto do produto que quero em quantidade.','','wamid.HBgLNTU1MjE5OTg3NjAxODIVAgASGBQzQTAy','2026-09-05T14:58:00.000Z',True),
 ('→ Olá Rodrigo! Segue nossa tabela de atacado: https://rdw.example/tabela','Orçamento atacado','enviada','texto','Olá Rodrigo! Segue nossa tabela de atacado: https://rdw.example/tabela — pedidos acima de 50 peças têm 12% de desconto.','https://rdw.example/tabela','wamid.out.0001','2026-09-05T15:12:00.000Z',True),
 ('← [áudio]','Cobrança em atraso','recebida','audio','Áudio de 0:32 — explica o atraso do boleto.','','wamid.HBgLNTU0MTk3Nzc3MDMwMRUCABIYFDNBMDM=','2026-09-06T07:05:00.000Z',False),
 ('← Consegui abrir, obrigado!','Suporte: app não abre','recebida','texto','Consegui abrir, obrigado!','','wamid.HBgLNTU1MzE5ODg4ODAyNDQVAgASGBQzQTA0','2026-09-02T11:40:00.000Z',True)]
upd('Message',[dict(summary=s,conversation=cv,direction=dr,kind=k,body=b,link=l,whatsappMessageId=w,sentAt=at,read=rd,_drop=['media']) if l else dict(summary=s,conversation=cv,direction=dr,kind=k,body=b,whatsappMessageId=w,sentAt=at,read=rd,_drop=['media','link']) for s,cv,dr,k,b,l,w,at,rd in M])
tagcount={t:sum(1 for _,tt in CT if tt==t) for _,t in CT}
B=[('Coleção de primavera — pré-venda VIP','Chegou a coleção de primavera! Clientes VIP têm 15% até domingo: https://rdw.example/primavera','VIP','2026-09-01T13:00:00.000Z','2026-09-01T13:00:00.000Z','enviada'),
 ('Tabela de atacado atualizada','Nova tabela de atacado válida a partir de 08/09: https://rdw.example/tabela','Lead',None,'2026-09-03T16:00:00.000Z','enviada'),
 ('Aviso de fatura em atraso','Identificamos uma fatura em aberto. Regularize pelo link: https://rdw.example/pagar','Inadimplente',None,'2026-09-04T09:00:00.000Z','enviada'),
 ('Promoção relâmpago de sexta','Sexta-feira: frete grátis acima de R$ 199. Responda SIM para receber o cupom.',None,'2026-09-11T12:00:00.000Z',None,'agendada'),
 ('Lembrete: pesquisa de satisfação','Conta pra gente como foi seu atendimento? https://rdw.example/pesquisa','Newsletter','2026-09-09T10:00:00.000Z',None,'agendada'),
 ('Black Friday — rascunho','(rascunho) Texto da campanha de Black Friday em preparação.',None,None,None,'rascunho'),
 ('Revenda: novo catálogo','Revendedores: catálogo de outubro disponível em https://rdw.example/catalogo','Revenda',None,None,'rascunho'),
 ('Campanha cancelada — Dia dos Pais','Cancelada após revisão do time de marketing.','Newsletter','2026-08-08T09:00:00.000Z',None,'cancelada')]
rows=[]
for i,(t,m,tg,sch,sent,s) in enumerate(B):
    r=dict(title=t,message=m,status=s,recipientCount=(tagcount.get(tg,0) if tg else len(C)),_drop=[])
    if tg: r['tagFilter']=tg
    else: blank.append(('Broadcast',i,'tagFilter'))
    for k,v in (('scheduledFor',sch),('sentAt',sent)):
        if v: r[k]=v
        else: r['_drop'].append(k)
    rows.append(r)
upd('Broadcast',rows)
D=[('Letícia Moraes','Coleção de primavera — pré-venda VIP','entregue','2026-09-01T13:00:05.000Z'),('Gabriela Freitas','Coleção de primavera — pré-venda VIP','entregue','2026-09-01T13:00:06.000Z'),
 ('Rodrigo Teixeira','Tabela de atacado atualizada','entregue','2026-09-03T16:00:04.000Z'),('Maria Clara Santos','Tabela de atacado atualizada','falhou',None),
 ('Marcelo Dias','Aviso de fatura em atraso','falhou',None),('Maria Clara Santos','Lembrete: pesquisa de satisfação','pendente',None)]
rows=[]
for c,b,s,at in D:
    r=dict(label=f'{c} · {b}',contact=c,broadcast=b,status=s,_drop=[])
    if at: r['deliveredAt']=at
    else: r['_drop'].append('deliveredAt')
    rows.append(r)
upd('BroadcastDelivery',rows)
upd('AutoReplyFlow',[dict(name='Boas-vindas',trigger='boas_vindas',message='Bem-vindo à RDW! Escolha uma opção.',buttons='Vendas; Suporte; Financeiro',order=1,active=True,notes='Dispara na primeira mensagem recebida da conversa.'),
 dict(name='Menu principal',trigger='menu',message='Menu',buttons='Vendas; Suporte; Financeiro',order=2,active=True,notes='Opções aceitas: 1, 2, 3 ou o nome da opção.'),
 dict(name='Entrada inválida',trigger='erro_entrada',message='Não entendi. Responda com 1 (Vendas), 2 (Suporte) ou 3 (Financeiro).',buttons='',order=3,active=True,notes='Só na primeira entrada inválida da conversa.'),
 dict(name='Fora do horário',trigger='fora_horario',message='Nosso atendimento é de seg. a sex., 9h às 18h. Respondemos assim que voltarmos!',buttons='',order=4,active=True,notes='Horário de Brasília.'),
 dict(name='Boas-vindas (versão antiga)',trigger='boas_vindas',message='Olá! Obrigado pelo contato.',buttons='',order=5,active=False,notes='Desativado em agosto.'),
 dict(name='Menu de suporte',trigger='menu',message='Suporte: escolha o assunto.',buttons='Instalação; Acesso; Financeiro',order=6,active=False,notes='Em teste.')])
app=d.rsplit('/industry/',1)[0]+'/industry/'
if '--patch-plan' in sys.argv:
    path=app+'fixture-plan.json'; j=json.load(open(path,encoding='utf-8')); ents=j['entities']
    for ent,i,k in blank:
        e=next(x for x in ents if x['entity']==ent); e['records'][i].pop(k,None)
    json.dump(j,open(path,'w',encoding='utf-8'),ensure_ascii=False,indent=1); print('plan patched: blanked',len(blank))
print('shards edited')
