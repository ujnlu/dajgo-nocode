import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gapFromBrief, gapNote, recordRequestGap, readRequestGap, clearRequestGap } from '../scripts/request-gap.mjs';
import { scratchDir } from './paths.mjs';

// `brief` says what the pack cannot hold, to stdout, and `scaffold` is a separate process
// that never saw it. Measured cost of that gap: a pet-boarding product shipped with one
// entity because 照护服务/房间照片/照护说明 were named and unread.
test('a brief that names unmapped terms becomes a finding on disk', async () => {
  const root = await scratchDir('gap-');
  const stdout = JSON.stringify({
    status: 'ok',
    packs: ['toc/toc-book-stay-pet-boarding'],
    coverage: { ratio: 0.57 },
    REQUEST_GAP: '5 term(s) in the request have no entity, field or view in this pack, '
      + 'so the product will not hold them: 照护服务、房间照片、照护说明',
  });
  const gap = await recordRequestGap(root, stdout);
  assert.equal(gap.pack, 'toc/toc-book-stay-pet-boarding');
  assert.equal(gap.coverage, 0.57);
  assert.equal(gap.findings.length, 1);
  assert.match(gap.findings[0].detail, /照护服务/u);

  const onDisk = JSON.parse(await readFile(path.join(root, 'forge/request-gap.json'), 'utf8'));
  assert.deepEqual(onDisk, gap, 'what scaffold reads is what brief said');
  await rm(root, { recursive: true, force: true });
});

// The half that keeps a stale finding from outliving the thing it described: `brief` is
// re-runnable, and re-running it after authoring a local pack is a documented way to close
// the gap. A clean brief must clear the file, not leave the previous run's terms behind.
test('a clean brief clears a finding an earlier one left', async () => {
  const root = await scratchDir('gap-');
  await recordRequestGap(root, JSON.stringify({ REQUEST_GAP: 'terms: 照护服务、房间照片' }));
  assert.ok(await readRequestGap(root), 'recorded');
  await recordRequestGap(root, JSON.stringify({ status: 'ok', packs: ['toc/x'] }));
  assert.equal(await readRequestGap(root), null, 'a brief with no finding leaves none behind');
  await rm(root, { recursive: true, force: true });
});

// Nothing forge did not say. The detail is forge's own sentence, verbatim, so the terms
// scaffold shows and the terms brief printed cannot drift apart.
test('a brief with nothing to report writes nothing', async () => {
  assert.equal(gapFromBrief({ status: 'ok', packs: ['toc/x'] }), null);
  assert.equal(gapFromBrief(null), null);
  assert.equal(gapFromBrief('not an object'), null);
});

// `underCovers` carries its candidates through, because they are what `brief.mjs` says to
// read to tell the two causes apart: interface words mean a verbose prompt, business
// records mean a wrong pack.
test('underCovers travels with the candidates that explain it', () => {
  const gap = gapFromBrief({
    underCovers: { reason: 'the prompt names none of this pack\'s entities', candidates: ['餐厅', '预订', '顾客'] },
  });
  assert.equal(gap.findings[0].signal, 'underCovers');
  assert.deepEqual(gap.findings[0].candidates, ['餐厅', '预订', '顾客']);
});

// Reported, never refused. A refusing version was built and removed after ten ordinary ToC
// requests were run through the real resolver and eight tripped it — three of them on whole
// unsplit phrases (顾客在线预订餐桌) that can never appear in a pack's vocabulary. A gate
// firing on 80% of ordinary traffic is friction with no signal in it.
//
// Asserted as a property of the note rather than as a comment: the shape must carry no
// refusal, no exit code and no escape flag, because any of those coming back means the
// calibration was forgotten.
test('the finding is reported and never gates', async () => {
  const note = gapNote({ findings: [{ signal: 'REQUEST_GAP', detail: 'terms: 照护服务' }] });
  assert.ok(note.signals, 'the terms travel');
  assert.equal(note.status, undefined, 'a note is not a status');
  assert.equal(note.code, undefined, 'a note carries no blocking code');
  // Shape, not prose — the note's own text says the words "not refused", so grepping it
  // for `refus` fails on its own explanation. What must be absent is the machinery: a
  // status, a blocking code, and an escape flag to get past one.
  assert.deepEqual(
    Object.keys(note).filter(key => ['status', 'code', 'blockers', 'stage'].includes(key)),
    [],
    'a note carries none of the fields a caller branches on to stop',
  );
  assert.doesNotMatch(JSON.stringify(note), /accept-gap/u,
    'no escape flag, because there is nothing to escape');

  // And the source itself keeps the calibration, since that is the only thing standing
  // between this and a well-meaning reinstatement of the gate.
  const source = await readFile(new URL('../scripts/request-gap.mjs', import.meta.url), 'utf8');
  assert.match(source, /eight of ten|eight tripped/u, 'the 8-of-10 measurement stays written down');
  assert.match(source, /顾客在线预订餐桌/u, 'and the false positive that explains why');
});

// ── E1: one photo pool, several catalogues ─────────────────────────────────────────
//
// `seedFloorFor`'s photo supply is per entity, and a pool is not. Measured on a derived
// pet-boarding product with three photographed entities — 寄养房型, 照护服务, 寄养宠物档案 —
// all three resolving to the same six-photo 宠物 tag: each cleared a floor of 3, the page
// needed nine photographs, and two catalogues rendered the *same three dogs* on one screen.
//
// Dealing cannot answer it (a cross-entity used-set was tried in `dealPhotoStarts` and
// changed no arrangement — nine over six must repeat), so the ceiling is on the count.
test('a contended photo pool caps a catalogue rather than repeating its photographs', async () => {
  const { recordCountFor, setPhotoContenders } = await import('../scripts/fixtures.mjs');
  const entity = {
    entity: 'RoomType', label: '寄养房型', identityField: 'name', expectedStates: [],
  };
  const fields = [
    { name: 'name', label: '房型名称', type: 'text' },
    { name: 'photo', label: '房间照片', type: 'image' },
    { name: 'note', label: '房型说明', type: 'longText' },
  ];
  const supply = { language: 'zh', productText: '宠物寄养' };

  setPhotoContenders([['RoomType', 1]]);
  const alone = recordCountFor(entity, fields, null, supply);
  // 6, not 3: 房型 gained a name family, so the count is now bounded by the photo pool
  // rather than by 「寄养房型4号」. That is the point of this ceiling — the two supplies are
  // independent and the smaller one decides.
  const { openValueSupply } = await import('../scripts/fixtures.mjs');
  assert.equal(alone, Math.min(6, openValueSupply(entity, fields, supply, 6)),
    'the only entity on a pool takes what its names, its values and its photographs allow');

  setPhotoContenders([['RoomType', 3]]);
  const shared = recordCountFor(entity, fields, null, supply);
  assert.ok(shared < alone, 'three entities on one pool cannot each take three photographs');
  assert.ok(shared >= 2, 'and a catalogue of one reads worse than a repeat');

  // The floor under the ceiling: a pool that cannot give every contender two yields, and
  // the repeat stands — the same answer `dealPhotoStarts` gives when every rotation is
  // contested.
  setPhotoContenders([['RoomType', 99]]);
  assert.equal(recordCountFor(entity, fields, null, supply), 2, 'never below two');

  // A lifecycle outranks a photograph: one record per state or the board ships an empty
  // column, and an empty column is a defect where a repeated photograph is a blemish.
  const staged = { ...entity, expectedStates: ['待确认', '已联系', '已预约', '已取消'] };
  setPhotoContenders([['RoomType', 3]]);
  assert.equal(recordCountFor(staged, fields, null, supply), 4,
    'a state machine keeps every state seeded whatever the pool costs');
  setPhotoContenders([]);
});
