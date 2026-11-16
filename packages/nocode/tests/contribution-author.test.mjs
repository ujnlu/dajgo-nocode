import assert from 'node:assert/strict';
import test from 'node:test';
import { contributionAuthor } from '../template-fragment/structures/contribution-author.ts';

test('seed and unrecognized audit actors do not become public contribution authors', () => {
  assert.equal(contributionAuthor([{ action: 'seed-initial-data', actor: { role: null, label: 'System' } }]), undefined);
  assert.equal(contributionAuthor([{ action: 'create', actor: { role: null, label: 'System' } }]), undefined);
});

test('recognized role identities remain visible, including a legitimately named System account', () => {
  assert.equal(contributionAuthor([{ action: 'create', actor: { role: 'teacher', label: 'Professora Ana' } }]), 'Professora Ana');
  assert.equal(contributionAuthor([{ action: 'create', actor: { role: 'reviewer', label: 'System' } }]), 'System');
});

test('empty history and later editors are not substituted for an unknown original author', () => {
  assert.equal(contributionAuthor(undefined), undefined);
  assert.equal(contributionAuthor([]), undefined);
  assert.equal(contributionAuthor([{ action: 'create', actor: { role: null, label: 'System' } },
    { action: 'update', actor: { role: 'admin', label: 'Administrador' } }]), undefined);
});
