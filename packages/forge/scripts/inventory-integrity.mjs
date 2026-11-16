// Everything this Skill advertises, checked against what a scaffolded app contains.
//
// One defect, five recordings. A brief advertised 230 business components and a
// scaffold contained zero, so every recommended import failed and the only shippable
// answer was hand-rolled JSX. `complete-batch` died on
// `COMPONENT_MATERIALIZATION_MISSING: sonner`. The template's README and
// `references/maps-integration.md` both told an author to import `MapView` from
// `client/src/components/Map.tsx`, which `create-vite-app` had pruned out of every
// app. Restoring that one file reproduced the defect one layer down --
// `Cannot find module '@/hooks/usePersistFn'`. Measured across the shipped docs: six
// of ten documented paths did not exist in a generated app.
//
// The shape is always the same. What the Skill *promises* and what `scaffold` *leaves
// on disk* are produced by different code with no shared truth, and nothing compares
// them. Each time it was found by a model that tried an import and failed, which is
// the most expensive moment available: after the brief was read, after the page was
// authored, and with the honest recovery -- "this library is unreachable" -- looking
// exactly like the dishonest one, "I should write this by hand".
//
// So this compares them, and runs at `scaffold`, before a single page is authored.
// Two classes of promise, because they are kept differently:
//
//   materialized  `@/components/ui/<name>` arrives when something imports it, so the
//                 promise is that `forge install` *can* produce it. Checked against
//                 the template, which is where it would come from.
//   on-disk       `@/business`, `@/components/structures`, `@/components/Map` and
//                 anything the shipped text names. Nothing materializes these later,
//                 so absent at scaffold means absent forever.
//
// "Anything the shipped text names" is every channel that can put an import in front
// of the model, read from the text rather than from a list, because a list drifts the
// way the prose drifted from the disk. Measured, there are three: the brief's own
// invariant half (5 specifiers), this Skill's `SKILL.md` and `references/` (5), and
// the template's README and references (6 in `@/` form plus 10 as `client/src/`
// paths). A fourth was checked and does not exist -- across all 416 packs, the
// knowledge and visual prose contains **zero** import specifiers -- so nothing is
// built for it. If a pack ever starts recommending one, this list is where it goes.

import { access, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { FORGE_TEMPLATE, forgeTemplatesRoot } from './lib/assets.mjs';

// Paths the shipped docs name that are *meant* not to exist, each for a stated
// reason. An exception list without reasons becomes the place defects go to hide.
const DELIBERATE = new Map([
  ['client/src/pages/Home.tsx', 'the compiled shell openShell deletes; pages/views/<id>.tsx replaces it'],
  ['client/src/pages/FeatureName.tsx', 'a placeholder name in prose, not a file'],
  ['client/src/pages/ComponentShowcase.tsx', 'template demo, removed with the compiled surface'],
]);

const EXTENSIONS = ['', '.tsx', '.ts', '/index.tsx', '/index.ts'];

// `@/x` is `client/src/x`. Prose also writes `@/components/ui/` with a trailing slash
// to mean the directory, and `@/components/ui/<name>` with a literal placeholder --
// both are references to the folder, not to a module.
function fromSpecifier(specifier) {
  const trimmed = specifier.replace(/\/+$/u, '');
  if (trimmed.endsWith('<name>')) return null;
  return trimmed.replace(/^@\//u, 'client/src/');
}

async function resolves(root, relative) {
  for (const extension of EXTENSIONS) {
    if (await access(path.join(root, `${relative}${extension}`)).then(() => true, () => false)) {
      return true;
    }
  }
  return false;
}

// Every `client/src/...` path the template's own README and references tell an author
// to import. Read from the docs rather than listed here: a list would drift from the
// prose exactly the way the prose drifted from the disk.
export async function documentedPaths(templateRoot) {
  const files = ['README.md', 'README.slim.md'];
  const referencesRoot = path.join(templateRoot, 'references');
  const references = await readdir(referencesRoot).catch(() => []);
  const found = new Set();
  for (const file of [...files, ...references.map(name => path.join('references', name))]) {
    const text = await readFile(path.join(templateRoot, file), 'utf8').catch(() => '');
    for (const match of text.match(/client\/src\/[A-Za-z0-9_./-]+\.[a-z]+/gu) ?? []) {
      found.add(match);
    }
  }
  return [...found].sort();
}

// Every `@/...` specifier the shipped text puts in front of the model.
export async function advertisedSpecifiers(skillRoot, templateRoot) {
  const files = [
    path.join(skillRoot, 'SKILL.md'),
    // The invariant half of the brief: rendered once at build time and prepended to
    // every brief, so its prose is read by every run.
    path.join(skillRoot, 'precomputed/component-menu.md'),
    path.join(templateRoot, 'README.md'),
    path.join(templateRoot, 'README.slim.md'),
  ];
  for (const directory of [path.join(skillRoot, 'references'), path.join(templateRoot, 'references')]) {
    for (const name of await readdir(directory).catch(() => [])) {
      files.push(path.join(directory, name));
    }
  }
  const found = new Set();
  for (const file of files) {
    const text = await readFile(file, 'utf8').catch(() => '');
    for (const match of text.match(/@\/[A-Za-z0-9_./<>-]+/gu) ?? []) {
      const target = fromSpecifier(match);
      if (target) found.add(target);
    }
  }
  return [...found].sort();
}

export async function checkInventory(appRoot, { menu } = {}) {
  const templateRoot = path.join(forgeTemplatesRoot(), FORGE_TEMPLATE);
  const problems = [];
  const checked = { materialized: 0, onDisk: 0, documented: 0 };

  // Materialized on demand: the promise is that the source exists to copy from.
  for (const line of menu?.primitives ?? []) {
    const name = line.split('\t')[0];
    checked.materialized += 1;
    if (!await resolves(templateRoot, `client/src/components/ui/${name}`)) {
      problems.push(`@/components/ui/${name} is on the menu and the template cannot produce it`);
    }
  }

  // On disk, or never. Each of these is copied by `openShell` and nothing puts it
  // back later, so this is the only moment the absence is cheap.
  const required = [
    ['client/src/contract.ts', '@/contract'],
    ['client/src/business/index.ts', '@/business'],
    ['client/src/components/structures/index.ts', '@/components/structures'],
    ['client/src/components/Map.tsx', '@/components/Map'],
  ];
  for (const [relative, specifier] of required) {
    checked.onDisk += 1;
    if (!await resolves(appRoot, relative)) {
      problems.push(`${specifier} is advertised and ${relative} is not in the app`);
    }
  }

  // And the import closure of everything copied, not only of the four barrels.
  // Restoring `Map.tsx` without `@/hooks/usePersistFn` produced a component that was
  // present and did not build -- the same defect wearing the fixed one's clothes --
  // and `DashboardLayout.tsx` needed `@/_core/hooks/useAuth` the same way. One was
  // found by a typecheck after the fact, the other by this loop before anyone tried.
  const copied = [
    ...required,
    ...['Map', 'AIChatBox', 'DashboardLayout', 'DashboardLayoutSkeleton']
      .map(name => [`client/src/components/${name}.tsx`, `@/components/${name}`]),
  ];
  for (const [relative] of copied) {
    const source = await readFile(path.join(appRoot, relative), 'utf8').catch(() => '');
    for (const specifier of new Set(source.match(/from ['"]@\/[A-Za-z0-9_./-]+['"]/gu) ?? [])) {
      const target = specifier.replace(/from ['"]@\//u, 'client/src/').replace(/['"]$/u, '');
      if (await resolves(appRoot, target)) continue;
      // A primitive is materialized on demand, and `materializeBaseUi` walks the
      // import graph from `main.tsx` -- so a component sitting on disk that no page
      // imports yet is unreachable, and its primitives are correctly absent. Demanding
      // them here reported five defects that were the design working: the author
      // writes the import, `forge install` makes the component reachable, and the
      // primitives arrive with it. Checked against the template instead, which is the
      // promise that actually has to hold.
      if (target.startsWith('client/src/components/ui/')) {
        if (!await resolves(templateRoot, target)) {
          problems.push(`${relative} imports ${target.replace('client/src/', '@/')}, and the template cannot produce it`);
        }
        continue;
      }
      problems.push(`${relative} imports ${target.replace('client/src/', '@/')}, which is not in the app`);
    }
  }

  const skillRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  for (const relative of await advertisedSpecifiers(skillRoot, templateRoot)) {
    if (DELIBERATE.has(relative)) continue;
    checked.documented += 1;
    if (!await resolves(appRoot, relative)) {
      problems.push(`shipped text names ${relative.replace('client/src/', '@/')}, and it is not in the app`);
    }
  }

  for (const relative of await documentedPaths(templateRoot)) {
    if (DELIBERATE.has(relative)) continue;
    checked.documented += 1;
    if (!await resolves(appRoot, relative)) {
      problems.push(
        `the template's own docs tell an author to import ${relative}, and it is not in the app`,
      );
    }
  }

  return { checked, problems };
}

export async function inventoryGate(appRoot, { menu } = {}) {
  const clientRoot = path.join(appRoot, 'client/src');
  if (!await access(clientRoot).then(() => true, () => false)) {
    return { gate: 'inventory', status: 'skip', detail: 'no client/src yet' };
  }
  const { checked, problems } = await checkInventory(appRoot, { menu });
  if (problems.length === 0) {
    return { gate: 'inventory', status: 'pass', checked };
  }
  return {
    gate: 'inventory',
    status: 'fail',
    checked,
    detail: problems.slice(0, 8).join('\n'),
    ...(problems.length > 8 ? { more: problems.length - 8 } : {}),
    note: 'Something this Skill advertises is not reachable from the scaffolded app. That '
      + 'is forge\'s defect, not the run\'s, and it is not repaired by writing the surface '
      + 'by hand — report it.',
  };
}
