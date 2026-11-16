// 服务端契约那一节：brief 里唯一讲 `server/manus-domain/` 的地方。
//
// 它存在的理由是一次实测：某趟运行为了写 ~200 行业务规则，读了 repository.ts（分三段）、
// demo-fixtures.ts、demo-seed.ts、database.ts、actor-subject.ts、router.ts、context.ts、
// types.ts 共约 4000 行，然后仍然把 `DomainField` 的键写错——一轮 tsc 报了 12 个 TS2339，
// 每一个都是 `field.type` / `field.required`，而真名是 `sourceType` / `logicalType` /
// `nullable`。这一节就是把那两样东西印出来。
//
// 分两半测，因为它们的失败形状不同：
//   纯函数（段落文本、标记替换）—— 必跑，措辞和 marker 的 bug 只在这里露头；
//   AST 抽取 —— 需要能从被测应用里 require 到 typescript。取不到时**显式跳过**，
//               不是返回空数组然后一路绿——那正是本仓 absence-of-evidence 那一课。
import assert from 'node:assert/strict';
import test from 'node:test';
import { domainApi, domainSection, withDomainSection, DOMAIN_MARKER } from '../scripts/domain-api.mjs';
import { loadTypeScript } from '../scripts/lib/tsx-ast.mjs';
import { sharedFile } from './paths.mjs';

// 每个生成应用都是从这份 provider adapter 拷出来的，所以它就是真源。走 sharedFile 而不是
// `../../assets/`：后者在仓库检出里对，在装好的技能里全错——那些文件在 vendor/ 下面。
const adapterRoot = () => sharedFile('ProviderAdapters', 'local-sqlite');

const SAMPLE = {
  hooks: ['beforeCreate?(input: Values, context: BusinessRuleContext): Values | void'],
  context: ['entity: string'],
  field: ['sourceType: string', 'logicalType: string', 'nullable: boolean'],
  entity: ['name: string'],
  actor: ['id: string'],
};

test('段落印的是真键，不是被猜错的那两个', () => {
  const body = domainSection(SAMPLE);
  for (const key of ['sourceType', 'logicalType', 'nullable']) {
    assert.match(body, new RegExp(`\\b${key}\\b`, 'u'), `必须印出 ${key}`);
  }
  // 反向：这一节的全部意义是纠正 `field.type`/`field.required`，所以它可以*提到*它们，
  // 但只能在「这两个不存在」那句话里。真键必须都在代码块内，猜错的键必须都在代码块外。
  const fence = body.slice(body.indexOf('```'), body.lastIndexOf('```'));
  assert.ok(!/\bfield\.type\b/u.test(fence), '代码块里不该出现 field.type');
  assert.ok(!/\brequired\??:/u.test(fence), '代码块里不该出现 required 字段');
  assert.match(body, /business-rules\.ts/u, '必须点名唯一不被重写的那个文件');
});

test('第二次 scaffold 替换这一节，而不是叠第三份', () => {
  const brief = '# 简报\n\n正文。\n';
  const once = withDomainSection(brief, domainSection(SAMPLE));
  const twice = withDomainSection(once, domainSection(SAMPLE));
  const count = twice.split(DOMAIN_MARKER).length - 1;
  assert.equal(count, 2, `marker 应恰好成对出现一次，实际 ${count / 2} 份`);
  assert.equal(twice.split('## The one server file that is yours').length - 1, 1);
  assert.match(twice, /^# 简报/u, '原简报的开头必须还在');
});

test('从真实 provider adapter 里抽 hook 与字段键', async t => {
  // 这道断言依赖被测应用自己的 typescript。本仓根目录没有 node_modules，所以在 CI 里
  // 它会跳过——跳过是要说出来的，一个没跑的检查报「通过」，报的是它没看过的东西。
  const adapter = await adapterRoot();
  if (!loadTypeScript(adapter)) {
    t.skip(`typescript 无法从 ${adapter} 解析，AST 抽取未验证`);
    return;
  }
  const api = await domainApi(adapter);
  assert.ok(api, 'domainApi 对真源返回了 null —— 静默失败正是这道测试要挡的');
  assert.deepEqual(
    api.hooks.map(line => line.split(/[?(]/u)[0]),
    ['beforeCreate', 'afterCreate', 'beforeUpdate', 'beforeTransition', 'afterTransition'],
    '五个 hook 的名字和顺序',
  );
  const keys = api.field.map(line => line.split(/[?:]/u)[0]);
  for (const key of ['sourceType', 'logicalType', 'nullable']) {
    assert.ok(keys.includes(key), `DomainField 少了 ${key}`);
  }
  for (const guessed of ['type', 'required']) {
    assert.ok(!keys.includes(guessed), `DomainField 竟然有 ${guessed}——那这一节的前提就变了`);
  }
});
