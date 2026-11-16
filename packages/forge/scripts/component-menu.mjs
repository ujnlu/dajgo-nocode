// Step 1 of the forge contract: the AI must know every component that exists.
//
// It used to be 230 business components plus 53 primitives, split into a menu and
// on-demand typed cards because the 230 typed cards measured 35,204 tokens --
// affordable once and ruinous per turn. The business half is gone, and with it both
// the cost and the tier that managed it: 53 primitives with their capabilities cost
// about 550 tokens, which fits in the brief whole and needs no second lookup.
//
// What the removal was for is not the tokens. Those 230 components shared one props
// contract -- `fields`, `labels`, `permissions`, `state` -- and every recorded defect
// in the layer was a card naming a binding it did not fully describe. That contract
// now lives in the generated app as `@/business`, where the same facts come from the
// server rather than from a prop the page has to assemble correctly.
//
// 81 of the 230 were briefly restored here, on the strength of a triage that measured
// which carry structure a primitive does not (`scripts/component-triage.mjs`, and its
// findings are worth keeping whatever happens to the menu). Removed again, for two
// reasons the triage itself surfaced:
//
// The survivors are thin. Median own markup outside the shared frame is 5 tags, two
// contribute zero (`FAQAccordionView` wraps Accordion, `TabContainerView` wraps Tabs),
// and 36 of 81 have neither a rare primitive nor more than 8 tags of their own. The
// best of them, `ObjectManagerView`, is 16 tags.
//
// And they still take `fields`, `labels`, `permissions`, `state` and `actions` as
// props. That is the contract `@/business` replaced with server-derived facts, so
// shipping both gives a page two sources of truth for what an actor may do -- an
// authoritative one from `usePermissions(entity)` and a hand-assembled prop that can
// drift from it. Four of the defects the browser pass caught this cycle were exactly
// that shape of drift.
//
// What made the case for keeping them was the names, and the names do not hold up:
// `GanttView` renders 3 native tags and no Gantt chart, `PivotTable` and `MapView`
// render zero, and `FunnelView` and `GanttView` are 97.3% identical to each other.

import path from 'node:path';
import { readIndex } from './lib/assets.mjs';

const PRIMITIVE_INDEX = 'manus-primitive-index.jsonl';

export async function loadInventory() {
  return { primitives: await readIndex(PRIMITIVE_INDEX) };
}

// One line per primitive. `capabilities` is what a composition decision keys on, so
// it stays whole; the useWhen/avoidWhen prose is the expensive half and is dropped.
export function menuLine(entry) {
  return `${entry.name}\t${(entry.capabilities ?? []).join(',')}`;
}

// The structures the scaffold ships beside the primitives. Hardcoded rather than
// indexed: they are forge's own files, not a projection of the shared corpus, and an
// index this short is a file to keep in sync for nothing.
const STRUCTURES = [
  { name: 'KanbanBoard', capabilities: 'columns-by-state,drag-between-columns,per-column-count' },
  { name: 'GanttChart', capabilities: 'time-axis,positioned-bars,clamped-to-window' },
  { name: 'ScheduleCalendar', capabilities: 'month-grid,records-per-day,local-time-bucketing' },
  { name: 'RecordFields', capabilities: 'declared-fields,label-value-binding,qa-bound-by-construction' },
  { name: 'EntityForm', capabilities: 'inputs-by-field-type,closed-option-sets,relation-pickers' },
  { name: 'LifecycleStepper', capabilities: 'state-path,off-path-terminals,transition-controls' },
  { name: 'RecordTable', capabilities: 'table-wide,cards-narrow,no-horizontal-scroll,same-markers-both' },
  // Not in `structures/`: the template owns this file and its own README and
  // `references/maps-integration.md` name that path. Listed here because a component
  // an author cannot find is one they rebuild, and this one cannot be rebuilt.
  { name: 'MapView', from: '@/components/Map', capabilities: 'google-maps,markers-from-records,geocoding-places-routes' },
];

export async function buildMenu() {
  const { primitives } = await loadInventory();
  return {
    schemaVersion: 2,
    counts: { primitives: primitives.length, structures: STRUCTURES.length },
    // Named on the menu because a structure nobody knows about is one that gets
    // rebuilt by hand. Three lines, against the 1,236 tokens the triaged 81 cost.
    structures: STRUCTURES.map(entry => (entry.from
      ? `${entry.name}\t${entry.capabilities}\t${entry.from}`
      : `${entry.name}\t${entry.capabilities}`)),
    // The import path is the one fact a menu line cannot omit: a name the model
    // cannot import is a name it will hand-roll instead.
    importRoots: {
      primitive: '@/components/ui/<name>',
      structure: '@/components/structures',
      business: '@/business',
      contract: '@/contract',
    },
    // Stated on the menu itself rather than in prose the reader may not reach: no
    // component here composes a business surface, so native JSX is not a fallback of
    // last resort. It is half of how a page gets written.
    nativeFallback:
      'These are primitives, not surfaces. Compose them with native JSX into whatever '
      + 'the product needs. Write the import, then run `forge install <root>`.',
    primitives: primitives.map(entry => menuLine(entry)),
  };
}

// Restored for evidence, not for the flow.
//
// The 230 business components were taken out of `menu`/`install` because every
// recorded defect in that layer was one shape: a card naming a binding it did not
// fully describe. Those three defects are fixed -- nested types are inlined, and
// `requiredInputs` follows the interface a component extends. Whether the layer is
// worth having back is a question about whether its props can be fed from the new
// `@/business` server-bound layer, and that is answered by trying it.

export function auxiliaryTypes(source, referencedIn) {
  const declared = new Map();
  const pattern = /export\s+(?:interface|type)\s+([A-Z][\w$]*)\s*(?:=\s*)?\{([\s\S]*?)\n\}/gu;
  for (const match of source.matchAll(pattern)) {
    declared.set(match[1], `{${match[2].replace(/\s+/gu, ' ').trim()} }`);
  }
  if (declared.size === 0) return {};
  const wanted = new Set();
  const pending = [...referencedIn];
  while (pending.length > 0) {
    const text = pending.pop();
    for (const [name, body] of declared) {
      if (wanted.has(name)) continue;
      if (new RegExp(`\\b${name}\\b`, 'u').test(text)) { wanted.add(name); pending.push(body); }
    }
  }
  return Object.fromEntries([...wanted].map(name => [name, declared.get(name)]));
}

// Required props follow `extends`. `ApprovalChainViewProps extends
// EnterpriseServiceBaseProps<…>` declares only `chains`; the base declares state,
// labels and permissions, none optional. The card used to say "required: chains" and
// the browser threw `Cannot read properties of undefined (reading 'status')`.
async function mergedRequiredInputs(businessComponentsRoot, entries, scriptsRoot) {
  const { readFile, readdir } = await import('node:fs/promises');
  const { buildTypePool } = await import(path.join(scriptsRoot, 'binding-shapes.mjs'));
  const { componentRequiredInputs } = await import(
    path.join(scriptsRoot, 'component-required-inputs.mjs')
  );
  const required = { ...(await componentRequiredInputs(businessComponentsRoot, entries)) };
  const contractsRoot = path.join(businessComponentsRoot, 'contracts');
  const contracts = await readdir(contractsRoot)
    .then(names => Promise.all(names.filter(name => name.endsWith('.ts'))
      .map(name => readFile(path.join(contractsRoot, name), 'utf8').catch(() => ''))))
    .catch(() => []);
  for (const entry of entries) {
    if (!entry?.name || !entry?.copyRoot) continue;
    const directory = path.join(businessComponentsRoot, entry.copyRoot);
    const source = await readFile(path.join(directory, 'index.tsx'), 'utf8').catch(() => null);
    if (source === null) continue;
    const siblings = await readdir(path.join(path.dirname(directory), 'shared'))
      .then(names => Promise.all(names.filter(name => /\.tsx?$/u.test(name))
        .map(name => readFile(path.join(path.dirname(directory), 'shared', name), 'utf8').catch(() => ''))))
      .catch(() => []);
    const pool = buildTypePool([...contracts, source, ...siblings]);
    const merged = pool.interfaces[`${entry.name}Props`];
    if (!merged) continue;
    const names = Object.entries(merged).filter(([, member]) => !member.optional).map(([prop]) => prop);
    if (names.length > 0) required[entry.name] = [...new Set(names)].sort();
  }
  return required;
}

// Removed from the CLI, kept out of the menu.
//
// `forge search` and `forge cards` read the shared component index directly, so they
// went on answering with `@/manus-business-components/<category>/<Name>` after the
// library stopped shipping and `install` stopped copying it. A model that searched,
// found `ApprovalPanelView` and wrote the import got a specifier that resolves to
// nothing -- the original defect, reintroduced by a command rather than by a brief.
// The inventory gate does not catch this shape: it checks that what is advertised is
// present, and a command inventing an advertisement at runtime is outside that.
export async function searchComponents(query, limit = 12) {
  const terms = String(query ?? '').normalize('NFKC').toLocaleLowerCase('en').split(/\s+/u).filter(Boolean);
  if (terms.length === 0) throw new Error('Component search needs a query.');
  const { readIndex } = await import('./lib/assets.mjs');
  const business = await readIndex('manus-component-index.jsonl');
  const scored = [];
  for (const entry of business) {
    const haystack = [entry.name, entry.description, (entry.capabilities ?? []).join(' '),
      (entry.useWhen ?? []).join(' ')].join(' ').normalize('NFKC').toLocaleLowerCase('en');
    const matched = terms.filter(term => haystack.includes(term));
    if (matched.length === 0) continue;
    scored.push({ name: entry.name, category: entry.category, description: entry.description,
      capabilities: entry.capabilities ?? [], useWhen: entry.useWhen ?? [],
      importPath: entry.importPath, score: matched.length });
  }
  scored.sort((left, right) => right.score - left.score || left.name.localeCompare(right.name));
  return { query, matched: scored.length, results: scored.slice(0, limit).map(({ score, ...rest }) => rest) };
}

export async function buildCards(names) {
  const { readFile } = await import('node:fs/promises');
  const { assetPaths } = await import('./lib/assets.mjs');
  const wanted = new Set(names.map(String));
  const { businessComponents, scripts } = await assetPaths();
  const { readIndex } = await import('./lib/assets.mjs');
  const entries = (await readIndex('manus-component-index.jsonl')).filter(e => wanted.has(e.name));
  const missing = [...wanted].filter(name => !entries.some(entry => entry.name === name));
  const { sharedBindingShapes, appearanceKnobShapes, componentBindingShapeOverrides } =
    await import(path.join(scripts, 'binding-shapes.mjs'));
  const shared = await sharedBindingShapes(businessComponents);
  const overrides = await componentBindingShapeOverrides(businessComponents, entries, shared);
  const required = await mergedRequiredInputs(businessComponents, entries, scripts);
  return {
    sharedBindingShapes: shared,
    appearanceKnobs: await appearanceKnobShapes(businessComponents),
    components: await Promise.all(entries.map(async entry => {
      const overrideShapes = overrides[entry.name] ?? {};
      const source = await readFile(path.join(businessComponents, entry.copyRoot, 'index.tsx'), 'utf8')
        .catch(() => '');
      const aux = source ? auxiliaryTypes(source, Object.values(overrideShapes).map(s => s.type)) : {};
      return { name: entry.name, category: entry.category, description: entry.description,
        capabilities: entry.capabilities ?? [], useWhen: entry.useWhen ?? [],
        variants: entry.variants ?? [], importPath: entry.importPath,
        requiredInputs: required[entry.name] ?? [], bindingShapeOverrides: overrideShapes,
        ...(Object.keys(aux).length > 0 ? { types: aux } : {}) };
    })),
    ...(missing.length > 0 ? { unknownNames: missing } : {}),
  };
}
