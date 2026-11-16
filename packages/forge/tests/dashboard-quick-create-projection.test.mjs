// 首页只做快捷录入、不进面板的实体。
//
// 一份律所请求：主面板不许出现任何财务数据，却要有一个「快速财务输入」按钮弹出表单。
// 把财务实体写进 `entities` 会连瓦片和队列一起画出来；`quickCreate` 只说「这一页有这个入口」。
import assert from 'node:assert/strict';
import test from 'node:test';

import { projectContract } from '../scripts/open-shell.mjs';

const app = {
  entities: [{ name: 'Dava', label: 'Dava', fields: [] }, { name: 'FinansKaydi', label: 'Finans Kaydı', fields: [] }],
  views: [
    { id: 'dashboard', type: 'Dashboard', entities: ['Dava'], quickCreate: ['FinansKaydi', 'Yok'] },
    { id: 'davalar', type: 'EntityList', entity: 'Dava' },
  ],
};

test('quickCreate 只保留本载荷声明的实体名，别的视图不带这个键', () => {
  const contract = projectContract({ app, entities: [], views: [] });
  const dashboard = contract.views.find(view => view.id === 'dashboard');
  assert.deepEqual(dashboard.quickCreate, ['FinansKaydi']);
  assert.equal('quickCreate' in contract.views.find(view => view.id === 'davalar'), false);
});
