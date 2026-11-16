// Regras próprias do Inspeção Pro — o que o contrato não sabe dizer:
//   1. Status NA/NF sai da descrição do KML: um `Placemark` cuja descrição traz NA/NF entra já classificado;
//      sem nenhum dos dois o equipamento fica «Desconhecida» e o app pede correção manual.
//   2. Defeito na rede: só o criador apaga (o contrato já diz isso) e todo defeito nasce no tópico MQTT
//      `inspecao_pro_podas_bebedouro_oficial/defeito_rede`, com a cor laranja e o traçado obrigatório em GeoJSON.
//   3. Chat: a chave de deduplicação é `remetenteId + timestampCliente` e é única — a mesma mensagem chegando
//      pelos dois canais (MQTT e persistência) entra uma vez só. Mensagem privada exige destinatário; pública não o aceita.
//   4. Arquivo KML/KMZ: o nome é corrigido para a extensão real e um arquivo «Somente coordenação» nunca aparece
//      para o eletricista (isso é autorização, declarada no contrato).
import { DomainRepositoryError } from './error';
import { domainDatabase } from './database';
import type { DomainActor, StoredDomainRecord } from './types';
import type { MutationAuthorizationContext } from './mutation-authorization';
import type { ScheduledJob } from './scheduled-job-types';
export type { ScheduledJob } from './scheduled-job-types';
export { DomainRepositoryError };
export type BusinessRuleContext = { readonly entity: string; readonly actor: DomainActor; readonly record?: StoredDomainRecord; readonly to?: string; readonly values?: Readonly<Record<string, unknown>>; };
type Values = Record<string, unknown>;
export type BusinessRules = {
  readonly scheduledJobs?: readonly ScheduledJob[];
  authorizeMutation?(context: MutationAuthorizationContext): boolean;
  beforeCreate?(input: Values, context: BusinessRuleContext): Values | void;
  afterCreate?(record: StoredDomainRecord, context: BusinessRuleContext): void;
  beforeUpdate?(input: Values, context: BusinessRuleContext): Values | void;
  afterUpdate?(record: StoredDomainRecord, context: BusinessRuleContext): undefined;
  afterRemove?(record: StoredDomainRecord, context: BusinessRuleContext): undefined;
  afterDelete?(record: StoredDomainRecord, context: BusinessRuleContext): void;
  beforeTransition?(context: BusinessRuleContext): void;
  afterTransition?(record: StoredDomainRecord, context: BusinessRuleContext): void;
};
type Row = { id: string } & Record<string, unknown>;
const rowsOf = (entity: string): Row[] => (domainDatabase.prepare('SELECT id, data FROM manus_records WHERE entity = ?').all(entity) as { id: string; data: string }[]).map(row => ({ ...(JSON.parse(row.data) as Record<string, unknown>), id: row.id }));
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
export const MQTT_ROOT = 'inspecao_pro_podas_bebedouro_oficial';

/** NA/NF lidos da descrição do KML; sem nenhum dos dois o equipamento fica por classificar. */
export function statusFromDescription(description: string): 'NA (aberta)' | 'NF (fechada)' | 'Desconhecida' {
  const upper = description.toUpperCase();
  const na = /(?:^|[^A-Z])NA(?:[^A-Z]|$)/u.test(upper);
  const nf = /(?:^|[^A-Z])NF(?:[^A-Z]|$)/u.test(upper);
  if (na && !nf) return 'NA (aberta)';
  if (nf && !na) return 'NF (fechada)';
  return 'Desconhecida';
}

/** A extensão real do arquivo manda: `rede.kml.kmz` vira `rede.kmz`. */
export function correctedFileName(fileName: string): string {
  const match = /\.(kml|kmz)$/iu.exec(fileName.trim());
  if (!match) return `${fileName.trim().replace(/\.+$/u, '')}.kml`;
  const stem = fileName.trim().slice(0, match.index).replace(/\.(kml|kmz)$/iu, '');
  return `${stem}.${match[1].toLowerCase()}`;
}

function geometryIsValid(value: unknown): boolean {
  try {
    const parsed = JSON.parse(text(value));
    return typeof parsed === 'object' && parsed !== null && typeof (parsed as { type?: unknown }).type === 'string'
      && Array.isArray((parsed as { coordinates?: unknown }).coordinates);
  } catch { return false; }
}

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    if (context.entity === 'Device') {
      const declared = text(input.status);
      const derived = statusFromDescription(text(input.description));
      // O que o operador escolheu vale; sem escolha (ou escolhendo «Desconhecida») a descrição decide.
      return { ...input, status: declared && declared !== 'Desconhecida' ? declared : derived };
    }
    if (context.entity === 'MapFile') return { ...input, fileName: correctedFileName(text(input.fileName)) };
    if (context.entity === 'DefectMarker') {
      if (!geometryIsValid(input.geometry)) throw new DomainRepositoryError('BAD_REQUEST', 'O traçado do defeito precisa ser um GeoJSON válido (LineString com coordenadas).');
      return { ...input, color: 'Laranja', mqttTopic: `${MQTT_ROOT}/defeito_rede` };
    }
    if (context.entity === 'ChatMessage') {
      const kind = text(input.kind);
      if (kind === 'Privado' && !input.recipient) throw new DomainRepositoryError('BAD_REQUEST', 'Uma mensagem privada precisa de destinatário.');
      if (kind !== 'Privado' && input.recipient) throw new DomainRepositoryError('BAD_REQUEST', 'Só mensagem privada tem destinatário.');
      const sentAt = text(input.sentAt) || new Date().toISOString();
      const key = text(input.dedupeKey) || `${text(input.sender)}-${Date.parse(sentAt) || Date.now()}`;
      if (rowsOf('ChatMessage').some(row => text(row.dedupeKey) === key)) throw new DomainRepositoryError('BAD_REQUEST', `Mensagem duplicada (chave ${key}) — os dois canais entregaram a mesma mensagem.`);
      return { ...input, dedupeKey: key, sentAt };
    }
    return input;
  },
  beforeUpdate(input, context) {
    if (context.entity === 'MapFile' && typeof input.fileName === 'string') return { ...input, fileName: correctedFileName(input.fileName) };
    if (context.entity === 'DefectMarker' && input.geometry !== undefined && !geometryIsValid(input.geometry)) throw new DomainRepositoryError('BAD_REQUEST', 'O traçado do defeito precisa ser um GeoJSON válido (LineString com coordenadas).');
    return input;
  },
};
export default businessRules;
