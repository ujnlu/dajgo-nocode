import assert from 'node:assert/strict';
import test from 'node:test';
import { pageGuards, liveCode } from '../scripts/capability-coverage.mjs';

// 一个撇号能让整页的授权判据归零。
//
// `liveCode` 遇到 `'` 就一路扫到下一个 `'`,不管跨多少行 —— 而 JSX 正文里的撇号写起来与字符串
// 定界符一模一样:`<p>A parent's figure is the sum of the …</p>`。那一个 `'` 从这里吞到文件后面
// 的下一个引号,连同中间的活代码一起;整页因此读不出它自己的守卫,`judge --business` 记一条
// `authorizationGuardMissing` blocker,整份交付 disqualified —— 而 `viewReachableBy` 与
// `<ReadGate>` 一个字没少。
//
// 单引号与双引号字符串**不能跨行**,所以没闭合就不是字符串。反引号照旧。全树标定(758 个
// `.tsx`):输出改变 6 个文件,方向全是改动后多保留活代码,没有一个反向。
const GUARD = `
export default function P() {
  const view = viewById("v");
  const { role, visibleViewIds } = useActor();
  if (!view) return null;
  if (!viewReachableBy("v", role, navigationRolesFor("v"), visibleViewIds)) {
    return <div role="alert" data-route-denied="true" />;
  }
  return (<ReadGate entity={view.entities[0]}><Body /></ReadGate>);
}`;

test('an apostrophe in JSX prose does not hide the page it sits on', () => {
  const plain = 'function Body() { return (<p>A parent figure is the sum.</p>); }' + GUARD;
  const prose = "function Body() { return (<p>A parent's figure is the sum.</p>); }" + GUARD;
  for (const [what, source] of [['without', plain], ['with', prose]]) {
    const guards = pageGuards(source);
    assert.equal(guards.refusesRoute, true, `route guard, ${what} the apostrophe`);
    assert.equal(guards.refusesRead, true, `read guard, ${what} the apostrophe`);
  }
});

test('an unclosed quote stops at its own line rather than swallowing the rest of the file', () => {
  const source = "const a = <p>it's here</p>;\nconst reachable = viewReachableBy('v');\n";
  assert.match(liveCode(source), /viewReachableBy/u,
    '换行之后的代码不该被上一行的撇号吞掉');
});

test('a template literal still spans lines', () => {
  const source = 'const a = `one\ntwo`;\nconst b = 1;\n';
  const live = liveCode(source);
  assert.doesNotMatch(live, /two/u, '反引号本来就可以跨行，模板字面量的内容照旧被抹掉');
  assert.match(live, /const b/u);
});
