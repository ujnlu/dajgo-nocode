import { createHash } from 'node:crypto';
import { stableContractValue } from './sync-implementation-coverage.mjs';

const TARGETS = {
  'local-sqlite': {
    dialect: 'sqlite',
    migrationExecutor: 'local',
    runtimeAuthority: 'server',
  },
  mysql: {
    dialect: 'mysql',
    migrationExecutor: 'cloud-execute-sql',
    runtimeAuthority: 'server',
  },
  'supabase-postgres': {
    dialect: 'postgres',
    migrationExecutor: 'cloud-supabase-execute-sql',
    runtimeAuthority: 'supabase-rls',
  },
};

const TOOL_PROVIDER = {
  execute_sql: 'mysql',
  supabase_execute_sql: 'supabase-postgres',
};

const SCHEMA_MODES = new Set(['create', 'adopt', 'migrate']);
const EXPLICIT_LOCAL_DATABASE = /(?:local\s+sqlite|sqlite[^。！？.!?]{0,16}local|local[-\s]?only\s+(?:database|storage|persistence)|portable\s+local[^。！？.!?]{0,12}(?:sqlite|database|storage)|(?:本地|离线)(?:\s*sqlite|数据库|存储)|便携(?:式)?本地(?:数据库|存储))/iu;
const NEGATED_LOCAL = /(?:\b(?:do\s+not|don't|not|no|without)\b|禁止|不要|不得|不应|无需|不能|不可)[^。！？.!?]{0,36}(?:local|sqlite|本地|离线)/iu;
const PLATFORM_DATABASE = /(?:platform|remote|平台|远程)[^。！？.!?]{0,24}(?:database|storage|数据库|存储)|(?:cloud|云端)[^。！？.!?]{0,24}(?:database|数据库)|(?:database|storage|数据库|存储)[^。！？.!?]{0,24}(?:platform|cloud|remote|平台|云端|远程)/iu;
const ALTERNATE_DATABASE = /mysql|postgres(?:ql)?|supabase|neon(?:\s+serverless)?\s+(?:postgres(?:ql)?|database|db)|mariadb|oracle|sql\s*server/iu;

function promptDigest(prompt) {
  return createHash('sha256')
    .update(JSON.stringify(String(prompt).normalize('NFKC').trim()))
    .digest('hex');
}

export function localDatabaseIntentEvidence(prompt) {
  const statement = String(prompt ?? '').normalize('NFKC');
  const explicit = statement
    .split(/[。！？.!?;；\n]+/u)
    .some(sentence => EXPLICIT_LOCAL_DATABASE.test(sentence)
      && !NEGATED_LOCAL.test(sentence)
      && !PLATFORM_DATABASE.test(sentence)
      && !ALTERNATE_DATABASE.test(sentence));
  if (!explicit) return undefined;
  return { source: 'user-prompt', promptDigest: promptDigest(prompt) };
}

export function databaseIntentEvidence(prompt, intent = {}) {
  if (intent?.mode === 'local-runtime') {
    return { source: 'local-runtime', promptDigest: promptDigest(prompt) };
  }
  return localDatabaseIntentEvidence(prompt);
}

function assertCapabilities(capabilities) {
  if (!capabilities) return;
  if (capabilities.schemaVersion !== 1) {
    throw new Error('DATABASE_CAPABILITY_INVALID: schemaVersion 1 is required');
  }
  if (capabilities.tool && !TOOL_PROVIDER[capabilities.tool]) {
    throw new Error(`DATABASE_CAPABILITY_INVALID: unknown tool ${capabilities.tool}`);
  }
  if (
    capabilities.databaseUrlEnvVar !== undefined &&
    capabilities.databaseUrlEnvVar !== 'DATABASE_URL'
  ) {
    throw new Error(
      `DATABASE_CAPABILITY_INVALID: unsupported database URL variable ${capabilities.databaseUrlEnvVar}`,
    );
  }
}

function buildTarget(provider, schemaMode, contractDigest, provenance = {}) {
  const mapping = TARGETS[provider];
  if (!mapping) throw new Error(`DATABASE_TARGET_INVALID: unknown provider ${provider}`);
  if (!SCHEMA_MODES.has(schemaMode)) {
    throw new Error(`DATABASE_TARGET_INVALID: unknown schema mode ${schemaMode}`);
  }
  return {
    schemaVersion: 1,
    provider,
    dialect: mapping.dialect,
    schemaMode,
    schemaOwner: 'manus-domain-compiler',
    migrationExecutor: mapping.migrationExecutor,
    runtimeAuthority: mapping.runtimeAuthority,
    contractDigest: contractDigest ?? '',
    ...(provider === 'local-sqlite'
      ? {
          localOnly: true,
          intentSource: provenance.intentSource,
          intentPromptDigest: provenance.intentPromptDigest,
        }
      : { platformCapability: provenance.platformCapability }),
  };
}

function providerForCapabilities(capabilities) {
  return capabilities?.tool ? TOOL_PROVIDER[capabilities.tool] : undefined;
}

export function resolveDatabaseTarget({
  template,
  requested,
  existing,
  capabilities,
  contractDigest,
  intentEvidence,
}) {
  if (template === 'web-static') return null;
  if (template !== 'web-db-user') {
    throw new Error(`DATABASE_TARGET_INVALID: unsupported template ${template}`);
  }
  assertCapabilities(capabilities);
  const capabilityProvider = providerForCapabilities(capabilities);
  if (existing) {
    if (existing.provider === 'local-sqlite'
      && (existing.localOnly !== true
        || !['user-prompt', 'local-runtime'].includes(existing.intentSource)
        || existing.intentPromptDigest !== intentEvidence?.promptDigest)) {
      throw new Error(
        'DATABASE_LOCAL_INTENT_REQUIRED: existing local-sqlite target lacks user local-only provenance',
      );
    }
    if (requested?.provider && requested.provider !== existing.provider) {
      throw new Error(
        `DATABASE_TARGET_CONFLICT: requested ${requested.provider} conflicts with existing ${existing.provider}`,
      );
    }
    return buildTarget(
      existing.provider,
      requested?.schemaMode ?? existing.schemaMode,
      contractDigest ?? existing.contractDigest,
      {
        intentSource: existing.intentSource,
        intentPromptDigest: existing.intentPromptDigest,
        platformCapability: existing.platformCapability,
      },
    );
  }
  if (requested?.provider && capabilityProvider && requested.provider !== capabilityProvider) {
    throw new Error(
      `DATABASE_TARGET_CONFLICT: requested ${requested.provider} conflicts with ${capabilities.tool}`,
    );
  }
  if (requested?.provider === 'local-sqlite'
    && (requested.localOnly !== true
      || !['user-prompt', 'local-runtime'].includes(intentEvidence?.source)
      || !intentEvidence.promptDigest)) {
    throw new Error(
      'DATABASE_LOCAL_INTENT_REQUIRED: local-sqlite requires an explicit local-only user prompt',
    );
  }
  if (requested?.provider && requested.provider !== 'local-sqlite' && !capabilityProvider) {
    throw new Error(
      'DATABASE_CAPABILITY_REQUIRED: a platform database target requires a visible database tool',
    );
  }
  if (!requested?.provider && !capabilityProvider) {
    throw new Error(
      'DATABASE_CAPABILITY_REQUIRED: connect a Dajgo platform database capability or explicitly request local-sqlite for portable local development',
    );
  }
  const provider = requested?.provider ?? capabilityProvider;
  return buildTarget(provider, requested?.schemaMode ?? 'create', contractDigest, {
    intentSource: intentEvidence?.source,
    intentPromptDigest: intentEvidence?.promptDigest,
    platformCapability: capabilities?.tool,
  });
}

function capabilityForProvider(provider) {
  if (provider === 'mysql') return { schemaVersion: 1, tool: 'execute_sql' };
  if (provider === 'supabase-postgres') {
    return { schemaVersion: 1, tool: 'supabase_execute_sql' };
  }
  return { schemaVersion: 1 };
}

export function verifyDatabaseTarget(target, { template, contractDigest, promptDigest: expectedPromptDigest }) {
  if (template === 'web-static') {
    if (target !== null) {
      throw new Error('DATABASE_TARGET_INVALID: static app cannot declare a database target');
    }
    return null;
  }
  if (!target || target.schemaVersion !== 1) {
    throw new Error('DATABASE_TARGET_INVALID: schemaVersion 1 target is required');
  }
  if (typeof target.provider !== 'string' || !TARGETS[target.provider]) {
    throw new Error('DATABASE_TARGET_INVALID: target provider is unknown');
  }
  const expected = resolveDatabaseTarget({
    template,
    requested: {
      provider: target.provider,
      schemaMode: target.schemaMode,
      localOnly: target.localOnly,
    },
    capabilities: capabilityForProvider(target.provider),
    contractDigest,
    intentEvidence: target.provider === 'local-sqlite'
      ? { source: target.intentSource, promptDigest: expectedPromptDigest }
      : undefined,
  });
  if (
    JSON.stringify(stableContractValue(target)) !==
    JSON.stringify(stableContractValue(expected))
  ) {
    throw new Error('DATABASE_TARGET_INVALID: target is stale or internally inconsistent');
  }
  return target;
}

export function serializeDatabaseTarget(target) {
  const serialized = JSON.stringify(target);
  if (Buffer.byteLength(serialized) > 512) {
    throw new Error('DATABASE_TARGET_INVALID: serialized target exceeds 512 bytes');
  }
  return serialized;
}
