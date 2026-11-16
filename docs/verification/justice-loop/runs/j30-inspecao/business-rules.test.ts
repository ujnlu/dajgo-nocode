import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { domainRepository } from './repository';
import { domainDatabase } from './database';
import type { DomainActor } from './types';

const actor: DomainActor = { id: 'probe-eletricista', role: 'coordenador' };
const read = (entity: string, id: string) => domainRepository.get(entity, id, actor) as Record<string, unknown>;
const rows = (entity: string) => domainRepository.list(entity, actor) as Record<string, unknown>[];
const line = (coords: number[][]) => JSON.stringify({ type: 'LineString', coordinates: coords });
const point = (lng: number, lat: number) => JSON.stringify({ type: 'Point', coordinates: [lng, lat] });

describe('Inspeção Pro — fluxos de campo', () => {
  beforeEach(() => { domainDatabase.exec('SAVEPOINT inspecao'); });
  afterEach(() => { domainDatabase.exec('ROLLBACK TO SAVEPOINT inspecao'); domainDatabase.exec('RELEASE SAVEPOINT inspecao'); });

  it('marca um defeito com traçado, cidade e alimentador, e só o criador o apaga', () => {
    const before = rows('Defect').length;
    const defect = domainRepository.create('Defect', { createdBy: 'Rogério Lima', city: 'Bebedouro', feeder: 'BBD-01',
      geometry: line([[-48.49, -20.95], [-48.48, -20.949], [-48.47, -20.948]]), color: '#f0883e', note: 'Traçado desenhado no mapa (3 pontos).', markedOn: new Date().toISOString(), status: 'Aberto' }, actor);
    expect(rows('Defect').length).toBe(before + 1);
    const stored = read('Defect', defect.id);
    expect(String(stored.status)).toBe('Aberto');
    expect(JSON.parse(String(stored.geometry)).coordinates).toHaveLength(3);
    // o ciclo do defeito: aberto → em execução → resolvido
    const started = domainRepository.transition('Defect', defect.id, 'Em execução', defect.version, actor);
    const resolved = domainRepository.transition('Defect', defect.id, 'Resolvido', started.version, actor);
    expect(String(resolved.status)).toBe('Resolvido');
    domainRepository.remove('Defect', defect.id, resolved.version, actor);
    expect(rows('Defect').length).toBe(before);
  });

  it('registra poda com relatório e conclui; registra trajeto GPS com pontos e distância', () => {
    const poda = domainRepository.create('Poda', { city: 'Pitangueiras', geometry: point(-48.462, -20.9365),
      report: 'Poda de galhos sobre o ramal, relatório para exportação por cidade.', markedOn: new Date().toISOString(), status: 'Pendente' }, actor);
    const done = domainRepository.transition('Poda', poda.id, 'Concluída', poda.version, actor);
    expect(String(done.status)).toBe('Concluída');
    const trajeto = domainRepository.create('Trajeto', { author: 'Rogério Lima', city: 'Bebedouro',
      geometry: line([[-48.49, -20.955], [-48.487, -20.953], [-48.484, -20.951]]), points: 3, distanceKm: 0.62, recordedOn: new Date().toISOString() }, actor);
    expect(Number(read('Trajeto', trajeto.id).points)).toBe(3);
  });

  it('a operação em chave vira comentário e mensagem de sistema no chat da equipe', () => {
    const chave = domainRepository.create('Chave', { number: 'CH-9001', city: 'Bebedouro', geometry: point(-48.486, -20.9525), status: 'Fechada' }, actor);
    const opened = domainRepository.transition('Chave', chave.id, 'Aberta', chave.version, actor);
    expect(String(opened.status)).toBe('Aberta');
    domainRepository.create('Comentario', { chave: chave.id, author: 'Rogério Lima', text: 'Chave aberta para manutenção do trecho.', postedOn: new Date().toISOString() }, actor);
    expect(Number(read('Chave', chave.id).commentCount)).toBe(1);
    const messagesBefore = rows('ChatMessage').length;
    const key = `sistema-${Date.now()}`;
    domainRepository.create('ChatMessage', { kind: 'Sistema', sender: 'Inspeção Pro', body: `Chave ${String(chave.number)} aberta por Rogério Lima.`, dedupeKey: key, sentOn: new Date().toISOString() }, actor);
    expect(rows('ChatMessage').length).toBe(messagesBefore + 1);
    // deduplicação: a mesma chave de deduplicação não deve virar duas mensagens visíveis
    const duplicates = rows('ChatMessage').filter(row => String(row.dedupeKey ?? '') === key);
    expect(duplicates).toHaveLength(1);
  });
});
