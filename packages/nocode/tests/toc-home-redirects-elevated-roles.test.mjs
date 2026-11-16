// 消费者产品的 `/` 是访客的落地页;签进来的提升角色不是访客。实测一份配送平台:三个评测账号
// 登录后全部落在公开首页、看到的是访客导航,协议写的「预期落点 /dashboard」三个角色全不中,
// 静态门全绿。现在 `/` 对默认角色以外的角色走与控制台同一条 HomeRedirect。
import test from 'node:test';
import assert from 'node:assert/strict';
import { appTsx } from '../scripts/render-app.mjs';

const toc = {
  name: '配送交付平台', defaultRole: 'visitor',
  entities: [{ name: 'Courier', label: '配送员', primaryField: 'name', fields: [{ name: 'name', label: '姓名', type: 'text' }] }],
  views: [
    { id: 'courier-register', path: '/courier-register', title: '配送员注册', archetype: 'EntityForm', entities: ['Courier'], actions: ['create'] },
    { id: 'dashboard', path: '/dashboard', title: '工作台', archetype: 'Dashboard', entities: ['Courier'], actions: [] },
  ],
  navigation: [
    { view: 'courier-register', label: '配送员注册', roles: ['visitor'] },
    { view: 'dashboard', label: '工作台', roles: ['admin'] },
  ],
  roles: [
    { id: 'visitor', label: '访客', entityPermissions: { Courier: { create: true } } },
    { id: 'admin', label: '管理员', entityPermissions: { Courier: { read: true, create: true, update: true, delete: true } } },
  ],
  roleLandingViews: { admin: 'dashboard' },
};

test('a synthesized toc landing sends every non-default role through HomeRedirect', () => {
  const source = appTsx(toc, 'toc');
  assert.match(source, /function Home\(\) \{[\s\S]*role !== CONTRACT\.defaultRole[\s\S]*<HomeRedirect \/>/u, 'the wrapper decides by role');
  assert.match(source, /<Route path="\/"><Home \/><\/Route>/u, '`/` is the wrapper, not the landing view itself');
  assert.match(source, /function HomeRedirect\(\)/u, 'the redirect exists on the toc side too');
  assert.match(source, /import \{ firstReachableView \} from '@\/components\/structures\/view-destinations'/u, 'and its import survives the toc branch');
});

test('a console keeps the plain redirect', () => {
  const source = appTsx({ ...toc, defaultRole: 'admin' }, 'tob');
  assert.match(source, /<Route path="\/"><HomeRedirect \/><\/Route>/u);
  assert.doesNotMatch(source, /function Home\(\)/u);
});
