// A required upload column in the generated CRUD probe must carry a storable data URL:
// `upload-values.ts` refuses a bare string with 「主图 的 data URL 无效」, and the product-tests
// gate then fails every app whose entity declares a required image. Measured on a marketplace.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { domainBehaviourModule, probeUploadDataUrl } from '../../shared/scripts/compile-database-provider.mjs';

const plan = () => ({
  entities: [{ name: 'Product', primaryField: 'title', fields: [
    { name: 'title', sourceType: 'text', logicalType: 'text', nullable: false },
    { name: 'photo', sourceType: 'image', logicalType: 'image', nullable: false },
    { name: 'manual', sourceType: 'file', logicalType: 'file', nullable: false },
  ] }],
  policies: [{ kind: 'role', id: 'seller', definition: { access: '*' } }],
  stateMachines: [],
});

test('a required image or file probe is a data URL with a name, a signature and its own digest', () => {
  const source = domainBehaviourModule(plan());
  assert.doesNotMatch(source, /"photo": 'domain-behaviour-probe'/u);
  assert.match(source, /"photo": "data:image\/png;name=probe\.png;sha256=[0-9a-f]{64};base64,/u);
  assert.match(source, /"manual": "data:text\/plain;name=probe\.txt;sha256=[0-9a-f]{64};base64,/u);
  const image = probeUploadDataUrl('image');
  const bytes = Buffer.from(image.slice(image.indexOf(';base64,') + 8), 'base64');
  assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', 'a real PNG signature');
  assert.equal(image.match(/sha256=([0-9a-f]{64})/u)[1], createHash('sha256').update(bytes).digest('hex'));
});
