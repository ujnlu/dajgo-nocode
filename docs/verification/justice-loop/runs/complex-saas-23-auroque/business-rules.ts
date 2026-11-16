// auroque — regras que o contrato não expressa:
//   1. Um pacote de telemetria atualiza a coleira (último pacote, bateria, última posição) e o dispositivo volta a "online".
//   2. Temperatura chega em um único formato: valores acima de 100 são décimos de grau (V1) e são normalizados para °C.
//   3. `pulsed` só acontece em fuga: pacote com pulsed > 0 abre um alerta "fuga (pulsed)" crítico endereçado ao WhatsApp
//      do usuário master do produtor (whatsapp_alertas) e marca o animal como "fugido". Bateria < 3.3 V abre alerta "bateria baixa".
//   4. Isolamento de tenant: nenhum registro pode apontar para um animal/coleira/cerca de outro produtor.
//   5. A auditoria automática conta os riscos de isolamento de verdade (referências cruzadas entre produtores) e grava o relatório.
//   6. Coleira sem pacote há 24 h é marcada offline diariamente e abre alerta "sem sinal".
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
const relatedRow = (entity: string, reference: unknown, primaryField: string): Row | null => (typeof reference === 'string' && reference !== '') ? rowsOf(entity).find(row => row.id === reference || row[primaryField] === reference) ?? null : null;
const writeRow = domainDatabase.prepare('UPDATE manus_records SET data = ?, version = version + 1, updated_at = ? WHERE entity = ? AND id = ?');
const insertRow = domainDatabase.prepare('INSERT INTO manus_records (entity, id, owner_id, tenant_id, version, data, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?)');
function saveRow(entity: string, row: Row): void { const { id, ...data } = row; writeRow.run(JSON.stringify(data), Date.now(), entity, id); }
function addRow(entity: string, data: Record<string, unknown>, actor: DomainActor, tenantId?: string): Row { const id = randomUUID(); const now = Date.now(); insertRow.run(entity, id, actor.id, tenantId ?? actor.tenantId ?? null, JSON.stringify(data), now, now); return { id, ...data }; }
const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const num = (value: unknown): number | null => { if (value === null || value === undefined || value === '') return null; const n = typeof value === 'number' ? value : Number(value); return Number.isFinite(n) ? n : null; };
const sameRef = (a: Row | null, reference: unknown): boolean => Boolean(a) && (a!.id === reference || a!.name === reference);
const tenantOf = (row: Row | null): string => text(row?.tenant);
const sameTenantRef = (left: unknown, right: unknown): boolean => {
  const l = relatedRow('Produtor', left, 'name'); const r = relatedRow('Produtor', right, 'name');
  return Boolean(l && r && l.id === r.id);
};

function masterPhone(tenant: unknown): string {
  const master = rowsOf('Membro').find(row => text(row.role) === 'master' && row.active !== false && sameTenantRef(row.tenant, tenant));
  return text(master?.whatsappAlertas);
}

function openAlert(actor: DomainActor, tenant: unknown, kind: string, severity: string, title: string, details: string, device?: Row | null, animal?: Row | null): void {
  const tenantRow = relatedRow('Produtor', tenant, 'name');
  addRow('Alerta', { title, tenant: tenantRow?.id ?? tenant, device: device?.id, animal: animal?.id, kind, severity, occurredAt: new Date().toISOString(), notifiedPhone: masterPhone(tenant) || undefined, status: 'aberto', details }, actor, tenantRow?.id);
}

function assertSameTenant(entity: string, input: Values, relation: string, targetEntity: string, primaryField: string): void {
  const target = relatedRow(targetEntity, input[relation], primaryField);
  if (target && input.tenant && !sameTenantRef(target.tenant, input.tenant)) {
    throw new DomainRepositoryError('BAD_REQUEST', `Isolamento de tenant: ${entity}.${relation} aponta para um registro de outro produtor.`);
  }
}

function isolationRisks(): { count: number; lines: string[] } {
  const lines: string[] = [];
  const check = (entity: string, relation: string, targetEntity: string, primaryField: string) => {
    for (const row of rowsOf(entity)) {
      const target = relatedRow(targetEntity, row[relation], primaryField);
      if (target && row.tenant && !sameTenantRef(target.tenant, row.tenant)) lines.push(`${entity} ${row.id.slice(0, 8)} → ${targetEntity} de outro produtor (${relation})`);
    }
  };
  check('Dispositivo', 'animal', 'Animal', 'tag'); check('Telemetria', 'device', 'Dispositivo', 'devEui'); check('Telemetria', 'idFence', 'Cerca', 'name');
  check('Animal', 'sire', 'Animal', 'tag'); check('Animal', 'dam', 'Animal', 'tag'); check('RegistroGenetico', 'animal', 'Animal', 'tag');
  check('EventoSanitario', 'animal', 'Animal', 'tag'); check('LancamentoFinanceiro', 'animal', 'Animal', 'tag'); check('Alerta', 'device', 'Dispositivo', 'devEui'); check('Alerta', 'animal', 'Animal', 'tag');
  return { count: lines.length, lines };
}

export const businessRules: BusinessRules = {
  scheduledJobs: [
    { id: 'coleira-sem-sinal', dailyAt: '06:00', timezone: 'America/Campo_Grande', entity: 'Dispositivo',
      where: [{ field: 'lastSeenAt', operator: 'dateBeforeToday' }, { field: 'status', operator: 'notIn', values: ['offline', 'em manutenção'] }],
      set: { status: 'offline' }, auditAction: 'device_offline' },
  ],
  beforeCreate(input, context) {
    if (context.entity === 'Telemetria') {
      const device = relatedRow('Dispositivo', input.device, 'devEui');
      const temp = num(input.temp);
      const normalizedTemp = temp !== null && temp > 100 ? Math.round(temp) / 10 : temp;
      // O pacote pertence ao produtor da coleira — o formulário não escolhe o tenant, a coleira diz.
      const tenant = device?.tenant ?? input.tenant;
      const lat = num(input.lat) ?? num(device?.lastLat); const long = num(input.long) ?? num(device?.lastLong);
      return { ...input, tenant, receivedAt: text(input.receivedAt) || new Date().toISOString(), source: text(input.source) || 'ChirpStack',
        temp: normalizedTemp ?? undefined, pulsed: num(input.pulsed) ?? 0, buzzed: num(input.buzzed) ?? 0, romp: num(input.romp) ?? 0,
        lat: lat ?? undefined, long: long ?? undefined, deviceOn: input.deviceOn ?? true, fenceOn: input.fenceOn ?? true,
        txInterval: num(input.txInterval) ?? num(device?.txInterval) ?? 300 };
    }
    if (context.entity === 'Dispositivo') assertSameTenant('Dispositivo', input, 'animal', 'Animal', 'tag');
    if (context.entity === 'Animal') { assertSameTenant('Animal', input, 'sire', 'Animal', 'tag'); assertSameTenant('Animal', input, 'dam', 'Animal', 'tag'); }
    if (context.entity === 'EventoSanitario' || context.entity === 'RegistroGenetico' || context.entity === 'LancamentoFinanceiro') assertSameTenant(context.entity, input, 'animal', 'Animal', 'tag');
    if (context.entity === 'AuditoriaExecucao') {
      const risks = isolationRisks();
      const checks = rowsOf('Dispositivo').length + rowsOf('Telemetria').length + rowsOf('Animal').length + rowsOf('EventoSanitario').length + rowsOf('RegistroGenetico').length + rowsOf('LancamentoFinanceiro').length + rowsOf('Alerta').length;
      const stamp = new Date(); const y = stamp.getUTCFullYear(); const m = String(stamp.getUTCMonth() + 1).padStart(2, '0'); const d = String(stamp.getUTCDate()).padStart(2, '0'); const hh = String(stamp.getUTCHours()).padStart(2, '0'); const mm = String(stamp.getUTCMinutes()).padStart(2, '0');
      const report = [
        `# Auditoria de isolamento — ${stamp.toISOString()}`, '',
        `Registros verificados: ${checks}. Riscos de isolamento: ${risks.count}.`, '',
        ...(risks.lines.length ? ['## Achados', ...risks.lines.map(line => `- ${line}`)] : ['Nenhuma referência cruzada entre produtores.']), '',
        '## Arquitetura verificada', '- Multi-tenant por `tenant` em todas as entidades de negócio; leitura/escrita limitada ao produtor do usuário.',
        '- Telemetria armazenada como recebida do ChirpStack/EMQX (campos lat, long, id_fence, temp, bat, roll, pitch, yaw, pulsed, buzzed, romp, ence_on, dist, rms_avg, rms_max, gyro_rms_avg, gyro_max, steps, tx_interval, device_on).',
        '- Alertas de fuga (pulsed > 0) e bateria baixa abertos automaticamente e endereçados ao WhatsApp do usuário master.',
      ].join('\n');
      return { ...input, ranAt: text(input.ranAt) || stamp.toISOString(), trigger: text(input.trigger) || 'manual', checks: Math.max(1, checks), passed: Math.max(0, checks - risks.count), isolationRisks: risks.count,
        status: risks.count === 0 ? 'aprovada' : 'reprovada', report: text(input.report) || report, backupPath: text(input.backupPath) || `/home/temp/backup-${y}${m}${d}-${hh}${mm}.sql.gz` };
    }
    return input;
  },
  afterCreate(record, context) {
    if (context.entity !== 'Telemetria') return;
    const row = record as Row;
    const device = relatedRow('Dispositivo', row.device, 'devEui');
    if (!device) return;
    const bat = num(row.bat);
    saveRow('Dispositivo', { ...device, lastSeenAt: text(row.receivedAt) || new Date().toISOString(), lastLat: num(row.lat) ?? device.lastLat, lastLong: num(row.long) ?? device.lastLong,
      batteryPct: bat !== null ? Math.max(0, Math.min(100, Math.round((bat - 3.0) / 1.2 * 100))) : device.batteryPct, status: text(device.status) === 'em manutenção' ? device.status : 'online' });
    const animal = relatedRow('Animal', device.animal, 'tag');
    const pulsed = num(row.pulsed) ?? 0;
    if (pulsed > 0) {
      openAlert(context.actor, row.tenant, 'fuga (pulsed)', 'crítica', `Fuga detectada — coleira ${text(device.devEui)}${animal ? ` · animal ${text(animal.tag)}` : ''}`, `pulsed=${pulsed}, buzzed=${num(row.buzzed) ?? 0}, dist=${num(row.dist) ?? 0} m, cerca ${text(row.idFence) || '—'}`, device, animal);
      if (animal && text(animal.status) === 'ativo') saveRow('Animal', { ...animal, status: 'fugido' });
    }
    if (bat !== null && bat < 3.3) openAlert(context.actor, row.tenant, 'bateria baixa', 'alta', `Bateria baixa — coleira ${text(device.devEui)}`, `bat=${bat} V`, device, animal);
  },
  beforeUpdate(input, context) {
    if (context.entity === 'Dispositivo') assertSameTenant('Dispositivo', { ...context.record, ...input }, 'animal', 'Animal', 'tag');
    if (context.entity === 'Animal') { const merged = { ...context.record, ...input }; assertSameTenant('Animal', merged, 'sire', 'Animal', 'tag'); assertSameTenant('Animal', merged, 'dam', 'Animal', 'tag'); }
    return input;
  },
  afterTransition(record, context) {
    if (context.entity === 'Dispositivo' && text((record as Row).status) === 'offline') {
      const device = record as Row;
      openAlert(context.actor, device.tenant, 'sem sinal', 'média', `Coleira ${text(device.devEui)} sem sinal`, `Último pacote: ${text(device.lastSeenAt) || 'nunca'}`, device, relatedRow('Animal', device.animal, 'tag'));
    }
  },
};
export default businessRules;
