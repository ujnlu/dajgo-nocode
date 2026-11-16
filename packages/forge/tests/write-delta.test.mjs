// What a write did to the values it was given, as something the running app says out loud.
//
// `manus_audit` records the row that was stored. That answers "what is there now" and not
// "what happened to what I sent", and the gap between those two is where a whole class of
// defect lives silently — the request succeeds, the page re-renders, and the only evidence
// is a value nobody typed. Three real ones:
//
//   - a `record_created` workflow resolving `$record.id` before the id existed wrote
//     `slug: null` over an operator's `slug: 'joao'`; found by a hand-written probe,
//     because nothing in the product would say it;
//   - an acceptance review of a banquet console reported 「"订金类型"显示为 ¥2,830」 — a
//     value in a field it does not belong to, with no way to see where it came from;
//   - `normalizeData` drops every key the entity does not declare, so a misspelled field
//     from a form or an import is lost with no error anywhere.
//
// Measured on a scaffolded app, creating with `slug: 'liu2'` and one misspelled key:
//
//   MANUS_WRITE_DELTA {"kind":"create","entity":"MemorialDeceased","recordId":"9240bd2b…",
//     "dropped":["拼错的字段"],"rewritten":[{"field":"slug","sent":"liu2","stored":"9240bd2b…"}],
//     "filled":["qrCodeUrl"]}
//
// Asserted here as source, because `repository.ts` imports a per-app `./plan` and cannot be
// loaded from the template. The two things that can rot are the *call sites* — a delta
// computed and never reported is the same as no delta — and the production guard, since the
// line carries submitted values that on a real tenant are somebody's name or contract
// amount.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const REPOSITORY = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../shared/ProviderAdapters/local-sqlite/server/manus-domain/repository.ts',
);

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

test('both writes report what they did to the values they were given', async () => {
  const source = await readFile(REPOSITORY, 'utf8');
  for (const method of ['create', 'update']) {
    assert.match(methodBody(source, method), /reportWriteDelta\(/u,
      `${method} stores its data without reporting what it changed, so the delta is invisible again`);
  }
});

test('the delta never leaves development', async () => {
  const source = await readFile(REPOSITORY, 'utf8');
  const body = source.slice(source.indexOf('function reportWriteDelta'));
  assert.match(body.slice(0, body.indexOf('\n}')), /NODE_ENV !== 'development'[\s\S]{0,40}return;/u,
    'the line carries submitted values and would print them on a real tenant');
});
