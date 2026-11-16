// Steps 4 and 5: the two ends of the run that are not the AI's to author.
//
// `scaffold` builds the half of a product that is plumbing -- database, domain API,
// fixtures, routing, a shell that paints nothing -- and stops. It deliberately
// compiles no product surface. The lesson it is built on is recorded in the main
// skill's SOURCES.md as "The scaffold that looked finished, and therefore shipped":
// a compiler that emits finished-looking chrome gets shipped as finished, and every
// product opens wearing the same face regardless of who it is for.
//
// `verify` is the other end. Static gates first because they are nearly free -- a
// type error, a missing marker or a broken build costs no browser and no tokens to
// find -- and one browser QA pass after, because that is the expensive one.

import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { access, mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { contentIdentity, STATIC_GATES, sealRows } from './lib/machine-evidence.mjs';
import { promisify } from 'node:util';
import { FORGE_TEMPLATE, assetPaths, forgeTemplatesRoot } from './lib/assets.mjs';
import {
  databaseFlagsFor, resolveRequestedTarget, writeDatabaseTargetRecord,
} from './database-request.mjs';
import { isAuthoredPath, openShell } from './open-shell.mjs';
import { readJson } from './read-json.mjs';
import { startPreview, stopPreview } from './preview.mjs';

const run = promisify(execFile);

// Delegated CLIs print pretty-printed JSON, so "the last line" is `}`. Parse the
// whole stream, and fall back to the last object that starts at column zero when a
// command prefixed its result with progress lines.
function parseCommandJson(stdout) {
  const text = String(stdout ?? '').trim();
  try {
    return JSON.parse(text);
  } catch {
    const start = text.lastIndexOf('\n{');
    if (start === -1) throw new Error(`Delegated command printed no JSON: ${text.slice(-400)}`);
    return JSON.parse(text.slice(start + 1));
  }
}

async function loadBrief(root) {
  const briefPath = path.join(root, 'forge/brief.json');
  try {
    return JSON.parse(await readFile(briefPath, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') {
      throw new Error(`No brief at ${briefPath}. Run \`forge brief\` first.`);
    }
    throw error;
  }
}

// A requirement gap is not a missing pack.
//
// `packAuthoringHandoff` says "no industry pack matched; author three files against
// two schemas", which is the right answer to a resolver that found nothing and the
// wrong one here: a pack did match, and one requirement inside it has no surface. A
// recorded run took that handoff *after* `derive` had already written the pack, read
// ~2,000 lines of JSON schema to re-derive a shape it already had, and then -- when
// the gap survived -- started rewriting `forge/user-prompt.md` to reword the
// requirement until the classifier changed its mind. The requirement id is a hash of
// its text, so every reword moved the gap to a new id instead of closing it: six
// rounds, six ids, and a delivered prompt that no longer said what was asked for.
//
// So the gap names the requirement it is about, quotes the text, and says which of the
// two things is missing. And it says outright which recovery is never the answer,
// because that run found that one on its own and it looked like it was working.
const REQUIREMENT_GAP_FIX = {
  REQUIREMENT_VIEW_GAP: 'names a surface and no View renders it. Add the View to the pack -- '
    + '`forge extend <root> --stdin` with `views` and `navigation`, or the pack\'s own '
    + 'app-definition.json before scaffold -- over the entity in `contractKeys`.',
  REQUIREMENT_INTERACTION_GAP: 'names a command and no action or workflow performs it. Add one '
    + 'to the pack\'s `actions` (or `workflows`) over the entity in `contractKeys`.',
  REQUIREMENT_DOMAIN_GAP: 'reaches a View and nothing else. A page is not a domain mapping: add '
    + 'the entity, field or action it reads to the pack, so `contractKeys` carries more than a '
    + '`view:*`.',
  REQUIREMENT_AUTH_GAP: 'names sign-in or a permission the contract does not declare. Add the '
    + 'role, or the entity permission it needs, to the pack\'s `roles`.',
  REQUIREMENT_CONTRACT_GAP: 'references a contract key nothing declares -- usually an entity or '
    + 'field renamed on one side only. Reconcile the name.',
  REQUIREMENT_SURFACE_GAP: 'is reported against the whole prompt, not one leaf: no accepted leaf '
    + 'maps to a `view:*`, so the contract declares no page at all. Give the pack Views for the '
    + 'clauses that name product surfaces.',
};

export function requirementGapRecovery(root, selection, blockers) {
  const byId = new Map((selection.requirements ?? []).map(entry => [entry.id, entry]));
  const requirements = blockers.flatMap(blocker => {
    const id = /\b(prompt-[0-9a-f]+)\b/u.exec(String(blocker.example ?? ''))?.[1];
    const requirement = id ? byId.get(id) : null;
    // Quoted here so the id does not cost a `jq` round-trip per round against a file
    // the next `brief` rewrites anyway.
    return requirement
      ? [{
        id,
        code: blocker.code,
        text: requirement.text,
        kind: requirement.kind ?? null,
        contractKeys: requirement.contractKeys ?? [],
        missing: REQUIREMENT_GAP_FIX[blocker.code] ?? null,
      }]
      : [];
  });
  if (requirements.length === 0) return null;
  return {
    status: 'requirement-gap',
    requirements,
    doNot: 'Do not edit forge/user-prompt.md, and do not hand-patch selection.json. The '
      + 'requirement id is a hash of the requirement text, so rewording moves the gap to a new '
      + 'id rather than closing it, and the next `brief` regenerates selection.json over any '
      + 'edit. Both were tried for six rounds; neither closed a gap, and the reworded prompt '
      + 'shipped a product answering a request nobody made.',
    next: `Add the missing surfaces to the pack, then rerun \`forge scaffold ${root}\`.`,
  };
}

async function workflowCli() {
  const { scripts } = await assetPaths();
  return path.join(scripts, 'manus-app-workflow.mjs');
}

async function bootstrapCli() {
  const { scripts } = await assetPaths();
  return path.join(scripts, 'bootstrap-selection.mjs');
}

// The one line a failing gate never printed: that its own message is a question.
//
// SKILL.md says to ask rather than read, and the flow gave a reader no reason to. Two
// measured runs of the same product, 81 and 85 minutes: the first called `forge explain`
// five times, the second called it zero times and grepped forge's own implementation
// instead -- 127 `rg` calls, several with `-C 24` and `-C 30` returning 25-29KB apiece,
// 188KB and 22% of everything the run read, to work out what a gate wanted. The gate had
// already said what it wanted; nothing said the sentence could be pasted back.
//
// Resolved at emit time rather than mapped from the gate name. `forge explain "gate:
// projection"` returns the catalogue of thirty-six topics -- ten of the twenty-two gate
// names resolve and twelve do not -- and a pointer that lands on a catalogue is the
// failure this is meant to prevent, arriving from the flow itself. So the pointer is
// built from the text the gate actually produced, checked against the real resolver, and
// omitted when nothing lands. A gate that has no answer says nothing rather than sending
// the reader somewhere useless.
//
// The most specific text wins. A gate's summary `detail` scores against topics about the
// stage; its first concrete problem scores against the topic about that problem, which is
// the one the reader needs. Measured on a real failing run: `detail` resolved `projection`
// to the `preview` topic and the problem line resolved it to `empty-state`.
async function explainer() {
  const { explain } = await import('./explain.mjs');
  return query => {
    const text = String(query ?? '').trim().replace(/\s+/gu, ' ');
    if (text.length < 12) return null;
    const answer = explain(text.slice(0, 120));
    return answer?.topic ? text.slice(0, 120) : null;
  };
}

// The first concrete sentence a gate produced, in the order a reader would want asked.
export function askableText(result) {
  const problems = Array.isArray(result?.problems) ? result.problems : [];
  const first = problems[0];
  return [
    typeof first === 'string' ? first : null,
    first?.problem,
    first?.detail,
    first?.what,
    result?.detail,
    result?.strayActions?.detail,
    result?.unreachableEntities?.detail,
  ].filter(value => typeof value === 'string' && value.trim());
}

export function askable({ results, unchanged }, resolves) {
  return {
    unchanged,
    results: results.map(result => {
      if (!['fail', 'blocked'].includes(result?.status) || result.explain) return result;
      for (const candidate of askableText(result)) {
        const query = resolves(candidate);
        if (query) return { ...result, explain: `forge explain "${query}"` };
      }
      return result;
    }),
  };
}

export async function runStage(stage, root, { flag } = {}) {
  if (stage === 'scaffold') return scaffold(root, { flag });
  if (stage === 'verify') return verify(root, { flag });
  throw new Error(`Unknown stage: ${stage}`);
}

// Forge builds one kind of application. `web-static` exists in the main skill for a
// toC pack with no auth, no mutating action, no owner field and no create or edit
// view -- a product that cannot persist anything a visitor does. Every entity in
// the brief arrives with a state machine, rules and workflows attached, and none of
// that survives a template with no database, so the static template is not a
// lighter option here; it is a different product. Forced rather than assumed:
// `contractRequiresUserRuntime` already returns web-db-user for most packs, and a
// silent web-static selection would strip persistence from a product whose brief
// promised it. The template itself lives in this skill (`templates/web-db-user`),
// not in the shared assets, so a generated app's server and schema are forge's to
// change.
const TEMPLATE = FORGE_TEMPLATE;

export function forceDatabaseTemplate(selection) {
  const wasStatic = selection.template !== TEMPLATE;
  const forced = { ...selection, template: TEMPLATE };
  if (wasStatic) {
    // The database block is only filled in by bootstrap when it had already chosen
    // web-db-user, so a forced switch has to bring its own.
    forced.database = selection.database ?? {
      provider: 'local-sqlite',
      localOnly: true,
      schemaMode: 'create',
    };
    forced.databaseIntent = selection.databaseIntent ?? { mode: 'local-runtime' };
    forced.databaseCapabilities = selection.databaseCapabilities ?? { schemaVersion: 1 };
  }
  return { selection: forced, switched: wasStatic, from: selection.template };
}

// `resume it instead of starting over` names a command forge does not have.
//
// Preflight refuses a root that already holds a partial run, and the instruction it
// gives belongs to the compiler-led pipeline. A recorded run read it, tried `extend`
// (refused: roles alone are not an addition), tried `doctor <root>` (answered about the
// wrong directory), and escaped by moving `generated-app` aside by hand. That was the
// right move -- everything under it is derivable from the contract -- but only until a
// run has authored pages, which are not derivable from anything.
//
// So the recovery names both, and the authored pages decide which one is offered. It
// moves rather than deletes: a scaffold is cheap to redo and a page is not.
async function authoredPages(appRoot) {
  const { readdir } = await import('node:fs/promises');
  const views = path.join(appRoot, 'client/src/pages/views');
  const files = await readdir(views).catch(() => []);
  const authored = [];
  for (const file of files.filter(name => name.endsWith('.tsx'))) {
    const source = await readFile(path.join(views, file), 'utf8').catch(() => '');
    // The scaffold writes every page with this marker and `verify` fails while one is
    // left, so its absence is exactly "someone wrote this page".
    if (source && !source.includes('data-forge-placeholder')) authored.push(file);
  }
  return authored;
}

// The pages are not the only thing a restart costs.
//
// `authoredPages` names `client/src/pages/views/*.tsx` and the recovery told a run to
// copy those and put them back. It did, and lost the rest: `scaffold` rewrites the shell
// and the stylesheet from the template, so the run's `App.tsx`, its `index.css` carrying
// the whole chosen design, its shared `pages/OperationsView.tsx` and its
// `industry/fixture-plan.json` -- thirty-four entities of authored records -- all went
// back to scaffold state under a warning that had only mentioned pages. The recorded run
// noticed three of the four while hand-copying and needed a second pass for the fixtures.
//
// So the warning names files rather than a category. Everything here is written by the
// run and regenerated by nothing; `forge/` is untouched by a restart and stays out.
const AUTHORED_ELSEWHERE = [
  ['client/src/App.tsx', 'the shell and its routes — `scaffold` writes this one from the template'],
  ['client/src/index.css', 'the chosen design, as implemented — `scaffold` writes this one from the template'],
  ['industry/fixture-plan.json', 'the authored records; restore it and `forge fixtures <root> --apply` rebuilds the seed from it'],
];
const AUTHORED_ELSEWHERE_WHAT = Object.fromEntries(AUTHORED_ELSEWHERE);

// `brief` records the derived pack as an absolute path, and `scaffold` has trusted it
// ever since. An absent path fails loudly on its own -- `resolveLocalPack` refuses a
// directory missing any of the three pack files. A path that still *exists* somewhere
// else does not: copy or move a run root and `brief.json` keeps naming the original, so
// `bootstrap-selection` reads that pack, compiles that domain, and the receipt names the
// pack the author meant. Every edit made in the new root is silently ignored and the run
// looks like it worked.
//
// A derived pack lives under its own run root by construction (`derive` writes
// `<root>/local-packs/<audience>/<slug>`), so a recorded path outside this root is not a
// configuration to honour -- it is a stale record, and saying so is the only honest thing
// to do with it. Returns the blocker text, or null when there is nothing to block.
export function localPackOutsideRoot(root, localPackDir) {
  if (!localPackDir) return null;
  const recorded = path.resolve(localPackDir);
  const here = path.resolve(root);
  // `startsWith` on the separator, not on the bare prefix: `/tmp/run-2` is not inside
  // `/tmp/run` however the strings compare.
  if (recorded === here || recorded.startsWith(`${here}${path.sep}`)) return null;
  return `LOCAL_PACK_OUTSIDE_ROOT: brief.json records the derived pack at ${recorded}, which `
    + `is not under ${here}. A run root that was copied or moved keeps the original path, so `
    + '`scaffold` would compile the pack in the old location and ignore every edit made '
    + 'here. Re-run `forge brief` in this root to record the pack beside it.';
}

export async function authoredWork(appRoot) {
  const { access, readdir } = await import('node:fs/promises');
  const exists = file => access(path.join(appRoot, file)).then(() => true, () => false);
  const restore = [];
  for (const file of await authoredPages(appRoot)) {
    restore.push({ path: `client/src/pages/views/${file}`, what: 'an authored page' });
  }
  // Shared parts a run wrote next to its pages. `NotFound.tsx` is the scaffold's.
  const pages = await readdir(path.join(appRoot, 'client/src/pages')).catch(() => []);
  for (const file of pages.filter(name => name.endsWith('.tsx') && name !== 'NotFound.tsx')) {
    restore.push({ path: `client/src/pages/${file}`, what: 'a part this run wrote and its pages import' });
  }
  // A plan exists from the moment `scaffold` writes one, with every entity `pending` and
  // no records in it. Only a plan carrying records is something a run authored.
  const plan = await readJson(path.join(appRoot, 'industry/fixture-plan.json'));
  if ((plan?.entities ?? []).some(entity => (entity?.records ?? []).length > 0)) {
    restore.push({ path: 'industry/fixture-plan.json', what: AUTHORED_ELSEWHERE_WHAT['industry/fixture-plan.json'] });
  }
  // The shell and the stylesheet are the scaffold's own output until a run edits them,
  // and nothing on disk says which. So they ride on the rest: a root with authored pages
  // or authored records has a run behind it and these two hold its work, and a root with
  // neither is a fresh scaffold whose restart costs nothing. Reporting them there was a
  // packaged build telling a run that `--force` on an untouched scaffold would cost it
  // three files, which is the kind of warning that gets the next one ignored.
  if (restore.length === 0) return restore;
  for (const [file, what] of AUTHORED_ELSEWHERE) {
    if (file === 'industry/fixture-plan.json') continue;
    if (await exists(file)) restore.push({ path: file, what });
  }
  return restore;
}

export async function interruptedRunRecovery(root, appRoot) {
  const authored = await authoredPages(appRoot);
  const restore = await authoredWork(appRoot);
  return {
    status: 'interrupted-run',
    detail: 'this root already holds a partial run. Forge has no `resume`: the scaffold is '
      + 'derived from the contract, so the recovery is to set the partial one aside and '
      + 'scaffold again.',
    authoredPages: authored,
    ...(authored.length > 0
      ? {
        WARNING: `${restore.length} file(s) here are this run's work and nothing regenerates `
          + `them — ${authored.length} authored page(s), and the shell, the stylesheet and the `
          + 'records listed under `restore`. `--restart` moves the whole app aside rather than '
          + 'deleting it, so they survive the move; putting them back over the fresh scaffold '
          + 'is the step, and it is every file below, not only the pages.',
        restore,
        next: `forge scaffold ${root} --restart`,
      }
      : { next: `forge scaffold ${root} --restart` }),
  };
}


export async function setPartialRunAside(root) {
  const { rename, readdir } = await import('node:fs/promises');
  const appRoot = path.join(root, 'generated-app');
  if (!await readdir(appRoot).then(() => true, () => false)) return null;
  const taken = new Set(await readdir(root).catch(() => []));
  let attempt = 1;
  while (taken.has(`generated-app.interrupted-${attempt}`)) attempt += 1;
  const movedTo = path.join(root, `generated-app.interrupted-${attempt}`);
  await rename(appRoot, movedTo);
  const restore = await authoredWork(movedTo);
  return {
    movedTo,
    authoredPages: await authoredPages(movedTo),
    ...(restore.length > 0
      ? {
        restore,
        RESTORE: `${restore.length} file(s) under ${path.basename(movedTo)} are this run's work `
          + 'and the fresh scaffold does not have them. Copy each `restore` path from there to '
          + 'the same path under `generated-app`, then `forge fixtures <root> --apply` to rebuild '
          + 'the seed from the plan you just restored. Typecheck before authoring anything new: '
          + 'a page whose View the re-derived contract no longer has is one to rewrite, not to '
          + 'copy back.',
      }
      : {}),
  };
}

// The two halves of a hybrid prompt, written out so the recovery is a command.
//
// `resolve-industry-prompt` only calls a prompt `hybrid` when it *declares* both
// audiences -- inferred cues never authorise a second application, because an admin
// screen mentioned beside a public one is one app with an authorised role. Declared
// means the prompt says `toB`/`B端` and `toC`/`C端` in so many words, and usually as
// section headings.
//
// Which is the whole point: the two prompts the recovery asks for are already inside
// this one. Telling a run to "give each half its own prompt" without them left it
// holding a single prompt and one bad option -- write two new ones -- which is the
// rewording this Skill forbids everywhere else, for the reason it forbids it: a
// requirement id is a hash of its text, so an invented prompt ships a product
// answering a request nobody made.
//
// `scopeRequirementSource` is the same splitter the selection drafts already ran; it
// keeps the shared preamble and then only the sections marked for that audience. So
// forge does the split itself and hands back two files and two commands.
async function splitHybridPrompt(root) {
  const promptPath = path.join(root, 'forge/user-prompt.md');
  const prompt = await readFile(promptPath, 'utf8').catch(() => null);
  if (!prompt) return null;
  const { scripts } = await assetPaths();
  const { scopeRequirementSource } = await import(path.join(scripts, 'requirement-baseline.mjs'));
  const halves = { tob: scopeRequirementSource(prompt, 'tob'), toc: scopeRequirementSource(prompt, 'toc') };
  // No section markers means the splitter returns the whole prompt twice, and two
  // identical files would read as a split that happened. The audiences were named as
  // bare keywords instead, and only the request's author knows which product this is.
  if (halves.tob.trim() === halves.toc.trim()) return { sectioned: false };
  const written = {};
  for (const [audience, text] of Object.entries(halves)) {
    const target = path.join(root, `forge/prompt.${audience}.md`);
    await writeFile(target, `${text.trim()}\n`);
    written[audience] = { path: `forge/prompt.${audience}.md`, lines: text.trim().split('\n').length };
  }
  return { sectioned: true, ...written };
}

// Which of the two absences this is, in the caller's words rather than `open()`'s.
export function selectionBlocker(root, entries = [], split = null) {
  const perAudience = entries.filter(name => /^selection\.(toc|tob)\.json$/u.test(name)).sort();
  if (perAudience.length > 0) {
    const head = 'SELECTION_HYBRID: this prompt declares both audiences, so `brief` wrote '
      + `${perAudience.join(' and ')} rather than one selection.json. A forge app is one `
      + 'audience: pruning, the role model and the browser pass all assume it. Give each half '
      + 'its own root and its own prompt, then scaffold each. They share nothing but the '
      + 'domain you author into both.';
    if (!split?.sectioned) {
      return `${head} This prompt names the two audiences as bare keywords rather than as `
        + 'sections, so there is nothing to split on: decide which of the two is the product '
        + 'and brief a root with the request for that one. Do not invent the halves — a '
        + 'requirement id is a hash of its text, and a prompt nobody wrote ships a product '
        + 'nobody asked for.';
    }
    return `${head} You do not have to write those two prompts: they are already in this one, `
      + `and forge has split them at the prompt's own section markers — `
      + `${split.tob.path} (${split.tob.lines} lines, the back office) and `
      + `${split.toc.path} (${split.toc.lines} lines, the customer product), each carrying the `
      + 'shared preamble. So:\n'
      + `  forge brief ${root}/ops --prompt-stdin < ${root}/${split.tob.path} && forge scaffold ${root}/ops\n`
      + `  forge brief ${root}/customer --prompt-stdin < ${root}/${split.toc.path} && forge scaffold ${root}/customer\n`
      + 'If only one half is the product, run that one and leave the other file where it is.';
  }
  return `SELECTION_MISSING: no selection.json under ${root}. \`scaffold\` reads what \`brief\` `
    + 'wrote, so run `forge brief <root> --prompt-stdin` first — and check the root is the '
    + 'one the brief was written to, not the workspace above it.';
}

// The product's own name, on the path where `selection.projectName` is stale by
// construction.
//
// `bootstrap-selection` writes `projectName` from the pack `brief` resolved, and `derive`
// then replaces that pack with one it authors from the request -- updating
// `industryPack` / `industryPackRoot` and not `projectName`. Nothing downstream
// reconciles them, so `package.json` ships the guessed pack's slug: a personal-brand site
// whose request says the project is named `asus-empire` was delivered as
// `app-promo-operations`, and its acceptance rubric scored that criterion at zero. Every
// derived product carries this, because every derived product reached `derive` by the
// resolved pack being wrong for it.
//
// Only the local-pack path is touched. `industryPackRoot` is what `derive` sets when it
// writes a pack into the run root; on the shipped-corpus path it is absent, the two
// values already agree, and this returns null so the line below is what it always was.
function derivedProjectName(selection) {
  if (!selection?.industryPackRoot) return null;
  // `<audience>/<slug>`, which is the only shape `derive` writes. Both halves are
  // required: a bare `toc/` would otherwise hand back `toc` as the product's name, and an
  // audience is not a product. Anything else falls back to the old answer rather than
  // writing a string npm would refuse as a package name.
  const segments = String(selection.industryPack ?? '').split('/').filter(Boolean);
  if (segments.length < 2) return null;
  const slug = segments.at(-1);
  return /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/u.test(slug) ? slug : null;
}

async function scaffold(root, { flag } = {}) {
  const brief = await loadBrief(root);
  const packId = brief.domain.selectedPacks[0];
  if (!packId) throw new Error('The brief resolved no industry pack; scaffold needs one.');

  // The escape from `RUN_IN_PROGRESS`, done by forge rather than by hand.
  //
  // Moved, never deleted. The scaffold is derived and cheap to redo; an authored page
  // is neither, and a flag that removes one is a flag that eventually removes eleven.
  // What is set aside stays beside the root under a name that says what it is.
  const restarted = flag?.('restart') ? await setPartialRunAside(root) : null;
  // `--restart` moves the app aside here, and everything below it can still block:
  // preflight, the localization gap, the requirement gaps. Those returns did not carry
  // `restarted`, so a blocked restart answered with a requirement gap and nothing else
  // — and by then there was no `generated-app` at all, the run's work sitting in
  // `generated-app.interrupted-1` under a payload that never named it. Worse than the
  // loss this manifest was written for, because a second `--restart` has nothing left
  // to move and quietly reports success. Every exit below says where the app went.
  const withRestart = result => (restarted ? { ...result, restarted } : result);

  // The runtime half is the main skill's, unchanged and on purpose: the database
  // provider, the tRPC domain API, the fixtures and the paint-nothing shell are
  // 35k lines of tested machinery, and a second implementation of them would be a
  // second set of the bugs they already fixed. Split into its three real steps
  // rather than run through `--through-scaffold`, because the template has to be
  // forced between the selection and the scaffold that reads it.
  // Checked before the pack is handed to `bootstrap-selection`, not after: this is the
  // value that decides which directory gets compiled, so a stale one has already done its
  // damage by the time anything downstream could notice.
  const localPackDir = brief.domain.localPackDir ?? null;
  const strayPack = localPackOutsideRoot(root, localPackDir);
  if (strayPack) throw new Error(strayPack);

  const { indexes, packs, scripts } = await assetPaths();
  // `--prompt-file`, not `--prompt-stdin`: promisified execFile has no `input`
  // option (that belongs to the *Sync* variants), so a stdin-reading child waits
  // forever on a pipe nothing ever writes to. The prompt is already a file on disk.
  const promptFile = path.join(root, 'forge/user-prompt.md');
  // Which database this product runs on, decided from the request rather than from the
  // absence of a flag. See `database-request.mjs`: the three-target mechanism has always
  // been here and nothing ever handed it the request, so a prompt asking for MySQL was
  // delivered on SQLite with no gate able to say so. A request that names no database
  // takes the branch that produces `auto`/`auto` -- the two strings this line has always
  // passed -- so every existing run is unaffected.
  const requestPrompt = await readFile(promptFile, 'utf8').catch(() => '');
  let databaseFlags;
  try {
    databaseFlags = databaseFlagsFor({
      prompt: requestPrompt,
      databaseTool: flag?.('database-tool'),
      runtime: flag?.('runtime'),
    });
  } catch (error) {
    if (error?.code !== 'DATABASE_REQUEST_AMBIGUOUS') throw error;
    return withRestart({
      status: 'blocked',
      stage: 'database-target',
      code: error.code,
      reason: error.message,
      candidates: error.candidates,
      next: `forge scaffold ${root} --database-tool execute_sql`,
    });
  }
  await writeDatabaseTargetRecord(root, {
    prompt: requestPrompt,
    flags: databaseFlags,
    target: await resolveRequestedTarget({
      prompt: requestPrompt,
      databaseTool: databaseFlags.databaseTool,
    }),
  });
  await run(
    process.execPath,
    [
      path.join(scripts, 'bootstrap-selection.mjs'),
      '--references', indexes,
      '--prompt-file', promptFile,
      '--industry-packs-root', packs,
      '--database-tool', databaseFlags.databaseTool,
      '--runtime', databaseFlags.runtime,
      // A pack `forge derive` authored is not in the shipped catalog, so without this
      // `bootstrap-selection` re-resolves against the 416 and quietly compiles a
      // different domain than the one the brief describes -- entities, roles,
      // language and all. The receipt still named the derived pack, which is what made
      // it hard to see. See `localPackDir` in resolve-domain.mjs for the measurement.
      ...(localPackDir
        ? ['--local-pack', `${brief.domain.audience}=${localPackDir}`]
        : []),
      '--prompt-output', 'requirements/user-prompt.md',
      '--output-dir', root,
    ],
    { maxBuffer: 32 * 1024 * 1024 },
  );

  const selectionPath = path.join(root, 'selection.json');
  // A coded blocker, because this one is reachable by typing the wrong path. `scaffold .`
  // from a workspace that holds the app in a subdirectory ran `bootstrap-selection`
  // against a root with no brief and then died on `ENOENT: selection.json` with a stack
  // trace -- the one thing every other stage here promises not to do.
  const selectionJson = await readFile(selectionPath, 'utf8').catch(() => null);
  if (selectionJson === null) {
    // The other way this file is absent, and the one that matters more: the prompt
    // described both a customer product and a back office, `resolve-industry-prompt`
    // called it `audience: hybrid`, and `bootstrap-selection` wrote one selection per
    // audience -- `selection.toc.json` and `selection.tob.json`, never `selection.json`.
    // Forge builds one app per root, so there is nothing here to pick between, and the
    // generic message ("run brief first") sends a run to redo the step that just
    // succeeded. A recorded run met exactly that, spent ten commands reading this
    // Skill's own source to work out why, and arrived at the answer below on its own.
    throw new Error(selectionBlocker(
      root,
      await readdir(root).catch(() => []),
      await splitHybridPrompt(root),
    ));
  }
  const { selection, switched, from } = forceDatabaseTemplate(JSON.parse(selectionJson));
  // Steer the pruning before it runs, rather than repairing what it cut afterwards.
  // See `anchor-prompt-scope.mjs`: the requirement mapper anchored the whole memorial
  // prompt on one view, pruning cut 16 views to 2, and the two it kept referenced one
  // it had removed -- `CONTRACT_LAYER_INVALID`, a stack trace, no app at all.
  const { anchorPromptScope } = await import('./anchor-prompt-scope.mjs');
  const { selection: steered, anchored } = await anchorPromptScope({
    selection,
    prompt: await readFile(promptFile, 'utf8'),
    promptEntities: (brief.domain?.entities ?? [])
      .filter(entity => entity.provenance === 'prompt')
      .map(entity => entity.name),
    packId,
  });
  // `--pack-scope`: scaffold the pack at its own declared scope, with no request to
  // measure it against.
  //
  // Everything downstream of here is built around a user asking for something and the
  // pack answering: preflight splits the prompt into leaf requirements and blocks on
  // any the contract cannot answer, and prompt-scope pruning keeps only what the
  // request anchored. Both are right for a delivery. Neither has anything to check when
  // the pack *is* the specification — scaffolding all 400 of them to exercise the
  // renderer, or to audit a pack itself. Measured while building that run: four
  // different ways of expressing "this pack, as it stands" were refused, one of them
  // silently dropping the home page of a ToC pack because no request had anchored it.
  //
  // Written onto the selection rather than threaded as an argument because both
  // consumers already read it: preflight is a separate process handed `selectionPath`,
  // and `createViteApp` receives `...steered`.
  if (flag?.('pack-scope')) steered.packScope = true;
  await writeFile(selectionPath, `${JSON.stringify(steered, null, 2)}\n`);

  // The language the product speaks, which the pack does not.
  //
  // `bootstrap-selection` writes `localization: { locale, messages: {} }` and nothing
  // fills it, so a Portuguese request against a Chinese pack reached `createViteApp`
  // and died on the upstream gate's own words -- `LOCALIZATION_COVERAGE_MISSING: ... 65
  // have none`, a list truncated at twelve, no file to write and no command to run.
  // Reproduced here on a Brazilian memorial prompt: the scaffold exits 1 and forge says
  // nothing about what to do next, which is the shape a run works around rather than
  // through.
  //
  // The half of it that ships anyway is worse than the blocker. A run that satisfies
  // the gate by copying the source string into the value passes it -- the check reads
  // "non-empty", not "different" -- and the product comes out with translated views and
  // navigation over field labels still in Chinese. That is the delivered memorial
  // back-office whose list pages read `逝者姓名 | 主照片 | 出生日期` above Portuguese
  // records, with an `ACTIONS` column in English because that word is on the chrome
  // list and `Ações` is not.
  //
  // So: the strings are collected from the pack's own definition, written to a file the
  // run fills in, and read back on the next scaffold. The upstream gate stays the
  // authority -- this only ensures the run reaches it with an answer.
  const translations = await localizationGap(root, steered, {
    packDir: brief.domain.localPackDir ?? path.join(packs, packId),
    scripts,
  });
  if (translations?.blocked) return withRestart(translations.blocked);
  if (translations?.messages) {
    steered.localization = { ...steered.localization, messages: translations.messages };
    await writeFile(selectionPath, `${JSON.stringify(steered, null, 2)}\n`);
  }

  const appRoot = path.join(root, 'generated-app');
  const workflow = await workflowCli();
  // Preflight exits non-zero when it blocks, and its JSON verdict is on stdout
  // either way. Letting execFile's rejection through turned a reported blocker --
  // "Persistent apps require at least one accepted requirement" -- into a stack
  // trace with the diagnosis thrown away.
  const preflight = parseCommandJson(
    await run(process.execPath, [workflow, 'preflight', selectionPath, appRoot], {
      cwd: root,
      maxBuffer: 32 * 1024 * 1024,
    }).then(result => result.stdout, error => error?.stdout ?? ''),
  );
  const allBlockers = (preflight.blockers ?? []).map(blocker => ({
    code: blocker.code,
    example: blocker.example,
  }));
  // Under `--pack-scope`, a requirement gap is a fact about the pack, not a reason to
  // stop. It says the pack declares a surface no action performs — worth knowing, and
  // exactly what a corpus run exists to find. Blocking on it here would end the run at
  // the first imperfect pack and leave the other 399 unmeasured: in a delivery a
  // blocker protects the product, in a regression sweep it interrupts the sample.
  //
  // Reported under its own key, never merged into the render findings. A pack's own
  // defect and the renderer's are different repairs, and a run that sees them in one
  // list will reach for the renderer — this repo has already spent a round doing that
  // with an empty page whose two causes (a render rule, and three views pruned away
  // before rendering) looked like one.
  const packScope = Boolean(steered.packScope);
  const packDefects = packScope
    ? allBlockers.filter(blocker => String(blocker.code).startsWith('REQUIREMENT_'))
    : [];
  const blockers = packScope
    ? allBlockers.filter(blocker => !String(blocker.code).startsWith('REQUIREMENT_'))
    : allBlockers;
  if (packScope && blockers.length === 0 && !['ready', 'ready-with-warnings'].includes(preflight.status)) {
    // Requirement gaps were the only thing preflight objected to, so the scaffold goes
    // ahead. `packDefects` is carried onto the result below.
    preflight.status = 'ready-with-warnings';
  }
  if (!['ready', 'ready-with-warnings'].includes(preflight.status)) {
    // Every blocker being a requirement gap means the pack has no view for what the
    // request asked for -- the same situation as a prompt that matched no pack, with
    // the same answer. Reporting the gap without the recovery is what leaves a run
    // with nowhere to go but another pipeline.
    const onlyRequirementGaps = blockers.length > 0
      && blockers.every(blocker => String(blocker.code).startsWith('REQUIREMENT_'));
    const named = onlyRequirementGaps ? requirementGapRecovery(root, steered, blockers) : null;
    const interrupted = blockers.some(blocker => blocker.code === 'RUN_IN_PROGRESS')
      ? await interruptedRunRecovery(root, appRoot)
      : null;
    const { packAuthoringHandoff } = await import('./doctor.mjs');
    return withRestart({
      status: 'blocked',
      stage: 'preflight',
      packId,
      blockers,
      reportPath: preflight.reportPath ?? null,
      ...(interrupted ? { recovery: interrupted } : {}),
      ...(onlyRequirementGaps
        ? {
          reason: `The pack ${packId} has no surface for capabilities this request names, `
            + 'so the product it would scaffold is not the one that was asked for.',
          // Naming the requirement beats re-authoring the pack. The handoff is still
          // the answer when the blocker names a requirement this selection does not
          // carry, which is the shape a genuinely unmatched prompt arrives in.
          recovery: named ?? await packAuthoringHandoff(root, {
            audience: selection.requirementAudience ?? 'tob',
          }),
        }
        : {}),
    });
  }

  // Imported rather than shelled out to: the CLI entry hardcodes the shared
  // templates directory, and the whole point of owning the template is not building
  // from that one. The exported function takes the root as an option.
  const { createViteApp, scaffoldPlanningHandoff } = await import(
    path.join(scripts, 'create-vite-app.mjs')
  );
  // The catalog is still passed, and the surface it compiles is still thrown away.
  // Withholding it looks like the obvious saving and is not survivable:
  // `resolveCatalogClosure` throws `Unknown business component: <name>` for every
  // component the compiler selected, so an empty catalog fails the scaffold outright
  // rather than producing a smaller one. The compiled surface is deleted a few lines
  // below instead -- cheaper than the alternative of forking the compiler.
  const businessComponentsRoot = (await assetPaths()).businessComponents;
  const built = await createViteApp({
    // `steered`, not `selection`: the anchors are only useful to the pruning that runs
    // inside here, and writing them to disk while passing the unsteered copy in was a
    // fix that changed a file nobody read.
    ...steered,
    configPath: selectionPath,
    projectName: derivedProjectName(selection) ?? selection.projectName ?? path.basename(appRoot),
    outputRoot: appRoot,
    templatesRoot: forgeTemplatesRoot(),
    industryPacksRoot: selection.industryPackRoot
      ? path.resolve(selection.industryPackRoot)
      : packs,
    businessComponentsRoot,
    catalog: JSON.parse(
      await readFile(path.join(businessComponentsRoot, 'registry/catalog.json'), 'utf8'),
    ),
  });
  const handoff = scaffoldPlanningHandoff(built.outputRoot);

  // The same record again, now that the provider is on disk rather than only decided.
  // The target written above carries no `contractDigest` -- the domain plan that
  // produces it is compiled inside `createViteApp` -- and nothing had installed
  // anything yet. Both halves are read back from the artifact rather than recomputed,
  // so a record claiming `mysql` is a record `installDatabaseProvider` actually wrote a
  // `mysql` manifest for. Nothing here can fail the scaffold: a run whose provider
  // files are unreadable is a run with a bigger problem than an unwritten note.
  const databaseRecord = await writeDatabaseTargetRecord(root, {
    prompt: requestPrompt,
    flags: databaseFlags,
    target: await readJson(path.join(built.outputRoot, '.manus/database-target.json')),
    installed: await readJson(path.join(built.outputRoot, '.manus/provider-manifest.json')),
  }).catch(() => null);

  // Before the shell is opened, because a restored View has to be in the contract the
  // shell reads: it then gets its stub, its route and its navigation entry for free,
  // where `forge extend` after the fact can only report routes for the author to add.
  //
  // Prompt-scope pruning anchors on a requirement→view mapper that scores by substring
  // overlap, and it misses. Measured: a prompt naming 老人档案、护理计划、健康记录、
  // 家属探视预约 produced one anchor, and three of those four entities shipped with no
  // page while the pack's pages for them sat in `prunedViewIds`. Forge holds the half
  // the mapper is guessing at -- `resolveDomain` marks each entity `prompt` or
  // `pack-supplement` from the prompt's own words -- so it gives those pages back.
  const { restorePromptScope } = await import('./restore-prompt-scope.mjs');
  const { recompileFromContract } = await import('./extend-contract.mjs');
  const promptScope = await restorePromptScope(appRoot, {
    promptEntities: (brief.domain?.entities ?? [])
      .filter(entity => entity.provenance === 'prompt')
      .map(entity => entity.name),
    recompile: recompileFromContract,
  }).catch(error => ({ failed: String(error?.message ?? error).slice(0, 300) }));

  // And what those pages let you do. A View's `actions` is the field the brief prints,
  // the projection gate reads and the browser pass builds its expectations from, and
  // 3,392 of the catalogue's 4,951 Views leave it empty -- which every one of those
  // readers takes as "read-only page" rather than "not yet decided". A delivered
  // console shipped 34 such lists over entities whose roles grant full writes. Filled
  // in from those grants here, before the shell is opened, so the stubs, the client
  // contract and the brief are all written from the same answer.
  const { applyViewActionDefaults } = await import('./view-actions.mjs');
  const viewActions = await applyViewActionDefaults(appRoot)
    .catch(error => ({ failed: String(error?.message ?? error).slice(0, 300) }));

  // The compiled surface is replaced with an authorable one here, between the
  // runtime being built and anything reading the client. See `open-shell.mjs` for
  // what was measured about the reach this gives back.
  const shell = await openShell(appRoot);

  // `create-vite-app` prunes template modules nothing imports, which used to leave a
  // scaffold with four of the 53 primitives on disk and every recommended import
  // unresolvable. The open shell's own imports are knowable here, so the primitives
  // they reach for are materialized here rather than being the author's errand.
  const { installComponents } = await import('./install-components.mjs');
  const installed = await installComponents(appRoot);

  // Again, after install, because install and `openShell` disagree about what belongs
  // in the app and install goes second.
  //
  // `materializeBaseUi` prunes template modules nothing imports and then copies its
  // own support closure back from the template -- overwriting the marked copies
  // `openShell` had just written with byte-identical ones, which is what the marking
  // exists to prevent. Measured: a fresh `scaffold` reported
  // `DashboardLayout.tsx imports @/_core/hooks/useAuth, which is not in the app`,
  // while running `openShell` a second time by hand fixed it.
  //
  // Rather than reason about the interleaving of two tools that were not written to
  // each other, forge takes the last word. It is a fixpoint over unresolved imports,
  // so running it twice is running it once.
  const { materializeSupport } = await import('./open-shell.mjs');
  await materializeSupport(appRoot);

  // Does the app contain what this Skill says it does? Asked here, before a page is
  // authored, because the recorded cost of asking later is a model concluding the
  // library is unreachable and hand-rolling every surface -- and because nothing
  // materializes these after scaffold, so absent now is absent forever.
  const { inventoryGate } = await import('./inventory-integrity.mjs');
  const { buildMenu } = await import('./component-menu.mjs');
  const inventory = await inventoryGate(appRoot, { menu: await buildMenu() });

  // The contract as scaffolded is the baseline every later gate compares against.
  // Recorded here because this is the last moment it is provably the compiler's.
  const { recordBaseline } = await import('./contract-integrity.mjs');
  const contractBaseline = await recordBaseline(appRoot);

  // Dependencies, here rather than nowhere.
  //
  // Nothing installed them. `verify`'s typecheck and build gates then failed on a
  // missing toolchain -- after the model had written every page, which is the most
  // expensive moment to discover a missing precondition. The template carries both
  // lockfiles and pnpm is tried first; `installDependencies` says why npm is no longer
  // the arm that needs a flag to survive.
  const dependencies = flag?.('skip-install')
    ? { status: 'skipped' }
    : await installDependencies(appRoot);

  // `installComponents` probes `node_modules` and says what to do about it, and it ran
  // forty lines above this install -- so on every first scaffold it found nothing and
  // reported `dependencies: missing`, `Dependencies are missing, which means scaffold
  // did not finish. Rerun forge scaffold rather than installing them by hand.` In the
  // same payload as `dependencies: {status: installed}`. A run read the two, believed
  // the sentence over the field, and spent twelve minutes on two `npm install` calls
  // that both died at the harness shell limit re-installing what was already on disk --
  // the exact failure the probe was added to prevent, reintroduced by its position.
  // Reconciled here, where the install has actually happened.
  if (dependencies.status === 'installed') {
    installed.dependencies = 'installed';
    installed.next = '`scaffold` just installed the dependencies with '
      + `${dependencies.manager} — do not run \`npm install\`, it is not a step in this flow `
      + 'and takes longer than most harness shell limits. Go straight to '
      + '`forge verify <root> --static`.';
  } else if (dependencies.status === 'failed') {
    installed.dependencies = 'missing';
    installed.next = 'Dependencies did not install: '
      + `${dependencies.fix ?? 'run `pnpm install` in the app root.'} It installs with `
      + 'either manager — `pnpm install --frozen-lockfile`, or `npm ci` from the '
      + '`package-lock.json` the template now ships — so a failure here is the machine or '
      + 'the network rather than the manifest.';
  }

  // The brief is rebuilt here, from the contract the app is compiled from. Before
  // scaffold the only available scope is the pack's, and `promptScopePruning` inside
  // createViteApp may have cut it hard -- 24 views to 2 on a sparse prompt. A brief
  // still describing the pack would send the model to author routes that do not
  // exist, which is a worse failure than either scope being wrong on its own.
  const { buildBrief } = await import('./brief.mjs');
  const { renderBrief } = await import('./render-brief.mjs');
  const { readPrecomputed } = await import('./precompute.mjs');
  const resynced = await buildBrief({
    prompt: await readFile(promptFile, 'utf8'),
    appRoot,
    // The same reason `bootstrap-selection` is handed `--local-pack` 180 lines above,
    // and the same failure when it is not: a pack `forge derive` authored is not in the
    // shipped catalog, so `resolveDomain` re-resolves the prompt against the 416 and
    // returns a different industry. `appRoot` then overrides the entities, the views
    // and the navigation from the compiled contract -- and nothing else. The roles, the
    // industry knowledge, the visual direction and the `pack:` line all stayed from the
    // pack nobody chose. A recorded run read a brief describing its own 11 entities
    // under `pack: tob/operations-backoffice`, with five roles over thirteen entities
    // the app does not have and a page of B2B ordering knowledge -- 2.6k tokens of it,
    // in the file the skill says to read once, whole.
    ...(brief.domain.localPackDir
      ? { localPack: { audience: brief.domain.audience, dir: brief.domain.localPackDir } }
      : {}),
  });
  const invariant = await readPrecomputed('component-menu.md');
  const briefText = withReadingIndex(renderBrief(resynced, invariant));
  await writeFile(path.join(root, 'forge/brief.md'), briefText);
  await writeFile(path.join(root, 'forge/brief.json'), JSON.stringify(resynced));

  // The coverage question, re-asked against the contract the app is compiled from.
  //
  // `brief` already asked it against the resolved pack, and that answer ships in the
  // brief. This one is the scope the brief could not see: `promptScopePruning` inside
  // `createViteApp` can cut a pack from 24 views to 2, and a noun the pack covered can
  // stop being covered by the product. It ran as `forge reconcile` for one revision,
  // where before scaffold it had no contract to read and re-printed the brief's own
  // answer from the brief's own input. Here it has something new to say, and costs a
  // vocabulary scan of a file already in memory.
  const { COVERAGE_QUESTION, coverageReport } = await import('./reconcile.mjs');
  const shippedCoverage = await coverageReport(
    await readFile(promptFile, 'utf8'),
    { entities: resynced.domain.entities, views: resynced.domain.shippedViews ?? [] },
  );

  const shipped = resynced.domain;

  // `openShell` drops the pack's capability showcases on the way through; this is what
  // it removed, reported once so the run can see what the pack offered and lost.
  const dropped = shell?.droppedShowcases ?? [];

  // The one thing the brief cannot carry: what a finished product in this industry
  // looks like. Reported here rather than in `brief` because this is the last stage
  // before the author starts writing pages, which is the only moment it is useful.
  const unprofiled = await (await import('./data-parity.mjs')).unprofiledDataFiles(root);
  // The shell was written a few lines ago, as `<header><ViewNav /><RoleSwitcher /></header>`
  // with no className, which renders as a top bar for every pack alike. Half the
  // catalogue wants that and half does not, and the pack said which — in a row that
  // until now was printed once in `## Visual direction` and checked by nothing.
  const topology = await (await import('./shell-topology.mjs')).navigationTopology(packId);
  // The pack's own visualSystem, read directly rather than carried through `brief` —
  // `knowledge-brief.mjs` deliberately excludes all of `visualSystem.*` from the brief's
  // prose (a compiled token repeated as text reads as license to hardcode the literal
  // value instead of the CSS variable), so this is the only surface `shell`/`fillTarget`/
  // `composition` reach a run through at all.
  const visualCharacter = await readFile(
    path.join(brief.domain.localPackDir ?? path.join(packs, packId), 'visual-recommendation.json'),
    'utf8',
  ).then(text => JSON.parse(text).visualSystem ?? null, () => null);
  return {
    status: 'ok',
    packId,
    contractPath: path.join(appRoot, 'industry/final-app-definition.json'),
    counts: {
      entities: shipped.entities.length,
      renderedEntities: shipped.entities.filter(entity => entity.rendered).length,
      views: shipped.shippedViews?.length ?? 0,
      navigation: shipped.navigation?.length ?? 0,
    },
    installed,
    dependencies,
    contractBaseline,
    // Only when the request moved it. A run that got the default database should not
    // read a paragraph about the database -- and a run that asked for MySQL and got it
    // should never have to open a file to find that out.
    ...(databaseRecord && databaseRecord.provider !== 'local-sqlite'
      ? {
        database: {
          provider: databaseRecord.provider,
          source: databaseRecord.source,
          evidence: databaseRecord.evidence,
          environment: databaseRecord.environment,
          recordPath: path.join(root, 'database-target.json'),
          why: 'The request named this database, so the product was scaffolded onto it '
            + 'rather than onto the local SQLite default. The choice is fixed at scaffold '
            + '— changing it later is DATABASE_TARGET_CONFLICT.',
        },
      }
      : {}),
    // Present whenever `--pack-scope` ran, including at zero. An absent key and an empty
    // one read the same in a report and mean opposite things — "this pack was clean" and
    // "nobody looked" — and a corpus sweep is exactly where that distinction decides
    // whether a number means anything.
    ...(packScope
      ? {
        packDefects: {
          count: packDefects.length,
          packId,
          detail: packDefects,
          why: 'Requirement gaps found while scaffolding this pack at its own scope: the '
            + 'pack declares a surface no action or workflow performs. Reported rather '
            + 'than blocked because there was no request for the pack to be narrower '
            + 'than — and because stopping here would leave the rest of the corpus '
            + 'unmeasured. These are defects in the pack, not in the renderer; repairing '
            + 'the renderer to accommodate one is the wrong direction.',
        },
      }
      : {}),
    ...(restarted ? { restarted } : {}),
    // One directory read, reported only when it finds something. A run handed a
    // spreadsheet that goes straight to `fixtures` leaves no trace anywhere else -- the
    // parity gate compares a profile against a seed and there is no profile to compare.
    ...(unprofiled.length > 0
      ? {
        ATTACHMENT_NOT_PROFILED: `${unprofiled.length} data file(s) sit under this root `
          + `and none has been profiled: ${unprofiled.map(file => file.path).join(', ')}.`,
        whyItMatters: 'Whatever a user attached is what the product is supposed to hold. '
          + '`forge data <root> <file>` profiles it and `--apply` imports every row '
          + 'straight from disk — the rows never enter a prompt, so importing eight '
          + 'thousand costs exactly what importing three does. Authoring records by hand '
          + 'instead ships the three sample rows the profile prints for reading.',
        ifUnrelated: 'If the file is not this product\'s data, ignore this. Nothing is '
          + 'blocked by it here; `forge verify`\'s data gate only fails on a profile whose '
          + 'rows did not reach the seed.',
      }
      : {}),
    briefResynced: {
      path: path.join(root, 'forge/brief.md'),
      tokens: Math.ceil(Buffer.byteLength(briefText) / 4),
      // The invariant half comes off disk byte-for-byte, so a second run in the same
      // session pays only the remainder.
      cacheablePrefixTokens: invariant ? Math.ceil(Buffer.byteLength(invariant) / 4) : 0,
      note: 'Written here, not by `brief` — this is the only brief, and it describes the '
        + 'contract the app actually shipped. Read it once, whole.',
    },
    // Only when it has something to say: an empty candidate list is the common case
    // and printing "nothing to review" every run is how a block stops being read.
    ...(shippedCoverage.candidates.length > 0
      ? {
        uncoveredByContract: {
          ...shippedCoverage,
          question: COVERAGE_QUESTION,
          decide: 'Real ones: `forge extend <root> --stdin` with their fields, relations '
            + 'and state machine — records are stored entity-generically, so nothing '
            + 'migrates. Nothing real here: proceed.',
        },
      }
      : {}),
    // Only when it did something. A run where pruning kept every prompt-named entity
    // -- the common case on a detailed prompt -- should not read a line about it.
    // Steered before pruning where it could be, restored after where it could not.
    // Only when something was dropped. A run whose pack ships no capability showcase
    // -- 202 of the 416 -- should not read a line about them.
    ...(dropped.length > 0
      ? {
        droppedShowcases: {
          views: dropped,
          why: 'The pack\'s `--enterprise--` capability showcases: read-only pages over an '
            + 'entity chosen by convenience, which the pack itself gives no way to reach. '
            + 'Across the 416 shipped packs none is navigated and none declares an action, '
            + 'and pruning\'s own doc lists them among the extras it exists to remove.',
          instead: 'They are not authored, not routed and not counted. If the request '
            + 'genuinely needs one of these surfaces, `forge extend <root> --stdin` adds it '
            + 'over the right entity with the right actions — which is a different page than '
            + 'the showcase was.',
        },
      }
      : {}),
    // There is no comp to open and no direction to choose: `forge design` is gone, and no
    // reference image ships with any pack. What is compiled and already binding is the
    // pack's own `visualSystem` — five colour tokens and three type roles, live in
    // `client/src/business-theme.css` before this page is written. Everything else about
    // how a page looks is the author's own judgment, not a picture's — with one exception,
    // `fillTarget` below, which is checked rather than merely suggested.
    //
    // What this leaves genuinely unenforced is cross-page consistency: nothing hands every
    // page the same composition to hold to, so holding one is the author's own job, page to
    // page, not a floor a gate checks before page one. The browser pass measures it
    // afterwards, on four decisions — the face and size a page title takes, the frame
    // around a record, the shape of a command — and fails the product where a page
    // disagrees with the majority of the others (`forge explain "house style"`). It also
    // measures the View this product opens on against `fillTarget` and fails the product
    // if it lands under 60% of it (`forge explain "design carries to every page"`) — a
    // product can satisfy the first check by being consistent and still fail this one by
    // being consistently thin, which is exactly the gap a uniformly-generous-margin page
    // used to fall through.
    design: {
      note: 'No comp, no chosen direction, no `forge design` step in this build. Pick a '
        + 'typeface pairing, a density, a frame treatment and a command shape once, early, '
        + 'and reuse them literally — the same classes or the same shared components — '
        + 'across every page rather than re-deciding per View. Colour and font tokens are '
        + 'already compiled; nothing else is, except the primary View\'s fill, which the '
        + 'browser pass checks against `fillTarget` below. A reading-width container (a '
        + '`.container`, a `max-width` wrapper) belongs around text -- wrapping a hero or a '
        + 'full-bleed banner in the same one leaves canvas-coloured dead space beside the '
        + 'photo on a wide viewport, exactly what `fillTarget` is measuring against. A '
        + 'section the pack\'s own composition or imagery guidance calls full-bleed spans its '
        + 'own row\'s full available width -- `width: calc(100% - 40px)` centred, or plain '
        + '`100%`, not a fixed reading-width cap like `min(1180px, calc(100% - 40px))`; only '
        + 'the text sitting on top of it, if any, keeps a narrower measure.',
      ...(visualCharacter
        ? {
          // `visualTone` used to print here alongside these two -- also "informative, not
          // binding" -- until a real pack showed why that hedge was not enough: its
          // `colorTokens.canvas` compiled to a light warm beige (binding, live in
          // `business-theme.css` before this page exists) while its `visualTone` described
          // "a near-black, instrument-panel canvas" -- both reaching the same author, one
          // of them simply wrong about what the product already looked like. `shell` and
          // `composition` describe layout and structure, which a `visualSystem` mapped to
          // five colour tokens and three type roles cannot contradict by construction;
          // `visualTone` described colour and mood in prose, the one axis `visualSystem`
          // already decides, so it was the one member of this loose set that could actually
          // disagree with the binding tokens rather than merely add texture to them.
          reference: 'Loose inspiration from this pack\'s own former reference image, kept '
            + 'as description after the image itself was retired — `shell` and `composition` '
            + 'are informative, not binding. `fillTarget` is the one exception: the browser '
            + 'pass measures the View this product opens on against it and fails the product '
            + 'under 60% of it, so this is a floor, not a suggestion.',
          ...(visualCharacter.shell ? { shell: visualCharacter.shell } : {}),
          ...(typeof visualCharacter.fillTarget === 'number'
            ? { fillTarget: visualCharacter.fillTarget } : {}),
          ...(visualCharacter.composition ? { composition: visualCharacter.composition } : {}),
        }
        : {}),
    },
    // Only when the run left some: a translation map with none is the normal shape and
    // does not need a line. Named rather than counted, because the fix is per string and
    // the reader has to see which ones look wrong to them.
    ...(translations?.copiedThrough?.length > 0
      ? {
        localizationCopiedThrough: {
          strings: translations.copiedThrough.slice(0, 20),
          count: translations.copiedThrough.length,
          why: `forge/localization.json maps these to themselves, so they reach the pages `
            + 'in the pack\'s language. That is correct for a proper noun or a unit and is '
            + 'a defect for a label — a product whose headers are Chinese over Portuguese '
            + 'records has been delivered this way.',
          fix: 'The contract is already compiled from them, and nothing re-reads the '
            + 'file. If any of these is a label rather than a proper noun, translate it in '
            + '`forge/localization.json` and scaffold a fresh root — before pages are '
            + 'written is the cheap moment; after them it is every page that shows the '
            + 'field.',
        },
      }
      : {}),
    ...(topology?.asksForSidebar
      ? {
        shellTopology: {
          pack: topology.navigation,
          shipped: 'client/src/App.tsx renders `<header><ViewNav /><RoleSwitcher /></header>` '
            + 'with no className on either, which is a horizontal bar because an unstyled nav '
            + 'of anchors is one — not because anything chose it.',
          decide: 'Give ViewNav a column layout in an `<aside>` beside `<Router />` if the pack '
            + 'is right about this product, or keep the bar deliberately. `forge verify` warns '
            + 'when the pack asked for a sidebar and the shell carries no sidebar shape at all.',
        },
      }
      : {}),
    // The mirror of the block above, and the one that matters before `forge design` runs:
    // three of the four directions declare `rail` by construction, a property of the
    // direction's id rather than of this pack, and win that label whenever the rendered
    // comp does not read back as a confident `topBar`. A pack that already said "top
    // navigation" is not asking to be overruled by whichever direction gets picked.
    ...(topology?.asksForTopBar
      ? {
        shellTopology: {
          pack: topology.navigation,
          shipped: 'client/src/App.tsx renders `<header><ViewNav /><RoleSwitcher /></header>` '
            + 'with no className on either, which already matches the pack.',
          decide: 'Keep it a top bar unless this product\'s own destinations argue otherwise — '
            + 'and if `forge design` hands back a direction declaring a persistent rail, that '
            + 'is the direction archetype\'s default, not a fact about this pack. `forge verify` '
            + 'warns when the pack asked for a top bar and the shell reads as a persistent '
            + 'sidebar instead.',
        },
      }
      : {}),
    ...(anchored ? { promptScopeAnchored: anchored } : {}),
    ...(promptScope ? { promptScopeRestored: promptScope } : {}),
    ...(viewActions ? { viewActionsDefaulted: viewActions } : {}),
    template: TEMPLATE,
    templateForced: switched ? { from, to: TEMPLATE } : null,
    inventory,
    appRoot,
    shell,
    // Forge's own next step, not the upstream handoff.
    //
    // This used to return `handoff` verbatim, including
    // `afterAuthoringCommand: node .../manus-app-workflow.mjs plan-ui`. A run
    // followed it into the compiler-led pipeline, reached `next-batch`, and died on
    // `PAGE_FAMILY_PLAN_INVALID: large apps require 6-10 page families` -- a gate
    // belonging to a flow this one does not use. Emitting another pipeline's
    // commands is how a run ends up in another pipeline.
    nextStep: {
      why: handoff.status === 'planning-required'
        ? "The pack declares each entity's states; the records that fill them are a "
          + "business judgement, and deterministic filling has shipped values outside "
          + "a field's own option set."
        : 'Fixtures, then author the product.',
      run: `forge fixtures ${root}`,
    },
  };
}

// The contract's strings, the ones the run has translated, and the difference.
//
// Collected from the pack's `app-definition.json` rather than from the compiled
// contract, because the compiled one does not exist until the scaffold this blocks. The
// two disagree only where `forge extend` has added a surface, and the upstream gate
// inside `createViteApp` reads the compiled contract and stays the authority on the
// remainder.
//
// `inferContractLocale` short-circuits when the pack already speaks the target language,
// which is the common case: a Chinese request against a Chinese pack pays nothing here.
export async function localizationGap(root, selection, { packDir, scripts }) {
  const target = selection?.localization?.locale ?? selection?.generationLocale?.locale ?? null;
  if (!target) return null;
  const definition = await readFile(path.join(packDir, 'app-definition.json'), 'utf8')
    .then(text => JSON.parse(text))
    .catch(() => null);
  if (!definition) return null;
  const { collectLocalizableContractStrings, inferContractLocale, copiedThroughOffLocale } = await import(
    path.join(scripts, 'generation-locale.mjs')
  );
  const source = inferContractLocale(definition);
  // 比语言，不比地区。
  //
  // 这道门的理由是「A half-translated page is a defect」—— 说的是**语言**。而地区只决定
  // 钱、日期和时区：`zh-CN` 和 `zh-BR` 是同一种中文，一个在中国一个在巴西市场，
  // 页面上一个字都不用改。
  //
  // 比完整标签的代价是**阻断 scaffold**并要求一次不存在的翻译：一份中文写的、讲巴西 POS
  // 的需求解析成 language=zh + market=BR，这里就报「The pack is written in zh-CN and this
  // product speaks zh-BR … 67 have no translation」，让作者把 67 条中文翻译成「zh-BR」。
  // `pt-BR` 与 `pt-PT`、`en-US` 与 `en-GB` 是同一个形状：地区拼写差异不该换来 67 条翻译。
  //
  // 跨语言仍然照拦：`zh-CN` 对 `ar-SA` 的语言子标签不同，这道门原样生效。
  const languageOf = tag => String(tag ?? '').split('-')[0].toLowerCase();
  if (source === target || (source && target && languageOf(source) === languageOf(target))) return null;

  const file = path.join(root, 'forge/localization.json');
  const supplied = await readFile(file, 'utf8').then(text => JSON.parse(text)).catch(() => null);
  const messages = supplied?.messages && typeof supplied.messages === 'object' ? supplied.messages : {};
  const required = collectLocalizableContractStrings(definition);
  const missing = required.filter(text => typeof messages[text] !== 'string' || !messages[text].trim());
  // Every copied-through entry, informational: a proper noun, an identifier or a unit is
  // the same word in both languages, and most of what lands here is exactly that.
  const copiedThrough = required.filter(text => messages[text] === text);
  // The subset of it that is not: prose, in a script that is not this product's own.
  // `支付管理` mapped to itself in an ar-SA product is not a proper noun surviving
  // translation, it is the pack's own Chinese still sitting in a file that claims to be
  // done -- the same shape a run that pasted every source back as its own translation
  // leaves behind, and until this existed it shipped a half-Chinese product past a gate
  // that reads only for non-empty.
  const copiedThroughOff = copiedThroughOffLocale(required, messages, target);

  if (missing.length === 0 && copiedThroughOff.length === 0) {
    return { messages, ...(copiedThrough.length > 0 ? { copiedThrough } : {}) };
  }

  await writeFile(file, `${JSON.stringify({
    locale: target,
    messages: Object.fromEntries(required.map(text => [
      text,
      copiedThroughOff.includes(text) ? '' : (typeof messages[text] === 'string' ? messages[text] : ''),
    ])),
  }, null, 2)}\n`);
  return {
    blocked: {
      status: 'blocked',
      stage: 'localization',
      packId: selection?.industryPack ?? null,
      reason: missing.length > 0
        ? `The pack is written in ${source} and this product speaks ${target}. The `
          + `contract carries ${required.length} visible strings — entity and field labels, `
          + 'View titles, navigation, state and role names — and the scaffold compiles them '
          + `into \`@/contract\`, the pages and the database. ${missing.length} have no `
          + 'translation.'
        : `${copiedThroughOff.length} of ${required.length} strings map to themselves rather `
          + `than to a ${target} translation, and read as prose in ${source} rather than as `
          + 'a proper noun or a unit that is the same word in both languages. The file reads '
          + `as complete because every key has a value; ${copiedThroughOff.slice(0, 8).join(' | ')}`
          + `${copiedThroughOff.length > 8 ? ` (+${copiedThroughOff.length - 8} more)` : ''} are `
          + 'that value copied back from the key.',
      write: file,
      how: missing.length > 0
        ? 'Every key is a source string and every value is its translation in the '
          + 'product\'s language. The file is written with the empty ones already in it; '
          + 'fill them and run `forge scaffold` again.'
        : 'The listed keys are blanked back to empty in the file — the same shape a '
          + 'string that was never filled takes, because a value equal to its key is not '
          + 'a translation. Fill them for real and run `forge scaffold` again.',
      doNotCopyThrough: 'A value equal to its key satisfies nothing. The check upstream '
        + 'reads non-empty, so copying the Chinese through passes it and ships a product '
        + 'whose pages are Portuguese and whose column headers are not — which is a '
        + 'delivered defect, not a partial win. Leave a string unchanged only when the '
        + 'two languages genuinely agree on it.',
      then: `forge scaffold ${root}`,
    },
  };
}

// pnpm first, then npm from the lockfile beside it. Reported rather than thrown: an
// offline machine should get a scaffolded app and a named reason, not a failed scaffold.
//
// The npm arm needed `--legacy-peer-deps` to survive at all until the template grew an
// `overrides` block and a `package-lock.json` generated from the pnpm one
// (`scripts/npm-lockfile.mjs`). Both were added for the reviewer rather than for this
// loop -- an acceptance review of a delivered console led with 「先修正依赖锁定使标准 npm
// ci 可用」 -- and this is that fix arriving here too: `npm ci` installs the versions pnpm
// resolved, which is the tree every gate in this repo has run against. `npm install` stays
// behind it for the case where the lockfile and the manifest have drifted, which `ci`
// refuses by design and an install still gets an app out of.
async function installDependencies(appRoot) {
  for (const [manager, argv] of [
    ['pnpm', ['install', '--prefer-offline']],
    ['npm', ['ci', '--no-audit', '--no-fund']],
    // `--legacy-peer-deps` still, and only here: an app scaffolded before the template
    // grew `overrides` has neither it nor a `package-lock.json`, so both of the arms above
    // decline and this one meets the original ERESOLVE. Dropping the flag would have made
    // every older run root uninstallable to fix a conflict those roots still have.
    ['npm', ['install', '--legacy-peer-deps', '--no-audit', '--no-fund']],
  ]) {
    try {
      await run(manager, argv, { cwd: appRoot, maxBuffer: 64 * 1024 * 1024 });
      return { status: 'installed', manager };
    } catch (error) {
      const detail = String(error?.stderr ?? error?.message ?? error);
      if (/ENOENT|not found/u.test(detail) && manager === 'pnpm') continue;
      // Only the *last* attempt is a failure to report. `npm ci` refusing a drifted
      // lockfile is the whole reason the plain install sits behind it, and returning on
      // any npm failure would have made that fallback unreachable.
      if (manager === 'npm' && argv[0] === 'install') {
        return { status: 'failed', detail: detail.slice(0, 400), fix: 'Run `pnpm install` in the app root.' };
      }
      // pnpm exists but failed for a real reason: try npm before giving up.
    }
  }
  return { status: 'failed', fix: 'Run `pnpm install` in the app root.' };
}

// The collector's findings, without the flow they came from.
//
// Its stdout was handed back verbatim, and it carries a `retryCommand` naming
// `manus-app-workflow.mjs collect-browser-qa` plus an `instruction` reading "execute
// retryCommand exactly" -- an order to run a command this Skill forbids, issued by
// this Skill. Two recorded runs followed it. One hit `PREVIEW_UNSERVICEABLE:
// ECONNREFUSED` because the URL in that command is the preview forge kills in the
// `finally` below, and was told to "rerun complete-release", which forge does not
// have. The other was told its drift lived in `client/src/views/families/*`, a
// directory forge does not produce.
//
// This is the second time a foreign pipeline's next step reached a run through forge:
// the first was `afterAuthoringCommand` in a scaffold result, and it ended on
// `PAGE_FAMILY_PLAN_INVALID`. The findings are forge's to keep; the flow around them
// is not.
//
// `repairBudget` is on the list for the same reason and is the one that reached a run
// most recently: the collector keeps its own round ledger and returns a verdict with a
// nested "stop repeating this repair, resume the aggregate delivery lifecycle"
// instruction -- a lifecycle forge does not have, decided by a ledger forge does not
// write. `forge repair` measures the same thing against forge's own rounds and says so
// in forge's own terms, so the foreign verdict is flow, not a finding.
//
// The visual-review handoff is the third of these, and the most expensive. When the
// browser pass *passes*, the collector does not say so: it returns
// `status: visual-review-required` with `allowedReads` naming `desktop.png` and
// `mobile.png` and `allowedWrites` naming `browser-qa-plan.json`, because the pipeline
// it belongs to composed those pages with a compiler and needs a human-ish judgment that
// they look right. A recorded forge run followed it -- opened both screenshots, then
// hand-edited fifteen lines of a plan file forge does not own or read. In this flow the
// model authored every one of those pages itself minutes earlier; re-reading them as two
// images is a real token cost against a judgment nothing here consumes.
const FOREIGN_KEYS = [
  'retryCommand', 'instruction', 'buildDrift', 'nextCommandExecution',
  'skillBuild', 'generatedBySkillBuild', 'repairBudget',
  'visualReviewPlanPath', 'allowedReads', 'allowedWrites',
  'browserQaIssueCommand', 'browserQaReleaseCommand',
];

// One browser pass, recorded as one round, in the ledger `forge repair` already keeps.
//
// The two stops it feeds -- the same failures twice, or a failure count that has stopped
// falling -- were written against a run that calls `repair` between passes. A run that
// reads `verify`'s own findings and edits from those never touches that file, and the
// measured stall is exactly that shape: seven passes, one `repair`, one round in the
// ledger, no stop ever armed, and the same eight failures re-reported for forty-eight
// minutes while the count of rounds the machinery could see stayed at one.
//
// Returned rather than thrown. The count is a fact about the run and belongs beside the
// findings whether or not it is bad news; only the sentence changes when it is.
async function repairRound(root, findings, { browserMs = null } = {}) {
  const messages = (findings?.problems ?? []).map(String).filter(Boolean);
  if (messages.length === 0) return null;
  const { recordRound, STALL_LIMIT } = await import('./repair.mjs');
  const observedAt = await stat(path.join(root, '.manus/browser-observation.json'))
    .then(info => info.mtimeMs, () => 0);
  const history = await recordRound(root, messages, observedAt, { browserMs }).catch(() => null);
  if (!history) return null;
  return {
    round: history.round,
    // The two facts a run needs to decide whether to keep going, on every round rather
    // than only on the bad ones: where the count has been, and what it has cost.
    failureCurve: history.curve,
    ...(Number.isFinite(browserMs) ? { browserSeconds: Math.round(browserMs / 1000) } : {}),
    ...(history.browserSeconds > 0 ? { browserSecondsSoFar: history.browserSeconds } : {}),
    ...(history.resolved.length > 0 ? { closedSinceLastPass: history.resolved.length } : {}),
    ...(history.appeared.length > 0 ? { openedSinceLastPass: history.appeared.length } : {}),
    ...(history.repeated >= STALL_LIMIT || history.repeatedShape >= STALL_LIMIT
      ? {
        ...(history.repeated >= STALL_LIMIT ? { identicalPasses: history.repeated } : {}),
        ...(history.repeatedShape > history.repeated
          ? { passesReportingTheSameFailures: history.repeatedShape }
          : {}),
        stop: `these ${messages.length} failure(s) are the same claims the previous `
          + `${Math.max(history.repeated, history.repeatedShape) - 1} pass(es) made`
          + (history.repeated < history.repeatedShape
            ? ', under different bytes — a line number moved, a call log differed, a QA '
              + 'sentinel was renumbered — which is not one of them being fixed'
            : '')
          + '. The edits since then changed nothing this pass can see, and a further pass '
          + 'will report them again: it costs a browser run to re-read what is already on '
          + 'this page. `forge repair <root>` groups these by the file that has to change '
          + 'and opens no browser; `forge explain "<the failure verbatim>"` says what the '
          + 'check looked for. Findings that carry `@ path:line:col` already name the line.',
      }
      : {}),
  };
}

export function browserFindings(stdout, { observation = null } = {}) {
  const text = String(stdout ?? '').trim();
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    // Not JSON: the collector died before writing a receipt, and the raw text is the
    // only diagnosis there is. Named as raw so a reader knows it was not filtered.
    return { raw: text.slice(0, 8000) };
  }
  const kept = Object.fromEntries(
    Object.entries(parsed).filter(([key]) => !FOREIGN_KEYS.includes(key)),
  );
  // The collector skips mobile on a round whose desktop failed, and says so rather than
  // leaving the run to notice that half the pass is missing. A round that reports this
  // is a round with desktop findings to fix; mobile is collected by the rerun, so the
  // note is a fact about coverage, not another thing to act on.
  // Read from the observation, not from the collector's stdout summary: the summary
  // carries findings, and which viewports produced them is a property of the run.
  const mobilePending = observation?.mobile?.scopeStatus === 'pending-desktop-pass'
    || parsed?.mobile?.scopeStatus === 'pending-desktop-pass';
  // What this pass actually cost, and why.
  //
  // `collection` has been written into the observation since incremental collection was
  // added and read by nothing, so a loop paying a full pass every round had no way to
  // know it -- and one did, for 23 rounds, because a shifting preview port invalidated
  // the ledger every time. The reason is one word and it is the difference between a
  // stage that is slow and a stage that is broken.
  const collection = observation?.collection?.mode === 'affected-only'
    ? `affected-only — ${observation.collection.scopeViewIds?.length ?? 0} view(s) reran, `
      + `${observation.collection.reusedViewIds?.length ?? 0} reused from the last pass`
    : observation?.collection?.mode === 'full'
      ? `full — every view recollected (${observation.collection.reason ?? 'no reason recorded'})`
      : null;
  const screenshots = [...new Set((observation?.provenance?.artifacts ?? [])
    .filter(artifact => artifact?.kind === 'viewport-screenshot' && typeof artifact.path === 'string')
    .map(artifact => artifact.path))];
  return {
    ...kept,
    ...(collection ? { collection } : {}),
    ...(mobilePending
      ? {
        viewports: 'desktop only — mobile is collected on the round desktop comes back clean, '
          + 'so a `passed` verdict always covers both. Fix the desktop findings and rerun.',
      }
      : {}),
    // The pictures this pass just took, named — the one part of the visual-review handoff
    // worth keeping.
    //
    // `allowedReads` is stripped above with the rest of the foreign keys, and it was the
    // only thing that ever mentioned `desktop.png` and `mobile.png`. The strip is right
    // about the handoff — it also asks for a plan file this flow does not own to be
    // hand-edited — and wrong about the two paths: every collection captures both
    // viewports and writes them beside the observation, and a run with no way to know
    // that has one way left to see its own product.
    //
    // Measured on an 89-minute run: 26 Playwright MCP calls between minute 50 and minute
    // 61 — open, navigate, resize to 1440, screenshot, resize to 390, screenshot — plus
    // six clicks re-walking the create and update entries this pass asserts by contract.
    // 11.5 minutes, 93 turns and 121KB of context to produce two images this stage had
    // already produced and one verdict it had already computed.
    ...(screenshots.length > 0
      ? {
        screenshots: {
          files: screenshots,
          why: 'Captured by this pass, both viewports, every run. Open them with an image '
            + 'viewer when you want to see the product — that is what they are for, and it '
            + 'costs no browser and no round trip.',
          notInsteadOfThis: 'They are pictures, not a verdict. What the page does — a '
            + 'command that produced no result, a create form that is not an overlay, a '
            + 'field the list did not render — is the block above, computed against the '
            + 'contract. Driving a browser by hand to re-check those re-derives, without '
            + 'assertions, what this already decided.',
        },
      }
      : {}),
    // A functional pass is a pass. `visual-review-required` is the upstream flow's next
    // stage, not a finding about the app, and reporting it verbatim leaves a run that
    // has nothing left to fix reading a status that says it is not done.
    ...(parsed.status === 'visual-review-required' && parsed.observationStatus === 'passed'
      ? { status: 'passed', visualReview: 'not requested: the pages are this run\'s own work' }
      : {}),
    // Forge's own next step, in place of the one that was stripped. `repair` reads the
    // observation this run just wrote and groups it by the file that has to change --
    // unless there is no observation to read.
    //
    // A collector that threw wrote `BROWSER_QA_COLLECTOR_FAILED: <first line of the
    // error>` and nothing else: no route, no check, no file. Pointing that at `repair`
    // sends a run to a command whose whole input is findings, and a recorded run
    // followed it, got nothing, reran `verify`, got the same five-second screenshot
    // timeout, and spent the next twenty minutes reading the collector's source.
    next: collectorFailed(parsed)
      ? 'forge verify <root> again — this is the collector failing, not a finding about '
        + 'the product: it died before it could report one, so `repair` has nothing to '
        + 'read. Twice the same way means the page cannot be photographed inside the '
        + 'budget — a remote image or font host the QA browser cannot reach is the usual '
        + 'cause, and serving that asset from the app fixes it.'
      : (parsed.problems ?? []).length > 0
        ? 'forge repair <root> — the findings above, grouped by the file that has to change'
        : 'no browser findings',
  };
}

// Standing advice, said once per app instead of once per round.
//
// A browser round carries three blocks of prose that explain the machinery rather than
// the product: `problemRepairs` (the DOM contract behind each audit code), the
// `screenshots` note, and the mobile-deferral `viewports` note. Together they are
// 2-3KB, they are byte-identical every round, and a measured repair loop read them 36
// times across two apps -- roughly 90KB of context spent re-reading paragraphs whose
// content had not changed since the first one.
//
// Keyed, not counted: a code appearing for the first time on round nine is still
// explained in full. Only the repetition is dropped, and `screenshots.files` -- the
// paths, which are the actionable half -- always stays.
export const ADVICE_LEDGER = '.manus/forge-advice-said.json';

export function omitRepeatedAdvice(findings, said = []) {
  if (!findings || typeof findings !== 'object') return { findings, said: [...said] };
  const heard = new Set(said);
  const keys = new Set(said);
  const first = key => {
    keys.add(key);
    return !heard.has(key);
  };
  const trimmed = { ...findings };
  if (Array.isArray(findings.problemRepairs)) {
    const fresh = findings.problemRepairs.filter(entry => first(`repair:${entry?.code ?? '?'}`));
    if (fresh.length > 0) trimmed.problemRepairs = fresh;
    else delete trimmed.problemRepairs;
  }
  if (findings.screenshots && !first('screenshots')) {
    trimmed.screenshots = { files: findings.screenshots.files };
  }
  if (findings.viewports && !first('viewports')) delete trimmed.viewports;
  return { findings: trimmed, said: [...keys] };
}

async function adviceSaid(root) {
  return readFile(path.join(root, ADVICE_LEDGER), 'utf8')
    .then(text => JSON.parse(text)?.said ?? [])
    .then(said => (Array.isArray(said) ? said : []))
    .catch(() => []);
}

// Failing open: an unwritable ledger costs a repeated paragraph, which is the thing
// this saves. It must never cost the findings themselves.
async function recordAdvice(root, said) {
  const target = path.join(root, ADVICE_LEDGER);
  await mkdir(path.dirname(target), { recursive: true })
    .then(() => writeFile(target, `${JSON.stringify({ schemaVersion: 1, said }, null, 2)}\n`))
    .catch(() => {});
}

// The collector threw rather than judged: every problem it reports is its own.
function collectorFailed(parsed) {
  const problems = parsed?.problems ?? [];
  return problems.length > 0
    && problems.every(problem => /^BROWSER_QA_COLLECTOR_FAILED/u.test(String(problem)));
}

// One line instead of two copies of the same non-event.
//
// A collapsed gate was reported twice on every result: a `{gate, status, unchanged:true}`
// stub in `results`, and the same gate name again in `unchangedSinceLastRun`. On an
// 18-gate app that is ~700 characters saying nothing happened, and a measured repair
// loop paid it 36 times. The one thing the stub carried that the name list did not is
// the status -- a gate sitting at `warn` for ten rounds is worth seeing -- so the list
// carries the status now and the stubs go.
export function unchangedSummary(reported) {
  const stubs = (reported ?? []).filter(result => result?.unchanged);
  if (stubs.length === 0) return { results: reported, unchanged: null };
  const byStatus = new Map();
  for (const stub of stubs) {
    if (!byStatus.has(stub.status)) byStatus.set(stub.status, []);
    byStatus.get(stub.status).push(stub.gate);
  }
  return {
    results: (reported ?? []).filter(result => !result?.unchanged),
    unchanged: `${stubs.length} gate(s) unchanged since the last run — `
      + [...byStatus].map(([status, gates]) => `${status}: ${gates.join(', ')}`).join('; '),
  };
}

async function buildGate(root) {
  try {
    await run(path.join(root, 'node_modules/.bin/vite'), ['build'], {
      cwd: root,
      maxBuffer: 32 * 1024 * 1024,
    });
    return { gate: 'build', status: 'pass' };
  } catch (error) {
    return {
      gate: 'build',
      status: 'fail',
      detail: String(error?.stdout ?? error?.message ?? error).slice(0, 3000),
    };
  }
}

// Everything the static gates read, as one digest. `computeAppBuildDigest` covers
// `client/src`, `server` and `industry` — the authored pages, the domain API and the
// shipped contract — and the three files beside them cover the inputs that live outside
// those roots: the dependency manifests (`forge install` edits them) and the attachment
// summary the `data` gate reads. The run ledgers under `.manus/` are deliberately not in
// it: they change on every verify, and a key that includes them never matches twice.
export async function staticVerifyKey(root) {
  const { scripts } = await assetPaths();
  const { computeAppBuildDigest } = await import(path.join(scripts, 'browser-qa-evidence.mjs'));
  const hash = createHash('sha256');
  hash.update(await computeAppBuildDigest(root));
  for (const extra of ['package.json', 'client/package.json', '.manus/tabular-data-summary.json']) {
    hash.update(extra);
    hash.update(await readFile(path.join(root, extra)).catch(() => ''));
  }
  // The compiler key folded in, so its inputs are a strict subset of this one's.
  //
  // Without this the outer cache decides first and swallows the inner one: this key never
  // covered `shared/`, `client/index.html`, `tsconfig.json` or `vite.config.ts`, so an edit
  // to any of them hit the full-static cache and returned every gate — the two compilers
  // included — without running anything. Measured before the fold: editing `shared/types.ts`
  // answered in 0.13s having recompiled nothing, which is the false green a cache is only
  // ever paid for in. The inner split is what makes `industry/` cheap; this line is what
  // keeps it honest.
  hash.update(await compilerVerifyKey(root).catch(() => ''));
  return hash.digest('hex');
}

// The two compiler gates as a function of what the compilers actually read.
//
// `staticVerifyKey` above is one digest over `client/src`, `server` and `industry`, and it
// guards all 25 gates together. That is correct for 23 of them and wrong for the two
// expensive ones: `tsc --noEmit` compiles what `tsconfig.json` includes and `vite build`
// bundles what `vite.config.ts` roots at, and **neither of them can reach `industry/`** —
// grepped over a generated app, every mention of that directory in `client/` or `server/`
// is a comment or a runtime path string (`demo-seed.ts` opens `industry/fixture-plan.json`
// when the server boots, which is not a compile input).
//
// So a `fixtures --apply` — which rewrites `industry/fixture-plan.json` and
// `planning-response.json` every time and leaves `client/src` alone unless a projection
// actually narrowed a column — invalidated the whole key and paid for a full recompile
// whose inputs had not changed by a byte. Measured on an 18-view app: 7.56s of tsc and
// 7.24s of vite build, against 0.92s for the 23 gates that were the only ones with
// anything new to read. Since `scaffold` → `fixtures --apply` → `verify` is the documented
// flow, that was every run.
//
// **This key is deliberately wider than the one it takes over from, not narrower.** It
// drops `industry/`, which is the one directory with evidence the compilers cannot read
// it, and adds four inputs the old key never covered although both compilers do read
// them: `shared/` (named in `tsconfig.json`'s `include` and absent from `SOURCE_ROOTS`),
// `client/index.html` (`vite build`'s entry, and the pipeline edits its `lang`/`dir`),
// `tsconfig.json` and `vite.config.ts` themselves. Splitting a cache key can only be paid
// for in false greens, so the split is done in the direction that removes some.
const COMPILER_ROOTS = ['client', 'server', 'shared'];
const COMPILER_EXTENSIONS = new Set(['.css', '.html', '.js', '.jsx', '.json', '.mjs', '.ts', '.tsx']);
const COMPILER_FILES = [
  'package.json', 'client/package.json', 'pnpm-lock.yaml', 'tsconfig.json', 'vite.config.ts',
];

export async function compilerVerifyKey(root) {
  const { scripts } = await assetPaths();
  const { computeAppBuildDigest } = await import(path.join(scripts, 'browser-qa-evidence.mjs'));
  const hash = createHash('sha256');
  hash.update(await computeAppBuildDigest(root, {
    roots: COMPILER_ROOTS,
    extensions: COMPILER_EXTENSIONS,
  }));
  for (const extra of COMPILER_FILES) {
    hash.update(extra);
    hash.update(await readFile(path.join(root, extra)).catch(() => ''));
  }
  return hash.digest('hex');
}

const COMPILER_REUSED = 'nothing tsc or vite build reads — client/, server/, shared/ and the '
  + 'tsconfig, vite config and dependency manifests — changed since the last verify, so these '
  + 'two are the recorded results (~7-15s not spent). An `industry/`-only change, which is what '
  + '`fixtures --apply` usually is, cannot alter what a compiler sees; every other edit reruns them.';

const STATIC_REUSED = 'nothing under client/src, server or industry changed since the '
  + 'last verify, so the static gates above are the recorded results rather than a '
  + 'recomputation (~9-15s of tsc and vite build not spent). Any edit reruns them for real.';

export async function machineChecker({ roots } = {}) {
  try {
    const forge = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    return await contentIdentity(roots ?? [path.join(forge, 'forge.mjs'), path.join(forge, 'scripts'), forgeTemplatesRoot(), (await assetPaths()).root]);
  } catch { return null; }
}

export async function machineStaticVerifyKey(root, { checker, compiler = false } = {}) {
  const identity = checker === undefined ? await machineChecker() : checker;
  if (!identity) return null;
  const inputs = compiler
    ? [...COMPILER_ROOTS, ...COMPILER_FILES, 'dist', 'node_modules/.modules.yaml', 'node_modules/.bin/tsc', 'node_modules/.bin/vite']
    : [...COMPILER_ROOTS, ...COMPILER_FILES, 'industry', 'dist', '.manus/tabular-data-summary.json', '.manus/forge-contract-baseline.json', 'node_modules/.modules.yaml', 'node_modules/.bin/tsc', 'node_modules/.bin/vite'];
  const tree = await contentIdentity(inputs.map(name => path.join(root, name)), { optional: true });
  if (!tree) return null;
  return createHash('sha256').update(JSON.stringify(['machine-v2', identity, tree])).digest('hex');
}

async function verify(root, { flag } = {}) {
  const { recordStatic, reusableStatic } = await import('./gate-baseline.mjs');
  const machine = Boolean(flag?.('machine'));
  const staticSlot = machine ? 'machine-static-v1' : 'static';
  let staticKey = await (machine ? machineStaticVerifyKey(root) : staticVerifyKey(root)).catch(() => null);
  const reused = await reusableStatic(root, staticKey, staticSlot);
  const results = reused ? [...reused] : [];
  if (!reused) {
  // Static first. Each of these is cheap enough that finding a defect here instead
  // of in the browser pass is the whole token argument for deferring the browser.
  //
  // `tsc` and `vite build` run together rather than one after the other. They are
  // independent -- both read `client/src`, only the build writes, and it writes to
  // `dist/` which nothing else here reads -- and they were the two slowest static
  // gates by a distance: 4.9s and 3.9s measured on a 13-view scaffold, 8.8s of the
  // ~9s the static half took, paid once per repair round. Skipping the build was the
  // other option and it is worse: the build catches what `tsc` does not (bundle-time
  // resolution, CSS, transpile) and there is no cheap way to know in advance that it
  // would have passed.
  // Keyed on what they read, not on what the run touched. `compilerKey` covers `client/`,
  // `server/`, `shared/` and the config and dependency manifests; the `industry/` writes a
  // `fixtures --apply` makes on every run are not inputs to either of these two.
  const compilerSlot = machine ? 'machine-compiler-v1' : 'compiler';
  let compilerKey = await (machine
    ? machineStaticVerifyKey(root, { compiler: true }) : compilerVerifyKey(root)).catch(() => null);
  const reusedCompiler = await reusableStatic(root, compilerKey, compilerSlot);
  if (reusedCompiler) {
    results.push(...reusedCompiler.map(result => ({ ...result, reused: COMPILER_REUSED })));
  } else {
    const [typecheck, build] = await Promise.all([typecheckGate(root), buildGate(root)]);
    results.push(typecheck, build);
    if (machine) compilerKey = await machineStaticVerifyKey(root, { compiler: true }).catch(() => null);
    await recordStatic(root, compilerKey, [typecheck, build], compilerSlot);
  }
  results.push(await markerGate(root));
  results.push(await libraryGate(root));
  results.push(await coverageGate(root));
  // Two JSON reads and no model: silent when the seed holds everything the attachment
  // did, and the only thing in the flow that would notice if it did not.
  results.push(await (await import('./data-parity.mjs')).dataParity(root));
  // Coverage asks whether every View was authored. This asks whether any of them can
  // be opened — the question every other gate happens not to ask.
  results.push(await (await import('./route-reachability.mjs')).routeReachability(root));
  // Controls that render and can do nothing. Nothing else looks at them: every other
  // gate and the browser pass read controls that declare themselves with
  // `data-business-action`, so a search box, a bell, a help button and a day/week/month
  // toggle can all ship inert and pass everything. A delivered app's whole chrome was.
  results.push(await (await import('./inert-controls.mjs')).inertGate(root));
  // And pages that render while they wait and never stop waiting. Same argument as the
  // gate above -- nothing else asks. A detail route reached from a list is not one of the
  // contract's navigation destinations, so the browser pass never opens it cold, and the
  // one URL a reader is actually given is the one that carries a record that may be gone.
  results.push(await (await import('./loading-resolution.mjs')).loadingResolutionGate(root));
  // 同一句话被写在五个实体上。报告,不拦(`status: 'report'` 不进 `blocked`)—— 没有语料可以
  // 标定一个拦得住交付的门槛,而它要说的那件事作者自己看不见:没人会同时打开五个详情页。
  results.push(await (await import('./template-copy.mjs')).templateCopyGate(root));
  // And the picture the records already carry. `fixtures` refuses a blank image field and
  // `fixture-integrity` refuses one image repeated across a catalogue, so by here the URLs
  // are in the seed -- and a delivered product rendered none of them on any page. The
  // browser pass inspects the images a page renders, which is nothing to inspect when the
  // page renders none.
  results.push(await (await import('./unrendered-media.mjs')).unrenderedMediaGate(root));
  results.push(await (await import('./contract-integrity.mjs')).contractGate(root));
  // Before the browser, because its whole purpose is to keep what it finds out of the
  // repair loop: a failure the contract makes unsatisfiable is not the author's to fix
  // and survives every round they spend on it.
  results.push(await (await import('./contract-defects.mjs')).contractDefects(root));
  // Same argument as the gate above, one layer out: a command the browser pass cannot
  // complete is not a page defect, and finding it here costs a file read instead of a
  // 70-second pass and a repair round aimed at the wrong file.
  results.push(await (await import('./mutation-readiness.mjs')).mutationReadiness(root));
  // And the same argument again, this time about the pages. `unexpected visible
  // fields`, `missing update fields` and `missing create entry` are decided by the
  // contract and the file, and a measured run found all three on all twelve of its
  // pages 49 minutes in, from a browser pass over an app that had already built. Both
  // gates below read the authored source against the shipped contract.
  results.push(await (await import('./page-projection.mjs')).pageProjectionGate(root));
  results.push(await (await import('./authored-fields.mjs')).strayFieldGate(root));
  // The same question about commands, and its mirror. `fields` asks whether a name the
  // page binds is a field of anything; nothing asked whether an action the page marks is
  // an action of anything, and nothing said which entities the product never reaches --
  // which is where a control marked with an action nobody declared comes from.
  results.push(await (await import('./authored-actions.mjs')).strayActionGate(root));
  // Whether the pages were authored at all, or one renderer was configured thirty
  // times, or the records were typed into the page to get past an empty data layer.
  // Both shapes passed every gate above in a delivered run.
  results.push(await (await import('./page-authorship.mjs')).pageAuthorshipGate(root));
  // And whether the pages speak the product's language. `localizationGap` translates the
  // contract at scaffold and only when the pack's language differs from the product's, so
  // every string a page invents afterwards -- an eyebrow, an empty state, a button -- has
  // never been read by anything. A delivered zh-CN restaurant put `EDIT RECORD` in Latin
  // caps over 编辑食材 on one dialog and not the others.
  results.push(await (await import('./authored-locale.mjs')).authoredLocaleGate(root));
  // And whether what those pages ask for exists. A delivered 门店管理 page rendered as
  // label-above-value text on white because its one container class was never written
  // into any stylesheet -- the run found that itself, with `rg`, and moved on, because
  // nothing treated it as a defect. Reads the built stylesheet, so it runs after `build`.
  results.push(await (await import('./style-integrity.mjs')).styleIntegrityGate(root));
  // And the data those pages render. This is the only gate that reads the records
  // rather than the source, and it is last because it is the one that decides whether
  // there is a product: a run whose `fixtures --apply` stayed blocked shipped the
  // bootstrap's seeds under fourteen passing gates.
  results.push(await (await import('./fixture-integrity.mjs')).fixtureIntegrityGate(root));
  // And the shell those pages hang in. `layoutTopology` was printed by the brief and
  // read by nothing: a delivered product followed half of `Use a persistent
  // task-oriented sidebar on desktop` — its navigation is task-named rather than an
  // entity inventory — and left the nav across the top, which is what forge's own
  // starting `App.tsx` happens to render.
  results.push(await (await import('./shell-topology.mjs')).shellTopologyGate(root));
  {
    const { inventoryGate } = await import('./inventory-integrity.mjs');
    const { buildMenu } = await import('./component-menu.mjs');
    results.push(await inventoryGate(root, { menu: await buildMenu() }));
  }
  // Build writes dist/, which style-integrity subsequently reads. Bind the recorded
  // observation to that resulting artifact, not to the artifact before the build.
  if (machine) staticKey = await machineStaticVerifyKey(root).catch(() => null);
  await recordStatic(root, staticKey, results, staticSlot);
  }

  // Against the last run where everything was green. A gate that has stopped passing
  // says more than the failure itself does: it names an edit that broke something that
  // worked, which is the only mechanical check there is on a pass made by something
  // that never read the contract.
  const { compactAgainst, lastRun, recordBaseline, recordRun, regressions } =
    await import('./gate-baseline.mjs');
  const regressed = await regressions(root, results);
  // Recorded before compaction, so the next run diffs against what this one actually
  // found rather than against the shortened form of it.
  const previousDigests = await lastRun(root);
  await recordRun(root, results);
  const { results: reported } = compactAgainst(previousDigests, results);
  // Compaction is a display policy, never an observation for another machine.
  // Keep the exact keyed results, including unchanged warnings and their details.
  const { results: shown, unchanged } = machine
    ? { results }
    : askable(unchangedSummary(reported), await explainer());
  const machineEvidence = machine ? { machineEvidence: { version: 2, staticKey, observation: sealRows(results, STATIC_GATES) } } : {};

  const blocked = results.filter(result => ['fail', 'blocked'].includes(result.status));
  // Pages that were never written are a different kind of failure from a type error, and
  // the one escape hatch has to know the difference. Forcing past `tsc` to watch a page
  // render is a judgement a run may make; forcing past "eleven of these Views are still
  // the scaffold placeholder" is not a judgement, it is measuring a product that does not
  // exist yet. Every recorded instance of this ended the same way: a browser pass over a
  // half-built app, findings that are all "route renders nothing", and a repair round
  // spent on pages that were never authored.
  const unwritten = unwrittenPages(results);
  if (browserPassRefusal(results, { force: Boolean(flag?.('force-browser')) })) {
    return {
      status: 'blocked',
      // Reported rather than repaired: a browser pass over a product that does not
      // typecheck spends the expensive stage to rediscover what tsc already said.
      results: shown,
      ...machineEvidence,
      ...(reused ? { staticReused: STATIC_REUSED } : {}),
      ...(unchanged ? { unchangedSinceLastRun: unchanged } : {}),
      ...(regressed ? { REGRESSION: regressed } : {}),
      ...(unwritten.length > 0
        ? {
          PAGES_UNWRITTEN: `${unwritten.length} View(s) still hold the scaffold `
            + `placeholder: ${unwritten.join(', ')}. Finish every page first — all of `
            + 'them, not the one being looked at — and only then run the browser pass.',
          doNotOpenABrowser: 'This applies to a browser you drive yourself as much as to '
            + '`forge verify`. A snapshot of a route whose page was never written reports '
            + 'that the route renders nothing, which is true, already known, and costs a '
            + 'preview server and a repair round to rediscover. `--force-browser` does '
            + 'not apply here and is refused while any placeholder is left.',
        }
        : {}),
      next: unwritten.length > 0
        ? 'Author the remaining pages, then `forge verify <root> --static`, then '
          + '`forge verify <root>` for the browser pass.'
        : 'Fix the failing static gates, then rerun `forge verify`.',
      // Beside the per-gate pointers, because a reader who skipped them still has the
      // habit this is trying to replace. The two runs that produced this line spent 22%
      // of everything they read inside forge's own source, working out from the
      // implementation what a message meant.
      ...(shown.some(result => result.explain)
        ? {
          ask: 'Each failing gate above carries an `explain` line: run it before reading '
            + "forge's own source. A gate names the defect; `explain` names the rule, why "
            + 'it exists and what the repair is, in a few hundred bytes. Reading the '
            + 'implementation to infer the same thing has cost measured runs a fifth of '
            + 'everything they read.',
        }
        : {}),
    };
  }
  await recordBaseline(root, results);
  // `--static` stops here. The static half is ~9s and the browser pass is ~50s, and a
  // measured run paid the full 50 eleven times -- six of them to watch a type error or
  // a missing marker, which no browser is needed to see. That run had no way to ask
  // the cheap question alone, so it asked the expensive one every time. This is not a
  // pass: a run may not report browser QA as done from `--static`, and the status says
  // so rather than `ok`.
  if (flag?.('static')) {
    return {
      status: 'static-ok',
      results: shown,
      ...machineEvidence,
      ...(reused ? { staticReused: STATIC_REUSED } : {}),
      ...(unchanged ? { unchangedSinceLastRun: unchanged } : {}),
      next: 'Static gates pass. `forge verify <root>` (no --static) for the browser pass; '
        + 'a run is not verified until that has run.',
    };
  }

  // Before the preview, not after: the verdict is about the round that already ran, and
  // reading it here is what makes it cost nothing to obey.
  //
  // `convergence` was advisory and sat in the result of the pass it should have
  // prevented. A measured run was told `not-converging: 3 rounds without progress ...
  // that is churn` and kept going for thirteen more minutes, because nothing about
  // being told changed what the next command did. Each further pass is ~54s of wall
  // clock and ~1.5k tokens of context that says what the last one said.
  //
  // Not a budget and not a cap, and never a wall. Two narrowings, both from delivered
  // runs that ended with defects on screen and the flow reporting itself as finished:
  //
  //   Only `stalled`. `repair` treats the two verdicts differently on purpose -- it
  //   withholds the next step under `stalled` and names it under `not-converging`,
  //   because a flatlined count is a warning and not a ceiling. This branch did not,
  //   so a run under `not-converging` was told to run `forge verify`, ran it, and was
  //   refused by the thing that had just told it to. Measured: 5 unconverged probes on
  //   a memorial product -- the create probe, the edit entry, the back-office delete --
  //   reported as `已触发"不收敛"停止规则` and shipped. Those three are recognition
  //   failures, which are among the cheapest things in the pass to fix.
  //
  //   And once per round. A refusal writes no observation, so the ledger does not
  //   advance and the next `verify` reads the same verdict and refuses again -- with no
  //   way out but a flag the run has to know about. Refusing once is the whole signal:
  //   it makes the run stop and change what it edits. A run that comes back anyway has
  //   decided it has something new to try, and the pass costs ~54s to find out.
  //
  // `--force-browser` still skips it outright. A loop that is still closing failures is
  // never stopped.
  const stalled = await convergence(root);
  // On the payload, not on the object. `convergence` returned `{}` for the healthy case
  // and `{}` is truthy, so every full `forge verify` that was *not* stalled entered this
  // branch and died on `stalled.convergence.verdict` -- `TypeError: Cannot read
  // properties of undefined (reading 'verdict')`, reported from a Mac run. `--static`
  // returns above this line, which is why the static loop kept working and the browser
  // pass could not run at all.
  // Two different refusals, because they are answers to two different questions.
  //
  // A stall whose findings have never been grouped by file has one step left that costs
  // nothing: `forge repair` reads the observation already on disk and opens no browser.
  // Refusing until that has run is a gate a run clears in one cheap command, and it is
  // the one the recorded runs never took on their own -- 25 browser passes against 2
  // `repair` calls, the last of them 98 minutes before the run ended. Held until the
  // step is taken rather than spent once, because "run this first" that lifts on its own
  // is not a gate.
  //
  // A stall that *has* been through `repair` is the older refusal, and it stays
  // once-per-round: there the run has read the grouping and decided it has something new
  // to try, and a stop it cannot clear is what shipped defects in a measured run.
  const repairNotRun = stalled?.convergence?.repairNotRun === true;
  const refusing = !flag?.('force-browser')
    && (repairNotRun
      || (stalled?.convergence?.verdict === 'stalled'
        && await refuseBrowserPassOnce(root, stalled.convergence)));
  if (refusing) {
    return {
      // A held pass is not a stalled loop. The loop may be converging perfectly well and
      // still owe itself the one free step it has been skipping.
      status: stalled.convergence.verdict === 'stalled' ? 'stalled' : 'repair-required',
      results: shown,
      ...(unchanged ? { unchangedSinceLastRun: unchanged } : {}),
      ...stalled,
      next: repairNotRun
        ? '`forge repair <root>` — required before another browser pass. Two rounds have '
          + 'now reported the same failures, which means the edits between them were aimed '
          + 'at the wrong file or did not reach it. `repair` reads the observation this loop '
          + 'already wrote, groups those failures by the file that has to change, and opens '
          + 'no browser, so it costs one command and no pass. This refusal stands until it '
          + 'has run; `--force-browser` overrides it.'
        : 'Report the remaining failures with what was fixed, or change which files you '
          + 'edit rather than how. `forge verify <root> --force-browser` runs the pass anyway '
          + 'if you have a fix the last rounds did not try — and so does running `forge verify '
          + '<root>` again, because this refuses once per round rather than standing until '
          + 'the failures move.',
    };
  }

  // `run-browser-qa` starts its own preview and assumes the port it picked is the
  // one the app bound. Forge starts the preview, reads the URL the server announces,
  // and calls the collector with it -- `collect-browser-qa <appRoot> <url>` takes an
  // explicit target for exactly this reason.
  const cli = await workflowCli();
  let preview = null;
  try {
    preview = await startPreview(root);
  } catch (error) {
    return {
      status: 'preview-failed',
      results: shown,
      detail: String(error?.message ?? error).slice(0, 1500),
    };
  }
  // Taken here: the server has started, so the seed has run, and the browser has not
  // opened yet. Anything in the file from this point on is the pass's own doing.
  // `root` is already the generated-app path in this stage -- `typecheckGate` resolves
  // `root/node_modules/.bin/tsc` off it -- so no `generated-app` segment is appended.
  // A snapshot left over from a run that never got to put it back. `finally` does not
  // run when the process is killed, and the browser pass outgrows the caller's timeout
  // as the app grows pages: a measured run's fifteenth `verify` was killed at the
  // four-minute shell limit three sentinel creates in, and those three rows -- 月份 and
  // 费用分类 both reading `QA-ExpenseRecord-1787336105902` -- were still sitting above
  // the real ledger when the product was delivered. So the marker is on disk, not in a
  // handler, and the next run reads it before it does anything else.
  await restoreDatabase(await pendingSnapshot(root));
  const snapshot = await snapshotDatabase(root);
  let restored = null;
  try {
    const browserStartedAt = Date.now();
    const { stdout } = await run(
      process.execPath,
      [cli, 'collect-browser-qa', root, preview.url],
      { maxBuffer: 64 * 1024 * 1024 },
    ).catch(error => ({ stdout: String(error?.stdout ?? error?.message ?? error) }));
    const browserMs = Date.now() - browserStartedAt;
    stopPreview(preview.pid);
    preview = { ...preview, pid: null };
    restored = await restoreDatabase(snapshot);
    const observationPath = path.join(root, '.manus/browser-observation.json');
    const rawObservation = await readFile(observationPath, 'utf8').then(JSON.parse).catch(() => null);
    const collected = browserFindings(stdout, { observation: rawObservation });
    const { findings, said } = omitRepeatedAdvice(collected, await adviceSaid(root));
    await recordAdvice(root, said);
    // The stall ledger belongs to the observation, not to `forge repair`.
    //
    // `repair` has kept one since it was written -- same failures twice means the last
    // edits changed nothing the browser can see -- and it records a round only when it is
    // called. A measured run ran seven browser passes and called `repair` once, so the
    // ledger held one round, the two stops never had two of anything to compare, and the
    // run re-reported the same eight failures for forty-eight minutes believing each pass
    // was new information. Recording here, where the observation is actually made, is what
    // makes the count true. Keyed on the observation's mtime, so a `repair` reading the
    // same observation afterwards is the same round rather than a second one.
    const stall = await repairRound(root, findings, { browserMs });
    return {
      // `ok` used to be the answer whatever the browser found, with the verdict buried
      // one level down in `browserQa.status`. A measured run read `{"status":"ok", ...
      // "browserQa":{"status":"failed"}}` eleven times across forty minutes and never
      // once got a clean pass; the word at the top says both "this is done" and "this
      // ran", and a run that has to reach the second field to tell them apart will
      // sometimes not. The static half already draws this line -- `static-ok` is
      // deliberately not `ok` because a run may not report QA as done from it -- and
      // this is the same line one stage later.
      status: findings?.status === 'failed' ? 'browser-failed' : 'ok',
      results: shown,
      ...(reused ? { staticReused: STATIC_REUSED } : {}),
      ...(stall ? { rounds: stall } : {}),
      ...(unchanged ? { unchangedSinceLastRun: unchanged } : {}),
      preview: {
        url: preview.url,
        // Reported rather than silently absorbed: a shift means something else holds
        // the port forge asked for, and the next run will meet it too.
        shiftedFromRequestedPort: preview.shifted ? preview.requestedPort : null,
      },
      // Said out loud. A pass that silently rewrites the product's data is the defect
      // this replaces; one that silently restores it is the same trick in reverse.
      ...(restored ? { databaseRestored: restored.restored } : {}),
      browserQa: findings,
      // The round that just ran, for a loop that was converging when it started and is
      // not any more. The guard above reads the previous round; this one records this
      // one and reports the verdict it produced.
      //
      // Whether the repair loop is getting anywhere, said by `verify` rather than only
      // by `forge repair`.
      //
      // The round ledger only advanced when a run called `forge repair`, and a measured
      // run called it twice and then spent twenty-six minutes alternating edits with
      // `forge verify` -- thirteen browser passes, each ~70s, on failures that were not
      // moving. Every stall check in the repair stage was armed and none of them ever
      // saw a round. `repairPlan` records the round off the observation's mtime, so
      // reading it here counts the same round once however the run arrives at it.
      ...(await convergence(root)),
    };
  } finally {
    // Detached previews outlive an interrupted run and squat the next one's port.
    if (preview?.pid) stopPreview(preview.pid);
    if (!restored) await restoreDatabase(snapshot);
  }
}


// `repairPlan`'s verdict, reduced to what a run rereading `verify` needs: keep going,
// or stop and report. Absent while the loop is still converging -- a run that is
// finishing its job should not read a line about stalling.
// Absent is `null` rather than `{}`: a caller that spreads the result wants an object and
// a caller that asks "is there a verdict" wants a falsy, and `{}` answers the first
// question correctly and the second one wrong.
// Whether this refusal has already been spent.
//
// The ledger `repair` keeps advances on the browser observation's mtime, and a refused
// pass writes no observation -- so the round the verdict was computed from is still the
// last one on the next call, and a branch that refuses whenever the verdict holds
// refuses forever. That is how a stop meant to make a run think once became the thing
// that ended it: the run reported the remaining failures as unfixable and shipped them.
//
// Keyed on the verdict and the round, so a later stall at a later round gets its own
// single refusal. Failing open is deliberate -- an unreadable or unwritable marker
// costs a browser pass, and a stop that cannot be escaped costs the product.
export async function refuseBrowserPassOnce(root, verdict) {
  const marker = path.join(root, '.manus/forge-convergence-stop.json');
  const key = `${verdict?.verdict ?? 'unknown'}@${verdict?.progress?.round ?? 0}`;
  const spent = await readFile(marker, 'utf8')
    .then(text => JSON.parse(text)?.spent)
    .catch(() => null);
  if (spent === key) return false;
  const written = await mkdir(path.dirname(marker), { recursive: true })
    .then(() => writeFile(marker, `${JSON.stringify({ schemaVersion: 1, spent: key }, null, 2)}\n`))
    .then(() => true, () => false);
  return written;
}

export async function convergence(root) {
  const plan = await (await import('./repair.mjs')).repairPlan(root, { via: 'verify' })
    .catch(() => null);
  if (!plan) return null;
  // The grouping gate is reported on a converging loop too — that is the point of it.
  const grouping = plan.groupingRequired === true;
  if (!['stalled', 'not-converging'].includes(plan.status) && !grouping) return null;
  return {
    convergence: {
      verdict: plan.status,
      ...(plan.progress ? { progress: plan.progress } : {}),
      ...(grouping ? { repairNotRun: true } : {}),
      ...(plan.stop ? { stop: plan.stop } : {}),
    },
  };
}

// The browser pass writes to the product's database, and nothing put it back.
//
// `collect-browser-qa` verifies a create flow by actually creating a record --
// `QA-<Entity>-<timestamp>` in the primary field -- and it has no cleanup step, by
// design or by omission. So every `forge verify` leaves one row per create-capable
// View in `.data/app.sqlite`, permanently, and a run verified five times ships five of
// them. Reported from a delivered product whose 员工与设备 list opened on nine
// `QA-EmployeeAsset-1787313066758` rows above the real staff, and whose contract
// archive carried a `QA-ContractVersion-…` beside the real documents.
//
// Cleaning up the sentinels one by one would need a delete path the product may not
// have, and would still leave whatever the update and transition passes changed. The
// database file is the thing that has to be unchanged, so that is what is restored:
// snapshot after the server has seeded and before the browser opens, put it back once
// the preview is down. The verification still happens against a real write; it just
// does not survive the run that made it.
const SQLITE_FILES = ['app.sqlite', 'app.sqlite-wal', 'app.sqlite-shm'];

// Where a snapshot records itself so a killed run can be cleaned up by the next one.
const SNAPSHOT_MARKER = '.manus/qa-db-snapshot.json';

export async function snapshotDatabase(appRoot) {
  const { copyFile, mkdtemp } = await import('node:fs/promises');
  const dataDir = path.join(appRoot, '.data');
  const into = await mkdtemp(path.join(os.tmpdir(), 'forge-qa-db-'));
  const saved = [];
  for (const name of SQLITE_FILES) {
    const from = path.join(dataDir, name);
    if (await copyFile(from, path.join(into, name)).then(() => true, () => false)) saved.push(name);
  }
  if (saved.length === 0) return null;
  const snapshot = { into, saved, dataDir };
  const marker = path.join(appRoot, SNAPSHOT_MARKER);
  await mkdir(path.dirname(marker), { recursive: true }).catch(() => {});
  await writeFile(marker, JSON.stringify(snapshot, null, 2)).catch(() => {});
  return snapshot;
}

// The snapshot a previous run took and never restored, or null. A marker whose copies
// are gone -- a rebooted machine clears the temp dir -- is stale, not actionable, and
// is dropped rather than restored from nothing.
export async function pendingSnapshot(appRoot) {
  const { rm } = await import('node:fs/promises');
  const marker = path.join(appRoot, SNAPSHOT_MARKER);
  const snapshot = await readFile(marker, 'utf8').then(JSON.parse).catch(() => null);
  if (!snapshot?.into || !Array.isArray(snapshot.saved) || !snapshot.dataDir) return null;
  const present = await access(path.join(snapshot.into, snapshot.saved[0])).then(() => true, () => false);
  if (present) return snapshot;
  await rm(marker, { force: true }).catch(() => {});
  return null;
}

// After `stopPreview`, never before: SQLite's WAL belongs to the process holding the
// file, and swapping it under a live server is how a restore corrupts what it restores.
export async function restoreDatabase(snapshot) {
  if (!snapshot) return null;
  const { copyFile, rm } = await import('node:fs/promises');
  for (const name of SQLITE_FILES) {
    const from = path.join(snapshot.into, name);
    const to = path.join(snapshot.dataDir, name);
    if (snapshot.saved.includes(name)) await copyFile(from, to).catch(() => {});
    else await rm(to, { force: true }).catch(() => {});
  }
  await rm(snapshot.into, { recursive: true, force: true }).catch(() => {});
  await rm(path.join(path.dirname(snapshot.dataDir), SNAPSHOT_MARKER), { force: true }).catch(() => {});
  return { restored: snapshot.saved };
}

// Which side of the line a diagnostic falls on.
//
// `tsc` prints `client/src/pages/views/foo.tsx(12,3): error TS2322: ...`, relative to
// the project root it was run from. The path is the whole question: `isAuthoredPath`
// owns the answer so the gate and the scaffold cannot drift apart on it.
function authoredDiagnostic(line) {
  const file = /^(\S+?)\(\d+,\d+\)/u.exec(String(line).trim())?.[1];
  return file ? isAuthoredPath(file) : false;
}

// Typecheck, split by who wrote the file.
//
// The split used to protect the author from a compiled shell it could not repair:
// a pristine scaffold failed `tsc` with three errors from the compiler's own output,
// so blocking on them was a gate that could never pass. With the shell open, almost
// everything under `client/src` is authored and blocks; what remains on the runtime
// side is the template's own `_core`, `lib` and primitives, plus the generated
// `contract.ts`. An error there is a forge defect, not this run's, and still needs
// saying rather than failing a page that is correct.
async function typecheckGate(root) {
  const binary = path.join(root, 'node_modules/.bin/tsc');
  try {
    await access(binary);
  } catch {
    // A gate that reports `pass` because it could not run is worse than no gate:
    // an uninstalled app produced zero diagnostics and read as clean. Say what
    // actually happened.
    //
    // Which of the two things happened, though. "Run pnpm install" is the answer to an
    // app with no `node_modules`; against an app that has one it is advice already
    // taken, and a recorded run that hit it there had nowhere left to go but this file
    // -- it grepped the skill's source for the sentence, read this function, then ran
    // `ls node_modules/.bin` to work out for itself that the directory existed and the
    // binary did not. That state has its own cause and its own fix, and both are
    // cheaper to say than to rediscover.
    const installed = await access(path.join(root, 'node_modules')).then(() => true, () => false);
    return {
      gate: 'typecheck',
      status: 'blocked',
      detail: installed
        ? `tsc is not installed in ${root}: node_modules exists but node_modules/.bin/tsc does not, `
          + 'which is what an install run from above the app leaves behind -- the packages land '
          + 'beside the project and the app root gets no bin links. Re-run it from the app root '
          + 'with `forge install <root>`, which pins the pnpm version the app declares; a bare '
          + '`pnpm install` from the parent directory is what produced this.'
        : 'tsc is not installed in the app; run `forge install <root>` (it pins the pnpm version '
          + 'the app declares -- a bare `pnpm install` from the parent directory installs beside '
          + 'the app instead of into it).',
    };
  }
  const output = await run(binary, ['--noEmit', '-p', 'tsconfig.json'], {
    cwd: root,
    maxBuffer: 32 * 1024 * 1024,
  }).then(() => '', error => String(error?.stdout ?? ''));
  const diagnostics = output.split('\n').filter(line => /error TS\d+/u.test(line));
  if (diagnostics.length === 0) return { gate: 'typecheck', status: 'pass' };
  const authored = diagnostics.filter(line => authoredDiagnostic(line));
  const compiled = diagnostics.filter(line => !authoredDiagnostic(line));
  if (authored.length > 0) {
    return {
      gate: 'typecheck',
      status: 'fail',
      detail: authored.slice(0, 10).join('\n'),
      ...(compiled.length > 0 ? { alsoUpstream: compiled.length } : {}),
    };
  }
  return {
    gate: 'typecheck',
    status: 'warn',
    detail: `${compiled.length} error(s) in runtime files, none in authored ones. `
      + 'Generator or template defects, not this run\'s: '
      + compiled.slice(0, 3).map(line => line.trim()).join(' | ').slice(0, 600),
  };
}

// Does the product actually reach the library it is told to compose from?
//
// The failure this exists for: a scaffolded app contained four of the 53 primitives,
// because `create-vite-app` prunes unimported template modules and forge had deleted
// the step that puts them back. Every recommended import failed to resolve, so the
// only thing a model could ship was hand-rolled JSX. Nothing noticed -- there was no
// gate that could.
//
// An import that resolves to nothing is a build error waiting to happen and blocks.
// How much of the library a page uses is not checked at all: composing a surface
// from native JSX is a legitimate answer, and a gate that nagged about it would be
// asserting a house style the authoring contract explicitly does not have.
async function libraryGate(root) {
  const clientRoot = path.join(root, 'client/src');
  try {
    await access(clientRoot);
  } catch {
    return { gate: 'library', status: 'skip', detail: 'no client/src yet' };
  }
  const { stdout } = await run(
    'grep',
    ['-rhoE', "from '@/(components/ui|business|pages|components)/[a-zA-Z0-9/_.-]+'", clientRoot],
  ).catch(() => ({ stdout: '' }));
  const specifiers = [...new Set(
    stdout.split('\n').map(line => line.replace(/^from '|'$/gu, '')).filter(Boolean),
  )];
  const unresolved = [];
  for (const specifier of specifiers) {
    const base = path.join(root, specifier.replace('@/', 'client/src/'));
    const candidates = ['', '.tsx', '.ts', '/index.tsx', '/index.ts'].map(ext => `${base}${ext}`);
    const found = await Promise.all(candidates.map(file => access(file).then(() => true, () => false)));
    if (!found.some(Boolean)) unresolved.push(specifier);
  }
  if (unresolved.length > 0) {
    return {
      gate: 'library',
      status: 'fail',
      detail: `${unresolved.length} import(s) resolve to nothing: ${unresolved.slice(0, 6).join(', ')}`
        + '. Run `forge install <root>` to materialize what the product imports.',
    };
  }
  return {
    gate: 'library',
    status: 'pass',
    imports: specifiers.length,
    primitives: specifiers.filter(name => name.startsWith('@/components/ui/')).length,
  };
}

// Every View in the contract reaches a page, and no page is still a placeholder.
//
// The compiled shell used to guarantee the first half for free: it routed every
// declared View whether or not anyone had thought about it. An open shell moves that
// to the author, and a missing page is silent -- the app builds, the route 404s, and
// nothing says which of nineteen Views was forgotten until a browser pass wanders
// into it.
//
// The second half is the other side of the same risk. `scaffold` writes one empty
// page per View so the app compiles from the first minute, and an empty page that
// can ship is the "scaffold that looked finished, and therefore shipped" failure
// wearing a different hat. So the placeholder is a marker, and it fails here.
export async function coverageGate(root) {
  const clientRoot = path.join(root, 'client/src');
  try {
    await access(clientRoot);
  } catch {
    return { gate: 'coverage', status: 'skip', detail: 'no client/src yet' };
  }
  const contract = JSON.parse(
    await readFile(path.join(root, 'industry/final-app-definition.json'), 'utf8'),
  );
  const declared = (contract.app?.views ?? []).map(view => view.id).filter(Boolean);
  // `<ViewRoot viewId="x">` renders `data-view-id={viewId}`, so grepping for a
  // literal attribute finds nothing on a correctly authored page. The id is looked
  // for where the author actually writes it -- as a quoted string, in either quote
  // style, in a file that is not the generated contract or the business layer.
  // Same reading as `markerGate`, for the same reason: a View id written into a sentence
  // is not a page that renders it. Strings survive the strip — the id *is* a string, and
  // that is what this is looking for.
  const covered = await authoredSources(clientRoot, { exclude: ['contract.ts'] });
  const mentioned = new Set(
    covered.flatMap(entry => [...entry.source.matchAll(/["']([a-z0-9][a-z0-9-]*)["']/gu)]
      .map(hit => hit[1])),
  );
  const missing = declared.filter(id => !mentioned.has(id));

  // Read the same way, so a placeholder named in a comment is not an unwritten page.
  // The direction differs — this one would report work that does not exist rather than
  // pass work that was never done — and it is the same rule either way.
  const unwritten = [...new Set(
    covered.flatMap(entry => [...entry.source.matchAll(/data-forge-placeholder="([^"]*)"/gu)]
      .map(hit => hit[1]).filter(Boolean)),
  )];

  if (missing.length === 0 && unwritten.length === 0) {
    return { gate: 'coverage', status: 'pass', views: declared.length };
  }
  return {
    gate: 'coverage',
    status: 'fail',
    ...(missing.length > 0 ? { unrouted: missing } : {}),
    ...(unwritten.length > 0 ? { placeholders: unwritten } : {}),
    detail: [
      missing.length > 0
        ? `${missing.length} declared View(s) no authored file names: ${missing.join(', ')}`
        : '',
      unwritten.length > 0
        ? `${unwritten.length} View(s) still hold the scaffold placeholder: ${unwritten.join(', ')}`
        : '',
    ].filter(Boolean).join('. '),
  };
}

// The Views the scaffold wrote and nobody replaced.
export function unwrittenPages(results) {
  return (results ?? []).find(result => (result?.placeholders ?? []).length > 0)?.placeholders ?? [];
}

// Whether the browser pass is refused, and the only place that decides it. `--force-browser`
// covers a static failure a run has looked at and judged irrelevant to what the browser
// would show; it does not cover pages that do not exist yet, because there is nothing for
// the browser to look at and every finding would say so.
export function browserPassRefusal(results, { force = false } = {}) {
  const blocked = (results ?? []).filter(result => ['fail', 'blocked'].includes(result?.status));
  if (blocked.length === 0) return false;
  return unwrittenPages(results).length > 0 || !force;
}

// The markers are the QA pass's API. Checking them statically costs one directory
// read and turns "browser QA found nothing on this route" into "this route has no
// data-view-id", which are the same observation with very different repairs.
//
// Per-View coverage is `coverageGate`'s question, not this one's. This asks whether
// the marker vocabulary reached the product at all: `ViewRoot` and `ActionButton`
// attach three of the four by construction, so an app missing them entirely means
// the author bypassed the business layer and hand-wrote the markers -- allowed, and
// worth checking rather than assuming.
// What the code says, as opposed to what the prose beside it says.
//
// Four gates in this file find their evidence by grepping `client/src`, and a comment is
// evidence to `grep`. Measured: a page whose only mention of `ViewRoot` is the sentence
// 「this page used to wrap itself in <ViewRoot viewId="x">」 counts as a file carrying the
// marker, so `markerGate` — whose one failure condition is that *no* file carries it —
// passes an app with no View markers at all, which is the exact state its own comment
// says it exists to catch. `coverage` reads quoted strings the same way and calls a View
// covered because its id appears in a sentence.
//
// This is the third time this repository has paid for a check reading its own
// documentation as code: `extractRegistryKinds` matched the wrong quote style and
// reported an empty registry for 416 packs, and the nested-button scan added for the
// household product was blinded by the comment written beside its own fix.
//
// Comments only. Strings stay, because two of the callers are looking for a View id and
// an import specifier, both of which are strings. `//` and `/*` are unambiguous in this
// position: an empty regex literal is invalid and one beginning `*` is too.
export function withoutComments(source) {
  const out = [...source];
  const blank = (from, to) => {
    for (let index = from; index < to && index < out.length; index += 1) {
      if (out[index] !== '\n') out[index] = ' ';
    }
  };
  let index = 0;
  while (index < source.length) {
    const two = source.slice(index, index + 2);
    if (two === '//') {
      const end = source.indexOf('\n', index);
      blank(index, end === -1 ? source.length : end);
      index = end === -1 ? source.length : end;
      continue;
    }
    if (two === '/*') {
      const end = source.indexOf('*/', index + 2);
      const stop = end === -1 ? source.length : end + 2;
      blank(index, stop);
      index = stop;
      continue;
    }
    const quote = source[index];
    if (quote === '"' || quote === "'" || quote === '`') {
      let cursor = index + 1;
      while (cursor < source.length) {
        if (source[cursor] === '\\') { cursor += 2; continue; }
        if (source[cursor] === quote) break;
        cursor += 1;
      }
      index = cursor + 1;
      continue;
    }
    index += 1;
  }
  return out.join('');
}

// The authored sources a gate may read, with their comments blanked out. Replaces the
// `grep -r` these gates used: the walk is the same set of files, and the filtering is the
// part `grep` could not do.
async function authoredSources(clientRoot, { excludeBusiness = true, exclude = [] } = {}) {
  const names = await readdir(clientRoot, { recursive: true }).catch(() => []);
  const sources = [];
  for (const name of names) {
    const relative = String(name).replaceAll('\\', '/');
    if (!/\.(tsx?|jsx?)$/u.test(relative)) continue;
    if (excludeBusiness && relative.startsWith('business/')) continue;
    if (exclude.some(entry => relative === entry || relative.endsWith(`/${entry}`))) continue;
    const raw = await readFile(path.join(clientRoot, relative), 'utf8').catch(() => null);
    if (raw === null) continue;
    sources.push({ file: relative, source: withoutComments(raw) });
  }
  return sources;
}

export async function markerGate(root) {
  const clientRoot = path.join(root, 'client/src');
  try {
    await access(clientRoot);
  } catch {
    return { gate: 'markers', status: 'skip', detail: 'no client/src yet' };
  }
  const contract = JSON.parse(
    await readFile(path.join(root, 'industry/final-app-definition.json'), 'utf8'),
  );
  // Each marker is satisfied two ways: written literally, or emitted by the
  // `@/business` symbol that exists to write it. Counting only the literal fails a
  // page that used `<ViewRoot>` exactly as the brief tells it to.
  //
  // `client/src/business` is excluded from the search, because it is where those
  // symbols are defined -- including it makes this gate pass on an app with no pages
  // at all, which is the state it exists to catch.
  const EMITTERS = {
    'data-view-id': ['ViewRoot', 'viewProps'],
    'data-view-target': ['ViewLink', 'viewTargetProps'],
    'data-business-action': ['ActionButton', 'actionProps'],
    'data-role-switcher': ['RoleSwitcher'],
  };
  // Read rather than grepped, so a marker named in a comment is not a marker. See
  // `withoutComments`: this gate's only failure condition is that no file carries
  // `data-view-id`, and a sentence about `<ViewRoot>` used to satisfy it.
  const sources = await authoredSources(clientRoot);
  const found = {};
  for (const [marker, emitters] of Object.entries(EMITTERS)) {
    const pattern = new RegExp([marker, ...emitters].join('|'), 'u');
    found[marker] = sources.filter(entry => pattern.test(entry.source)).length;
  }
  if (found['data-view-id'] === 0) {
    return {
      gate: 'markers',
      status: 'fail',
      detail: 'no data-view-id in any authored file; browser QA cannot find a single View. '
        + 'Wrap each View in <ViewRoot viewId="..."> from @/business, or spread viewProps().',
    };
  }
  // A product with one role has no persona control to render, so its absence is only
  // reported against a contract that declares more than one.
  const roles = Object.keys(contract.app?.roles?.roles ?? contract.app?.roles ?? {});
  const missingSwitcher = roles.length > 1 && found['data-role-switcher'] === 0;
  const missingActions = found['data-business-action'] === 0;
  // Zero destinations across every authored file, on a product with pages to move
  // between. Not a failure on its own -- `client/src/business` is excluded from the
  // scan above and the shipped `ViewNav` carries the navigation, so a run can route
  // correctly with none of these -- but it means no page opens another page. A
  // delivered 32-View app read `data-view-target: 0` and shipped two pages only a typed
  // URL could reach, with the reservation row opening no table and the order opening no
  // receipt. `routes` names those pages; this says what the shape of the product is.
  //
  // Asked only once the pages exist. A fresh scaffold has no destinations because it
  // has no pages, and a warn that fires on every scaffold is one a reader learns to
  // skip past before it ever means anything.
  const views = (contract.app?.views ?? []).length;
  const unwritten = sources.filter(entry => entry.source.includes('data-forge-placeholder'));
  const noDestinations = views > 3
    && found['data-view-target'] === 0
    && unwritten.length === 0;
  if (!missingSwitcher && !missingActions && !noDestinations) {
    return { gate: 'markers', status: 'pass', files: found };
  }
  return {
    gate: 'markers',
    status: 'warn',
    files: found,
    detail: [
      missingActions ? 'no data-business-action: every visible business command needs one' : '',
      noDestinations
        ? `no data-view-target anywhere across ${views} Views: nothing you wrote opens another `
          + 'page, so every route change goes through the shell navigation (<ViewLink to="..."> '
          + 'from @/business, or viewTargetProps)'
        : '',
      missingSwitcher
        ? `no data-role-switcher, but the contract declares ${roles.length} roles `
          + '(<RoleSwitcher /> from @/business, or the three markers by hand)'
        : '',
    ].filter(Boolean).join('. '),
  };
}

// Four lines at the top of the brief, against 24,000 tokens of rereading it.
//
// A measured run `cat`-ed `brief.md` five times across two products: 72,389 characters
// of tool result for about 30,000 characters of unique file, in a context that reached
// 120k tokens and was reread on all 205 of its turns. `forge facts <root> --section`
// exists precisely so a page needing one fact does not pay for the whole document, and
// the run never used it -- which is a fair reading of a file that opens with no
// indication that it has parts or what they cost.
//
// So the file says so itself, in the one place a reader who is about to `cat` it will
// see. The headings are read out of the rendered text rather than listed here: a
// hand-kept list is wrong the first time a section is renamed, and this one cannot be.
function withReadingIndex(briefText) {
  const sections = [...briefText.matchAll(/^##\s+(.+)$/gmu)].map(match => match[1].trim());
  if (sections.length === 0) return briefText;
  // The same estimator the budget line uses, so the number here and the number in
  // `budget` cannot disagree.
  const tokens = Math.round(briefText.length / 3.2);
  return [
    `<!-- ${sections.length} sections, ~${tokens.toLocaleString('en-US')} tokens.`,
    `     Reading this file whole a second time costs that again, on every turn after it.`,
    `     One section: \`forge facts <root> --section <name>\` — ${sections.join(' · ')} -->`,
    '',
    briefText,
  ].join('\n');
}
