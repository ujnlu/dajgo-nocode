import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([left], [right]) => left.localeCompare(right, 'en'))
      .map(([key, item]) => [key, stable(item)]),
  );
}

export function digestStageInput(value) {
  return createHash('sha256').update(JSON.stringify(stable(value))).digest('hex');
}

async function readReceipts(appRoot) {
  try {
    return JSON.parse(await readFile(path.join(appRoot, '.manus/stage-receipts.json'), 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') return { schemaVersion: 1, stages: {} };
    throw error;
  }
}

export async function issueStageReceipt({
  appRoot,
  stage,
  inputDigest,
  policyVersion,
  status,
  output,
}) {
  const receipts = await readReceipts(appRoot);
  const receipt = {
    schemaVersion: 1,
    stage,
    inputDigest,
    policyVersion,
    status,
    output,
  };
  const next = {
    schemaVersion: 1,
    stages: { ...receipts.stages, [stage]: receipt },
  };
  const target = path.join(appRoot, '.manus/stage-receipts.json');
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, `${JSON.stringify(next, null, 2)}\n`);
  return receipt;
}

export async function reusableStageReceipt({ appRoot, stage, inputDigest, policyVersion }) {
  const receipt = (await readReceipts(appRoot)).stages?.[stage];
  if (
    receipt?.status !== 'passed'
    || receipt.inputDigest !== inputDigest
    || receipt.policyVersion !== policyVersion
  ) return null;
  return { ...receipt, reused: true };
}

// Every finalize stage used one digest over all of client/src, server, and industry.
// A repair edits product source by definition, so the shared key changed on every
// retry and `pnpm install` reinstalled dependencies that had not moved since the
// scaffold. Install depends on the dependency manifests and nothing else; keying it
// on those lets a repair round skip it while every source-dependent stage still
// reruns exactly as before.
const DEPENDENCY_INPUTS = ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', '.npmrc'];

export async function computeDependencyDigest(appRoot) {
  const hash = createHash('sha256');
  for (const relative of DEPENDENCY_INPUTS) {
    hash.update(relative);
    try {
      hash.update(await readFile(path.join(appRoot, relative)));
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error;
      hash.update('<absent>');
    }
  }
  // Patches are applied during install, so a changed patch must reinstall.
  const patchRoot = path.join(appRoot, 'patches');
  let patches = [];
  try {
    patches = (await readdir(patchRoot, { withFileTypes: true }))
      .filter(entry => entry.isFile())
      .map(entry => entry.name)
      .sort();
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
  for (const name of patches) {
    hash.update(`patches/${name}`);
    hash.update(await readFile(path.join(patchRoot, name)));
  }
  return hash.digest('hex');
}
