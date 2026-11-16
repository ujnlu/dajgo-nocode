import { createHash } from 'node:crypto';
import { access, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const STRUCTURE_EVIDENCE_KINDS = ['layout', 'signature', 'responsive'];
const SOURCE_EXTENSIONS = new Set(['.css', '.html', '.js', '.jsx', '.ts', '.tsx']);
const MEDIA_TAGS = {
  illustration: new Set(['img', 'picture', 'svg']),
  photography: new Set(['img', 'picture']),
  iconography: new Set(['img', 'svg']),
  video: new Set(['video']),
  chart: new Set(['svg', 'canvas']),
  diagram: new Set(['svg', 'canvas']),
  map: new Set(['img', 'svg', 'canvas']),
  canvas: new Set(['canvas']),
};
const AUDIENCE_VISUAL_KINDS = {
  toc: new Set(['photography', 'illustration', 'video']),
  tob: new Set(['chart', 'diagram', 'map', 'canvas']),
};

function valueHash(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function recommendationHash(recommendation) {
  return valueHash(recommendation);
}

function assertIdentifier(value, label) {
  if (typeof value !== 'string' || !/^[a-z0-9][a-z0-9-]*$/u.test(value)) {
    throw new Error(`visualReferenceAnalysis ${label} must be a kebab-case identifier`);
  }
}

function normalizeRegions(regions, label) {
  if (!Array.isArray(regions) || regions.length === 0) {
    throw new Error(`visualReferenceAnalysis requires non-empty ${label}`);
  }
  const seen = new Set();
  return regions.map((region, index) => {
    const id = region?.id ?? region?.viewId;
    assertIdentifier(id, `${label}[${index}].id`);
    if (seen.has(id)) throw new Error(`visualReferenceAnalysis has duplicate ${label} id: ${id}`);
    seen.add(id);
    if (typeof region?.role !== 'string' || !region.role.trim()) {
      throw new Error(`visualReferenceAnalysis ${label}[${index}].role is required`);
    }
    return region;
  });
}

function normalizeStructureContract(contract, source) {
  const desktopRegions = normalizeRegions(contract?.desktopRegions, 'desktopRegions');
  const mobileRegions = normalizeRegions(contract?.mobileRegions, 'mobileRegions');
  assertIdentifier(contract?.signature?.id, 'signature.id');
  if (
    typeof contract.signature.description !== 'string' ||
    !contract.signature.description.trim()
  ) {
    throw new Error('visualReferenceAnalysis signature.description is required');
  }
  const mediaRoles = contract.mediaRoles ?? [];
  if (!Array.isArray(mediaRoles))
    throw new Error('visualReferenceAnalysis mediaRoles must be an array');
  const mediaIds = new Set();
  for (const [index, media] of mediaRoles.entries()) {
    assertIdentifier(media?.id, `mediaRoles[${index}].id`);
    if (mediaIds.has(media.id))
      throw new Error(`visualReferenceAnalysis has duplicate media id: ${media.id}`);
    mediaIds.add(media.id);
    if (!MEDIA_TAGS[media.kind]) {
      throw new Error(`visualReferenceAnalysis has unsupported media kind: ${media.kind}`);
    }
    if (!Number.isInteger(media.minimum) || media.minimum < 1) {
      throw new Error(
        `visualReferenceAnalysis mediaRoles[${index}].minimum must be a positive integer`,
      );
    }
  }
  return {
    source,
    desktopRegions,
    mobileRegions,
    signature: contract.signature,
    mediaRoles,
  };
}

function requiredText(value, label) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`visualContentPlan ${label} is required`);
  }
  return value.trim();
}

export function normalizeVisualContentPlan(plan, expectedAudience) {
  if (!plan || typeof plan !== 'object') {
    return { audience: expectedAudience || 'toc', items: [] };
  }
  if (!AUDIENCE_VISUAL_KINDS[plan.audience]) {
    throw new Error('visualContentPlan audience must be toc or tob');
  }
  if (expectedAudience && plan.audience !== expectedAudience) {
    throw new Error(
      `visualContentPlan audience ${plan.audience} does not match business pack ${expectedAudience}`,
    );
  }
  if (!Array.isArray(plan.items) || plan.items.length === 1) {
    throw new Error('visualContentPlan requires at least two purposeful visual roles');
  }
  const ids = new Set();
  const items = plan.items.map((item, index) => {
    assertIdentifier(item?.id, `items[${index}].id`);
    if (ids.has(item.id)) throw new Error(`visualContentPlan has duplicate id: ${item.id}`);
    ids.add(item.id);
    if (!MEDIA_TAGS[item.kind]) {
      throw new Error(`visualContentPlan has unsupported media kind: ${item.kind}`);
    }
    if (!Number.isInteger(item.minimum) || item.minimum < 1) {
      throw new Error(`visualContentPlan items[${index}].minimum must be a positive integer`);
    }
    return {
      id: item.id,
      page: requiredText(item.page, `items[${index}].page`),
      kind: item.kind,
      purpose: requiredText(item.purpose, `items[${index}].purpose`),
      dataSource: requiredText(item.dataSource, `items[${index}].dataSource`),
      accessibilityLabel: requiredText(
        item.accessibilityLabel,
        `items[${index}].accessibilityLabel`,
      ),
      minimum: item.minimum,
    };
  });
  if (
    items.length > 0 &&
    !items.some(item => AUDIENCE_VISUAL_KINDS[plan.audience].has(item.kind))
  ) {
    const expected =
      plan.audience === 'toc' ? 'photography or illustration' : 'chart, diagram, map, or canvas';
    throw new Error(`visualContentPlan for ${plan.audience} requires ${expected}`);
  }
  return { audience: plan.audience, items };
}

function recommendationStructure(recommendation) {
  const regions = recommendation.viewPresentation?.length
    ? recommendation.viewPresentation
    : [{ viewId: 'primary-workspace', role: 'primary' }];
  return normalizeStructureContract(
    {
      desktopRegions: regions,
      mobileRegions: regions,
      signature: {
        id: 'industry-signature',
        description: recommendation.signatureElement || 'Primary industry workspace signature',
      },
      mediaRoles: [],
    },
    'visual-recommendation',
  );
}

export function createVisualAdoptionManifest({
  recommendation,
  businessPack,
  visualReferencePack,
  hasVisualReference,
  visualReferenceAnalysis,
  visualOverrideReason,
  visualOverride,
  visualContentPlan,
}) {
  const mode = visualOverrideReason
    ? 'user-directed'
    : hasVisualReference
      ? 'reference-advisory'
      : 'recommendation-advisory';
  const recommendationAdvice = {
    colorTokens: recommendation.visualSystem?.colorTokens ?? [],
    typography: recommendation.visualSystem?.typography ?? [],
    layoutTopology: recommendation.layoutTopology ?? {},
    signatureElement: recommendation.signatureElement ?? '',
    responsiveTransformations: recommendation.responsiveTransformations ?? [],
    antiPatterns: recommendation.antiPatterns ?? [],
  };
  const minimumContract =
    mode === 'user-directed' && visualOverride
      ? { ...recommendationAdvice, ...visualOverride }
      : recommendationAdvice;
  const structureContract =
    mode === 'reference-advisory' && visualReferenceAnalysis
      ? normalizeStructureContract(visualReferenceAnalysis, 'visual-reference')
      : mode === 'user-directed' && visualOverride?.structureContract
        ? normalizeStructureContract(visualOverride.structureContract, 'user-directed')
        : recommendationStructure(recommendation);
  const expectedAudience = String(businessPack ?? '').split('/')[0];
  const normalizedVisualContentPlan = normalizeVisualContentPlan(
    visualContentPlan,
    expectedAudience,
  );
  const structureMediaIds = new Set(structureContract.mediaRoles.map(media => media.id));
  for (const item of normalizedVisualContentPlan.items) {
    if (structureMediaIds.has(item.id)) {
      throw new Error(`visualContentPlan id conflicts with structure media role: ${item.id}`);
    }
  }
  return {
    schemaVersion: 4,
    mode,
    enforcement: 'advisory',
    blocking: false,
    status: 'pending',
    businessPack,
    visualReferencePack: visualReferencePack ?? null,
    visualOverrideReason: visualOverrideReason ?? null,
    recommendationSha256: recommendationHash(recommendation),
    visualReferenceAnalysisSha256:
      mode === 'reference-advisory' && visualReferenceAnalysis
        ? valueHash(visualReferenceAnalysis)
        : null,
    sources: {
      recommendation: 'industry/visual-recommendation.json',
      visualReference: hasVisualReference ? 'industry/visual-reference.webp' : null,
      visualReferenceAnalysis:
        mode === 'reference-advisory' && visualReferenceAnalysis
          ? 'industry/visual-reference-analysis.json'
          : null,
    },
    minimumContract,
    structureContract,
    visualContentPlan: normalizedVisualContentPlan,
    evidence: [],
    deviations: [],
  };
}

async function collectSourceFiles(root) {
  const files = [];
  const sourceRoot = path.join(root, 'client/src');
  const ignoredRoot = path.join(sourceRoot, 'manus-business-components');
  const visit = async directory => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const absolute = path.join(directory, entry.name);
      if (absolute === ignoredRoot) continue;
      if (entry.isDirectory()) await visit(absolute);
      else if (SOURCE_EXTENSIONS.has(path.extname(entry.name))) files.push(absolute);
    }
  };
  await visit(sourceRoot);
  return files.sort();
}

function findAnchor(sources, candidates) {
  for (const candidate of candidates.filter(Boolean)) {
    const normalizedCandidate = candidate.toLowerCase();
    for (const source of sources) {
      if (source.content.toLowerCase().includes(normalizedCandidate)) {
        return { file: source.file, anchor: candidate };
      }
    }
  }
  return undefined;
}

function typographyCandidates(family) {
  return String(family)
    .split(',')
    .map(value => value.trim().replace(/^['"]|['"]$/gu, ''))
    .filter(value => value.length > 2);
}

function colorTokenEvidence(sources, token) {
  const exact = findAnchor(sources, [token.value]);
  if (exact) return { kind: 'color', trait: token.token, adoptedValue: token.value, ...exact };
  const propertyPattern = new RegExp(`--${String(token.token).replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}\\s*:\\s*([^;}]+)`, 'iu');
  for (const source of sources) {
    const match = source.content.match(propertyPattern);
    if (match) {
      return {
        kind: 'color', trait: token.token, adoptedValue: match[1].trim(),
        file: source.file, anchor: `--${token.token}`,
      };
    }
  }
  return undefined;
}

function skipQuotedSource(source, start, quote) {
  let cursor = start + 1;
  while (cursor < source.length) {
    if (source[cursor] === '\\') cursor += 2;
    else if (source[cursor] === quote) return cursor + 1;
    else cursor += 1;
  }
  return source.length;
}

function skipRegexSource(source, start) {
  let cursor = start + 1;
  let inCharacterClass = false;
  while (cursor < source.length) {
    if (source[cursor] === '\\') cursor += 2;
    else if (source[cursor] === '[') {
      inCharacterClass = true;
      cursor += 1;
    } else if (source[cursor] === ']') {
      inCharacterClass = false;
      cursor += 1;
    } else if (source[cursor] === '/' && !inCharacterClass) {
      cursor += 1;
      while (/[a-z]/iu.test(source[cursor] ?? '')) cursor += 1;
      return cursor;
    } else cursor += 1;
  }
  return source.length;
}

function startsRegexLiteral(source, cursor) {
  if (source[cursor] !== '/' || source[cursor + 1] === '/' || source[cursor + 1] === '*') {
    return false;
  }
  let previous = cursor - 1;
  while (/\s/u.test(source[previous] ?? '')) previous -= 1;
  return previous < 0 || /[=(,:!&|?\[{;]/u.test(source[previous]);
}

function domTags(source) {
  const tags = [];
  let cursor = 0;
  while (cursor < source.length) {
    if (source.startsWith('//', cursor)) {
      cursor = source.indexOf('\n', cursor + 2);
      if (cursor === -1) break;
      continue;
    }
    if (source.startsWith('/*', cursor)) {
      const end = source.indexOf('*/', cursor + 2);
      cursor = end === -1 ? source.length : end + 2;
      continue;
    }
    if (startsRegexLiteral(source, cursor)) {
      cursor = skipRegexSource(source, cursor);
      continue;
    }
    if (source[cursor] === '"' || source[cursor] === "'" || source[cursor] === '`') {
      cursor = skipQuotedSource(source, cursor, source[cursor]);
      continue;
    }
    if (source[cursor] !== '<' || !/[a-z]/u.test(source[cursor + 1] ?? '')) {
      cursor += 1;
      continue;
    }
    let nameEnd = cursor + 2;
    while (/[a-z0-9-]/u.test(source[nameEnd] ?? '')) nameEnd += 1;
    if (!/[\s/>]/u.test(source[nameEnd] ?? '')) {
      cursor += 1;
      continue;
    }
    let tagEnd = nameEnd;
    while (tagEnd < source.length && source[tagEnd] !== '>') {
      if (source[tagEnd] === '"' || source[tagEnd] === "'") {
        tagEnd = skipQuotedSource(source, tagEnd, source[tagEnd]);
      } else tagEnd += 1;
    }
    if (tagEnd < source.length) {
      tags.push({
        tag: source.slice(cursor + 1, nameEnd),
        source: source.slice(cursor, tagEnd + 1),
      });
    }
    cursor = tagEnd + 1;
  }
  return tags;
}

function domAttributeEntries(source, attribute) {
  const entries = [];
  const attributePattern = new RegExp(`\\b${attribute}\\s*=\\s*["']([^"']+)["']`, 'u');
  for (const tag of domTags(source)) {
    const attributeMatch = tag.source.match(attributePattern);
    if (attributeMatch) {
      entries.push({
        tag: tag.tag,
        source: tag.source,
        values: attributeMatch[1].split(/\s+/u),
      });
    }
  }
  return entries;
}

function contractTokenEvidence(sources, kind, id) {
  const token = `${kind}:${id}`;
  for (const source of sources) {
    if (
      domAttributeEntries(source.content, 'data-visual-contract').some(entry =>
        entry.values.includes(token),
      )
    ) {
      return { kind, trait: id, file: source.file, anchor: token };
    }
  }
  return undefined;
}

function mediaEvidence(sources, media) {
  const allowedTags = MEDIA_TAGS[media.kind];
  const matches = [];
  for (const source of sources) {
    for (const entry of domAttributeEntries(source.content, 'data-visual-media')) {
      const hasAccessibleName = /\b(?:alt|aria-label|aria-labelledby)\s*=\s*["'][^"']+["']/u.test(
        entry.source,
      );
      if (entry.values.includes(media.id) && allowedTags.has(entry.tag) && hasAccessibleName) {
        matches.push({
          kind: 'media',
          trait: media.id,
          mediaKind: media.kind,
          file: source.file,
          anchor: media.id,
          tag: entry.tag,
        });
      }
    }
  }
  return matches.slice(0, media.minimum);
}

function requiredMedia(manifest) {
  return [
    ...(manifest.structureContract?.mediaRoles ?? []),
    ...(manifest.visualContentPlan?.items ?? []),
  ];
}

function requiredRegionIds(regions) {
  return [...new Set(regions.map(region => region.id ?? region.viewId))];
}

// "Missing visual adoption evidence" named nothing, so a repair round could only
// guess which token, region, or media role was short. The data is already here.
export function missingVisualEvidence(manifest, evidence) {
  const missing = [];
  for (const token of manifest.minimumContract.colorTokens) {
    if (!evidence.some(item => item.kind === 'color' && item.trait === token.token)) {
      missing.push(`color:${token.token}`);
    }
  }
  for (const type of manifest.minimumContract.typography) {
    if (!evidence.some(item => item.kind === 'typography' && item.trait === type.role)) {
      missing.push(`typography:${type.role}`);
    }
  }
  for (const id of requiredRegionIds(manifest.structureContract.desktopRegions)) {
    if (!evidence.some(item => item.kind === 'layout' && item.trait === id)) {
      missing.push(`layout:${id}`);
    }
  }
  for (const id of requiredRegionIds(manifest.structureContract.mobileRegions)) {
    if (!evidence.some(item => item.kind === 'responsive' && item.trait === id)) {
      missing.push(`responsive:${id}`);
    }
  }
  const signatureId = manifest.structureContract.signature.id;
  if (!evidence.some(item => item.kind === 'signature' && item.trait === signatureId)) {
    missing.push(`signature:${signatureId}`);
  }
  for (const media of requiredMedia(manifest)) {
    const have = evidence.filter(item => item.kind === 'media' && item.trait === media.id).length;
    if (have < media.minimum) missing.push(`media:${media.id} (have ${have}, need ${media.minimum})`);
  }
  return missing;
}

function evidenceComplete(manifest, evidence) {
  const colorCovered = manifest.minimumContract.colorTokens.every(token =>
    evidence.some(item => item.kind === 'color' && item.trait === token.token),
  );
  const typographyCovered = manifest.minimumContract.typography.every(type =>
    evidence.some(item => item.kind === 'typography' && item.trait === type.role),
  );
  const desktopCovered = requiredRegionIds(manifest.structureContract.desktopRegions).every(id =>
    evidence.some(item => item.kind === 'layout' && item.trait === id),
  );
  const mobileCovered = requiredRegionIds(manifest.structureContract.mobileRegions).every(id =>
    evidence.some(item => item.kind === 'responsive' && item.trait === id),
  );
  const signatureCovered = evidence.some(
    item => item.kind === 'signature' && item.trait === manifest.structureContract.signature.id,
  );
  const mediaCovered = requiredMedia(manifest).every(
    media =>
      evidence.filter(item => item.kind === 'media' && item.trait === media.id).length >=
      media.minimum,
  );
  return (
    colorCovered &&
    typographyCovered &&
    desktopCovered &&
    mobileCovered &&
    signatureCovered &&
    mediaCovered
  );
}

export async function syncVisualAdoption(root, options = {}) {
  const manifestPath = path.join(root, 'industry/visual-adoption.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  if (!options.discover) return manifest;
  const sourceFiles = await collectSourceFiles(root);
  const sources = await Promise.all(
    sourceFiles.map(async file => ({
      file: path.relative(root, file),
      content: await readFile(file, 'utf8'),
    })),
  );
  const evidence = [];
  for (const token of manifest.minimumContract.colorTokens) {
    const match = colorTokenEvidence(sources, token);
    if (match) evidence.push(match);
  }
  for (const type of manifest.minimumContract.typography) {
    const match = findAnchor(sources, typographyCandidates(type.family));
    if (match) evidence.push({ kind: 'typography', trait: type.role, ...match });
  }
  for (const id of requiredRegionIds(manifest.structureContract.desktopRegions)) {
    const match = contractTokenEvidence(sources, 'layout', id);
    if (match) evidence.push(match);
  }
  for (const id of requiredRegionIds(manifest.structureContract.mobileRegions)) {
    const match = contractTokenEvidence(sources, 'responsive', id);
    if (match) evidence.push(match);
  }
  const signature = contractTokenEvidence(
    sources,
    'signature',
    manifest.structureContract.signature.id,
  );
  if (signature) evidence.push(signature);
  for (const media of requiredMedia(manifest)) evidence.push(...mediaEvidence(sources, media));
  manifest.evidence = evidence;
  manifest.status = evidenceComplete(manifest, evidence) ? 'verified' : 'pending';
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

async function readReferenceAnalysis(root, manifest) {
  if (!new Set(['reference-advisory', 'follow-structure']).has(manifest.mode)) return undefined;
  if (!manifest.sources?.visualReferenceAnalysis) return undefined;
  const analysis = JSON.parse(
    await readFile(path.join(root, 'industry/visual-reference-analysis.json'), 'utf8'),
  );
  if (manifest.visualReferenceAnalysisSha256 !== valueHash(analysis)) {
    throw new Error('Visual reference analysis hash is stale');
  }
  return analysis;
}

export async function verifyVisualAdoption(root, options = {}) {
  const recommendation = JSON.parse(
    await readFile(path.join(root, 'industry/visual-recommendation.json'), 'utf8'),
  );
  const manifest = JSON.parse(
    await readFile(path.join(root, 'industry/visual-adoption.json'), 'utf8'),
  );
  const warnings = [];
  if (manifest.recommendationSha256 !== recommendationHash(recommendation)) {
    warnings.push('Visual adoption recommendation hash is stale');
  }
  const supportedModes = new Set([
    'reference-advisory',
    'recommendation-advisory',
    'user-directed',
    'follow-structure',
    'recommendation-constrained',
  ]);
  if (!supportedModes.has(manifest.mode)) {
    warnings.push(`Unsupported visual adoption mode: ${manifest.mode}`);
  }
  let visualReferenceAnalysis;
  try {
    visualReferenceAnalysis = await readReferenceAnalysis(root, manifest);
  } catch (error) {
    warnings.push(error instanceof Error ? error.message : String(error));
  }
  const expectedAudience = String(manifest.businessPack ?? '').split('/')[0];
  let normalizedVisualContentPlan = { audience: expectedAudience || 'toc', items: [] };
  try {
    normalizedVisualContentPlan = normalizeVisualContentPlan(
      manifest.visualContentPlan,
      expectedAudience,
    );
    if (JSON.stringify(manifest.visualContentPlan) !== JSON.stringify(normalizedVisualContentPlan)) {
      warnings.push('visualContentPlan is stale or not normalized');
    }
  } catch (error) {
    warnings.push(error instanceof Error ? error.message : String(error));
  }
  if (manifest.mode !== 'user-directed') {
    try {
      const expected = createVisualAdoptionManifest({
        recommendation,
        businessPack: manifest.businessPack,
        visualReferencePack: manifest.visualReferencePack,
        hasVisualReference: new Set(['reference-advisory', 'follow-structure']).has(manifest.mode),
        visualReferenceAnalysis,
        visualContentPlan: normalizedVisualContentPlan,
      });
      if (JSON.stringify(manifest.minimumContract) !== JSON.stringify(expected.minimumContract)) {
        warnings.push('Visual adoption advice does not match visual-recommendation.json');
      }
      if (JSON.stringify(manifest.structureContract) !== JSON.stringify(expected.structureContract)) {
        warnings.push('Visual adoption structure advice is stale');
      }
    } catch (error) {
      warnings.push(error instanceof Error ? error.message : String(error));
    }
  }
  const hasVisualReference = await access(path.join(root, 'industry/visual-reference.webp'))
    .then(() => true)
    .catch(() => false);
  if (new Set(['reference-advisory', 'follow-structure']).has(manifest.mode) && !hasVisualReference) {
    warnings.push('Reference-based visual advice has no industry/visual-reference.webp');
  }
  if (hasVisualReference && new Set(['recommendation-advisory', 'recommendation-constrained']).has(manifest.mode)) {
    warnings.push('A visual reference is available but the manifest records recommendation advice');
  }
  if (manifest.mode === 'user-directed' && !manifest.visualOverrideReason?.trim()) {
    warnings.push('user-directed visual advice has no visualOverrideReason');
  }
  if (options.phase === 'scaffold') {
    return { mode: manifest.mode, status: manifest.status, blocking: false, warnings };
  }
  const missingEvidence = missingVisualEvidence(manifest, manifest.evidence);
  if (manifest.status !== 'verified' || missingEvidence.length > 0) {
    warnings.push(
      missingEvidence.length > 0
        ? `Missing visual adoption evidence for ${missingEvidence.join(', ')}`
        : `Visual adoption status is ${manifest.status}, not verified`,
    );
  }
  const requiredKinds = [
    ...STRUCTURE_EVIDENCE_KINDS,
    ...(manifest.minimumContract.colorTokens.length > 0 ? ['color'] : []),
    ...(manifest.minimumContract.typography.length > 0 ? ['typography'] : []),
    ...(requiredMedia(manifest).length > 0 ? ['media'] : []),
  ];
  const kinds = new Set(manifest.evidence.map(item => item.kind));
  const missingKinds = requiredKinds.filter(kind => !kinds.has(kind));
  if (missingKinds.length > 0) {
    warnings.push(`Missing visual adoption evidence kinds: ${missingKinds.join(', ')}`);
  }
  const sourceFiles = await collectSourceFiles(root);
  const sourceMap = new Map(
    await Promise.all(
      sourceFiles.map(async file => [path.relative(root, file), await readFile(file, 'utf8')]),
    ),
  );
  for (const item of manifest.evidence) {
    const source = sourceMap.get(item.file);
    if (source === undefined) {
      warnings.push(`Invalid visual adoption evidence path: ${item.file}`);
      continue;
    }
    if (item.kind === 'layout' || item.kind === 'signature' || item.kind === 'responsive') {
      if (
        !domAttributeEntries(source, 'data-visual-contract').some(entry =>
          entry.values.includes(`${item.kind}:${item.trait}`),
        )
      ) {
        warnings.push(`Stale visual adoption evidence: ${item.file}#${item.anchor}`);
      }
    } else if (item.kind === 'media') {
      if (
        !domAttributeEntries(source, 'data-visual-media').some(
          entry => entry.values.includes(item.trait) && MEDIA_TAGS[item.mediaKind]?.has(entry.tag),
        )
      ) {
        warnings.push(`Stale visual adoption evidence: ${item.file}#${item.anchor}`);
      }
    } else if (!source.toLowerCase().includes(String(item.anchor).toLowerCase())) {
      warnings.push(`Stale visual adoption evidence: ${item.file}#${item.anchor}`);
    }
  }
  if (options.blockPending && (manifest.status !== 'verified' || warnings.length > 0)) {
    throw new Error(
      `Visual adoption is pending or stale: ${warnings.join('; ') || 'verified evidence is missing'}`,
    );
  }
  return {
    mode: manifest.mode,
    status: manifest.status,
    evidence: manifest.evidence.length,
    blocking: Boolean(options.blockPending),
    warnings,
  };
}

async function main() {
  const root = process.argv[2];
  if (!root)
    throw new Error('Usage: sync-visual-adoption.mjs <generated-app-directory> [--discover]');
  const resolvedRoot = path.resolve(root);
  const result = process.argv.includes('--discover')
    ? await syncVisualAdoption(resolvedRoot, { discover: true })
    : await verifyVisualAdoption(resolvedRoot);
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}

const invokedScript = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedScript === fileURLToPath(import.meta.url)) await main();
