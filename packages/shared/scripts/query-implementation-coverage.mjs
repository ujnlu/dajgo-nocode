import { readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_LIMIT = 100;

function sourceContainsAnchor(source, anchor) {
  if (source.includes(anchor)) return true;
  const escaped = JSON.stringify(anchor).slice(1, -1);
  return escaped !== anchor && source.includes(escaped);
}

async function hasEvidence(requirement, appRoot) {
  for (const surface of requirement.requiredSurfaces ?? []) {
    const evidence = requirement.evidence?.[surface];
    if (!Array.isArray(evidence) || evidence.length === 0) return false;
    const surfaceSources = [];
    for (const item of evidence) {
      if (typeof item?.path !== 'string') return false;
      const resolvedPath = path.resolve(appRoot, item.path);
      if (resolvedPath !== appRoot && !resolvedPath.startsWith(`${appRoot}${path.sep}`)) {
        return false;
      }
      try {
        if (!(await stat(resolvedPath)).isFile()) return false;
        const source = await readFile(resolvedPath, 'utf8');
        if ((item.contains ?? []).some(anchor => !sourceContainsAnchor(source, anchor))) return false;
        surfaceSources.push(source);
      } catch {
        return false;
      }
    }
    const combinedSource = surfaceSources.join('\n');
    if (
      (requirement.contractAnchors ?? []).some(
        anchor => !sourceContainsAnchor(combinedSource, anchor),
      )
    ) {
      return false;
    }
  }
  return true;
}

export async function queryImplementationCoverage(inputPath, options = {}) {
  const manifest = JSON.parse(await readFile(inputPath, 'utf8'));
  const requirements = manifest.requirements ?? [];
  const inputDirectory = path.dirname(path.resolve(inputPath));
  const appRoot = path.basename(inputDirectory) === 'industry'
    ? path.dirname(inputDirectory)
    : inputDirectory;
  const statuses = await Promise.all(
    requirements.map(requirement => hasEvidence(requirement, appRoot)),
  );
  const evaluated = requirements.map((requirement, index) => ({
    requirement,
    evidenced: statuses[index],
  }));
  const byKindMap = new Map();
  let pending = 0;
  for (const [index, requirement] of requirements.entries()) {
    const evidenced = statuses[index];
    if (!evidenced) pending += 1;
    const counts = byKindMap.get(requirement.kind) ?? { total: 0, pending: 0 };
    counts.total += 1;
    if (!evidenced) counts.pending += 1;
    byKindMap.set(requirement.kind, counts);
  }
  const byKind = Object.fromEntries(byKindMap);
  const requestedKinds = new Set(options.kinds ?? []);
  const matched = evaluated.filter(({ requirement, evidenced }) =>
    (requestedKinds.size === 0 || requestedKinds.has(requirement.kind))
      && (!options.pendingOnly || !evidenced),
  );
  const requestedLimit = options.limit ?? 20;
  if (!Number.isInteger(requestedLimit) || requestedLimit < 1) {
    throw new Error('Coverage query limit must be a positive integer.');
  }
  const limit = Math.min(requestedLimit, MAX_LIMIT);
  const result = {
    summary: {
      total: requirements.length,
      pending,
      evidenced: requirements.length - pending,
      byKind,
      matched: matched.length,
      returned: Math.min(matched.length, limit),
      truncated: matched.length > limit,
    },
    requirements: matched.slice(0, limit).map(({ requirement, evidenced }) => ({
      key: requirement.key,
      kind: requirement.kind,
      label: requirement.label,
      requiredSurfaces: requirement.requiredSurfaces ?? [],
      anchorHints: (requirement.contractAnchors ?? []).slice(0, 6),
      status: evidenced ? 'evidenced' : 'pending',
    })),
  };
  if (options.outputPath) {
    await writeFile(options.outputPath, `${JSON.stringify(result, null, 2)}\n`);
  }
  return result;
}

async function main() {
  const args = process.argv.slice(2);
  const inputPath = args[0];
  const value = flag => {
    const index = args.indexOf(flag);
    return index >= 0 ? args[index + 1] : undefined;
  };
  if (!inputPath) {
    throw new Error('Usage: query-implementation-coverage.mjs <implementation-coverage.json> [--kinds action,auth] [--pending] [--limit 20] [--output file]');
  }
  const output = value('--output');
  const result = await queryImplementationCoverage(path.resolve(inputPath), {
    kinds: value('--kinds')?.split(',').filter(Boolean),
    pendingOnly: args.includes('--pending'),
    limit: value('--limit') ? Number(value('--limit')) : 20,
    outputPath: output ? path.resolve(output) : undefined,
  });
  if (!output) process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}

const invokedScript = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedScript === fileURLToPath(import.meta.url)) await main();
