// ── 行政管理中心：请求写死的三条规则 ────────────────────────────────────
//
// 1. 合同审批路径是固定的：业务方提交 → 法务审核 → 业务确认 → 财务操作 → 已归档。
//    契约的 transitions 已经画出了这张图，但它只约束 UI 上按得到哪个按钮；
//    这里挡的是绕过按钮直接写 approvalStage 的更新（服务端同一条路都要拒）。
// 2. 每个节点上传的合同原件全版本归档：合同进入下一个节点时，落一条 ContractVersion。
// 3. 周期性自动发起只认「月度房租」「固定服务费」两类；其余不许标成周期性。
const CONTRACT_PATH: Readonly<Record<string, readonly string[]>> = {
  业务方提交: ['法务审核'],
  法务审核: ['业务确认', '已退回'],
  业务确认: ['财务操作', '已退回'],
  财务操作: ['已归档'],
  已退回: ['业务方提交'],
  已归档: [],
};
const RECURRING_KINDS = new Set(['月度房租', '固定服务费']);
const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

function refuseOffPath(from: string, to: string): void {
  const allowed = CONTRACT_PATH[from];
  if (!allowed) {
    throw new DomainRepositoryError('BAD_REQUEST', `未知的审批节点「${from}」`);
  }
  if (!allowed.includes(to)) {
    throw new DomainRepositoryError(
      'BAD_REQUEST',
      `审批路径固定为 业务方提交 → 法务审核 → 业务确认 → 财务操作 → 已归档，`
      + `不能从「${from}」直接到「${to}」。`,
    );
  }
}

function checkRecurring(values: Record<string, unknown>, previous?: Record<string, unknown>): void {
  const recurring = values.isRecurring ?? previous?.isRecurring;
  const kind = text(values.recurringKind ?? previous?.recurringKind);
  if (recurring === true && !RECURRING_KINDS.has(kind)) {
    throw new DomainRepositoryError(
      'BAD_REQUEST',
      '只有「月度房租」和「固定服务费」支持固定周期自动发起，其余合同请按普通流程提交。',
    );
  }
  if (recurring !== true && kind !== '') {
    throw new DomainRepositoryError('BAD_REQUEST', '未开启周期性自动发起时，不应填写周期类型。');
  }
}

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    if (context.entity !== 'Contract') return;
    const stage = text(input.approvalStage);
    if (stage !== '' && stage !== '业务方提交') {
      throw new DomainRepositoryError(
        'BAD_REQUEST',
        '新合同只能从「业务方提交」开始，后续节点由审批推进。',
      );
    }
    checkRecurring(input as Record<string, unknown>);
  },

  beforeUpdate(input, context) {
    if (context.entity !== 'Contract') return;
    // `StoredDomainRecord` 是扁的（`DomainRecord & { _ownerId, _tenantId }`），
    // 列就在记录自己身上，没有 `.data` 这一层。
    const previous = (context.record ?? {}) as Record<string, unknown>;
    const from = text(previous.approvalStage);
    const to = text(input.approvalStage);
    if (to !== '' && to !== from) refuseOffPath(from, to);
    checkRecurring(input as Record<string, unknown>, previous);
  },

  beforeTransition(context) {
    if (context.entity !== 'Contract') return;
    const from = text((context.record as Record<string, unknown> | undefined)?.approvalStage);
    const to = text(context.to);
    if (to !== '' && to !== from) refuseOffPath(from, to);
  },
};
