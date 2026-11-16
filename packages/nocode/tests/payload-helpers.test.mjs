// `references/payload-helpers.mjs` is copied into the authoring script the model writes
// before `derive`. That script is model-authored every run, and the line after
// `writeDomain(...)` was where a 2026-09-08 delivery died: a hand-written summary
// `console.log(..., roles.length, 'roles')` referenced a `roles` that only existed inside the
// domain literal — ReferenceError after the file was written, so the `&& nocode payload-lint`
// behind it never ran. `writeDomain` now prints the summary itself, off the written object,
// and the doc tells the author to end the script there. These tests pin both halves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rm, readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeDomain, summarizeDomain, entity, text, status, listView, grants }
  from '../references/payload-helpers.mjs';
import { scratchDir } from './paths.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

function sampleDomain() {
  const Ticket = entity('Ticket', '工单', [
    text('title', '标题', { required: true }),
    status('state', '状态', [['待处理', 'pending'], ['已完成', 'positive']]),
  ]);
  return {
    name: '工单台',
    locale: 'zh-CN',
    entities: [Ticket],
    views: [listView(Ticket, { group: '工单' })],
    roles: [
      { id: 'admin', label: '管理员', permissions: grants(['Ticket']) },
      { id: 'agent', label: '客服', permissions: grants(['Ticket'], ['read', 'update']) },
    ],
    defaultRole: 'agent',
  };
}

test('writeDomain prints the summary off the written object, so the script needs no trailing log', async () => {
  const dir = await scratchDir('payload-helpers-');
  const out = path.join(dir, 'domain.json');

  const lines = [];
  const orig = console.log;
  console.log = (...args) => lines.push(args.join(' '));
  let written;
  try {
    written = writeDomain(sampleDomain(), out);
  } finally {
    console.log = orig;
  }

  assert.equal(lines.length, 1, 'exactly one summary line');
  assert.equal(lines[0], `${out} written: 1 entities, 1 views, 2 roles, 1 navigation`);
  const onDisk = JSON.parse(await readFile(out, 'utf8'));
  assert.equal(onDisk.roles.length, 2);
  assert.equal(onDisk.navigation[0].group, '工单');
  assert.equal(summarizeDomain(written, out), lines[0], 'summary is a pure function of the return value');
  await rm(dir, { recursive: true, force: true });
});

test('summary tolerates a payload without roles or navigation instead of throwing after the write', () => {
  assert.equal(
    summarizeDomain({ entities: [{}], views: [] }, 'domain.json'),
    'domain.json written: 1 entities, 0 views, 0 roles, 0 navigation',
  );
});

test('the helper header and derive-payload doc both say the script ends at writeDomain', () => {
  const helper = readFileSync(path.join(HERE, '..', 'references', 'payload-helpers.mjs'), 'utf8');
  const doc = readFileSync(path.join(HERE, '..', 'references', 'derive-payload.md'), 'utf8');
  for (const [name, text] of [['payload-helpers.mjs', helper], ['derive-payload.md', doc]]) {
    // assert.ok over a boolean, not assert.match: a miss must not paste 13,000 words into the report.
    assert.ok(/不要[\s\S]{0,60}console\.log/.test(text), `${name} tells the author not to add a trailing console.log`);
    assert.ok(/roles/.test(text), `${name} names the variable that broke the chain`);
  }
});
