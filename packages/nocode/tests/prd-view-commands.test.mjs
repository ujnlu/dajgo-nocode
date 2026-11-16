// A control the roles grant and the page never draws.
//
// Declaring `views` in a payload turns off `derive`'s per-entity synthesis — and that
// synthesis is the only thing that used to attach `grantedWriteVerbs(roles, entity)` to
// every list. `viewActionDefaults` back-fills the field afterwards, but only for a View
// over an entity with a *real* lifecycle (`isOperationalRecord` requires a `stateField` or a
// field carrying `transitions`, deliberately: a closed option set is not a state machine and
// a 新建 on a settings row is an invented capability). So every ordinary collection ships
// read-only.
//
// Measured while wiring the drafted page tree, on a five-entity incident console whose admin
// role grants create/update/delete on all five: **0 of 6 Views carried a single action**, and
// `nocode smoke` answered `this contract declares no drawable mutation any role is granted,
// so there is no flow to press` — a green pipeline over a product with no way to add, edit or
// remove anything.
//
// The other direction is just as real and is why the allowlist exists: a `create` declared on
// a `ChartView` or a `Dashboard` is `capabilities.undrawable`, and one generated household
// product had eight of them.
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { grantedWriteVerbs, prdSurfaces, rawTypeDrawsCommands, rawViewType } from '../scripts/prd-payload.mjs';
import { pageSurfaces } from '../scripts/prd-draft.mjs';
import { forgeFile } from './paths.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

// forge's own answer, read out of the file that owns it rather than restated here.
async function forgeManagedCollection() {
  const candidates = [
    await forgeFile('scripts/view-actions.mjs'),
    path.resolve(here, '../dist/dajgo-nocode/vendor/dajgo-forge/scripts/view-actions.mjs'),
  ];
  for (const candidate of candidates) {
    const source = await readFile(candidate, 'utf8').catch(() => null);
    if (source === null) continue;
    const block = /const MANAGED_COLLECTION = new Set\(\[([\s\S]*?)\]\)/u.exec(source);
    assert.ok(block, `${candidate} no longer declares MANAGED_COLLECTION as a readable list`);
    return new Set([...block[1].matchAll(/'([^']+)'/gu)].map(match => match[1]));
  }
  return null;
}

test('every raw type this compiler emits agrees with forge about drawing commands', async () => {
  const managed = await forgeManagedCollection();
  if (managed === null) return; // an install without forge's sources; asserting nothing is right.
  // Only over the spellings `rawViewType` can actually produce — this compiler's answer for
  // the other ninety types in the catalogue is not its business.
  for (const kind of ['List', 'Board', 'Gallery', 'Calendar', 'Chart', 'Dashboard']) {
    const raw = rawViewType(kind);
    assert.ok(raw, `rawViewType lost its spelling for ${kind}`);
    assert.equal(
      rawTypeDrawsCommands(raw),
      managed.has(raw),
      `${raw}: this compiler and view-actions.mjs disagree about whether it draws commands. `
        + 'One of them puts a control on a surface that cannot render it; the other leaves a '
        + 'granted verb with no button.',
    );
  }
});

const ROLES = {
  admin: {
    label: '管理员',
    entities: {
      Notice: { read: true, create: true, update: true, delete: true },
      Reader: { read: true },
    },
  },
  staff: { label: '员工', entities: { Notice: { read: true, update: true }, Reader: { read: true } } },
};

const ENTITIES = [
  { name: 'Notice', label: '公告', fields: [{ name: 'title', label: '标题', type: 'text' }] },
  { name: 'Reader', label: '读者', fields: [{ name: 'name', label: '姓名', type: 'text' }] },
];

test('a drafted list declares the verbs the payload\'s own roles grant', () => {
  const { views } = pageSurfaces('## 7. 页面\n- 公告管理：全部公告。\n', ENTITIES, [], ROLES);
  const notices = views.find(view => view.entity === 'Notice');
  assert.deepEqual(notices.actions, ['create', 'update', 'delete']);
  // An entity no role may write stays read-only rather than growing controls the server
  // refuses. A read-only View declares no actions and every reader downstream agrees.
  assert.equal(views.find(view => view.entity === 'Reader').actions, undefined);
});

test('the union across roles is the verb list, and `access: "*"` is all of them', () => {
  assert.deepEqual(grantedWriteVerbs(ROLES, 'Notice'), ['create', 'update', 'delete']);
  assert.deepEqual(grantedWriteVerbs({ staff: ROLES.staff }, 'Notice'), ['update']);
  assert.deepEqual(grantedWriteVerbs({ root: { access: '*' } }, 'Anything'), ['create', 'update', 'delete']);
  // Both shapes a payload writes roles in reach the same answer.
  assert.deepEqual(grantedWriteVerbs({ defaultRole: 'admin', roles: ROLES }, 'Notice'),
    ['create', 'update', 'delete']);
  assert.deepEqual(grantedWriteVerbs({}, 'Notice'), []);
});

test('a surface that cannot draw a control is not given one', () => {
  const { views } = pageSurfaces('## 7. 页面\n- 运营仪表盘：本月统计。\n', ENTITIES, [], ROLES);
  const dashboard = views.find(view => view.type === 'Dashboard');
  assert.equal(dashboard.actions, undefined);
  // …and the list behind it still gets its verbs.
  assert.deepEqual(views.find(view => view.entity === 'Notice' && view.type !== 'Dashboard').actions,
    ['create', 'update', 'delete']);
});

test('a Dashboard bound to an entity does not stand in for its collection page', () => {
  // 「公告仪表盘」 binds to 公告 and draws no create, update or delete. Counted as that
  // entity's surface, it would leave the product with no way to maintain the records — the
  // exact hole the per-entity top-up exists to close.
  const { views } = pageSurfaces('## 7. 页面\n- 公告仪表盘：本月公告统计。\n', ENTITIES, [], ROLES);
  const overNotice = views.filter(view => view.entity === 'Notice');
  assert.equal(overNotice.length, 2);
  assert.deepEqual(overNotice.find(view => view.type !== 'Dashboard').actions,
    ['create', 'update', 'delete']);
});

// The tabular compiler had the same hole, reached through its own door: `prdSurfaces` also
// declares `views`, so the same synthesis is off and the same entities ship read-only.
const TABULAR = `# 某系统 产品需求文档

## 4. 角色、职责与权限

| 角色 | 目标 | 职责 | 数据范围 |
|---|---|---|---|
| \`persona-admin\` · 管理员 | 配置 | 维护公告 | 全部 |

## 7. 核心实体与字段

### 公告 · \`entity-notice\`

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| 标题 | text | 是 | 公告标题 |
| 正文 | longText | 否 | 内容 |
`;

test('the tabular compiler declares them too, through its own door', async () => {
  const { prdEntities } = await import('../scripts/prd-payload.mjs');
  const entities = prdEntities(TABULAR);
  assert.ok(entities.length > 0);
  const roles = { admin: { entities: { [entities[0].name]: { read: true, create: true, update: true } } } };
  const { views } = prdSurfaces(TABULAR, entities, new Set(['admin']), new Map(), roles);
  const list = views.find(view => view.entity === entities[0].name);
  assert.deepEqual(list.actions, ['create', 'update']);
});
