import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_ITEMS = 6;
const MAX_BYTES = 2_048;
const SAFE_VIEW_ID = /^[a-z0-9][a-z0-9._-]*$/iu;

function validateBounds(viewIds, limit, maxBytes) {
  if (!Array.isArray(viewIds) || viewIds.length === 0) {
    throw new Error('SURFACE_QUERY_INVALID: at least one View id is required');
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_ITEMS) {
    throw new Error('SURFACE_QUERY_INVALID: limit must be between 1 and 6');
  }
  if (!Number.isInteger(maxBytes) || maxBytes < 1 || maxBytes > MAX_BYTES) {
    throw new Error('SURFACE_QUERY_INVALID: maxBytes must be between 1 and 2048');
  }
  if (viewIds.length > MAX_ITEMS) {
    throw new Error('SURFACE_QUERY_INVALID: no more than six View ids are allowed');
  }
  for (const viewId of viewIds) {
    if (
      typeof viewId !== 'string'
      || !SAFE_VIEW_ID.test(viewId)
      || ['__proto__', 'constructor', 'prototype'].includes(viewId)
    ) {
      throw new Error(`SURFACE_QUERY_INVALID: unsafe View id ${viewId}`);
    }
  }
}

export function querySurfaceContract({
  surface,
  experience,
  viewIds,
  limit = MAX_ITEMS,
  maxBytes = MAX_BYTES,
}) {
  validateBounds(viewIds, limit, maxBytes);
  const selection = [...new Set(viewIds)];
  if (selection.length > limit) {
    throw new Error(`SURFACE_QUERY_INVALID: ${selection.length} View ids exceed limit ${limit}`);
  }
  const surfaceById = new Map((surface?.surfaces ?? []).map(item => [item.id, item]));
  const experienceById = new Map((experience?.views ?? []).map(item => [item.id, item]));
  const surfaces = selection.map(viewId => {
    const item = surfaceById.get(viewId);
    if (!item) throw new Error(`SURFACE_SELECTOR_UNKNOWN: ${viewId}`);
    return item;
  });
  const result = {
    schemaVersion: 1,
    contractDigests: {
      surface: surface?.sha256,
      experience: experience?.sha256,
    },
    selection,
    surfaces,
    experience: {
      app: experience?.app ?? {},
      views: selection.map(viewId => experienceById.get(viewId)).filter(Boolean),
      navigation: (experience?.navigation ?? []).filter(item => selection.includes(item.viewId)),
    },
  };
  if (Buffer.byteLength(JSON.stringify(result)) > maxBytes) {
    throw new Error(`SURFACE_SLICE_TOO_LARGE: ${maxBytes}`);
  }
  return result;
}

export function serializeSurfaceContractSlice(slice) {
  return JSON.stringify(slice);
}

function optionValue(args, name, fallback) {
  const index = args.indexOf(name);
  return index === -1 ? fallback : args[index + 1];
}

async function main() {
  const root = path.resolve(process.argv[2] ?? '.');
  const args = process.argv.slice(3);
  const select = optionValue(args, '--view');
  if (!select) {
    throw new Error(
      'Usage: query-surface-contract.mjs <app-root> --view <id,...> [--limit 6] [--max-bytes 2048] [--output file]',
    );
  }
  const [surface, experience] = await Promise.all([
    'surface-contract.json',
    'experience-seed.json',
  ].map(fileName => readFile(path.join(root, 'industry', fileName), 'utf8').then(JSON.parse)));
  const result = querySurfaceContract({
    surface,
    experience,
    viewIds: select.split(',').filter(Boolean),
    limit: Number(optionValue(args, '--limit', MAX_ITEMS)),
    maxBytes: Number(optionValue(args, '--max-bytes', MAX_BYTES)),
  });
  const serialized = serializeSurfaceContractSlice(result);
  const output = optionValue(args, '--output');
  if (output) await writeFile(path.resolve(root, output), serialized);
  else process.stdout.write(serialized);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
