// 译表只写了文档列出的那四格 —— 切过去是半份产品。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { derivePrecheck } from '../scripts/derive-precheck.mjs';
import { scratchDir } from './paths.mjs';

async function root() {
  const dir = await scratchDir('nocode-i18n-');
  await mkdir(path.join(dir, 'forge'), { recursive: true });
  await writeFile(path.join(dir, 'forge/user-prompt.md'), '系统支持阿拉伯语和英语双语界面。');
  return dir;
}

const payload = {
  name: 'نظام', subtitle: 'وصف', locale: 'ar-SA', languages: ['ar-SA', 'en-US'],
  entities: [{ name: 'Incident', label: 'البلاغات', primaryField: 'ref', fields: [
    { name: 'ref', label: 'الرقم', type: 'text' },
    { name: 'status', label: 'الحالة', type: 'status',
      options: [{ value: 'جديد', category: 'pending' }],
      transitions: [{ from: 'جديد', to: 'مغلق', label: 'إغلاق' }] }] }],
  roles: { roles: { admin: { label: 'مسؤول', access: '*' } } },
  actions: [{ id: 'escalate', label: 'تصعيد', entity: 'Incident', type: 'run_workflow', workflowId: 'w' }],
  views: [{ id: 'dash', type: 'Dashboard', title: 'اللوحة',
    metrics: [{ id: 'm', label: 'الإجمالي', entity: 'Incident', aggregate: 'count' }] }],
  navigation: [{ label: 'اللوحة', view: 'dash', group: 'المتابعة' }],
};

const find = findings => findings.find(row => row.code === 'NOCODE_TRANSLATION_SLOTS_INCOMPLETE');

test('文档列出的四格写全了，其余七格仍然被点名', async () => {
  const finding = find(await derivePrecheck(await root(), JSON.stringify({ ...payload,
    translations: { 'en-US': {
      subtitle: 'x', entities: { Incident: { label: 'Incidents', fields: { ref: 'Ref' } } },
      views: { dash: 'Dashboard' }, navigation: { dash: 'Dashboard' } } } })));
  assert.ok(finding, '半份译表必须被报出来');
  const keys = finding.locales[0].missing.map(row => row.key);
  assert.deepEqual(keys.sort(), ['actions', 'metrics', 'name', 'navigationGroups', 'roles', 'transitions']);
  assert.deepEqual(finding.locales[0].optionLabelsMissing, ['Incident']);
});

test('十一格都写了就不吭声', async () => {
  const full = { 'en-US': {
    name: 'Incidents', subtitle: 'x',
    entities: { Incident: { label: 'Incidents', fields: { ref: 'Ref' },
      optionLabels: { status: { 'جديد': 'New' } } } },
    views: { dash: 'Dashboard' }, navigation: { dash: 'Dashboard' },
    navigationGroups: { 'المتابعة': 'Overview' }, metrics: { 'الإجمالي': 'Total' },
    roles: { admin: 'Administrator' }, actions: { escalate: 'Escalate' },
    transitions: { 'إغلاق': 'Close' } } };
  assert.equal(find(await derivePrecheck(await root(), JSON.stringify({ ...payload, translations: full }))), undefined);
});

test('单语产品不进这道门', async () => {
  assert.equal(find(await derivePrecheck(await root(), JSON.stringify(payload))), undefined);
});
