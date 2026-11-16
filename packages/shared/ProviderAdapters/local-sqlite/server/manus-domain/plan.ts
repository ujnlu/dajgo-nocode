import type { DomainPlan } from './types';

// Source-only contract fixture. The provider compiler always overwrites this module
// with the selected app contract before the adapter is installed into an app.
export const domainPlan: DomainPlan = {
  schemaVersion: 1,
  contractDigest: 'local-sqlite-source-conformance',
  audience: 'tob',
  entities: [
    {
      name: 'Task',
      label: '任务',
      primaryField: 'title',
      stateField: 'status',
      fields: [
        {
          name: 'title',
          label: '标题',
          sourceType: 'text',
          logicalType: 'string',
          nullable: false,
        },
        {
          name: 'status',
          label: '状态',
          sourceType: 'status',
          logicalType: 'enum',
          nullable: false,
          default: 'pending',
          options: ['pending', 'done'],
        },
        {
          // The one column shaped like a file. `EntityForm`'s picker stores an upload
          // inline as a `data:` URL, and whether that value survives a write is a question
          // no amount of reading `repository.ts` answers -- a delivered product was scored
          // 「保存成功后 readback 均为"—"」 over exactly it. `adapter-behaviour.test.mjs`
          // asks the running adapter instead.
          name: 'photo',
          label: '照片',
          sourceType: 'image',
          logicalType: 'string',
          nullable: true,
        },
        {
          // A number with a floor, because the floor is the part that was never enforced.
          // `field.validation` compiles into every plan and had no reader until
          // `field-values.ts`; a delivered console was scored a release blocker over
          // 「人数改为 -1 显示保存成功且刷新持久化」.
          name: 'headcount',
          label: '人数',
          sourceType: 'number',
          logicalType: 'number',
          nullable: true,
          validation: { min: 0 },
        },
        {
          // The other spelling, and the one the 416 shipped packs actually write: a bound
          // stated on the field rather than inside a `validation` object. Both reach
          // `assertDeclaredConstraints`; only this one also reaches the number input.
          name: 'budget',
          label: '预算',
          sourceType: 'currency',
          logicalType: 'number',
          nullable: true,
          min: 0,
          max: 1000000,
        },
        {
          // 同一条记录内部的算式。存的是 `budget` 和 `headcount`,这一列没有存储,
          // 每次读的时候算 —— 所以它不会停在某一次编辑之前的答案上。
          name: 'perCapita',
          label: '人均',
          sourceType: 'currency',
          logicalType: 'number',
          nullable: true,
          formula: 'budget / headcount',
        },
        {
          name: 'ownerId',
          label: '负责人',
          sourceType: 'text',
          logicalType: 'string',
          nullable: true,
        },
        {
          name: 'tenantId',
          label: '租户',
          sourceType: 'text',
          logicalType: 'string',
          nullable: true,
        },
      ],
    },
  ],
  // Empty and present, not absent. `DomainPlan` requires this key and every compiled plan
  // writes it; the fixture omitted it, so the adapter could not survive a single `create`
  // against its own conformance model — `publicRecord` reaches `rowActions`, which reads
  // `domainPlan.actions.filter`. Nothing said so because nothing had ever executed this
  // file: every test in this repo reads `repository.ts` as text.
  actions: [],
  stateMachines: [
    {
      id: 'task-status',
      entity: 'Task',
      field: 'status',
      states: [{ value: 'pending' }, { value: 'done' }, { value: 'archived' }],
      transitions: [
        { from: ['pending'], to: 'done', label: '完成' },
        // 一条**声明了角色**的边。存在的理由是:一条边可达和一个人能走它是两个问题,而
        // `update` 从来只问了第一个 —— 「Personel 可从销售列表编辑必填状态并将自己的待处理
        // 销售保存为已交付」是一份交付因此被判的 blocker。
        { from: ['done'], to: 'archived', label: '归档', allowedRoles: ['operator'] },
      ],
    },
  ],
  policies: [
    {
      kind: 'role',
      id: 'member',
      definition: {
        entities: {
          Task: { read: 'owner', create: true, update: 'owner', delete: 'owner' },
        },
      },
    },
    {
      kind: 'role',
      id: 'tenant_manager',
      definition: {
        entities: {
          Task: { read: 'tenant', create: true, update: 'tenant', delete: 'tenant' },
        },
      },
    },
    {
      kind: 'role',
      id: 'submitter',
      definition: { entities: { Task: { read: false, create: true } } },
    },
    { kind: 'role', id: 'operator', definition: { access: '*' } },
    // 一个只被授权改**一列**的角色。存在的理由:`updateFields` 收窄的是这个人能改什么,
    // 而 `beforeUpdate` 钩子顺手盖上的列不是他填的 —— 一份安保台账上「保安只能加临时备注」
    // 的写入因此整段被拒(`refused: priorityRank, plateNo, lastSeenAt`,三个都是钩子写的)。
    {
      kind: 'role',
      id: 'annotator',
      definition: { entities: { Task: { read: true, update: true, updateFields: ['headcount'] } } },
    },
  ],
  workflows: [],
  authentication: { enabled: true, loginRequired: true },
  authorization: {
    defaultRole: 'member',
    localDemoRole: 'member',
    accessPolicy: 'owner',
  },
};
