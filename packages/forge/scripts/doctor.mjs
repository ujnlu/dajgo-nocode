// Readiness, checkable before committing to the flow.
//
// A recorded run gave up on this skill and rebuilt the product by hand. Its own
// account of why: "Forge 的离线索引缺失，无法完成脚手架" -- forge's offline indexes are
// missing. It was right, and the failure was mine twice over. The package ships
// `precomputed/` and deliberately drops ten of the thirteen indexes, so the fallback
// that reads them can never succeed *in a package* -- it exists for an unbuilt
// checkout and is a trap everywhere else. And the error it raised named a missing
// file rather than the missing directory that caused it, so the only conclusion
// available to the reader was that the skill was broken.
//
// An agent that hits an unexplained error mid-flow will rationally switch to
// something that works. The way to prevent that is not a better error at the point
// of failure; it is a check it can run before the first command.

import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { packBundle, precomputedRoot, readPrecomputed } from './precompute.mjs';

const skillRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function present(target) {
  return access(target).then(() => true, () => false);
}

// Is this directory something forge built?
//
// Asked because a hand-built app was twice mistaken for forge's output. The tell is
// not the icon library -- lucide-react is shadcn/ui's, ships in the template, and 19
// of the 53 primitives import it, so an icon import proves nothing either way. The
// tell is the frame around it: forge apps route with `wouter` and resolve `@/` to
// `client/src`, and a file importing `react-router-dom` from `../types` was built by
// something else entirely.
export async function appProvenance(appRoot) {
  const root = path.resolve(appRoot);
  const signals = [];
  const manifest = await readFile(path.join(root, 'package.json'), 'utf8').catch(() => null);
  if (manifest === null) {
    // `no package.json` is true and useless: the common way to reach it is pointing at
    // the workspace rather than the app, and the app is usually one directory down.
    // Reported twice in recorded runs, both times on a root that held the answer.
    const { readdir } = await import('node:fs/promises');
    const nested = [];
    for (const entry of await readdir(root, { withFileTypes: true }).catch(() => [])) {
      if (!entry.isDirectory()) continue;
      const candidate = path.join(root, entry.name, 'generated-app');
      if (await readFile(path.join(candidate, 'package.json'), 'utf8').then(() => true, () => false)) {
        nested.push(candidate);
      } else if (entry.name === 'generated-app'
        && await readFile(path.join(root, 'generated-app/package.json'), 'utf8').then(() => true, () => false)) {
        nested.push(path.join(root, 'generated-app'));
      }
    }
    return {
      appRoot: root,
      verdict: 'unknown',
      detail: nested.length > 0
        ? `no package.json here; this looks like a workspace. The app is at ${nested.join(', ')}`
        : 'no package.json, and no generated-app beneath this root either',
      ...(nested.length > 0 ? { appRoots: nested } : {}),
    };
  }
  const deps = (() => {
    const parsed = JSON.parse(manifest);
    return { ...(parsed.dependencies ?? {}), ...(parsed.devDependencies ?? {}) };
  })();
  const check = (name, ok, detail) => signals.push({ signal: name, ok, detail });

  check('router', Boolean(deps.wouter) && !deps['react-router-dom'],
    deps['react-router-dom'] ? 'react-router-dom is present; forge apps use wouter' : 'wouter');
  check('domain runtime', await present(path.join(root, 'server/manus-domain')),
    'server/manus-domain (tRPC domain API)');
  check('contract', await present(path.join(root, 'industry/final-app-definition.json')),
    'industry/final-app-definition.json');
  check('client layout', await present(path.join(root, 'client/src')),
    'client/src (a flat src/ is not this template)');
  const businessLayer = path.join(root, 'client/src/business');
  check('business layer', await present(businessLayer),
    'client/src/business (permissions, transitions and the QA markers)');
  check('generated contract', await present(path.join(root, 'client/src/contract.ts')),
    'client/src/contract.ts');
  // The compiled shell forge no longer emits. Present means this app came from the
  // compiler-led pipeline, or from a forge old enough to have shipped one.
  const families = path.join(root, 'client/src/views/families');
  check('open shell', !(await present(families)),
    (await present(families))
      ? 'client/src/views/families exists; that is the compiled shell, not forge output'
      : 'no compiled page-family tree');

  // Has something driven this app through the compiler-led pipeline?
  //
  // Its commands are reachable — the package ships all 70 shared scripts because
  // scaffold copies some of them — but the batch flow needs
  // `assets/manus-web-dev/templates/`, which forge deliberately does not ship: its
  // template lives in the skill itself. So `complete-batch` fails with
  // `COMPONENT_MATERIALIZATION_MISSING: sonner … the installed Skill is incomplete —
  // reinstall it into a clean directory`, and that advice is wrong here. Reinstalling
  // changes nothing; the run is simply in the wrong pipeline.
  const batchArtifacts = [];
  for (const [marker, produced] of [
    ['.manus/brief', 'next-batch'],
    ['.manus/component-materialization', 'complete-batch'],
    // `.manus/ui-plan-receipt.json` is NOT a marker: forge's own `fixtures --apply`
    // runs plan-ui and writes it. Only the batch-lease artifacts are distinctive.
  ]) {
    if (await present(path.join(root, marker))) batchArtifacts.push({ marker, producedBy: produced });
  }

  const failed = signals.filter(signal => !signal.ok);
  return {
    appRoot: root,
    verdict: failed.length === 0 ? 'forge-built' : failed.length >= 3 ? 'not-forge-built' : 'partial',
    signals,
    ...(batchArtifacts.length > 0
      ? {
        wrongPipeline: {
          detail: 'This app has been driven through the compiler-led pipeline '
            + `(${batchArtifacts.map(item => item.producedBy).join(', ')}), which forge `
            + 'does not use.',
          artifacts: batchArtifacts.map(item => item.marker),
          note: 'If one of those commands reported COMPONENT_MATERIALIZATION_MISSING and '
            + 'told you the installed Skill is incomplete, that advice does not apply: '
            + 'the batch flow needs assets/manus-web-dev/templates/, which forge does '
            + "not ship because its template lives in the skill's own templates/ "
            + 'directory. Reinstalling changes nothing.',
          instead: 'forge fixtures <root> → author → forge install <root> → forge verify <root>',
        },
      }
      : {}),
    // Stated because it is the misreading that prompted this check.
    note: 'lucide-react is not a signal. It is shadcn/ui\'s icon library, ships in this '
      + 'template, and 19 of the 53 base components import it.',
  };
}

// What to write when no pack matches the request.
//
// The resolver never fails; it degrades to `toc/professional-landing` with one
// entity. For a brochure prompt that is correct. For an operations prompt it is a
// product with no state machines, no workflows and no permissions -- and nothing
// says so. This is the executable half of saying so: the same local-pack mechanism
// the compiler-led pipeline uses, reachable from here.
export async function packAuthoringHandoff(appRoot, { audience = 'tob', name = 'authored-domain' } = {}) {
  const { assetPaths } = await import('./lib/assets.mjs');
  const { packs } = await assetPaths();
  const root = path.resolve(appRoot);
  const packDir = path.join(root, 'local-packs', audience, name);
  return {
    status: 'pack-authoring-required',
    reason: 'No industry pack matched this request, and the generic fallback carries '
      + 'no entities, state machines, workflows or permissions.',
    write: [
      path.join(packDir, 'pack.json'),
      path.join(packDir, 'app-definition.json'),
      path.join(packDir, 'visual-recommendation.json'),
    ],
    // The schemas ship in the package; the business truth comes from the user's own
    // request. Copying another pack's business content is how a product ends up
    // describing an industry nobody asked for.
    schemas: [
      path.join(packs, 'contracts/pack.schema.json'),
      path.join(packs, 'contracts/app-definition.schema.json'),
    ],
    rules: [
      'Mirror the schemas exactly.',
      'Take entities, fields, state machines with their transitions, actions, roles, '
        + 'permissions and views from the request — not from another pack.',
      `Audience must be "${audience}" and the directory name must match [a-z0-9-].`,
    ],
    then: `node "${path.join(skillRoot, 'forge.mjs')}" brief ${root} --local-pack `
      + `${audience}=${packDir} --prompt-stdin`,
  };
}

// Is the package manager's store already holding what the template asks for?
//
// Checked by the store's own index rather than by resolving the lockfile: pnpm keeps
// one content-addressed store per machine, and "does it exist and hold something" is
// the difference between a 1-second install and a cold download. A finer answer would
// cost more than the warning is worth.
async function pnpmStoreCheck({ pass, checks }) {
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const exec = promisify(execFile);
  const storePath = await exec('pnpm', ['store', 'path'], { timeout: 10_000 })
    .then(result => result.stdout.trim(), () => null);
  if (!storePath) {
    checks.push({
      check: 'dependency cache',
      status: 'warn',
      detail: 'pnpm is not on PATH; `scaffold` will fall back to npm',
      fix: 'Install pnpm for a faster and lockfile-correct install: `npm i -g pnpm`.',
    });
    return;
  }
  const { readdir } = await import('node:fs/promises');
  const entries = await readdir(storePath).catch(() => []);
  if (entries.length > 0) {
    pass('dependency cache', 'pnpm store is warm');
    return;
  }
  checks.push({
    check: 'dependency cache',
    status: 'warn',
    detail: `pnpm store at ${storePath} is empty; the first \`forge scaffold\` pays a cold install`,
    fix: 'Warm it once, before the run that matters: `pnpm fetch` in the template, or accept '
      + 'a slower first scaffold. Nothing is broken either way.',
  });
}

export async function doctor({ verbose = false } = {}) {
  const checks = [];
  const fail = (name, detail, fix) => checks.push({ check: name, status: 'fail', detail, fix });
  const pass = (name, detail) => checks.push({ check: name, status: 'pass', ...(detail ? { detail } : {}) });

  // The shared corpus. Everything else is a projection over it.
  let assets = null;
  try {
    const { assetPaths } = await import('./lib/assets.mjs');
    assets = await assetPaths();
    pass('shared assets', assets.root);
  } catch (error) {
    fail(
      'shared assets',
      String(error?.message ?? error),
      'Reinstall the package (it ships assets/manus-web-dev), or export DAJGO_ASSETS_ROOT '
        + 'to a checkout that has it.',
    );
  }

  // The projections. Their absence is the failure that ended the recorded run, and
  // it is the one worth naming precisely: the indexes those code paths fall back to
  // are NOT in the package, so a missing precomputed directory is unrecoverable
  // rather than merely slow.
  const manifestText = await readPrecomputed('manifest.json');
  if (manifestText) {
    const manifest = JSON.parse(manifestText);
    // Coverage against the set the matcher can select, not a sample.
    //
    // This check used to read one hardcoded bundle and, finding it, report ready.
    // A memorial prompt then resolved to `tob/digital-memorial-operations` -- 1 of
    // the 2 packs out of 416 that had no bundle -- and `brief` died on an install
    // doctor had just called healthy. A readiness check whose sample happens to
    // pass is worse than no check: it converts a clear failure into a
    // contradiction, which is what makes a run give up.
    let uncovered = [];
    if (assets) {
      const { readIndex } = await import('./lib/assets.mjs');
      const selectable = await readIndex('manus-industry-index.jsonl')
        .then(rows => rows.map(row => `${row.audience}/${row.id}`))
        .catch(() => []);
      for (const pack of selectable) {
        // `packBundle`, not `readPrecomputed`: the package ships the 416 shards as one
        // `packs.jsonl.gz` stream, so asking for a per-pack filename answers null for
        // every pack in a perfectly healthy install. This check caught exactly that the
        // first time the bundle shipped — 416 of 416 reported missing — which is the
        // behaviour it was written for, one layer earlier than intended.
        if (!(await packBundle(pack))) {
          uncovered.push(pack);
        }
      }
    }
    if (uncovered.length === 0) {
      pass('precomputed', `${manifest.packs} packs, ${manifest.primitives} primitives`);
    } else {
      fail(
        'precomputed',
        `${uncovered.length} selectable pack(s) have no bundle, so a prompt resolving to `
          + `one of them cannot be briefed: ${uncovered.slice(0, 5).join(', ')}`,
        `Run: node "${path.join(skillRoot, 'forge.mjs')}" precompute (it now falls back to `
          + "each pack's own app-definition when the derived indexes do not cover it).",
      );
    }
  } else {
    fail(
      'precomputed',
      `no manifest at ${precomputedRoot()}. The package ships only 3 of 13 offline `
        + 'indexes because the other ten are resharded into precomputed/packs, so this '
        + 'is not a slow path -- entity resolution cannot run at all without it.',
      `Run: node "${path.join(skillRoot, 'forge.mjs')}" precompute (needs a checkout with `
        + 'all 13 indexes), or reinstall the package.',
    );
  }

  if (assets) {
    for (const index of ['manus-industry-index', 'manus-primitive-index']) {
      const plain = path.join(assets.indexes, `${index}.jsonl`);
      const ok = (await present(plain)) || (await present(`${plain}.gz`));
      if (ok) pass(`index ${index}`);
      else fail(`index ${index}`, 'missing', 'Reinstall the package.');
    }
    for (const [name, target] of [
      ['industry packs', path.join(assets.packs, 'tob')],
      ['shared scripts', path.join(assets.scripts, 'create-vite-app.mjs')],
    ]) {
      if (await present(target)) pass(name);
      else fail(name, `missing ${target}`, 'Reinstall the package.');
    }
  }

  // Forge's own template. A generated app is built from it.
  const { forgeTemplatesRoot, FORGE_TEMPLATE } = await import('./lib/assets.mjs');
  const template = path.join(forgeTemplatesRoot(), FORGE_TEMPLATE, 'package.json');
  if (await present(template)) pass('template', FORGE_TEMPLATE);
  else fail('template', `missing ${template}`, 'Reinstall the package.');

  // The business layer is copied into every generated app by `openShell`, and a
  // scaffold that silently produced an app without it would fail at the first
  // `@/business` import -- after the model had authored against a brief that promised
  // it. Checked here rather than discovered there.
  const businessLayer = path.join(forgeTemplatesRoot(), FORGE_TEMPLATE, 'client/src/business');
  const businessModules = [
    'index.ts', 'types.ts', 'actor.tsx', 'records.ts', 'markers.tsx', 'RoleSwitcher.tsx', 'ViewNav.tsx',
    // `ViewNav.tsx` imports this one, so an app copied without it does not fail at
    // `@/business` -- it fails at the nav, further in, where the cause is less obvious.
    'nav-fit.ts',
    // Same shape: `records.ts` imports it, and every save in the product goes through it.
    'update-scope.ts',
  ];
  const missingModules = [];
  for (const module of businessModules) {
    if (!(await present(path.join(businessLayer, module)))) missingModules.push(module);
  }
  if (missingModules.length === 0) pass('business layer', `${businessModules.length} modules`);
  else fail('business layer', `missing ${missingModules.join(', ')}`, 'Reinstall the package.');

  // Copied into every app by `openShell` for the same reason, and missing the same way.
  const structuresRoot = path.join(forgeTemplatesRoot(), FORGE_TEMPLATE, 'client/src/components/structures');
  const structures = [
    'index.ts', 'kanban-board.tsx', 'gantt-chart.tsx', 'schedule-calendar.tsx',
    'record-fields.tsx', 'entity-form.tsx', 'lifecycle-stepper.tsx',
    // `entity-form.tsx` imports this one, so an app copied without it fails at the form
    // rather than at `@/components/structures` — further in, where the cause is less obvious.
    'date-control.ts',
  ];
  const missingStructures = [];
  for (const module of structures) {
    if (!(await present(path.join(structuresRoot, module)))) missingStructures.push(module);
  }
  if (missingStructures.length === 0) pass('structures', `${structures.length - 1} components`);
  else fail('structures', `missing ${missingStructures.join(', ')}`, 'Reinstall the package.');

  const mapComponent = path.join(forgeTemplatesRoot(), FORGE_TEMPLATE, 'client/src/components/Map.tsx');
  if (await present(mapComponent)) pass('map component');
  else fail('map component', `missing ${mapComponent}`, 'Reinstall the package.');

  // The one thing `doctor` can see that costs minutes rather than tokens.
  //
  // `scaffold` installs the template's dependencies, and on a warm pnpm store that is
  // 1.2s against a 6.3s scaffold. On a first run it is a package-manager cold start --
  // tens of seconds to minutes on a laptop, in the middle of a stage that reports
  // nothing until it finishes. Nothing was wrong with those runs and nothing told them
  // so. A warning, never a failure: a cold store is a slow install, not a broken one.
  await pnpmStoreCheck({ pass, checks });

  const broken = checks.filter(check => check.status === 'fail');
  // Nine passing checks, printed in full, cost 263 tokens on every run to say the one
  // word the reader needs. A ready install reports the count; a broken one reports
  // every failing check with its fix, which is the case the detail exists for.
  //
  // `--verbose` prints them all, because "it says ready and something is still wrong"
  // is exactly when someone wants to see what was actually looked at -- and that has
  // happened here: `doctor` once reported ready by sampling one bundle out of 416.
  // A warning is not a pass and not a failure: the install runs, and something about
  // it will cost the run time it did not have to spend. Counting one as passing was
  // how `11/11` would have been printed over a cold dependency store.
  const warnings = checks.filter(check => check.status === 'warn');
  return {
    schemaVersion: 1,
    skillRoot,
    status: broken.length === 0 ? 'ready' : 'not-ready',
    ...(broken.length === 0 && warnings.length === 0 && !verbose
      ? { passed: `${checks.length}/${checks.length}` }
      : {
        ...(broken.length === 0 ? { passed: `${checks.length - warnings.length}/${checks.length}` } : {}),
        checks: broken.length === 0 && !verbose
          ? warnings
          : (broken.length === 0 ? checks : [...broken, ...checks.filter(check => check.status !== 'fail')]),
      }),
    // Said out loud because the recorded failure was an agent deciding, reasonably,
    // that the skill did not work and building the product another way instead.
    ...(broken.length > 0
      ? {
        instruction:
          'Do not work around this by building the product by hand. Report the failing '
          + 'checks and their fixes; a hand-rolled app has none of the entities, state '
          + 'machines, permissions or industry knowledge this skill exists to apply.',
      }
      : {}),
  };
}
