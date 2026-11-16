// 「准备去签」不是签:同一台状态机上两条边含同一个词根,准备那一条到的状态还留着签名边。
// 而签名人是名字,不是 `account:Employee:…` 这个账号句柄。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

const FILE = new URL('../../shared/ProviderAdapters/local-sqlite/server/manus-domain/repository.ts', import.meta.url);
const bodyOf = async () => {
  const source = await readFile(FILE, 'utf8');
  return source.slice(source.indexOf('Signature transitions should leave durable signer evidence'), source.indexOf('const data: Record<string, unknown> = structuredClone({'));
};

test('a readiness edge does not stamp: the stamp needs the destination to have no outgoing signature edge', async () => {
  const body = await bodyOf();
  assert.match(body, /const destinationStillSigns = machine\.transitions\.some\(edge =>\s*edge\.from\.includes\(to\) && looksLikeSignature\(String\(edge\.label \?\? edge\.to\)\)\)/u);
  assert.match(body, /if \(looksLikeSignature\(transitionLabel\) && !destinationStillSigns\)/u);
  assert.doesNotMatch(body, /if \(\/sign\|/u, 'the bare substring test on the label alone is gone');
});

test('the stamped signer is the bound row identity, falling back to the actor id', async () => {
  const body = await bodyOf();
  assert.match(body, /const signerName = actor\.subjectIdentity \?\? actor\.id;/u);
  assert.match(body, /declared\.has\('signerName'\) && isMissingRequiredValue\(transitionInput\.signerName\)/u,
    'a signer the product collected itself is never overwritten');
});
