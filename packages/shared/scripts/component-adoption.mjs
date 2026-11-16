import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const FINAL_STATUSES = new Set(['reuse', 'adapt', 'replace']);
const NON_PRODUCT_EVIDENCE =
  /(?:^|\/)(?:components\/ui|manus-business-components|pages\/ComponentShowcase)(?:\/|\.|$)|(?:^|\/)App\.[cm]?[jt]sx?$|(?:^|\/)(?:layout|shell)\.[cm]?[jt]sx?$/iu;

export function createComponentAdoptionManifest({ mode, candidates }) {
  const normalizedCandidates = candidates ?? [];
  const directSurfaceAdoptions = normalizedCandidates.filter(
    candidate => Array.isArray(candidate.suggestedSurfaces) && candidate.suggestedSurfaces.length > 0,
  ).length;
  return {
    schemaVersion: 1,
    selectionMode: mode,
    minimumBusinessComponentAdoptions:
      normalizedCandidates.length === 0
        ? 0
        : Math.max(1, directSurfaceAdoptions),
    decisions: normalizedCandidates.map(candidate => ({
      name: candidate.name,
      ...(candidate.importPath ? { importPath: candidate.importPath } : {}),
      selectedBecause: candidate.reasons ?? [],
      suggestedSurfaces: candidate.suggestedSurfaces ?? [],
      status: 'pending',
      rationale: '',
      evidence: [],
    })),
  };
}

function escapePattern(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

function importsAndRenders(source, decision) {
  const importTarget = decision.importPath
    ? escapePattern(decision.importPath)
    : `[^"']*manus-business-components/[^"']*${escapePattern(decision.name)}`;
  const imported = new RegExp(
    `import\\s+(?:type\\s+)?(?:\\{[^}]*\\b${escapePattern(decision.name)}\\b[^}]*\\}|${escapePattern(decision.name)})[\\s\\S]{0,240}?from\\s+["']${importTarget}["']`,
    'u',
  ).test(source);
  const rendered = new RegExp(`<${escapePattern(decision.name)}\\b`, 'u').test(source);
  return imported && rendered;
}

export function importsAndRendersBasePrimitive(source) {
  for (const match of source.matchAll(
    /import\s+(?:type\s+)?\{([^}]+)\}\s+from\s+["']@\/components\/ui\/[^"']+["']/gu,
  )) {
    const names = match[1]
      .split(',')
      .map(part => part.trim().split(/\s+as\s+/u).at(-1)?.trim())
      .filter(Boolean);
    if (names.some(name => new RegExp(`<${escapePattern(name)}\\b`, 'u').test(source))) {
      return true;
    }
  }
  return false;
}

async function productSources(root) {
  const sourceRoot = path.join(root, 'client/src');
  const results = [];
  async function visit(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'manus-business-components' || entry.name === 'ui') continue;
        await visit(absolute);
      } else if (/\.[cm]?[jt]sx?$/u.test(entry.name)) {
        const relative = path.relative(root, absolute).split(path.sep).join('/');
        if (!NON_PRODUCT_EVIDENCE.test(relative)) {
          results.push({ relative, source: await readFile(absolute, 'utf8') });
        }
      }
    }
  }
  await visit(sourceRoot).catch(error => {
    if (error?.code !== 'ENOENT') throw error;
  });
  return results.sort((left, right) => left.relative.localeCompare(right.relative));
}

export async function syncComponentAdoption(root) {
  const manifestPath = path.join(root, 'industry/component-adoption.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  const sources = await productSources(root);
  manifest.decisions = (manifest.decisions ?? []).map(decision => {
    if (decision.status === 'replace') return decision;
    const evidence = sources
      .filter(({ source }) => importsAndRenders(source, decision))
      .map(({ relative }) => relative);
    if (evidence.length === 0) return decision;
    return {
      ...decision,
      status: decision.status === 'adapt' ? 'adapt' : 'reuse',
      rationale:
        decision.rationale?.trim().length >= 12
          ? decision.rationale
          : 'Offline source inspection verified this component on a reachable product surface.',
      evidence,
    };
  });
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

function productEvidencePath(root, evidencePath) {
  if (typeof evidencePath !== 'string' || !evidencePath.startsWith('client/src/')) {
    throw new Error(
      `Component adoption evidence must be a client/src product path: ${evidencePath}`,
    );
  }
  const normalized = path.posix.normalize(evidencePath);
  if (
    normalized !== evidencePath ||
    normalized.includes('..') ||
    NON_PRODUCT_EVIDENCE.test(normalized)
  ) {
    throw new Error(
      `Component adoption evidence must point to a product page, not shell or library source: ${evidencePath}`,
    );
  }
  return path.join(root, ...normalized.split('/'));
}

async function selectedComponentFoundation(root) {
  const paths = [
    'industry/component-selection.json',
    'client/src/manus-business-components/selection.json',
    'industry/component-api.json',
  ];
  let expected;
  let directSurfaceAdoptions = 0;
  for (const relativePath of paths) {
    let document;
    try {
      document = JSON.parse(await readFile(path.join(root, relativePath), 'utf8'));
    } catch (error) {
      if (error?.code === 'ENOENT') continue;
      throw error;
    }
    const names = relativePath.endsWith('selection.json')
      ? document.components
      : document.components?.map(component => component.name);
    if (!Array.isArray(names)) {
      throw new Error(`${relativePath} must declare selected business components`);
    }
    const normalized = [...new Set(names)];
    if (expected && normalized.join('\n') !== expected.join('\n')) {
      throw new Error('Business component selection, API cards, and adoption decisions disagree');
    }
    expected = normalized;
    if (relativePath.endsWith('component-api.json')) {
      directSurfaceAdoptions = document.components.filter(
        component =>
          Array.isArray(component?.suggestedSurfaces) && component.suggestedSurfaces.length > 0,
      ).length;
    }
  }
  return {
    names: expected,
    directSurfaceAdoptions,
  };
}

export async function verifyComponentAdoption(root, manifest) {
  if (manifest?.schemaVersion !== 1 || !Array.isArray(manifest.decisions)) {
    throw new Error('component-adoption.json must use schemaVersion 1 with decisions');
  }
  const counts = { reuse: 0, adapt: 0, replace: 0 };
  const names = new Set();
  // Every decision is judged before anything throws; a five-component selection
  // otherwise costs up to five finalize rounds to learn five separate defects.
  const problems = [];
  for (const decision of manifest.decisions) {
    if (typeof decision?.name !== 'string' || !decision.name.trim()) {
      throw new Error('Component adoption decision requires a component name');
    }
    if (names.has(decision.name)) {
      throw new Error(`Duplicate component adoption decision: ${decision.name}`);
    }
    names.add(decision.name);
    if (!FINAL_STATUSES.has(decision.status)) {
      // Saying only "pending" sent the model to `replace` without the fields a
      // replacement needs, so the next run failed on the missing field instead --
      // two finalize rounds for one decision. State the whole shape up front.
      // And lead with the cause: pending means no product source imports and renders
      // it, and the sync finalizes the decision itself as soon as one does. Presenting
      // the JSON first sent a repair to hand-write `reuse` with no rendering surface,
      // which the evidence check below then rejects — a second wasted round.
      problems.push(
        `Component adoption decision is pending for ${decision.name} because no product source imports and renders it. Render ${decision.name} in the View it was selected for and the decision finalizes itself on the next run — evidence is read from source, not declared. If something else renders that View instead, record the replacement in industry/component-adoption.json: {"status":"replace","rationale":"<12+ chars>","evidence":["<product file>"],"replacement":{"kind":"indexed-component"|"custom-business-component"|"native-semantics","name":"<3+ chars>"}}. A hand-written {"status":"reuse"|"adapt","rationale":"<12+ chars>","evidence":["<product file>"]} is accepted only when those files really import and render it.`,
      );
      continue;
    }
    if (typeof decision.rationale !== 'string' || decision.rationale.trim().length < 12) {
      problems.push(`Component adoption decision requires a concrete rationale (12+ characters saying why) for ${decision.name}`);
      continue;
    }
    if (!Array.isArray(decision.evidence) || decision.evidence.length === 0) {
      problems.push(`Component adoption decision requires product evidence for ${decision.name}: list the product files that import and render it`);
      continue;
    }
    if (decision.status === 'replace') {
      if (
        !decision.replacement ||
        !['indexed-component', 'custom-business-component', 'native-semantics'].includes(
          decision.replacement.kind,
        ) ||
        typeof decision.replacement.name !== 'string' ||
        decision.replacement.name.trim().length < 3
      ) {
        problems.push(
          `Replacement decision for ${decision.name} requires replacement.kind (indexed-component | custom-business-component | native-semantics) and replacement.name (3+ chars naming what renders instead)`,
        );
        continue;
      }
    }
    let hasAdoptionEvidence = false;
    let hasReplacementEvidence = false;
    let hasBasePrimitiveEvidence = false;
    for (const evidencePath of decision.evidence) {
      const source = await readFile(productEvidencePath(root, evidencePath), 'utf8');
      if (['reuse', 'adapt'].includes(decision.status)) {
        hasAdoptionEvidence ||= importsAndRenders(source, decision);
      }
      if (decision.status === 'replace') {
        hasReplacementEvidence ||= source.includes(decision.replacement.name);
        if (decision.replacement.kind === 'custom-business-component') {
          hasBasePrimitiveEvidence ||= importsAndRendersBasePrimitive(source);
        }
      }
    }
    if (['reuse', 'adapt'].includes(decision.status) && !hasAdoptionEvidence) {
      problems.push(`Adoption evidence must import and render ${decision.name}; the listed files reference neither`);
      continue;
    }
    if (decision.status === 'replace' && !hasReplacementEvidence) {
      problems.push(`Replacement evidence does not reference ${decision.replacement.name}`);
      continue;
    }
    if (
      decision.status === 'replace' &&
      decision.replacement.kind === 'custom-business-component' &&
      !hasBasePrimitiveEvidence
    ) {
      problems.push(
        `Custom replacement ${decision.replacement.name} must import and render an indexed base UI primitive instead of hand-rolled controls`,
      );
      continue;
    }
    counts[decision.status] += 1;
  }
  if (problems.length > 0) {
    throw new Error(
      `Component adoption is incomplete; fix every decision below in one repair phase:\n${problems.join('\n')}`,
    );
  }
  const selectedFoundation = await selectedComponentFoundation(root);
  const selectedNames = selectedFoundation.names;
  if (
    selectedNames &&
    (selectedNames.length !== names.size || selectedNames.some(name => !names.has(name)))
  ) {
    throw new Error('Business component selection, API cards, and adoption decisions disagree');
  }
  const derivedMinimum =
    (selectedNames?.length ?? manifest.decisions.length) === 0
      ? 0
      : Math.max(1, selectedFoundation.directSurfaceAdoptions);
  const minimumAdoptions = Math.max(
    derivedMinimum,
    Number.isInteger(manifest.minimumBusinessComponentAdoptions)
      ? manifest.minimumBusinessComponentAdoptions
      : 0,
  );
  if (counts.reuse + counts.adapt < minimumAdoptions) {
    throw new Error(
      `Component adoption must import and render at least ${minimumAdoptions} selected business component(s); found ${counts.reuse + counts.adapt}`,
    );
  }
  return { decisions: manifest.decisions.length, ...counts };
}
