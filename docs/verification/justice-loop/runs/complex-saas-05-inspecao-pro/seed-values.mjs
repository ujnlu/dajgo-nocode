import fs from 'node:fs';
const D = process.argv[2]; const load = f => JSON.parse(fs.readFileSync(f, 'utf8')); const save = (f, o) => fs.writeFileSync(f, JSON.stringify(o, null, 1));
const ed = (e, fn) => { const o = load(`${D}/${e}.json`); o.records.forEach((r, i) => fn(r, i, o)); save(`${D}/${e}.json`, o); };
const iso = (m, d, h, mi = 0) => new Date(Date.UTC(2026, m - 1, d, h, mi, 0)).toISOString();
const CITIES = ['Bebedouro', 'Barretos', 'Jaboticabal', 'Catanduva', 'Olímpia', 'Monte Alto'];
// Coordenadas reais da região (Bebedouro/Barretos, SP).
const BASE = [[-48.4792, -20.9494], [-48.5687, -20.5573], [-48.3222, -21.2551], [-48.9758, -21.1379], [-48.9147, -20.7369], [-48.4964, -21.2622]];
const around = (i, k) => [BASE[i % 6][0] + ((k % 5) - 2) * 0.0071, BASE[i % 6][1] + ((k % 4) - 1.5) * 0.0063];

// Equipe (12): 0 = Rafael (eletricista, conta de avaliação), 1 = Camila (coordenadora).
const users = [
  ['Rafael Souza', 'anon-7f3a91b2', 'Bebedouro', 'eletricista', true, 'Online'],
  ['Camila Nogueira', 'anon-2c8d40e5', 'Bebedouro', 'coordenador', true, 'Online'],
  ['Diego Martins', 'anon-9b1e63a7', 'Barretos', 'eletricista', true, 'Online'],
  ['Paula Ribeiro', 'anon-45c7d0f1', 'Jaboticabal', 'eletricista', false, 'Offline'],
  ['Thiago Almeida', 'anon-6e2b58c9', 'Catanduva', 'eletricista', true, 'Offline'],
  ['Juliana Castro', 'anon-1d90af34', 'Olímpia', 'coordenador', true, 'Online'],
  ['Marcos Pereira', 'anon-83fa2b60', 'Monte Alto', 'eletricista', true, 'Offline'],
  ['Fernanda Lima', 'anon-0a5c9e17', 'Bebedouro', 'eletricista', false, 'Offline'],
  ['Bruno Teixeira', 'anon-c47b3d82', 'Barretos', 'eletricista', true, 'Online'],
  ['Larissa Moraes', 'anon-5f16e community'.slice(0, 13).replace(/[^a-z0-9-]/g, 'x'), 'Jaboticabal', 'eletricista', true, 'Offline'],
  ['Otávio Cardoso', 'anon-b209c7d4', 'Catanduva', 'eletricista', false, 'Offline'],
  ['Renata Barbosa', 'anon-e6314a58', 'Olímpia', 'coordenador', true, 'Online'],
];
ed('AppUser', (r, i) => { const u = users[i % users.length]; r.displayName = u[0]; r.uid = /^anon-[a-z0-9]{8}$/.test(u[1]) ? u[1] : `anon-${String(1000000 + i * 7919).padStart(8, '0').slice(0, 8)}`; r.city = u[2]; r.roleTitle = u[3]; r.notificationsGranted = u[4]; r.presence = u[5]; if (u[5] === 'Online') r.lastSeenAt = iso(9, 6, 7 + (i % 5), (i * 11) % 60); else r.lastSeenAt = iso(9, 4 + (i % 2), 17, (i * 7) % 60); });

// Arquivos KML/KMZ (6): enviado por usuário i (posicional).
const files = [
  ['rede_bebedouro_oficial.kmz', 'Pública', 'Bebedouro', 4820, 'Carregado'],
  ['barretos_alimentadores.kml', 'Pública', 'Barretos', 3110, 'Carregado'],
  ['jaboticabal_chaves.kmz', 'Somente coordenação', 'Jaboticabal', 1980, 'Processando'],
  ['catanduva_trafos.kml', 'Pública', 'Catanduva', 2450, 'Falha na leitura'],
  ['olimpia_capacitores.kmz', 'Pública', 'Olímpia', 760, 'Carregado'],
  ['monte_alto_reguladores.kml', 'Somente coordenação', 'Monte Alto', 1120, 'Carregado'],
];
ed('MapFile', (r, i) => { const f = files[i % files.length]; r.fileName = f[0]; r.visibility = f[1]; r.city = f[2]; r.sizeKb = f[3]; r.status = f[4]; r.uploadedAt = iso(8, 20 + i, 9, (i * 13) % 60);
  if (f[4] === 'Carregado') r.parsedAt = iso(8, 20 + i, 9, 20 + i); else delete r.parsedAt;
  r.parseNote = f[4] === 'Falha na leitura' ? 'Parser principal falhou em <Placemark> sem <Point>; fallback aplicado, arquivo precisa ser reenviado.' : ''; if (!r.parseNote) delete r.parseNote; });

// Equipamentos (6): arquivo i, cidade i (posicional).
const devices = [
  ['CH-FU 1042 Rua XV', 'FU (chave fusível)', 'BEB-01', 'NA (aberta)', '10420', 'Chave fusível NA no ramal da Rua XV de Novembro.'],
  ['CH-FA 2287 Av. Brasil', 'FA (chave faca)', 'BAR-03', 'NF (fechada)', '22870', 'Chave faca NF na Av. Brasil, próxima ao poste 118.'],
  ['REL 3391 Subestação', 'RE (religador)', 'JAB-02', 'NA (aberta)', '33910', 'Religador NA na saída da subestação.'],
  ['TR 75 KVA Pç. Matriz', 'KVA (transformador)', 'CAT-04', 'Desconhecida', '75001', 'Transformador 75 kVA; descrição do KML sem NA/NF — confirmar em campo.'],
  ['RT 4408 Zona Rural', 'RT (regulador)', 'OLI-01', 'NF (fechada)', '44080', 'Regulador de tensão NF no trecho rural.'],
  ['BC 5150 Distrito', 'BC (banco de capacitores)', 'MON-02', 'NA (aberta)', '51500', 'Banco de capacitores NA no distrito industrial.'],
];
ed('Device', (r, i) => { const dv = devices[i % devices.length]; const [lng, lat] = around(i, 1); r.name = dv[0]; r.deviceType = dv[1]; r.feeder = dv[2]; r.status = dv[3]; r.operativeNumber = dv[4]; r.description = dv[5]; r.city = CITIES[i % 6]; r.longitude = Math.round(lng * 1e6) / 1e6; r.latitude = Math.round(lat * 1e6) / 1e6; });

// Comentários (3): equipamento i, autor i (posicional).
const comments = [
  'Chave inspecionada, isolador com trinca leve — acompanhar na próxima ronda.',
  'Poste com vegetação encostando; abri poda no mesmo ponto.',
  'Religador operou duas vezes hoje; equipe de proteção avisada pelo chat.',
];
ed('DeviceComment', (r, i) => { r.text = comments[i % comments.length]; r.recordedAt = iso(9, 3 + i, 10 + i, (i * 17) % 60); r.photo = `foto-campo-${String(i + 1).padStart(3, '0')}.jpg`; });

// Defeitos (12): criador i (posicional), traçado em LineString.
const defects = [
  ['Cabo partido entre os postes 42 e 44 após vendaval.', 'Aberto'], ['Cruzeta podre com risco de queda.', 'Em atendimento'], ['Isolador quebrado no ramal industrial.', 'Resolvido'],
  ['Emenda exposta em baixa tensão.', 'Aberto'], ['Poste inclinado após colisão de veículo.', 'Em atendimento'], ['Chave fusível com elo queimado.', 'Resolvido'],
  ['Fio caído sobre cerca em zona rural.', 'Aberto'], ['Transformador com vazamento de óleo.', 'Em atendimento'], ['Luminária pública desligada em três quadras.', 'Resolvido'],
  ['Vegetação encostando na rede primária.', 'Aberto'], ['Para-raios danificado.', 'Em atendimento'], ['Conector oxidado gerando aquecimento.', 'Resolvido'],
];
ed('DefectMarker', (r, i) => { const d = defects[i % defects.length]; const a = around(i, i % 5); const b = around(i, (i + 2) % 5);
  r.city = CITIES[i % 6]; r.feeder = ['BEB-01', 'BAR-03', 'JAB-02', 'CAT-04', 'OLI-01', 'MON-02'][i % 6]; r.color = 'Laranja'; r.description = d[0]; r.status = d[1];
  r.geometry = JSON.stringify({ type: 'LineString', coordinates: [[Math.round(a[0] * 1e6) / 1e6, Math.round(a[1] * 1e6) / 1e6], [Math.round(b[0] * 1e6) / 1e6, Math.round(b[1] * 1e6) / 1e6]] });
  r.recordedAt = iso(9, 1 + (i % 6), 8 + (i % 8), (i * 9) % 60);
  r.mqttTopic = 'inspecao_pro_podas_bebedouro_oficial/defeito_rede';
  if (d[1] === 'Resolvido') { r.resolutionNote = 'Equipe substituiu o componente e normalizou o trecho.'; r.resolvedAt = iso(9, 2 + (i % 6), 15, (i * 5) % 60); } else { delete r.resolutionNote; delete r.resolvedAt; } });

// Podas (3): registrado por usuário i (posicional).
const prunings = [
  ['Poda de árvore encostando na rede primária; galhos retirados em 2 h.', 'Executada'],
  ['Solicitação de poda em rua residencial; aguardando autorização do proprietário.', 'Pendente'],
  ['Poda cancelada: árvore fora da faixa de servidão, encaminhado à prefeitura.', 'Cancelada'],
];
ed('PruningRecord', (r, i) => { const p = prunings[i % prunings.length]; const [lng, lat] = around(i, 3); r.city = CITIES[i % 6]; r.feeder = ['BEB-01', 'BAR-03', 'JAB-02'][i % 3]; r.longitude = Math.round(lng * 1e6) / 1e6; r.latitude = Math.round(lat * 1e6) / 1e6; r.report = p[0]; r.status = p[1]; r.registeredAt = iso(8, 26 + i * 2, 8 + i, (i * 21) % 60);
  if (p[1] === 'Executada') r.executedAt = iso(8, 26 + i * 2, 11, 30); else delete r.executedAt; r.snapshot = `poda-${CITIES[i % 6].toLowerCase()}-${String(i + 1).padStart(2, '0')}.jpg`; });

// Chat (6): remetente i (posicional); a 3ª é privada.
const chats = [
  ['Público', 'Bom dia equipe, iniciando ronda no alimentador BEB-01.', 'chat'],
  ['Sistema', 'Defeito DEF-20260901-001 marcado em Bebedouro (alimentador BEB-01) publicado no tópico defeito_rede.', 'defeito_rede'],
  ['Privado', 'Rafael, confirma se a chave CH-1042 ficou NA depois da manobra?', 'chave'],
  ['Sistema', 'Poda POD-202608-001 registrada em Bebedouro e sincronizada no tópico poda.', 'poda'],
  ['Público', 'Cabo partido na Rua XV isolado, aguardando equipe de linha viva.', 'chat'],
  ['Sistema', 'Comentário adicionado no equipamento REL 3391 Subestação (tópico comentario).', 'comentario'],
];
ed('ChatMessage', (r, i, o) => { const c = chats[i % chats.length]; r.kind = c[0]; r.content = c[1]; r.topic = c[2]; r.sentAt = iso(9, 6, 7 + i, (i * 13) % 60); r.dedupeKey = `${users[i % users.length][1] || 'anon'}-${1788600000000 + i * 60000}`;
  if (c[0] !== 'Privado' && o.pairing?.[i]) delete o.pairing[i].recipient; });
// Chaves (12): equipamento i%6 (posicional); códigos e números únicos.
ed('NetworkKey', (r, i) => { r.code = `CH-${String(1000 + i * 137).padStart(4, '0')}`; r.number = 1000 + i * 137; r.city = CITIES[i % 6];
  r.status = i % 5 === 4 ? 'Extraviada' : i % 3 === 0 ? 'Em uso' : 'Disponível';
  r.movedAt = iso(8, 24 + (i % 6), 9 + (i % 6), (i * 7) % 60);
  r.note = r.status === 'Extraviada' ? 'Chave não devolvida após a manobra; registrada no chat da equipe.' : ''; if (!r.note) delete r.note; });
console.log('inspec seeds merged');
