// `$record.id` has to be answerable at the moment creation asks it.
//
// A pack that derives a field from the record itself on creation writes
// `{"type":"update_record","values":{"slug":"$record.id"}}` under a `record_created`
// trigger. `workflowValue` resolves `$record.*` against the record it is handed, and on
// creation that was the *input* -- which has no id, because `create` minted one only
// after `prepareCreateData` had already run. `?? null` then wrote null over whatever the
// operator had typed.
//
// Measured at the entry point on a scaffolded digital memorial, calling
// `domainRepository.create` with `slug: 'joao'`:
//
//     before   OUTCOME slug= null            qr= null
//     after    OUTCOME slug= "5bce5539-…"    qr= "5bce5539-…"
//
// So every memorial created through the product had no link identifier, the form's slug
// box discarded its input, and the per-memorial URL the request asked for could never
// resolve. Only the ordering moved: the id is the same value either way.
//
// This is an ordering assertion and it is scoped to `create`'s own body, because the
// failure is not "the file never mentions recordId" -- it is "the id is minted after the
// data that needs it". A file-wide grep would stay green through exactly that regression.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const REPOSITORY = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../shared/ProviderAdapters/local-sqlite/server/manus-domain/repository.ts',
);

/** One method's body out of the `domainRepository` object literal, by brace depth. */
function methodBody(source, name) {
  const start = source.indexOf(`\n  ${name}(`);
  assert.notEqual(start, -1, `${name} is not a method of domainRepository any more`);
  let depth = 0;
  for (let i = source.indexOf('{', start); i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}' && (depth -= 1) === 0) return source.slice(start, i + 1);
  }
  throw new Error(`${name} has no closing brace`);
}

test('create mints the record id before it prepares the data that may reference it', async () => {
  const source = await readFile(REPOSITORY, 'utf8');
  const entry = methodBody(source, 'create');
  assert.match(entry, /aggregateMutation\(entityName, undefined, input, \(\) => this\.createRecord\(entityName, input, actor\)\)/u,
    'the public create entry must retain aggregate coordination and delegate the original input');
  const body = methodBody(source, 'createRecord');
  const mint = body.indexOf('const recordId =');
  const prepare = body.indexOf('prepareCreateData(');
  assert.notEqual(mint, -1, 'create no longer mints a record id of its own');
  assert.notEqual(prepare, -1, 'create no longer calls prepareCreateData');
  assert.ok(mint < prepare,
    'create prepares its data before minting the id, so `$record.id` resolves to null again');
  // And the id has to actually reach the call, not merely exist above it. The argument
  // list is taken whole rather than by a fixed window: a comment inside it is ordinary,
  // and a window is the kind of bound that fails on the code being explained rather than
  // on the code being wrong.
  const args = body.slice(prepare, body.indexOf(');', prepare));
  assert.match(args, /(?:^|[\s,])recordId\b/u,
    'the minted id is not passed to prepareCreateData, so nothing can resolve `$record.id`');
});

test('create-time workflow values resolve against the pending id', async () => {
  const source = await readFile(REPOSITORY, 'utf8');
  const body = source.slice(source.indexOf('export function applyCreateWorkflowValues'));
  assert.match(body.slice(0, body.indexOf('\n}')), /withPendingId\(result\)/u,
    'update_record values no longer resolve against the pending id');
});
