// `assignment` 规则盖到关系列上 —— create 每次都被服务端拒，而静态门全绿。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { derivePrecheck } from '../scripts/derive-precheck.mjs';
import { scratchDir } from './paths.mjs';

async function emptyRoot() {
  const root = await scratchDir('nocode-assign-');
  await mkdir(path.join(root, 'forge'), { recursive: true });
  await writeFile(path.join(root, 'forge/user-prompt.md'), '事件管理系统。员工提交事件，安全官员审查。');
  return root;
}

const base = {
  name: 'حوادث',
  entities: [{
    name: 'Incident',
    label: 'البلاغات',
    primaryField: 'referenceNo',
    fields: [
      { name: 'referenceNo', label: 'الرقم', type: 'text', required: true },
      { name: 'reporter', label: 'المبلّغ', type: 'relation', relationEntity: 'Employee' },
      { name: 'ownerId', label: 'المالك', type: 'text' },
    ],
  }, {
    name: 'Employee',
    label: 'المستخدمون',
    primaryField: 'fullName',
    fields: [{ name: 'fullName', label: 'الاسم', type: 'text', required: true }],
  }],
};

const findingIn = findings => findings.find(item => item.code === 'NOCODE_ASSIGNMENT_STAMPS_RELATION');

test('盖到关系列上的 $user.id 是 block —— 服务端 create 会答 reference is unavailable', async () => {
  const root = await emptyRoot();
  const payload = {
    ...base,
    rules: { assignment: { 'stamp-reporter': {
      type: 'assignment', entity: 'Incident', roles: ['reporter'],
      effect: { set: { reporter: '$user.id' } },
    } } },
  };
  const finding = findingIn(await derivePrecheck(root, JSON.stringify(payload)));
  assert.ok(finding, '这条规则必须被报出来');
  assert.equal(finding.severity, 'block');
  assert.equal(finding.rules[0].field, 'reporter');
  assert.equal(finding.rules[0].target, 'Employee');
});

test('盖到平铺列上的同一条规则不报 —— `assignment` 的例子写的就是 ownerId', async () => {
  const root = await emptyRoot();
  const payload = {
    ...base,
    rules: { assignment: { 'stamp-owner': {
      type: 'assignment', entity: 'Incident', roles: ['reporter'],
      effect: { set: { ownerId: '$user.id' } },
    } } },
  };
  assert.equal(findingIn(await derivePrecheck(root, JSON.stringify(payload))), undefined);
});

test('目标实体是某个角色的 subject 时降为 warn —— 那种产品里 actor.id 真的是那张表的一行', async () => {
  const root = await emptyRoot();
  const payload = {
    ...base,
    roles: { roles: { reporter: { label: 'مخوّل', subject: { entity: 'Employee', roleField: 'role' },
      entities: { Incident: { read: true, create: true } } } } },
    rules: { assignment: { 'stamp-reporter': {
      type: 'assignment', entity: 'Incident', roles: ['reporter'],
      effect: { set: { reporter: '$user.id' } },
    } } },
  };
  const finding = findingIn(await derivePrecheck(root, JSON.stringify(payload)));
  assert.ok(finding);
  assert.equal(finding.severity, 'warn');
  assert.match(finding.note, /subject/u);
});
