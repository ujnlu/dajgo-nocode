// 极性推导在 3561 条带标注的出厂语料上的准确率,以及「只读结构」这条纪律的行为断言。
//
// 这份测试有两个职责,第二个比第一个重要:
//
//   1. 报出混淆矩阵与逐类准确率 —— Lane A 在路 1 / 路 2 之间选一条要的那个数。
//   2. 钉住**只读结构**:把状态名全部打乱成 `s0`/`s1`,`polaritySignature()` 必须逐位不变。
//      源码断言(不许有中文、不许有正则)可以被绕过 —— 换个写法就绕过去了。行为断言绕不过。
//
// 语料不在盘上时报出的数就没有了,但行为断言照样跑 —— 所以语料相关的用例 skip,纪律相关的
// 用例用手写的图,永远跑。
import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, globSync, readFileSync } from 'node:fs';

import { sharedFile } from './paths.mjs';
import {
  POLARITIES,
  classifyEdges,
  fieldPolarity,
  polarityAccuracy,
  polarityDecision,
  polaritySignature,
  renderConfusion,
  statePositions,
  transitionGraph,
} from '../scripts/lib/state-polarity.mjs';

// 出厂语料:866 个字段同时带 `options[].category` 和 `transitions`。
//
// 路径走 `sharedFile()` —— 仓库检出和装好的技能里 `IndustryPacks` 在两个不同的地方,
// `tests/paths.mjs` 那份注释记着有一版测试因为写死相对路径在安装包里红了 33 条。
// **实体在 `d.app.entities`,不是 `d.entities`** —— 这一条这一轮踩过。
const loadCorpus = async () => {
  const packs = await sharedFile('IndustryPacks');
  if (!existsSync(packs)) return null;
  const files = globSync(`${packs}/*/*/app-definition.json`);
  const corpus = [];
  for (const file of files) {
    let document;
    try { document = JSON.parse(readFileSync(file, 'utf8')); } catch { continue; }
    for (const entity of document?.app?.entities ?? []) {
      for (const field of entity?.fields ?? []) {
        const options = Array.isArray(field.options) ? field.options : [];
        const transitions = Array.isArray(field.transitions) ? field.transitions : [];
        if (transitions.length === 0) continue;
        if (!options.some(option => option && typeof option === 'object' && option.category)) continue;
        const truth = new Map();
        for (const option of options) {
          if (option?.category && POLARITIES.includes(option.category)) {
            truth.set(String(option.value), option.category);
          }
        }
        corpus.push({
          pack: file.slice(packs.length + 1).replace('/app-definition.json', ''),
          entity: entity.name,
          fieldName: field.name,
          field,
          truth,
        });
      }
    }
  }
  return corpus;
};

const corpusOrSkip = async t => {
  const corpus = await loadCorpus();
  if (corpus === null) { t.skip('出厂语料不在盘上: IndustryPacks'); return null; }
  if (corpus.length === 0) { t.skip('出厂语料里没有同时带 category 与 transitions 的字段'); return null; }
  return corpus;
};

// ── 语料标定:混淆矩阵与逐类准确率 ────────────────────────────────────────────

test('语料规模:866 个字段 / 3561 条 category 标注,四个闭合值', async t => {
  const corpus = await corpusOrSkip(t);
  if (!corpus) return;
  const labels = {};
  let annotations = 0;
  for (const entry of corpus) {
    for (const category of entry.truth.values()) { labels[category] = (labels[category] ?? 0) + 1; annotations += 1; }
  }
  console.log(`\n语料: ${corpus.length} 个字段 / ${annotations} 条标注`);
  console.log(`分布: ${JSON.stringify(labels)}`);
  assert.ok(corpus.length >= 800, `期望 800+ 个字段,实际 ${corpus.length}`);
  assert.ok(annotations >= 3500, `期望 3500+ 条标注,实际 ${annotations}`);
  assert.deepEqual(Object.keys(labels).sort(), [...POLARITIES].sort());
});

test('混淆矩阵与逐类准确率:默认(terminalType 参与,weak 拒答)', async t => {
  const corpus = await corpusOrSkip(t);
  if (!corpus) return;
  const report = polarityAccuracy(corpus);
  console.log('\n=== 默认档: terminalType 参与, weak 证据拒答 ===');
  console.log(renderConfusion(report));
  console.log(`answered=${report.answered} correct=${report.correct} refused=${report.refused}`);
  console.log(`accuracy=${report.accuracy.toFixed(4)} coverage=${report.coverage.toFixed(4)}`);
  // 这条阈值就是 R15-PLAN 写的那条:低于 95% 就不要发。
  assert.ok(report.accuracy >= 0.95, `默认档准确率 ${report.accuracy.toFixed(4)} 低于 0.95`);
});

test('混淆矩阵与逐类准确率:允许 weak 证据(入度不对称落地)', async t => {
  const corpus = await corpusOrSkip(t);
  if (!corpus) return;
  const report = polarityAccuracy(corpus, { allowWeak: true });
  console.log('\n=== 放宽档: terminalType 参与, weak 证据也落地 ===');
  console.log(renderConfusion(report));
  console.log(`answered=${report.answered} correct=${report.correct} refused=${report.refused}`);
  console.log(`accuracy=${report.accuracy.toFixed(4)} coverage=${report.coverage.toFixed(4)}`);
  assert.ok(report.coverage > polarityAccuracy(corpus).coverage, '放宽 weak 必须提高覆盖');
});

test('混淆矩阵与逐类准确率:纯拓扑(terminalType 关掉)—— 过 95% 靠的是声明还是拓扑', async t => {
  const corpus = await corpusOrSkip(t);
  if (!corpus) return;
  const strict = polarityAccuracy(corpus, { topologyOnly: true });
  const loose = polarityAccuracy(corpus, { topologyOnly: true, allowWeak: true });
  console.log('\n=== 纯拓扑档: terminalType 关掉, weak 拒答 ===');
  console.log(renderConfusion(strict));
  console.log(`answered=${strict.answered} correct=${strict.correct} refused=${strict.refused}`);
  console.log(`accuracy=${strict.accuracy.toFixed(4)} coverage=${strict.coverage.toFixed(4)}`);
  console.log('\n=== 纯拓扑档: terminalType 关掉, weak 也落地 ===');
  console.log(renderConfusion(loose));
  console.log(`answered=${loose.answered} correct=${loose.correct} refused=${loose.refused}`);
  console.log(`accuracy=${loose.accuracy.toFixed(4)} coverage=${loose.coverage.toFixed(4)}`);
  // 纯拓扑档只报数,不设阈值 —— 它的作用是证明「过线靠声明」这个结论,不是被守住的下界。
  assert.ok(strict.answered > 0 && loose.answered > 0);
});

test('终态里 done 和 cancelled 分得开吗:入度不对称的分布', async t => {
  const corpus = await corpusOrSkip(t);
  if (!corpus) return;
  const byCategory = new Map(POLARITIES.map(value => [value, []]));
  for (const entry of corpus) {
    const { states, positions } = statePositions(entry.field);
    for (const state of states) {
      const position = positions.get(state);
      if (!position.isTerminal) continue;
      const truth = entry.truth.get(state);
      if (!truth) continue;
      byCategory.get(truth).push(position.inDegree);
    }
  }
  console.log('\n=== 终态入度分布(排除回边后)===');
  const stats = {};
  for (const [category, values] of byCategory) {
    if (values.length === 0) continue;
    values.sort((a, b) => a - b);
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    stats[category] = { n: values.length, mean, median: values[Math.floor(values.length / 2)] };
    console.log(`${category.padStart(9)}  n=${String(values.length).padStart(4)}`
      + `  mean=${mean.toFixed(2)}  median=${values[Math.floor(values.length / 2)]}`
      + `  p10=${values[Math.floor(values.length * 0.1)]}  p90=${values[Math.floor(values.length * 0.9)]}`);
  }
  // R15-PLAN 猜的形状:cancelled 入度高、done 入度低。这条断言就是「猜得对不对」的答案。
  assert.ok(stats.cancelled.mean > stats.done.mean * 1.5,
    `入度不对称不成立: done ${stats.done.mean.toFixed(2)} vs cancelled ${stats.cancelled.mean.toFixed(2)}`);
  assert.ok(stats.done.median === 1, `done 入度中位数应为 1,实际 ${stats.done.median}`);
  assert.ok(stats.cancelled.median >= 2, `cancelled 入度中位数应 ≥2,实际 ${stats.cancelled.median}`);
});

test('terminalType 逐边准确率与终态覆盖率', async t => {
  const corpus = await corpusOrSkip(t);
  if (!corpus) return;
  const edgeHit = {}; let terminalsWith = 0; let terminalsWithout = 0;
  for (const entry of corpus) {
    const { states, positions, edges } = statePositions(entry.field);
    for (const edge of edges) {
      if (!edge.terminalType) continue;
      const truth = entry.truth.get(edge.to) ?? 'unlabelled';
      const key = `${edge.terminalType}->${truth}`;
      edgeHit[key] = (edgeHit[key] ?? 0) + 1;
    }
    for (const state of states) {
      const position = positions.get(state);
      if (!position.isTerminal) continue;
      if (position.terminalTypes.length > 0) terminalsWith += 1; else terminalsWithout += 1;
    }
  }
  console.log('\n=== terminalType → 目标状态的真值 ===');
  for (const [key, count] of Object.entries(edgeHit).sort((a, b) => b[1] - a[1])) console.log(`  ${key}: ${count}`);
  const total = Object.values(edgeHit).reduce((sum, value) => sum + value, 0);
  const hit = (edgeHit['completed->done'] ?? 0) + (edgeHit['terminated->cancelled'] ?? 0);
  console.log(`逐边准确率 ${hit}/${total} = ${(hit / total).toFixed(4)}`);
  console.log(`终态覆盖 ${terminalsWith}/${terminalsWith + terminalsWithout} = `
    + `${(terminalsWith / (terminalsWith + terminalsWithout)).toFixed(4)}`);
  assert.ok(hit / total >= 0.98, `terminalType 逐边准确率 ${(hit / total).toFixed(4)} 低于 0.98`);
});

// ── 纪律:只读结构 ───────────────────────────────────────────────────────────

// 语料里最常见的那个形状,写死在这里当行为断言的底座。
const LIFECYCLE = {
  name: 'status',
  type: 'status',
  options: [
    { value: '待处理', label: '待处理', category: 'open' },
    { value: '进行中', label: '进行中', category: 'active' },
    { value: '待复核', label: '待复核', category: 'active' },
    { value: '已完成', label: '已完成', category: 'done' },
    { value: '已取消', label: '已取消', category: 'cancelled' },
  ],
  transitions: [
    { from: '待处理', to: '进行中', label: '开始处理' },
    { from: '进行中', to: '待复核', label: '提交复核' },
    { from: '待复核', to: '已完成', label: '确认完成', terminalType: 'completed' },
    { from: '待处理', to: '已取消', label: '取消', terminalType: 'terminated' },
    { from: '进行中', to: '已取消', label: '取消', terminalType: 'terminated' },
    { from: '待复核', to: '已取消', label: '取消', terminalType: 'terminated' },
  ],
};

// 把名字换成 `s0`/`s1`…,标签和颜色一起洗掉。除了顶点标识,别的都不该被读。
const scramble = field => {
  const rename = new Map();
  for (const [index, option] of field.options.entries()) rename.set(option.value, `s${index}`);
  return {
    name: 'q7x',
    type: field.type,
    options: field.options.map(option => ({ value: rename.get(option.value), label: 'f0b', category: option.category })),
    transitions: field.transitions.map(transition => ({
      from: rename.get(transition.from),
      to: rename.get(transition.to),
      label: 'z9k',
      ...(transition.terminalType ? { terminalType: transition.terminalType } : {}),
    })),
  };
};

test('打乱状态名:极性序列必须逐位不变', () => {
  for (const settings of [{}, { allowWeak: true }, { topologyOnly: true }, { topologyOnly: true, allowWeak: true }]) {
    const before = polaritySignature(LIFECYCLE, settings);
    const after = polaritySignature(scramble(LIFECYCLE), settings);
    console.log(`\n档位 ${JSON.stringify(settings)}`);
    console.log(`  原名: ${JSON.stringify(before)}`);
    console.log(`  打乱: ${JSON.stringify(after)}`);
    assert.deepEqual(after, before, `打乱名字后极性序列变了: ${JSON.stringify(settings)}`);
  }
});

test('打乱整个语料的状态名:混淆矩阵必须逐位不变', async t => {
  const corpus = await corpusOrSkip(t);
  if (!corpus) return;
  const scrambledCorpus = corpus.map(entry => {
    const scrambled = scramble({
      type: entry.field.type,
      options: (entry.field.options ?? []).map(option => ({
        value: String(option?.value ?? ''), category: option?.category,
      })),
      transitions: entry.field.transitions ?? [],
    });
    const truth = new Map();
    for (const option of scrambled.options) if (option.category) truth.set(option.value, option.category);
    return { field: scrambled, truth };
  });
  for (const settings of [{}, { allowWeak: true }, { topologyOnly: true, allowWeak: true }]) {
    const before = polarityAccuracy(corpus, settings);
    const after = polarityAccuracy(scrambledCorpus, settings);
    const flat = report => [...report.matrix.entries()].map(([key, count]) => `${key.replace('\u0000', '->')}=${count}`).sort();
    console.log(`\n档位 ${JSON.stringify(settings)}: `
      + `原名 accuracy=${before.accuracy.toFixed(4)} refused=${before.refused} / `
      + `打乱 accuracy=${after.accuracy.toFixed(4)} refused=${after.refused}`);
    assert.deepEqual(flat(after), flat(before), `打乱名字后混淆矩阵变了: ${JSON.stringify(settings)}`);
    assert.equal(after.refused, before.refused);
  }
});

test('源码里不许有中文、不许有状态词表、不许对名字做正则', () => {
  const source = readFileSync(new URL('../scripts/lib/state-polarity.mjs', import.meta.url), 'utf8');
  // 注释里必须有中文(仓库惯例),所以只查代码行 —— 先剥掉 `/** */` 块,再剥掉 `//` 行。
  const withoutBlocks = source.split('\n').reduce((state, line) => {
    const trimmed = line.trimStart();
    if (state.inBlock) {
      if (trimmed.includes('*/')) state.inBlock = false;
      return state;
    }
    if (trimmed.startsWith('/*')) { if (!trimmed.includes('*/')) state.inBlock = true; return state; }
    if (trimmed.startsWith('//')) return state;
    state.lines.push(line);
    return state;
  }, { inBlock: false, lines: [] }).lines;
  const code = withoutBlocks.join('\n');
  const chinese = withoutBlocks.filter(line => [...line].some(char => {
    const point = char.codePointAt(0);
    return point >= 0x4e00 && point <= 0x9fff;
  }));
  assert.deepEqual(chinese, [], `代码行里出现了中文: ${JSON.stringify(chinese)}`);

  // 这条要分清两件容易混起来的事:**输出词汇**和**输入词表**。
  //
  // `'open'`/`'active'`/`'done'`/`'cancelled'` 是这个模块**产出**的四个值 —— 它们就是出厂
  // 语料 `options[].category` 的闭合四值,不写它们模块就没有返回值可写。这不是猜测器。
  // 猜测器是拿一张词表去**匹配输入**,也就是「状态名里含『取消』/`cancel` 就判 cancelled」。
  // 两者的区别在代码上是可判的:输出词汇只出现在赋给 `polarity` 的位置和 `POLARITIES` 里,
  // 从不出现在任何跟 `state` / `value` / `label` 比较的位置。下面就按这个判。
  const OUTPUT_VOCABULARY = ['open', 'active', 'done', 'cancelled'];
  for (const line of withoutBlocks) {
    for (const word of OUTPUT_VOCABULARY) {
      if (!line.includes(`'${word}'`)) continue;
      assert.ok(line.includes('polarity') || line.includes('POLARITIES')
        || line.includes('TERMINAL_TYPE_POLARITY'),
      `输出词汇 "${word}" 出现在了 polarity 赋值之外的位置,可能是在拿它匹配输入: `
        + JSON.stringify(line));
    }
  }

  // 输入词表:任何用来认状态名的业务词。一个都不许有。
  for (const word of ['cancel ', 'canceled', 'pending', 'draft', 'approv', 'reject',
    'close', 'finish', 'archiv', 'delivery', 'todo', 'progress', 'review']) {
    const hits = withoutBlocks.filter(line => line.toLowerCase().includes(word));
    assert.deepEqual(hits, [], `代码里出现了输入词表 "${word}": ${JSON.stringify(hits)}`);
  }

  // `completed` / `terminated` 只许出现在 `TERMINAL_TYPE_POLARITY` 那一张两行的表里 ——
  // 那是**声明的键值**,作者亲手写在边上的,读它跟读 `type: 'status'` 是同一件事。
  // 出现在别的位置就是开始拿字符串常量决定极性了。
  for (const line of withoutBlocks) {
    const lower = line.toLowerCase();
    if (!lower.includes("'completed'") && !lower.includes("'terminated'")) continue;
    assert.ok(line.includes('TERMINAL_TYPE_POLARITY'),
      `"completed"/"terminated" 出现在了 TERMINAL_TYPE_POLARITY 之外的位置: ${JSON.stringify(line)}`);
  }

  // 不许有正则,也不许有任何针对名字的大小写折叠 / 前后缀 / 词形匹配。
  for (const forbidden of ['new RegExp', '.match(', '.search(', '.replace(/', '.startsWith(',
    '.endsWith(', 'toLowerCase(', 'toUpperCase(', 'normalize(', '.split(']) {
    assert.ok(!code.includes(forbidden), `代码里出现了针对名字的匹配 "${forbidden}"`);
  }
  // `.includes(` 与 `.indexOf(` 只许用在**结构集合**上(`POLARITIES` 这类字面量数组),
  // 不许用在状态名上。逐行验它左边那个接收者是什么。
  for (const line of withoutBlocks) {
    for (const call of ['.includes(', '.indexOf(']) {
      if (!line.includes(call)) continue;
      assert.ok(line.includes('POLARITIES'),
        `${call} 的接收者不是 POLARITIES —— 只读结构不需要在名字上做子串查找: `
        + JSON.stringify(line));
    }
  }
});

// ── 实测反例:`待处理 → 已交付 → 已取消` ─────────────────────────────────────

const AUTHORED_COUNTEREXAMPLE = {
  name: 'status',
  type: 'status',
  options: [{ value: '待处理' }, { value: '已交付' }, { value: '已取消' }],
  transitions: [{ from: '待处理', to: '已交付' }, { from: '已交付', to: '已取消' }],
};

const AUTHORED_ISOMORPH = {
  name: 'status',
  type: 'status',
  options: [{ value: '待处理' }, { value: '进行中' }, { value: '已完成' }],
  transitions: [{ from: '待处理', to: '进行中' }, { from: '进行中', to: '已完成' }],
};

test('R15-PLAN 点名的反例:三节点链,唯一终态,无 terminalType → 拒答', () => {
  const decisions = fieldPolarity(AUTHORED_COUNTEREXAMPLE);
  console.log('\n=== 反例 待处理→已交付→已取消 ===');
  for (const [state, decision] of decisions) {
    console.log(`  ${state}: polarity=${decision.polarity ?? 'null'} evidence=${decision.evidence ?? 'null'} `
      + `refused=${decision.refused} reason=${decision.reason}`);
  }
  const terminal = decisions.get('已取消');
  assert.equal(terminal.polarity, null, '这个终态在结构上不可判,必须拒答而不是判 done');
  assert.equal(terminal.refused, true);
  assert.equal(terminal.reason, 'SOLE_TERMINAL_WITHOUT_TERMINAL_TYPE');
  // 前两个状态的极性是可判的 —— 拒答只发生在那个真正不可判的位置上。
  assert.equal(decisions.get('待处理').polarity, 'open');
  assert.equal(decisions.get('已交付').polarity, 'active');
});

test('反例与「待处理→进行中→已完成」在结构上逐位同构:所以拒答不是保守,是信息不足', () => {
  const a = polaritySignature(AUTHORED_COUNTEREXAMPLE);
  const b = polaritySignature(AUTHORED_ISOMORPH);
  console.log(`\n  取消链: ${JSON.stringify(a)}`);
  console.log(`  完成链: ${JSON.stringify(b)}`);
  assert.deepEqual(a, b, '这两个图结构同构,输出必须相同 —— 不同就说明读了名字');
  // 放宽 weak 也不会让它落地:这道拒答独立于阈值。
  assert.equal(fieldPolarity(AUTHORED_COUNTEREXAMPLE, { allowWeak: true }).get('已取消').polarity, null);
});

test('作者写了 terminalType,同一个反例就变成可判', () => {
  const withDeclaration = {
    ...AUTHORED_COUNTEREXAMPLE,
    transitions: [
      { from: '待处理', to: '已交付' },
      { from: '已交付', to: '已取消', terminalType: 'terminated' },
    ],
  };
  const decision = fieldPolarity(withDeclaration).get('已取消');
  assert.equal(decision.polarity, 'cancelled');
  assert.equal(decision.evidence, 'strong');
  assert.equal(decision.reason, 'DECLARED_TERMINAL_TYPE');
});

// ── 图的读法 ─────────────────────────────────────────────────────────────────

test('转移里出现而选项里没有的状态不长出顶点;选项里有而图里没提的是孤立点', () => {
  const graph = transitionGraph({
    options: [{ value: 'a' }, { value: 'b' }, { value: 'orphan' }],
    transitions: [{ from: 'a', to: 'b' }, { from: 'b', to: 'ghost' }],
  });
  assert.deepEqual(graph.states, ['a', 'b', 'orphan']);
  assert.deepEqual(graph.edges.map(edge => `${edge.from}->${edge.to}`), ['a->b']);
  const decision = fieldPolarity({
    options: [{ value: 'a' }, { value: 'b' }, { value: 'orphan' }],
    transitions: [{ from: 'a', to: 'b' }],
  }).get('orphan');
  assert.equal(decision.refused, true);
  assert.equal(decision.reason, 'STATE_NOT_IN_TRANSITION_GRAPH');
});

test('回边被排除:reopen 不给起点灌入度', () => {
  const withReopen = {
    options: [{ value: 'a' }, { value: 'b' }, { value: 'c' }, { value: 'x' }],
    transitions: [
      { from: 'a', to: 'b' }, { from: 'b', to: 'c', terminalType: 'completed' },
      { from: 'c', to: 'a' }, // reopen
      { from: 'a', to: 'x', terminalType: 'terminated' }, { from: 'b', to: 'x', terminalType: 'terminated' },
    ],
  };
  const classified = classifyEdges(transitionGraph(withReopen));
  const back = classified.filter(edge => edge.kind === 'back').map(edge => `${edge.from}->${edge.to}`);
  assert.deepEqual(back, ['c->a'], `回边应只有 c->a,实际 ${JSON.stringify(back)}`);
  assert.equal(fieldPolarity(withReopen).get('a').polarity, 'open', 'reopen 边不该把起点变成 active');
  assert.equal(fieldPolarity(withReopen).get('c').polarity, 'done');
  assert.equal(fieldPolarity(withReopen).get('x').polarity, 'cancelled');
});

test('自环算回边,不改变极性', () => {
  const decisions = fieldPolarity({
    options: [{ value: 'a' }, { value: 'b' }],
    transitions: [{ from: 'a', to: 'a' }, { from: 'a', to: 'b', terminalType: 'completed' }],
  });
  assert.equal(decisions.get('a').polarity, 'open');
  assert.equal(decisions.get('b').polarity, 'done');
});

test('同一终态入边上写了互相矛盾的 terminalType → 拒答', () => {
  const decision = polarityDecision({
    isTerminal: true, isIsolated: false, inDegree: 2, outDegree: 0,
    terminalTypes: ['completed', 'terminated'], terminalCount: 1,
  });
  assert.equal(decision.polarity, null);
  assert.equal(decision.reason, 'CONFLICTING_TERMINAL_TYPE');
});
