// 能新建这条记录、却读不到必填那一格要选的东西 —— 表单里是个禁用的空框，提交被服务端拒。
//
// 判据的标定在 `scripts/lib/relation-readability.mjs` 的文件头（417 个包，733 → 9）。
// 这里钉的是分档与两处豁免：行级表达式**不是**拒绝，subject 绑定与 assignment 规则**是**豁免。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { derivePrecheck } from '../scripts/derive-precheck.mjs';
import {
  blockingRows, rolesFromContract, rolesFromPayload, unreadableRelationTargets,
} from '../scripts/lib/relation-readability.mjs';
import { scratchDir } from './paths.mjs';

async function emptyRoot() {
  const root = await scratchDir('nocode-relread-');
  await mkdir(path.join(root, 'forge'), { recursive: true });
  await writeFile(path.join(root, 'forge/user-prompt.md'), '智慧医养平台。医护人员为长者做健康评估。');
  return root;
}

// 评分里那条 D0 Major 的形状：`clinical_staff` 建得了评估，读不到评估人要选的 `Staff`。
const base = {
  name: '智慧医养平台',
  entities: [{
    name: 'Staff',
    label: '医护人员',
    primaryField: 'name',
    fields: [{ name: 'name', label: '姓名', type: 'text', required: true }],
  }, {
    name: 'HealthAssessment',
    label: '健康评估',
    primaryField: 'assessmentNo',
    fields: [
      { name: 'assessmentNo', label: '评估号', type: 'text', required: true },
      { name: 'assessor', label: '评估人', type: 'relation', relationEntity: 'Staff', required: true },
    ],
  }],
};

const withGrants = grants => ({
  ...base,
  roles: { defaultRole: 'clinical_staff', roles: { clinical_staff: { label: '医护人员', entities: grants } } },
});

const findingIn = findings => findings.find(item => item.code === 'NOCODE_RELATION_TARGET_UNREADABLE');

test('必填关系的目标读不到、而这个角色能新建 —— block', async () => {
  const root = await emptyRoot();
  const payload = withGrants({ HealthAssessment: { read: true, create: true } });
  const finding = findingIn(await derivePrecheck(root, JSON.stringify(payload)));
  assert.ok(finding, '这一格必须被报出来');
  assert.equal(finding.severity, 'block');
  // 全量、按角色分组、一格一行（不再 `slice(0, 10)`：Masader 实测被截掉的那格多花了一轮）。
  const rows = Object.values(finding.cellsByRole).flat();
  assert.equal(rows.length, 1);
  assert.match(rows[0], /^HealthAssessment\.assessor → Staff \(required, create; target grant absent\)$/u);
  assert.match(finding.headline, /建不出/u);
});

test('行级表达式是「读得到一部分行」，不是拒绝 —— 一格都不报', () => {
  const payload = withGrants({
    HealthAssessment: { read: true, create: true },
    Staff: { read: 'record.tenant == user.tenantId' },
  });
  assert.deepEqual(unreadableRelationTargets(rolesFromPayload(payload)), []);
});

test('read: false 与整条授权缺席，都是读不到', () => {
  const absent = unreadableRelationTargets(rolesFromPayload(
    withGrants({ HealthAssessment: { read: true, create: true } })));
  const denied = unreadableRelationTargets(rolesFromPayload(
    withGrants({ HealthAssessment: { read: true, create: true }, Staff: { read: false } })));
  assert.equal(absent.length, 1);
  assert.equal(denied.length, 1);
  assert.equal(absent[0].grant, 'absent');
  assert.match(denied[0].grant, /"read":false/u);
});

test('可选关系是 warn —— 那一格按不动，记录还是建得出来', async () => {
  const root = await emptyRoot();
  const payload = {
    ...base,
    entities: base.entities.map(entity => (entity.name === 'HealthAssessment'
      ? { ...entity, fields: entity.fields.map(field => ({ ...field, required: field.name !== 'assessor' && field.required })) }
      : entity)),
    roles: { roles: { clinical_staff: { entities: { HealthAssessment: { read: true, create: true } } } } },
  };
  const finding = findingIn(await derivePrecheck(root, JSON.stringify(payload)));
  assert.ok(finding);
  assert.equal(finding.severity, 'warn');
  assert.equal(blockingRows(unreadableRelationTargets(rolesFromPayload(payload))).length, 0);
});

test('只有 update 授权的角色不阻断 —— 记录已经在，那一列已经有值', () => {
  const rows = unreadableRelationTargets(rolesFromPayload(
    withGrants({ HealthAssessment: { read: true, update: true } })));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].verb, 'update');
  assert.equal(blockingRows(rows).length, 0);
});

test('登录身份自己就是那条记录时不报 —— 服务端写这一列，表单连控件都不画', () => {
  const bound = {
    ...base,
    roles: { roles: { clinical_staff: {
      subject: { entity: 'Staff' },
      entities: { HealthAssessment: { read: true, create: true } },
    } } },
  };
  assert.deepEqual(unreadableRelationTargets(rolesFromPayload(bound)), []);
  // `bindRelations: false` 关掉绑定，那一格又要人自己选了。
  const unbound = JSON.parse(JSON.stringify(bound));
  unbound.roles.roles.clinical_staff.subject.bindRelations = false;
  assert.equal(unreadableRelationTargets(rolesFromPayload(unbound)).length, 1);
  // `actorFields` 是白名单：没点名这一列，它就不是本人绑定的那一列。
  const narrowed = JSON.parse(JSON.stringify(bound));
  narrowed.roles.roles.clinical_staff.entities.HealthAssessment.actorFields = ['reviewer'];
  assert.equal(unreadableRelationTargets(rolesFromPayload(narrowed)).length, 1);
});

test('assignment 规则替人填的那一列不报 —— 两种 rules 形状都认', () => {
  const grouped = {
    ...withGrants({ HealthAssessment: { read: true, create: true } }),
    rules: { assignment: { stamp: { type: 'assignment', entity: 'HealthAssessment', effect: { set: { assessor: '$user.id' } } } } },
  };
  const listed = {
    ...withGrants({ HealthAssessment: { read: true, create: true } }),
    rules: [{ id: 'stamp', type: 'assignment', entity: 'HealthAssessment', effect: { set: { assessor: '$user.id' } } }],
  };
  assert.deepEqual(unreadableRelationTargets(rolesFromPayload(grouped)), []);
  assert.deepEqual(unreadableRelationTargets(rolesFromPayload(listed)), []);
});

test('star 角色读得到每个实体 —— 契约形状上也一样', () => {
  const contract = {
    entities: base.entities,
    roles: [
      { id: 'facility_admin', access: '*', entityPermissions: {} },
      { id: 'clinical_staff', entityPermissions: { HealthAssessment: { read: true, create: true } } },
    ],
  };
  const rows = unreadableRelationTargets(rolesFromContract(contract));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].role, 'clinical_staff');
});

test('目标实体不在这份声明里时不报 —— 那是悬空关系，不是授权问题', () => {
  const dangling = {
    ...withGrants({ HealthAssessment: { read: true, create: true } }),
    entities: base.entities.filter(entity => entity.name !== 'Staff'),
  };
  assert.deepEqual(unreadableRelationTargets(rolesFromPayload(dangling)), []);
});

// `record.id == user.id` **不报** —— 这里曾经报过，是错的。
//
// 2026-09-09 撤掉：那一版拿正则认这个拼写、算作「选择器只有本人一个选项」从而阻断，依据是
// `actor-subject.ts` 的 "admits exactly one row"。那句注释说的是**表达式自己的语义**（id 唯一，
// 最多匹配一行），不是这个 persona 最终拿到几行。实测三行员工表：subject claim 先盖掉
// `initial-employee-1`（本人），`personaScopedOwnership` 的 identityScoped 分支在那之外**又**发
// 一行 `initial-employee-2`（李工），两行都是 `_ownerId: persona-security`，读取侧的 `_ownerId`
// 兜底分不出来源 —— 放行 **2 行**，下拉里真有别人。照那一版会误拦一个本来填得出值的产品。
//
// 反过来 `record.id == user.subjectId` 实测只放行 1 行（不走 `_ownerId` 兜底），和上面那个写法
// 结论相反。只认字面的判据必然把这两种看颠倒，所以这件事归 `assignment-reachability`：它数
// 实际播下的行，不读授权字符串。
test('`record.id == user.id` 不报 —— 实测放行 2 行，候选里有别人', () => {
  const rows = unreadableRelationTargets(rolesFromPayload(withGrants({
    HealthAssessment: { read: true, create: true },
    Staff: { read: 'record.id == user.id' },
  })));
  assert.deepEqual(rows, [], '这道门只问读不读得到；候选集有几行要量，不能从拼写读');
});

test('只放行一片的写法一格都不报 —— 语料里 2064 条表达式全是这一类', () => {
  // 语料前三名，逐字：`record.tenant == user.tenantId`（1330）、`record.owner == user.id`
  // （368）、`record.ownerId == user.id`（276）。判据只认 `record.id == user.id` 那一个形状，
  // 放宽一点就会把这三种全报成缺陷 —— 733 格误报，就是文件头记的那次标定。
  for (const read of [
    'record.tenant == user.tenantId',
    'record.owner == user.id',
    'record.ownerId == user.id',
    'record.assignee == user.id',
    'record.id == user.subjectId',
  ]) {
    assert.deepEqual(
      unreadableRelationTargets(rolesFromPayload(withGrants({
        HealthAssessment: { read: true, create: true },
        Staff: { read },
      }))),
      [],
      `${read} 读得到一片，不该报`,
    );
  }
});

test('本人绑定与 assignment 规则同样豁免这一档 —— 两处排除只有一套', () => {
  const unreadable = { read: false };
  // subject 绑定：服务端写这一列，表单连控件都不画，所以读不到目标也无所谓。
  const bound = {
    ...base,
    roles: { roles: { clinical_staff: {
      subject: { entity: 'Staff' },
      entities: { HealthAssessment: { read: true, create: true }, Staff: unreadable },
    } } },
  };
  assert.deepEqual(unreadableRelationTargets(rolesFromPayload(bound)), []);
  // assignment 规则替人填。
  const stamped = {
    ...withGrants({ HealthAssessment: { read: true, create: true }, Staff: unreadable }),
    rules: [{ id: 'stamp', type: 'assignment', entity: 'HealthAssessment', effect: { set: { assessor: '$user.id' } } }],
  };
  assert.deepEqual(unreadableRelationTargets(rolesFromPayload(stamped)), []);
});
