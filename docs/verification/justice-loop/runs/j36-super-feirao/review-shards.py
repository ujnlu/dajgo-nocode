# Super Feirão — conteúdo literal do PRD: veículos do pátio, depoimentos, FAQ e benefícios.
import json, sys
d=sys.argv[1].rstrip('/')+'/'
def upd(name, rows):
    j=json.load(open(d+name+'.json',encoding='utf-8'))
    assert len(rows)==len(j['records']), (name,len(rows),len(j['records']))
    for rec,new in zip(j['records'],rows):
        for k in new.pop('_drop',[]): rec.pop(k,None)
        rec.update(new)
    json.dump(j,open(d+name+'.json','w',encoding='utf-8'),ensure_ascii=False,indent=1); return len(j['records'])
CAR='https://images.unsplash.com/'
V=[('Onix 1.0 LTZ','Chevrolet',2022,'photo-1552519507-da3b142c6e3d',78900,71400,48,1690,'Abaixo da FIPE, único dono, revisões em dia. Entrada parcelada em até 12x.'),
 ('HB20 Comfort Plus','Hyundai',2021,'photo-1503376780353-7e6692767b70',74500,67900,48,1590,'Aprovação facilitada e taxa especial válida somente durante o feirão.'),
 ('Compass Longitude','Jeep',2020,'photo-1533473359331-0135ef1b58bf',148900,136500,60,3190,'SUV com o maior desconto do pátio — estoque limitado, apenas duas unidades.')]
upd('Veiculo',[dict(modelo=m,marca=mk,ano=a,foto=f'{CAR}{ph}?auto=format&fit=crop&w=1200&q=70',precoFipe=fp,precoFeirao=pf,descontoFipe=fp-pf,parcelas=pc,parcelaMensal=pm,destaque=ds) for m,mk,a,ph,fp,pf,pc,pm,ds in V])
D=[('Rafael Souza','Campinas',5,'Consegui aprovar meu carro muito mais rápido do que imaginava.'),
 ('Juliana Prado','São Paulo',5,'As condições do feirão estavam muito melhores que nas lojas.'),
 ('Marcos Vinícius','Guarulhos',5,'Foi a melhor oportunidade que encontrei para trocar de veículo.'),
 ('Larissa Mendes','Santo André',5,'Entrei no grupo do WhatsApp na quinta e saí de carro novo no domingo.'),
 ('Felipe Andrade','Osasco',4,'A entrada parcelada resolveu tudo pra mim: fechei bem abaixo da FIPE.'),
 ('Camila Rocha','Diadema',5,'Atendimento direto no WhatsApp, sem enrolação, com a proposta na hora.')]
upd('Depoimento',[dict(cliente=c,cidade=ci,nota=n,texto=tx) for c,ci,n,tx in D])
P=[('Precisa de entrada?','Não é obrigatório. Trabalhamos com entrada parcelada e também com propostas sem entrada, conforme a análise de crédito feita no próprio evento.',10),
 ('Posso usar meu veículo na troca?','Pode. A avaliação do seu usado é feita na hora, no pátio, e o valor entra como parte do pagamento do veículo escolhido.',20),
 ('Como funciona a aprovação?','Você envia os dados no cadastro ou pelo WhatsApp, nossa equipe faz a análise com os bancos parceiros e responde ainda durante o feirão.',30),
 ('Posso financiar em meu nome?','Sim. O financiamento é feito no nome do comprador, com as taxas especiais negociadas para os quatro dias do evento.',40),
 ('As ofertas são válidas somente no evento?','Sim. As condições, taxas e preços abaixo da FIPE valem apenas nos dias 28, 29, 30 e 31 de maio, enquanto durar o estoque.',50),
 ('O feirão tem estoque limitado?','Tem. São mais de 400 veículos, e os modelos com maior desconto costumam sair nos primeiros dias — por isso o grupo do WhatsApp recebe as ofertas primeiro.',60)]
upd('Pergunta',[dict(pergunta=q,resposta=a,ordem=o) for q,a,o in P])
B=[('Estoque variado','Mais de 400 veículos no pátio: hatch, sedã, SUV e utilitários, de várias marcas e faixas de preço.',10),
 ('Facilidade no financiamento','Bancos parceiros presentes no evento, com análise no local e taxas negociadas só para o feirão.',20),
 ('Parcelas reduzidas','Planos em até 60x com parcelas menores do que as praticadas fora do evento.',30),
 ('Aprovação mais rápida','Documentação simplificada e resposta de crédito no mesmo dia, sem sair do pátio.',40),
 ('Troca facilitada','Avaliamos seu usado na hora e abatemos o valor direto na compra do próximo carro.',50),
 ('Condições válidas somente no evento','Quem entra no grupo do WhatsApp recebe antes as ofertas, as taxas exclusivas e os benefícios do feirão.',60)]
upd('Beneficio',[dict(titulo=t,descricao=ds,ordem=o) for t,ds,o in B])
S=[('PASSO 1 — Cadastre-se','Preencha o formulário ou entre no grupo do WhatsApp para receber as ofertas em primeira mão.',10,'2026-05-28','Cadastro'),
 ('PASSO 2 — Receba as melhores ofertas','Nossa equipe envia os veículos e as condições que combinam com o que você procura, com preço abaixo da FIPE.',20,'2026-05-29','Ofertas'),
 ('PASSO 3 — Escolha seu veículo','Compare os modelos do pátio, agende a visita e avalie seu usado na troca, tudo dentro do evento.',30,'2026-05-30','Escolha'),
 ('PASSO 4 — Saia aprovado','Aprovação facilitada, entrada parcelada e o carro liberado ainda durante o feirão.',40,'2026-05-31','Aprovação'),
 ('Antes do feirão — entre no grupo','Quem entra no grupo do WhatsApp recebe as ofertas, as taxas e os benefícios antes de todo mundo.',5,'2026-05-27','Pré-evento'),
 ('Depois do feirão — pós-venda','Documentação, transferência e entrega do veículo acompanhadas pela nossa equipe.',50,'2026-06-01','Pós-venda')]
upd('Passo',[dict(titulo=t,descricao=ds,ordem=o,quando=q,marco=m) for t,ds,o,q,m in sorted(S,key=lambda x:x[2])])
print('shards edited')
