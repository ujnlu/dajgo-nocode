// The three source rules `guard-pages` reports on a hand-authored page, borrowed from
// static-product-ui's source audit with the thresholds unchanged and the scope narrowed
// to `pages/views/*.tsx` that do not render through `ViewRenderer`.
//
// Two halves, same as tsx-ast.test.mjs: the "did not run" path is always reachable here
// (no typescript at the repo root); the AST path needs a host and skips loudly without one.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { parserlessRoot, tsxRuntimeRoot } from './paths.mjs';

import {
  CLICK_ON_NON_CONTROL, DEAD_LINK, EXPOSED_IMPLEMENTATION_COPY, PARSER_UNAVAILABLE,
  UNPARSABLE_SOURCE, auditPageSources,
} from '../scripts/lib/tsx-ast.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const NOCODE = path.resolve(HERE, '..');

const HOST = tsxRuntimeRoot();
const NEEDS_HOST = HOST ? {} : {
  skip: '没有可用的 typescript 宿主：AST 路径未运行。设 NOCODE_TSX_RUNTIME=<已安装依赖的生成应用根目录> 再跑。',
};
const audit = pages => auditPageSources(pages, { runtimeCwd: HOST });

test('parser 缺席时报 parser-unavailable，不报一份空的干净结果', async () => {
  const report = auditPageSources([{ file: 'a.tsx', source: '<div onClick={x} />' }],
    { runtimeCwd: await parserlessRoot() });
  assert.equal(report.status, 'parser-unavailable');
  assert.equal(report.findings.length, 0);
  assert.equal(report.warnings[0].code, PARSER_UNAVAILABLE);
});

const BAD_PAGE = `import { useRecords } from '@/business';
export default function OrdersView() {
  const rows = useRecords('Order');
  return (
    <main>
      <p>以下为演示数据，仅供演示。</p>
      <div onClick={() => open()}>打开</div>
      <span role="button" onClick={() => open()}>只有 role</span>
      <a href="#" onClick={() => open()}>更多</a>
      <a href="javascript:void(0)">旧式</a>
      {'mock data will be replaced'}
    </main>
  );
}
`;

const CLEAN_PAGE = `import { useRecords } from '@/business';
import { Link } from 'wouter';
export default function OrdersView() {
  const rows = useRecords('Order');
  const props = { onClick: () => open() };
  return (
    <main className="demo-only-class">
      {/* 演示数据 — a comment is not copy */}
      <button type="button" onClick={() => open()}>打开</button>
      <div role="button" tabIndex={0} onClick={() => open()} onKeyDown={() => open()}>键盘也到得了</div>
      <div {...props}>spread abstains</div>
      <a href="/orders/new">新建</a>
      <Link href="/orders">列表</Link>
      <label onClick={() => open()}><input type="checkbox" /> 标签自己承担点击</label>
      <div aria-hidden="true" onClick={() => open()} />
      <summary onClick={() => open()}>原生可折叠</summary>
      <p>这是订单列表；导出会生成一份 CSV。</p>
    </main>
  );
}
`;

test('AST：一张坏页三条规则各自报到，行号对得上', NEEDS_HOST, () => {
  const report = audit([{ file: 'client/src/pages/views/orders.tsx', source: BAD_PAGE }]);
  assert.equal(report.status, 'ok');
  const byCode = code => report.findings.filter(finding => finding.code === code);
  const clicks = byCode(CLICK_ON_NON_CONTROL);
  assert.deepEqual(clicks.map(finding => [finding.line, finding.tag, finding.missing]), [
    [7, 'div', ['role', 'tabIndex', 'onKeyDown']],
    [8, 'span', ['tabIndex', 'onKeyDown']],
  ]);
  const links = byCode(DEAD_LINK);
  assert.deepEqual(links.map(finding => [finding.line, finding.href]), [[9, '#'], [10, 'javascript:void(0)']]);
  const copy = byCode(EXPOSED_IMPLEMENTATION_COPY);
  assert.deepEqual(copy.map(finding => finding.line), [6, 11]);
  assert.equal(report.findings.length, 6);
  for (const finding of report.findings) {
    assert.equal(finding.file, 'client/src/pages/views/orders.tsx');
    assert.ok(finding.actual && finding.expected, 'every finding says what it saw and what it wanted');
  }
});

test('AST：每一种正确写法一条都不报', NEEDS_HOST, () => {
  const report = audit([{ file: 'clean.tsx', source: CLEAN_PAGE }]);
  assert.equal(report.status, 'ok');
  assert.deepEqual(report.findings, []);
});

test('AST：解析不了的页面报 unparsable，零发现不读成干净', NEEDS_HOST, () => {
  const report = audit([{ file: 'broken.tsx', source: 'export default function X() { return (<div>{/* */ ? (</div>); }' }]);
  assert.equal(report.status, 'unparsable');
  assert.equal(report.warnings[0].code, UNPARSABLE_SOURCE);
});

// 标定：共享渲染器在这三条上必须是干净的，否则「只报手写页」的前提不成立——
// 一条在每个产品上都响的规则不是规则，是噪声。
test('标定：template-fragment/structures 一条都不报', NEEDS_HOST, () => {
  const dir = path.join(NOCODE, 'template-fragment', 'structures');
  const pages = fs.readdirSync(dir).filter(name => name.endsWith('.tsx'))
    .map(name => ({ file: `structures/${name}`, source: fs.readFileSync(path.join(dir, name), 'utf8') }));
  assert.ok(pages.length > 20, 'the fragment is where the renderer lives');
  const report = audit(pages);
  assert.equal(report.status, 'ok', JSON.stringify(report.warnings));
  assert.deepEqual(report.findings, [], JSON.stringify(report.findings, null, 1));
});
