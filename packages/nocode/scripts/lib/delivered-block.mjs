// 「可以交付了，交出去吧」和一条 `blocker` 级发现，同一份结果里一起打印。
//
// `judge` 自己的 `status` 回答的是**能不能量**：`blocked` 表示契约里没有 View，或者所有视口
// 都被跳过。它从来不回答量出来的东西好不好。所以一个低于阈值的页面一直是「报一条 finding，
// 同时宣布可交付」，两行在同一屏里互相矛盾——而 `stop` 那句话把矛盾往错的方向收了口：
// 「nothing above one is a defect」是对的，可这些恰恰是**低于**阈值的那些。
//
// 出处是一份交付的伊拉克医检实验室：`technician-workbench` 桌面端 75 分，`whitespace`
// 严重度 `blocker`——「bottom 63% of the first screen carries nothing」，最后一行有墨的是
// 第 17 行（共 48 行）——同一份结果里写着「This product is deliverable. Hand it over.」和
// 「Stop here」。那次运行照做了：停下、交付、一个字没提那条 blocker。它刚刚被这段话告诉
// 「已经没有什么要回答的了」。
//
// 只报不拦。序列确实闭合了，退出码仍然是 0——`deliveryState` 读的是流水账不是这里，57 个
// 页面拿 99 分的运行也确实没有失败。变的只是：交付声明现在会把仍然成立的东西念出来，而不是
// 盖在上面。
//
// 序列后来缩成 `scaffold → verify → smoke`，交付声明改由 `smoke` 打印：两个 judge 都是自评的
// 报告、各花几分钟，挂在 `judge --url` 上等于每趟运行都得为两份报告付钱才算交付。所以这里的
// `findings` 参数在主线上现在恒为空 —— 函数保留它，是因为 blocker 那条路仍要能被测试执行。
//
// 「只报不拦」后来划了一条界：见文件末尾的 `notDeliverableBlock`。四个功能性维度
// （404 / `undefined` 上屏 / 组件抛异常 / 390px 横向滚动）改退出码，其余照旧。这段话讲的
// `whitespace` blocker 正是**留在**这一侧的那类——它写在这里的第一天就是一份可以交付的
// 产品上的一条真发现，现在仍然是。
//
// 抽成一个纯函数而不是留在 `nocode.mjs` 的判支里，是因为留在那儿它只能靠跑一整趟带浏览器的
// `judge` 才会被执行一次——本仓已经付过一次学费：一个 warn 分支第一次触发就 ReferenceError，
// 而它的单测全绿，因为测的是 checker，不是那个把 checker 的返回格式化出来的调用方。

const STOP = 'Stop here unless the person who asked for it has said what is still wrong. '
  + 'Everything after this point is a second lap: `budget` counts it under '
  + '`afterDelivery` rather than against the fifteen minutes, and on the run this '
  + 'was measured on it was eighteen minutes of hero copy on a page already '
  + 'scoring 100. That includes `judge`: it is a report, not a stage, and the '
  + 'dimensions it reports are thresholds, so nothing above one is a defect.';

const IF_WRONG = 'Answer it upstream and re-run this sequence, rather than '
  + 'editing the generated app: `subtitle` in the payload for a landing page\'s '
  + 'one sentence, `nocode extend` for a missing view or verb, `fixtures --review` '
  + 'for values that read as generic.';

// 第二种「说了可交付，其实还有东西没答」：数据库里留着 QA 自己写进去的值。
//
// `smoke` 按设计会弄脏种子数据——它删一条、改一条、建一条，用「重新加载后还在不在」当断言，
// 然后回放 fixture 计划把能放回去的放回去。删和建它能撤销；**改不能**：被它改过的种子记录
// `version` 已经过 1，`replaySeedPlan` 拒绝重写属于别人的行。这一整套 `smoke` 都照实说了，
// 报在 `seedReplay.notReplayable` 下面，还附了一条 `seedRecovery` 路径。没有一处是错的。
//
// 错的是没人把这句话带到交付那一刻。一份交付的家庭记账产品：`smoke` 正是这样报的，`judge`
// 随后打 99 分、打印「This product is deliverable. Hand it over.」，运行照做停手。验收打开
// 费用管理，读到 `QA-Expense-1788194291473` 当供应商名，把整份演示数据判成「套模板的证据」。
// 两台仪器各自都诚实：smoke 知道库脏了，judge 从不问。
//
// 和 blockers 同一个形状，也同一个理由：不拦、不改退出码，只是不让「交出去吧」盖住它。
// 清除方式就是它产生的方式——下一趟干净的 `smoke` 写出的报告里没有 `seedRecovery`。
function seedResidueOf(smoke) {
  if (!smoke?.seedRecovery) return null;
  return {
    detail: 'The last `smoke` over this app left its database holding something no reader '
      + 'should be handed: a seed row it edited and cannot put back (its `version` is past 1, '
      + 'so the replay refuses to overwrite it), a row it created, or a row that never came '
      + 'back. Those values are on the pages the reader opens next — a `QA-<Entity>-<timestamp>` '
      + 'sitting in a column reads as unfinished demo data, because that is what it is.',
    notReplayable: smoke.seedReplay?.notReplayable ?? [],
    qaRecordsLeft: smoke.qaRecordsRemoved?.kept ?? [],
    recovery: smoke.seedRecovery,
    thenRerun: 'Run the three steps in `recovery`, then `nocode smoke <root> --url <url>` '
      + 'again — this block is written from that report and goes away when the report has '
      + 'no `seedRecovery` in it.',
  };
}

/**
 * 交付声明。`state` 来自 `deliveryState(ledger)`，`findings` 是可选的 `judge` 发现（主线
 * 从 `smoke` 调用时传空），`smoke` 是这个 app 这一趟 / 上一趟 `nocode smoke` 的判决
 * （`.manus/smoke-report.json` 的 `verdict`），没有就传 `null`。
 *
 * 序列没闭合就返回 `null` —— 调用方据此不写 `delivered` 这个键，和从前一样。
 */
export function deliveredBlock(state, findings = [], smoke = null) {
  if (!state?.closesNow && !state?.closedBefore) return null;
  const blockers = (Array.isArray(findings) ? findings : [])
    .filter(item => item?.severity === 'blocker');
  const residue = seedResidueOf(smoke);
  const head = {
    status: state.closesNow ? 'now' : 'already',
    sequence: 'scaffold → verify → smoke, all ok',
  };
  // 「交出去吧」和 `stop` 只有在两样都没有的时候才成立：`stop` 说的是「已经没有什么要回答
  // 的了」，而下面每一种都是「还有」。
  if (blockers.length === 0 && residue === null) {
    return {
      ...head,
      detail: state.closesNow
        ? 'This product is deliverable. Hand it over.'
        : 'This root was already deliverable before this run; this is a second lap.',
      stop: STOP,
      ifSomethingIsWrong: IF_WRONG,
    };
  }
  const outstanding = [
    blockers.length > 0
      ? `${blockers.length} blocker-severity finding(s) stand on the pages it measured — named `
        + 'above, with the page and the viewport each one is on'
      : null,
    residue
      ? 'its own `smoke` left values in the database that the fixture plan does not contain — '
        + 'named under `seedResidue`, with the way to clear them'
      : null,
  ].filter(Boolean);
  return {
    ...head,
    ...(blockers.length > 0
      ? {
        blockers: blockers.map(item => ({
          viewId: item.viewId,
          viewport: item.viewport,
          dimension: item.dimension,
          message: item.message,
          fix: item.fix,
        })),
      }
      : {}),
    ...(residue ? { seedResidue: residue } : {}),
    detail: `The sequence closed, and ${outstanding.join('; and ')}. `
      + 'This is a product to hand over *with* those said out loud, not a product with nothing '
      + 'left to answer. Answer them and re-run, or hand it over and say what it carries; '
      + 'either is a decision, and printing neither is not.',
    ifSomethingIsWrong: IF_WRONG,
  };
}

/**
 * 第三种情况，也是唯一一种不该走到「交付」这个词的：页面本身不工作。
 *
 * 上面两块回答的都是「可以交，但要把还成立的东西念出来」——一页太空、库里留着 QA 写的值，
 * 收货的人读完可以自己决定收不收。404、`undefined` 印在屏幕上、组件抛异常、390px 横向滚动
 * 不是可以这样决定的东西：没有哪个分数抵得过它们，`scoreApp` 把它们单列在 `disqualifying`
 * 里就是为了不让平均分吸收掉。
 *
 * 和上面两块的区别在于它**改退出码**。流水账记的是退出码
 * （`status: process.exitCode ? 'fail' : 'ok'`）。`judge` 已不在发布序列里，所以这不会
 * 让序列重开——但一份带着 404 的产品不该被交出去，退出 1 是这份报告能说的最诚实的话；
 * 这也正是 `fill`/`whitespace` 不放进这张名单的原因：它们是「带着它们一起交」那一类。
 *
 * 传空数组返回 `null`，调用方据此不写这个键。
 */
export function notDeliverableBlock(disqualifying = []) {
  const items = Array.isArray(disqualifying) ? disqualifying : [];
  if (items.length === 0) return null;
  return {
    count: items.length,
    detail: `${items.length} finding(s) above put a page in a state no score offsets: a `
      + 'route the app does not serve, a value that reached the screen as `undefined`, a '
      + 'View that threw, or a sideways-scrolling phone layout. Named under '
      + '`disqualifying`, with the page and viewport each is on.',
    thenRerun: 'Answer them upstream — `nocode extend` for a View the contract routes but '
      + 'nothing draws, `fixtures --review` for a value that did not survive formatting — '
      + 'then re-run `judge`. This run is recorded as a failure: `judge` is a report rather '
      + 'than a release stage, but a product carrying one of these is not one to hand over, '
      + 'whatever `smoke` said.',
  };
}
