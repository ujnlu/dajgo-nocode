// 跨实体搜索 —— 顶部工具层里那个放大镜。
//
// 这个产品一直只能在一个页面里搜那个页面的实体：四个列表面各有一个框，侧栏那个搜的是页面
// 不是记录。要找一个人，你得先知道他是住户还是家属，再走到那一页去。一份交付的验收把这件事
// 和通知、账户并列写成一句 ——「把通知/搜索/账户形成更清晰的顶部工具层」——那一项 0.69、
// 权重 20%。
//
// 这一组钉的是三件在设计评审里被判为致命的事，每一件都有它自己的判据：
//   1. 目标集合不能依赖当前页（否则从订单列表搜订单号搜不到订单，而且一个字都不说）
//   2. 到不了那条记录的结果不能画成能到（1,021/1,357 个实体只有列表出口）
//   3. 分层产品里公开外壳不能把后台页搜出来
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { recordDestination } from '../template-fragment/structures/view-destinations.ts';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = file => readFile(path.join(ROOT, file), 'utf8');
const control = await read('template-fragment/structures/record-search.tsx');
const shell = await read('scripts/render-app.mjs');

const VIEWS = [
  { id: 'home', title: '总览', entities: ['Expense', 'Budget'] },
  { id: 'expenses', title: '支出', entities: ['Expense'] },
  { id: 'expense-detail', title: '支出详情', entities: ['Expense'] },
  { id: 'budgets', title: '预算', entities: ['Budget'] },
  { id: 'reports', title: '报表', entities: ['Report'] },
];
const KIND = {
  home: 'Dashboard', expenses: 'List', 'expense-detail': 'Detail', budgets: 'List', reports: 'Chart',
};
const kindOf = id => KIND[id];
const all = () => true;

test('有详情页时落在那一条记录上', () => {
  const found = recordDestination(VIEWS, { entity: 'Expense', kindOf, reaches: all });
  assert.deepEqual({ kind: found.kind, id: found.view.id }, { kind: 'record', id: 'expense-detail' });
});

test('详情页必须把这个实体放在 entities[0]', () => {
  // `EntityDetailView` 绑的是 `view.entities[0] ?? ''`——排在后面的实体解析不出记录来，
  // 链过去是一个永远显示「未找到」的页面。
  const misplaced = VIEWS.map(view => (view.id === 'expense-detail'
    ? { ...view, entities: ['Budget', 'Expense'] }
    : view));
  const found = recordDestination(misplaced, { entity: 'Expense', kindOf, reaches: all });
  assert.equal(found.kind, 'list', '不是首位就当没有详情页，退到列表');
});

test('没有详情页时退到列表，并且说得出自己是列表', () => {
  const found = recordDestination(VIEWS, { entity: 'Budget', kindOf, reaches: all });
  assert.deepEqual({ kind: found.kind, id: found.view.id }, { kind: 'list', id: 'budgets' });
});

test('只有图表的实体没有去处 —— 宁可不搜它，也不给死链', () => {
  assert.equal(recordDestination(VIEWS, { entity: 'Report', kindOf, reaches: all }), null);
});

test('到不了的页面不算去处', () => {
  const found = recordDestination(VIEWS, {
    entity: 'Expense', kindOf, reaches: id => id !== 'expense-detail',
  });
  assert.equal(found.kind, 'list', '详情页这个角色进不去，退到它进得去的列表');
  assert.equal(recordDestination(VIEWS, { entity: 'Expense', kindOf, reaches: () => false }), null);
});

test('目标集合不看当前页 —— 从订单列表要搜得到订单', () => {
  // 评审判的第二条：`recordExitView` 排除当前页对它原本的调用方是对的（「查看全部」不该指回
  // 自己），继承到全局搜索上就成了 761/2321 个记录页搜不到自己那个实体，82 个包里控件整个
  // 消失在一个记录页上 —— 正是 `核心车牌查询无法执行` 那条被判过的失败。
  assert.match(control, /currentViewId: '',/u, '算目标时不排除当前页');
  assert.doesNotMatch(control, /currentViewId,\s*\n\s*kindOf/u, '旧写法（把当前页传进去）不该还在');
});

test('三种去处画法不同，尤其是到不了记录的那两种不画成链接', () => {
  // 评审判的第一条：两种行长得一模一样时，屏幕上没有任何东西区分「点开这条记录」和
  // 「点开这一实体的全部 500 条」。
  assert.match(control, /const opensRecord = target\.destination\.kind === 'record';/u);
  assert.match(control, /\{opensRecord \? \(/u, '只有能到记录的那一种才是 <a>');
  assert.match(control, /const here = target\.destination\.viewId === currentViewId;/u,
    '已经站在那一页时连列表链接都不给 —— 原地跳转是个死控件');
  assert.match(control, /COPY\.onThisPage/u);
});

test('分层产品里，公开外壳不搜后台页', () => {
  assert.match(control, /if \(plane && publicReachable !== \(plane === 'open'\)\) continue;/u);
  assert.match(control, /planeRole \?\? CONTRACT\.defaultRole/u,
    '公开面要由受众角色定义，而不是误用预览默认的管理员角色');
  // 两个外壳都要把 plane 与 planeRole 传下来，写法和 ViewNav / SidebarNav 一致。
  const mounts = [...shell.matchAll(/<RecordSearch\$\{plane \? ` plane="\$\{plane\}"` : ''\}\$\{planeRole \? ` planeRole="\$\{planeRole\}"` : ''\}/gu)];
  assert.equal(mounts.length, 2, `两个外壳都要传 plane，找到 ${mounts.length} 处`);
});

test('收敛规则是「真的没东西可搜」，不是「搜了可能不好使」', () => {
  assert.match(control, /if \(targets\.length === 0\) return null;/u);
  // 每一个 hook 都在这条之上：顺序在每次渲染里都必须一样。
  const cut = control.indexOf('if (targets.length === 0) return null;');
  assert.ok(cut > 0);
  assert.doesNotMatch(control.slice(cut), /\buse(?:State|Effect|Memo|Ref|DeferredValue|Actor|SearchAcross)\(/u,
    'return 之后不能再有 hook');
});

test('一个请求都不发，靠的是空数组而不是 enabled', () => {
  // `useQueries` 在空数组上根本不开查询，所以没有 enabled 标志要维护，也没有「禁用的查询
  // 永远 pending」那条坑（`useRecords` 为此专门重写过 isPending）。
  assert.match(control, /const searched = useMemo\(\(\) => \(active \? targets\.map[^)]*\) : \[\]\)/u);
});

test('浏览器 QA 读的那几个标记都在，而且文案不和列表框撞', () => {
  assert.match(control, /data-business-utility="true"/u);
  assert.match(control, /data-record-search="true"/u);
  assert.match(control, /ICON_ACTION/u, '焦点环和 44px 地板靠这个常量，门数的是它的名字');
  assert.match(control, /name="record-search"/u);
  // QA 按 `name || aria-label || placeholder` 给搜索框做指纹，同名的两个框会塌成一条。
  assert.match(control, /aria-label=\{COPY\.placeholder\}/u);
  // 去掉注释再断：这个文件的注释里就写着「有意和 `COPY.search` 不一样」和它的理由，连注释
  // 一起扫会让这条断言对着自己的说明红掉 —— 一个只认字不认代码的门。同 form-rejection-summary。
  const code = control.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');
  assert.doesNotMatch(code, /COPY\.search\b/u, '不能复用列表框那句文案');
});

test('空结果只在每个目标都答复之后才说', () => {
  // 空数组是「在飞/失败/无权/真没有」四件事共同的外观。一个还在飞的实体读成「没有」，
  // 会把一次未到达的请求盖成一个确定的答案。
  assert.match(control, /const settled = active && targets\.every\(target => answered\[target\.entity\]\);/u);
  assert.match(control, /\{settled && total === 0 && failed\.length === 0 && \(/u);
  assert.match(control, /role="alert"/u, '失败要单独说，并且给重试');
});
