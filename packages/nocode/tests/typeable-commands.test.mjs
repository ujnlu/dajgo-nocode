// A sentence that names `forge <something>` names a command a nocode run cannot type:
// forge is vendored at `vendor/dajgo-forge/forge.mjs` here, not on PATH. This was fixed
// once by hand for the one sentence in the brief header (`structures-api.mjs`'s
// `withReachableFactsCommand`, `facts-reachable.test.mjs`) and left standing everywhere
// else — measured at the time this test was written: five in this skill's own output
// (`forge restore` in `scaffold`'s pruning report, `forge fixtures --apply` in three
// seeding messages, `forge derive --help` in the row that answers "what shape is the
// payload"), seven more naming `forge extend`, which `verify`, `request-gap` and
// `surface-kind` all hand back as the fix, and which SKILL.md names as the one repair
// allowed instead of authoring a page by hand. `nocode extend` did not exist.
//
// The rule this holds: **inside a string this skill prints, a command spelled with
// arguments is a command the reader is meant to type, so it has to be one they can.**
// A bare `forge derive` in "Passthrough to `forge derive`" says what this command is made
// of and is left alone — the shape is what separates them, calibrated over this whole
// package at 0 false positives in either direction.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { COMMANDS } from '../scripts/commands.mjs';
import { withTypeableCommands } from '../scripts/lib/typeable-commands.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const NAMES = COMMANDS.map(command => command.name).sort((a, b) => b.length - a.length);
// `forge <name>` followed by at least one argument — `<root>`, `<Entity...>`, `--apply`.
const TICK = String.fromCharCode(96);
const TYPEABLE = new RegExp(
  TICK + 'forge (' + NAMES.join('|') + ')((?: (?:<[^' + TICK + '>]+>|--[a-z-]+))+)' + TICK,
  'gu',
);

// Comments are addressed to whoever maintains this file, not to whoever runs it, and they
// legitimately discuss forge's own commands by forge's own names.
function stringsOnly(source) {
  const noBlocks = source.replace(/\/\*[\s\S]*?\*\//gu, match => '\n'.repeat((match.match(/\n/gu) ?? []).length));
  return noBlocks.split('\n').map(line => (line.trim().startsWith('//') ? '' : line)).join('\n');
}

async function sourceFiles(dir) {
  const found = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...await sourceFiles(full));
    else if (entry.name.endsWith('.mjs')) found.push(full);
  }
  return found;
}

// A bare `forge <name>` with no arguments is usually forge as the *subject* of a sentence
// — "`forge scaffold` refuses that combination", "`forge fixtures` deals from the front",
// "Passthrough to `forge derive`" — which is a true statement about forge and not an
// instruction. But the five worst instances of this defect were bare too ("the waiver is
// the contract: `forge extend` for a missing view or verb"), so shape alone cannot
// separate them: measured over this package, a bare-name ban misfires on 3 of 8 and a
// bare-name pass misses 5 of 5. So the descriptive ones are counted instead, per file,
// and the count is the assertion. A new one has to be argued for here, in a diff, rather
// than added silently — which is the whole difference between the two readings.
const DESCRIPTIVE = new Map([
  ['scripts/commands.mjs', 6],        // "Passthrough to `forge X`" — what each row is made of
  ['scripts/derive-precheck.mjs', 1], // "`forge scaffold` refuses that combination"
  ['scripts/render-app.mjs', 1],      // generated comment: which end of the pool forge deals from
]);
const BARE = new RegExp(TICK + 'forge (' + NAMES.join('|') + ')' + TICK, 'gu');

test('nothing this skill prints tells the reader to type a command only forge can', async () => {
  const files = [...await sourceFiles(path.join(ROOT, 'scripts')), path.join(ROOT, 'nocode.mjs')];
  const offenders = [];
  const bare = new Map();
  for (const file of files) {
    const rel = path.relative(ROOT, file);
    const text = stringsOnly(await readFile(file, 'utf8'));
    for (const match of text.matchAll(TYPEABLE)) {
      offenders.push(`${rel}: ${match[0]} — this CLI spells it ${TICK}nocode ${match[1]}${TICK}`);
    }
    const count = [...text.matchAll(BARE)].length;
    if (count > 0) bare.set(rel, count);
  }
  assert.deepEqual(offenders, [], offenders.join('\n'));
  assert.deepEqual(
    [...bare].sort(), [...DESCRIPTIVE].sort(),
    'a bare `forge <command>` moved, appeared or vanished: if the new one tells the reader '
    + 'to run it, spell it `nocode`; if it says what forge does, add it to DESCRIPTIVE with '
    + 'the sentence it appears in',
  );
});

test('and neither does SKILL.md or a reference, for the repair it names most', async () => {
  // `extend` specifically: SKILL.md's one prohibition ("do not hand-author page files")
  // sends every violation to it, so an unreachable spelling there is the rule with no
  // way to obey it.
  const docs = [path.join(ROOT, 'SKILL.md'),
    ...(await readdir(path.join(ROOT, 'references')))
      .filter(name => name.endsWith('.md'))
      .map(name => path.join(ROOT, 'references', name))];
  for (const doc of docs) {
    const text = await readFile(doc, 'utf8');
    // Across a line break too: SKILL.md wrapped one of these as "`forge\nextend`".
    assert.doesNotMatch(text, /`forge\s+extend/u, `${path.relative(ROOT, doc)} names a command this CLI cannot type`);
  }
});

test('extend is a command, not only a documented repair', async () => {
  assert.ok(COMMANDS.some(command => command.name === 'extend'), 'listed in --help');
  const cli = await readFile(path.join(ROOT, 'nocode.mjs'), 'utf8');
  assert.match(cli, /if \(command === 'extend'\) \{/u, 'and dispatched');
  // forge stops after regenerating the contract because its own flow authors the page
  // next. Here nothing does, so a View added and never re-rendered has no route to it —
  // the same half `restore` learned to run, after a ToC run restored three Views and the
  // landing page still showed one.
  const branch = cli.slice(cli.indexOf("if (command === 'extend') {"));
  const body = branch.slice(0, branch.indexOf("\n  if (command === "));
  assert.match(body, /renderApp/u, 'extend re-renders, or the added View is unreachable');
});

test('forge output is rewritten into commands the reader has, and only where one exists', () => {
  // The real refusal, from `extend` against an unscaffolded root.
  const refusal = 'every command that reads the contract runs after it: `forge scaffold <root>`. '
    + 'If the domain itself is what is wrong, `forge derive <root> --stdin` authors the pack. '
    + '`forge doctor <root>` says which of the two this directory is.';
  const rewritten = withTypeableCommands(refusal);
  assert.match(rewritten, /`nocode scaffold <root>`/u);
  assert.match(rewritten, /`nocode derive <root> --stdin`/u);
  assert.match(rewritten, /`nocode doctor <root>`/u);
  assert.doesNotMatch(rewritten, /`forge /u);

  // `drop` and `reconcile` are forge's and have no nocode command behind them. Renaming
  // them would invent one — worse than leaving a name the reader has to go look up.
  const noCounterpart = 'Run `forge reconcile <root>` for the candidates, then `forge drop <root> <Entity>`.';
  assert.equal(withTypeableCommands(noCounterpart), noCounterpart);

  assert.equal(withTypeableCommands(''), '');
  assert.equal(withTypeableCommands(undefined), undefined);
});

// Free text is only half the surface. forge's own result objects come through `emit`, and
// the field that says what to run next is where forge spells its commands: measured on a
// real run, `brief` returned `next: "forge scaffold <root> — it writes the brief you author
// against"` — the first instruction of every run — and `scaffold`'s `droppedShowcases`
// answered with `forge extend`. Neither sits in backticks, so the free-text rule misses
// both by design.
test('the field that says what to run next says it in this CLI’s spelling', async () => {
  const { withTypeableGuidance, withTypeableJsonLines } = await import('../scripts/lib/typeable-commands.mjs');

  const result = withTypeableGuidance({
    next: 'forge scaffold /tmp/app — it writes the brief you author against.',
    promptScopePruned: { decide: 'forge restore <root> <Entity...> gives back a View.' },
    // `detail` and `why` explain what happened, with forge as the actor doing it. Rewriting
    // those would make this skill claim work it did not do.
    detail: 'forge scaffold refuses that combination with REQUIREMENT_DOMAIN_GAP.',
    why: 'forge derive writes for an unrestricted role.',
    counts: { views: 7 },
  });
  assert.equal(result.next, 'nocode scaffold /tmp/app — it writes the brief you author against.');
  assert.equal(result.promptScopePruned.decide, 'nocode restore <root> <Entity...> gives back a View.');
  assert.match(result.detail, /^forge scaffold refuses/u, 'a statement about forge stays one');
  assert.match(result.why, /^forge derive writes/u);
  assert.deepEqual(result.counts, { views: 7 }, 'and everything else is untouched');

  // `brief` streams forge's stdout instead of emitting an object, so it is rewritten a line
  // at a time — and only where the line really was JSON.
  const stream = '{"status":"ok","next":"forge scaffold /tmp/app"}\n';
  assert.equal(withTypeableJsonLines(stream), '{"status":"ok","next":"nocode scaffold /tmp/app"}\n');
  const notJson = 'resolving pack…\nforge scaffold: database, tRPC API\n';
  assert.equal(withTypeableJsonLines(notJson), notJson, 'a progress line passes through as written');
  assert.equal(withTypeableJsonLines('{"broken": '), '{"broken": ', 'and so does a line that only looks like JSON');
});
