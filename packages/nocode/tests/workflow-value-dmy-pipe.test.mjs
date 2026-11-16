// `dmy` —— 请求把日期格式写死成 DD/MM/YYYY 时，值这一侧唯一说得出口的地方。
//
// 为什么不是渲染设置：`formatFieldValue` 用 `Intl.DateTimeFormat(CONTRACT.locale)` 画
// `datetime` 列，而 locale 是请求的语言决定的，不是可选项。一份中文 PRD 编译出 `zh-CN`，
// 它的约定就是 `2026/3/5`；而 light-web-hard-b-only-04（IT 网络工单）的 PRD 逐字写着
// 「日期时间（精确到分钟，格式 DD/MM/YYYY HH:MM）」。在这条管道之前，这句话只有两个答案：
// 印错格式，或者把整个产品换一门语言。
//
// 与既有的 `date`/`time`/`datetime` 并列而不是替换它们：那三条是 ISO，因为键、文件名、
// 去重令牌要的就是 ISO；这一条是给人读的那一半，和 `time` 拼起来正好是请求要的那个串。
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import { sharedFile } from './paths.mjs';

const source = await readFile(
  await sharedFile('ProviderAdapters/local-sqlite/server/manus-domain/workflow-values.ts'),
  'utf8',
);

function resolver() {
  const body = stripTypeScriptTypes(source)
    .replace(/^export /gmu, '')
    .replace(/^import[^\n]*\n/gmu, '');
  return runInNewContext(`${body}\n({ resolveWorkflowValue, WORKFLOW_VALUE_FUNCTIONS })`, {});
}

const context = {
  actor: { id: 'a1', role: 'technician' },
  record: { openedAt: Date.UTC(2026, 2, 5, 9, 7) },
  now: Date.UTC(2026, 2, 5, 9, 7),
};

test('dmy 印出零填充的日在前格式', () => {
  const { resolveWorkflowValue } = resolver();
  assert.equal(resolveWorkflowValue('{{ $record.openedAt | dmy }}', context), '05/03/2026');
});

test('dmy 与 time 拼成请求要的 DD/MM/YYYY HH:MM', () => {
  const { resolveWorkflowValue } = resolver();
  assert.equal(
    resolveWorkflowValue('{{ $record.openedAt | dmy }} {{ $record.openedAt | time }}', context),
    '05/03/2026 09:07',
  );
});

test('$now 也走得通 —— assignment 规则在建单一刻盖章的就是它', () => {
  const { resolveWorkflowValue } = resolver();
  assert.equal(resolveWorkflowValue('{{ $now | dmy }}', context), '05/03/2026');
});

test('读不成日期的值原样还回去，不产生半个日期', () => {
  const { resolveWorkflowValue } = resolver();
  assert.equal(
    resolveWorkflowValue('{{ $record.missing | dmy }}', { ...context, record: { missing: '不是日期' } }),
    '不是日期',
  );
});

test('既有的三条 ISO 管道一个字节没动', () => {
  const { resolveWorkflowValue, WORKFLOW_VALUE_FUNCTIONS } = resolver();
  assert.equal(resolveWorkflowValue('{{ $record.openedAt | date }}', context), '2026-03-05');
  assert.equal(resolveWorkflowValue('{{ $record.openedAt | time }}', context), '09:07');
  assert.equal(resolveWorkflowValue('{{ $record.openedAt | datetime }}', context), '2026-03-05 09:07');
  // 名单是新增一项，不是替换：静态门读的就是这张表。
  // 跨 realm 的数组原型不同，比字符串而不是比数组身份。
  assert.equal([...WORKFLOW_VALUE_FUNCTIONS].join(','), 'slug,upper,lower,trim,urlencode,date,time,datetime,dmy');
});
