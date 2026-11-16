import assert from 'node:assert/strict';
import test from 'node:test';
import { appTsx } from '../scripts/render-app.mjs';

// 「点『登录』跳到 /login?next=%2Freserve，页面显示 404」 —— 一次交付产品上的复现。
//
// 门本身是在的：直接在地址栏敲 /login 能打开。`App` 读的是 `window.location.pathname`，而
// `App` 不订阅任何东西，于是从产品自己的头部点一个 `<Link href="/login?next=…">` 时，wouter
// 把地址推走、`Shell` 里的 `<Switch>` 重渲染、没有一条路由匹配 /login —— 404 页。App 的那一
// 支从头到尾没有被重新求值过。
//
// 判据是「订阅」，不是「读对了值」：`window.location.pathname` 在 pushState 之后其实也是新
// 的，缺的是让 React 知道该重画。所以断言钉的是 `useLocation()`，以及那一支读的是它的返回值。
//
// 这一支后来从 `App` 挪进了 `AppBody` —— 门本身变成了「必须先过」的那种(声明了 evalAccess 的
// 产品),而判断要不要挡人得先问 `useActor`,那只有在 `<ActorProvider>` 里面才问得到。钉的性质
// 一个字没改,所以读的是画出登录分支的那个函数,而不是文件里叫 App 的那个。
const CONTRACT = {
  app: { name: '泰庭', locale: 'zh-CN' },
  entities: [{ name: 'Booking', label: '订座', fields: [{ name: 'guest', label: '客人', type: 'text' }] }],
  views: [
    { id: 'reserve', label: '订座', route: '/reserve', entity: 'Booking', kind: 'Catalogue' },
    { id: 'console', label: '订座管理', route: '/admin/bookings', entity: 'Booking', kind: 'Table' },
  ],
  navigation: [
    { label: '订座', view: 'reserve' },
    { label: '订座管理', view: 'console', roles: ['manager'] },
  ],
  roles: [{ name: 'customer', label: '顾客' }, { name: 'manager', label: '店长' }],
  defaultRole: 'customer',
};

// 四种形状：两个受众 × 有没有那道只有运营看得见的 View（后者决定 dualShell），因为
// `useLocation` 的 import 本来只在 dualShell 那一支里加。
const SHAPES = [
  ['toc, 单 shell', 'toc', { ...CONTRACT, views: CONTRACT.views.slice(0, 1), navigation: CONTRACT.navigation.slice(0, 1) }, {}],
  ['toc, 双 shell', 'toc', CONTRACT, { console: ['manager'] }],
  ['tob, 单 shell', 'tob', { ...CONTRACT, views: CONTRACT.views.slice(0, 1), navigation: CONTRACT.navigation.slice(0, 1) }, {}],
  ['tob, 双 shell', 'tob', CONTRACT, { console: ['manager'] }],
];

for (const [name, audience, contract, viewRoles] of SHAPES) {
  test(`${name}：登录分支订阅 wouter 的位置`, () => {
    const rendered = appTsx(contract, audience, viewRoles);
    // 画登录分支的那个函数,不是它的调用者。
    const start = rendered.indexOf('function AppBody()');
    assert.notEqual(start, -1, '找不到画登录分支的组件');
    const app = rendered.slice(start);
    assert.match(app, /const \[location\] = useLocation\(\);/u, '登录分支没有订阅位置');
    assert.match(app, /\bisSignInPath\(location\)/u, '登录分支读的不是订阅来的位置');
    // 注释里写着这个名字（它讲的正是这次修复），所以先把注释去掉再问代码。
    const code = app.replace(/^\s*\/\/[^\n]*$/gmu, '').replace(/\{\/\*[\s\S]*?\*\/\}/gu, '');
    assert.doesNotMatch(code, /window\.location\.pathname/u, '还在采样 window.location.pathname');
    assert.match(
      rendered,
      /import \{[^}]*\buseLocation\b[^}]*\} from 'wouter';/u,
      'useLocation 用了却没导入',
    );
    // 挪走之后 `App` 不该再自己留一份 —— 两个位置各读一次是下一次它们读出不同答案的开始。
    const shell = rendered.slice(rendered.indexOf('export default function App()'));
    assert.doesNotMatch(shell, /useLocation\(\)/u, 'App 自己又采了一次位置');
  });
}

test('/login 这类别名仍然只是被回答，不是被路由', () => {
  // 三种拼法是同一件事，不是三个产品决策；能被回答就够了，不该各自占一条路由。
  const rendered = appTsx(CONTRACT, 'toc', { console: ['manager'] });
  assert.match(rendered, /const SIGN_IN_PATHS = new Set\(\['\/sign-in', '\/signin', '\/login', '\/log-in'\]\);/u);
  assert.doesNotMatch(rendered, /<Route path="\/login"/u);
});
