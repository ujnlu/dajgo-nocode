// 「请求失败」和「这里没有记录」是两件相反的事，而 `data ?? []` 让它们变成同一个分支。
//
// 出处同上那份 pt-BR 定价页评审：「查询失败会通过 data ?? [] 进入普通空状态，使系统故障
// 看起来像『没有套餐』」。读者据此做出的下一个动作（离开）正好是错的。
//
// `useRecords` 一直在把 react-query 的 `isError`/`refetch` 整个 spread 出来，从来没有一个
// 界面读过。所以这批改动不是新接线，是补上早就存在的接线之上缺的那个分支。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { templateFile } from './paths.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const structure = name => readFile(
  path.join(ROOT, 'template-fragment/structures', name), 'utf8',
);

test('列表把查询失败读出来，并把重试交给失败的那个查询', async () => {
  const source = await structure('entity-list-view.tsx');
  // 两个 hook 各有各的失败：声明式查询走 `scoped`，普通列表走 `all`。读错一个就等于
  // 永远为假——这正是「存活下来的词项不是守卫」那一类。
  assert.match(source, /const failed = view\.query \? scoped\.isError : all\.isError;/u);
  assert.match(source, /view\.query \? scoped\.refetch\(\) : all\.refetch\(\)/u);
  // 两种版式都要接上：表格和卡片是同一个 View 在不同宽度/不同 archetype 下的两个出口。
  const table = source.slice(source.indexOf('<RecordTable'), source.indexOf('<RecordCards'));
  const cards = source.slice(source.indexOf('<RecordCards'));
  for (const [name, chunk] of [['RecordTable', table], ['RecordCards', cards]]) {
    assert.match(chunk, /failed=\{failed\}/u, `${name} 没有拿到失败态`);
    assert.match(chunk, /onRetry=\{retry\}/u, `${name} 没有拿到重试`);
  }
});

test('两个记录面在失败时画的是失败态，不是空态', async () => {
  for (const file of ['record-table.tsx', 'record-cards.tsx']) {
    const source = await structure(file);
    assert.match(source, /import \{ LoadFailure \} from '\.\/load-failure';/u, `${file} 未引入`);
    assert.match(source, /if \(failed |failed \?/u, `${file} 没有在失败时分叉`);
    assert.match(source, /<LoadFailure/u, `${file} 没有画出失败态`);
  }
});

test('失败态不冒充空态——否则整站查询失败会让字段覆盖率变成满分', async () => {
  // 采集器只在看得见 `[data-empty-state]` 时才跳过某个 View 的声明字段检查。失败态若
  // 也带上这个标记，一个每个查询都失败的产品会因为「什么都没画」而全绿。这是本仓已经
  // 付过两次学费的 absence-of-evidence 假绿。
  const source = await structure('load-failure.tsx');
  assert.match(source, /data-load-failure="true"/u);
  // 匹配的是属性写法（带 `=`）。文件顶部的注释里必须能提到这个标记名，讲清为什么不带它。
  assert.doesNotMatch(source, /data-empty-state=/u,
    '失败态必须对门保持「这个 View 没画出它的列」的可见性');
  assert.match(source, /role="alert"/u);
  // 四种语言各一条，和 copy.ts 的口径一致：省掉的语言按串回落到英文，而不是整块回落。
  for (const key of ['zh:', 'pt:', 'en:', 'tr:']) {
    assert.ok(source.includes(key), `重试文案缺 ${key}`);
  }
});

test('生成外壳的导航文案走 pick，不再是 zh-else-English 的三元', async () => {
  // 交付的 pt-BR 产品里，手机上的导航开关读作 `Menu` / `Close`——而这个控件是一部手机上
  // 必须先看懂、才能到达页面其余部分的那一个。
  const source = await readFile(path.join(ROOT, 'scripts/render-app.mjs'), 'utf8');
  assert.doesNotMatch(source, /toLowerCase\(\) === 'zh'\n\s*\? \{ open:/u,
    'zh-else-English 的布尔判断正是 copy.ts 要退役的形状');
  // 语言键的顺序不是断言的对象（ru 后来排到了最前面），译文在不在才是。
  assert.match(source, /open: pick\(\{[^}]*zh: '菜单'[^}]*pt: 'Menu'/u);
  assert.match(source, /close: pick\(\{[^}]*zh: '收起'[^}]*pt: 'Fechar'/u);
  // 用了 pick 就必须把它导进去，否则生成出来的 App.tsx 直接编译不过。
  assert.match(source, /import \{ pick \} from '@\/components\/structures\/copy'/u);
});

test('布尔字段按 locale 出词，不再是「中文或英文」二选一', async () => {
  // 交付的 pt-BR 定价页里，「Recomendado」那一列在一张全葡语的表格里读作 Yes / No。
  const source = await readFile(
    await templateFile('client/src/components/structures/record-fields.tsx'),
    'utf8',
  );
  const branch = source.slice(source.indexOf("if (typeof value === 'boolean')"));
  const body = branch.slice(0, branch.indexOf('\n  }'));
  assert.doesNotMatch(body, /language === 'zh' \? '是' : 'Yes'/u);
  assert.match(body, /pt: \['Sim', 'Não'\]/u);
  assert.match(body, /tr: \['Evet', 'Hayır'\]/u);
  // 这个函数收的是调用方传进来的 locale，所以这里必须按参数回答，不能改读 CONTRACT。
  assert.match(body, /String\(locale\)/u,
    '这里要回答被传进来的那个 locale，不是 CONTRACT.locale');
});
