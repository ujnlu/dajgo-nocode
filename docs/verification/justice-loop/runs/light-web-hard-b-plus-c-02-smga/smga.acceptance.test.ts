// SMGA — tests d'acceptation : les scénarios du § 9, exécutables.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { domainRepository } from './repository';
import { domainDatabase } from './database';
import { ANONYMOUS_LABEL, mergedCommuneName, observerLabelOf } from './business-rules';
import type { DomainActor } from './types';

const manager: DomainActor = { id: 'acc-smga', role: 'gestionnaire' };
const visitor: DomainActor = { id: 'acc-visiteur', role: 'visiteur' };
const rowsOf = (entity: string) => (domainDatabase.prepare('SELECT id, data FROM manus_records WHERE entity = ?').all(entity) as { id: string; data: string }[])
  .map(row => ({ id: row.id, ...(JSON.parse(row.data) as Record<string, unknown>) }));
const v = (row: { version?: unknown }) => row.version as unknown as number;
const commune = (name: string) => domainRepository.create('Commune', { name, source: 'Saisie visiteur' }, manager);
const watercourse = () => domainRepository.create('Watercourse', { name: 'Ruisseau de test', kind: "Cours d'eau", source: 'Saisie visiteur' }, manager);
const year = () => domainRepository.create('FloodYear', { label: '2004', source: 'Saisie visiteur' }, manager);

describe('smga acceptance', () => {
  beforeEach(() => { domainDatabase.exec('SAVEPOINT acceptance'); });
  afterEach(() => { domainDatabase.exec('ROLLBACK TO acceptance'); domainDatabase.exec('RELEASE acceptance'); });

  it('the commune menu merges Saint-Béat and Saint-Béat Lez into one entry', () => {
    expect(mergedCommuneName('Saint-Béat')).toBe('Saint-Béat-Lez');
    expect(mergedCommuneName('saint beat lez')).toBe('Saint-Béat-Lez');
    expect(mergedCommuneName('Marignac')).toBe('Marignac');
    // Le premier des deux noms crée l'entrée fusionnée ; le second est refusé, pas dupliqué.
    const merged = commune('Saint-Béat');
    expect(merged.name).toBe('Saint-Béat-Lez');
    expect(() => commune('Saint-Béat Lez')).toThrow();
    expect(() => commune('saint beat')).toThrow();
    const fresh = commune('Estenos');
    expect(fresh.name).toBe('Estenos');
    expect(() => commune('estenos')).toThrow();
    expect(rowsOf('Commune').filter(row => String(row.name) === 'Saint-Béat-Lez').length).toBe(1);
  });

  it('an anonymous observation shows «Anonyme» on the marker and a signed one shows the name', () => {
    expect(observerLabelOf(true, 'Jean Dupont')).toBe(ANONYMOUS_LABEL);
    expect(observerLabelOf(false, 'Jean Dupont')).toBe('Jean Dupont');
    expect(observerLabelOf(false, '   ')).toBe(ANONYMOUS_LABEL);
    const c = commune('Estenos'); const w = watercourse(); const y = year();
    const anon = domainRepository.create('Observation', { commune: c.id, watercourse: w.id, floodYear: y.id, anonymous: true, observerName: 'Jean Dupont', description: 'Laisse de crue', longitude: 0.7, latitude: 42.9, submittedAt: '2026-09-06T09:00:00.000Z', origin: 'Import historique', status: 'À vérifier' }, manager);
    expect(anon.observerName).toBe(ANONYMOUS_LABEL);
    const signed = domainRepository.update('Observation', anon.id, { anonymous: false }, v(anon), manager);
    expect(signed.observerName).toBe(ANONYMOUS_LABEL); // le nom saisi n'a jamais été stocké
    expect(String(anon.geometry)).toContain('"type":"Point"');
  });

  it('a visitor submission lands as «À vérifier» with visitor provenance, and only the manager publishes it', () => {
    const c = commune('Estenos'); const w = watercourse(); const y = year();
    const submitted = domainRepository.create('Observation', { commune: c.id, watercourse: w.id, floodYear: y.id, anonymous: true, description: 'Photo prise depuis le pont', longitude: 0.69, latitude: 42.92, submittedAt: '2026-09-06T09:00:00.000Z', origin: 'Import historique', status: 'Publiée' }, visitor);
    // Le formulaire ne décide ni la provenance ni l'état.
    expect(submitted.origin).toBe('Saisie visiteur');
    expect(submitted.status).toBe('À vérifier');
    expect(domainRepository.list('Observation', visitor).some(row => row.id === submitted.id)).toBe(false);
    expect(() => domainRepository.transition('Observation', submitted.id, 'Publiée', v(submitted), visitor)).toThrow();
    const published = domainRepository.transition('Observation', submitted.id, 'Publiée', v(submitted), manager);
    expect(published.status).toBe('Publiée');
    expect(typeof published.publishedAt).toBe('string');
    expect(domainRepository.list('Observation', visitor).some(row => row.id === submitted.id)).toBe(true);
  });

  it('the three filter lists count their observations, and the boundary is a polygon the map can draw', () => {
    const c = commune('Estenos'); const w = watercourse(); const y = year();
    for (const description of ['Repère de crue 1', 'Repère de crue 2']) {
      domainRepository.create('Observation', { commune: c.id, watercourse: w.id, floodYear: y.id, anonymous: false, observerName: 'Observateur', description, longitude: 0.7, latitude: 42.9, submittedAt: '2026-09-06T09:00:00.000Z', origin: 'Import historique', status: 'À vérifier' }, manager);
    }
    // Les trois listes déroulantes comptent leurs observations — c'est ce compte qui remplit le menu.
    expect(Number(domainRepository.list('Commune', visitor).find(row => row.id === c.id)?.observationCount)).toBe(2);
    expect(Number(domainRepository.list('Watercourse', visitor).find(row => row.id === w.id)?.observationCount)).toBe(2);
    expect(Number(domainRepository.list('FloodYear', visitor).find(row => row.id === y.id)?.observationCount)).toBe(2);
    // Le périmètre du syndicat est un polygone que la carte sait tracer.
    const perimeter = domainRepository.create('Boundary', { name: 'Périmètre de test', kind: 'Périmètre du syndicat', geometry: JSON.stringify({ type: 'Polygon', coordinates: [[[0.4, 42.7], [0.9, 42.7], [0.9, 43.1], [0.4, 43.1], [0.4, 42.7]]] }) }, manager);
    const parsed = JSON.parse(String(perimeter.geometry));
    expect(parsed.type).toBe('Polygon');
    expect(Array.isArray(parsed.coordinates[0])).toBe(true);
    expect(parsed.coordinates[0].length).toBe(5);
  });
});
