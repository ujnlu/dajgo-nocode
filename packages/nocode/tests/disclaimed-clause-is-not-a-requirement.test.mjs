// 一句自称「不是需求」的话，不是需求。
//
// 这批 PRD 里有一族固定句式，用来说明某个维度原始诉求没有约束、交给 Builder 自己定，
// 并且明说「不作为需求验收项」：
//
//   用户角色：本维度未由用户明确约束，由 Builder 在不改变已确认目标、角色、对象、流程和
//   规则的前提下自主设计；不作为需求验收项。
//
// 抽取器把它当成一条 explicit 需求收下，下游每一道门于是都要为它找证据：
// `requirement-coverage` 要 `view:*` 加一个域键，`semantic-proof` 判它 needs-ai
//（实测原话「authorization declaration lacks allow/deny projection evidence」），
// 而 `judge --business` 只要有 needs-ai 就是 blocker。一句写着「这条不验收」的话，
// 能把整份业务分判成不合格。
//
// 语料标定（temp/justice 的 101 份请求题面）：**70** 份带这族句式，共 **143** 个从句，
// 其中只有 **2** 个在免责语之外还带着真需求。所以剪的是免责语本身，不是整个从句。
import assert from 'node:assert/strict';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { sharedFile } from './paths.mjs';

// 按技能自己的解析层取,不按开发检出的相对路径拼 —— `paths.mjs` 顶上那段注释写了理由:
// `../../assets/...` 在仓库里对,在装好的包里全错(那份文件在 `vendor/dajgo-forge/` 下面)。
const { withoutDisclaimer } = await import(
  pathToFileURL(await sharedFile('scripts', 'requirement-baseline.mjs')).href);

test('整句都是免责语的，剪完什么也不剩', () => {
  for (const line of [
    '用户角色：本维度未由用户明确约束，由 Builder 在不改变已确认目标、角色、对象、流程和规则的前提下自主设计；不作为需求验收项',
    '权限与异常：本维度未由用户约束，由 Builder 自主设计；不作为需求验收项',
    '- **性能、安全、可访问性**：未由用户约束，由Builder自主设计',
    '其他非功能需求（如性能、安全、可访问性）未由用户约束，由 Builder 自主设计',
    '异常：未由用户明确约束，Builder 可自主设计',
  ]) {
    assert.equal(withoutDisclaimer(line), '', `这条应当整条不入册：${line}`);
  }
});

test('免责语之外还写了真需求的，一个字都不许丢', () => {
  // 语料里仅有的两条。第一条的关键是「，但」——正则在逗号处停住，贪一点就会把真需求吃掉。
  assert.match(
    withoutDisclaimer('页面布局和视觉设计未由用户明确约束，但用户指定应用颜色为黑色和橙色，Logo为LR Automação'),
    /黑色和橙色/,
  );
  // 第二条的免责语在句尾，真需求在它前面。
  assert.match(
    withoutDisclaimer('- 权限：教师、名单准备人员、学生和负责人按已确认流程分别执行创建/激活、名单准备/分享、签到和报告接收；更细权限未由用户约束，不作扩展'),
    /教师、名单准备人员/,
  );
});

test('普通需求原样通过', () => {
  const plain = '首页顶部appbar包含两个搜索框：一个用于条形码搜索，一个用于名称搜索';
  assert.equal(withoutDisclaimer(plain), plain);
});
