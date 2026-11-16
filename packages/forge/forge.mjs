#!/usr/bin/env node
// forge -- the AI-first generation contract.
//
// The commands, what each takes and what it answers: `scripts/commands.mjs`, which
// `--help` and the unknown-command error both render. It is not restated here --
// three copies of this list is how `restore` came to be listed in a comment and in
// neither surface a run can reach.
//
// Everything between `scaffold` and `verify` is the AI's. No lease, no batch, no
// per-file allowlist: the product surface is authored, not negotiated.
//
// Every command records what it emitted into context to `.manus/cost-report.json`,
// the same ledger the compiler-led pipeline writes, so the two compare directly.
// Add --input-tokens/--output-tokens to report the model's own usage alongside it.

import { existsSync } from 'node:fs';
import { mkdir, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

const [, , command, ...rest] = process.argv;

const existsSyncish = existsSync;

function flag(name, fallback = null) {
  const index = rest.indexOf(`--${name}`);
  if (index === -1) return fallback;
  const value = rest[index + 1];
  return value && !value.startsWith('--') ? value : true;
}

function positionals() {
  const out = [];
  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index];
    if (token.startsWith('--')) {
      const next = rest[index + 1];
      if (next && !next.startsWith('--')) index += 1;
      continue;
    }
    out.push(token);
  }
  return out;
}

function platformUsage() {
  const usage = {};
  for (const [key, name] of [['inputTokens', 'input-tokens'], ['outputTokens', 'output-tokens']]) {
    const value = Number(flag(name));
    if (Number.isFinite(value) && value > 0) usage[key] = value;
  }
  return usage;
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

// The stage's own emission is what gets billed to context, so it is measured on the
// exact bytes that leave here rather than on the object they were built from.
// Compact, not pretty-printed.
//
// Measured on this corpus once already, for the brief: the same content as
// pretty-printed JSON is 17,543 tokens and as compact JSON 11,582, so a third of the
// difference is indentation the reader never looks at. Every command result pays that
// toll, and unlike the brief these are read once and discarded.
//
// The cost is human readability of a receipt, which is real and is why this was left
// alone until it was the last saving worth taking. `python -m json.tool` or `jq .`
// restores it for anyone reading by hand; nothing downstream parses the whitespace.
async function emit(root, stage, value, extra = {}) {
  const text = `${JSON.stringify(value)}\n`;
  if (root) {
    const { record, projectedTokens } = await import('./scripts/cost.mjs');
    await record(root, {
      stage,
      projected: projectedTokens(extra.projectedText ?? text),
      platform: platformUsage(),
      ...(extra.event ?? {}),
    });
  }
  process.stdout.write(text);
}


import { payloadError, payloadHelp } from './scripts/payload-help.mjs';

// The commands that read a JSON payload from stdin, and so the ones `forge payload`
// can answer for.
const PAYLOAD_COMMANDS = new Set(['derive', 'extend']);
import { unknownCommand, usage } from './scripts/commands.mjs';

// Printed, not thrown. `--help` answered as an error was half of a recorded failure.
function wantsHelp() {
  return rest.includes('--help') || rest.includes('-h');
}

// Printed, not thrown. `--help` answered as an error was half of a recorded failure.
const USAGE = usage();

// `scaffold` takes the workspace and creates `generated-app` inside it; every gate
// that follows -- tsc, vite, the marker scan, the contract read -- lives in that app
// instead. So every command after `scaffold` accepts either, and resolves it here.
//
// Handed the workspace, `verify` once reported `tsc is not installed; run pnpm
// install` against an app whose dependencies were already there, and `build: fail`
// beside it: two false blockers pointing at a fix that had already happened. Nine
// call sites had grown their own copy of this two-line conditional; the tenth is how
// one of them ends up subtly different from the rest.
function resolveAppRoot(root) {
  const nested = path.join(root, 'generated-app');
  return existsSyncish(nested) ? nested : root;
}

// The derived packs sitting under a run root, as `buildBrief` wants them. `derive` writes
// `<root>/local-packs/<audience>/<slug>/app-definition.json`; a directory without that
// file is not a pack this can brief from, so it is not counted.
export async function derivedPacksIn(root) {
  const found = [];
  for (const audience of ['toc', 'tob']) {
    const base = path.join(root, 'local-packs', audience);
    let entries = [];
    try {
      entries = await readdir(base, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const dir = path.join(base, entry.name);
      try {
        await stat(path.join(dir, 'app-definition.json'));
        found.push({ audience, dir });
      } catch { /* not a pack */ }
    }
  }
  return found;
}

async function main() {
  if (!command || command === '--help' || command === '-h' || command === 'help') {
    process.stdout.write(USAGE);
    return;
  }

  if (command === 'brief') {
    const root = path.resolve(positionals()[0] ?? '.');
    const prompt = flag('prompt-stdin') ? await readStdin() : String(flag('prompt') ?? '');
    if (!prompt.trim()) throw new Error('brief needs --prompt-stdin or --prompt "<text>"');
    const { buildBrief } = await import('./scripts/brief.mjs');
    const localPackFlag = flag('local-pack') === true ? null : flag('local-pack');
    let localPack = null;
    if (localPackFlag) {
      const separator = String(localPackFlag).indexOf('=');
      const audience = separator > 0 ? String(localPackFlag).slice(0, separator) : '';
      if (!['toc', 'tob'].includes(audience)) {
        throw new Error(`LOCAL_PACK_INVALID: use --local-pack <toc|tob>=<pack-dir>, got "${localPackFlag}"`);
      }
      localPack = { audience, dir: path.resolve(String(localPackFlag).slice(separator + 1)) };
    }
    // A root that already carries a derived pack briefs from it, flag or no flag.
    //
    // `derive` passes `localPack` itself (it just authored the thing), so the pack only
    // goes missing on a *re-run* of `brief` over the same root -- and a re-run is exactly
    // when it matters, because by then the product is the derived one. Without this the
    // second `brief` resolves the prompt against the 416 shipped packs again and answers
    // with a different product: reported from a run whose `toc/quiet-notes` root briefed
    // back `packs: ["tob/content-operations"], audience: "tob"` and overwrote
    // selection.json with it -- a consumer blog re-described as a content-ops console,
    // silently, in 4 seconds.
    //
    // Only when the answer is unambiguous. Two derived packs under one root is a question
    // this cannot answer, and guessing there would be the same silent substitution one
    // level down, so it says so and takes the flag instead.
    if (!localPack) {
      const found = await derivedPacksIn(root);
      if (found.length === 1) [localPack] = found;
      else if (found.length > 1) {
        throw new Error(
          `LOCAL_PACK_AMBIGUOUS: ${root} carries ${found.length} derived packs `
          + `(${found.map(pack => `${pack.audience}/${path.basename(pack.dir)}`).join(', ')}); `
          + 'name the one to brief from with --local-pack <toc|tob>=<pack-dir>.',
        );
      }
    }
    const brief = await buildBrief({
      prompt,
      searchHint: String(flag('search-hint', '') || ''),
      packId: flag('pack') === true ? null : flag('pack'),
      localPack,
    });
    const outputDir = path.join(root, 'forge');
    await mkdir(outputDir, { recursive: true });
    // No brief.md here, on purpose.
    //
    // `scaffold` rebuilds the brief from the contract the app is compiled from, and
    // SKILL.md then spent a section telling the reader to ignore the earlier one --
    // 6.5k tokens rendered so that prose could warn against reading it. Pruning can
    // cut a pack from 24 views to 2, so the provisional render was not merely
    // redundant, it was wrong about which routes exist. The failure mode is deleted
    // rather than documented: before scaffold there is no brief.md to read.
    //
    // brief.json is still written -- `scaffold` loads it, and it is what a local-pack
    // or derive decision is checked against.
    //
    // One key per line, which the compact form was not. Nothing renders this file, so
    // the indentation was 34% of bytes nobody reads -- until a recorded run grepped it
    // for `locale`, and a 45KB single-line JSON answers a grep with all 45KB. On disk
    // the newlines are free; in a run's context the difference is one line against a
    // file. Depth-1 indentation is the cheapest shape that still gives grep a line to
    // return.
    await writeFile(path.join(outputDir, 'brief.json'), JSON.stringify(brief, null, 1));
    await writeFile(
      path.join(outputDir, 'user-prompt.md'),
      prompt.endsWith('\n') ? prompt : `${prompt}\n`,
    );
    await emit(
      root,
      'discovery',
      {
        status: 'ok',
        scope: 'PROVISIONAL',
        packs: brief.domain.selectedPacks,
        audience: brief.domain.audience,
        locale: brief.domain.generationLocale?.locale ?? null,
        entities: brief.domain.entities.map(entity => `${entity.name}:${entity.provenance}`),
        // First of the decision blocks, because it is upstream of every other one: the
        // coverage and gap questions below are asked of one pack, and this says the
        // request may be two products. A measured run read a prompt whose first four
        // characters were `toC：`, briefed it as one, scaffolded it, briefed a second
        // root, scaffolded that, threw both away and briefed two more — four scaffolds
        // and three and a half minutes before a page was written. `domain.twoProducts`
        // has been in `brief.json` since it was added; nothing printed it, and the file
        // is not what a run reads at this moment.
        ...(brief.domain.twoProducts
          ? {
            TWO_PRODUCTS: brief.domain.twoProducts.reason,
            markers: brief.domain.twoProducts.markers,
            decideSplit: brief.domain.twoProducts.decide,
            sharedData: brief.domain.twoProducts.shared,
          }
          : {}),
        // Exactly one coverage block: the alarm above the threshold, the candidate
        // list below it. Emitting both printed the same array twice.
        ...(brief.domain.contentOnly
          ? {
            CONTENT_ONLY_PACK: brief.domain.contentOnly.reason,
            decideContentOnly: brief.domain.contentOnly.decide,
          }
          : {}),
        ...(brief.domain.underCovers
          ? {
            WARNING: 'INDUSTRY PACK UNDER-COVERS THIS REQUEST',
            underCovers: brief.domain.underCovers,
          }
          : {}),
        ...(brief.domain.coverage?.question ? { coverage: brief.domain.coverage } : {}),
        // Printed ahead of `weakMatch`, because it is usually the reason for it: a
        // request that declares both audiences filters the catalogue against neither
        // cleanly and lands on the generic fallback pack for whichever side the
        // hard-coded tie-break favours. A consumer restaurant booking app whose prompt
        // ended with an unrelated `toB：生成` line matched `tob/operations-backoffice` at
        // 19% coverage this way, and every one of its four design comps came back
        // wearing that pack's back-office chrome — a sidebar reading 客人管理, 订单记录,
        // 经营数据, 设置中心, none of which the contract this run went on to derive
        // declares anywhere. The tie-break is not a decision anyone made; say so before
        // a pack, a domain and four rounds of images get built from it.
        ...(brief.domain.audienceConflict
          ? {
            AUDIENCE_CONFLICT: brief.domain.audienceConflict.detail,
            audienceScores: brief.domain.audienceConflict.scores,
          }
          : {}),
        // Led with, not buried: on a fallback the pack carries almost none of the
        // entities, state machines and workflows this skill exists to apply, and a
        // reader who misses that ships a content shell for an operations product.
        ...(brief.domain.weakMatch
          ? {
            WARNING: 'NO INDUSTRY PACK MATCHED — this brief is a generic fallback',
            weakMatch: brief.domain.weakMatch,
            recovery: await (async () => {
              const { packAuthoringHandoff } = await import('./scripts/doctor.mjs');
              return packAuthoringHandoff(root);
            })(),
          }
          : {}),
        // A strong match can still miss part of the request. Reported beside the
        // weak-match warning because the consequence is the same: the product will
        // not hold something the user asked for.
        ...(brief.domain.requestGap
          ? { REQUEST_GAP: brief.domain.requestGap.reason, decide: brief.domain.requestGap.decide }
          : {}),
        // Its own key, not folded into REQUEST_GAP: that one hands over candidate
        // nouns to judge, this one is a decided condition with a named fix, and a run
        // given two lists of candidates reads neither.
        ...(brief.domain.publicSurfaceGap
          ? {
            PUBLIC_SURFACE_GAP: brief.domain.publicSurfaceGap.reason,
            decidePublicSurface: brief.domain.publicSurfaceGap.decide,
            // 照 `decidePublicSurface` 做完之后仍然打不开的两个原因。少了这一行，那段建议
            // 是对的但不完整 —— 一份理发店预约系统照它加了 visitor 角色，匿名读任何实体
            // 仍然是 UNAUTHORIZED。
            publicSurfaceAlsoRequired: brief.domain.publicSurfaceGap.alsoRequired,
          }
          : {}),
        next: `forge scaffold ${root} — it writes the brief you author against. `
          + 'Decide the blocks above first: after scaffold, `derive` is no longer the cheap answer.',
      },
      { event: { authoredFiles: 2 } },
    );
    return;
  }

  if (command === 'menu') {
    const { buildMenu } = await import('./scripts/component-menu.mjs');
    await emit(null, 'component-integration', await buildMenu());
    return;
  }

  if (command === 'scaffold' || command === 'verify') {
    const root = path.resolve(positionals()[0] ?? '.');
    // Only `verify`: `scaffold` is the command that *creates* `generated-app`, so it
    // takes the workspace as given. `forge verify ./app` and
    // `forge verify ./app/generated-app` mean the same thing.
    const stageRoot = command === 'verify' ? resolveAppRoot(root) : root;
    const { runStage } = await import('./scripts/stages.mjs');
    const result = await runStage(command, stageRoot, { flag });
    // The brief enters context at scaffold now, so the ledger bills it here. It used
    // to be recorded against `discovery` -- against the render `brief` threw away.
    const briefText = command === 'scaffold' && result.status === 'ok'
      ? await (await import('node:fs/promises'))
        .readFile(path.join(root, 'forge/brief.md'), 'utf8').catch(() => '')
      : '';
    await emit(root, command === 'scaffold' ? 'scaffold' : 'verify', result, {
      ...(briefText ? { projectedText: `${JSON.stringify(result)}\n${briefText}` } : {}),
      event: {
        type: command === 'verify' && result.status === 'ok' ? 'browser-qa' : 'command',
        status: result.status === 'blocked' ? 'failed' : 'passed',
      },
    });
    return;
  }

  // Before `fixtures`, not instead of it. The attachment covers the entities it covers;
  // whatever it does not cover is still authored, and `fixtures` asks for exactly that
  // once the import has filled in the rest.
  if (command === 'data') {
    const root = path.resolve(String(positionals()[0] ?? '.'));
    const appRoot = resolveAppRoot(root);
    const { applyIngest, ingestRequest } = await import('./scripts/ingest.mjs');
    const result = flag('apply')
      ? await applyIngest(appRoot)
      : await ingestRequest(appRoot, positionals()[1], { samples: flag('samples') });
    await emit(root, 'planning', result, {
      event: { status: result.status === 'blocked' ? 'failed' : 'passed' },
    });
    if (result.status === 'blocked') process.exitCode = 2;
    return;
  }

  if (command === 'fixtures') {
    const root = path.resolve(String(positionals()[0] ?? '.'));
    const appRoot = resolveAppRoot(root);
    const { applyFixtures, fixtureRequest } = await import('./scripts/fixtures.mjs');
    // No subprocess. `--apply` used to run the other pipeline's `plan-ui`, which put
    // its page-family gate in front of forge's fixtures; see fixtures.mjs.
    // `--entity A,B` narrows the plan instead of sending a reader to `jq` against
    // `industry/fixture-plan.json`; see fixtures.mjs for the run that spent three
    // turns on a jq precedence error doing exactly that.
    // A flag this command does not have is a silent no-op otherwise, and the reader
    // cannot tell the difference between "ran and did nothing" and "ran". A measured
    // run reached for `fixtures <root> --restart` -- generalising from
    // `scaffold --restart`, which is real -- got back a normal authoring prompt, read
    // it as a reset plan, and spent four more rounds flipping the same two identity
    // values against a plan it believed it had regenerated.
    // `--help` is not an unknown flag, it is the question the unknown-flag message is
    // trying to answer. A measured run reached for `forge fixtures --help` after three
    // rounds of guessing at the review sequence, and got the refusal above -- which names
    // `planning-response.json` and does say the useful thing, in the shape of an error,
    // after a non-zero exit, in a run that was already lost. Same words, asked for on
    // purpose, and a zero exit.
    if (rest.includes('--help')) {
      process.stdout.write(`${JSON.stringify({
        usage: 'forge fixtures <root> [--apply] [--entity A,B]',
        takes: 'the seed records this product opens with, planned deterministically',
        plan: '`forge fixtures <root>` reprints the plan and writes nothing. There is no '
          + 'reset flag: the plan is rebuilt from the contract each time it is asked for.',
        apply: '`--apply` validates the plan and seeds the database from it.',
        rewrite: 'To change what a previous round applied, edit '
          + '`industry/planning-response.json` — not `industry/fixture-plan.json`, which is '
          + 'this command\'s own output and is overwritten — and rerun `--apply`. The '
          + 'response file is read whole each time, so a record changed there replaces the '
          + 'one in the plan.',
        review: 'dajgo-nocode wraps this with `nocode fixtures <root> --review`, which '
          + 'writes that response file for you, and `--apply --reviewed`, which validates '
          + 'your edits against the contract before seeding.',
      }, null, 2)}\n`);
      return;
    }
    const known = new Set(['apply', 'entity', 'input-tokens', 'output-tokens']);
    const unknown = rest.filter(token => token.startsWith('--')).map(token => token.slice(2))
      .filter(name => !known.has(name));
    if (unknown.length > 0) {
      throw new Error(`fixtures has no --${unknown.join(', --')}. It takes --apply and `
        + '--entity A,B, and nothing else — `forge fixtures <root>` reprints the plan, so '
        + 'there is no reset flag to reach for. To rewrite what a previous round applied, '
        + 'edit `industry/planning-response.json` and rerun `--apply`: it is read whole '
        + 'each time, so a record you change there replaces the one in the plan.');
    }
    const only = flag('entity') === true || !flag('entity')
      ? []
      : String(flag('entity')).split(',').map(name => name.trim()).filter(Boolean);
    const result = flag('apply') ? await applyFixtures(appRoot) : await fixtureRequest(appRoot, { only });
    await emit(root, 'planning', result, {
      event: { status: result.status === 'blocked' ? 'failed' : 'passed' },
    });
    if (result.status === 'blocked') process.exitCode = 2;
    return;
  }

  if (command === 'restore') {
    const root = path.resolve(positionals()[0] ?? '.');
    const appRoot = resolveAppRoot(root);
    const names = positionals().slice(1);
    if (names.length === 0) {
      throw new Error('restore needs entity names: `forge restore <root> <Entity...>`. It gives '
        + 'back the pack Views prompt-scope pruning removed for that entity — for a noun the '
        + 'brief listed as uncovered because the pack calls it something else. `forge extend` '
        + 'is for an entity or View the pack never had.');
    }
    const [{ restoreEntities }, { recompileFromContract }] = await Promise.all([
      import('./scripts/restore-prompt-scope.mjs'),
      import('./scripts/extend-contract.mjs'),
    ]);
    const result = await restoreEntities(appRoot, names, { recompile: recompileFromContract });
    // The stubs and routes for what came back, the same way `extend` produces them.
    if (result.status === 'ok') {
      const { writeViewStubs } = await import('./scripts/open-shell.mjs');
      const { readShippedContract } = await import('./scripts/shipped-contract.mjs');
      await writeViewStubs(appRoot, await readShippedContract(appRoot), { onlyMissing: true });
    }
    await emit(root, 'planning', result, {
      event: { status: result.status === 'ok' ? 'passed' : 'failed' },
    });
    if (result.status === 'blocked') process.exitCode = 2;
    return;
  }

  // The command `explain` and `payload-help` both name, and the CLI did not have.
  //
  // The shape has been reachable as `forge derive --help` since it was written, and
  // nothing says so where a run looks: `explain` ends its `derive` entry with "`forge
  // payload derive` prints the exact shape", and a run on a Mac typed exactly that and
  // got `Unknown command: payload` with the usage line as its only lead. Asking a
  // command what it wants is not a failure, and the answer already exists -- it just
  // could not be addressed the way it is advertised.
  if (command === 'payload') {
    const which = positionals()[0] ?? '';
    if (!PAYLOAD_COMMANDS.has(which)) {
      throw new Error(
        `PAYLOAD_UNKNOWN: ${which ? `\`${which}\` takes no stdin payload` : 'name a command'}. `
        + `The two that do are ${[...PAYLOAD_COMMANDS].join(' and ')}: `
        + '`forge payload derive` for authoring a domain the catalogue does not carry, '
        + '`forge payload extend` for adding to one that exists.',
      );
    }
    process.stdout.write(`${JSON.stringify(payloadHelp(which), null, 2)}\n`);
    return;
  }

  if (command === 'extend') {
    if (wantsHelp()) {
      process.stdout.write(`${JSON.stringify(payloadHelp('extend'), null, 2)}\n`);
      return;
    }
    const root = path.resolve(positionals()[0] ?? '.');
    const appRoot = resolveAppRoot(root);
    const raw = flag('stdin') ? await readStdin() : String(flag('json') ?? '');
    if (!raw.trim()) throw payloadError('extend', '', 'nothing arrived on stdin');
    let payload;
    try {
      payload = JSON.parse(raw);
    } catch (error) {
      throw payloadError('extend', raw, error.message);
    }
    const { extendContract } = await import('./scripts/extend-contract.mjs');
    await emit(root, 'planning', await extendContract(appRoot, payload));
    return;
  }

  if (command === 'drop') {
    const root = path.resolve(positionals()[0] ?? '.');
    const appRoot = resolveAppRoot(root);
    const names = positionals().slice(1);
    if (names.length === 0) {
      throw new Error('drop needs entity names: `forge drop <root> <Entity...>`. '
        + 'Run `forge reconcile <root>` for the candidates.');
    }
    const [{ dropEntities }, { recompileFromContract }] = await Promise.all([
      import('./scripts/drop-entity.mjs'),
      import('./scripts/extend-contract.mjs'),
    ]);
    const result = await dropEntities(appRoot, names, { recompile: recompileFromContract });
    await emit(root, 'contract', result, {
      event: { status: result.status === 'ok' ? 'passed' : 'failed' },
    });
    return;
  }

  if (command === 'reconcile') {
    const root = path.resolve(positionals()[0] ?? '.');
    const { reconcile } = await import('./scripts/reconcile.mjs');
    await emit(root, 'planning', await reconcile(root, { limit: Number(flag('limit', 12)) }));
    return;
  }

  if (command === 'derive') {
    if (wantsHelp()) {
      process.stdout.write(`${JSON.stringify(payloadHelp('derive'), null, 2)}\n`);
      return;
    }
    const root = path.resolve(positionals()[0] ?? '.');
    // SKILL.md says the cheap outcome expires at `scaffold` and `brief` prints it in
    // its own `next` line, but nothing enforced it. A recorded run hit one gate it
    // could not satisfy, concluded the pack was wrong, and re-derived -- then
    // scaffolded, hit the same gate, and did it again. Three derives and four
    // scaffolds, 18 minutes and roughly half the run's tool output, before a page was
    // authored. Re-deriving after scaffold also throws away the contract the app is
    // compiled from, which is the thing `extend` exists to change in place.
    const contractPath = path.join(resolveAppRoot(root), 'industry/final-app-definition.json');
    // What `--force` actually costs, said before it is spent.
    //
    // "Re-derive only to rebuild this product from scratch, with `--force`" reads as a
    // statement about the contract, and a recorded run took it that way: it re-derived to
    // add 59 queries, got `status: ok`, and only then discovered the chain it had started.
    // `scaffold` refused with `RUN_IN_PROGRESS`, the escape is `--restart`, and `--restart`
    // moves the whole app aside -- 70 minutes of authored pages, the shell, the stylesheet
    // and the records. It recovered them by hand and missed the fixtures on the first pass.
    // None of that was visible at the moment `--force` was typed, which is the only moment
    // it could have changed the decision.
    const scaffolded = existsSyncish(contractPath);
    if (scaffolded) {
      const { authoredWork } = await import('./scripts/stages.mjs');
      const restore = await authoredWork(resolveAppRoot(root));
      if (!flag('force')) {
        throw new Error(
          'DERIVE_AFTER_SCAFFOLD: this root is already scaffolded and compiled from '
            + `${contractPath}, so re-deriving would replace the contract the app is built on. `
            + 'A capability the pack never declared is `forge extend <root> --stdin` -- an entity, '
            + 'a field, a View, or an action/query/workflow, added to the contract in place, with '
            + 'nothing moved and nothing to put back. '
            + (restore.length > 0
              ? `\n\n\`--force\` rebuilds this product from scratch, and that is a three-command `
                + `chain, not one: \`derive --force\` invalidates the contract, \`scaffold\` then `
                + `refuses with RUN_IN_PROGRESS, and the escape is \`scaffold --restart\`, which `
                + `moves the whole app aside. ${restore.length} file(s) here are this run's work `
                + `and nothing regenerates them — ${restore.slice(0, 4).map(item => item.path).join(', ')}`
                + `${restore.length > 4 ? `, and ${restore.length - 4} more` : ''}. They survive the `
                + 'move and have to be copied back by hand. Use `extend` unless the product itself '
                + 'is wrong.'
              : 'Re-derive only to rebuild this product from scratch, with `--force`.'),
        );
      }
      if (restore.length > 0) {
        process.stderr.write(`${JSON.stringify({
          DERIVE_FORCED: `The contract is being rebuilt and ${restore.length} file(s) under this `
            + 'root are this run\'s work. `scaffold` will now refuse with RUN_IN_PROGRESS and '
            + '`scaffold --restart` will move the app aside; these files survive the move and '
            + 'have to be copied back over the fresh scaffold.',
          restore: restore.map(item => item.path),
        }, null, 2)}\n`);
      }
    }
    const raw = await readStdin();
    if (!raw.trim()) throw payloadError('derive', '', 'nothing arrived on stdin');
    let payload;
    try {
      payload = JSON.parse(raw);
    } catch (error) {
      throw payloadError('derive', raw, error.message);
    }
    const { readFile } = await import('node:fs/promises');
    const prompt = await readFile(path.join(root, 'forge/user-prompt.md'), 'utf8').catch(() => '');
    const { deriveDomain } = await import('./scripts/derive-domain.mjs');
    const authored = await deriveDomain(root, payload, { prompt });

    // Straight into the same join the offline packs go through. Returning the pack
    // directory and asking for a re-run would be the three-file handoff again with
    // fewer files: the point is that one command ends with a brief on disk.
    //
    // brief.json only, for the same reason `brief` writes no brief.md: `scaffold` is
    // what renders the brief that gets read, from the contract that gets compiled.
    const { buildBrief } = await import('./scripts/brief.mjs');
    const brief = await buildBrief({
      prompt: prompt || payload.name || '',
      localPack: { audience: authored.audience, dir: authored.packDir },
    });
    const outputDir = path.join(root, 'forge');
    await mkdir(outputDir, { recursive: true });
    await writeFile(path.join(outputDir, 'brief.json'), JSON.stringify(brief));
    // The keys a reader has to answer, listed before the 6KB object that holds them.
    //
    // `derive` already prints everything below as its own key with its own `decide`
    // line, and a measured run answered none of them: eight roles shipped labelled
    // `hotel-admin`, 44 entities shipped with no `entityPresentation`, and the product
    // opened on a role that could reach a third of its own navigation. Nothing was
    // hidden — every one of those was in this payload, after `status: ok`, past the
    // point where a reader has decided the command succeeded. So the same keys are
    // named again here, first, where the verdict is.
    const mustRead = Object.keys(authored).filter(key => key.startsWith('WARNING'));
    for (const key of ['unlabelledRoles', 'unpresentedEntities', 'currencyDisagreement', 'isolatedEntities']) {
      if (key in authored) mustRead.push(key);
    }
    if ((authored.photographs?.fields ?? []).length === 0) mustRead.push('photographs');
    await emit(root, 'discovery', {
      status: 'ok',
      scope: 'PROVISIONAL',
      ...(mustRead.length > 0
        ? {
          MUST_READ: {
            keys: mustRead,
            note: 'Each of these is a key of `authored` below carrying its own `detail` and '
              + '`decide`. They are decisions this payload left open, not failures — and the '
              + 'cheapest moment to answer them is now, while the whole domain is still one '
              + 'payload. After `scaffold` each one costs `forge extend` plus a rescaffold.',
          },
        }
        : {}),
      authored,
      entities: brief.domain.entities.map(entity => `${entity.name}:${entity.provenance}`),
      next: `forge scaffold ${root}`,
    }, { event: { authoredFiles: 2 } });
    return;
  }

  if (command === 'repair') {
    const root = path.resolve(positionals()[0] ?? '.');
    const appRoot = resolveAppRoot(root);
    const { repairPlan } = await import('./scripts/repair.mjs');
    // Nothing below the catch is optional. A raw stack trace out of `repair` is not
    // one failed command: a measured run met `TypeError: ... is not iterable` from a
    // contract whose view carried a non-array `columns`, read it as "the Skill is
    // broken", abandoned the verify/repair loop entirely, and spent its remaining 36
    // minutes hand-driving a dev server and a browser. The plan is a diagnostic --
    // losing it costs one round, and losing the loop costs the run -- so the failure
    // is reported the way every other stage reports one, with the next step named.
    const plan = await repairPlan(appRoot).catch(error => ({
      status: 'blocked',
      code: 'REPAIR_PLAN_ERROR',
      detail: String(error?.message ?? error).slice(0, 1500),
      recovery: 'The findings are still in `.manus/browser-observation.json`; read that '
        + 'file and fix by it this round. `forge doctor <root>` says whether the run is '
        + 'otherwise intact. Do not switch to hand-building the app -- every other stage '
        + 'still works.',
    }));
    await emit(root, 'verify', plan, {
      event: { status: plan.status === 'clean' ? 'passed' : 'failed' },
    });
    if (plan.code === 'REPAIR_PLAN_ERROR') process.exitCode = 2;
    return;
  }

  if (command === 'install') {
    const root = path.resolve(String(flag('root', positionals()[0] ?? '.')));
    const appRoot = resolveAppRoot(root);
    // `--package x,y` adds runtime npm dependencies, which nothing here could do: a
    // page needing `xlsx` or `qrcode` had no supported path, and the run that reached
    // for raw pnpm landed a lockfile beside the project and then tried to `mv` it away.
    const packages = flag('package') === true || !flag('package')
      ? []
      : String(flag('package')).split(',').map(name => name.trim()).filter(Boolean);
    if (packages.length > 0) {
      const { installPackages } = await import('./scripts/install-components.mjs');
      const result = await installPackages(appRoot, packages);
      await emit(root, 'install', result, {
        event: { status: result.status === 'ok' ? 'passed' : 'failed' },
      });
      if (result.status !== 'ok') process.exitCode = 2;
      return;
    }
    const { installComponents } = await import('./scripts/install-components.mjs');
    await emit(root, 'component-integration', await installComponents(appRoot));
    return;
  }

  if (command === 'doctor') {
    const { appProvenance, doctor } = await import('./scripts/doctor.mjs');
    const target = positionals()[0];
    if (target) {
      // `doctor <app-root>` answers a different question from `doctor`: not "can this
      // install run" but "did this install build that".
      const provenance = await appProvenance(path.resolve(target));
      process.stdout.write(`${JSON.stringify(provenance, null, 2)}\n`);
      process.exitCode = provenance.verdict === 'forge-built' ? 0 : 2;
      return;
    }
    const report = await doctor({ verbose: Boolean(flag('verbose')) });
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    process.exitCode = report.status === 'ready' ? 0 : 2;
    return;
  }

  if (command === 'precompute') {
    const { precompute } = await import('./scripts/precompute.mjs');
    const manifest = await precompute({
      onProgress: step => process.stderr.write(`  ${step}\n`),
    });
    process.stdout.write(`${JSON.stringify(manifest, null, 2)}\n`);
    return;
  }

  if (command === 'compare') {
    const { compareToAuthoring } = await import('./scripts/compare.mjs');
    const here = path.dirname(new URL(import.meta.url).pathname);
    process.stdout.write(`${JSON.stringify(await compareToAuthoring({
      forgeRoot: path.resolve(String(flag('forge-root', '.'))),
      mainRoot: path.resolve(String(flag('main-root', '.'))),
      forgeSkillRoot: here,
      mainSkillRoot: path.resolve(here, '../..'),
      mainReads: String(flag('main-reads', '') || '').split(',').filter(Boolean),
    }), null, 2)}\n`);
    return;
  }

  if (command === 'facts') {
    const { queryFacts } = await import('./scripts/facts.mjs');
    const list = name => String(flag(name, '') || '').split(',').map(v => v.trim()).filter(Boolean);
    const result = await queryFacts({
      root: path.resolve(positionals()[0] ?? '.'),
      pack: flag('pack', null) ? String(flag('pack')) : null,
      indexes: list('index').length > 0 ? list('index') : ['visual', 'knowledge'],
      sections: list('section'),
      search: String(flag('search', '') || ''),
      limit: Number(flag('limit', 40)) || 40,
    });
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    process.exitCode = result.status === 'blocked' ? 2 : 0;
    return;
  }

  // No root, no contract, no pack: the rules gates name, keyed by the text they print.
  // A run that has just been told `has unexpected visible fields` can paste that.
  if (command === 'explain') {
    const { explain } = await import('./scripts/explain.mjs');
    const result = explain(positionals().join(' '));
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    process.exitCode = result.status === 'blocked' ? 2 : 0;
    return;
  }

  if (command === 'cost') {
    const { report } = await import('./scripts/cost.mjs');
    process.stdout.write(`${JSON.stringify(await report(path.resolve(positionals()[0] ?? '.')), null, 2)}\n`);
    return;
  }

  throw new Error(unknownCommand(command));
}

main().catch(error => {
  const message = String(error?.message ?? error);
  // A coded blocker *is* the report: `SHIPPED_CONTRACT_MISSING: ...` names the file, the
  // command that writes it and the command that does not, and the five Node frames under
  // it name none of that. A recorded run pasted the whole trace back as the failure --
  // `at async open (node:internal/fs/promises:697:25)` first, the sentence that answers it
  // buried above. Stacks stay for the other kind of error, where the frames are the
  // diagnosis rather than noise around it.
  //
  // A payload refusal is the second shape that carries its own report. `payloadError`
  // answers a bad or missing `--stdin` with the whole payload help as JSON -- the shape,
  // the example, the shapes of `actions`, `workflows` and `queries` -- and that message
  // starts with `{`, so the test above sent it down the stack branch: the answer printed
  // with `at payloadError (…)` and `at main (…)` stapled underneath, and the document a
  // run would have parsed stopped being JSON. Reported from a Mac run that had just been
  // handed exactly that.
  const report = message.startsWith('{') && (() => {
    try { JSON.parse(message); return true; } catch { return false; }
  })();
  process.stderr.write(`${/^[A-Z][A-Z0-9_]{3,}: /u.test(message) || report ? message : error?.stack ?? error}\n`);
  process.exit(1);
});
