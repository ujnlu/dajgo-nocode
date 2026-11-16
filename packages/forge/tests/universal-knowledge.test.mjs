import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { readIndex } from '../scripts/lib/assets.mjs';
import { UNIVERSAL_KNOWLEDGE, isUniversalKnowledge } from '../scripts/universal-knowledge.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const packsDir = path.join(here, '..', 'precomputed', 'packs');

// The one way this list can be wrong, and it is not "too short". A sentence naming a
// pack's own view, entity, role or rule id reads as industry knowledge and is not: hoist
// it and every product built from any pack is told about `首页`, `admin` or
// `rule_AuditLog_assign_current_user`. That is the same defect the hoist exists to fix,
// pointed the other way -- so the rules that drew the line are run here rather than
// trusted to have been applied correctly once.
const PACK_SPECIFIC = [
  [/^角色 \S+ 的职责与可见范围/u, 'a role as the subject'],
  [/^\S+ 是已声明的业务身份/u, 'a role as the subject'],
  [/^\S+ ?承担与其职责相符/u, 'a role as the subject'],
  [/^\S+ ?的权限应由业务合同执行/u, 'a role as the subject'],
  [/is a declared application role/u, 'a role as the subject'],
  [/的授权覆盖 \d+ 类业务对象/u, "a count from one pack's contract"],
  [/has explicit grants for \d+ business objects/u, "a count from one pack's contract"],
  [/覆盖 \d+ 个(实体|对象)/u, "a count from one pack's contract"],
  [/(切换|已声明|模板角色包括|声明角色包括|以) ?[A-Za-z_]+、[A-Za-z_]+/u, "one pack's role list"],
  [/\brule_[A-Za-z_]+/u, 'a rule id'],
  [/[“"][^”"]{1,24}[”"]/u, 'a quoted view, entity or rule name'],
  [/[一-鿿][：:]?\s*[A-Za-z][A-Za-z ,.'-]{18,}/u, 'Chinese glued to untranslated English'],
  [/应采用[A-Za-z]/u, 'Chinese glued to untranslated English'],
  [/^当前模板/u, "a statement about one pack's own contract"],
];

test('nothing hoisted names a pack of its own', () => {
  const named = [];
  for (const key of UNIVERSAL_KNOWLEDGE) {
    const [section, text] = key.split(' :: ');
    if (section === 'designGuidance.visualDirection') {
      named.push(`${section}: typography is a per-pack decision`);
      continue;
    }
    for (const [pattern, why] of PACK_SPECIFIC) {
      if (pattern.test(text)) { named.push(`${why} — ${text.slice(0, 60)}`); break; }
    }
  }
  assert.equal(named.length, 0, `hoisted sentences that belong to one pack:\n  ${named.join('\n  ')}`);
  assert.ok(UNIVERSAL_KNOWLEDGE.size > 50, `the list is ${UNIVERSAL_KNOWLEDGE.size}, which is not a hoist`);
});

// The other direction: a sentence only earns the invariant by being said in many packs.
// One said twice is a coincidence, and hoisting it would state a single pack's opinion
// as a rule for all of them.
test('everything hoisted was said by many packs, not by two', async () => {
  const packsPerSentence = new Map();
  for (const row of await readIndex('manus-knowledge-index.jsonl')) {
    if (!row.industryPack) continue;
    const key = `${row.section} :: ${row.text}`;
    if (!UNIVERSAL_KNOWLEDGE.has(key)) continue;
    if (!packsPerSentence.has(key)) packsPerSentence.set(key, new Set());
    packsPerSentence.get(key).add(row.industryPack);
  }

  const thin = [];
  for (const key of UNIVERSAL_KNOWLEDGE) {
    const count = packsPerSentence.get(key)?.size ?? 0;
    if (count < 15) thin.push(`${count} packs — ${key.split(' :: ')[1].slice(0, 56)}`);
  }
  assert.equal(thin.length, 0, `hoisted on too little evidence:\n  ${thin.join('\n  ')}`);
});

// And the hoist has to have actually happened on both sides, or the corpus carries the
// rules the invariant also states -- two copies, free to drift, which is the state this
// whole change exists to leave.
test('no shipped pack still carries a sentence the invariant now states', async () => {
  const left = [];
  let facts = 0;
  for (const name of (await readdir(packsDir)).filter(file => file.endsWith('.json'))) {
    const bundle = JSON.parse(await readFile(path.join(packsDir, name), 'utf8'));
    for (const row of bundle.knowledge ?? []) {
      facts += 1;
      if (isUniversalKnowledge(row.section, row.text)) left.push(`${bundle.pack}: ${row.text.slice(0, 50)}`);
    }
  }
  assert.equal(left.length, 0, `still duplicated in packs:\n  ${left.slice(0, 6).join('\n  ')}`);
  assert.ok(facts > 15_000, `the corpus is ${facts} facts, which is too few to have survived the filter`);
});
