import { createHash } from 'node:crypto';

const CAPABILITY_BUCKETS = {
  entity: 'entities',
  view: 'views',
  action: 'actions',
  workflow: 'workflows',
  query: 'queries',
};

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, stableValue(value[key])]));
}

function digest(value) {
  return createHash('sha256').update(JSON.stringify(stableValue(value))).digest('hex');
}

function contractValue(contract) {
  const { sha256: _digest, ...value } = contract;
  return value;
}

function sourcesFor(requirements) {
  return ['user', 'industry', 'inferred'].filter(source =>
    requirements.some(requirement => requirement.source === source));
}

function sourceFor(sources) {
  if (sources.includes('user')) return 'user';
  if (sources.includes('industry')) return 'industry';
  return 'inferred';
}

function confidenceFor(source) {
  if (source === 'user') return 'explicit';
  if (source === 'industry') return 'high';
  return 'medium';
}

function sortedKeys(keys) {
  return [...keys].sort((left, right) => left.localeCompare(right));
}

function projectRequirement(requirement) {
  return {
    id: requirement.id,
    text: requirement.text,
    ...(requirement.kind ? { kind: requirement.kind } : {}),
    decision: requirement.decision,
    source: requirement.source,
    contractKeys: [...(requirement.contractKeys ?? [])],
    ...(requirement.reason ? { reason: requirement.reason } : {}),
  };
}

function promptLocale(generationLocale) {
  if (typeof generationLocale === 'string') return generationLocale;
  return generationLocale?.locale ?? null;
}

export function createPromptBusinessContract({
  prompt = '',
  industryPack,
  audience,
  generationLocale,
  requirementBaseline,
  implementationCoverage,
}) {
  const acceptedRequirements = (requirementBaseline?.requirements ?? [])
    .filter(requirement => requirement?.decision === 'accepted')
    .map(projectRequirement);
  const capabilities = {
    entities: [],
    views: [],
    actions: [],
    workflows: [],
    queries: [],
  };
  const protectedCapabilities = [];

  for (const requirement of implementationCoverage?.requirements ?? []) {
    const bucket = CAPABILITY_BUCKETS[requirement.kind];
    const linked = acceptedRequirements.filter(item => item.contractKeys.includes(requirement.key));
    const sources = sourcesFor(linked);
    const source = sourceFor(sources);
    const item = {
      key: requirement.key,
      label: requirement.label,
      source,
      sources,
      confidence: confidenceFor(source),
      requirementIds: linked.map(item => item.id).sort(),
    };
    if (!bucket) {
      protectedCapabilities.push(item);
      continue;
    }
    capabilities[bucket].push(item);
  }

  for (const items of Object.values(capabilities)) {
    items.sort((left, right) => left.key.localeCompare(right.key));
  }
  protectedCapabilities.sort((left, right) => left.key.localeCompare(right.key));

  const value = {
    schemaVersion: 1,
    mode: requirementBaseline?.mode ?? 'industry-complete',
    prompt: {
      digest: digest(String(prompt).normalize('NFKC').trim()),
      industryPack,
      audience: audience ?? null,
      generationLocale: promptLocale(generationLocale),
    },
    sourceDigests: {
      appContract: implementationCoverage?.contractSha256 ?? null,
      requirementBaseline: requirementBaseline?.sha256 ?? null,
    },
    requirements: acceptedRequirements,
    capabilities,
    protected: protectedCapabilities,
  };
  return { ...value, sha256: digest(value) };
}

export function validatePromptBusinessContract({
  contract,
  implementationCoverage,
  requirementBaseline,
}) {
  if (contract?.schemaVersion !== 1 || contract.sha256 !== digest(contractValue(contract))) {
    throw new Error('PROMPT_BUSINESS_CONTRACT_INVALID: contract digest is stale');
  }
  if (!requirementBaseline) {
    throw new Error('PROMPT_BUSINESS_CONTRACT_INVALID: requirement baseline is required');
  }
  if (contract.sourceDigests?.appContract !== (implementationCoverage?.contractSha256 ?? null)) {
    throw new Error('PROMPT_BUSINESS_CONTRACT_INVALID: app contract digest is stale');
  }
  if (contract.sourceDigests?.requirementBaseline !== (requirementBaseline.sha256 ?? null)) {
    throw new Error('PROMPT_BUSINESS_CONTRACT_INVALID: requirement baseline digest is stale');
  }

  const expectedCapabilities = (implementationCoverage?.requirements ?? [])
    .filter(requirement => CAPABILITY_BUCKETS[requirement.kind])
    .map(requirement => requirement.key);
  const actualCapabilities = sortedKeys(Object.values(contract.capabilities ?? {})
    .flatMap(items => items ?? [])
    .map(item => item.key));
  const expectedProtected = (implementationCoverage?.requirements ?? [])
    .filter(requirement => !CAPABILITY_BUCKETS[requirement.kind])
    .map(requirement => requirement.key);
  if (
    JSON.stringify(actualCapabilities) !== JSON.stringify(sortedKeys(expectedCapabilities))
    || JSON.stringify(sortedKeys((contract.protected ?? []).map(item => item.key)))
      !== JSON.stringify(sortedKeys(expectedProtected))
  ) {
    throw new Error('PROMPT_BUSINESS_CONTRACT_INVALID: capability projection is incomplete');
  }

  const allCapabilities = Object.values(contract.capabilities).flat();
  return {
    totalCapabilities: allCapabilities.length,
    user: allCapabilities.filter(item => item.source === 'user').length,
    industry: allCapabilities.filter(item => item.source === 'industry').length,
    inferred: allCapabilities.filter(item => item.source === 'inferred').length,
    protected: contract.protected.length,
  };
}
