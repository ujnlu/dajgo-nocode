import test from 'node:test';
import assert from 'node:assert/strict';
import { projectContract } from '../scripts/open-shell.mjs';
import { payloadHelp } from '../scripts/payload-help.mjs';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

// Per-field write authority does not exist in this contract, and a delivered fitness
// console showed what that costs: 教练评语 and 教练反馈 sat on the form a *client* submits a
// training video with, and the acceptance review filed it as 「客户上传表单暴露"教练评语"
// "教练反馈"等字段，权限模型错误」.
//
// It cannot be inferred, and the attempt is the argument for declaring it: on that entity
// `question`（客户提问）and `coachFeedback`（教练评语）are the same type, the same
// optionality and the same shape, so any rule that dropped one would drop the other. A
// heuristic was measured before this key was added -- "the field label names a declared
// role" -- over all 416 packs: 10 hits on 1,453 entities, 8 of them noise.
test('filledBy survives the contract projection', () => {
  const projected = projectContract({
    app: {
      entities: [{
        name: 'Submission',
        label: '提交',
        fields: [
          { name: 'video', label: '视频', type: 'file', required: true },
          { name: 'question', label: '客户提问', type: 'longText' },
          { name: 'coachFeedback', label: '教练评语', type: 'longText', filledBy: 'coach' },
        ],
      }],
      roles: { defaultRole: 'coach', roles: { coach: { access: '*' } } },
      views: [{ id: 'submissions', type: 'EntityList', title: '提交', entity: 'Submission' }],
    },
  });
  const fields = projected.entities[0].fields;
  const byName = Object.fromEntries(fields.map(field => [field.name, field]));
  assert.equal(byName.coachFeedback.filledBy, 'coach',
    'the declaration is dropped by the projection, which rebuilds fields key by key');
  // The two fields it must not spread to.
  assert.equal(byName.question.filledBy, undefined);
  assert.equal(byName.video.filledBy, undefined);
});

// A key nothing documents is a key nobody writes. `derive --help` is the one thing the
// authoring turn reads, and the payload shape line is what it reads first.
test('the payload help documents it where the author is looking', () => {
  const help = payloadHelp('derive');
  assert.match(help.shape, /filledBy\?/u, 'the shape line does not carry the key');
  assert.ok(help.filledBy, 'the key has no entry of its own');
  assert.match(help.filledBy, /update form still shows it/u,
    'the entry does not say where the field goes instead');
});

// The projection emits the key; the template's own `FieldContract` never declared it, and
// `contract.ts` is typed against that. So a payload using a documented key produced a
// generated app that does not typecheck -- TS2353 `'filledBy' does not exist in type
// 'FieldContract'`, once per field, twelve of them on a delivered barber-booking console.
// The repair from inside that app is editing `client/src/business/types.ts`, which the
// next scaffold rewrites, so it comes back on every rebuild until it is fixed here.
//
// Asserted against the template source rather than by running `tsc`: this repo has no
// TypeScript, and what actually broke is one missing line in one type.
test('the template type declares every key the projection writes onto a field', () => {
  const types = readFileSync(
    path.join(here, '../templates/web-db-user/client/src/business/types.ts'), 'utf8');
  const contract = types.slice(
    types.indexOf('export type FieldContract'),
    types.indexOf('};', types.indexOf('export type FieldContract')));
  for (const key of ['filledBy', 'generatedOnCreate', 'optionLabels']) {
    assert.match(contract, new RegExp(`readonly ${key}\\?:`, 'u'),
      `FieldContract does not declare \`${key}\`, so a contract.ts carrying it fails tsc`);
  }
});
