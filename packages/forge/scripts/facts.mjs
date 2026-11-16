// The pack, queried instead of printed.
//
// `forge/brief.md` is a budget. `## Visual direction` now carries every row a pack
// has, but `## Industry knowledge` is still capped at 40 of a median 49, and the other
// eight indexes in a bundle -- views, rules, workflows, relations, actions -- reach the
// brief joined per entity and projected, not whole. None of that is missing; it is
// unread. The bundle on disk holds all of it, and reading one file is not the 41MB
// thirteen-index scan the precomputed bundles exist to avoid, so the tail belongs
// behind a query rather than in a prompt nobody can page back through.
//
// The default answer is the catalogue, not the content. A run that asks `what is in
// here` and gets 14,000 tokens of rows has paid the brief's whole budget again for
// something it did not choose -- so with no filter this returns section names and
// their counts, which is the map you need to ask the second question with.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { packBundle } from './precompute.mjs';

// The two prose indexes are `{section, text}`; everything else is a shaped row and is
// returned as it sits, because projecting it would be inventing a second vocabulary
// for facts the brief already names.
const PROSE = new Set(['visual', 'knowledge']);
const INDEXES = [
  'visual', 'knowledge', 'entities', 'states', 'actions',
  'workflows', 'rules', 'roles', 'relations', 'views',
];

async function packsFromRoot(root) {
  const briefPath = path.join(root, 'forge/brief.json');
  let brief;
  try {
    brief = JSON.parse(await readFile(briefPath, 'utf8'));
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
    return {
      blocked: `no ${briefPath}. Run \`forge brief\` first, or name a pack with --pack.`,
    };
  }
  const packs = brief.knowledge?.packs ?? brief.domain?.selectedPacks ?? [];
  if (packs.length === 0) {
    return { blocked: `${briefPath} names no pack. Pass --pack <id>.` };
  }
  return { packs };
}

function rowText(index, row) {
  if (PROSE.has(index)) return String(row.text ?? '');
  return JSON.stringify(row);
}

function matches(index, row, sections, search) {
  const section = PROSE.has(index) ? String(row.section ?? 'other') : index;
  if (sections.length > 0 && !sections.some(prefix => section === prefix || section.startsWith(`${prefix}.`))) {
    return false;
  }
  if (!search) return true;
  return rowText(index, row).toLocaleLowerCase().includes(search);
}

export async function queryFacts({
  root = '.',
  pack = null,
  indexes = ['visual', 'knowledge'],
  sections = [],
  search = '',
  limit = 40,
} = {}) {
  const wanted = indexes.includes('all') ? INDEXES : indexes;
  const unknown = wanted.filter(name => !INDEXES.includes(name));
  if (unknown.length > 0) {
    return {
      status: 'blocked',
      detail: `unknown index ${unknown.join(', ')}. Available: ${INDEXES.join(', ')}, or all.`,
    };
  }
  let packIds = pack ? [pack] : null;
  if (!packIds) {
    const resolved = await packsFromRoot(path.resolve(root));
    if (resolved.blocked) return { status: 'blocked', detail: resolved.blocked };
    packIds = resolved.packs;
  }
  const bundles = await Promise.all(packIds.map(async id => [id, await packBundle(id)]));
  const missing = bundles.filter(([, bundle]) => bundle === null).map(([id]) => id);
  if (missing.length > 0) {
    return {
      status: 'blocked',
      detail: `no precomputed bundle for ${missing.join(', ')}. `
        + 'Run `forge precompute`, or check the pack id against `forge brief`.',
    };
  }

  const needle = search.toLocaleLowerCase();
  const catalogue = {};
  const rows = [];
  let matched = 0;
  for (const [id, bundle] of bundles) {
    for (const index of wanted) {
      for (const row of bundle[index] ?? []) {
        const section = PROSE.has(index) ? String(row.section ?? 'other') : index;
        const key = wanted.length === 1 && PROSE.has(index) ? section : `${index}.${section}`;
        catalogue[key] = (catalogue[key] ?? 0) + 1;
        if (!matches(index, row, sections, needle)) continue;
        matched += 1;
        if (rows.length < limit) {
          rows.push(PROSE.has(index)
            ? { pack: id, index, section, text: row.text }
            : { pack: id, index, ...row });
        }
      }
    }
  }

  // No filter is a question about the shape, not the contents.
  if (sections.length === 0 && !search) {
    return {
      status: 'catalogue',
      packs: packIds,
      indexes: wanted,
      sections: catalogue,
      total: Object.values(catalogue).reduce((sum, count) => sum + count, 0),
      next: 'Ask for what you need: --section <name> (prefix match, repeatable) '
        + 'and/or --search <term>. --index all reaches the other eight indexes.',
    };
  }
  // The one row class that is a trap to read. The brief leaves `visualSystem.*` out
  // because a model told `canvas is #E8E6D2` writes the literal, and a literal does not
  // follow dark mode. Queryable, because a query tool that hides things is worse than
  // one that warns -- but never silently.
  const painted = rows.some(row => String(row.section ?? '').startsWith('visualSystem'));
  return {
    status: matched === 0 ? 'no-match' : 'ok',
    ...(painted
      ? {
        note: 'visualSystem rows are already compiled into client/src/business-theme.css. '
          + 'Paint with var(--business-color-*), var(--business-font-*), var(--business-space-*); '
          + 'a literal hex from these rows does not follow dark mode.',
      }
      : {}),
    packs: packIds,
    indexes: wanted,
    matched,
    returned: rows.length,
    ...(matched > rows.length ? { truncated: matched - rows.length, raiseWith: '--limit' } : {}),
    ...(matched === 0
      ? { detail: 'nothing matched. Run without --section/--search to see the section catalogue.' }
      : {}),
    rows,
  };
}
