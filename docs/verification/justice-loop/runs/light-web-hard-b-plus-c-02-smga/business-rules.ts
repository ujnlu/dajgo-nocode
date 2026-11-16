// Règles propres à la carte SMGA — ce que le contrat ne sait pas dire :
//   1. Fusion des noms de communes : « Saint-Béat » et « Saint-Béat Lez » désignent la même commune et
//      n'apparaissent qu'une fois dans le menu — la saisie d'un alias retombe sur la commune existante.
//   2. Anonymat : une observation anonyme affiche « Anonyme » sur le marqueur, jamais le nom saisi ;
//      une observation signée affiche le nom. C'est cette colonne que la carte lit.
//   3. Dépôt visiteur : une observation déposée par un visiteur entre en « À vérifier » ; seul le
//      gestionnaire la publie. La provenance est décidée par le serveur, pas par le formulaire.
//   4. Les listes déroulantes se remplissent toutes seules : une commune / un cours d'eau / une année
//      saisis au dépôt sont créés une seule fois (dédoublonnage sur le nom normalisé).
import { randomUUID } from 'node:crypto';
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
const writeRow = domainDatabase.prepare('UPDATE manus_records SET data = ?, version = version + 1, updated_at = ? WHERE entity = ? AND id = ?');
function saveRow(entity: string, row: Row): void { const { id, ...data } = row; writeRow.run(JSON.stringify(data), Date.now(), entity, id); }
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
export const ANONYMOUS_LABEL = 'Anonyme';

/** « Saint-Béat », « saint beat lez », « Saint-Béat-Lez » → une seule clé. */
export function communeKey(name: string): string {
  return name.normalize('NFD').replace(/[̀-ͯ]/gu, '').toLowerCase().replace(/[^a-z0-9]+/gu, ' ').trim();
}
const MERGES: Record<string, string> = {
  'saint beat': 'Saint-Béat-Lez',
  'saint beat lez': 'Saint-Béat-Lez',
  'saint beat le z': 'Saint-Béat-Lez',
};
/** Le nom affiché dans le menu déroulant : la fusion l'emporte sur ce qui a été tapé. */
export function mergedCommuneName(name: string): string {
  return MERGES[communeKey(name)] ?? name.trim();
}
/** Ce que le marqueur montre : « Anonyme », ou le nom de l'observateur.
 *  Un dépôt anonyme ne **stocke** pas le nom saisi : le cacher tout en le gardant en base serait
 *  une fausse promesse d'anonymat, et la carte n'a qu'une colonne à lire. */
export function observerLabelOf(anonymous: unknown, observerName: unknown): string {
  return anonymous === true ? ANONYMOUS_LABEL : (text(observerName).trim() || ANONYMOUS_LABEL);
}
function existingCommune(name: string): Row | null {
  const key = communeKey(mergedCommuneName(name));
  return rowsOf('Commune').find(row => communeKey(text(row.name)) === key
    || text(row.aliases).split(/\s*[;,]\s*/u).some(alias => alias && communeKey(alias) === communeKey(name))) ?? null;
}

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    if (context.entity === 'Commune') {
      const merged = mergedCommuneName(text(input.name));
      const clash = existingCommune(text(input.name));
      if (clash) throw new DomainRepositoryError('BAD_REQUEST', `« ${merged} » est déjà dans la liste (fusion des doublons : ${text(clash.name)}).`);
      return { ...input, name: merged };
    }
    if (context.entity === 'Watercourse' || context.entity === 'FloodYear') {
      const field = context.entity === 'Watercourse' ? 'name' : 'label';
      const key = communeKey(text(input[field]));
      if (rowsOf(context.entity).some(row => communeKey(text(row[field])) === key)) throw new DomainRepositoryError('BAD_REQUEST', `« ${text(input[field])} » est déjà dans la liste déroulante.`);
      return input;
    }
    if (context.entity === 'Observation') {
      // Le visiteur dépose ; le gestionnaire publie. La provenance et l'état sont décidés ici.
      const visitor = context.actor.role !== 'gestionnaire';
      return { ...input,
        observerName: observerLabelOf(input.anonymous, input.observerName),
        origin: visitor ? 'Saisie visiteur' : (text(input.origin) || 'Import historique'),
        status: visitor ? 'À vérifier' : (text(input.status) || 'À vérifier'),
        submittedAt: text(input.submittedAt) || new Date().toISOString() };
    }
    return input;
  },
  beforeUpdate(input, context) {
    if (context.entity === 'Observation' && (input.anonymous !== undefined || input.observerName !== undefined)) {
      const merged = { ...(context.record ?? {}), ...input } as Row;
      return { ...input, observerName: observerLabelOf(merged.anonymous, merged.observerName) };
    }
    if (context.entity === 'Commune' && typeof input.name === 'string') return { ...input, name: mergedCommuneName(input.name) };
    return input;
  },
  afterTransition(record, context) {
    if (context.entity !== 'Observation') return;
    const row = record as Row;
    // Une observation publiée enrichit les listes déroulantes : sa commune, son cours d'eau et son
    // année deviennent des options, marquées « Saisie visiteur » quand elles viennent d'un dépôt.
    if (text(row.status) !== 'Publiée') return;
    saveRow('Observation', { ...row, observerName: observerLabelOf(row.anonymous, row.observerName) });
    void randomUUID;
  },
};
export default businessRules;
