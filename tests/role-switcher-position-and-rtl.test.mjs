import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

const ROLE_SWITCHER = new URL(
  '../packages/forge/templates/web-db-user/client/src/business/RoleSwitcher.tsx',
  import.meta.url,
);

// `relative` on the root wrapper is not a style opinion, it is what the panel below
// positions against -- `className={className ?? 'relative inline-block'}` replaced it
// outright the moment a caller passed any className of their own, silently: no error,
// the panel just positions against whatever positioned ancestor happens to be next up
// the tree (a page shell, a card, or the viewport with none) instead of the trigger.
// Reported live: an app that customized the switcher's root spacing had its option
// panel floating away from the trigger, overlapping unrelated page content. Verified
// directly with Playwright after the fix: with a custom `className="ml-2"` passed, the
// open panel's top edge landed exactly at the trigger's bottom edge (0px gap) instead
// of drifting elsewhere.
test('the root className is merged with the required relative positioning, not replaced', async () => {
  const source = await readFile(ROLE_SWITCHER, 'utf8');
  assert.match(source, /className=\{cn\('relative inline-block', className\)\}/u);
  assert.doesNotMatch(source, /className=\{className \?\? 'relative inline-block'\}/u);
  assert.match(source, /import \{ cn \} from '@\/lib\/utils';/u);
});

// A physical CSS side (`right`) does not follow `dir="rtl"`; a logical one
// (`end`, i.e. `inset-inline-end`) does. `right-0` pinned the panel to the same
// physical edge regardless of the page's own direction -- correct by accident in LTR,
// wrong in RTL, where it lands on the trigger's far edge instead of its near one.
test('the open panel uses a logical (RTL-aware) inline-end position, not a physical right', async () => {
  const source = await readFile(ROLE_SWITCHER, 'utf8');
  // Substrings, not the whole literal: the panel's class list is legitimately extended
  // over time (a max-height/scroll floor landed the same session this test was written),
  // and pinning to the exact original string would fail on every unrelated, correct
  // addition to it -- the property under test is "logical end, not physical right",
  // not "the class list never grows".
  // 读 `cn(...)` 的实参，不是「从某个字面量往后数 200 字符」。原先那种切法假定这一行是
  // 单行写法，而这份类名列表本来就会长（一个 max-height/scroll 下限、一个不透明表面下限
  // 先后落在这里），第二次增长就把切片切到了注释上，断言在一个正确的改动上变红。
  const open = source.match(/className=\{open\s*\?\s*cn\(([\s\S]*?)\)\s*:\s*undefined\}/u);
  assert.ok(open, 'the open panel must still build its class list through cn()');
  const panelClassLine = open[1];
  assert.match(panelClassLine, /\bend-0\b/u);
  assert.doesNotMatch(panelClassLine, /\bright-0\b/u);
});

// This assertion used to read the other way -- it pinned `optionClassName ?? TOUCH_FLOOR`
// as deliberate replace-not-merge semantics, on the file's own then-comment that the
// option's class "overrides it like any other class". That was wrong, and the cost was
// visible in a delivered product: the no-code shell passes an `optionClassName` naming
// only a width, a radius, a size and a hover tint, so `??` handed the option the whole
// class list and took `inline-flex`, `min-h-11` and `px-3` away with it. The panel then
// opened as four centred, unpadded strings -- `display:inline-block` with the UA sheet's
// `text-align:center`, which is also why `justify-start` in that override did nothing --
// under a trigger that was styled correctly, because the trigger takes
// `cn(TOUCH_FLOOR, triggerClassName)` and the option did not.
//
// Browser QA could not catch it either: `undersizedTouchTargets` measures *visible*
// controls, and the panel is `hidden` until opened, so a 44px floor removed here is
// removed silently. A floor that a caller drops by using the prop next to it is not a
// floor, and this is now the only one of the four className props in the file that is
// not merged.
//
// The override still wins, which is the property the old assertion was protecting:
// `optionClassName` is `cn`'s *last* argument, so tailwind-merge resolves a conflicting
// class in the caller's favour (`min-h-9` beats `min-h-11`, `px-4` beats `px-3`). What
// it can no longer do is remove a class it never mentioned.
test('optionClassName merges onto the touch floor, and still wins class-for-class', async () => {
  const source = await readFile(ROLE_SWITCHER, 'utf8');
  assert.match(source, /className=\{cn\(TOUCH_FLOOR, optionClassName\)\}/u);
  assert.doesNotMatch(source, /optionClassName \?\? TOUCH_FLOOR/u);
});

// `ViewNav.tsx`'s own `TOUCH_FLOOR` already carries `whitespace-nowrap`, added after a
// live incident (a dealer-management app's own "更多 1" overflow toggle rendered as
// 更/1/多 stacked three lines tall) and its comment explicitly frames it as shared with
// "the persona control" -- this file. It never actually had it. Without it, any option
// button squeezed toward `min-w-11` by its flex container wraps CJK text one character
// per line; reported live on a dark-theme switcher whose four options
// ("管理員"/"預約營運"/"寵物飼主"/"訪客") each split across two lines in a panel too
// narrow for any of them to read as a word.
test('the shared TOUCH_FLOOR carries whitespace-nowrap, matching ViewNav.tsx\'s already-fixed floor', async () => {
  const source = await readFile(ROLE_SWITCHER, 'utf8');
  assert.match(source, /const TOUCH_FLOOR = '[^']*\bwhitespace-nowrap\b[^']*';/u);
});

// The trigger button and every option button both render off `TOUCH_FLOOR` (directly,
// or merged via `cn` for the trigger's `triggerClassName` override) -- the nowrap floor
// has to actually reach both sites, not just live in the constant unused.
test('both the trigger and the option buttons render with TOUCH_FLOOR', async () => {
  const source = await readFile(ROLE_SWITCHER, 'utf8');
  assert.match(source, /className=\{cn\(TOUCH_FLOOR, triggerClassName\)\}/u);
  assert.match(source, /className=\{cn\(TOUCH_FLOOR, optionClassName\)\}/u);
});

// 面板的不透明表面是下限，不是留给调用方的风格选择。
//
// `absolute` 把面板抬出文档流，没有背景它就是透明的 —— 选项直接画在页面内容之上。
// 一个生成的 ToC 产品上实测（面板打开，computed style）：
//   background-color: rgba(0, 0, 0, 0) / border-top-width: 0px / padding: 0px
// 六个角色名压在文章封面图上。ToB 外壳一直看着是对的，恰恰是它掩盖了这件事：
// `render-app.mjs` 给侧栏传了 `rounded-md border bg-popover p-1`，而 ToC 表头那行
// 调用的是 `<RoleSwitcher />`，一个 prop 都不传。
//
// 与 `TOUCH_FLOOR` 和 `max-h-[50vh]` 同一条道理：只有当调用方记得打扮它才可读的默认值，
// 不是默认值。加下限之后同一个探针在同一页读到 rgb(255,255,255) / 1px solid / 4px。
test('the open panel carries an opaque surface floor, so a caller that passes nothing is still legible', async () => {
  const source = await readFile(ROLE_SWITCHER, 'utf8');
  const open = source.match(/className=\{open\s*\?\s*cn\(([\s\S]*?)\)\s*:\s*undefined\}/u);
  assert.ok(open, 'the open panel must still build its class list through cn()');
  const [, args] = open;
  for (const required of ['bg-popover', 'text-popover-foreground', 'border', 'rounded-md', 'p-1', 'shadow-md']) {
    assert.ok(args.includes(required), `panel floor is missing ${required}`);
  }
  // `panelClassName` 必须排在最后：`cn` 是 twMerge，靠后者取胜，调用方才覆盖得掉下限。
  // 反过来写会让 ToB 侧栏的 `w-full min-w-full` 输给这里的 `min-w-[8rem]`。
  const floorAt = args.indexOf('bg-popover');
  const callerAt = args.indexOf('panelClassName');
  assert.ok(callerAt > floorAt, 'panelClassName must come after the floor so the caller still wins');
});

// 颜色只走语义 token：pack 编译出的调色板仍然决定它长什么样。写死一个十六进制或
// `bg-white` 会让每个 pack 的下拉长得一样，也会在暗色 pack 上直接翻车。
test('the panel floor spells colour as a token, never as a literal or a dark: variant', async () => {
  const source = await readFile(ROLE_SWITCHER, 'utf8');
  assert.doesNotMatch(source, /bg-(?:white|black|\[#)/u);
  assert.doesNotMatch(source, /\bdark:/u);
});

// 面板宽度下限，和它旁边那条 nowrap 下限是一对。
//
// 选项按钮带 `whitespace-nowrap`（见 `TOUCH_FLOOR` 自己的注释：CJK 逐字换行比不带样式更
// 糟）。一个撑不到最宽选项的面板，因此不是把标签折行，而是把它**切断**——`overflow-y: auto`
// 会把 `overflow-x` 计算成 `auto`，标签在面板边框处被切掉，剩下的部分只能靠一次没人会在
// 四行下拉里去找的横向滚动才够得着。两条下限各自都对，合在一起是错的。
//
// 线上反馈的生成产物，按 shell 自己的 `lg:w-56` 轨道复现：面板 clientWidth 200、
// scrollWidth 211，`Admin Ibrahim（超级管理员）` 被切 16px、`Worker/Technician（员工/技师）`
// 被切 30px，都是从字形中间切断。修复后同一测量 scrollWidth === clientWidth，LTR 与 RTL
// 都是 0 溢出。
//
// 断的是这条不变式本身，不是某个类名的拼写：只要选项还带 nowrap，面板就必须有一个能超出
// 容器的宽度，而 shell 就不能把它钉死。
test('an option that never wraps needs a panel that can grow to it', async () => {
  const source = await readFile(ROLE_SWITCHER, 'utf8');
  const floor = source.match(/const TOUCH_FLOOR = '([^']*)'/u)?.[1] ?? '';
  const open = source.match(/className=\{open\s*\?\s*cn\(([\s\S]*?)\)\s*:\s*undefined\}/u);
  assert.ok(open, 'the open panel must still build its class list through cn()');
  const [, args] = open;

  if (floor.includes('whitespace-nowrap')) {
    // `min-w-*` 回答不了这个问题：最小值管不住最大值，而 `absolute` + `width:auto` 的
    // 缩放拟合仍然被包含块的两条边界住——在侧栏里那就是轨道本身。`w-max`
    // (`width: max-content`) 是唯一一个忽略这个边界、去问内容的写法。
    assert.match(args, /\bw-max\b/u,
      'the panel must size to its widest option, or a nowrap option is sliced at the border');
    // 同时要有上界，否则一条病态长的标签会跑出屏幕外。
    assert.match(args, /\bmax-w-\[/u,
      'and be bounded, so a pathological label cannot run off the viewport');
  }
});

// shell 侧的另一半：调用方排在 `cn` 最后，所以它写 `w-full` 就能把上面那条下限盖掉，
// 而它当初就是这么盖的。
test('the ToB rail does not pin the panel back to the rail width', async () => {
  const shell = await readFile(
    new URL('../packages/nocode/scripts/render-app.mjs', import.meta.url),
    'utf8',
  );
  // 先切出 `<RoleSwitcher` 那个元素本身,再找它自己的 `panelClassName`。轨道上排在它前面的
  // 控件也传 `panelClassName={cn(...)}`(`RecordSearch` 就是一个,写成单行
  // `cn(RAIL_PANEL_UP, 'mb-2')}`),而「换行 + 缩进 + `)}`」这个收尾条件在单行那种上匹配不上
  // —— 于是 `[\s\S]*?` 会从那一处一路吞到 `RoleSwitcher` 的 `cn(` 收尾,把中间的
  // `className="w-full"`(触发器要撑满轨道,这是对的)也圈进来,判据于是红在一个与面板宽度
  // 无关的类名上。
  //
  // 锚点要的是**带属性那一个**:轨道上方另有一处 `<RoleSwitcher />`,自闭合、不传任何 class,
  // 从它切起等于没切。
  const element = shell.match(/<RoleSwitcher\n[\s\S]*?\n\s*\/>/u)?.[0] ?? '';
  assert.ok(element, 'the rail must still render a RoleSwitcher with its own class props');
  const panel = element.match(/panelClassName=\{cn\(([\s\S]*?)\n\s*\)\}/u)?.[1] ?? '';
  assert.ok(panel, 'the rail must still pass a panelClassName');
  assert.doesNotMatch(panel, /(?<![-\w])w-full(?![-\w])/u,
    'w-full beats the floor\'s w-max and slices every persona label longer than the rail');
  assert.match(panel, /\bmin-w-full\b/u,
    'still never narrower than the rail — a minimum is the half that was always right');
  // 面板从被钉住的 end 边生长会长到屏幕外面去；轨道要锚在 start 边，往内容区生长。
  // 逻辑属性，所以 RTL 产物（ar-SA，轨道在右）自动是镜像，不需要第二条规则。
  assert.match(panel, /\bstart-0\b/u);
  assert.match(panel, /\bend-auto\b/u);
});
