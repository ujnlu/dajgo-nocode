import fs from 'node:fs';
const D = process.argv[2]; const load = f => JSON.parse(fs.readFileSync(f, 'utf8')); const save = (f, o) => fs.writeFileSync(f, JSON.stringify(o, null, 1));
const ed = (e, fn) => { const o = load(`${D}/${e}.json`); o.records.forEach((r, i) => fn(r, i, o)); save(`${D}/${e}.json`, o); };
const iso = (d, h, m = 0) => new Date(Date.UTC(2026, 8, d, h, m, 0)).toISOString();
const day = (d) => `2026-${d <= 30 ? '09' : '10'}-${String(d <= 30 ? d : d - 30).padStart(2, '0')}`;

// 6 produtores — cada um é um tenant; os pontos base (lat/long) ficam no Centro-Oeste.
const produtores = [
  ['Fazenda Santa Luzia', '12.345.678/0001-90', 'Campo Grande', 'MS', 'ativo', '+55 67 99811-0001', 'auroque-santa-luzia', -20.45, -54.60],
  ['Fazenda Boa Vista', '23.456.789/0001-01', 'Rondonópolis', 'MT', 'ativo', '+55 66 99822-0002', 'auroque-boa-vista', -16.47, -54.63],
  ['Estância Rio Verde', '34.567.890/0001-12', 'Rio Verde', 'GO', 'ativo', '+55 64 99833-0003', 'auroque-rio-verde', -17.79, -50.92],
  ['Fazenda Serra Azul', '45.678.901/0001-23', 'Uberaba', 'MG', 'em implantação', '+55 34 99844-0004', 'auroque-serra-azul', -19.75, -47.93],
  ['Cabanha Pampa Sul', '56.789.012/0001-34', 'Bagé', 'RS', 'suspenso', '+55 53 99855-0005', 'auroque-pampa-sul', -31.33, -54.10],
  ['Sítio Três Lagoas', '67.890.123/0001-45', 'Três Lagoas', 'MS', 'ativo', '+55 67 99866-0006', 'auroque-tres-lagoas', -20.79, -51.70],
];
ed('Produtor', (r, i) => { const p = produtores[i]; r.name = p[0]; r.cnpj = p[1]; r.city = p[2]; r.state = p[3]; r.status = p[4]; r.contactPhone = p[5]; r.chirpstackApp = p[6]; if (p[4] === 'suspenso') r.suspensionReason = 'Inadimplência da assinatura há 45 dias'; else delete r.suspensionReason; });

// Membro i → tenant i (pareamento posicional). Os três usuários de avaliação: Carlos (produtor), Ana (master), João (operador).
const membros = [
  ['Carlos Mendes', 'produtor', '+55 67 99911-0001', 'carlos@santaluzia.agro', 'gestão', true],
  ['Ana Souza', 'master', '+55 66 99922-0002', 'ana@boavista.agro', 'gestão', true],
  ['João Lima', 'operador', '+55 64 99933-0003', 'joao@rioverde.agro', 'dispositivos', true],
  ['Marina Rocha', 'master', '+55 34 99944-0004', 'marina@serraazul.agro', 'financeiro', true],
  ['Pedro Antunes', 'produtor', '+55 53 99955-0005', 'pedro@pampasul.agro', 'gestão', false],
  ['Luana Farias', 'operador', '+55 67 99966-0006', 'luana@treslagoas.agro', 'manejo', true],
];
ed('Membro', (r, i) => { const m = membros[i]; r.name = m[0]; r.role = m[1]; r.whatsappAlertas = m[2]; r.loginEmail = m[3]; r.area = m[4]; r.active = m[5]; });

const racas = [['Nelore', 'bovino', 'Índia (Ongole)', true], ['Santa Inês', 'ovino', 'Brasil (Nordeste)', true], ['Boer', 'caprino', 'África do Sul', true], ['Crioulo', 'equino', 'Brasil (Sul)', false]];
ed('Raca', (r, i) => { const b = racas[i]; r.name = b[0]; r.species = b[1]; r.origin = b[2]; r.active = b[3]; });

// Animal i → tenant i%6, breed i%4 (pareamento). sire/dam apontam para o primeiro animal; só o mantemos onde faz sentido.
const animais = [
  ['BR-1001', 'Estrela', 'fêmea', '2021-03-12', 470, 'ativo'], ['BR-1002', 'Trovão', 'macho', '2020-08-30', 610, 'ativo'], ['BR-1003', 'Aurora', 'fêmea', '2022-01-19', 380, 'em tratamento'],
  ['BR-1004', 'Cometa', 'macho', '2019-11-02', 690, 'ativo'], ['BR-1005', 'Pampa', 'fêmea', '2021-06-25', 450, 'vendido'], ['BR-1006', 'Lua', 'fêmea', '2023-02-14', 240, 'ativo'],
  ['BR-1007', 'Faísca', 'fêmea', '2022-09-09', 330, 'fugido'], ['BR-1008', 'Sereno', 'macho', '2020-04-17', 640, 'ativo'], ['BR-1009', 'Brisa', 'fêmea', '2021-12-01', 420, 'óbito'], ['BR-1010', 'Canela', 'fêmea', '2023-07-22', 210, 'ativo'],
];
ed('Animal', (r, i) => { const a = animais[i]; r.tag = a[0]; r.name = a[1]; r.sex = a[2]; r.birthDate = a[3]; r.weightKg = a[4]; r.status = a[5];
  if (i < 6) { delete r.sire; delete r.dam; } // os seis primeiros são fundadores; os demais mantêm o pareamento para a árvore genealógica
  if (['vendido', 'óbito'].includes(a[5])) r.saleNotes = a[5] === 'vendido' ? 'Venda para Frigorífico Pantanal — lote 2026/09' : 'Óbito por timpanismo; laudo veterinário anexo'; else delete r.saleNotes; });

const cercas = [['Piquete Norte', 120, true], ['Piquete Sul', 95, true], ['Invernada da Lagoa', 210, true], ['Pasto do Alto', 60, false], ['Potreiro Central', 140, true], ['Baixada do Rio', 180, true]];
ed('Cerca', (r, i) => { const c = cercas[i]; const p = produtores[i]; const [lat, lon] = [p[7], p[8]]; const d = 0.012;
  r.name = c[0]; r.areaHa = c[1]; r.active = c[2];
  r.boundary = JSON.stringify({ type: 'Polygon', coordinates: [[[lon - d, lat - d], [lon + d, lat - d], [lon + d, lat + d], [lon - d, lat + d], [lon - d, lat - d]]] }); });

// Dispositivo i → tenant i, animal i.
const devs = [['A1B2C3D4E5F60001', 'V3', 'online', 82, 300], ['A1B2C3D4E5F60002', 'V3', 'online', 64, 300], ['A1B2C3D4E5F60003', 'V1', 'offline', 18, 600], ['A1B2C3D4E5F60004', 'V3', 'em manutenção', 45, 300], ['A1B2C3D4E5F60005', 'V1', 'online', 91, 900], ['A1B2C3D4E5F60006', 'V3', 'online', 73, 300]];
ed('Dispositivo', (r, i) => { const d = devs[i]; const p = produtores[i]; r.devEui = d[0]; r.firmwareVersion = d[1]; r.status = d[2]; r.batteryPct = d[3]; r.txInterval = d[4];
  r.lastLat = Number((p[7] + 0.004 * (i % 3)).toFixed(4)); r.lastLong = Number((p[8] - 0.003 * (i % 2)).toFixed(4)); r.lastSeenAt = iso(5 + (i % 2), 6 + i); });

// Telemetria i → device i%6 → tenant i%6. pulsed só em fuga (dois pacotes); temp em °C, bat em V.
ed('Telemetria', (r, i) => { const di = i % 6; const p = produtores[di]; const escape = i === 6 || i === 11;
  r.source = i % 3 === 0 ? 'EMQX' : 'ChirpStack'; r.receivedAt = iso(1 + (i % 6), 5 + Math.floor(i / 6) * 6, (i * 7) % 60);
  r.lat = Number((p[7] + 0.002 * (i % 4) + (escape ? 0.02 : 0)).toFixed(4)); r.long = Number((p[8] - 0.002 * (i % 3)).toFixed(4));
  r.temp = Number((27 + (i % 7) * 0.9).toFixed(1)); r.bat = Number((3.45 + (i % 5) * 0.16).toFixed(2));
  r.roll = Number(((i % 9) * 1.5 - 6).toFixed(1)); r.pitch = Number(((i % 7) * 2.1 - 5).toFixed(1)); r.yaw = Number(((i * 31) % 360).toFixed(0));
  r.pulsed = escape ? 1 + (i % 2) : 0; r.buzzed = escape ? 3 : 0; r.romp = escape ? 1 : 0; r.fenceOn = !escape; r.dist = escape ? 240 + i * 10 : 5 + (i % 4) * 12;
  r.rmsAvg = Number((0.8 + (i % 5) * 0.35).toFixed(2)); r.rmsMax = Number((2.4 + (i % 5) * 0.7).toFixed(2)); r.gyroRmsAvg = Number((0.3 + (i % 4) * 0.2).toFixed(2)); r.gyroMax = Number((1.1 + (i % 4) * 0.6).toFixed(2));
  r.steps = 120 + (i * 137) % 900; r.txInterval = devs[di][4]; r.deviceOn = true; r.rawPayload = `01${(i * 4099).toString(16).padStart(6, '0').toUpperCase()}A3`; });

const genes = [['Painel 50K', 'Genótipo válido; DEP desmama +8,2 kg', 'Neogen Brasil'], ['Paternidade DNA', 'Paternidade confirmada (BR-1002)', 'Zoetis Genética'], ['Painel 100K', 'Índice de precocidade 0,71', 'Neogen Brasil'], ['Genótipo leptina', 'CC (homozigoto)', 'Embrapa Gado de Corte']];
ed('RegistroGenetico', (r, i) => { const g = genes[i % 4]; r.marker = g[0]; r.result = g[1]; r.lab = g[2]; r.collectedAt = day(1 + (i % 12)); r.notes = i % 3 === 0 ? 'Amostra de pelo coletada no manejo de vacinação' : undefined; if (r.notes === undefined) delete r.notes; });

const eventos = [
  ['Vacina aftosa (1ª dose)', 'vacinação', 'Aftovac', '2 mL', 'Dra. Helena Prado', 2, 62], ['Vermifugação de rotina', 'vermifugação', 'Ivermectina 1%', '1 mL/50 kg', 'Dr. Rafael Souza', 3, 90],
  ['Tratamento de tristeza parasitária', 'tratamento', 'Imizol', '2,5 mL', 'Dra. Helena Prado', 4, 7], ['Exame de brucelose', 'exame', 'Antígeno acidificado', '—', 'Dr. Rafael Souza', 5, 365],
  ['Vacina clostridiose', 'vacinação', 'Sintoxan Polivalente', '5 mL', 'Dra. Helena Prado', 6, 180], ['Vermifugação pós-desmama', 'vermifugação', 'Doramectina', '1 mL/50 kg', 'Dr. Rafael Souza', 7, 90],
  ['Tratamento de casco', 'tratamento', 'Solução de formol 10%', 'tópico', 'Dr. Rafael Souza', 8, 14], ['Exame andrológico', 'exame', '—', '—', 'Dr. Rafael Souza', 9, 365],
];
ed('EventoSanitario', (r, i) => { const e = eventos[i]; r.title = e[0]; r.kind = e[1]; r.product = e[2]; r.dose = e[3]; r.veterinarian = e[4]; r.occurredOn = day(e[5]); r.nextDueOn = day(e[5] + Math.min(e[6], 24)); r.notes = e[1] === 'tratamento' ? 'Reflete na tela do animal (sanidade)' : undefined; if (r.notes === undefined) delete r.notes; });

const lanc = [['Venda de 12 bezerros desmamados', 'receita', 'venda de animais', 38400, 'pago'], ['Ração de recria — 4 t', 'despesa', 'ração e suplementos', 9200, 'pendente'], ['Assinatura auroque — setembro', 'despesa', 'assinatura auroque', 1490, 'pago'],
  ['Vacinas e vermífugos', 'despesa', 'sanidade', 2350, 'pendente'], ['Reposição de 2 coleiras V3', 'despesa', 'coleiras e conectividade', 1780, 'cancelado'], ['Venda de touro BR-1004', 'receita', 'venda de animais', 12500, 'pendente']];
ed('LancamentoFinanceiro', (r, i) => { const l = lanc[i]; r.description = l[0]; r.kind = l[1]; r.category = l[2]; r.amount = l[3]; r.status = l[4]; r.dueOn = day(3 + i * 4); if (l[4] === 'pago') r.paidOn = iso(2 + i, 14); else delete r.paidOn; });

const alertas = [['Fuga detectada — coleira A1B2C3D4E5F60001', 'fuga (pulsed)', 'crítica', 'aberto', 'pulsed=2, buzzed=3, dist=300 m'], ['Bateria baixa — coleira A1B2C3D4E5F60002', 'bateria baixa', 'alta', 'notificado', 'bat=3,18 V'],
  ['Coleira A1B2C3D4E5F60003 sem sinal', 'sem sinal', 'média', 'resolvido', 'Último pacote há 26 h'], ['Temperatura acima de 40 °C', 'temperatura', 'alta', 'resolvido', 'temp=41,3 °C às 13:40'],
  ['Fuga detectada — coleira A1B2C3D4E5F60005', 'fuga (pulsed)', 'crítica', 'notificado', 'pulsed=1, dist=250 m'], ['Bateria baixa — coleira A1B2C3D4E5F60006', 'bateria baixa', 'alta', 'aberto', 'bat=3,22 V']];
ed('Alerta', (r, i) => { const a = alertas[i]; r.title = a[0]; r.kind = a[1]; r.severity = a[2]; r.status = a[3]; r.details = a[4]; r.occurredAt = iso(2 + i, 8 + i); r.notifiedPhone = membros[i][2];
  if (['notificado', 'resolvido'].includes(a[3])) r.notifiedAt = iso(2 + i, 8 + i, 4); else delete r.notifiedAt; });

ed('AuditoriaExecucao', (r, i) => { const risks = i % 4 === 3 ? 1 + (i % 2) : 0; const checks = 60 + i * 3; r.trigger = ['após alteração', 'agendada', 'manual'][i % 3]; r.ranAt = iso(1 + (i % 6), 2 + (i % 5)); r.checks = checks; r.passed = checks - risks; r.isolationRisks = risks;
  r.status = i === 11 ? 'em execução' : (risks ? 'reprovada' : 'aprovada'); const d = String(1 + (i % 6)).padStart(2, '0'); r.backupPath = `/home/temp/backup-202609${d}-${String(2 + (i % 5)).padStart(2, '0')}00.sql.gz`;
  r.report = risks ? `# Auditoria ${r.trigger}\n\nRiscos de isolamento: ${risks}.\n- Telemetria apontando para cerca de outro produtor\n\nAção: corrigida na revisão seguinte.` : `# Auditoria ${r.trigger}\n\nRiscos de isolamento: 0. ${checks} verificações aprovadas.\n\nArquitetura: tenant em todas as entidades; telemetria fiel ao ChirpStack.`; });
console.log('auroque seeds merged');
