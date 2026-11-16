import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { requestedCapabilities } from './capability-plan.mjs';
import {
  buildSemanticProofLedger, semanticProofReport, semanticProofSummary,
} from './semantic-proof.mjs';

const readJson = file => readFile(file, 'utf8').then(JSON.parse).catch(() => null);

function allViews(app) {
  const views = [];
  const visit = list => {
    for (const view of list ?? []) {
      if (view?.id) views.push(view);
      visit(view?.views ?? view?.children);
    }
  };
  visit(app?.views);
  return views;
}

function rolesOf(app) {
  const declared = app?.roles ?? {};
  const map = !Array.isArray(declared) && declared?.roles ? declared.roles : declared;
  return Array.isArray(map)
    ? new Map(map.map(role => [role?.id ?? role?.name, role]).filter(([id]) => id))
    : new Map(Object.entries(map ?? {}));
}

function roleEntities(role) {
  const grants = role?.entities ?? role?.permissions ?? role?.grants ?? {};
  return new Set(Array.isArray(grants)
    ? grants.map(entry => entry?.entity ?? entry?.name).filter(Boolean)
    : Object.entries(grants).filter(([, value]) => value !== false && value != null)
      .map(([entity]) => entity));
}

function actionId(action) {
  return typeof action === 'string' ? action : action?.id ?? action?.name ?? action?.type ?? null;
}

// 这条需求要的是哪个**可执行结局**。
//
// 判据不在这里 —— 它在 `capability-plan.mjs` 的 `CAPABILITY_CLAUSES`,和装管线读的是同一份。
// 从前这里另有一张同形的正则表(`图片[^。；\n]{0,16}(?:识别|录入|解析)` 那一批,连 16 这个
// 自由参数都一样),于是同一句 PRD 两处判出两个答案:plan 装了 OCR 管线,这里却把这条需求
// 算到 `import.xlsx` 上,结果没有任何一行去问 OCR 到底跑不跑得起来。
//
// 两端的**消费方式**不同,这是设计:装管线要一个集合(一句话点名两样就装两样),而追溯矩阵
// 一行只挂一个 outcome。所以共享的是判据,选哪一条由这一端自己定 —— 下面这个顺序就是
// 「先证据最重的那条」:同一句话同时点名 OCR 与 XLSX 时,OCR 是那条更容易被漏掉、
// 也更需要被证明的管线。
//
// `export.xlsx` 不在这张单子上:`executableOutcome` 底下那四段证据(导入回读、PDF 签名、
// 发件外箱、服务端票据)没有一段是给导出用的,给它挂一个 outcome 等于凭空多一条判不出来的行。
// 它由 `capabilityPlan` 那一端负责装,追溯这边不认领 —— 这是**消费方式**的差别,不是判据的差别。
const OUTCOME_PRIORITY = Object.freeze([
  'import.ocr',
  'import.xlsx',
  'document.pdf',
  'integration.smtp',
  'integration.sms',
  'identity.idleExpiry',
]);

/** 这段需求文字归到哪条能力 —— 判据与装管线那一端共用,只有挑选策略是这边自己的。 */
export function outcomeCapabilityOf(text) {
  const requested = new Set(requestedCapabilities(text));
  return OUTCOME_PRIORITY.find(capability => requested.has(capability)) ?? null;
}

function executableOutcome(capability, app, views, plan) {
  if (!capability) return null;
  const enabled = new Set(plan?.capabilities ?? app?.capabilities ?? []);
  const integrations = app?.integrations ?? [];
  const integrationKind = capability.startsWith('integration.') ? capability.split('.')[1] : null;
  const declaration = integrationKind
    ? integrations.some(item => item?.kind === integrationKind)
    : capability === 'identity.idleExpiry'
      ? Number(app?.evalAccess?.idleMs) > 0
      : enabled.has(capability);
  const compiledModule = enabled.has(capability)
    || (integrationKind && declaration)
    || (capability === 'identity.idleExpiry' && declaration);
  const surface = capability.startsWith('import.')
    ? views.some(view => /list|table/i.test(String(view?.kind ?? view?.type ?? 'List')))
    : capability === 'document.pdf'
      ? views.some(view => /detail|list|table/i.test(String(view?.kind ?? view?.type ?? 'Detail')))
      : declaration;
  const staticGate = compiledModule;
  const runtimeEvidence = capability.startsWith('import.') ? 'validated-create-and-readback'
    : capability === 'document.pdf' ? 'application-pdf-signature'
      : capability.startsWith('integration.') ? 'transactional-outbox-attempt'
        : 'server-ticket-resolution';
  return {
    capability,
    declaration,
    compiledModule,
    surface,
    staticGate,
    runtimeEvidence,
    status: declaration && compiledModule && surface && staticGate ? 'executable' : 'blocked',
  };
}

/** Build a reviewable requirement → contract/evidence matrix without re-parsing prose. */
export function requirementTrace(requirements = [], definition = {}, evidence = {}) {
  const app = definition?.app ?? definition;
  const capabilityPlan = definition?.capabilityPlan ?? definition?.__capabilityPlan ?? {};
  const entities = new Map((app?.entities ?? []).filter(entity => entity?.name)
    .map(entity => [entity.name, entity]));
  const views = allViews(app);
  const viewById = new Map(views.map(view => [view.id, view]));
  const actions = new Map((app?.actions ?? []).map(action => [actionId(action), action])
    .filter(([id]) => id));
  const roles = rolesOf(app);

  const keyExists = key => {
    const [kind, value = ''] = String(key).split(':', 2);
    if (kind === 'auth') return value === 'primary' && Boolean(
      (app?.evalAccess?.accounts?.length
        && (app.evalAccess.passcode || app.evalAccess.passcodeHash))
      || app?.authentication?.provider || app?.authentication?.providers?.length
      || (app?.auth?.enabled
        && (app.auth.providers?.length || app.auth.loginRequired)));
    if (kind === 'entity') return entities.has(value);
    if (kind === 'view') return viewById.has(value);
    if (kind === 'action') {
      if (actions.has(value)) return true;
      // 映射器把一个视图上的 CRUD 动词写成 `action:<Entity>.<verb>`（`action:Job.create`），而视图自己
      // 声明的是裸动词 `["create", "update"]`。此前这里只比裸 id，于是每个产品里凡是落到「新建」上的
      // 需求都被记成 missing-contract —— 盘点在库的 4 份产物：JobbrLink 8 条、Digital-Platform 16 条、
      // XITT 1 条、Farma B2B 10 条，全是同一把键。契约声明了、页面画了、按钮能点，只有这一行不认。
      // 一个 `<Entity>.<verb>` 键在「该实体的某个视图声明了这个动词」时存在；显式命令仍按 id 比。
      const dot = value.indexOf('.');
      const entityName = dot > 0 ? value.slice(0, dot) : null;
      const verb = dot > 0 ? value.slice(dot + 1) : value;
      return views.some(view => (view.actions ?? []).some(action => {
        const id = actionId(action);
        return id === value || (entityName !== null && view.entity === entityName && id === verb);
      }));
    }
    if (kind === 'role') return roles.has(value);
    if (kind === 'field') {
      const [entity, field] = value.split('.', 2);
      return (entities.get(entity)?.fields ?? []).some(candidate => candidate?.name === field);
    }
    return false;
  };

  const ledger = buildSemanticProofLedger(requirements, definition, evidence);
  const proofById = new Map(ledger.requirements.map(row => [row.id, row]));
  const rows = (requirements ?? [])
    .filter(requirement => (requirement?.source ?? 'user') === 'user')
    .map((requirement, index) => {
      const contractKeys = [...new Set(requirement?.contractKeys ?? [])].map(String);
      const missingContractKeys = contractKeys.filter(key => !keyExists(key));
      const explicitViews = contractKeys.filter(key => key.startsWith('view:'))
        .map(key => key.slice('view:'.length));
      const relatedEntities = new Set(contractKeys.filter(key => key.startsWith('entity:'))
        .map(key => key.slice('entity:'.length)));
      for (const viewId of explicitViews) {
        const view = viewById.get(viewId);
        for (const entity of [view?.entity, ...(view?.entities ?? [])].filter(Boolean)) {
          relatedEntities.add(entity);
        }
      }
      const surfaces = views.filter(view => explicitViews.includes(view.id)
        || [view?.entity, ...(view?.entities ?? [])].some(entity => relatedEntities.has(entity)))
        .map(view => ({ viewId: view.id, route: view.route ?? view.path ?? `/${view.id}` }));
      const relatedActions = new Set(contractKeys.filter(key => key.startsWith('action:'))
        .map(key => key.slice('action:'.length)));
      for (const view of surfaces.map(surface => viewById.get(surface.viewId)).filter(Boolean)) {
        for (const action of view.actions ?? []) {
          const id = actionId(action);
          if (id) relatedActions.add(id);
        }
      }
      for (const [id, action] of actions) {
        if (relatedEntities.has(action?.entity)) relatedActions.add(id);
      }
      const relatedRoles = [...roles]
        .filter(([, role]) => [...relatedEntities].some(entity => roleEntities(role).has(entity)))
        .map(([role]) => role).sort();
      for (const key of contractKeys.filter(key => key.startsWith('role:'))) {
        if (roles.has(key.slice('role:'.length))) relatedRoles.push(key.slice('role:'.length));
      }
      const outcome = executableOutcome(outcomeCapabilityOf(requirement?.text), app, views, capabilityPlan);
      const id = requirement?.id ?? `requirement-${index + 1}`;
      const proof = proofById.get(id);
      return {
        id,
        text: String(requirement?.text ?? ''),
        expected: String(requirement?.text ?? ''),
        status: outcome?.status ?? (contractKeys.length === 0
          ? 'unmapped'
          : missingContractKeys.length > 0 ? 'missing-contract' : 'mapped'),
        contractKeys,
        ...(missingContractKeys.length > 0 ? { missingContractKeys } : {}),
        surfaces,
        roles: [...new Set(relatedRoles)].sort(),
        actions: [...relatedActions].sort(),
        evidence: contractKeys.filter(keyExists).map(key => `contract:${key}`),
        ...(proof ? {
          proofState: proof.state,
          proofFamily: proof.family,
          proofReason: proof.reason,
        } : {}),
        ...(outcome ? { outcome } : {}),
      };
    });
  return {
    schemaVersion: 1,
    semanticProof: semanticProofSummary(ledger),
    summary: {
      total: rows.length,
      mapped: rows.filter(row => row.status === 'mapped').length,
      unmapped: rows.filter(row => row.status === 'unmapped').length,
      missingContract: rows.filter(row => row.status === 'missing-contract').length,
      executable: rows.filter(row => row.status === 'executable').length,
      blocked: rows.filter(row => row.status === 'blocked').length,
    },
    requirements: rows,
  };
}

/** Write the full matrix beside other release evidence and return only its compact index. */
export async function requirementTraceReport(appRoot) {
  const [coverage, definition, capabilityPlan, evidence] = await Promise.all([
    readJson(path.join(appRoot, 'industry/requirement-coverage.json')),
    readJson(path.join(appRoot, 'industry/final-app-definition.json')),
    readJson(path.join(appRoot, '.manus/capability-plan.json')),
    readJson(path.join(appRoot, '.manus/semantic-evidence.json')),
  ]);
  if (!coverage || !definition) return null;
  const report = requirementTrace(coverage.requirements ?? [], {
    ...definition,
    __capabilityPlan: capabilityPlan ?? {},
  }, evidence ?? {});
  const reportPath = path.join(appRoot, '.manus', 'requirement-trace.json');
  await mkdir(path.dirname(reportPath), { recursive: true });
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  const proof = await semanticProofReport(appRoot);
  return {
    reportPath,
    summary: report.summary,
    semanticProof: proof?.summary ?? report.semanticProof,
    semanticProofPath: proof?.reportPath ?? null,
    report,
  };
}
