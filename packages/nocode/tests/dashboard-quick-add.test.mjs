// 仪表盘的快速新增区。
//
// 这一行从前只画 `entities[0]` —— 合同命名的第一个实体。那个选择对**浏览器 QA** 是对的
// （它就是按这个实体考这个 View 的 create），对**读的人**不是：首页上能新增的东西不止一样，
// 而哪一样排在第一位是排序决定的，不是这门生意决定的。一份家庭记账交付的验收把它写成
//
//   在仪表盘增加真正的快速新增区，并把通知/搜索/账户形成更清晰的顶部工具层。
//
// 那一项 0.69、权重 20%。同一页的其余实体当时一个入口都没有：卡片上是 `creatable={false}`
// （那是对的，摘要卡不该变成写入面），页头上只有一个。
//
// 判据是授权而不是口味，所以这一组钉的是**每个入口都还要过 CreateEntry 自己那道权限**，
// 而不只是「多画了几个按钮」——多画一个画不出来的按钮，是把 `capabilities.unsurfaced`
// 换成一个点了没反应的控件，那是这个仓库反复付过账的另一类缺陷。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const source = await readFile(
  path.join(ROOT, 'template-fragment/structures/dashboard-view.tsx'), 'utf8',
);
const stripComments = text =>
  text.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');
const code = stripComments(source);

test('页头列的是这一页的多个实体，不再是排序第一的那一个', () => {
  assert.match(code, /creatableEntities\.slice\(0, 3\)\.map\(\(entity, index\) => \(\s*<CreateEntry/u,
    '快速新增区要遍历这一页的实体');
  assert.doesNotMatch(code, /\{entities\[0\] && <CreateEntry view=\{view\} entity=\{entities\[0\]\} \/>\}/u,
    '单一入口的旧写法不该还在');
});

// 遍历的必须是**这个角色新建得了**的那一批,不是声明顺序的前三个。
//
// 从前是 `entities.slice(0, 3)`:按声明顺序切,把 `PRIMARY_ACTION` 发给 index 0,而
// `CreateEntry` 自己查授权、查不过 `return null`。于是一个只读为主的角色(只能新建第二个
// 或第四个实体)拿到的是:主操作那一格渲染成空,它真的能按的入口挂着 `SECONDARY_ACTION`
// —— 整张首页一个填充按钮都没有。实测同一个产品,管理员的仪表盘有「新建」,普通用户 23 个
// 控件里零主操作,`judge --url` 的 `cta` 在四个视口上各报一次,修完 90 → 95。
// 授权要在**分配位置之前**查完,而不是在子组件里。
test('主操作在查完授权之后才分配，不是按声明顺序', () => {
  assert.match(code, /usePermissionsFor\(entities\)/u, '一次调用拿一批授权，不在循环里调 hook');
  assert.match(code, /creatableEntities\s*=\s*entities\.filter\(/u);
  assert.match(code, /createGrants\[entity\]\?\.canCreate && createEntryDeclared\(view, entity\)/u,
    '筛选用的判据要和 CreateEntry 自己那道拒绝完全同一个');
  assert.doesNotMatch(code, /\bentities\.slice\(0, 3\)\.map/u, '不许先按声明顺序切片再去查授权');
});

test('入口有上限，而且第一个才是主按钮', () => {
  // 上限的理由和这个文件里其它上限一样——环两个、构成两个、实体卡四个。一行放不下的入口
  // 不是入口，是一排看不出轻重的按钮。
  assert.match(code, /creatableEntities\.slice\(0, 3\)/u);
  assert.match(code, /className=\{index === 0 \? PRIMARY_ACTION : SECONDARY_ACTION\}/u,
    '主次要分得开：QA 也按「恰好一个实心主按钮」读这一页');
});

test('每个入口仍然自己查授权 —— 画不出来的按钮比没有更糟', () => {
  const entry = code.slice(code.indexOf('function CreateEntry('));
  // 读那道自我拒绝本身,不钉它的原句 —— 判据后来变严了(除了本页声明的 create,还认这个实体
  // 在别处被声明过),行为方向一个字没反,而钉住原句的断言变红了。要的是两件事:它拒绝得了
  // 自己,而且拒绝里问了这个人有没有新建权限。
  const refusal = /if \(![\s\S]{0,200}?\) return null;/u.exec(entry)?.[0] ?? '';
  assert.ok(refusal, '这道自我拒绝是快速新增区能安全展开的全部前提');
  assert.match(refusal, /permissions\.canCreate/u, '拒绝里必须问这个人有没有新建权限');
  // 合同那一半搬进了 `createEntryDeclared` —— 父层要在决定谁是主操作之前先知道谁会渲染,
  // 而那个判断只能是同一个。所以这里跟着搬:拒绝里引用它,而它自己仍然问 `viewAllows`。
  assert.match(refusal, /createEntryDeclared\(view, entity\)/u, '也必须问这个 View 声明了新建');
  const declared = /function createEntryDeclared\([\s\S]*?\n\}/u.exec(code)?.[0] ?? '';
  assert.ok(declared, 'createEntryDeclared 要是一个能被父层复用的纯函数');
  assert.match(declared, /viewAllows\(view, 'create'\)/u);
  assert.match(declared, /declaredSomewhere|candidate\.entities\.includes\(entity\)/u,
    '「别处声明过能新建这个实体」这一半不许在搬家时丢掉');
});

test('多个入口时按钮说得出新建的是什么', () => {
  // 一行里三个都写「新建」是三个一样的按钮。第一个不带宾语：它就是这一页的主体。
  assert.match(code, /nameTheEntity=\{index > 0\}/u);
  assert.match(code, /COPY\.createOf\(/u);
});

test('createOf 和这个文件里其它文案走同一条 pick，语言数也一样', () => {
  // `interface-copy` 门数的是 `pick({...})`，而一张少了几种语言的表正是这个仓库反复出现过的
  // locale 泄漏：产品里冒出一句英文，而每一道静态门都是绿的。
  // 按下标切，不按 `pick\(\{([^}]*)\}\)` 切：`createOf` 的表里有 `${what}`，而那个 `}`
  // 会让「到第一个右花括号为止」的写法在第一种语言上就断掉——一条读起来对、量的是别的东西
  // 的断言。
  const tableAt = key => {
    const start = source.indexOf(key);
    if (start === -1) return null;
    const open = source.indexOf('pick({', start);
    if (open === -1) return null;
    const close = source.indexOf('})', open);
    return close === -1 ? null : source.slice(open + 'pick({'.length, close);
  };
  const languages = table => new Set(
    [...table.matchAll(/(?:^|,)\s*'?([a-zA-Z-]+)'?\s*:/gu)].map(entry => entry[1]),
  );
  const createOf = tableAt('createOf:');
  assert.ok(createOf, 'createOf 要走 pick，而不是自己拼一句中文');
  const create = tableAt('  create: pick(');
  assert.deepEqual(
    [...languages(createOf)].sort(),
    [...languages(create)].sort(),
    'createOf 的语言集合要和它旁边的 create 一致',
  );
});
