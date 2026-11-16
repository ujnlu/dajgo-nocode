import json, sys
d=sys.argv[1].rstrip('/')+'/'
f=json.load(open(d+'FinancialRecord.json',encoding='utf-8'))
rows=[
 dict(descricao='Dízimo — culto de domingo', tipo='Dízimo', meioPagamento='Dinheiro', anonimo=False, observacoes='Entregue no envelope de dízimos após o culto da manhã.'),
 dict(descricao='Oferta de gratidão', tipo='Oferta', meioPagamento='Cartão', anonimo=False, observacoes='Oferta entregue na secretaria; recibo emitido.'),
 dict(descricao='Oferta especial — missões', tipo='Oferta especial', meioPagamento='Transferência', anonimo=False, observacoes='Campanha de missões do mês; comprovante arquivado.'),
 dict(descricao='Conta de energia do templo', tipo='Despesa', meioPagamento='PIX', anonimo=False, observacoes='Pagamento mensal da concessionária de energia.', _drop=['membro']),
 dict(descricao='Dízimo via PIX — não identificado', tipo='Dízimo', meioPagamento='PIX', anonimo=True, observacoes='Recebido na chave PIX da igreja sem identificação do dizimista.', _drop=['membro']),
 dict(descricao='Oferta via PIX — não identificada', tipo='Oferta', meioPagamento='PIX', anonimo=True, observacoes='Oferta anônima recebida pela chave PIX da igreja.', _drop=['membro']),
]
for rec,new in zip(f['records'],rows):
    for k in new.pop('_drop',[]): rec.pop(k,None)
    rec.update(new)
json.dump(f,open(d+'FinancialRecord.json','w',encoding='utf-8'),ensure_ascii=False,indent=1)
m=json.load(open(d+'Message.json',encoding='utf-8'))
msgs=[
 ('Culto de domingo às 9h','Paz do Senhor! Lembramos que o culto de domingo começa às 9h. Traga sua família.'),
 ('Reunião de oração — quarta-feira','Nesta quarta, às 19h30, teremos reunião de oração no templo. Contamos com você!'),
 ('Lembrete de batismo','O próximo batismo será no dia 20. Confirme sua presença com a secretaria.'),
 ('Campanha de missões','Estamos arrecadando ofertas para a campanha de missões deste mês. Participe pelo PIX da igreja.'),
 ('Aniversariantes do mês','Parabenizamos os aniversariantes de agosto! Que Deus abençoe cada um.'),
 ('Boas-vindas aos novos convertidos','Seja bem-vindo à nossa família! Seu acompanhamento começa neste domingo após o culto.'),
]
for rec,(t,c) in zip(m['records'],msgs):
    rec['titulo']=t; rec['conteudo']=c
json.dump(m,open(d+'Message.json','w',encoding='utf-8'),ensure_ascii=False,indent=1)
print('shards edited', len(f['records']), len(m['records']))
