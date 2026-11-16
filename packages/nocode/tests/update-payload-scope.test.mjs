import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import { templateFile } from './paths.mjs';

// 「Role customer may only update … refused: status, customerName, phone, ownerId, id,
// version, createdAt, updatedAt」 —— 一次交付产品上的 403，表单里每一个可见控件这个角色都
// 有权改。
//
// 服务端按名字拒绝、并且拒绝整个请求（`repository.update`：半提交比失败更糟）。客户端一直
// 没有履约：`RecordFormDialog` 只把**画出来的控件**收窄到 `updatableFields`，而它编辑的草稿
// 是整条记录的副本（`setEditValues(record)`），提交上去的也是整条记录 —— 连 `id` / `version`
// / `createdAt` / `updatedAt` 这四个服务端自己盖的列都在里面。
//
// 收窄放在 `useUpdateRecord`：六个界面的保存都走它，放在别处就是六次记得或忘记。
const RECORDS = await templateFile('client/src/business/records.ts');
// 纯函数单独一个文件：`records.ts` 在模块顶层就去够 `@/lib/trpc`，`node --test` 导不进来。
const { submittableUpdate } = await import(await templateFile('client/src/business/update-scope.ts'));

const RECORD = {
  id: 'r-1',
  version: 3,
  createdAt: 1,
  updatedAt: 2,
  _canUpdate: true,
  _transitions: ['done'],
  status: 'pending',
  customerName: '林小满',
  phone: '13800000000',
  ownerId: 'persona-staff',
  note: '靠窗',
};

test('只提交这个角色可写的字段', () => {
  assert.deepEqual(submittableUpdate(RECORD, ['note']), { note: '靠窗' });
});

test('`true` 不过滤字段，但服务端的信封列一律不回传', () => {
  const submitted = submittableUpdate(RECORD, true);
  assert.deepEqual(submitted, {
    status: 'pending',
    customerName: '林小满',
    phone: '13800000000',
    ownerId: 'persona-staff',
    note: '靠窗',
  });
  // 这四个是列不是字段，写进 data 会遮住它们来自的那几列。
  for (const column of ['id', 'version', 'createdAt', 'updatedAt']) {
    assert.ok(!(column in submitted), `${column} 不该回传`);
  }
  // 逐行授权是响应上的东西，不是请求上的。
  assert.ok(!('_canUpdate' in submitted) && !('_transitions' in submitted));
});

test('值没变也照样提交 —— 收窄的是字段范围，不是差异', () => {
  // 按值做 diff 会让一次并发编辑看起来像「什么都没改」，而 `expectedVersion` 正是靠这次
  // 提交去撞版本的。
  assert.deepEqual(submittableUpdate({ note: '靠窗' }, ['note', 'phone']), { note: '靠窗' });
});

test('一个字段都不可写时，把原样交给服务端去拒绝', () => {
  // 收窄成 `{}` 会变成一次返回 200、version +1、什么都没改的保存 —— 比 403 更难发现。
  assert.deepEqual(
    submittableUpdate({ status: 'done', phone: '13800000000' }, []),
    { status: 'done', phone: '13800000000' },
  );
  // 但「本来就没有可提交的字段」不是这一类：不制造一个假的载荷。
  assert.deepEqual(submittableUpdate({ id: 'r-1', version: 3 }, []), {});
});

// 真正执行 hook 返回的 update，替换 React/TRPC 边界，捕获最终请求。
const source = await readFile(RECORDS, 'utf8');
const hook = source.match(/^export function useUpdateRecord\([\s\S]*?^\}/mu)?.[0];
assert.ok(hook, '找不到 useUpdateRecord，不能只测独立过滤器');
function updateHarness(updatableFields, aggregate = false) {
  const calls = [];
  const invalidate = () => {};
  const useUpdateRecord = runInNewContext(
    `${stripTypeScriptTypes(hook.replace(/^export /u, ''))}\nuseUpdateRecord`, {
      submittableUpdate,
      useInvalidateDomain: () => invalidate,
      usePermissions: entity => { assert.equal(entity, 'Order'); return { updatableFields }; },
      entityContract: entity => { assert.equal(entity, 'Order'); return { createAggregate: aggregate }; },
      trpc: { manusDomain: { update: { useMutation: options => {
        assert.equal(options.onSuccess, invalidate, '成功保存后仍要刷新数据');
        return { mutateAsync: async payload => { calls.push(structuredClone(payload)); return RECORD; } };
      } } } },
    }, { filename: RECORDS },
  );
  return { ...useUpdateRecord('Order'), calls };
}

test('useUpdateRecord 真正按角色收窄请求，并把 id/version 留在请求信封', async () => {
  const h = updateHarness(['note']);
  const draft = { ...RECORD, note: '安静位置' };
  assert.equal(await h.update(RECORD, draft), RECORD);
  assert.deepEqual(h.calls, [{ entity: 'Order', id: 'r-1', expectedVersion: 3, data: { note: '安静位置' } }]);
  assert.equal(draft.status, 'pending', '过滤不能改写编辑草稿');
});

test('聚合更新在普通字段收窄之后携带子记录及各自版本，不放开其它内部字段', async () => {
  const h = updateHarness(['note'], true);
  const children = { Line: [{ id: 'line-1', quantity: 2 }] };
  const versions = { 'line-1': 7 };
  await h.update(RECORD, { ...RECORD, _children: children, _childVersions: versions, _tenantId: 'forged' });
  assert.deepEqual(h.calls, [{ entity: 'Order', id: 'r-1', expectedVersion: 3, data: {
    note: '靠窗', _children: children, _childVersions: versions,
  } }]);
});

test('非聚合实体不携带子记录；没有子记录时不携带孤立版本表', async () => {
  for (const [aggregate, extra] of [
    [false, { _children: { Line: [] }, _childVersions: { 'line-1': 7 } }],
    [true, { _childVersions: { 'line-1': 7 } }],
  ]) {
    const h = updateHarness(['note'], aggregate);
    await h.update(RECORD, { ...RECORD, ...extra });
    assert.deepEqual(h.calls[0].data, { note: '靠窗' });
  }
});

test('聚合子集合显式清空也必须提交；全字段角色照样过滤信封和逐行授权', async () => {
  const h = updateHarness(true, true);
  await h.update(RECORD, { ...RECORD, _children: {}, _childVersions: {} });
  assert.deepEqual(h.calls[0], { entity: 'Order', id: 'r-1', expectedVersion: 3, data: {
    status: 'pending', customerName: '林小满', phone: '13800000000', ownerId: 'persona-staff', note: '靠窗',
    _children: {}, _childVersions: {},
  } });
});
