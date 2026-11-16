import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { COMMANDS } from '../scripts/commands.mjs';
import { withReachableFactsCommand } from '../scripts/structures-api.mjs';
import { briefSection, matchSections, sectionsOf } from '../scripts/brief-section.mjs';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { scratchDir } from './paths.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// The header forge writes into every brief. In a forge run `forge` is the CLI; in a nocode
// run it is vendored at `vendor/dajgo-forge/forge.mjs` and nothing on PATH answers to it —
// so this sentence named the one way out of an 11k-token file and could not be followed.
const HEADER = `<!-- 10 sections, ~11,439 tokens.
     Reading this file whole a second time costs that again, on every turn after it.
     One section: \`forge facts <root> --section <name>\` — Rules that do not change · Theme -->

# Forge brief
`;

test('the brief names a command this run can type', () => {
  const rewritten = withReachableFactsCommand(HEADER);
  assert.match(rewritten, /`nocode facts <root> --section <name>`/u);
  assert.doesNotMatch(rewritten, /`forge facts/u);
  // Only the command name moves. The section list, the token count and the warning that
  // makes the header worth reading are the reason it is rewritten rather than replaced.
  assert.match(rewritten, /~11,439 tokens/u);
  assert.match(rewritten, /Rules that do not change · Theme/u);
  assert.equal(rewritten.split('\n').length, HEADER.split('\n').length);
});

test('rewriting twice is rewriting once', () => {
  const once = withReachableFactsCommand(HEADER);
  assert.equal(withReachableFactsCommand(once), once);
});

// A row in the table with no branch behind it is a promise nothing keeps — `nocode.test.mjs`
// holds the whole table to that, and this holds the one row the header now points at.
test('facts is a real command, not just a documented one', async () => {
  assert.ok(COMMANDS.some(command => command.name === 'facts'), 'listed in --help');
  const cli = await readFile(path.join(ROOT, 'nocode.mjs'), 'utf8');
  assert.match(cli, /if \(command === 'facts'\)/u, 'and dispatched');
  // Ahead of the branches that resolve a root and do work, for the same reason `--help` is:
  // it answers a question about a root rather than acting on one.
  assert.ok(cli.indexOf("command === 'facts'") < cli.indexOf("command === 'scaffold'"));
});

test('the row says what it is for, in tokens', () => {
  const facts = COMMANDS.find(command => command.name === 'facts');
  // The reason to reach for it is the cost of not reaching for it. A summary that only said
  // "queries the brief" would not compete with opening the file.
  assert.match(facts.summary, /11k tokens/u);
  assert.match(facts.summary, /100k tokens/u);
  assert.match(facts.summary, /What the scaffold leaves you/u, 'names the sections');
});

// The brief this run actually has, cut where it says it can be cut.
const BRIEF = `# Forge brief

## Rules that do not change

Yours completely.

## What the scaffold leaves you

  useRecords(entity, {query?, fields?}) -> {data: Record[], isLoading}
  useCreateRecord(entity)   -> {create(data), isPending}

## What this renderer ships, beyond the six

  <EmptyState entity compact? />
`;

test('a section comes back without the other nine', async () => {
  const root = await scratchDir('brief-');
  await mkdir(path.join(root, 'forge'), { recursive: true });
  await writeFile(path.join(root, 'forge/brief.md'), BRIEF, 'utf8');

  const one = await briefSection(root, { section: 'What the scaffold leaves you' });
  assert.equal(one.status, 'ok');
  assert.match(one.body, /useCreateRecord\(entity\)/u, 'the hook signatures, which is the point');
  assert.doesNotMatch(one.body, /Yours completely/u, 'and nothing from the other sections');

  // The listing is a comparison, not an index: it exists so the cost of the whole file and
  // the cost of one section are visible side by side.
  const all = await briefSection(root, {});
  assert.equal(all.status, 'ok');
  assert.deepEqual(all.sections.map(s => s.name), sectionsOf(BRIEF).map(s => s.name));
  assert.ok(all.tokens > Math.max(...all.sections.map(s => s.tokens)));
  await rm(root, { recursive: true, force: true });
});

// Returning the first of two matches is how a caller reads the wrong section and concludes
// the brief does not carry the fact — then opens the sources, which is the cost this exists
// to remove.
test('an ambiguous name is refused with the candidates, never guessed', () => {
  const sections = sectionsOf(BRIEF);
  assert.equal(matchSections(sections, 'What').length, 2);
  // An exact name still wins over the substring it is a prefix of.
  assert.deepEqual(
    matchSections(sections, 'what the scaffold leaves you').map(s => s.name),
    ['What the scaffold leaves you'],
  );
  assert.equal(matchSections(sections, 'scaffold leaves').length, 1, '够用的模糊匹配');
});

test('a root with no brief says which command writes one', async () => {
  const root = await scratchDir('brief-');
  const result = await briefSection(root, { section: 'Roles' });
  assert.equal(result.status, 'blocked');
  assert.match(result.detail, /nocode scaffold/u);
  await rm(root, { recursive: true, force: true });
});
