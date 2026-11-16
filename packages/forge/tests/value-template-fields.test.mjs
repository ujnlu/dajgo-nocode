import assert from 'node:assert/strict';
import test from 'node:test';
import { loadDomainModule } from '../../../tests/domain-modules.mjs';
import { unresolvableWorkflowValues } from '../scripts/contract-defects.mjs';
import { compileDomainPlan } from '../../shared/scripts/domain-plan.mjs';
import { projectContract } from '../scripts/open-shell.mjs';

const { valueTemplateFields, publicAppUrl } = await loadDomainModule('value-template-fields');
const actor = { id: 'visitor', role: 'visitor' };
const template = 'https://qr.example.org/?data={{ $app.publicUrl | urlencode }}%2Fpeople%2F{{ $record.slug | urlencode | urlencode }}';
const fields = [{ name: 'code', valueTemplate: template }];
const record = { slug: 'joão-101', code: 'https://old.example.org/stale.png' };
const context = publicUrl => ({ actor, record, now: 0, app: { publicUrl } });

test('derived links follow the configured deployment for an existing record without mutating it', () => {
  for (const base of ['http://127.0.0.1:4550', 'https://public.example.org/app']) {
    const result = valueTemplateFields(fields, context(base));
    assert.equal(new URL(result.code).searchParams.get('data'), `${base}/people/jo%C3%A3o-101`);
  }
  assert.equal(record.code, 'https://old.example.org/stale.png');
});

test('missing public configuration or an unreadable source produces no partial link', () => {
  assert.equal(valueTemplateFields(fields, context(undefined)).code, null);
  assert.equal(valueTemplateFields(fields, { ...context('https://example.org'), record: {} }).code, null);
  const secretTemplate = [{ name: 'label', valueTemplate: 'secret={{ $record.secret }}' }];
  assert.equal(valueTemplateFields(secretTemplate, context('https://example.org')).label, null);
});

test('template fields do not derive from another template or overwrite record authority', () => {
  const declared = [...fields, { name: 'copy', valueTemplate: '{{ $record.code }}' },
    ...['id', 'version', '_canUpdate'].map(name => ({ name, valueTemplate: 'true' }))];
  const values = valueTemplateFields(declared, context('https://example.org'));
  assert.equal(values.copy, null);
  assert.equal(Object.hasOwn(values, '_canUpdate'), false);
  assert.equal(Object.hasOwn(values, 'id'), false);
  assert.equal(Object.hasOwn(values, 'version'), false);
  assert.equal(valueTemplateFields([...fields, { name: 'copy', valueTemplate: '$record.code' }], context('https://example.org')).copy, null);
});

test('public URL accepts a deployment path and rejects ambiguous or unsafe addresses', () => {
  assert.equal(publicAppUrl({ APP_PUBLIC_URL: 'https://public.example.org/app/' }), 'https://public.example.org/app');
  assert.equal(publicAppUrl({}), undefined);
  for (const value of ['javascript:alert(1)', '/app', 'https://u:p@example.org', 'https://example.org/?x=1', 'https://example.org/#x']) {
    assert.throws(() => publicAppUrl({ APP_PUBLIC_URL: value }), /APP_PUBLIC_URL/u);
  }
});

test('compiler diagnostics accept the new public URL source but still reject unknown sources and relative QR data', () => {
  const contract = value => ({ app: { entities: [{ name: 'Person', fields: [{ name: 'slug', type: 'text' }, { name: 'code', type: 'image', valueTemplate: value }] }] } });
  assert.deepEqual(unresolvableWorkflowValues(contract(template)), []);
  assert.ok(unresolvableWorkflowValues(contract('https://qr.example.org/?data={{ $app.secret }}')).length > 0);
  assert.ok(unresolvableWorkflowValues(contract('$app.secret')).length > 0);
  assert.ok(unresolvableWorkflowValues(contract('https://qr.example.org/?data={{ $record.slug }}')).length > 0);
});

test('server compilation preserves the template and client forms receive the derived flag', () => {
  const contract = { app: { id: 'directory', entities: [{ name: 'Person', fields: [
    { name: 'slug', type: 'text' }, { name: 'code', type: 'image', valueTemplate: template },
  ] }] } };
  const field = compileDomainPlan(contract).entities[0].fields.find(field => field.name === 'code');
  assert.equal(field.valueTemplate, template);
  assert.equal(field.derived, true);
  assert.equal(projectContract(contract).entities[0].fields.find(field => field.name === 'code').derived, true);
});

// 一条 `create_record` 步骤里,列名和取值来源属于两个不同的实体:列名归目标实体,
// `$record.<字段>` 归命令按下时那条记录的实体。合成一个来判,最常见的那种跨实体工作流
// (在 A 上按一下、建一条带着 A 字段的 B)就会被判成「B declares no such field」,
// 而运行时 `createFromWorkflow` 填得好好的 —— 一道硬红的 `verify` 拦在一个没有的缺陷上。
test('a create_record step resolves $record against the trigger entity, not the created one', () => {
  const app = {
    entities: [
      { name: 'Opportunity', fields: [{ name: 'title', type: 'text' }] },
      { name: 'Report', fields: [{ name: 'reportNo', type: 'text' }, { name: 'note', type: 'longText' }] },
    ],
    workflows: [{
      id: 'wf-report',
      trigger: { type: 'record_command', entity: 'Opportunity', actionId: 'generate' },
      steps: [{ id: 's1', type: 'create_record', entity: 'Report', values: { reportNo: 'RPT-{{ $record.title | slug }}' } }],
    }],
  };
  assert.deepEqual(unresolvableWorkflowValues({ app }), []);

  // 目标实体没有的**列**仍然要报,来源实体没有的**字段**也仍然要报。
  const badSource = structuredClone(app);
  badSource.workflows[0].steps[0].values = { note: '{{ $record.missing }}' };
  const problems = unresolvableWorkflowValues({ app: badSource });
  assert.equal(problems.length, 1);
  assert.match(problems[0], /Opportunity declares no/u);
});
