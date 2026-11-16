// The one place a model still decides something about *layout*, and it decides it once
// per product rather than once per page.
//
// `forge derive` authors the domain; this authors the composition. Both are single passes
// whose output is then applied deterministically, and the reason this one is cheap is the
// same reason the renderer is: every page draws through the same seven structures, so the
// decision space is not the page count.
//
// Measured on two real products: a 62-View hotel console has **4** distinct
// `role × canonicalKind` pairs and an 18-View support console has **9**. So a pass here
// makes single-digit decisions. Authoring one line per page would be authoring the same
// line forty times.
//
// The input a model reads is the pack's own `industry/visual-recommendation.json` — every
// one of the 416 ships one, and its `viewPresentation[].composition` is prose written for
// exactly this decision ("Use an exception command queue, not a KPI dashboard", "Use a
// dense SLA-sorted queue with customer tier visible"). What this command takes back is the
// structured residue of that reading, keyed by the pair, because a class name is something
// a renderer can apply and a sentence is not.
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { resolveAppRoot } from './lib/app-root.mjs';

// Every key a composition entry may set, and the only values each accepts. A closed
// vocabulary on purpose: an open one would let a pass invent a token no component reads,
// which fails silently and looks like the pass did nothing.
export const COMPOSITION_KEYS = {
  // Row and card breathing room. `compact` is for a surface someone scans (a queue), and
  // `comfortable` for one someone reads.
  density: ['comfortable', 'compact'],
  // How much of the page this surface is allowed to claim. `primary` gets the full page
  // header and the widest container; `quiet` is a supporting page that should not compete.
  emphasis: ['primary', 'normal', 'quiet'],
  // Whether the rows arrive already sorted into the thing they are waiting on.
  //
  // This is the setting the catalogue asks for most and the renderer could not express:
  // `Status-first work queue with visible transition affordances` is the single most
  // common `entityPresentation.preferredPattern` in the corpus (266 of 1,086 entries),
  // and every product rendered it as the same flat table as everything else. A queue
  // whose states are collapsed into one column is a list of records; the same rows under
  // their own state headings are a queue, and that difference is the whole sentence.
  //
  // `status` groups by the entity's lifecycle field and needs one to exist -- a View
  // whose entity declares no lifecycle renders flat whatever this says, because a
  // heading per distinct value of an ordinary select is noise, not a queue.
  grouping: ['none', 'status'],
  // What the record's own photograph is allowed to be: one more column, or the thing the
  // surface is made of.
  //
  // `Compact media-assisted grid with status and inventory context` is the corpus's
  // second most common `entityPresentation.preferredPattern` (33 entries), and its own
  // rationale says why a table cannot serve it -- 菜品 "requires visual identity to remain
  // scannable". A 64px thumbnail in the left column is not visual identity; it is a table
  // that happens to have pictures in it.
  //
  // `grid` needs the entity to declare an image field and renders the table whatever this
  // says when it does not -- a card grid whose cards have no picture is a worse list than
  // the list it replaced.
  media: ['thumb', 'grid'],
};

export function validateComposition(payload) {
  const problems = [];
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return ['COMPOSE_INVALID: the payload must be an object keyed by "<role> × <kind>" or "<kind>".'];
  }
  for (const [key, value] of Object.entries(payload)) {
    if (!value || typeof value !== 'object') {
      problems.push(`${key}: expected an object of composition settings.`);
      continue;
    }
    for (const [setting, chosen] of Object.entries(value)) {
      const allowed = COMPOSITION_KEYS[setting];
      if (!allowed) {
        problems.push(`${key}.${setting}: not a composition setting. Known: ${Object.keys(COMPOSITION_KEYS).join(', ')}.`);
      } else if (!allowed.includes(chosen)) {
        problems.push(`${key}.${setting}: "${chosen}" is not one of ${allowed.join(', ')}.`);
      }
    }
  }
  return problems;
}

// The same offer the fixture review makes, for the half of the product that is not data.
//
// This command has always been able to *apply* a composition; nothing told a run what
// there was to decide. So a caller had to open `view-registry.ts` for the pairs, then
// `industry/visual-recommendation.json` for the pack's own prose about them, then guess
// the vocabulary — and a measured run simply skipped the step, which is why every derived
// product renders forty pages at one density.
//
// What this is *not*: a CSS review. Colour, typography, spacing, radius and elevation are
// compiled per pack into `business-theme.css`, and the class vocabulary that reads them is
// `structures/design-system.ts`, shared by all 416 packs and held by its own tests and by
// forge's `styles` gate. Neither is a per-product decision and neither is offered here. A
// derived product's palette and type pairing are authored upstream, in `derive`'s own
// `visualSystem`. What *is* per-product is the composition: how dense a surface is, how
// much of the page it claims, whether a queue arrives grouped by state, and whether a
// record's photograph is a column or the surface itself.
//
// It stays a single pass with no sharding, because the decision space is not the page
// count: measured on two real products, a 62-View hotel console has 4 distinct pairs and
// an 18-View support console 9. Single digits either way.
export async function composeReview(root) {
  const appRoot = resolveAppRoot(root);
  const registryPath = path.join(appRoot, 'client/src/view-renderer/view-registry.ts');
  const source = await readFile(registryPath, 'utf8').catch(() => null);
  if (source === null) {
    return {
      status: 'blocked',
      code: 'COMPOSE_NO_REGISTRY',
      detail: `${registryPath} does not exist — run \`nocode scaffold\` before composing.`,
    };
  }
  const literal = name => {
    const match = source.match(new RegExp(`export const ${name}[^=]*= (\\{[\\s\\S]*?\\n\\});`, 'u'));
    if (!match) return {};
    try {
      return JSON.parse(match[1].replace(/,(\s*[}\]])/gu, '$1'));
    } catch {
      return {};
    }
  };
  const kinds = literal('CANONICAL_KIND');
  const roles = literal('VIEW_ROLE');
  const current = literal('COMPOSITION');

  // The pack's own sentence about each surface, which is the input this decision is made
  // from — `viewPresentation[].composition` on a shipped pack, `entityPresentation` on a
  // derived one. Carried through verbatim rather than summarised: it is prose written for
  // exactly this reading, and paraphrasing it here would be this file deciding.
  const recommendation = await readFile(path.join(appRoot, 'industry/visual-recommendation.json'), 'utf8')
    .then(raw => JSON.parse(raw)).catch(() => ({}));
  const guidance = new Map();
  for (const entry of recommendation.viewPresentation ?? []) {
    if (entry?.viewId && entry?.composition) guidance.set(entry.viewId, entry.composition);
  }
  const byEntity = new Map();
  for (const entry of recommendation.entityPresentation ?? []) {
    if (entry?.entityName) byEntity.set(entry.entityName, entry.preferredPattern ?? entry.rationale ?? '');
  }

  const contract = await readFile(path.join(appRoot, 'industry/final-app-definition.json'), 'utf8')
    .then(raw => JSON.parse(raw)).catch(() => null);
  const entityOf = new Map((contract?.app?.views ?? []).map(view => [view.id, view.entity ?? (view.entities ?? [])[0] ?? null]));
  const titleOf = new Map((contract?.app?.views ?? []).map(view => [view.id, view.title ?? view.id]));

  const pairs = new Map();
  for (const [viewId, kind] of Object.entries(kinds)) {
    const key = roles[viewId] ? `${roles[viewId]} × ${kind}` : String(kind);
    const entry = pairs.get(key) ?? { key, kind, role: roles[viewId] ?? null, views: [], guidance: [] };
    entry.views.push({ id: viewId, title: titleOf.get(viewId) ?? viewId, entity: entityOf.get(viewId) ?? null });
    const said = guidance.get(viewId) ?? byEntity.get(entityOf.get(viewId));
    if (said && !entry.guidance.includes(said)) entry.guidance.push(said);
    pairs.set(key, entry);
  }

  return {
    status: 'review-required',
    stage: 'composition',
    pairs: [...pairs.values()].sort((a, b) => b.views.length - a.views.length),
    current,
    vocabulary: COMPOSITION_KEYS,
    what: 'One decision per pair below, not per View — every View under a pair renders '
      + 'through the same structure. Read each pair\'s `guidance` (the pack\'s own sentence '
      + 'about those surfaces) and answer with the settings it asks for.',
    doNotDecide: 'Colour, typography, spacing, radius and elevation are compiled per pack '
      + 'and are not per-product decisions; the shared class vocabulary in '
      + 'structures/design-system.ts is held by its own tests and by forge\'s `styles` gate. '
      + 'Only the four settings in `vocabulary` above are this pass\'s to set.',
    then: `nocode compose ${root} --stdin  # { "<role> × <kind>": { density, emphasis, grouping, media } }`,
  };
}

// Rewrites the one generated line rather than the file: `view-registry.ts` is regenerated
// by every `scaffold`, and a composition authored between scaffolds must not be the thing
// that makes the two disagree. `scaffold` writes an empty COMPOSITION; this fills it.
export async function compose(root, payload, { onProgress } = {}) {
  const problems = validateComposition(payload);
  if (problems.length > 0) return { status: 'blocked', code: 'COMPOSE_INVALID', problems };

  const appRoot = resolveAppRoot(root);
  const registryPath = path.join(appRoot, 'client/src/view-renderer/view-registry.ts');
  const source = await readFile(registryPath, 'utf8').catch(() => null);
  if (source === null) {
    return {
      status: 'blocked',
      code: 'COMPOSE_NO_REGISTRY',
      detail: `${registryPath} does not exist — run \`nocode scaffold\` before composing.`,
    };
  }
  const line = /export const COMPOSITION: Record<string, ViewComposition> = [\s\S]*?;/u;
  if (!line.test(source)) {
    return {
      status: 'blocked',
      code: 'COMPOSE_NO_REGISTRY',
      detail: 'view-registry.ts carries no COMPOSITION declaration; it was written by an '
        + 'older scaffold. Re-run `nocode scaffold`.',
    };
  }
  onProgress?.(`applying ${Object.keys(payload).length} composition decision(s)`);
  await writeFile(registryPath, source.replace(
    line,
    `export const COMPOSITION: Record<string, ViewComposition> = ${JSON.stringify(payload, null, 2)};`,
  ));
  return {
    status: 'ok',
    applied: Object.keys(payload),
    next: `nocode verify ${root}`,
  };
}
