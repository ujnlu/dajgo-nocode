import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { requirementTrace } from '../scripts/lib/requirement-trace.mjs';

const definition = {
  app: {
    entities: [{ name: 'Quote', fields: [{ name: 'total', type: 'currency' }] }],
    views: [{
      id: 'quote-list', route: '/quotes', entity: 'Quote',
      actions: ['create', 'delete'],
    }],
    actions: [{ id: 'archive-quote', entity: 'Quote', type: 'update_record' }],
    roles: {
      defaultRole: 'sales',
      roles: {
        sales: { entities: { Quote: { read: true, create: true } } },
        manager: { entities: { Quote: { read: true, create: true, delete: true } } },
      },
    },
  },
};

test('每条需求都带到页面、角色、动作、期望和证据', () => {
  const trace = requirementTrace([
    {
      id: 'REQ-1', source: 'user', text: '销售可以创建报价，经理可以删除报价',
      contractKeys: ['entity:Quote', 'view:quote-list', 'action:archive-quote'],
    },
  ], definition);
  assert.equal(trace.summary.mapped, 1);
  const [row] = trace.requirements;
  assert.deepEqual(row.surfaces, [{ viewId: 'quote-list', route: '/quotes' }]);
  assert.deepEqual(row.roles, ['manager', 'sales']);
  assert.deepEqual(row.actions, ['archive-quote', 'create', 'delete']);
  assert.equal(row.expected, '销售可以创建报价，经理可以删除报价');
  assert.ok(row.evidence.includes('contract:entity:Quote'));
  assert.equal(row.status, 'mapped');
});

test('没有映射与映射到不存在契约键是两种缺口', () => {
  const trace = requirementTrace([
    { id: 'REQ-2', source: 'user', text: '支持报价导出', contractKeys: [] },
    { id: 'REQ-3', source: 'user', text: '支持报价审批', contractKeys: ['action:approve-quote'] },
    { id: 'IND-1', source: 'industry', text: '行业补充', contractKeys: [] },
  ], definition);
  assert.deepEqual(trace.summary, {
    total: 2, mapped: 0, unmapped: 1, missingContract: 1, executable: 0, blocked: 0,
  });
  assert.deepEqual(trace.requirements.map(row => row.status), ['unmapped', 'missing-contract']);
});

test('结构映射不会掩盖未证明的审批语义', () => {
  const trace = requirementTrace([{
    id: 'REQ-APPROVAL', source: 'user', text: '经理审批后才可归档报价',
    contractKeys: ['entity:Quote', 'action:archive-quote'],
  }], definition);
  assert.equal(trace.requirements[0].status, 'mapped');
  assert.equal(trace.requirements[0].proofState, 'needs-ai');
  assert.equal(trace.semanticProof.needsAi, 1);
});

test('a page that mentions import is blocked until the compiled outcome chain exists', () => {
  const requested = [{
    id: 'REQ-XLSX', source: 'user', text: '支持 Excel 原生导入', contractKeys: ['entity:Quote'],
  }];
  const pageOnly = requirementTrace(requested, definition);
  assert.equal(pageOnly.requirements[0].status, 'blocked');
  assert.equal(pageOnly.requirements[0].outcome.compiledModule, false);

  const executable = requirementTrace(requested, {
    ...definition,
    capabilityPlan: { capabilities: ['import.xlsx'] },
  });
  assert.equal(executable.requirements[0].status, 'executable');
  assert.equal(executable.requirements[0].outcome.runtimeEvidence, 'validated-create-and-readback');
});

test('business judge writes the trace beside the score instead of dumping it into stdout', async () => {
  const cli = await readFile(new URL('../nocode.mjs', import.meta.url), 'utf8');
  const start = cli.indexOf("if (flag('business'))");
  const branch = cli.slice(start, cli.indexOf("const url = flag('url')", start));
  assert.match(branch, /await requirementTraceReport\(appRoot\)/u);
  assert.match(branch, /scored\.requirements =/u);
  assert.match(branch, /semanticProof:/u);
});

// 映射器把一个视图上的 CRUD 动词写成 `action:<Entity>.<verb>`；视图自己声明的是裸动词。
// 在库的四份产物里这把键全数落空：JobbrLink 8 条、Digital-Platform 16 条、XITT 1 条、
// Farma B2B 10 条被记成 missing-contract，而按钮在页面上、点得动、服务端也执行。
test('视图声明 create 时，`action:<实体>.create` 算存在；别的实体或别的动词不算', () => {
  const rows = [
    { id: 'REQ-A', source: 'user', text: '客户下单', contractKeys: ['entity:Quote', 'action:Quote.create'] },
    { id: 'REQ-B', source: 'user', text: '别的实体', contractKeys: ['action:Invoice.create'] },
    { id: 'REQ-C', source: 'user', text: '没声明的动词', contractKeys: ['action:Quote.update'] },
  ];
  const trace = requirementTrace(rows, definition);
  const byId = new Map(trace.requirements.map(row => [row.id, row]));
  assert.equal(byId.get('REQ-A').status, 'mapped', '视图上有 create，这把键就存在');
  assert.equal(byId.get('REQ-A').missingContractKeys, undefined);
  assert.deepEqual(byId.get('REQ-B').missingContractKeys, ['action:Invoice.create'], '实体对不上不算');
  assert.deepEqual(byId.get('REQ-C').missingContractKeys, ['action:Quote.update'], '视图没声明 update 不算');
});
