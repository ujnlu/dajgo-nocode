# HydroTomate — audit of the deterministic seed: coherent greenhouse / invoice / cash / tax data.
# Same calendar and money rules as business-rules.ts, so seeded rows look like rows the rules would have written.
import json, sys, base64, hashlib, datetime as dt, math, urllib.parse
d=sys.argv[1].rstrip('/')+'/'
app=d.rsplit('/industry/',1)[0]+'/industry/'
def money(x): return math.floor(x*100+0.5)/100
def nbd(x):
    w=x.weekday()  # Mon=0..Sun=6
    return x+dt.timedelta(days=2) if w==5 else x+dt.timedelta(days=1) if w==6 else x
def month_end(y,m): return (dt.date(y+(m//12),(m%12)+1,1)-dt.timedelta(days=1))
def last_bd(y,m):
    x=month_end(y,m)
    while x.weekday()>=5: x-=dt.timedelta(days=1)
    return x
def due(rule,issued):
    y,m,dd=issued.year,issued.month,issued.day
    if rule=='quinzenal': x=dt.date(y,m,15) if dd<15 else month_end(y,m)
    elif rule=='quarenta_cinco_dias':
        b=issued+dt.timedelta(days=45)
        x=dt.date(b.year,b.month,10) if b.day<=10 else dt.date(b.year,b.month,25) if b.day<=25 else (dt.date(b.year+(b.month//12),(b.month%12)+1,10))
    elif rule=='dia_10_seguinte': x=dt.date(y+(m//12),(m%12)+1,10)
    else: x=issued
    return nbd(x)
def early(net,due_,paid):
    days=(due_-paid).days
    return money(net*0.02*days/30) if days>0 else 0
D=lambda s: dt.date.fromisoformat(s)
def upd(name, rows):
    j=json.load(open(d+name+'.json',encoding='utf-8'))
    assert len(rows)==len(j['records']), (name,len(rows),len(j['records']))
    for rec,new in zip(j['records'],rows):
        for k in new.pop('_drop',[]): rec.pop(k,None)
        rec.update(new)
    json.dump(j,open(d+name+'.json','w',encoding='utf-8'),ensure_ascii=False,indent=1); return len(j['records'])
def data_url(name,mime,text):
    b=text.encode('utf-8'); return f"data:{mime};name={urllib.parse.quote(name)};sha256={hashlib.sha256(b).hexdigest()};base64,{base64.b64encode(b).decode()}"
blank=[]  # (entity, index, key) — optional relations the plan filled positionally and this record must not carry
# ---- produção
upd('Estufa',[
 dict(nome='Estufa 1 — Norte',area=1200,situacao='ativa',observacoes='Tomate italiano em ciclo; irrigação por gotejamento revisada em julho.'),
 dict(nome='Estufa 2 — Sul',area=900,situacao='ativa',observacoes='Tomate grape; tela antiafídeo trocada em 2026.'),
 dict(nome='Estufa 3 — Leste',area=1500,situacao='ativa',observacoes='Ciclo de caqui encerrado; solarização do substrato em andamento.'),
 dict(nome='Estufa 4 — Oeste',area=800,situacao='inativa',observacoes='Parada para troca do plástico da cobertura.'),
 dict(nome='Estufa 5 — Berçário',area=400,situacao='ativa',observacoes='Produção de mudas para as estufas 1 e 2.'),
 dict(nome='Estufa 6 — Anexo',area=600,situacao='inativa',observacoes='Sem plantio previsto até a reforma da estrutura.')])
upd('Plantio',[
 dict(cultura='Tomate Italiano — ciclo 2026/2',estufa='Estufa 1 — Norte',situacao='em_andamento',dataPlantio='2026-06-15',plantas=3200,observacoes='Enxertado sobre porta-enxerto Guardião; colheita desde agosto.'),
 dict(cultura='Tomate Grape Sweet — ciclo 2026/2',estufa='Estufa 2 — Sul',situacao='em_andamento',dataPlantio='2026-07-02',plantas=2400,observacoes='Condução em haste dupla.'),
 dict(cultura='Tomate Caqui — ciclo 2026/1',estufa='Estufa 3 — Leste',situacao='encerrado',dataPlantio='2026-03-10',plantas=3600,observacoes='Encerrado em 20/08 após a última colheita.'),
 dict(cultura='Tomate Cereja — ciclo 2026/1',estufa='Estufa 4 — Oeste',situacao='encerrado',dataPlantio='2026-02-01',plantas=1800,observacoes='Encerrado antes da parada da estufa.')])
upd('AplicacaoCalda',[
 dict(numero='CALDA-2026-0001',produto='Mancozebe 800 WP',plantio='Tomate Italiano — ciclo 2026/2',data='2026-08-04',composicao='Mancozebe 800 WP 200 g/100 L + Cálcio + Boro foliar 300 mL/100 L + espalhante adesivo 30 mL/100 L.',volumeLitros=600),
 dict(numero='CALDA-2026-0002',produto='Abamectina 18 EC',plantio='Tomate Grape Sweet — ciclo 2026/2',data='2026-08-06',composicao='Abamectina 18 EC 75 mL/100 L (mosca-branca) + espalhante adesivo 30 mL/100 L.',volumeLitros=400),
 dict(numero='CALDA-2026-0003',produto='Nitrato de potássio',plantio='Tomate Caqui — ciclo 2026/1',data='2026-08-11',composicao='Nitrato de potássio 500 g/100 L — adubação foliar de final de ciclo.',volumeLitros=500),
 dict(numero='CALDA-2026-0004',produto='Cálcio + Boro foliar',plantio='Tomate Cereja — ciclo 2026/1',data='2026-07-28',composicao='Cálcio + Boro foliar 300 mL/100 L, última aplicação do ciclo.',volumeLitros=300),
 dict(numero='CALDA-2026-0005',produto='Mancozebe 800 WP',plantio='Tomate Italiano — ciclo 2026/2',data='2026-08-18',composicao='Mancozebe 800 WP 200 g/100 L (requeima) + Cálcio + Boro foliar 300 mL/100 L.',volumeLitros=600),
 dict(numero='CALDA-2026-0006',produto='Abamectina 18 EC',plantio='Tomate Grape Sweet — ciclo 2026/2',data='2026-08-25',composicao='Abamectina 18 EC 75 mL/100 L + Nitrato de potássio 400 g/100 L.',volumeLitros=450)])
upd('Colheita',[
 dict(numero='COL-2026-0001',plantio='Tomate Italiano — ciclo 2026/2',data='2026-08-17',tipo='colheita',quantidadeCaixas=400,pesoBruto=8800,pesoCaixa=800,observacoes='Caixas de 20 kg líquidos; NF 001245 para a Camarões.'),
 dict(numero='COL-2026-0002',plantio='Tomate Grape Sweet — ciclo 2026/2',data='2026-08-19',tipo='colheita',quantidadeCaixas=600,pesoBruto=13200,pesoCaixa=1200,observacoes='Primeira colheita do ciclo; NF 000318 para o Nordestão.'),
 dict(numero='COL-2026-0003',plantio='Tomate Caqui — ciclo 2026/1',data='2026-08-20',tipo='colheita',quantidadeCaixas=250,pesoBruto=5500,pesoCaixa=500,observacoes='Última colheita do ciclo; NF 001251 para MJ de Gois.'),
 dict(numero='COL-2026-0004',plantio='Tomate Cereja — ciclo 2026/1',data='2026-08-21',tipo='descarte',quantidadeCaixas=0,pesoBruto=0,pesoCaixa=0,observacoes='Registro em zero: nada aproveitável após a parada da estufa.'),
 dict(numero='COL-2026-0005',plantio='Tomate Italiano — ciclo 2026/2',data='2026-08-31',tipo='colheita',quantidadeCaixas=450,pesoBruto=9900,pesoCaixa=900,observacoes='Segunda colheita; parte enviada ao Nordestão Ponta Negra.'),
 dict(numero='COL-2026-0006',plantio='Tomate Grape Sweet — ciclo 2026/2',data='2026-09-02',tipo='descarte',quantidadeCaixas=18,pesoBruto=396,pesoCaixa=36,observacoes='Frutos com rachadura após chuva; descartados.')])
# estoqueAtual = soma dos movimentos (mesma regra do servidor); estoqueBaixo = atual <= mínimo
prods=[('Mancozebe 800 WP','defensivo','kg',20,'Distribuidora Aurora'),('Abamectina 18 EC','defensivo','L',10,'Comercial Ipê'),
 ('Cálcio + Boro foliar','fertilizante_foliar','L',30,'Suprimentos Vale Verde'),('Nitrato de potássio','fertilizante_foliar','kg',50,'Atacado Bandeirantes'),
 ('Espalhante adesivo','outro','L',5,'Distribuidora Aurora'),('Fita de amarrio','outro','un',100,'Comercial Ipê')]
movs=[('MOV-2026-0001','Mancozebe 800 WP','entrada',60,'2026-08-01','Tomate Italiano — ciclo 2026/2','Compra NC-2026-041 (Distribuidora Aurora).'),
 ('MOV-2026-0002','Mancozebe 800 WP','saida',12,'2026-08-04','Tomate Italiano — ciclo 2026/2','Calda CALDA-2026-0001.'),
 ('MOV-2026-0003','Abamectina 18 EC','entrada',20,'2026-08-01','Tomate Grape Sweet — ciclo 2026/2','Compra NC-2026-042 (Comercial Ipê).'),
 ('MOV-2026-0004','Abamectina 18 EC','saida',4,'2026-08-06','Tomate Grape Sweet — ciclo 2026/2','Calda CALDA-2026-0002.'),
 ('MOV-2026-0005','Cálcio + Boro foliar','entrada',100,'2026-08-03','Tomate Italiano — ciclo 2026/2','Compra NC-2026-043 (Suprimentos Vale Verde).'),
 ('MOV-2026-0006','Nitrato de potássio','entrada',200,'2026-08-10','Tomate Caqui — ciclo 2026/1','Compra NC-2026-045 (Atacado Bandeirantes).')]
stock={p[0]:0 for p in prods}
for _,p,t,q,*_r in movs: stock[p]+= q if t=='entrada' else -q
upd('Produto',[dict(nome=n,tipo=t,unidade=u,estoqueMinimo=mn,fornecedor=f,estoqueAtual=stock[n],estoqueBaixo=stock[n]<=mn) for n,t,u,mn,f in prods])
upd('MovimentoEstoque',[dict(numero=n,produto=p,tipo=t,quantidade=q,data=dd,plantio=pl,observacoes=o) for n,p,t,q,dd,pl,o in movs])
for i,(n,p,t,q,dd,pl,o) in enumerate(movs):
    if t=='entrada': blank.append(('MovimentoEstoque',i,'plantio'))
# ---- cadastros
clientes=[('Camarões Hortifruti','12.345.678/0001-90','quinzenal',0,'Sr. Edson — compras'),('Nordestão Supermercados','23.456.789/0001-01','quarenta_cinco_dias',5,'Central de compras — hortifrúti'),
 ('MJ de Gois Distribuidora','34.567.890/0001-12','dia_10_seguinte',0,'Marcos José de Gois'),('Ceasa Campinas Box 12','45.678.901/0001-23','a_vista',0,'Dona Lúcia'),
 ('Hortifruti Natural','56.789.012/0001-34','quinzenal',2,'Setor de FLV'),('Verdemar Supermercados','67.890.123/0001-45','quarenta_cinco_dias',3,'Compras — perecíveis'),
 ('Supermercados BH','78.901.234/0001-56','dia_10_seguinte',0,'Comprador de hortifrúti'),('Sacolão do Zé','89.012.345/0001-67','a_vista',0,'José Carlos'),
 ('Atacadão Frutas','90.123.456/0001-78','quinzenal',0,'Mesa de compras'),('Rede Mais Você','01.234.567/0001-89','quarenta_cinco_dias',4,'Categoria FLV'),
 ('Empório Vila Verde','11.222.333/0001-44','a_vista',0,'Renata (proprietária)'),('Central de Abastecimento Rio','22.333.444/0001-55','dia_10_seguinte',2,'Box 41 — pavilhão 30')]
upd('Cliente',[dict(nome=n,cnpj=c,regraPagamento=r,descontoPadrao=p,contato=ct) for n,c,r,p,ct in clientes])
rule={n:r for n,_,r,_,_ in clientes}
lojas=[('Nordestão Ponta Negra','Nordestão Supermercados',5,'Natal'),('Nordestão Zona Sul','Nordestão Supermercados',15,'Parnamirim'),('Nordestão Centro','Nordestão Supermercados',5,'Mossoró'),
 ('Camarões Matriz','Camarões Hortifruti',0,'Recife'),('Verdemar Savassi','Verdemar Supermercados',3,'Belo Horizonte'),('Hortifruti Natural Barra','Hortifruti Natural',2,'Rio de Janeiro')]
upd('Loja',[dict(nome=n,cliente=c,desconto=p,cidade=ci) for n,c,p,ci in lojas])
lojadesc={n:p for n,_,p,_ in lojas}
# ---- pedidos, notas, itens
pedidos=[('PED-2026-0001','Camarões Hortifruti','Camarões Matriz','Tomate Italiano cx 20 kg',400,'2026-08-12'),
 ('PED-2026-0002','Nordestão Supermercados','Nordestão Zona Sul','Tomate Grape Sweet cx 20 kg',800,'2026-08-14'),
 ('PED-2026-0003','MJ de Gois Distribuidora',None,'Tomate Caqui cx 22 kg',250,'2026-08-15'),
 ('PED-2026-0004','Nordestão Supermercados','Nordestão Ponta Negra','Tomate Italiano cx 20 kg',450,'2026-07-10'),
 ('PED-2026-0005','Hortifruti Natural','Hortifruti Natural Barra','Tomate Italiano cx 20 kg',200,'2026-08-01'),
 ('PED-2026-0006','Verdemar Supermercados','Verdemar Savassi','Tomate Grape Sweet cx 20 kg',300,'2026-08-28'),
 ('PED-2026-0007','Nordestão Supermercados','Nordestão Centro','Tomate Italiano cx 20 kg',500,'2026-09-01'),
 ('PED-2026-0008','Ceasa Campinas Box 12',None,'Tomate Italiano cx 20 kg',120,'2026-09-02'),
 ('PED-2026-0009','Supermercados BH',None,'Tomate Grape Sweet cx 20 kg',350,'2026-09-03'),
 ('PED-2026-0010','Atacadão Frutas',None,'Tomate Italiano cx 20 kg',600,'2026-09-03'),
 ('PED-2026-0011','Rede Mais Você',None,'Tomate Grape Sweet cx 20 kg',280,'2026-09-04'),
 ('PED-2026-0012','Central de Abastecimento Rio',None,'Tomate Caqui cx 22 kg',160,'2026-09-04')]
rows=[]
for i,(n,c,l,pr,q,dd) in enumerate(pedidos):
    r=dict(numero=n,cliente=c,produto=pr,quantidade=q,dataPedido=dd,observacoes='Entrega combinada para a semana seguinte ao pedido.' if q<=300 else 'Entrega fracionada em duas remessas.')
    if l: r['loja']=l
    else: blank.append(('Pedido',i,'loja'))
    rows.append(r)
upd('Pedido',rows)
# (numero, chave, empresa, cliente, loja, pedido, emissão, bruto, situação, pago em)
notas=[('001245','35260812345678000190550010000012451000012450','EXN','Camarões Hortifruti','Camarões Matriz','PED-2026-0001','2026-08-18',8400,'paga','2026-08-25'),
 ('000318','35260898765432000101550010000003181000003180','AS','Nordestão Supermercados','Nordestão Zona Sul','PED-2026-0002','2026-08-20',12000,'aberta',None),
 ('001251','35260812345678000190550010000012511000012510','EXN','MJ de Gois Distribuidora',None,'PED-2026-0003','2026-08-27',5250,'aberta',None),
 ('000297','35260798765432000101550010000002971000002970','AS','Nordestão Supermercados','Nordestão Ponta Negra','PED-2026-0004','2026-07-15',9000,'paga','2026-09-01'),
 ('001230','35260812345678000190550010000012301000012300','EXN','Hortifruti Natural','Hortifruti Natural Barra','PED-2026-0005','2026-08-05',4200,'cancelada',None),
 ('000331','35260998765432000101550010000003311000003310','AS','Verdemar Supermercados','Verdemar Savassi','PED-2026-0006','2026-09-02',6000,'aberta',None)]
rows=[]; nota_info={}
for i,(n,ch,emp,c,l,ped,em,bruto,sit,pago) in enumerate(notas):
    pct=lojadesc[l] if l else 0
    liq=money(bruto*(1-pct/100)); venc=due(rule[c],D(em))
    r=dict(numero=n,chaveAcesso=ch,empresa=emp,cliente=c,pedido=ped,dataEmissao=em,dataVencimento=venc.isoformat(),valorBruto=bruto,descontoPercentual=pct,valorLiquido=liq,situacao=sit,_drop=['dataPagamento','arquivoXml'])
    if l: r['loja']=l
    else: blank.append(('NotaVenda',i,'loja'))
    if sit=='paga':
        disc=early(liq,venc,D(pago)); r.update(dataPagamento=pago,descontoAntecipacao=disc); r['_drop']=['arquivoXml']
        r['observacoes']=f'Paga em {D(pago).strftime("%d/%m")}, {(venc-D(pago)).days} dias antes do vencimento — desconto por antecipação de R$ {disc:.2f}.'
    elif sit=='cancelada': r.update(descontoAntecipacao=0,observacoes='NF-e cancelada (emitida em duplicidade); mantida na lista, fora dos totais.')
    else: r.update(descontoAntecipacao=0,observacoes=f'Vencimento pela regra do cliente ({rule[c]}), ajustado para dia útil.')
    nota_info[n]=dict(liq=liq,venc=venc,pago=pago,emp=emp,em=em,sit=sit,disc=r.get('descontoAntecipacao',0))
    rows.append(r)
upd('NotaVenda',rows)
itens=[('Tomate Italiano cx 20 kg','001245','PED-2026-0001',400,21),('Tomate Grape Sweet cx 20 kg','000318','PED-2026-0002',600,20),('Tomate Caqui cx 22 kg','001251','PED-2026-0003',250,21),
 ('Tomate Italiano cx 20 kg','000297','PED-2026-0004',450,20),('Tomate Grape Sweet cx 20 kg','000331','PED-2026-0006',100,20),('Tomate Grape Sweet cx 20 kg','000331','PED-2026-0006',200,20)]
upd('ItemNotaVenda',[dict(descricao=f'{dsc} — NF {n}'+(' (2ª linha)' if i==5 else ''),nota=n,pedido=p,quantidade=q,valorUnitario=v) for i,(dsc,n,p,q,v) in enumerate(itens)])
# ---- compras
nc=[('NC-2026-041','Distribuidora Aurora','EXN','2026-08-01',3600,2,'aberta'),('NC-2026-042','Comercial Ipê','AS','2026-08-01',2900,1,'paga'),
 ('NC-2026-043','Suprimentos Vale Verde','EXN','2026-08-03',1850,1,'aberta'),('NC-2026-044','Atacado Bandeirantes','AS','2026-07-20',4200,1,'cancelada'),
 ('NC-2026-045','Atacado Bandeirantes','EXN','2026-08-10',5400,2,'cancelada'),('NC-2026-046','Comercial Ipê','AS','2026-07-05',1200,1,'cancelada')]
upd('NotaCompra',[dict(numero=n,fornecedor=f,empresa=e,dataEmissao=dd,valorTotal=v,numeroParcelas=p,situacao=s,_drop=['arquivoXml']) for n,f,e,dd,v,p,s in nc])
parc=[('NC-2026-041 1/2','NC-2026-041',1,'2026-08-31',1800,'paga','2026-08-28'),('NC-2026-041 2/2','NC-2026-041',2,'2026-09-30',1800,'aberta',None),
 ('NC-2026-042 1/1','NC-2026-042',1,'2026-08-31',2900,'paga','2026-08-31'),('NC-2026-043 1/1','NC-2026-043',1,'2026-09-02',1850,'aberta',None)]
rows=[]
for n,nt,k,venc,v,s,pago in parc:
    r=dict(numero=n,nota=nt,parcela=k,dataVencimento=venc,valor=v,situacao=s,valorPago=v if s=='paga' else 0,_drop=[] if s=='paga' else ['dataPagamento'])
    if pago: r['dataPagamento']=pago
    rows.append(r)
upd('ParcelaCompra',rows)
# ---- caixa
csv1='data;descricao;valor\n2026-08-28;TED DISTRIBUIDORA AURORA NC-2026-041 1/2;-1800,00\n2026-08-29;TARIFA PACOTE SERVICOS;-89,90\n'
csv2='data;descricao;valor\n2026-07-31;PIX RECEBIDO CEASA CAMPINAS;2520,00\n'
imports=[('Extrato Banco do Brasil — agosto/2026','EXN','banco',csv1,2,'Duas linhas novas; as demais já constavam no caixa.'),
 ('Extrato Banco do Brasil — julho/2026','EXN','banco',csv2,0,'Lançamentos já registrados manualmente; nada novo importado.'),
 ('Extrato Sicredi AS — agosto/2026','AS','banco','data;descricao;valor\n2026-08-31;TED COMERCIAL IPE NC-2026-042;-2900,00\n',0,'Já conciliado com a parcela NC-2026-042 1/1.'),
 ('Livro caixa EXN — agosto/2026','EXN','caixa','data;descricao;valor\n2026-08-25;DEPOSITO CAMAROES NF 001245;8366,40\n',0,'Recebimento já lançado pela nota 001245.'),
 ('Extrato Sicredi AS — julho/2026','AS','banco','data;descricao;valor\n2026-07-31;SALDO INICIAL;0,00\n',0,'Arquivo sem lançamentos válidos (saldo inicial zero).'),
 ('Livro caixa AS — setembro/2026','AS','caixa','data;descricao;valor\n2026-09-01;DEPOSITO NORDESTAO NF 000297;8498,70\n',0,'Recebimento já lançado pela nota 000297.')]
upd('ImportacaoExtrato',[dict(descricao=n,empresa=e,conta=c,arquivo=data_url(n+'.csv','text/csv',t),linhasImportadas=k,observacoes=o) for n,e,c,t,k,o in imports])
n1=nota_info['001245']; n4=nota_info['000297']
caixa=[dict(descricao='Recebimento NF-e 001245',empresa='EXN',conta='banco',tipo='entrada',data='2026-08-25',valor=money(n1['liq']-n1['disc']),origem='nota_venda',documento='001245',notaVenda='001245'),
 dict(descricao='Recebimento NF-e 000297',empresa='AS',conta='banco',tipo='entrada',data='2026-09-01',valor=money(n4['liq']-n4['disc']),origem='nota_venda',documento='000297',notaVenda='000297'),
 dict(descricao='Pagamento NC-2026-042 1/1 — Comercial Ipê',empresa='AS',conta='banco',tipo='saida',data='2026-08-31',valor=2900,origem='parcela_compra',documento='NC-2026-042 1/1',parcela='NC-2026-042 1/1'),
 dict(descricao='TED DISTRIBUIDORA AURORA NC-2026-041 1/2',empresa='EXN',conta='banco',tipo='saida',data='2026-08-28',valor=1800,origem='importacao',documento='',importacao='Extrato Banco do Brasil — agosto/2026',parcela='NC-2026-041 1/2'),
 dict(descricao='TARIFA PACOTE SERVICOS',empresa='EXN',conta='banco',tipo='saida',data='2026-08-29',valor=89.9,origem='importacao',documento='',importacao='Extrato Banco do Brasil — agosto/2026'),
 dict(descricao='Aporte inicial do sócio',empresa='EXN',conta='caixa',tipo='entrada',data='2026-08-01',valor=5000,origem='manual',documento='Recibo 01/2026')]
for i,r in enumerate(caixa):
    for k in ('notaVenda','parcela','importacao'):
        if k not in r: blank.append(('LancamentoCaixa',i,k))
upd('LancamentoCaixa',caixa)
# ---- importações de NF-e (o XML que gerou cada nota seeded)
def nfe_xml(numero,chave,emit,dest,em,total,itens):
    det=''.join(f'<det nItem="{i+1}"><prod><xProd>{d}</xProd><qCom>{q}</qCom><vUnCom>{v:.2f}</vUnCom><xPed>{ped}</xPed></prod></det>' for i,(d,q,v,ped) in enumerate(itens))
    return f'<?xml version="1.0" encoding="UTF-8"?><nfeProc versao="4.00"><NFe><infNFe Id="NFe{chave}"><ide><nNF>{numero}</nNF><dhEmi>{em}T09:00:00-03:00</dhEmi></ide><emit><xNome>{emit}</xNome></emit><dest><xNome>{dest}</xNome></dest>{det}<total><ICMSTot><vNF>{total:.2f}</vNF></ICMSTot></total></infNFe></NFe><protNFe><infProt><chNFe>{chave}</chNFe></infProt></protNFe></nfeProc>'
imps=[('NF-e 001245 — Camarões (agosto)',notas[0],'venda','EXN','NF-e 001245 — Camarões Hortifruti'),('NF-e 000318 — Nordestão Zona Sul',notas[1],'venda','AS','NF-e 000318 — Nordestão Supermercados'),
 ('NF-e 001251 — MJ de Gois',notas[2],'venda','EXN','NF-e 001251 — MJ de Gois Distribuidora'),('NF-e 000297 — Nordestão Ponta Negra (julho)',notas[3],'venda','AS','NF-e 000297 — Nordestão Supermercados'),
 ('NF-e 001230 — Hortifruti Natural (cancelada)',notas[4],'venda','EXN','NF-e 001230 — Hortifruti Natural'),('NF-e 000331 — Verdemar Savassi',notas[5],'venda','AS','NF-e 000331 — Verdemar Supermercados')]
rows=[]
for desc,nt,tipo,emp,gerada in imps:
    n,ch,e2,c,l,ped,em,bruto,sit,pago=nt; it=[x for x in itens if x[1]==n]
    xml=nfe_xml(n,ch,'EXN HORTALICAS LTDA' if emp=='EXN' else 'AS AGRO LTDA',c,em,bruto,[(d,q,v,p) for d,_,p,q,v in it])
    rows.append(dict(descricao=desc,arquivo=data_url(f'nfe-{n}.xml','text/xml',xml),tipo=tipo,empresa=emp,notaGerada=gerada,observacoes='Importada pelo lote de XML; a nota e os itens foram gerados a partir do arquivo.',_drop=['parcelas']))
upd('ImportacaoNfe',rows)
# ---- impostos: receita = notas não canceladas por empresa/competência (mesma regra do servidor); meses antigos são histórico já pago
R=dict(pis=0.0065,cofins=0.03,irpj=0.012,csll=0.0108,simples=0.04)
def tax(emp,comp,receita,situacao):
    y,m=map(int,comp.split('-')); simples=emp=='EXN'
    nxt=dt.date(y+(m//12),(m%12)+1,1)
    venc=nbd(dt.date(nxt.year,nxt.month,20 if simples else 25))
    q_end=((m-1)//3)*3+3; after=dt.date(y+(q_end//12),(q_end%12)+1,1)
    r=dict(referencia=f'{emp} {comp}',empresa=emp,regime='simples_nacional' if simples else 'lucro_presumido',competencia=comp,receita=receita,
      das=money(receita*R['simples']) if simples else 0,pis=0 if simples else money(receita*R['pis']),cofins=0 if simples else money(receita*R['cofins']),
      irpj=0 if simples else money(receita*R['irpj']),csll=0 if simples else money(receita*R['csll']),vencimento=venc.isoformat(),situacao=situacao,_drop=[])
    if simples: r['_drop']=['vencimentoTrimestral']
    else: r['vencimentoTrimestral']=last_bd(after.year,after.month).isoformat()
    return r
def receita(emp,comp): return money(sum(v['liq'] for v in nota_info.values() if v['emp']==emp and v['sit']!='cancelada' and v['em'].startswith(comp)))
upd('ImpostoMensal',[tax('EXN','2026-06',11200,'pago'),tax('EXN','2026-07',9800,'pago'),tax('EXN','2026-08',receita('EXN','2026-08'),'apurado'),
 tax('AS','2026-07',receita('AS','2026-07'),'apurado'),tax('AS','2026-08',receita('AS','2026-08'),'apurado'),tax('AS','2026-09',receita('AS','2026-09'),'apurado')])
# ---- optional relations the plan filled positionally: remove them from both plan files so the merge does not carry them over
for path in ((app+'fixture-plan.json',) if '--patch-plan' in sys.argv else ()):
    j=json.load(open(path,encoding='utf-8')); ents=j.get('entities') or j['fixtures']['entities']
    for ent,i,k in blank:
        e=next(x for x in ents if x['entity']==ent); e['records'][i].pop(k,None)
    json.dump(j,open(path,'w',encoding='utf-8'),ensure_ascii=False,indent=1)
print('shards edited; blanked',len(blank),'optional relations; notas',{k:(v['liq'],v['venc'].isoformat(),v['disc']) for k,v in nota_info.items()})
