import fs from 'node:fs';
const p = process.argv[2] || '/tmp/j30/app/generated-app/industry/fixture-plan.json';
const plan = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : { entities: [] };
plan.entities ??= [];
const E = n => { let e = plan.entities.find(x => x.entity === n); if (!e) { e = { entity: n }; plan.entities.push(e); } return e; };
const set = (n, identityField, stateField, expectedStates, records) => Object.assign(E(n), { identityField, stateField, expectedStates, mode: 'initial-data', records });
const at = (off, h, m) => { const d = new Date(Date.UTC(2026, 8, 6)); d.setUTCDate(d.getUTCDate() - off); return `${d.toISOString().slice(0, 10)}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00.000Z`; };
const pt = (lng, lat) => JSON.stringify({ type: 'Point', coordinates: [lng, lat] });
const line = coords => JSON.stringify({ type: 'LineString', coordinates: coords });
const url = id => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=800&q=60`;
const shots = ['photo-1621905251189-08b45d6a269e', 'photo-1509395176047-4a66953fd231', 'photo-1473341304170-971dccb5ac1e', 'photo-1466611653911-95081537e5b7', 'photo-1518709268805-4e9042af2176'];
// Bebedouro / SP 附近
const BASE = [-48.4794, -20.9494];
const CITIES = ['Bebedouro', 'Monte Azul Paulista', 'Pitangueiras', 'Viradouro'];
const FEEDERS = ['BBD-01', 'BBD-02', 'MAP-03', 'PIT-04'];
set('MapFile', 'fileName', null, [], [
  { fileName: 'rede_bebedouro_oficial.kml', featureCount: 24, visibility: 'Público', uploadedBy: 'Coordenação', city: 'Bebedouro', uploadedOn: at(9, 8, 12) },
  { fileName: 'alimentador_map03.kmz', featureCount: 12, visibility: 'Público', uploadedBy: 'Rogério Lima', city: 'Monte Azul Paulista', uploadedOn: at(5, 7, 40) },
  { fileName: 'chaves_pitangueiras.kml', featureCount: 8, visibility: 'Privado', uploadedBy: 'Marina Costa', city: 'Pitangueiras', uploadedOn: at(2, 15, 5) },
]);
const TYPES = ['Chave FU', 'Chave FA', 'Religador RE', 'Transformador KVA', 'RT', 'Banco de capacitores BC', 'Desconhecido'];
const features = [];
for (let i = 0; i < 24; i++) {
  const type = TYPES[i % TYPES.length];
  const status = i % 7 === 3 ? 'Desconhecido' : i % 5 === 0 ? 'NF' : 'NA';
  features.push({ name: `${type.split(' ')[0]}-${String(1200 + i * 7)}`, deviceType: type, status,
    file: ['rede_bebedouro_oficial.kml', 'alimentador_map03.kmz', 'chaves_pitangueiras.kml'][i % 3],
    operativeNumber: `CPFL-${String(90000 + i * 13)}`, city: CITIES[i % CITIES.length], feeder: FEEDERS[i % FEEDERS.length],
    geometry: pt(BASE[0] + (i % 6) * 0.012 - 0.03, BASE[1] + Math.floor(i / 6) * 0.011 - 0.02) });
}
set('Feature', 'name', 'status', ['NA', 'NF', 'Desconhecido'], features);
set('Defect', 'code', 'status', ['Aberto', 'Em execução', 'Resolvido'], [
  ['Rogério Lima', 'Bebedouro', 'BBD-01', [[-48.492, -20.955], [-48.487, -20.951], [-48.481, -20.949]], 'Vegetação encostando na rede de média tensão.', 'Aberto', 3],
  ['Marina Costa', 'Pitangueiras', 'PIT-04', [[-48.465, -20.938], [-48.459, -20.935]], 'Cruzeta danificada, risco de queda.', 'Em execução', 6],
  ['Rogério Lima', 'Monte Azul Paulista', 'MAP-03', [[-48.505, -20.962], [-48.500, -20.958], [-48.496, -20.957]], 'Isolador trincado identificado na inspeção.', 'Resolvido', 12],
  ['Anderson Prado', 'Viradouro', 'BBD-02', [[-48.452, -20.966], [-48.447, -20.962]], 'Poste com inclinação acima do limite.', 'Aberto', 1],
].map(([createdBy, city, feeder, coords, note, status, off], i) => ({ code: `DEF-${String(10001 + i).padStart(5, '0')}`, createdBy, city, feeder, geometry: line(coords), color: '#f0883e', note, markedOn: at(off, 9 + i, 20), status })));
set('Poda', 'code', 'status', ['Pendente', 'Concluída'], [
  ['Bebedouro', [-48.484, -20.9505], 'Poda de galhos sobre o ramal de baixa tensão, três árvores.', 'Pendente', 4],
  ['Pitangueiras', [-48.462, -20.9365], 'Poda concluída em frente à escola municipal.', 'Concluída', 8],
  ['Monte Azul Paulista', [-48.498, -20.9585], 'Necessária poda de eucalipto próximo ao religador.', 'Pendente', 2],
  ['Viradouro', [-48.4495, -20.9635], 'Poda leve, manutenção preventiva.', 'Concluída', 15],
].map(([city, coords, report, status, off], i) => ({ code: `POD-${String(10001 + i).padStart(5, '0')}`, city, geometry: pt(coords[0], coords[1]), report, snapshot: url(shots[i % shots.length]), markedOn: at(off, 10 + i, 15), status })));
set('Chave', 'number', 'status', ['Fechada', 'Aberta'], [
  ['CH-4471', 'Bebedouro', [-48.486, -20.9525], 'Fechada'], ['CH-4488', 'Bebedouro', [-48.478, -20.9478], 'Aberta'],
  ['CH-5102', 'Pitangueiras', [-48.4635, -20.9372], 'Fechada'], ['CH-5119', 'Monte Azul Paulista', [-48.5015, -20.9601], 'Aberta'],
  ['CH-6033', 'Viradouro', [-48.4508, -20.9648], 'Fechada'],
].map(([number, city, coords, status]) => ({ number, city, geometry: pt(coords[0], coords[1]), status })));
set('Comentario', 'code', null, [], [
  ['CH-4471', 'Rogério Lima', 'Chave inspecionada, contatos em bom estado.', 3], ['CH-4488', 'Marina Costa', 'Aberta para manutenção do trecho BBD-02.', 2],
  ['CH-4488', 'Anderson Prado', 'Confirmado religamento previsto para amanhã.', 1], ['CH-5119', 'Marina Costa', 'Chave aberta por solicitação da equipe de poda.', 5],
  ['CH-6033', 'Rogério Lima', 'Sem anormalidades na última ronda.', 7],
].map(([chave, author, text, off], i) => ({ code: `COM-${String(10001 + i).padStart(5, '0')}`, chave, author, text, photo: url(shots[(i + 2) % shots.length]), postedOn: at(off, 11 + i, 30) })));
set('ChatMessage', 'code', null, [], [
  ['Sistema', 'Inspeção Pro', '', 'Defeito DEF-10001 marcado por Rogério Lima em Bebedouro (BBD-01).', 3],
  ['Público', 'Rogério Lima', '', 'Pessoal, o trecho da BBD-01 está com vegetação alta, marquei o defeito no mapa.', 3],
  ['Público', 'Marina Costa', '', 'Confirmado. Vou passar lá amanhã com a equipe de poda.', 3],
  ['Sistema', 'Inspeção Pro', '', 'Chave CH-4488 aberta por Marina Costa.', 2],
  ['Privado', 'Anderson Prado', 'Rogério Lima', 'Consegue enviar a foto do isolador trincado?', 2],
  ['Privado', 'Rogério Lima', 'Anderson Prado', 'Enviei no comentário da chave CH-4471.', 2],
  ['Sistema', 'Inspeção Pro', '', 'Poda POD-10002 concluída em Pitangueiras.', 1],
  ['Público', 'Marina Costa', '', 'Poda de Pitangueiras finalizada, relatório anexado.', 1],
].map(([kind, sender, recipient, body, off], i) => ({ code: `MSG-${String(100001 + i).slice(1)}`, kind, sender, recipient, body, dedupeKey: `${sender}-${at(off, 12 + i, 5)}`, sentOn: at(off, 12 + i, 5) })));
set('Trajeto', 'code', null, [], [
  ['Rogério Lima', 'Bebedouro', [[-48.492, -20.955], [-48.489, -20.953], [-48.485, -20.951], [-48.481, -20.949]], 2.4, 148, 3],
  ['Marina Costa', 'Pitangueiras', [[-48.466, -20.939], [-48.463, -20.937], [-48.460, -20.935]], 1.6, 96, 2],
  ['Anderson Prado', 'Viradouro', [[-48.453, -20.967], [-48.450, -20.965], [-48.447, -20.962]], 1.9, 112, 1],
].map(([author, city, coords, distanceKm, points, off], i) => ({ code: `TRJ-${String(10001 + i).padStart(5, '0')}`, author, city, geometry: line(coords), distanceKm, points, recordedOn: at(off, 13 + i, 45) })));
set('Weather', 'city', null, [], [
  { city: 'Bebedouro', condition: 'Sol', temperatureC: 31, windKmh: 12, humidityPct: 44, observedOn: at(0, 9, 0) },
  { city: 'Pitangueiras', condition: 'Parcialmente nublado', temperatureC: 29, windKmh: 18, humidityPct: 52, observedOn: at(0, 9, 0) },
  { city: 'Monte Azul Paulista', condition: 'Chuva', temperatureC: 24, windKmh: 26, humidityPct: 81, observedOn: at(0, 9, 0) },
  { city: 'Viradouro', condition: 'Nublado', temperatureC: 27, windKmh: 15, humidityPct: 63, observedOn: at(0, 9, 0) },
]);
plan.pendingEntityNames = [];
fs.writeFileSync(p, JSON.stringify(plan, null, 2));
console.log('plan written', plan.entities.map(e => e.entity + ':' + e.records.length).join(' '));
