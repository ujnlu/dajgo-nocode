import test from 'node:test';
import assert from 'node:assert/strict';
import { suggestRequirementContractKeys } from '../../shared/scripts/selection-draft.mjs';

// A §3 sentence names the entity and its fields, nothing about a page. Both Views over
// the entity score alike; the one the product already navigates is the surface meant.
const contract = {
  app: {
    entities: [{ name: 'Veiculo', label: '车辆', fields: [
      { name: 'placa', label: '车牌', type: 'text' }, { name: 'modelo', label: '型号', type: 'text' }, { name: 'ano', label: '年份', type: 'number' },
    ] }],
    roles: { defaultRole: 'admin', roles: { admin: { access: '*' } } },
    views: [
      { id: 'veiculo-detail', type: 'EntityDetail', title: '车辆详情', entity: 'Veiculo' },
      { id: 'veiculos', type: 'EntityList', title: '车辆管理', entity: 'Veiculo', actions: ['create', 'update', 'delete'] },
    ],
    navigation: [{ label: '车辆管理', view: 'veiculos' }],
  },
};

test('a navigated View outranks an un-navigated one on a tied score', () => {
  const [mapped] = suggestRequirementContractKeys([
    { id: 'r1', text: '**Veiculo（车辆）**：包含车牌、型号、年份', decision: 'accepted', kind: 'surface-capability', contractKeys: [] },
  ], contract);
  const views = mapped.contractKeys.filter(key => key.startsWith('view:'));
  assert.ok(views.includes('view:veiculos'), mapped.contractKeys.join(','));
  assert.ok(!views.includes('view:veiculo-detail'), mapped.contractKeys.join(','));
});

test('a sentence that names the detail page still reaches it', () => {
  const [mapped] = suggestRequirementContractKeys([
    { id: 'r2', text: '车辆详情页显示完整信息', decision: 'accepted', kind: 'surface-capability', contractKeys: [] },
  ], contract);
  assert.ok(mapped.contractKeys.includes('view:veiculo-detail'), mapped.contractKeys.join(','));
});
