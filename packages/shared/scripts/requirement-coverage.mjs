import { validateRequirementBaseline } from './requirement-baseline.mjs';
import { createImplementationCoverageManifest } from './sync-implementation-coverage.mjs';

const DECISIONS = new Set(['accepted', 'rejected', 'blocked']);
const REQUIREMENT_KINDS = new Set([
  'surface-capability',
  'action-workflow',
  'domain-rule',
  'infrastructure',
  'visual-constraint',
]);
const DOMAIN_KEY_PREFIXES = [
  'entity:',
  'field:',
  'query:',
  'action:',
  'workflow:',
  'state-machine:',
  'relationship:',
  'role:',
  'auth:',
  'navigation:',
  // 产品多说一门语言,是靠 `translations` 兑现的领域能力,不是一个页面。
  'localization:',
];

const EXPLICIT_SOURCE_ID = /^(?:module-[a-z0-9-]+|prompt-[a-f0-9]{12})$/u;

const INTERACTION_REQUIREMENT_PATTERN = /(?:\b(?:create|add|upload|submit|save|edit|update|delete|schedule|book|approve|reject|ban)\b|新增|新建|创建|添加|上传|提交|保存|编辑|更新|删除|安排|叫号|入座|补货|审批|驳回|封禁|支持[^。；]*(?:分配|调整|记录|预约|预订|订座))/iu;
const AUTH_REQUIREMENT_PATTERN = /(?:\b(?:login|sign[ -]?in|sign[ -]?out|account switch|role|permission)\b|登录|登出|账号切换|账户切换|身份切换|角色|权限)/iu;
const ROLE_REQUIREMENT_PATTERN = /(?:\b(?:role|permission|account switch)\b|账号切换|账户切换|身份切换|角色|权限)/iu;

function assertText(value, label) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`REQUIREMENT_COVERAGE_INVALID: ${label} is required`);
  }
}

export function mergeRequirementContractKeys(
  requirements,
  discoveredContractKeys,
  { preserveExistingMappings = false, requiredContractKeyPrefixes = [] } = {},
) {
  return (requirements ?? []).map(requirement => ({
    ...requirement,
    contractKeys: preserveExistingMappings && requirement.contractKeys?.length
      ? [...new Set([
          ...requirement.contractKeys,
          ...(discoveredContractKeys ?? []).filter(key =>
            requiredContractKeyPrefixes.some(prefix => key.startsWith(prefix))),
        ])]
      : [...new Set([
          ...(requirement.contractKeys ?? []),
          ...(discoveredContractKeys ?? []),
        ])],
  }));
}

function issue(code, message, requirementId) {
  return { code, message, requirementId };
}

function coverageRequirementIssues(requirement, known, seen) {
  const issues = [];
  try {
    assertText(requirement?.id, 'requirement id');
    assertText(requirement?.text, `requirement ${requirement?.id} text`);
  } catch (error) {
    return [issue('REQUIREMENT_COVERAGE_INVALID', error.message, requirement?.id)];
  }
  if (seen.has(requirement.id)) {
    return [issue(
      'REQUIREMENT_COVERAGE_INVALID',
      `REQUIREMENT_COVERAGE_INVALID: duplicate requirement id ${requirement.id}`,
      requirement.id,
    )];
  }
  seen.add(requirement.id);
  if (!DECISIONS.has(requirement.decision)) {
    issues.push(issue(
      'REQUIREMENT_COVERAGE_INVALID',
      `REQUIREMENT_COVERAGE_INVALID: ${requirement.id} has invalid decision ${requirement.decision}`,
      requirement.id,
    ));
  }
  if (!Array.isArray(requirement.contractKeys)) {
    return [...issues, issue(
      'REQUIREMENT_COVERAGE_INVALID',
      `REQUIREMENT_COVERAGE_INVALID: ${requirement.id} contractKeys must be an array`,
      requirement.id,
    )];
  }
  if (requirement.decision === 'accepted') {
    const kind = requirement.kind ?? 'surface-capability';
    if (!REQUIREMENT_KINDS.has(kind)) {
      issues.push(issue(
        'REQUIREMENT_COVERAGE_INVALID',
        `REQUIREMENT_COVERAGE_INVALID: ${requirement.id} has invalid kind ${kind}`,
        requirement.id,
      ));
    }
    const explicitSourceRequirement = EXPLICIT_SOURCE_ID.test(requirement.id);
    const requiresBusinessContract = !['infrastructure', 'visual-constraint'].includes(kind);
    // What the mapper is allowed to give, which is not the same list.
    //
    // `suggestRequirementContractKeys` never picks a `view:*` for `domain-rule` -- it is
    // grouped with `infrastructure` there -- while this check demanded one, so a clause
    // that classified as a domain rule and named no page of its own landed in a state
    // nothing could satisfy. `超级管理员完整权限` did: mapped to `auth:primary`,
    // `role:super_admin`, `role:admin`, and failed `REQUIREMENT_VIEW_GAP` on every
    // scaffold. The recorded run closed it by inventing an entity -- `SuperAdminPermission`
    // with 角色名称 / 数据范围 / 操作权限 -- and a View to render it, so the product shipped
    // a table nobody asked for to satisfy a gate about permissions. A rule about who may
    // do what is answered by roles and policies; it does not owe the product a page.
    const mappableToView = requiresBusinessContract && kind !== 'domain-rule';
    if (requiresBusinessContract && requirement.contractKeys.length === 0) {
      issues.push(issue(
        'REQUIREMENT_COVERAGE_INVALID',
        `REQUIREMENT_COVERAGE_INVALID: accepted requirement ${requirement.id} needs contractKeys`,
        requirement.id,
      ));
    }
    for (const key of requirement.contractKeys) {
      if (!known.has(key)) {
        issues.push(issue(
          'REQUIREMENT_CONTRACT_GAP',
          `REQUIREMENT_CONTRACT_GAP: ${requirement.id} references ${key}`,
          requirement.id,
        ));
      }
    }
    if (
      explicitSourceRequirement
      && mappableToView
      && !requirement.contractKeys.some(key => key.startsWith('view:'))
    ) {
      issues.push(issue(
        'REQUIREMENT_VIEW_GAP',
        `REQUIREMENT_VIEW_GAP: explicit PRD leaf ${requirement.id} needs a reachable view:* mapping`,
        requirement.id,
      ));
    }
    if (
      explicitSourceRequirement
      && requiresBusinessContract
      && !requirement.contractKeys.some(key =>
        DOMAIN_KEY_PREFIXES.some(prefix => key.startsWith(prefix)))
    ) {
      issues.push(issue(
        'REQUIREMENT_DOMAIN_GAP',
        `REQUIREMENT_DOMAIN_GAP: explicit PRD leaf ${requirement.id} needs at least one real domain mapping in addition to its reachable view`,
        requirement.id,
      ));
    }
    if (
      explicitSourceRequirement
      && (
        kind === 'action-workflow'
        || (kind === 'surface-capability' && INTERACTION_REQUIREMENT_PATTERN.test(requirement.text))
      )
      && !requirement.contractKeys.some(key => key.startsWith('action:') || key.startsWith('workflow:'))
    ) {
      issues.push(issue(
        'REQUIREMENT_INTERACTION_GAP',
        `REQUIREMENT_INTERACTION_GAP: explicit PRD leaf ${requirement.id} needs an action:* or workflow:* contract mapping`,
        requirement.id,
      ));
    }
    // A requirement can only map to a key the contract actually offers. When the
    // contract declares no authentication at all, asking for an auth:primary mapping
    // names a repair that cannot exist: each round remaps, the gate reports the same
    // gap, and nothing converges. Separate "you did not map it" from "there is nothing
    // to map to", and let the second name the edit that ends it.
    // Same trap as REQUIREMENT_VIEW_GAP above, one check further down: the mapper
    // never gives infrastructure or visual-constraint a key, so demanding auth:primary
    // and role:* from one names a repair that cannot exist. Ask only the kinds that
    // are allowed to carry business contract mappings.
    if (explicitSourceRequirement && requiresBusinessContract && AUTH_REQUIREMENT_PATTERN.test(requirement.text)) {
      const missing = [];
      const undeclared = [];
      if (!requirement.contractKeys.includes('auth:primary')) {
        (known.has('auth:primary') ? missing : undeclared).push('auth:primary');
      }
      if (
        ROLE_REQUIREMENT_PATTERN.test(requirement.text)
        && !requirement.contractKeys.some(key => key.startsWith('role:'))
      ) {
        ([...known].some(key => key.startsWith('role:')) ? missing : undeclared).push('role:*');
      }
      if (missing.length > 0) {
        issues.push(issue(
          'REQUIREMENT_AUTH_GAP',
          `REQUIREMENT_AUTH_GAP: explicit PRD leaf ${requirement.id} needs ${missing.join(' and ')} contract mappings`,
          requirement.id,
        ));
      }
      if (undeclared.length > 0) {
        const declaration = undeclared
          .map(key => (key === 'auth:primary' ? 'app.auth.enabled with its providers' : 'app.roles'))
          .join(' and ');
        issues.push(issue(
          'CONTRACT_AUTH_UNDECLARED',
          `CONTRACT_AUTH_UNDECLARED: ${requirement.id} requires ${undeclared.join(' and ')}, `
          + `and the contract offers neither, so no requirement mapping can satisfy it. `
          + `Declare ${declaration} in the app definition and rerun.`,
          requirement.id,
        ));
      }
    }
    return issues;
  }
  try {
    assertText(requirement.reason, `${requirement.decision} requirement ${requirement.id} reason`);
  } catch (error) {
    issues.push(issue('REQUIREMENT_COVERAGE_INVALID', error.message, requirement.id));
  }
  return issues;
}

// Per-requirement gaps exempt infrastructure and visual-constraint leaves from
// REQUIREMENT_VIEW_GAP, so a prompt whose every explicit leaf classified into
// those two kinds validates clean while mapping no surface at all — the build
// then generates zero pages and reports success. Coverage of a whole prompt is
// only meaningful when at least one explicit leaf reaches a view.
function coverageSurfaceIssues(coverage) {
  const explicit = (coverage.requirements ?? []).filter(requirement =>
    requirement?.decision === 'accepted' && EXPLICIT_SOURCE_ID.test(requirement.id ?? ''));
  if (
    explicit.length === 0
    || explicit.some(requirement =>
      (requirement.contractKeys ?? []).some(key => key.startsWith('view:')))
  ) return [];
  return [issue(
    'REQUIREMENT_SURFACE_GAP',
    `REQUIREMENT_SURFACE_GAP: none of the ${explicit.length} accepted PRD leaves maps to a view:*, `
    + 'so the contract declares no page; reclassify the leaves that name a product surface as '
    + 'surface-capability or action-workflow and map each to its view',
  )];
}

function diagnoseCoverageRequirements({ contract, coverage, template }) {
  const known = new Set(
    createImplementationCoverageManifest(contract, { template }).requirements.map(
      requirement => requirement.key,
    ),
  );
  const seen = new Set();
  return (coverage.requirements ?? []).flatMap(requirement =>
    coverageRequirementIssues(requirement, known, seen));
}

export function diagnoseRequirementCoverage({
  contract,
  coverage,
  template = 'web-db-user',
}) {
  if (coverage?.schemaVersion !== 1 || !Array.isArray(coverage.requirements)) {
    return {
      status: 'invalid',
      issues: [issue(
        'REQUIREMENT_COVERAGE_INVALID',
        'REQUIREMENT_COVERAGE_INVALID: schemaVersion 1 is required',
      )],
    };
  }
  const issues = [
    ...diagnoseCoverageRequirements({ contract, coverage, template }),
    ...coverageSurfaceIssues(coverage),
  ];
  return { status: issues.length > 0 ? 'invalid' : 'valid', issues };
}

export function validateRequirementCoverage({
  contract,
  coverage,
  baseline,
  template = 'web-db-user',
  packScope = false,
}) {
  if (coverage?.schemaVersion !== 1 || !Array.isArray(coverage.requirements)) {
    throw new Error('REQUIREMENT_COVERAGE_INVALID: schemaVersion 1 is required');
  }
  const baselineCounts = baseline
    ? validateRequirementBaseline({ baseline, coverage })
    : undefined;
  const diagnosis = diagnoseRequirementCoverage({ contract, coverage, template });
  // Under `packScope` the requirements were extracted from a prompt nobody wrote — the
  // caller is scaffolding a pack at its own declared scope, so the "request" is a
  // synthesized restatement of the pack itself. Measuring the contract against it and
  // throwing turns a synthetic mismatch into a hard stop, which is how a corpus sweep
  // ends at its first pack. The issues are still real information about the pack, so
  // they are returned rather than discarded; the caller reports them under its own
  // `packDefects` key, separate from anything the renderer did.
  if (diagnosis.issues.length > 0) {
    if (!packScope) throw new Error(diagnosis.issues.map(item => item.message).join('\n'));
    return { accepted: 0, rejected: 0, blocked: 0, packScopeIssues: diagnosis.issues };
  }
  const counts = { accepted: 0, rejected: 0, blocked: 0 };
  for (const requirement of coverage.requirements) {
    counts[requirement.decision] += 1;
  }
  return baselineCounts ? { ...counts, baseline: baselineCounts } : counts;
}
