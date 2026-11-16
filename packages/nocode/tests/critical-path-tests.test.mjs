// 手写的拒绝有没有被产品自己的测试驱动过一次。
//
// 这道门的价值全在它的**误报率**上:它拦下的是一份已经编译过、跑过、装过依赖的交付,而拦错
// 一份的代价是一整轮重跑。所以这里钉的不是「它认得出零测试」——那件事太容易了——而是标定时
// 它**曾经误报过的那三个形状**,每一个都来自本仓库 31 份真实 run 里的一份:
//
//   1. `try/catch` + `expect(message)` 断言拒绝(j31-manerva:`create` 同步抛,`rejects`
//      接不住,那份测试的注释逐字写着这一句)
//   2. 用局部 helper 驱动状态而不是字面 `.transition(`(nightpos-pressure-plus)
//   3. 钩子被**定义**但里面不 throw —— 那不是一处需要证据的拒绝
//
// 前两个是那一版「逐钩子覆盖」判据被否决的直接原因:它在同一批语料上误报 4 份。
import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { businessRulesRefusals, untestedRefusalsReport } from '../scripts/lib/stated-rules.mjs';

const RULES_WITH_THROWS = `
export const businessRules: BusinessRules = {
  beforeTransition(context) {
    if (!context.record.balanceCleared) {
      throw new DomainRepositoryError('BAD_REQUEST', '余额未结清不能交付');
    }
  },
  beforeCreate(context) {
    if (!context.input.code) throw new DomainRepositoryError('BAD_REQUEST', '缺编号');
  },
};
`;

const probe = name => ({ name, source: "it('carries one record through create, read, update and delete', () => {});" });

test('手写了拒绝、产品一份自己的测试都没有 —— 拦', () => {
  const report = untestedRefusalsReport(businessRulesRefusals(RULES_WITH_THROWS), [
    probe('domain.behaviour.test.ts'),
    probe('contract.conformance.test.ts'),
  ]);
  assert.equal(report.status, 'fail');
  assert.equal(report.refusals, 2);
  // 那两份探针不能被数成「产品自己的测试」:它们是编译器从契约写出来的,而这道门问的正是
  // 契约之外那些。把它们算进来会让每一份交付都白得一次通过。
  assert.deepEqual(report.authoredTests, []);
  assert.match(report.detail, /一份测试文件都没有/u);
});

test('一处拒绝都没手写 —— 跳过,不是通过也不是失败', () => {
  const report = untestedRefusalsReport(businessRulesRefusals('export const businessRules: BusinessRules = {};'), []);
  assert.equal(report.status, 'skip');
});

test('钩子只被定义、里面不 throw —— 没有需要证据的拒绝', () => {
  // `businessRulesRefusals` 数的是 `throw`,不是钩子。一个 pass-through 的 `beforeUpdate`
  // 不是一处门禁,要它带测试是要作者为一个不存在的规则写断言。
  const passthrough = `
export const businessRules: BusinessRules = {
  beforeUpdate(context) { return context.input; },
};
`;
  assert.equal(untestedRefusalsReport(businessRulesRefusals(passthrough), []).status, 'skip');
});

test('注释里的示例 throw 不算 —— 否则每份交付都白得几处拒绝', () => {
  const commented = `
export const businessRules: BusinessRules = {
  // beforeCreate(context) {
  //   throw new DomainRepositoryError('BAD_REQUEST', '示例');
  // },
  /* throw new DomainRepositoryError('BAD_REQUEST', '块注释里的示例'); */
};
`;
  assert.equal(untestedRefusalsReport(businessRulesRefusals(commented), []).status, 'skip');
});

test('`toThrow` 之外的两种真实写法都认', () => {
  const info = businessRulesRefusals(RULES_WITH_THROWS);
  // 1. j31-manerva 的 try/catch —— 标定时这个形状被误报过
  const tryCatch = {
    name: 'manerva-rules.test.ts',
    source: `
      it('客户端送来的项目代码不合格式就被拒', async () => {
        let refused: unknown;
        try { await domainRepository.create('Project', { code: 'ABCDE' }, admin); }
        catch (error) { refused = error; }
        expect(String((refused as Error | undefined)?.message ?? '')).toMatch(/最多 4 位数字/u);
      });
    `,
  };
  assert.equal(untestedRefusalsReport(info, [tryCatch]).status, 'pass');
  // 2. 异步路径
  const rejects = {
    name: 'x-rules.test.ts',
    source: "await expect(domainRepository.create('Order', {}, admin)).rejects.toBeTruthy();",
  };
  assert.equal(untestedRefusalsReport(info, [rejects]).status, 'pass');
});

test('局部 helper 驱动的状态推进照样算 —— 判据不读驱动动作的字面写法', () => {
  // nightpos-pressure-plus 那份 311 行的测试里没有一处字面 `.transition(`:状态推进走的是
  // 文件顶部的一个 helper。那一版要求逐钩子出现字面 `.transition(` 的判据把它判成了
  // 「beforeTransition 未被覆盖」—— 而它有 20 条 `it`、14 处拒绝断言。
  const viaHelper = {
    name: 'nightpos-rules.test.ts',
    source: `
      const move = (id: string, to: string) => repo.transition('Ticket', id, to, ver(id), actor);
      it('终态票据不能再开台', () => {
        expect(() => move(ticket.id, '营业中')).toThrow(/终态/u);
      });
    `,
  };
  assert.equal(untestedRefusalsReport(businessRulesRefusals(RULES_WITH_THROWS), [viaHelper]).status, 'pass');
});

test('产品有自己的测试、但一次拒绝都没断言 —— 拦,且说得出是哪份文件', () => {
  const happyPathOnly = {
    name: 'smoke-rules.test.ts',
    source: "it('建得出一条订单', () => { expect(domainRepository.create('Order', {}, admin).id).toBeTruthy(); });",
  };
  const report = untestedRefusalsReport(businessRulesRefusals(RULES_WITH_THROWS), [happyPathOnly]);
  assert.equal(report.status, 'fail');
  assert.deepEqual(report.authoredTests, ['smoke-rules.test.ts']);
  assert.match(report.detail, /smoke-rules\.test\.ts/u);
});

test('`decide` 指到文档里真实存在的那一节', async () => {
  const { readFile } = await import('node:fs/promises');
  const here = path.dirname(fileURLToPath(import.meta.url));
  const doc = await readFile(path.join(here, '../references/changing-generated-code.md'), 'utf8');
  const report = untestedRefusalsReport(businessRulesRefusals(RULES_WITH_THROWS), []);
  // 这道门的 `decide` 是作者唯一能拿到写法的地方。节名是散文,会被改;改了这条断言就红,
  // 而不是让那句指引静默变成死链。
  assert.ok(doc.split('\n').includes('## 手写的拒绝要自己带一条测试'), '文档里没有这一节');
  assert.match(report.decide, /「手写的拒绝要自己带一条测试」/u);
});

// 标定跑在仓库自己的真实语料上,而不是上面那些手写的字符串。
//
// `docs/verification/justice-loop/runs/` 下有本仓库逐轮攒下的真实 run:三十多份
// `business-rules.ts`,旁边是那一轮**人工写出来**的验收测试。它们是这道门想要的东西的
// 现成样本,也因此是唯一能量出误报的地方。
//
// 钉的是**方向**而不是数字:凡是那一轮真写了拒绝断言的 run,这道门必须放过。拦下几份会随
// 语料增减而变(标定时是 3 份,三份都确实零测试文件),把它钉死只会让加语料的人来改这条测试。
// `docs/verification/justice-loop/` 不在安装包里(`repoFile` 的映射表也没有这条前缀,
// 因为它是仓库的验收档案而不是技能的资产)。所以这一条在装好的技能里**明确跳过**,而不是
// `.catch(() => [])` 静默通过 —— `tests/paths.mjs` 记着那种写法的代价:它把「语料读不到」
// 印成「语料上没问题」,零个反例、绿。
const CORPUS = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../docs/verification/justice-loop/runs',
);
const NEEDS_CORPUS = existsSync(CORPUS)
  ? {}
  : { skip: `验收档案 ${CORPUS} 不在这棵树里 —— 安装态跳过，源码树里必须跑` };

test('真实语料上零误报 —— 写了拒绝断言的 run 一份都不能被拦', NEEDS_CORPUS, async () => {
  const { readdir, readFile } = await import('node:fs/promises');
  const corpus = CORPUS;
  const entries = await readdir(corpus, { withFileTypes: true });
  const wronglyBlocked = [];
  let examined = 0;
  for (const entry of entries.filter(row => row.isDirectory())) {
    const dir = path.join(corpus, entry.name);
    let rules = null;
    for (const name of ['business-rules.ts', 'business-rules.snippet.ts']) {
      rules = await readFile(path.join(dir, name), 'utf8').catch(() => null);
      if (rules !== null) break;
    }
    if (rules === null) continue;
    const names = (await readdir(dir)).filter(name => /\.test\.tsx?$/u.test(name));
    const files = await Promise.all(names.map(async name => ({
      name, source: await readFile(path.join(dir, name), 'utf8'),
    })));
    const report = untestedRefusalsReport(businessRulesRefusals(rules), files);
    if (report.status === 'skip') continue;
    examined += 1;
    // 那一轮的人在这份 run 上真的断言过拒绝吗 —— 用最宽的判据独立问一次,不复用门自己的。
    const authored = files.filter(file => !file.name.startsWith('domain.behaviour')
      && !file.name.startsWith('contract.conformance'));
    const reallyAsserted = authored.some(file => /toThrow|rejects|catch\s*\(/u.test(file.source));
    if (reallyAsserted && report.status !== 'pass') wronglyBlocked.push(entry.name);
  }
  assert.ok(examined >= 20, `语料里只找到 ${examined} 份带拒绝的 run，标定时是 27 份`);
  assert.deepEqual(wronglyBlocked, [], '这些 run 真的断言过拒绝，却被拦下了');
});
