// 从状态机的**转移图结构**推每个状态的极性。
//
// ## 这个模块存在的理由
//
// R15 Lane A 要在两条路之间选一条:路 1「从转移图结构推极性」,路 2「不推,改成要求作者写」。
// 这个选择不能凭直觉 —— 出厂语料里有 866 个字段**同时**带 `options[].category` 和
// `transitions`,合计 3561 条 `category` 标注(`active 1386 / done 834 / open 827 /
// cancelled 514`)。有这么大一块带标注的语料,「推得准不准」是一个可以量的数,不是一个可以
// 讨论的立场。这个模块就是那把尺子:一个只读结构的纯函数,加一份逐类准确率。
//
// **它不接线到任何生产路径。** 接线是 Lane A 的事。这里只交函数、测试和数。
//
// ## 只读结构 —— 这是这个模块的全部纪律
//
// 仓库里已经有 11 个读名字的猜测器(`summaryFieldsFor` 的类型排序、`categoricalStyle` 的
// 声明序取色、`AUTHORITY_FIELD_NAME` 的五词英文白名单、`landing-plan.ts` 的七正则加 20 词
// 白名单……),这里不长第 12 个。允许读的输入是**全集**,逐条列在这里:
//
//   1. `options[].value` —— 只当**图的顶点标识**用,拿来跟 `transitions[].from/to` 对齐。
//      不做正则、不做子串、不查词表、不看是不是中文。把它换成 `s0`/`s1` 输出必须逐位不变。
//   2. `transitions[].from` / `transitions[].to` —— 边的方向。
//   3. `transitions[].terminalType` —— 作者在**边**上写下的终态类型(`completed` /
//      `terminated`)。这是声明不是拓扑,所以它在下面被单独隔成一层证据强度,
//      `topologyOnly` 开关可以把它关掉。
//
// **不读** `options[].label`、`options[].color`、`options[].category`、`doneRatio`、
// `isClosed`,也不读字段名和实体名。后三样是**验证标签**不是特性 —— R15-PLAN 第三条纠正
// 已经点明 `doneRatio`/`isClosed` 在整个渲染器和 scripts 里零消费者,拿它当真值,不拿它当
// 输入。`state-polarity-accuracy.test.mjs` 用打乱名字的行为断言把这条钉死。
//
// ## 判据(四条,按语料量过的顺序)
//
// 状态在图里只有四个结构位置,而这四个位置恰好一对一映射到出厂语料的四个极性值:
//
//   出度>0 且入度=0   起点        → open       语料 805/824 = 97.7%
//   出度>0 且入度>0   中途        → active     语料 1326/1425 = 93.1%
//   出度=0            终态        → done 或 cancelled,靠下面第三、四条分
//
// 入度/出度都**排除回边**(reopen:「已完成 → 待处理」这种)。不排的话语料上有 155 个
// `open` 被判成 `active` —— 因为「重开」这条边给起点灌了入度。回边用 DFS 的 gray-back 判,
// 不用声明顺序 —— 声明顺序是作者的排版习惯,不是结构。排除回边把 `open` 的召回从 81.2%
// 拉到 97.7%,这是这个模块里单条收益最大的一处。
//
// ### 终态里 done 和 cancelled 分得开吗 —— 这是这一轮真正要回答的那一问
//
// 分得开,而且**两个信号互相独立地都成立**:
//
// 第三条,`terminalType`(声明层证据,`strong`):语料上 893 条 `completed` 里 890 条指向
// `done`、1242 条 `terminated` 里 1226 条指向 `cancelled` —— 逐边准确率 99.0%。而且它覆盖
// 1244 个终态里的 1233 个(99.1%)。一旦作者在边上写了 `terminalType`,这一问就已经被作者
// 自己答完了,不需要推。
//
// 第四条,入度不对称(纯拓扑证据,`weak`):R15-PLAN 猜的那个形状在语料上**成立** ——
// 「随时可取消」⇒ cancelled 入度高,「走完才完成」⇒ done 入度低:
//
//   done       n=759   入度均值 1.06   中位数 1   p90 = 1
//   cancelled  n=474   入度均值 2.45   中位数 2   p90 = 3
//
// 两个分布几乎不重叠,所以阈值就是最朴素的那个:**入度 1 判 done,入度 ≥2 判 cancelled**。
// 语料上这条纯拓扑规则在终态上是 717+441 / 1233 = 93.9%。**低于 95%**,所以它单独不够用 ——
// 这正是它被标成 `weak` 的原因,也是下面 `polarityDecision()` 在只有 weak 证据时会
// **拒绝作答**的原因。
//
// 两条叠起来(terminalType 优先,缺了才落到入度)在终态上是 99.0%,全体 3561 条标注上是
// 96.4%。**这个数过 95%,但它过线靠的是 terminalType 这个声明**,不是靠拓扑。所以这个模块
// 报出来的建议是有条件的,见 `polarityAccuracy()` 的两组数与测试里的结论。
//
// ### 那个实测反例:`待处理 → 已交付 → 已取消`
//
// R15-PLAN 点名要求解释这个图(frappe-complex-03 那道 0.046 的题)。它没有 `terminalType`、
// 没有 `category`、连 `label` 都没有,而唯一的终态是「已取消」。
//
// 拓扑上这个图和「待处理 → 进行中 → 已完成」**逐位同构**:一条三节点链,终态入度 1、
// 来源是链上倒数第二个点。第四条判据看到入度 1,只能说 done。**结构里没有任何东西能区分
// 这两个图** —— 区别全在状态名里,而读名字是这个模块明令禁止的那件事。
//
// 所以这里不硬撑:`polarityDecision()` 在**唯一终态、入度 1、无 `terminalType`** 这个拓扑上
// 返回 `{ polarity: null, refused: true, reason: 'SOLE_TERMINAL_WITHOUT_TERMINAL_TYPE' }`。
// 理由不是「准确率不够」,是**信息量不够**:一条链的末端在结构上既可以是完成也可以是废止,
// 硬猜一个就是 50% 的概率把「已取消」染成绿色。R15-PLAN 的共同纪律写着「猜错 `category`
// 让『已取消』变绿」是明令要避免的那类错,而拒答比猜错便宜 —— 拒答只是少一个声明,猜错是
// 渲染出一个看起来正常但语义相反的页面。
//
// 拒答的代价可以量:语料上 866 个字段里 418 个只有一个终态,其中绝大多数带 `terminalType`,
// 真正落进拒答的见 `polarityAccuracy()` 报出的 `refused` 计数。

const FORWARD = 'forward';
const BACK = 'back';

/** 极性的四个值,与出厂语料 `options[].category` 的闭合四值一致。 */
export const POLARITIES = Object.freeze(['open', 'active', 'done', 'cancelled']);

// `terminalType` 的两个合法值,以及它们各自对应的极性。
//
// 这张表是这个模块里唯一一处「字符串 → 极性」的映射,而它映的是**声明的键值**不是状态名:
// `terminalType` 是作者亲手写在 `transitions[]` 上的枚举,读它跟读 `type: 'status'` 是同一
// 件事。把它单拎成一张两行的表,是为了让「只读结构」那条测试能逐行验:除了这里,代码里不许
// 再有任何地方拿字符串常量去决定极性。
const TERMINAL_TYPE_POLARITY = new Map([['completed', 'done'], ['terminated', 'cancelled']]);

const edgeKey = (from, to) => `${from}\u0000${to}`;

const stringOf = value => (typeof value === 'string' ? value : '');

/**
 * 把字段上的 `options` / `transitions` 读成一张图。
 *
 * 顶点集**只**取 `options[].value` —— 转移里出现而选项里没有的状态是作者的笔误(语料上 3 个),
 * 它不该凭空长出一个顶点来。反过来,选项里有而转移里没提的状态(语料上 16 个)是孤立点,
 * 出入度都 0,下面会被判成无法作答。
 */
export function transitionGraph(field) {
  const options = Array.isArray(field?.options) ? field.options : [];
  const transitions = Array.isArray(field?.transitions) ? field.transitions : [];

  const states = [];
  const seen = new Set();
  for (const option of options) {
    const value = typeof option === 'string' ? option : stringOf(option?.value);
    if (value === '' || seen.has(value)) continue;
    seen.add(value);
    states.push(value);
  }

  const edges = [];
  for (const transition of transitions) {
    const from = stringOf(transition?.from);
    const to = stringOf(transition?.to);
    if (!seen.has(from) || !seen.has(to)) continue;
    edges.push({
      from,
      to,
      // 只认这张表里的两个键。别的字符串一律当没写 —— 认一个开放集合就等于开始读词表。
      terminalType: TERMINAL_TYPE_POLARITY.has(transition?.terminalType) ? transition.terminalType : null,
    });
  }

  return { states, edges };
}

/**
 * 回边标记。自环算回边;指向 DFS 灰色祖先的边算回边。
 *
 * 从入度 0 的顶点起 DFS,剩下的顶点(全在环里)再按 `states` 顺序补跑 —— 补跑那一段的
 * 顺序确实依赖 `states` 的顺序,但 `states` 的顺序来自 `options` 的声明顺序,而声明顺序
 * 是**结构**(数组下标),不是名字。打乱名字不改变它。
 */
export function classifyEdges(graph) {
  const { states, edges } = graph;
  const adjacency = new Map(states.map(state => [state, []]));
  for (const edge of edges) adjacency.get(edge.from).push(edge);

  const WHITE = 0; const GRAY = 1; const BLACK = 2;
  const color = new Map(states.map(state => [state, WHITE]));
  const kind = new Map();

  const visit = state => {
    color.set(state, GRAY);
    for (const edge of adjacency.get(state)) {
      if (edge.to === state) { kind.set(edgeKey(edge.from, edge.to), BACK); continue; }
      const next = color.get(edge.to);
      if (next === GRAY) { kind.set(edgeKey(edge.from, edge.to), BACK); continue; }
      if (!kind.has(edgeKey(edge.from, edge.to))) kind.set(edgeKey(edge.from, edge.to), FORWARD);
      if (next === WHITE) visit(edge.to);
    }
    color.set(state, BLACK);
  };

  const rawInDegree = new Map(states.map(state => [state, 0]));
  for (const edge of edges) {
    if (edge.from === edge.to) continue;
    rawInDegree.set(edge.to, rawInDegree.get(edge.to) + 1);
  }
  for (const state of states) if (rawInDegree.get(state) === 0 && color.get(state) === WHITE) visit(state);
  for (const state of states) if (color.get(state) === WHITE) visit(state);

  return edges.map(edge => ({
    ...edge,
    kind: kind.get(edgeKey(edge.from, edge.to)) ?? FORWARD,
  }));
}

/**
 * 每个状态的结构位置:排除回边后的出入度、终态与否、入边、以及入边上的 `terminalType`。
 */
export function statePositions(field) {
  const graph = transitionGraph(field);
  const classified = classifyEdges(graph);

  const positions = new Map(graph.states.map(state => [state, {
    state,
    outDegree: 0,
    inDegree: 0,
    inEdges: [],
    reopenedFrom: 0,
    terminalTypes: [],
  }]));

  for (const edge of classified) {
    const source = positions.get(edge.from);
    const target = positions.get(edge.to);
    if (edge.terminalType) target.terminalTypes.push(edge.terminalType);
    if (edge.kind === BACK) { target.reopenedFrom += 1; continue; }
    source.outDegree += 1;
    target.inDegree += 1;
    target.inEdges.push(edge);
  }

  const terminals = graph.states.filter(state => positions.get(state).outDegree === 0
    && (positions.get(state).inDegree > 0 || positions.get(state).reopenedFrom > 0));

  for (const state of graph.states) {
    const position = positions.get(state);
    position.isTerminal = position.outDegree === 0 && (position.inDegree > 0 || position.reopenedFrom > 0);
    position.isIsolated = position.outDegree === 0 && position.inDegree === 0 && position.reopenedFrom === 0;
    position.terminalCount = terminals.length;
  }

  return { states: graph.states, edges: classified, positions, terminals };
}

/**
 * 单个状态的极性判定。返回 `{ polarity, evidence, refused, reason }`。
 *
 * `evidence` 是证据强度,不是置信度分数 —— 分数会诱人去调阈值,强度只有三档,对应三条来源
 * 不同的判据:
 *
 *   `'strong'`  作者在入边上写的 `terminalType`(逐边 99.0%),或非终态的出入度(97.7% / 93.1%)
 *   `'weak'`    终态上的入度不对称(93.9%,单独不过 95%)
 *   `null`      拒答
 *
 * @param {object} options
 * @param {boolean} [options.topologyOnly] 关掉 `terminalType`,只看拓扑。用来把「过 95% 靠
 *   的是声明还是拓扑」这一问量出来。
 * @param {boolean} [options.allowWeak] 允许 weak 证据落地。默认 `false` —— 默认拒答。
 */
export function polarityDecision(position, options = {}) {
  const topologyOnly = options.topologyOnly === true;
  const allowWeak = options.allowWeak === true;

  if (!position || position.isIsolated) {
    return { polarity: null, evidence: null, refused: true, reason: 'STATE_NOT_IN_TRANSITION_GRAPH' };
  }

  // 先看作者在入边上写没写 `terminalType` —— **在看出入度之前**。
  //
  // 这个顺序是实测调过来的,反过来会掉 2.1 个点。第一版把 `terminalType` 放在「终态」分支
  // 里面,于是只有出度 0 的状态才去看它,准确率 0.9621。语料上最大的一类错(134 条错里的
  // 65 条)全是同一个形状:一个状态的入边上写着 `terminalType: 'completed'`,而它自己**还有
  // 出边**(`已签收 → 已评价`、`Approved → Published` 这种,完成之后还能再往下走)。按出度
  // 判它是「中途」,于是判成 active,而作者已经明说了它是 done。
  //
  // 根子在语义:`terminalType` 描述的是**这条边落到的那个状态是什么**,不是「这条边之后图就
  // 结束了」。它是一个关于目标状态的声明,所以它跟目标状态的出度无关。改成先读声明后,
  // 准确率 0.9621 → 0.9833,覆盖率一位不变(0.9916)—— 纯赚,没有代价。
  if (!topologyOnly) {
    const declared = new Set(position.terminalTypes);
    if (declared.size === 1) {
      return {
        polarity: TERMINAL_TYPE_POLARITY.get([...declared][0]),
        evidence: 'strong',
        refused: false,
        reason: 'DECLARED_TERMINAL_TYPE',
      };
    }
    if (declared.size > 1) {
      // 同一个状态的入边上写了互相矛盾的 terminalType。作者自己没说清,别代他说。
      return { polarity: null, evidence: null, refused: true, reason: 'CONFLICTING_TERMINAL_TYPE' };
    }
  }

  if (!position.isTerminal) {
    // 出度>0 且没有声明。入度(排除回边后)决定它是起点还是中途。
    return position.inDegree === 0
      ? { polarity: 'open', evidence: 'strong', refused: false, reason: 'NO_FORWARD_PREDECESSOR' }
      : { polarity: 'active', evidence: 'strong', refused: false, reason: 'FORWARD_PREDECESSOR_AND_SUCCESSOR' };
  }

  // 终态,而且没有 terminalType。剩下的全部证据是入度不对称,而它单独只有 93.9%。
  //
  // 这里再多一道:**唯一终态且入度 1** 的拓扑上直接拒答,不管 `allowWeak`。理由在文件头
  // 那段「实测反例」里 —— `待处理→已交付→已取消` 和 `待处理→进行中→已完成` 在结构上逐位
  // 同构,判 done 是 50% 概率把取消染绿。这不是准确率问题,是信息量问题,放宽阈值不解决。
  if (position.terminalCount === 1 && position.inDegree <= 1) {
    return {
      polarity: null,
      evidence: null,
      refused: true,
      reason: 'SOLE_TERMINAL_WITHOUT_TERMINAL_TYPE',
    };
  }

  const polarity = position.inDegree >= 2 ? 'cancelled' : 'done';
  return allowWeak
    ? { polarity, evidence: 'weak', refused: false, reason: 'TERMINAL_IN_DEGREE_ASYMMETRY' }
    : { polarity: null, evidence: 'weak', refused: true, reason: 'WEAK_EVIDENCE_NOT_ALLOWED' };
}

/**
 * 一个字段上全部状态的极性。返回 `Map<state, decision>` —— 顺序跟 `options` 一致,
 * 这样「打乱名字输出逐位不变」可以按位比。
 */
export function fieldPolarity(field, options = {}) {
  const { states, positions } = statePositions(field);
  const result = new Map();
  for (const state of states) result.set(state, polarityDecision(positions.get(state), options));
  return result;
}

/**
 * 逐位可比的极性序列:只保留 `polarity` / `evidence` / `reason`,丢掉状态名。
 * 打乱名字的行为测试拿它逐位比对。
 */
export function polaritySignature(field, options = {}) {
  return [...fieldPolarity(field, options).values()]
    .map(decision => `${decision.polarity ?? '-'}:${decision.evidence ?? '-'}:${decision.reason}`);
}

/**
 * 在带标注的语料上算混淆矩阵与逐类准确率。
 *
 * `corpus` 是 `[{ field, truth: Map<state, category> }]` —— `truth` 由调用方从
 * `options[].category` 抽出来。**这个模块自己不读 `category`**,它只在这里当标签用,
 * 而抽标签的那一步在调用方(测试)里,不在推导路径上。
 */
export function polarityAccuracy(corpus, options = {}) {
  const matrix = new Map();
  const refusedByTruth = new Map();
  let answered = 0; let correct = 0; let refused = 0; let unlabelled = 0;

  const bump = (map, key) => map.set(key, (map.get(key) ?? 0) + 1);

  for (const entry of corpus) {
    const decisions = fieldPolarity(entry.field, options);
    for (const [state, decision] of decisions) {
      const truth = entry.truth.get(state);
      if (!truth) { unlabelled += 1; continue; }
      if (decision.refused || !decision.polarity) {
        refused += 1;
        bump(refusedByTruth, truth);
        continue;
      }
      answered += 1;
      if (decision.polarity === truth) correct += 1;
      bump(matrix, `${truth}\u0000${decision.polarity}`);
    }
  }

  const perClass = {};
  for (const truth of POLARITIES) {
    const row = POLARITIES.map(pred => matrix.get(`${truth}\u0000${pred}`) ?? 0);
    const support = row.reduce((sum, value) => sum + value, 0);
    const hit = matrix.get(`${truth}\u0000${truth}`) ?? 0;
    const predicted = POLARITIES.reduce(
      (sum, other) => sum + (matrix.get(`${other}\u0000${truth}`) ?? 0), 0,
    );
    perClass[truth] = {
      support,
      refused: refusedByTruth.get(truth) ?? 0,
      hit,
      recall: support === 0 ? null : hit / support,
      precision: predicted === 0 ? null : hit / predicted,
    };
  }

  return {
    matrix,
    perClass,
    answered,
    correct,
    refused,
    unlabelled,
    accuracy: answered === 0 ? null : correct / answered,
    coverage: answered + refused === 0 ? null : answered / (answered + refused),
  };
}

/** 混淆矩阵渲染成一张对齐的文本表,给报告用。 */
export function renderConfusion(report) {
  const width = Math.max(...POLARITIES.map(value => value.length), 9);
  const pad = value => String(value).padStart(width);
  const lines = [`${pad('truth\\pred')} ${POLARITIES.map(pad).join(' ')} ${pad('refused')} ${pad('recall')}`];
  for (const truth of POLARITIES) {
    const row = POLARITIES.map(pred => pad(report.matrix.get(`${truth}\u0000${pred}`) ?? 0));
    const stats = report.perClass[truth];
    lines.push(`${pad(truth)} ${row.join(' ')} ${pad(stats.refused)} ${pad(
      stats.recall === null ? '-' : stats.recall.toFixed(4),
    )}`);
  }
  lines.push(`${pad('precision')} ${POLARITIES.map(truth => pad(
    report.perClass[truth].precision === null ? '-' : report.perClass[truth].precision.toFixed(4),
  )).join(' ')}`);
  return lines.join('\n');
}
