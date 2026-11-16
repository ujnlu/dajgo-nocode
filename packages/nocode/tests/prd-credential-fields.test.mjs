import assert from 'node:assert/strict';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { prdEntities } from '../scripts/prd-payload.mjs';
import { sharedFile } from './paths.mjs';

const { passcodeFieldOf } = await import(pathToFileURL(await sharedFile(
  'ProviderAdapters/local-sqlite/server/manus-domain/account-sign-in.ts',
)));
const names = ['password', 'initialPassword', 'loginPasscode', 'passwd', 'pwd', '密码', '密碼', '登录口令'];
function fieldOf(label) {
  return prdEntities(`### Account · \`entity-account\`

| 字段 | 类型 | 必填 |
|---|---|---|
| ${label} | string | 是 |
`)[0].fields[0];
}
for (const name of names) {
  test(`PRD protects the credential vocabulary already recognized by login: ${name}`, () => {
    const field = fieldOf(name);
    const runtime = { ...field, name: field.name ?? 'credential' };
    assert.equal(passcodeFieldOf({ fields: [runtime] }), runtime.name);
    assert.equal(field.sensitive, true, 'login and PRD credential protection disagree');
  });
}
for (const name of ['phone', 'postalCode', 'description', 'quantity', 'accessCode']) {
  test(`PRD keeps non-credential field readable: ${name}`, () => {
    assert.notEqual(fieldOf(name).sensitive, true);
  });
}
