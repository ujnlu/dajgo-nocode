import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const PRODUCT_PAGE = /\.(?:jsx|tsx)$/u;
const EXCLUDED_PAGE = /(?:^|\/)(?:NotFound|ComponentShowcase)\.(?:jsx|tsx)$|\.(?:test|spec)\.(?:jsx|tsx)$/u;

async function collectProductPages(appRoot) {
  const pageRoot = path.join(appRoot, 'client/src/pages');
  const pages = [];
  const visit = async directory => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        await visit(file);
        continue;
      }
      const relativePath = path.relative(pageRoot, file).split(path.sep).join('/');
      if (!PRODUCT_PAGE.test(relativePath) || EXCLUDED_PAGE.test(relativePath)) continue;
      const source = await readFile(file, 'utf8');
      const normalized = source
        .replace(/\/\*[\s\S]*?\*\//gu, '')
        .replace(/^\s*\/\/[^\n]*$/gmu, '')
        .replace(/\s+\/\/[^\n]*$/gmu, '')
        .replace(/\s+/gu, ' ')
        .trim();
      const topology = normalized
        .replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/gu, '""')
        .replace(/>[^<>{}]+</gu, '><')
        .replace(/\b\d+(?:\.\d+)?\b/gu, '0');
      pages.push({
        relativePath,
        fingerprint: createHash('sha256').update(normalized).digest('hex'),
        topologyFingerprint: createHash('sha256').update(topology).digest('hex'),
      });
    }
  };
  await visit(pageRoot);
  return pages;
}

export async function verifyGeneratedAppSet(appRoots) {
  if (appRoots.length < 2) throw new Error('Generated app set verification requires at least two app roots');
  const fingerprints = new Map();
  const topologyFingerprints = new Map();
  let productPagesChecked = 0;
  for (const appRoot of appRoots) {
    const resolvedRoot = path.resolve(appRoot);
    const appId =
      path.basename(resolvedRoot) === 'app'
        ? path.basename(path.dirname(resolvedRoot))
        : path.basename(resolvedRoot);
    for (const page of await collectProductPages(appRoot)) {
      productPagesChecked += 1;
      const key = `${path.basename(page.relativePath)}:${page.fingerprint}`;
      const matches = fingerprints.get(key) ?? [];
      matches.push({ appId, relativePath: page.relativePath });
      fingerprints.set(key, matches);
      const topologyKey = `${path.basename(page.relativePath)}:${page.topologyFingerprint}`;
      const topologyMatches = topologyFingerprints.get(topologyKey) ?? [];
      topologyMatches.push({
        appId,
        relativePath: page.relativePath,
        fingerprint: page.fingerprint,
      });
      topologyFingerprints.set(topologyKey, topologyMatches);
    }
  }
  const crossAppMatches = matches => [
    ...new Map(matches.map(match => [match.appId, match])).values(),
  ];
  const duplicates = [...fingerprints.values()]
    .map(crossAppMatches)
    .filter(matches => matches.length > 1);
  const warnings = duplicates.map(
    matches =>
      `${matches.map(match => match.appId).join(', ')} share an identical product page ${matches[0].relativePath}`,
  );
  for (const rawMatches of topologyFingerprints.values()) {
    const matches = crossAppMatches(rawMatches);
    if (matches.length < 2 || new Set(matches.map(match => match.fingerprint)).size === 1) continue;
    warnings.push(
      `${matches.map(match => match.appId).join(', ')} share the same product-page topology ${matches[0].relativePath} with literal-only variation`,
    );
  }
  return { appCount: appRoots.length, productPagesChecked, blocking: false, warnings };
}

async function main(argv) {
  console.log(JSON.stringify(await verifyGeneratedAppSet(argv), null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv.slice(2));
}
