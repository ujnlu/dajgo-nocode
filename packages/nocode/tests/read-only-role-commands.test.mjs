import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const listView = fileURLToPath(new URL('../template-fragment/structures/entity-list-view.tsx', import.meta.url));
const detailDialog = fileURLToPath(new URL('../template-fragment/structures/record-detail-dialog.tsx', import.meta.url));

// `actions` 是第五种授权,和四个 CRUD 动词并列。服务端 `action-permissions.ts` 独立算出它,
// 并在自己的文件头写明「CRUD `update` is not that authority」。客户端把它再乘一次
// `canUpdate`,等于把服务端会放行的命令全部藏起来:一个「只读 + 可发起流程」的角色在列表上
// 一个动作按钮都没有,而静态权限门、能力门和 smoke 都是绿的 —— 它们问的是管理员按不按得到。
test('the actions column does not require the update grant to appear', async () => {
  const source = await readFile(listView, 'utf8');
  const line = source.split('\n').find(row => row.includes('const showActionsColumn ='));
  assert.ok(line, 'showActionsColumn is still declared');
  // 这条原本钉的是当时那个表达式 `canUpdate || canDelete || customActions.length > 0`。
  // 它想说的是「命令不该依赖 update 授权」，而现在这一列永远存在——它至少带一个「查看」，
  // 而查看不依赖任何写授权。所以钉的是那个意图：**任何**写授权都不得成为整列的前提。
  for (const gate of ['canUpdate', 'canDelete', 'permissions.canUpdate']) {
    assert.ok(
      !line.includes(gate),
      `整列不能以 ${gate} 为前提，只读角色会连详情入口一起失去，got: ${line.trim()}`,
    );
  }
  assert.ok(
    !/customActions\.length > 0 && permissions\.canUpdate/u.test(source),
    'a custom command must not be re-gated on the update grant',
  );
});

// 同一处缺陷的另一半。列表行修好之后,只读角色在**行内**看得到命令,点开记录详情却又是一条
// 空动作栏 —— 两个面读同一份 `permissions.actions`,不该给出相反的答案。
test('the record dialog offers a command on the actions grant alone', async () => {
  const source = await readFile(detailDialog, 'utf8');
  assert.ok(
    !/permissions\.canUpdate && customActions\.map/u.test(source),
    '弹窗底部的自定义命令不得再乘 canUpdate',
  );
  assert.match(source, /\{current && customActions\.map\(action => \(/u);
});

// 第三处同一族缺陷,在仪表盘上。`entities.slice(0, 3)` 按**声明顺序**取前三个、把
// `PRIMARY_ACTION` 发给 index 0,而 `CreateEntry` 自己查授权、查不过就 `return null`。
// 于是一个只读为主的角色(只能新建第二个或第四个实体)拿到的是:主操作那一格渲染成空,
// 它真的能按的入口挂着 `SECONDARY_ACTION` —— 整张首页一个填充按钮都没有。
// 实测同一个产品:管理员有「新建」,普通用户 23 个控件零主操作,`judge --url` 的 `cta`
// 在四个视口上各报一次。授权必须在**分配位置之前**查完。
test('the dashboard picks its primary action from what the role can actually create', async () => {
  const source = await readFile(
    fileURLToPath(new URL('../template-fragment/structures/dashboard-view.tsx', import.meta.url)),
    'utf8',
  );
  assert.ok(
    !/\bentities\.slice\(0, 3\)\.map/u.test(source),
    '不许按声明顺序切片后再让子组件去查授权',
  );
  assert.match(source, /creatableEntities\.slice\(0, 3\)\.map/u);
  assert.match(source, /usePermissionsFor\(entities\)/u, '一次调用拿一批授权,不在循环里调 hook');
  assert.match(source, /createGrants\[entity\]\?\.canCreate && createEntryDeclared\(view, entity\)/u);
});
