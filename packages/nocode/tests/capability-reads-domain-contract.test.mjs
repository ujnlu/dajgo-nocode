import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { capabilityPlan } from '../scripts/lib/capability-plan.mjs';

const scaffold = fileURLToPath(new URL('../scripts/scaffold.mjs', import.meta.url));

// `capabilityPlan` 的规则是「声明了 documents 就选 document.pdf」,而 `scaffold` 从前把
// **客户端投影** 喂给它。`projectContract` 是白名单,`documents` / `integrations` 都不在
// 名单里(客户端在运行时从 actor 端点拿版式清单),所以那条规则在流水线里永远不成立 ——
// 只有请求正文碰巧写了「PDF」时 `requestedCapabilities` 才会救它。
//
// 代价不是少一个能力,是**应用编译不出来**:`record-pdf.ts` 无条件发出并 import pdf-lib,
// 而 pdf-lib 只在选中 document.pdf 时安装,于是 typecheck 与 build 双双 TS2307。
// 实测两份产物各证一半:请求里写了「PDF导出」的那份正常,只在载荷里声明 documents 的那份红。
test('a contract that only declares documents still selects the pdf capability', () => {
  const domainOnly = { app: { documents: [{ id: 'sheet', entity: 'TimeEntry', label: 'Bericht', kind: 'receipt', fields: [] }] } };
  assert.ok(capabilityPlan({ contract: domainOnly, request: '' }).capabilities.includes('document.pdf'));
  // 客户端投影里没有 documents —— 这正是从前喂进去的东西。
  const clientProjection = { entities: [], views: [] };
  assert.ok(!capabilityPlan({ contract: clientProjection, request: '' }).capabilities.includes('document.pdf'));
});

test('scaffold hands the capability planner the domain definition, not only the client projection', async () => {
  const source = await readFile(scaffold, 'utf8');
  assert.match(source, /industry\/final-app-definition\.json/u, 'scaffold 要读领域契约');
  assert.match(source, /capabilityPlan\(\{ contract: capabilityContract, request \}\)/u);
  assert.ok(
    !/capabilityPlan\(\{ contract: compiledContract, request \}\)/u.test(source),
    '不许只把客户端投影喂给能力选择',
  );
  const merged = /const capabilityContract = \{[\s\S]*?\n  \};/u.exec(source)?.[0] ?? '';
  assert.match(merged, /domainApp\.documents/u);
  assert.match(merged, /domainApp\.integrations/u, 'integrations 同样不在客户端白名单里');
});
