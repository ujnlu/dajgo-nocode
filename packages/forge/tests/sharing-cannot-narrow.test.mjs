import test from 'node:test';
import assert from 'node:assert/strict';
import { predictableRefusals } from '../scripts/derive-domain.mjs';

// `sharing` widens; it never narrows. `repository.ts` asks the role's own grant first and a
// rule can only add to what that grant allows -- so a role holding `read: true` plus a
// sharing rule scoping its read to its own row reads every row, and the contract says two
// different things about who may see what.
//
// A delivered fitness console shipped exactly that pair. Its `client` read all six clients
// with their states, renewal dates and the coach's private notes, and every submission form
// drew a relation select over all of them, so a client could file a training video as
// somebody else. The review filed both:「客户越权访问」and「客户可以替其他客户提交内容 ...
// 构成严重的对象级权限漏洞」. Both are decidable from the payload, before anything is built.
const payload = (grantRead, ruleRoles = ['client']) => ({
  entities: [
    { name: 'Client', label: '客户', fields: [{ name: 'fullName', label: '姓名', type: 'text' }] },
    {
      name: 'Submission',
      label: '提交',
      fields: [
        { name: 'note', label: '备注', type: 'text' },
        { name: 'client', label: '客户', type: 'relation', relationEntity: 'Client' },
      ],
    },
  ],
  roles: {
    defaultRole: 'coach',
    roles: {
      coach: { entities: { Client: { read: true, create: true, update: true, delete: true } } },
      client: { entities: { Client: { read: grantRead }, Submission: { read: true, create: true } } },
    },
  },
  actions: [{ id: 'a', label: 'A', entity: 'Submission', type: 'update_record' }],
  rules: {
    sharing: {
      'client-own-record': {
        type: 'sharing',
        entity: 'Client',
        roles: ruleRoles,
        actions: ['read'],
        condition: 'record.email == user.email',
      },
    },
  },
});

const refusalsFor = body => predictableRefusals(body);

test('a sharing rule that cannot narrow an unconditional grant blocks', () => {
  const report = refusalsFor(payload(true));
  const block = report.blocks.find(entry => entry.rule === 'sharing-cannot-narrow');
  assert.ok(block, 'the no-op sharing rule is accepted in silence');
  assert.equal(block.entity, 'Client');
  assert.match(block.note, /client already holds/u, 'the block does not name the grant that wins');
  // The repair has to name the form the server actually enforces, and the trap beside it:
  // the runtime resolves `user.id` and reads any other actor field as a literal string, so
  // `record.email == user.email` never matches anything even where a rule would apply.
  assert.match(block.decide, /record\.ownerId == user\.id/u);
  assert.match(block.decide, /user\.email/u, 'the unresolvable actor field is not named');
});

// The rule is about the *pair*, not about sharing rules in general: a role with no grant of
// its own is exactly what `sharing` is for, and blocking that would break the mechanism.
test('a sharing rule over a role that holds no grant is left alone', () => {
  const report = refusalsFor(payload(undefined, ['visitor']));
  assert.equal(report.blocks.find(entry => entry.rule === 'sharing-cannot-narrow'), undefined);
});

// And a grant already written as a row scope is the answer this block asks for, so it must
// not then be reported as the problem.
test('a row-scoped grant beside its rule is not the defect', () => {
  const report = refusalsFor(payload('record.ownerId == user.id'));
  assert.equal(report.blocks.find(entry => entry.rule === 'sharing-cannot-narrow'), undefined);
});
