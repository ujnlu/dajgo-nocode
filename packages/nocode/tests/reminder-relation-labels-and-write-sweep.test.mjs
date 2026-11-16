// 提醒这条链路的两处「差最后一步」。
//
// 1. `{{case}}` 在一条待办上存的是所属案件的 id,一串 uuid 印进通知标题。验收逐条问的是
//    「通知包含关联的案件名称」,作者按 payload 帮助写下 `{{case}}` 就该拿到名称。
// 2. 60 秒一趟的 interval 让「日期设为今天」的待办保存后要等最多一分钟才响;验收在保存后
//    立刻看通知区域。写入后 250ms 扫一趟,前端在写入后 1.5s 再拉一次收件箱。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { sharedFile, templateFile } from './paths.mjs';

// 走 `paths.mjs`:装好的包里这些文件在 `vendor/dajgo-forge/` 下,相对路径只在仓库里对。
const ADAPTER = ['ProviderAdapters', 'local-sqlite', 'server', 'manus-domain'];
const sweep = await readFile(await sharedFile(...ADAPTER, 'outbox-sweep.ts'), 'utf8');
const repository = await readFile(await sharedFile(...ADAPTER, 'repository.ts'), 'utf8');
const records = await readFile(await templateFile('client', 'src', 'business', 'records.ts'), 'utf8');

test('reminder templates are filled from a record whose relations are resolved to the target\'s primary field', () => {
  assert.match(sweep, /function presentable\(entityName: string, record: Record<string, unknown>\)/u);
  assert.match(sweep, /if \(field\.sourceType !== 'relation' \|\| typeof field\.relation !== 'string'\) continue;/u);
  assert.match(sweep, /const label = related\?\.\[target\.primaryField\];/u);
  assert.match(sweep, /title: fillTemplate\(reminder\.title, presentable\(reminder\.entity, due\.record\)\)/u);
  assert.match(sweep, /body: fillTemplate\(reminder\.body \?\? '', presentable\(reminder\.entity, due\.record\)\)/u);
});

test('a write to a reminder-watched entity pulls the sweep within 250ms, and only then', () => {
  assert.match(sweep, /export function sweepSoonFor\(entityName: string\)/u);
  // 没声明提醒的实体一根线都不拉 —— 大多数产品一条提醒都没有,不该为每次写入多一趟扫描。
  assert.match(sweep, /if \(!remindersOf\(domainPlan\)\.some\(reminder => reminder\.entity === entityName\)\) return;/u);
  // 测试里不起,和 `startOutboxSweep` 同一条理由。
  assert.match(sweep, /if \(process\.env\.VITEST \|\| process\.env\.NODE_ENV === 'test'\) return;\s*\n\s*if \(!remindersOf/u);
  assert.match(sweep, /soon\.unref\?\.\(\);/u, '不能拖住进程退出');
  assert.match(repository, /import \{ enqueueThresholdReminders, sweepSoonFor \} from '\.\/outbox-sweep';/u);
  assert.match(repository, /sweepSoonFor\(entityName\);\s*\n\s*const created = read\(entityName, recordId\) \?\? inserted;/u, 'create 之后');
  assert.match(repository, /if \(stored\) \{\s*\n\s*sweepSoonFor\(entityName\);/u, 'update 之后');
});

test('the client re-reads the outbox shortly after any mutation, so the badge follows the write', () => {
  assert.match(records, /setTimeout\(\(\) => \{ void utils\.manusDomain\.outbox\.invalidate\(\); \}, 1500\);/u);
});
