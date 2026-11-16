import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_ITEMS = 6;
const MAX_BYTES = 2_048;
const MAX_ENTITY_SLICE_BYTES = 8_192;
const SAFE_SELECTOR = /^[a-z][a-z-]*:[^\s:,]+$/u;

function validateBounds(selectors, limit, maxBytes) {
  if (!Array.isArray(selectors) || selectors.length === 0) {
    throw new Error('DOMAIN_PLAN_QUERY_INVALID: at least one selector is required');
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_ITEMS) {
    throw new Error('DOMAIN_PLAN_QUERY_INVALID: limit must be between 1 and 6');
  }
  if (!Number.isInteger(maxBytes) || maxBytes < 1 || maxBytes > MAX_ENTITY_SLICE_BYTES) {
    throw new Error('DOMAIN_PLAN_QUERY_INVALID: maxBytes must be between 1 and 8192');
  }
  if (selectors.length > MAX_ITEMS) {
    throw new Error('DOMAIN_PLAN_QUERY_INVALID: no more than six selectors are allowed');
  }
  for (const selector of selectors) {
    if (
      typeof selector !== 'string' ||
      !SAFE_SELECTOR.test(selector) ||
      selector.includes('__proto__') ||
      selector.includes('constructor') ||
      selector.includes('prototype')
    ) {
      throw new Error(`DOMAIN_PLAN_QUERY_INVALID: unsafe selector ${selector}`);
    }
  }
}

function buildDomainPlanIndex(plan) {
  const index = new Map();
  const add = (kind, id, value) => {
    const key = `${kind}:${id}`;
    if (index.has(key)) throw new Error(`DOMAIN_PLAN_INVALID: duplicate selector ${key}`);
    index.set(key, { key, kind, value });
  };
  for (const entity of plan?.entities ?? []) add('entity', entity.name, entity);
  for (const relation of plan?.relations ?? []) add('relation', relation.id, relation);
  for (const query of plan?.queries ?? []) add('query', query.id, query);
  for (const action of plan?.actions ?? []) add('action', action.id, action);
  for (const workflow of plan?.workflows ?? []) add('workflow', workflow.id, workflow);
  for (const machine of plan?.stateMachines ?? []) add('state-machine', machine.id, machine);
  for (const policy of plan?.policies ?? []) add('policy', policy.id, policy);
  return index;
}

export function queryDomainPlan({ plan, selectors, limit = MAX_ITEMS, maxBytes = MAX_BYTES }) {
  validateBounds(selectors, limit, maxBytes);
  const selection = [...new Set(selectors)];
  if (selection.length > limit) {
    throw new Error(`DOMAIN_PLAN_QUERY_INVALID: ${selection.length} selectors exceed limit ${limit}`);
  }
  const index = buildDomainPlanIndex(plan);
  const items = selection.map(selector => {
    const item = index.get(selector);
    if (!item) throw new Error(`DOMAIN_PLAN_SELECTOR_UNKNOWN: ${selector}`);
    return item;
  });
  const result = {
    schemaVersion: 1,
    contractDigest: plan?.contractDigest,
    selection,
    items,
  };
  if (Buffer.byteLength(JSON.stringify(result)) > maxBytes) {
    throw new Error(`DOMAIN_PLAN_SLICE_TOO_LARGE: ${maxBytes}`);
  }
  return result;
}

export function serializeDomainPlanSlice(slice) {
  return JSON.stringify(slice);
}

function optionValue(args, name, fallback) {
  const index = args.indexOf(name);
  return index === -1 ? fallback : args[index + 1];
}

async function main() {
  const [planPath, ...args] = process.argv.slice(2);
  const select = optionValue(args, '--select');
  if (!planPath || !select) {
    throw new Error(
      'Usage: query-domain-plan.mjs <domain-plan.json> --select <kind:id,...> [--limit 6] [--max-bytes 2048] [--output file]',
    );
  }
  const plan = JSON.parse(await readFile(path.resolve(planPath), 'utf8'));
  const result = queryDomainPlan({
    plan,
    selectors: select.split(',').filter(Boolean),
    limit: Number(optionValue(args, '--limit', MAX_ITEMS)),
    maxBytes: Number(optionValue(args, '--max-bytes', MAX_BYTES)),
  });
  const output = optionValue(args, '--output');
  const serialized = serializeDomainPlanSlice(result);
  if (output) await writeFile(path.resolve(output), serialized);
  else process.stdout.write(serialized);
}

const invokedScript = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedScript === fileURLToPath(import.meta.url)) await main();
