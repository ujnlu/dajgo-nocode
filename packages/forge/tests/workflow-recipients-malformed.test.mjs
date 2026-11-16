// `recipients` 写错,服务端在触发它的那条迁移**同一个事务**里拒——整条边 400,记录留在原地。
//
// 实测一份检验科交付:「已完成 → 已交付」边上的通知把一个文本列当收件人,交付对话框读到的是
// `Workflow recipients must name an account role and a matching recipient relation`,验收判成
// D0 的 blocker(黄金流程无法完成)。每一道静态门都是绿的,因为没有一道读过 `recipients`。
//
// 判据只有 forge 这一份:`derive` 的 predictableRefusals 直接导入它,nocode 的 payload-lint
// 按名字借用它。最后两个测试钉的就是这两处借用不会静默失联。
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { malformedWorkflowRecipients } from '../scripts/contract-defects.mjs';
import { predictableRefusals } from '../scripts/derive-domain.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const RULE = 'workflow-recipients-unresolvable';

const payload = () => ({
  entities: [
    {
      name: 'Staff', label: '员工', primaryField: 'fullName',
      fields: [
        { name: 'fullName', label: '姓名', type: 'text', required: true },
        { name: 'role', label: '角色', type: 'select', options: [{ value: 'doctor' }, { value: 'technician' }] },
      ],
    },
    {
      name: 'LabOrder', label: '检验单', primaryField: 'orderNo',
      fields: [
        { name: 'orderNo', label: '单号', type: 'text', required: true },
        { name: 'status', label: '状态', type: 'status',
          options: [{ value: '已完成', category: 'active' }, { value: '已交付', category: 'done' }],
          transitions: [{ from: '已完成', to: '已交付', label: '交付结果' }] },
      ],
    },
    {
      name: 'Notification', label: '通知', primaryField: 'title',
      fields: [
        { name: 'title', label: '标题', type: 'text', required: true },
        { name: 'recipient', label: '收件人', type: 'relation', relationEntity: 'Staff' },
        { name: 'recipientName', label: '收件人姓名', type: 'text' },
        { name: 'order', label: '检验单', type: 'relation', relationEntity: 'LabOrder' },
      ],
    },
  ],
  roles: {
    doctor: { label: '医生', subject: { entity: 'Staff', roleField: 'role' }, entities: { LabOrder: { read: true } } },
    technician: { label: '技师', entities: { LabOrder: { read: true } } },
  },
  workflows: [{
    id: 'wf-result-delivered',
    label: '结果已交付通知',
    enabled: true,
    trigger: { type: 'record_transitioned', entity: 'LabOrder', to: '已交付' },
    steps: [{
      id: 'notify-doctor', type: 'create_record', entity: 'Notification',
      values: { title: '结果已交付 {{ $record.orderNo }}', order: '$record.id' },
      recipients: { role: 'doctor', field: 'recipient' },
    }],
  }],
});

const withRecipients = recipients => {
  const next = payload();
  next.workflows[0].steps[0].recipients = recipients;
  return next;
};

test('a role with a subject and a relation into it is well-formed', () => {
  assert.deepEqual(malformedWorkflowRecipients({ app: payload() }), []);
});

test('the shape that shipped: a text column named as the recipient', () => {
  const problems = malformedWorkflowRecipients({ app: withRecipients({ role: 'doctor', field: 'recipientName' }) });
  assert.equal(problems.length, 1);
  assert.match(problems[0], /`Notification\.recipientName`/u);
  assert.match(problems[0], /a `text` column/u);
  assert.match(problems[0], /not a relation to `Staff`/u);
});

test('a role with no subject has nobody to address', () => {
  const problems = malformedWorkflowRecipients({ app: withRecipients({ role: 'technician', field: 'recipient' }) });
  assert.equal(problems.length, 1);
  assert.match(problems[0], /declares no `subject: \{ entity, roleField \}`/u);
});

test('an unknown role, a relation to the wrong entity, and a subject entity without its role column', () => {
  assert.match(
    malformedWorkflowRecipients({ app: withRecipients({ role: 'nurse', field: 'recipient' }) })[0],
    /role `nurse`, which the contract declares no role for/u,
  );
  assert.match(
    malformedWorkflowRecipients({ app: withRecipients({ role: 'doctor', field: 'order' }) })[0],
    /a relation to `LabOrder` and not a relation to `Staff`/u,
  );
  const noRoleColumn = payload();
  noRoleColumn.entities[0].fields = noRoleColumn.entities[0].fields.filter(field => field.name !== 'role');
  assert.match(
    malformedWorkflowRecipients({ app: noRoleColumn })[0],
    /declares no `role` column to hold the role/u,
  );
  assert.match(
    malformedWorkflowRecipients({ app: withRecipients({ role: 'doctor' }) })[0],
    /without both `role` and `field`/u,
  );
});

test('a disabled workflow and a step without recipients are not asked', () => {
  const disabled = withRecipients({ role: 'doctor', field: 'recipientName' });
  disabled.workflows[0].enabled = false;
  assert.deepEqual(malformedWorkflowRecipients({ app: disabled }), []);
  const plain = payload();
  delete plain.workflows[0].steps[0].recipients;
  assert.deepEqual(malformedWorkflowRecipients({ app: plain }), []);
});

test('`derive` refuses it on the payload, before scaffold, under one rule id', () => {
  const blocks = predictableRefusals(withRecipients({ role: 'doctor', field: 'recipientName' })).blocks
    .filter(block => block.rule === RULE);
  assert.equal(blocks.length, 1);
  assert.match(blocks[0].note, /recipientName/u);
  assert.match(blocks[0].decide, /subject: \{ entity, roleField \}/u);
  assert.deepEqual(predictableRefusals(payload()).blocks.filter(block => block.rule === RULE), []);
});

test('the nocode precheck borrows the gate by this exact export name', async () => {
  const precheck = await readFile(
    path.join(ROOT, 'packages/nocode/scripts/derive-precheck.mjs'), 'utf8',
  );
  assert.match(precheck, /predicate: 'malformedWorkflowRecipients'/u);
});

test('the gate stays silent on the whole shipped corpus', async () => {
  const dir = path.join(ROOT, 'packages/forge/precomputed/packs');
  const files = (await readdir(dir)).filter(name => name.endsWith('.json'));
  const findings = [];
  for (const file of files) {
    const app = JSON.parse(await readFile(path.join(dir, file), 'utf8'));
    findings.push(...malformedWorkflowRecipients({ app }).map(problem => `${file}: ${problem}`));
  }
  assert.ok(files.length > 400, `expected the whole corpus, walked ${files.length}`);
  assert.deepEqual(findings, [], findings.join('\n'));
});
