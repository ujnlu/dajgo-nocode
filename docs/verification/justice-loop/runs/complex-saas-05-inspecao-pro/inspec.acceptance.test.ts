// Inspeção Pro — testes de aceitação: as frases do pedido, executáveis.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { domainRepository } from './repository';
import { domainDatabase } from './database';
import { MQTT_ROOT, correctedFileName, statusFromDescription } from './business-rules';
import type { DomainActor } from './types';

const coord: DomainActor = { id: 'acc-coord', role: 'coordenador' };
const rowsOf = (entity: string) => (domainDatabase.prepare('SELECT id, data FROM manus_records WHERE entity = ?').all(entity) as { id: string; data: string }[])
  .map(row => ({ id: row.id, ...(JSON.parse(row.data) as Record<string, unknown>) }));
const v = (row: { version?: unknown }) => row.version as unknown as number;
const user = (over: Record<string, unknown> = {}) => domainRepository.create('AppUser', { displayName: 'Teste Campo', uid: 'anon-11112222', city: 'Bebedouro', roleTitle: 'eletricista', presence: 'Offline', ...over }, coord);
const file = (over: Record<string, unknown> = {}) => domainRepository.create('MapFile', { fileName: 'teste.kmz', uploadedBy: user({ uid: 'anon-33334444', displayName: 'Envio Teste' }).id, visibility: 'Pública', city: 'Bebedouro', uploadedAt: '2026-09-06T09:00:00.000Z', status: 'Processando', ...over }, coord);
const LINE = JSON.stringify({ type: 'LineString', coordinates: [[-48.4792, -20.9494], [-48.4701, -20.9432]] });

describe('inspecao pro acceptance', () => {
  beforeEach(() => { domainDatabase.exec('SAVEPOINT acceptance'); });
  afterEach(() => { domainDatabase.exec('ROLLBACK TO acceptance'); domainDatabase.exec('RELEASE acceptance'); });

  it('NA/NF are read from the KML description; a description with neither leaves the device unclassified', () => {
    expect(statusFromDescription('Chave NA no ramal')).toBe('NA (aberta)');
    expect(statusFromDescription('CHAVE NF FECHADA')).toBe('NF (fechada)');
    expect(statusFromDescription('Transformador 75 kVA')).toBe('Desconhecida');
    expect(statusFromDescription('NA e NF citados')).toBe('Desconhecida');
    const f = file();
    const unknown = domainRepository.create('Device', { name: 'TR 75', deviceType: 'KVA (transformador)', file: f.id, city: 'Bebedouro', feeder: 'BEB-01', longitude: -48.48, latitude: -20.95, description: 'Transformador 75 kVA', status: 'Desconhecida' }, coord);
    expect(unknown.status).toBe('Desconhecida');
    const na = domainRepository.create('Device', { name: 'CH 1042', deviceType: 'FU (chave fusível)', file: f.id, city: 'Bebedouro', feeder: 'BEB-01', longitude: -48.47, latitude: -20.94, description: 'Chave NA no ramal', status: 'Desconhecida' }, coord);
    expect(na.status).toBe('NA (aberta)');
    const fixed = domainRepository.transition('Device', unknown.id, 'NF (fechada)', v(unknown), coord);
    expect(fixed.status).toBe('NF (fechada)');
    expect(String(unknown.geometry)).toContain('"type":"Point"');
  });

  it('a defect is orange, carries a valid GeoJSON track and is published on the defeito_rede MQTT topic; only its creator may delete it', () => {
    const creator = user({ displayName: 'Criador Teste', uid: 'anon-55556666' });
    const other = user({ displayName: 'Outro Teste', uid: 'anon-77778888' });
    expect(() => domainRepository.create('DefectMarker', { creator: creator.id, city: 'Bebedouro', feeder: 'BEB-01', geometry: 'não é geojson', description: 'x', recordedAt: '2026-09-06T09:00:00.000Z', status: 'Aberto', color: 'Laranja' }, coord)).toThrow();
    const defect = domainRepository.create('DefectMarker', { creator: creator.id, city: 'Bebedouro', feeder: 'BEB-01', geometry: LINE, description: 'Cabo partido', recordedAt: '2026-09-06T09:00:00.000Z', status: 'Aberto', color: 'Laranja' }, coord);
    expect(defect.color).toBe('Laranja');
    expect(defect.mqttTopic).toBe(`${MQTT_ROOT}/defeito_rede`);
    expect(defect.code).toMatch(/^DEF-\d{8}-\d{3}$/u);
    const mine: DomainActor = { id: 'acc-a', role: 'eletricista', subjectId: creator.id, subjectEntity: 'AppUser' };
    const theirs: DomainActor = { id: 'acc-b', role: 'eletricista', subjectId: other.id, subjectEntity: 'AppUser' };
    expect(() => domainRepository.remove('DefectMarker', defect.id, v(defect), theirs)).toThrow();
    domainRepository.remove('DefectMarker', defect.id, v(defect), mine);
    expect(rowsOf('DefectMarker').some(row => row.id === defect.id)).toBe(false);
  });

  it('the chat de-duplicates on sender + client timestamp, and a private message needs a recipient', () => {
    const sender = user({ displayName: 'Remetente Teste', uid: 'anon-99990000' });
    const to = user({ displayName: 'Destino Teste', uid: 'anon-12123434' });
    const first = domainRepository.create('ChatMessage', { dedupeKey: 'anon-99990000-1788600000000', kind: 'Público', sender: sender.id, content: 'Bom dia', sentAt: '2026-09-06T09:00:00.000Z', topic: 'chat' }, coord);
    expect(first.dedupeKey).toBe('anon-99990000-1788600000000');
    expect(() => domainRepository.create('ChatMessage', { dedupeKey: 'anon-99990000-1788600000000', kind: 'Público', sender: sender.id, content: 'Bom dia', sentAt: '2026-09-06T09:00:00.000Z', topic: 'chat' }, coord)).toThrow();
    expect(() => domainRepository.create('ChatMessage', { dedupeKey: 'k-privado-1', kind: 'Privado', sender: sender.id, content: 'oi', sentAt: '2026-09-06T09:01:00.000Z' }, coord)).toThrow();
    expect(() => domainRepository.create('ChatMessage', { dedupeKey: 'k-publico-2', kind: 'Público', sender: sender.id, recipient: to.id, content: 'oi', sentAt: '2026-09-06T09:02:00.000Z' }, coord)).toThrow();
    const priv = domainRepository.create('ChatMessage', { dedupeKey: 'k-privado-3', kind: 'Privado', sender: sender.id, recipient: to.id, content: 'confirma a manobra?', sentAt: '2026-09-06T09:03:00.000Z', topic: 'chave' }, coord);
    expect(priv.kind).toBe('Privado');
  });

  it('a file name is corrected to its real extension, and a coordination-only file is invisible to the electrician', () => {
    expect(correctedFileName('rede.kml.kmz')).toBe('rede.kmz');
    expect(correctedFileName('  mapa.KML  ')).toBe('mapa.kml');
    const corrected = file({ fileName: 'rede_bebedouro.kml.kmz' });
    expect(corrected.fileName).toBe('rede_bebedouro.kmz');
    const restricted = file({ fileName: 'sigiloso.kmz', visibility: 'Somente coordenação' });
    const electrician: DomainActor = { id: 'acc-e', role: 'eletricista', subjectId: user({ uid: 'anon-56567878', displayName: 'Eletricista Teste' }).id, subjectEntity: 'AppUser' };
    const visible = domainRepository.list('MapFile', electrician).map(row => row.id);
    expect(visible).toContain(corrected.id);
    expect(visible).not.toContain(restricted.id);
    expect(() => domainRepository.get('MapFile', restricted.id, electrician)).toThrow();
  });
});
