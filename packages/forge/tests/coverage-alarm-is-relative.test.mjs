// 覆盖率告警比的是「随便抓一个包」,不是一个定死的百分比。
//
// ## 为什么换掉那个绝对地板
//
// `NOUN_FLOOR = 0.25` 的标定本身是诚实的:它的注释写着长规格书会把比值两边同时压低,并据此
// 把线定在实测的 0.34 之下。压不住的是**压低的幅度随文档写法变**,而 0.25 是个定数。
//
// 语料实测(98 份真实请求,走真实 resolver):匹配到的包覆盖率中位只有 20.9%,于是
// **69/98 = 70% 的请求触发告警**。一道七成命中的警报不再是警报。
//
// 根因在分母。`requestTerms` 抽出的项里有一大截任何行业包都不可能覆盖:文档骨架句
// (`构建一套内部使用`、`主要实体`、`场景`)、产品自己的名字、格式模板(`YYYYMM-NNNN`)、
// 受众词(`小企业主`)、被切碎的外语片段。`brief.mjs` 里更早的注释点过同一件事
// (「关闭、筛选、选择…界面与流程词」)。灌水随文档变,所以绝对比值量的是「这份文档写得多啰嗦」
// 多过「这个包对不对」。
//
// 基线免疫这一点:灌水同时进对照组。标定 —— 包群中位 9.0%,匹配包中位 20.9%(2.23x),而一个
// **错**包约等于包群中位(1.0x)。所以 1.5x 的字面意思就是「并不比随便一个包更懂这份请求」。
//
// ## A/B:这个改动只可能少报
//
// 同样 98 份,四个切点上相对规则的告警集都是绝对规则的**严格子集**:1.5x / 2x / 0.6x最佳
// 三处**新增告警都是 0**,分别只撤销 42 / 30 / 32 条。取 1.5x,告警率 70% → 28%。
// 下面第三条就是钉这个方向性的:基线越低(包群越不懂这份请求),越不该报警。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { coverage, coverageBaseline } from '../scripts/request-coverage.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const BRIEF = readFileSync(path.join(here, '../scripts/brief.mjs'), 'utf8');

const pack = (name, ...words) => ({
  entities: [{ name, label: name, fields: words.map(w => ({ name: w, label: w })) }],
});

test('基线是包群的中位数，不是最好的那个', () => {
  const prompt = '合同 收款 分类账 报价项';
  const bundles = [
    pack('A', '合同', '收款', '分类账', '报价项'),   // 全覆盖
    pack('B', '合同'),
    pack('C', '无关'),
    pack('D', '无关'),
    pack('E', '无关'),
  ];
  const base = coverageBaseline(prompt, bundles);
  assert.ok(base !== null);
  // 五个包里三个是 0，中位数必须是 0，而不是被那个全覆盖的包拉上去。
  assert.equal(base, 0, `中位数被拉高了：${base}`);
});

test('一个包都读不到时返回 null —— 让调用方退回绝对地板', () => {
  assert.equal(coverageBaseline('合同 收款', []), null);
  // 词一个都抽不出来的包不进样本，而不是当成 0 拉低中位。
  assert.equal(coverageBaseline('', [pack('A', '合同')]), null);
});

test('判据的方向：包群越不懂这份请求，越不该报警', () => {
  // 这条钉的是相对判据的**符号**。同一个匹配包、同一个覆盖率，只有包群基线在变：
  // 基线低 = 这份请求本来就没人懂 = 匹配包已经是相对最好的 = 不报警。
  // 一个绝对地板在这两种情形下给出同一个答案，而这正是它量错了东西的地方。
  const prompt = '合同 收款 分类账 报价项';
  const matched = pack('M', '合同');                       // 覆盖 1/4
  const { covered, unmapped } = coverage(prompt, matched);
  const ratio = covered.length / (covered.length + unmapped.length);

  const ignorant = coverageBaseline(prompt, [pack('X'), pack('Y'), pack('Z')]);
  const informed = coverageBaseline(prompt, [
    pack('X', '合同', '收款', '分类账'), pack('Y', '合同', '收款', '分类账'),
    pack('Z', '合同', '收款', '分类账'),
  ]);
  assert.ok(informed > ignorant, '构造前提：第二组包群更懂这份请求');
  assert.ok(ratio / Math.max(informed, 1e-9) < ratio / Math.max(ignorant, 1e-9),
    '包群越懂，倍数越低，越该报警 —— 方向反了');
});

test('brief 用的是相对判据，且拿不到基线时退回绝对地板', () => {
  assert.match(BRIEF, /const WRONG_PACK_MULTIPLE = 1\.5;/u, '切点要是一个具名常量');
  assert.match(BRIEF, /timesArbitraryPack < WRONG_PACK_MULTIPLE/u);
  // 兜底不是可选项：少一个信号不该让整道门哑掉。
  assert.match(BRIEF, /timesArbitraryPack === null\s*\n\s*\?\s*\(nouns\.ratio \?\? 1\) < NOUN_FLOOR/u,
    '基线拿不到时必须退回 NOUN_FLOOR');
  assert.doesNotMatch(BRIEF, /const starved = \(nouns\.ratio \?\? 1\) < NOUN_FLOOR && !describesWholePack;/u,
    '旧的纯绝对判据不该还在');
});

test('基线读不动某一个包时跳过它，不是整组作废', () => {
  assert.match(BRIEF, /catch \{ \/\* 跳过读不动的那一个,不是整组都作废 \*\/ \}/u);
});
