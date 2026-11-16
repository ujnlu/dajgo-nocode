import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../bench/flows.mjs', import.meta.url), 'utf8');

test('bench flows use the collector role activator when a protected app has no switcher', () => {
  assert.match(source, /activateRole: activateContractRole/u);
  assert.match(source, /loadEvalCredentials: loadContractEvalCredentials/u);
  assert.match(source, /await loadContractEvalCredentials\(appRoot\)/u);
  assert.match(source,
    /if \(activateContractRole\)[\s\S]{0,300}activateContractRole\(page, roleId\)/u);
  assert.doesNotMatch(source,
    /root\.locator\(`\[data-role-option="\$\{roleId\}"\]`\)/u);
});
