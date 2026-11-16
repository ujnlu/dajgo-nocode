import fs from 'node:fs';
const PLAN='/home/ubuntu/lhs/dajago/justice-apps/rental-r2/app/generated-app/industry/planning-response.json';
const P=id=>`https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=800&q=60`;

const clientes=[
 ['Buffet Estrela Ltda.','Pessoa jurídica','12.345.678/0001-90','(11) 3255-7001','contato@buffetestrela.example','Rua das Acácias, 480 — Vila Mariana','São Paulo','2021-04-12','Cliente recorrente: fecha pacote fechado de mesas e cadeiras.','Ativo'],
 ['Mariana Prado','Pessoa física','321.654.987-11','(11) 98877-7002','mariana.prado@exemplo.example','Rua Aurora, 122 — Perdizes','São Paulo','2024-02-08','Casamento no sítio; pediu tenda em caso de chuva.','Ativo'],
 ['Prefeitura de Itapeva','Órgão público','45.678.901/0001-23','(15) 3521-7003','licitacao@itapeva.example','Praça Central, s/n — Centro','Itapeva','2022-09-30','Compras por empenho; nota fiscal com 30 dias.','Ativo'],
 ['Condomínio Jardim das Flores','Pessoa jurídica','98.765.432/0001-10','(11) 4004-7004','sindico@jardimdasflores.example','Av. das Nações, 900 — Alphaville','Barueri','2023-06-21','Confraternizações trimestrais no salão de festas.','Ativo'],
 ['Rafael Nogueira','Pessoa física','654.321.789-22','(19) 99123-7005','rafael.nogueira@exemplo.example','Rua dos Ipês, 57 — Cambuí','Campinas','2025-01-17','Formatura da turma de engenharia.','Ativo'],
 ['Igreja Nova Aliança','Pessoa jurídica','23.456.789/0001-45','(11) 2244-7006','secretaria@novaalianca.example','Rua Sete de Setembro, 310 — Santana','São Paulo','2020-11-03','Eventos aos domingos; montagem na véspera.','Ativo'],
 ['Camila Ferraz','Pessoa física','789.123.456-33','(13) 98110-7007','camila.ferraz@exemplo.example','Av. Beira Mar, 45 — Gonzaga','Santos','2024-08-14','Aniversário de 15 anos na orla.','Ativo'],
 ['Grupo Vértice Eventos','Pessoa jurídica','34.567.890/0001-56','(11) 3999-7008','operacoes@vertice.example','Rua Funchal, 200 — Vila Olímpia','São Paulo','2019-05-27','Parceiro: repassa eventos corporativos.','Ativo'],
 ['Escola Semear','Pessoa jurídica','56.789.012/0001-67','(11) 5566-7009','administrativo@semear.example','Rua Vergueiro, 1500 — Paraíso','São Paulo','2023-03-09','Festa junina e formatura do fundamental.','Ativo'],
 ['Tiago Menezes','Pessoa física','147.258.369-44','(11) 97654-7010','tiago.menezes@exemplo.example','Rua Cardeal Arcoverde, 88 — Pinheiros','São Paulo','2022-12-19','Não fecha desde 2024; manter cadastro para histórico.','Inativo'],
].map(([nome,tipo,documento,telefone,email,endereco,cidade,cadastradoEm,observacoes,status])=>({nome,tipo,documento,telefone,email,endereco,cidade,cadastradoEm,observacoes,status}));

const produtos=[
 ['Mesa redonda 1,50 m','Mesas','Mesa redonda de 1,50 m de diâmetro, tampo em MDF e pé dobrável em aço. Acomoda dez lugares.',320,80,'Galpão A — Corredor 1','Disponível','Normal','1519167758481-83f550bb49b3'],
 ['Mesa retangular 1,80 m','Mesas','Mesa retangular de 1,80 m por 0,75 m, tampo laminado, pés dobráveis. Ideal para buffet e mesa de doces.',180,60,'Galpão A — Corredor 2','Disponível','Normal','1464366400600-7168b8af9bc3'],
 ['Cadeira Tiffany transparente','Cadeiras','Cadeira Tiffany em policarbonato transparente com assento estofado branco. Uso interno.',900,300,'Galpão B — Corredor 1','Disponível','Normal','1478147427282-58a87a120781'],
 ['Cadeira plástica branca empilhável','Cadeiras','Cadeira plástica monobloco branca, empilhável, capacidade de 120 kg. Uso interno e externo.',1400,400,'Galpão B — Corredor 3','Disponível','Normal','1533090161767-e6ffed986c88'],
 ['Toalha de mesa redonda cetim','Toalhas e capas','Toalha redonda de cetim com caimento até o chão, disponível em branco, marfim e preto.',260,120,'Galpão C — Prateleira 4','Disponível','Normal','1530103862676-de8c9debad1d'],
 ['Capa de cadeira com laço','Toalhas e capas','Capa elástica para cadeira plástica com laço de organza. Lavagem terceirizada entre eventos.',150,200,'Galpão C — Prateleira 6','Disponível','Baixo','1555244162-803834f70033'],
 ['Tenda piramidal 5x5 m','Tendas e coberturas','Tenda piramidal de 5 m por 5 m, lona antichama, estrutura em alumínio. Exige equipe de montagem.',12,6,'Pátio externo','Disponível','Normal','1414235077428-338989a2e8c0'],
 ['Praticável 2x1 m','Tendas e coberturas','Praticável modular de 2 m por 1 m com regulagem de altura. Usado em palco e pista.',24,12,'Galpão A — Fundo','Em manutenção','Baixo','1511795409834-ef04bbd61622'],
 ['Refletor LED 100 W','Iluminação','Refletor LED de 100 W com tripé, luz branca fria. Cabo de 10 m incluso.',40,20,'Galpão D — Armário 2','Disponível','Normal','1517457373958-b7bdd4587205'],
 ['Rechaud de inox 4 L','Utensílios','Rechaud retangular de inox com cuba de 4 litros e tampa articulada. Acompanha lamparina.',0,15,'Galpão D — Armário 5','Disponível','Esgotado','1556910103-1c02745aae4d'],
 ['Jogo de talheres inox','Utensílios','Jogo com garfo, faca e colher em inox escovado, embalado a cada cem peças.',2200,500,'Galpão D — Armário 6','Disponível','Normal','1567696911980-2eed69a46042'],
 ['Mesa bistrô alta','Mesas','Mesa bistrô alta de 1,10 m com base em ferro e tampo redondo de 0,70 m. Para coquetel em pé.',60,30,'Galpão A — Corredor 3','Inativo','Normal','1595246140625-573b715d11dc'],
].map(([nome,categoria,descricao,quantidadeEstoque,quantidadeMinima,localizacao,status,nivelEstoque,pid])=>{
  const r={nome,categoria,descricao,quantidadeEstoque,quantidadeMinima,localizacao,status,nivelEstoque};
  if(pid) r.foto=P(pid); return r;});

const eventos=[
 ['Casamento Mariana e Léo','Mariana Prado','2026-10-17T16:00:00.000Z','Sítio Recanto Verde, Estrada do Sabiá km 4','Cotia','Casamento',180,'Montagem na véspera às 8h; tenda obrigatória.','Confirmado'],
 ['Confraternização Jardim das Flores','Condomínio Jardim das Flores','2026-09-20T19:00:00.000Z','Av. das Nações, 900 — salão de festas','Barueri','Corporativo',90,'Elevador de serviço liberado até 22h.','Confirmado'],
 ['Formatura Engenharia Unicamp','Rafael Nogueira','2026-11-28T20:00:00.000Z','Espaço Cerimonial Aurora, Av. Brasil 1200','Campinas','Formatura',250,'Praticável para o palco; refletores no fundo.','Agendado'],
 ['Festa junina Escola Semear','Escola Semear','2026-09-12T15:00:00.000Z','Rua Vergueiro, 1500 — quadra coberta','São Paulo','Outro',300,'Mesas retangulares para as barracas.','Em montagem'],
 ['Aniversário de 15 anos da Camila','Camila Ferraz','2026-10-03T21:00:00.000Z','Clube Marítimo, Av. Beira Mar 800','Santos','Aniversário',140,'Cadeiras Tiffany e toalhas de cetim marfim.','Agendado'],
 ['Almoço de Natal Buffet Estrela','Buffet Estrela Ltda.','2026-12-19T12:00:00.000Z','Rua das Acácias, 480 — salão principal','São Paulo','Corporativo',200,'Cliente retira parte do material.','Agendado'],
 ['Culto de aniversário Nova Aliança','Igreja Nova Aliança','2026-08-24T18:00:00.000Z','Rua Sete de Setembro, 310','São Paulo','Outro',260,'Evento concluído sem avarias.','Realizado'],
 ['Feira de negócios Vértice','Grupo Vértice Eventos','2026-08-08T09:00:00.000Z','Pavilhão Expo, Rod. dos Bandeirantes km 32','Jundiaí','Feira',400,'Mesas bistrô nos estandes.','Realizado'],
 ['Sessão solene Prefeitura de Itapeva','Prefeitura de Itapeva','2026-09-05T10:00:00.000Z','Praça Central, s/n — plenário','Itapeva','Corporativo',120,'Empenho emitido; nota em 30 dias.','Realizado'],
 ['Aniversário infantil cancelado','Tiago Menezes','2026-07-26T14:00:00.000Z','Rua Cardeal Arcoverde, 88','São Paulo','Aniversário',60,'Cliente cancelou por chuva; sem cobrança.','Cancelado'],
].map(([titulo,cliente,dataEvento,endereco,cidade,tipoEvento,convidados,observacoes,status])=>({titulo,cliente,dataEvento,endereco,cidade,tipoEvento,convidados,observacoes,status}));

const S=n=>`SOL-2026-${String(n).padStart(4,'0')}`;
const solicitacoes=[
 [1,'Patrícia Alencar','(11) 98123-4501','patricia.alencar@exemplo.example','Guarulhos','2026-11-14','Rua Tapajós, 210 — Vila Augusta','Casamento','120 cadeiras Tiffany, 12 mesas redondas e toalhas de cetim marfim.','Pendente',null,'Buffet Estrela Ltda.'],
 [2,'Eduardo Bastos','(11) 97654-4502','eduardo.bastos@exemplo.example','Osasco','2026-10-25','Av. dos Autonomistas, 3400 — salão','Corporativo','80 cadeiras plásticas, 10 mesas retangulares e 4 refletores.','Pendente',null,'Grupo Vértice Eventos'],
 [3,'Luciana Mota','(13) 99044-4503','luciana.mota@exemplo.example','Praia Grande','2026-12-06','Av. Presidente Kennedy, 5500','Aniversário','60 cadeiras Tiffany e 6 mesas redondas com toalha.','Em análise',null,'Camila Ferraz'],
 [4,'Associação Bairro Novo','(11) 2233-4504','contato@bairronovo.example','São Paulo','2026-09-27','Rua Cachoeira, 77 — quadra','Outro','200 cadeiras plásticas e 20 mesas retangulares para festa da comunidade.','Em análise',null,'Igreja Nova Aliança'],
 [5,'Fernanda Lisboa','(19) 98321-4505','fernanda.lisboa@exemplo.example','Campinas','2026-11-28','Av. Brasil, 1200 — Espaço Aurora','Formatura','250 cadeiras Tiffany, praticável para palco e iluminação.','Respondida','Orçamento ORC-2026-0003 enviado em 02/09 com validade de 15 dias.','Rafael Nogueira'],
 [6,'Marcos Vinícius Rocha','(11) 96543-4506','marcos.rocha@exemplo.example','Barueri','2026-09-20','Av. das Nações, 900','Corporativo','90 cadeiras plásticas e 9 mesas redondas com toalha branca.','Aprovada','Solicitação aprovada e convertida no orçamento ORC-2026-0002.','Condomínio Jardim das Flores'],
 [7,'Beatriz Camargo','(11) 95432-4507','beatriz.camargo@exemplo.example','São Paulo','2026-08-30','Rua Heitor Penteado, 900','Casamento','300 cadeiras Tiffany para o dia 30/08.','Recusada','Data já comprometida com outro evento; sem disponibilidade de cadeiras Tiffany.','Tiago Menezes'],
 [8,'Colégio Horizonte','(11) 3122-4508','eventos@horizonte.example','São Paulo','2026-10-10','Rua Turiassu, 300 — pátio','Outro','150 cadeiras plásticas e 15 mesas retangulares.','Pendente',null,'Escola Semear'],
 [9,'Renata Siqueira','(15) 99876-4509','renata.siqueira@exemplo.example','Sorocaba','2026-11-07','Rua XV de Novembro, 44','Aniversário','40 cadeiras Tiffany, 4 mesas bistrô e refletores.','Pendente',null,'Prefeitura de Itapeva'],
 [10,'Vale Verde Eventos','(11) 4004-4510','parceria@valeverde.example','Cotia','2026-10-17','Estrada do Sabiá, km 4','Casamento','Tenda 5x5, 180 cadeiras Tiffany e 18 mesas redondas.','Respondida','Enviamos o orçamento ORC-2026-0001 com frete incluso para Cotia.','Mariana Prado'],
].map(([n,nome,telefone,email,cidade,dataEvento,endereco,tipoEvento,produtosDesejados,status,resposta,cliente])=>{
  const r={protocolo:S(n),nome,telefone,email,cidade,dataEvento,endereco,tipoEvento,produtosDesejados,status};
  if(resposta) r.resposta=resposta; if(cliente) r.cliente=cliente; return r;});

const O=n=>`ORC-2026-${String(n).padStart(4,'0')}`;
const orcamentos=[
 [1,'Mariana Prado','Casamento Mariana e Léo',S(10),'2026-09-01','2026-09-16',1800,900,1240,'Frete para Cotia incluso. Montagem na véspera a partir das 8h. Validade de 15 dias.','Enviado'],
 [2,'Condomínio Jardim das Flores','Confraternização Jardim das Flores',S(6),'2026-08-26','2026-09-10',400,350,620,'Descarga pelo elevador de serviço. Retirada no dia seguinte até as 10h.','Aprovado'],
 [3,'Rafael Nogueira','Formatura Engenharia Unicamp',S(5),'2026-09-02','2026-09-17',2500,1200,1980,'Inclui praticável e iluminação. Pagamento em duas parcelas.','Enviado'],
 [4,'Escola Semear','Festa junina Escola Semear',null,'2026-08-20','2026-09-04',600,300,540,'Material entregue na quadra coberta. Devolução até 24h após o evento.','Aprovado'],
 [5,'Camila Ferraz','Aniversário de 15 anos da Camila',null,'2026-09-03','2026-09-18',0,480,760,'Cadeiras Tiffany e toalhas marfim. Taxa de lavagem inclusa.','Rascunho'],
 [6,'Buffet Estrela Ltda.','Almoço de Natal Buffet Estrela',null,'2026-09-04','2026-09-30',1200,0,1450,'Cliente retira parte do material no galpão. Sem frete.','Rascunho'],
 [7,'Igreja Nova Aliança','Culto de aniversário Nova Aliança',null,'2026-08-10','2026-08-24',300,280,510,'Evento concluído e faturado.','Aprovado'],
 [8,'Grupo Vértice Eventos','Feira de negócios Vértice',null,'2026-07-25','2026-08-08',900,1100,1320,'Estandes com mesa bistrô. Montagem por conta do parceiro.','Aprovado'],
 [9,'Tiago Menezes','Aniversário infantil cancelado',null,'2026-07-14','2026-07-26',0,220,310,'Evento cancelado pelo cliente antes da montagem.','Recusado'],
 [10,'Prefeitura de Itapeva','Sessão solene Prefeitura de Itapeva',null,'2026-08-18','2026-09-05',0,700,980,'Empenho 2026/4471. Nota fiscal com vencimento em 30 dias.','Aprovado'],
].map(([n,cliente,evento,solicitacao,emitidoEm,validade,desconto,frete,impostos,observacoes,status])=>{
  const r={numero:O(n),cliente,evento,emitidoEm,validade,desconto,frete,impostos,observacoes,status};
  if(solicitacao) r.solicitacao=solicitacao; return r;});

const itens=[];
const I=(orcamento,produto,descricao,quantidade,valorUnitario)=>itens.push({descricao,orcamento,produto,quantidade,valorUnitario});
I(O(1),'Cadeira Tiffany transparente','Cadeira Tiffany para a cerimônia e a recepção',180,14);
I(O(1),'Mesa redonda 1,50 m','Mesa redonda para dez lugares',18,45);
I(O(1),'Toalha de mesa redonda cetim','Toalha de cetim marfim com caimento até o chão',18,22);
I(O(1),'Tenda piramidal 5x5 m','Tenda piramidal para a área do buffet',2,850);
I(O(2),'Cadeira plástica branca empilhável','Cadeira plástica para o salão de festas',90,4);
I(O(2),'Mesa redonda 1,50 m','Mesa redonda para o salão',9,45);
I(O(3),'Cadeira Tiffany transparente','Cadeira Tiffany para a plateia',250,14);
I(O(3),'Praticável 2x1 m','Praticável para o palco da formatura',8,120);
I(O(3),'Refletor LED 100 W','Refletor para iluminação de fundo',6,80);
I(O(4),'Mesa retangular 1,80 m','Mesa retangular para as barracas da festa',20,38);
I(O(4),'Cadeira plástica branca empilhável','Cadeira plástica para a quadra',200,4);
I(O(5),'Cadeira Tiffany transparente','Cadeira Tiffany para a pista e as mesas',140,14);
I(O(5),'Toalha de mesa redonda cetim','Toalha de cetim marfim',14,22);
I(O(6),'Mesa retangular 1,80 m','Mesa retangular para o buffet de Natal',16,38);
I(O(6),'Cadeira plástica branca empilhável','Cadeira plástica para o almoço',200,4);
I(O(7),'Cadeira plástica branca empilhável','Cadeira plástica para o culto de aniversário',260,4);
I(O(8),'Mesa bistrô alta','Mesa bistrô para os estandes',40,55);
I(O(8),'Refletor LED 100 W','Refletor para o corredor central',10,80);
I(O(9),'Cadeira plástica branca empilhável','Cadeira plástica — pedido cancelado',60,4);
I(O(10),'Cadeira plástica branca empilhável','Cadeira plástica para o plenário',120,4);
I(O(10),'Mesa retangular 1,80 m','Mesa retangular para a mesa diretora',4,38);

const C=n=>`CTR-2026-${String(n).padStart(4,'0')}`;
const CLAUSULAS='1. O locatário responde pela integridade dos itens durante todo o período de locação.\n2. A devolução ocorre em até 24 horas após o término do evento, no mesmo endereço da entrega.\n3. Avarias e extravios são cobrados pelo valor de reposição do item, conforme tabela vigente.\n4. O cancelamento com menos de 72 horas de antecedência retém 30% do valor do orçamento.';
const contratos=[
 [1,'Condomínio Jardim das Flores',O(2),'987.654.321-00','2026-08-27','Assinado','Adriano Peixoto — síndico','2026-08-28'],
 [2,'Escola Semear',O(4),'456.789.123-55','2026-08-21','Assinado','Helena Duarte — diretora administrativa','2026-08-22'],
 [3,'Prefeitura de Itapeva',O(10),'321.654.987-11','2026-08-19','Assinado','Paulo Rezende — secretário de administração','2026-08-20'],
 [4,'Mariana Prado',O(1),'654.321.789-22','2026-09-01','Aguardando assinatura',null,null],
 [5,'Rafael Nogueira',O(3),'789.123.456-33','2026-09-02','Aguardando assinatura',null,null],
 [6,'Buffet Estrela Ltda.',O(6),'147.258.369-44','2026-09-04','Rascunho',null,null],
 [7,'Grupo Vértice Eventos',O(8),'258.369.147-66','2026-07-26','Assinado','Sônia Vidal — diretora de operações','2026-07-27'],
 [8,'Tiago Menezes',O(9),'369.147.258-77','2026-07-15','Cancelado',null,null],
].map(([n,cliente,orcamento,cpf,emitidoEm,status,assinaturaDigital,assinadoEm])=>{
  const r={numero:C(n),cliente,orcamento,cpf,clausulas:CLAUSULAS,emitidoEm,status};
  if(assinaturaDigital) r.assinaturaDigital=assinaturaDigital; if(assinadoEm) r.assinadoEm=assinadoEm; return r;});

const financeiro=[
 ['Locação — Confraternização Jardim das Flores','Receita','Locação',1290,'2026-08-26','2026-09-05','Condomínio Jardim das Flores','Confraternização Jardim das Flores','Transferência','Liquidado'],
 ['Locação — Festa junina Escola Semear','Receita','Locação',1800,'2026-08-20','2026-09-02','Escola Semear','Festa junina Escola Semear','PIX','Liquidado'],
 ['Locação — Culto de aniversário Nova Aliança','Receita','Locação','1270','2026-08-10','2026-08-24','Igreja Nova Aliança','Culto de aniversário Nova Aliança','Boleto','Liquidado'],
 ['Locação — Feira de negócios Vértice','Receita','Locação',3620,'2026-07-25','2026-08-10','Grupo Vértice Eventos','Feira de negócios Vértice','Transferência','Liquidado'],
 ['Locação — Sessão solene Prefeitura de Itapeva','Receita','Locação',1660,'2026-08-18','2026-10-05','Prefeitura de Itapeva','Sessão solene Prefeitura de Itapeva','Boleto','Pendente'],
 ['Locação — Casamento Mariana e Léo (sinal)','Receita','Locação',1500,'2026-09-01','2026-09-15','Mariana Prado','Casamento Mariana e Léo','PIX','Pendente'],
 ['Frete — entrega em Cotia','Despesa','Frete',640,'2026-09-01','2026-09-10',null,'Casamento Mariana e Léo','Transferência','Pendente'],
 ['Aluguel do galpão — agosto','Despesa','Aluguel do galpão',8400,'2026-08-05','2026-08-10',null,null,'Boleto','Liquidado'],
 ['Aluguel do galpão — setembro','Despesa','Aluguel do galpão',8400,'2026-09-05','2026-09-10',null,null,'Boleto','Pendente'],
 ['Folha de pagamento — agosto','Despesa','Folha de pagamento',14200,'2026-08-31','2026-09-05',null,null,'Transferência','Liquidado'],
 ['Lavagem de toalhas e capas','Despesa','Manutenção',1180,'2026-08-27','2026-09-06',null,null,'PIX','Pendente'],
 ['Reforma de praticáveis','Despesa','Manutenção',2350,'2026-08-14','2026-08-20',null,null,'Transferência','Liquidado'],
 ['Impostos sobre serviços — agosto','Despesa','Impostos',1970,'2026-08-31','2026-09-15',null,null,'Boleto','Pendente'],
 ['Anúncio patrocinado de setembro','Despesa','Marketing',900,'2026-09-01','2026-09-08',null,null,'Cartão','Pendente'],
 ['Locação — Almoço de Natal (entrada não recebida)','Receita','Locação',1200,'2026-07-20','2026-08-15','Buffet Estrela Ltda.',null,'Boleto','Atrasado'],
 ['Manutenção emergencial de tenda','Despesa','Manutenção',780,'2026-07-18','2026-08-02',null,null,'PIX','Atrasado'],
].map(([descricao,tipo,categoria,valor,data,vencimento,cliente,evento,formaPagamento,status])=>{
  const r={descricao,tipo,categoria,valor:Number(valor),data,vencimento,formaPagamento,status};
  if(cliente) r.cliente=cliente; if(evento) r.evento=evento; return r;});

const M=n=>`MOV-2026-${String(n).padStart(4,'0')}`;
const movimentacoes=[
 [1,'Cadeira plástica branca empilhável','Saída',90,'2026-09-19','Separação para a confraternização em Barueri','Confraternização Jardim das Flores','Equipe do galpão'],
 [2,'Cadeira plástica branca empilhável','Entrada',90,'2026-09-21','Retorno do evento sem avarias','Confraternização Jardim das Flores','Equipe do galpão'],
 [3,'Mesa retangular 1,80 m','Saída',20,'2026-09-11','Separação para a festa junina','Festa junina Escola Semear','Equipe do galpão'],
 [4,'Capa de cadeira com laço','Baixa',30,'2026-08-29','Capas rasgadas na lavagem, descartadas',null,'Supervisão de estoque'],
 [5,'Refletor LED 100 W','Entrada',10,'2026-08-15','Compra de reposição, nota 4471',null,'Supervisão de estoque'],
 [6,'Rechaud de inox 4 L','Saída',15,'2026-08-07','Última saída antes do esgotamento','Feira de negócios Vértice','Equipe do galpão'],
 [7,'Praticável 2x1 m','Ajuste',4,'2026-08-14','Inventário: quatro unidades encontradas no pátio',null,'Supervisão de estoque'],
 [8,'Toalha de mesa redonda cetim','Saída',18,'2026-10-16','Separação para o casamento em Cotia','Casamento Mariana e Léo','Equipe do galpão'],
 [9,'Tenda piramidal 5x5 m','Saída',2,'2026-10-16','Tenda para a área do buffet','Casamento Mariana e Léo','Equipe de montagem'],
 [10,'Jogo de talheres inox','Entrada',200,'2026-08-22','Compra programada de reposição',null,'Supervisão de estoque'],
].map(([n,produto,tipo,quantidade,data,motivo,evento,responsavel])=>{
  const r={documento:M(n),produto,tipo,quantidade,data,motivo,responsavel};
  if(evento) r.evento=evento; return r;});

const BY={Cliente:clientes,Produto:produtos,Evento:eventos,SolicitacaoOrcamento:solicitacoes,
  Orcamento:orcamentos,ItemOrcamento:itens,Contrato:contratos,RegistroFinanceiro:financeiro,
  MovimentacaoEstoque:movimentacoes};
const idField={Cliente:'nome',Produto:'nome',Evento:'titulo',SolicitacaoOrcamento:'protocolo',
  Orcamento:'numero',ItemOrcamento:'descricao',Contrato:'numero',RegistroFinanceiro:'descricao',
  MovimentacaoEstoque:'documento'};

const plan=JSON.parse(fs.readFileSync(PLAN,'utf8'));
for (const e of plan.fixtures.entities) { const rows=BY[e.entity]; if(!rows){console.log('!! falta',e.entity);continue;} e.records=rows; }
for (const rel of plan.fixtures.relationships ?? []) {
  const rows=BY[rel.sourceEntity]??[]; const cov=[];
  for (const row of rows){const v=row[rel.sourceField]; if(v==null||v==='')continue;
    cov.push({sourceRecordId:row[idField[rel.sourceEntity]],targetRecordId:v}); if(cov.length>=4)break;}
  rel.sourceRecordIdField=idField[rel.sourceEntity]; rel.targetRecordIdField=idField[rel.targetEntity]; rel.coverage=cov;
}
fs.writeFileSync(PLAN,JSON.stringify(plan,null,2));
console.log('rows:',Object.entries(BY).map(([k,v])=>`${k}=${v.length}`).join(' '));
for (const [k,v] of Object.entries(BY)){const f=idField[k];const s=new Set(v.map(r=>r[f]));if(s.size!==v.length)console.log('!! duplicado',k,v.length-s.size);}
