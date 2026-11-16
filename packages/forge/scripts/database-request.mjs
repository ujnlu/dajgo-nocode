// Which database the request asked for -- read off the request, not off a flag.
//
// `assets/manus-web-dev/scripts/database-target.mjs` has carried three targets
// (`local-sqlite` / `mysql` / `supabase-postgres`), their dialects, their migration
// executors and a `resolveDatabaseTarget` that refuses to guess, since before either
// pipeline existed. Nothing in `new-sKills/**` or `no-code/dajgo-nocode/**` ever
// called it. What actually decided the database was one string in `stages.mjs`:
//
//     '--database-tool', String(flag?.('database-tool') ?? 'auto'),
//     '--runtime', String(flag?.('runtime') ?? 'auto'),
//
// `--runtime auto` resolves to `local`, `local` resolves the tool to `local-sqlite`,
// and `bootstrap-selection` then writes `database: {provider: 'local-sqlite'}` plus
// the `databaseIntent: {mode: 'local-runtime'}` that satisfies the local-only
// provenance check. Every one of those steps is correct in isolation, and together
// they mean a request that says 「数据存 Supabase」in as many words is delivered on
// SQLite with no gate anywhere saying so. `verify` could not report it either: it
// re-derives the expected target from the artifact's own capabilities file, so an
// artifact that asked for nothing and got SQLite is internally consistent.
//
// This module is the missing half -- request text in, provider out -- and it is
// deliberately the *only* thing it does. It resolves nothing, installs nothing and
// writes nothing to the artifact; `resolveDatabaseTarget` stays the authority on
// whether a provider is reachable, and `installDatabaseProvider` stays the authority
// on what lands on disk. See `scaffoldDatabaseFlags` for the seam.
//
// The promise this change makes to every existing run: a request that does not name a
// database produces byte-identical arguments to the two above. `databaseFlagsFor`
// returns `{databaseTool: 'auto', runtime: 'auto'}` and nothing else changes.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { assetPaths } from './lib/assets.mjs';

// Resolved rather than imported by literal specifier. `assets/manus-web-dev` sits one
// directory up in a packaged install and two up in this checkout, so a static
// `../../assets/...` import is a module that resolves in the tests and throws
// ERR_MODULE_NOT_FOUND in the package -- the shape this repo already met once with a
// conditionally installed dependency referenced unconditionally.
let cachedTargetModule = null;
async function targetModule() {
  if (cachedTargetModule) return cachedTargetModule;
  const { scripts } = await assetPaths();
  cachedTargetModule = await import(path.join(scripts, 'database-target.mjs'));
  return cachedTargetModule;
}

// Where the request text lives. `bootstrap-selection` is handed this same file, and
// `domainEcho` in the derive path reads it for the same reason: it is the request as
// the user typed it, on disk, and every later artifact is a lossy projection of it.
export const PROMPT_PATH = 'forge/user-prompt.md';

// Sentence terminators, matching the split `database-target.mjs` already uses for its
// own local-intent evidence. A prompt is one long paragraph as often as not, so
// newlines count and so do the full-width forms.
const SENTENCE = /[。！？.!?;；\n]+/u;

// Both scripts, because the corpus has both. A Chinese-only family pattern is a gate
// that never fires on an English request and reports `proved` while doing it -- this
// repo has already paid for that one. `MySQL` and `Supabase` are written in Latin in
// Chinese prompts too, so the product names carry no Chinese spelling; the *verbs*
// around them are what differs, and those are handled by the negation patterns below.
const PROVIDER_PATTERNS = [
  ['mysql', /\b(?:mysql|mariadb|my\s?sql)\b/iu],
  ['supabase-postgres', /\b(?:supabase|postgres(?:ql)?|pg\s*(?:数据库|database))\b/iu],
];

// "Do not use MySQL", 「不要用 Supabase」. The product name appearing in a sentence is
// not the same as the request asking for it, and a refusal read as a request is the
// worst of the three outcomes -- it is the only one that silently changes what ships.
const NEGATED = /(?:\b(?:do\s+not|don't|dont|never|not|no|without|instead\s+of|rather\s+than|avoid)\b|禁止|不要|不得|不应|无需|不能|不可|不用|不采用|而非|不是)/iu;

// 「本项目不作为需求验收项」-- a disclaimed clause is not a requirement. Reused
// wording rather than invented: the same sentence shape already cost a business score
// once when it was read as one.
const DISCLAIMED = /不作为(?:需求|验收)|仅供参考|无需实现|not\s+a\s+requirement|out\s+of\s+scope|for\s+reference\s+only/iu;

// The tool name `bootstrap-selection` speaks. `local-sqlite` is spelled `auto` rather
// than `local-sqlite` on purpose: `auto` is the value every run has passed since the
// pipeline existed, and passing the same argument is how "no database in the request
// changes nothing" stops being a claim and starts being a fact.
const DATABASE_TOOL = {
  'local-sqlite': 'auto',
  mysql: 'execute_sql',
  'supabase-postgres': 'supabase_execute_sql',
};

// What has to be in the environment for the provider to come up, and what it means
// when it is not. Carried in the record this module writes rather than looked up by
// its readers, so `verify` and the handover note print the same list without either
// of them maintaining a second copy of it.
//
// `DATABASE_PROVIDER` is the switch `manus-domain/database.ts` reads to pick a
// backend; the rest are that backend's connection parameters.
export const PROVIDER_ENVIRONMENT = {
  'local-sqlite': {
    required: [],
    optional: [],
    detail: 'No configuration. The database is a file the app creates under `generated-app/.data/`.',
  },
  mysql: {
    required: ['DATABASE_PROVIDER=mysql'],
    optional: [
      'DATABASE_URL (mysql://user:password@host:port/database) — or the five below instead',
      'MYSQL_HOST', 'MYSQL_PORT', 'MYSQL_USER', 'MYSQL_PASSWORD', 'MYSQL_DATABASE',
    ],
    detail: 'Set DATABASE_PROVIDER=mysql plus either DATABASE_URL or the five MYSQL_* variables. '
      + 'With none of them set the server falls back to the local SQLite file, which is a '
      + 'different database than the one this delivery was asked for.',
  },
  'supabase-postgres': {
    required: ['DATABASE_PROVIDER=supabase-postgres', 'DATABASE_URL'],
    optional: ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY'],
    detail: 'Set DATABASE_PROVIDER=supabase-postgres and DATABASE_URL (postgres://…) for the '
      + 'server. The three SUPABASE_* variables are what the browser client and the RLS '
      + 'policy installer use; without them the policies in `.manus/platform-database.sql` '
      + 'are a file nobody applied.',
  },
};

/**
 * 请求里点名的数据库 —— 逐句判定，纯函数，可单测。
 *
 * Returns `null` when the request names none, which is the case this whole change
 * promises not to disturb. Returns `{provider, sentence, matched}` when exactly one is
 * named, and `{ambiguous: [...]}` when more than one is, because picking a winner out
 * of a request that asked for two databases is a guess dressed as a decision.
 */
export function databaseRequest(prompt) {
  const statement = String(prompt ?? '').normalize('NFKC');
  const hits = new Map();
  for (const sentence of statement.split(SENTENCE)) {
    if (!sentence.trim()) continue;
    if (DISCLAIMED.test(sentence)) continue;
    for (const [provider, pattern] of PROVIDER_PATTERNS) {
      const match = pattern.exec(sentence);
      if (!match) continue;
      // Negation is judged on the text *before* the product name: "use Postgres, not
      // MySQL" refuses only the second half, and a sentence-wide test would refuse
      // both. 48 characters is the same window `database-target.mjs` uses for its own
      // negation, rounded to the nearest clause.
      if (NEGATED.test(sentence.slice(Math.max(0, match.index - 48), match.index))) continue;
      if (!hits.has(provider)) {
        hits.set(provider, { provider, sentence: sentence.trim().slice(0, 200), matched: match[0] });
      }
    }
  }
  if (hits.size === 0) return null;
  if (hits.size > 1) {
    return {
      ambiguous: [...hits.values()].map(hit => ({
        provider: hit.provider, matched: hit.matched, sentence: hit.sentence,
      })),
    };
  }
  return [...hits.values()][0];
}

export class AmbiguousDatabaseRequest extends Error {
  constructor(candidates) {
    super(
      'DATABASE_REQUEST_AMBIGUOUS: the request names more than one database — '
      + candidates.map(hit => `${hit.matched} (${hit.provider})`).join(' and ')
      + '. Scaffolding would have to guess which one the product runs on, and the guess is '
      + 'unrecoverable once the schema is compiled (changing it later is DATABASE_TARGET_CONFLICT). '
      + 'Say which, by rerunning with `--database-tool execute_sql` (MySQL) or '
      + '`--database-tool supabase_execute_sql` (Supabase/Postgres) — the flag outranks the request text.',
    );
    this.code = 'DATABASE_REQUEST_AMBIGUOUS';
    this.candidates = candidates;
  }
}

/**
 * The two arguments `bootstrap-selection` is handed, and where each one came from.
 *
 * An explicit `--database-tool` outranks the request: an operator who typed it is
 * answering a question the text left open (including the ambiguous case above).
 * `--runtime` is untouched by any of this — it selects `local-sqlite` only while the
 * tool is `auto`, so naming a platform database leaves it at whatever the caller said.
 */
export function databaseFlagsFor({ prompt, databaseTool, runtime } = {}) {
  const explicitTool = databaseTool === undefined || databaseTool === null
    ? null : String(databaseTool);
  const runtimeFlag = runtime === undefined || runtime === null ? 'auto' : String(runtime);
  if (explicitTool && explicitTool !== 'auto') {
    return { databaseTool: explicitTool, runtime: runtimeFlag, source: 'flag', request: null };
  }
  const request = databaseRequest(prompt);
  if (request?.ambiguous) throw new AmbiguousDatabaseRequest(request.ambiguous);
  if (!request) {
    // The byte-identical branch. Nothing derived, nothing added.
    return { databaseTool: explicitTool ?? 'auto', runtime: runtimeFlag, source: 'default', request: null };
  }
  return {
    databaseTool: DATABASE_TOOL[request.provider],
    runtime: runtimeFlag,
    source: 'user-prompt',
    request,
  };
}

/** `bootstrap-selection`'s tool name → the provider `resolveDatabaseTarget` speaks. */
export function providerForDatabaseTool(databaseTool) {
  if (databaseTool === 'execute_sql') return 'mysql';
  if (databaseTool === 'supabase_execute_sql') return 'supabase-postgres';
  return 'local-sqlite';
}

/**
 * The target itself, resolved through the existing authority rather than assembled here.
 *
 * `resolveDatabaseTarget` refuses a platform provider without a visible database tool
 * and refuses `local-sqlite` without local-only provenance, so both halves are supplied
 * from what the request actually said: the capability from the tool the flags selected,
 * the provenance from `databaseIntentEvidence`, which is where the prompt digest that
 * `verify` later re-checks comes from.
 */
export async function resolveRequestedTarget({ prompt, databaseTool, contractDigest } = {}) {
  const { databaseIntentEvidence, resolveDatabaseTarget } = await targetModule();
  const provider = providerForDatabaseTool(databaseTool);
  const capabilities = provider === 'local-sqlite'
    ? { schemaVersion: 1 }
    : { schemaVersion: 1, tool: databaseTool };
  const intentEvidence = databaseIntentEvidence(prompt, { mode: 'local-runtime' });
  return resolveDatabaseTarget({
    template: 'web-db-user',
    requested: provider === 'local-sqlite'
      ? { provider, localOnly: true, schemaMode: 'create' }
      : { provider, schemaMode: 'create' },
    capabilities,
    contractDigest: contractDigest ?? '',
    intentEvidence,
  });
}

/**
 * The record `<root>/database-target.json` carries.
 *
 * Written whichever provider wins, including the default one. A file that only appears
 * when something unusual happened is a file nobody learns to read, and the question
 * "which database is this product on" is asked of every delivery, not only the odd ones.
 */
export async function databaseTargetRecord({ prompt, flags, target, installed = null }) {
  const { databaseIntentEvidence } = await targetModule();
  const provider = target?.provider ?? providerForDatabaseTool(flags.databaseTool);
  const evidence = databaseIntentEvidence(prompt, { mode: 'local-runtime' });
  return {
    schemaVersion: 1,
    provider,
    source: flags.source,
    databaseTool: flags.databaseTool,
    promptPath: PROMPT_PATH,
    promptDigest: evidence.promptDigest,
    evidence: flags.request
      ? { sentence: flags.request.sentence, matched: flags.request.matched }
      : flags.source === 'flag'
        ? { flag: `--database-tool ${flags.databaseTool}` }
        : { detail: 'The request names no database, so the product keeps the local SQLite default.' },
    environment: PROVIDER_ENVIRONMENT[provider] ?? PROVIDER_ENVIRONMENT['local-sqlite'],
    target: target ?? null,
    installed,
  };
}

/** The request as typed, or `''` when the root has none (a `--pack-scope` run). */
export async function readRequestPrompt(root) {
  return readFile(path.join(root, PROMPT_PATH), 'utf8').catch(() => '');
}

/** Where the record lands, relative to the run root. */
export const RECORD_PATH = 'database-target.json';

/**
 * Write `<root>/database-target.json`.
 *
 * The artifact already gets `.manus/database-target.json` and
 * `.manus/provider-manifest.json` from `create-vite-app`; both are inside
 * `generated-app` and neither says *why*. This one is at the run root beside
 * `selection.json` and `brief.md`, carries the sentence the decision was read out of,
 * and is what `verify` and the handover note read -- so neither of them needs a second
 * copy of the provider table or a second opinion about the request.
 *
 * Written on every scaffold, including the default one. See `databaseTargetRecord`.
 */
export async function writeDatabaseTargetRecord(root, { prompt, flags, target, installed = null }) {
  const { mkdir, writeFile } = await import('node:fs/promises');
  const record = await databaseTargetRecord({ prompt, flags, target, installed });
  await mkdir(root, { recursive: true });
  await writeFile(path.join(root, RECORD_PATH), `${JSON.stringify(record, null, 2)}\n`);
  return record;
}

/** The record as written, or `null` on a root that predates this file. */
export async function readDatabaseTargetRecord(root) {
  return readFile(path.join(root, RECORD_PATH), 'utf8').then(JSON.parse).catch(() => null);
}
