import test from 'node:test';
import assert from 'node:assert/strict';
import { projectContract } from '../scripts/open-shell.mjs';

// A fleet console's 加油确认: 确认 stamps 确认时间 and the 加油员 from templates, 撤销 collects
// 撤销理由 and stamps 撤销时间. The create form offered all four on a record still 待确认.
const contract = {
  app: {
    entities: [{
      name: 'Baixa', label: '加油确认', fields: [
        { name: 'codigo', label: '确认编号', type: 'text' },
        { name: 'frentista', label: '加油员', type: 'relation', relationEntity: 'Usuario' },
        { name: 'status', label: '状态', type: 'status', options: ['待确认', '已确认', '已撤销'], transitions: [
          { from: '待确认', to: '已确认', label: '确认加油', sideEffects: { confirmadoEm: '{{ $now }}', frentista: '{{ $user.subjectId }}', prioridade: 'alta' } },
          { from: '已确认', to: '已撤销', label: '撤销确认', requireFields: ['motivoEstorno', 'aprovador'], sideEffects: { estornadoEm: '{{ $now }}' } },
        ] },
        { name: 'confirmadoEm', label: '确认时间', type: 'datetime' },
        { name: 'estornadoEm', label: '撤销时间', type: 'datetime' },
        { name: 'motivoEstorno', label: '撤销理由', type: 'longText' },
        { name: 'prioridade', label: '优先级', type: 'text' },
        { name: 'aprovador', label: '审批人', type: 'relation', relationEntity: 'Usuario' },
      ],
    }, { name: 'Usuario', label: '用户', fields: [{ name: 'nome', label: '姓名', type: 'text' }] }],
    roles: { defaultRole: 'admin', roles: { admin: { access: '*' } } },
  },
};

test('template side effects mark the column as stamped, literals do not', () => {
  const fields = Object.fromEntries(projectContract(contract).entities[0].fields.map(field => [field.name, field]));
  assert.equal(fields.confirmadoEm.stampedByTransition, true);
  assert.equal(fields.estornadoEm.stampedByTransition, true);
  assert.equal(fields.frentista.stampedByTransition, true);
  assert.equal(fields.prioridade.stampedByTransition, undefined);
  assert.equal(fields.codigo.stampedByTransition, undefined);
});

test('requireFields name the dialog that collects the column', () => {
  const fields = Object.fromEntries(projectContract(contract).entities[0].fields.map(field => [field.name, field]));
  assert.deepEqual(fields.motivoEstorno.collectedByTransition, ['撤销确认']);
  assert.equal(fields.confirmadoEm.collectedByTransition, undefined);
});

// A relation named in requireFields stays on the create form: the transition dialog cannot
// draw a picker for it, so marking it would leave the column with no door at all.
test('a relation in requireFields is not marked as collected by the dialog', () => {
  const fields = Object.fromEntries(projectContract(contract).entities[0].fields.map(field => [field.name, field]));
  assert.equal(fields.aprovador.collectedByTransition, undefined);
  assert.deepEqual(fields.motivoEstorno.collectedByTransition, ['撤销确认']);
});

test('a record_transitioned workflow stamping a column from a template marks it too', () => {
  const withWorkflow = {
    app: {
      ...contract.app,
      workflows: [{
        id: 'close-stamp', label: '关闭盖章', enabled: true,
        trigger: { type: 'record_transitioned', entity: 'Baixa', to: '已撤销' },
        steps: [{ id: 's1', type: 'update_record', values: { estornadoEm: '{{ $now }}', prioridade: 'low' } }],
      }],
    },
  };
  const fields = Object.fromEntries(projectContract(withWorkflow).entities[0].fields.map(field => [field.name, field]));
  assert.equal(fields.estornadoEm.stampedByTransition, true);
  assert.equal(fields.prioridade.stampedByTransition, undefined, 'a literal is a default the operator may still set');
});
