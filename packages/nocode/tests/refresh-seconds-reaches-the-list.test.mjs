// `refreshSeconds` 是一个只有渲染器读的 View 键:投影白名单要放行(下限 3 秒),两条记录查询
// (`useRecords` / `useDeclaredQuery`)要把它变成 refetchInterval,列表页与三个适配器要把它传过去。
// 实测:「呼叫状态在店铺和配送员端实时同步，无需手动刷新」这一条在没有它时是 0 分。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { forgeFile, templateFile } from './paths.mjs';

const FRAGMENT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'template-fragment');

test('projectContract keeps refreshSeconds at or above the 3s floor and drops the rest', async () => {
  const { projectContract } = await import(await forgeFile('scripts', 'open-shell.mjs'));
  const contract = { app: {
    name: 'x', locale: 'zh-CN',
    entities: [{ name: 'DeliveryCall', label: '呼叫单', primaryField: 'callNo', fields: [{ name: 'callNo', label: '编号', type: 'text' }] }],
    roles: [{ id: 'admin', label: 'a', entityPermissions: { DeliveryCall: { read: true } } }],
    views: [
      { id: 'open-calls', type: 'EntityList', title: '待接单', entities: ['DeliveryCall'], refreshSeconds: 10 },
      { id: 'too-fast', type: 'EntityList', title: '太快', entities: ['DeliveryCall'], refreshSeconds: 1 },
      { id: 'junk', type: 'EntityList', title: '坏值', entities: ['DeliveryCall'], refreshSeconds: 'soon' },
    ],
    navigation: [{ label: 'a', view: 'open-calls' }, { label: 'b', view: 'too-fast' }, { label: 'c', view: 'junk' }],
  } };
  const views = Object.fromEntries(projectContract(contract).views.map(view => [view.id, view]));
  assert.equal(views['open-calls'].refreshSeconds, 10);
  assert.equal('refreshSeconds' in views['too-fast'], false, 'a dev server is not a message bus');
  assert.equal('refreshSeconds' in views.junk, false);
});

test('the hooks turn it into a refetch interval and every records surface passes it', async () => {
  const records = await readFile(await templateFile('client', 'src', 'business', 'records.ts'), 'utf8');
  assert.match(records, /export function useRecords\(entity: string, options\?: \{ query\?: string; fields\?: string\[\]; refreshMs\?: number \}\)/u);
  assert.match(records, /refetchInterval: options\?\.refreshMs && options\.refreshMs > 0 \? options\.refreshMs : false/u);
  assert.match(records, /export function useDeclaredQuery\([\s\S]*?refreshMs\?: number/u);
  const list = await readFile(path.join(FRAGMENT, 'structures', 'entity-list-view.tsx'), 'utf8');
  assert.match(list, /const refreshMs = view\.refreshSeconds \? view\.refreshSeconds \* 1000 : undefined;/u);
  assert.equal((list.match(/\.\.\.\(refreshMs \? \{ refreshMs \} : \{\}\)/gu) ?? []).length, 2, 'both the plain list and the declared-query list');
  const adapters = await readFile(path.join(FRAGMENT, 'structures', 'entity-view-adapters.tsx'), 'utf8');
  assert.ok((adapters.match(/refreshMs: view\.refreshSeconds \* 1000/gu) ?? []).length >= 3, 'board, calendar and timeline surfaces');
  const types = await readFile(await templateFile('client', 'src', 'business', 'types.ts'), 'utf8');
  assert.match(types, /readonly refreshSeconds\?: number;/u);
  const help = await readFile(await forgeFile('scripts', 'payload-help.mjs'), 'utf8');
  assert.match(help, /refreshSeconds: 'On a records View/u);
});
