// 动作(record_command → update_record)写回的行也要过 beforeUpdate / afterUpdate:
// 一个「软删除」动作把 active 设 false,规则要在同一次写里盖上软删除时间。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

const FILE = new URL('../../shared/ProviderAdapters/local-sqlite/server/manus-domain/repository.ts', import.meta.url);

test('persistActionUpdate hands the action values to beforeUpdate and reports the stored row to afterUpdate', async () => {
  const source = await readFile(FILE, 'utf8');
  const body = source.slice(source.indexOf('function persistActionUpdate('), source.indexOf('export function recordFromRow('));
  const before = body.indexOf('businessRules.beforeUpdate?.(');
  const write = body.indexOf('UPDATE manus_records SET data');
  const after = body.indexOf('businessRules.afterUpdate?.(');
  assert.ok(before >= 0 && write > before, 'beforeUpdate runs on the action values before the row is written');
  assert.ok(after > write, 'afterUpdate runs after the write');
  assert.match(body, /writeRuleContext\(entityName, actor, current\)/u, 'the hook sees the previous row, same as a form update');
});
