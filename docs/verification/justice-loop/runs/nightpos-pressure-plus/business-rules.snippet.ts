// ── NightPOS：§19 验收场景里服务端真能执行的那些 ──────────────────────────
//
// 契约的 transitions 只约束「界面上按得到哪个按钮」。这里挡的是绕过按钮直接写状态的更新，
// 以及那些不属于状态机、但 PRD 明写的守恒、快照与额度规则。
const ORDER_PATH: Readonly<Record<string, readonly string[]>> = {
  营业中: ['已结账', '已取消', '已合并'],
  已结账: [],
  已取消: [],
  已合并: [],
};
const STORE_PATH: Readonly<Record<string, readonly string[]>> = {
  筹备中: ['营业中'],
  营业中: ['临时停业', '已关闭'],
  临时停业: ['营业中', '已关闭'],
  已关闭: [],
};
const TRANSFER_PATH: Readonly<Record<string, readonly string[]>> = {
  待发出: ['在途', '已取消'],
  在途: ['已验收', '差异处理'],
  差异处理: ['已验收'],
  已验收: [],
  已取消: [],
};
const asText = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const asNum = (value: unknown): number => (Number.isFinite(Number(value)) ? Number(value) : Number.NaN);

function refuseOffPath(
  path: Readonly<Record<string, readonly string[]>>, what: string, from: string, to: string,
): void {
  const allowed = path[from];
  if (!allowed) throw new DomainRepositoryError('BAD_REQUEST', `未知的${what}状态「${from}」`);
  if (!allowed.includes(to)) {
    throw new DomainRepositoryError(
      'BAD_REQUEST',
      `${what}不能从「${from}」直接到「${to}」。${allowed.length === 0
        ? '这是终态，之后只能查询不能改写。'
        : `允许的下一步：${allowed.join('、')}。`}`,
    );
  }
}

// 读一行。`repository.ts` 每一处关系解析都是「id 或 primaryField 都认」，手写规则照抄这个
// 惯例：种子里写的是名字、表单里写的是 id，只认一个就会对一半的记录悄悄放行。
function rowOf(entity: string, reference: unknown, primaryField: string): Record<string, unknown> | null {
  const key = asText(reference);
  if (key === '') return null;
  const rows = domainDatabase
    .prepare('select id, data from manus_records where entity = ?')
    .all(entity) as { id: string; data: string }[];
  for (const row of rows) {
    let data: Record<string, unknown>;
    try { data = JSON.parse(row.data) as Record<string, unknown>; } catch { continue; }
    if (row.id === key || asText(data[primaryField]) === key) return data;
  }
  return null;
}

// AC-M03：临时停业或已关闭的门店不能新开台。状态查库，不信客户端传来的值。
function refuseIfStoreClosed(storeRef: unknown): void {
  const store = rowOf('Store', storeRef, 'storeName');
  if (!store) return;
  const state = asText(store.businessState);
  if (state === '' || state === '营业中') return;
  throw new DomainRepositoryError(
    'BAD_REQUEST',
    `门店当前是「${state}」，不能新开台；已存在的未结订单仍可继续处理。`,
  );
}

// AC-M05：商户暂停后，旗下所有门店停止新增营业。店还开着，商户被暂停了，照样不能开台。
function refuseIfMerchantSuspended(storeRef: unknown): void {
  const store = rowOf('Store', storeRef, 'storeName');
  if (!store) return;
  const merchant = rowOf('Merchant', store.merchant, 'merchantName');
  if (!merchant) return;
  const state = asText(merchant.serviceState);
  if (state === '' || state === '正常服务') return;
  throw new DomainRepositoryError(
    'BAD_REQUEST',
    `商户当前是「${state}」，旗下门店停止新增营业；已发生的业务事实不受影响。`,
  );
}

// AC-M02：门店额度用尽后不能继续新增门店，已有门店不受影响。
function refuseIfQuotaSpent(merchantRef: unknown): void {
  const merchant = rowOf('Merchant', merchantRef, 'merchantName');
  if (!merchant) return;
  const quota = asNum(merchant.storeQuota);
  if (!Number.isFinite(quota)) return;
  const key = asText(merchantRef);
  const name = asText(merchant.merchantName);
  const rows = domainDatabase
    .prepare('select id, data from manus_records where entity = ?')
    .all('Store') as { id: string; data: string }[];
  let used = 0;
  for (const row of rows) {
    let data: Record<string, unknown>;
    try { data = JSON.parse(row.data) as Record<string, unknown>; } catch { continue; }
    const owner = asText(data.merchant);
    if (owner === key || (name !== '' && owner === name)) used += 1;
  }
  if (used >= quota) {
    throw new DomainRepositoryError(
      'BAD_REQUEST',
      `商户「${name}」的门店额度是 ${quota} 家，已用 ${used} 家；要新增门店请先升级套餐。`
      + '已有门店不受影响。',
    );
  }
}

// AC-U03：跨店排班时间重叠必须阻止发布。草稿阶段随便排——排班过程中出现临时重叠是正常的；
// 发布出去的那一份不能有。
function refuseOverlappingShift(
  employeeRef: unknown, startsAt: unknown, endsAt: unknown, selfId: string,
): void {
  const from = Date.parse(asText(startsAt));
  const to = Date.parse(asText(endsAt));
  if (!Number.isFinite(from) || !Number.isFinite(to)) return;
  const rows = domainDatabase
    .prepare('select id, data from manus_records where entity = ?')
    .all('Shift') as { id: string; data: string }[];
  for (const row of rows) {
    if (selfId !== '' && row.id === selfId) continue;
    let data: Record<string, unknown>;
    try { data = JSON.parse(row.data) as Record<string, unknown>; } catch { continue; }
    if (asText(data.shiftState) !== '已发布') continue;
    if (asText(data.employee) !== asText(employeeRef)) continue;
    const otherFrom = Date.parse(asText(data.startsAt));
    const otherTo = Date.parse(asText(data.endsAt));
    if (!Number.isFinite(otherFrom) || !Number.isFinite(otherTo)) continue;
    if (from < otherTo && otherFrom < to) {
      throw new DomainRepositoryError(
        'BAD_REQUEST',
        `这名员工在「${asText(data.shiftNo)}」已有已发布班次与本班次时间重叠，`
        + '跨店排班不能重叠；请先调整时间或取消那一班。',
      );
    }
  }
}

// AC-I04：顾客寄存默认不能在另一门店直接领取。
function refuseCrossStorePickup(previous: Record<string, unknown>, values: Record<string, unknown>): void {
  const pickup = asText(values.pickupStore);
  if (pickup === '') return;
  const stored = asText(previous.store);
  if (pickup === stored) return;
  throw new DomainRepositoryError(
    'BAD_REQUEST',
    '寄存默认只能在寄存门店领取；要异店领取需要先做跨店转移，本版本不支持。',
  );
}

export const businessRules: BusinessRules = {
  beforeCreate(input, context) {
    if (context.entity === 'Order') {
      const state = asText(input.orderState);
      if (state !== '' && state !== '营业中') {
        throw new DomainRepositoryError('BAD_REQUEST', '新订单只能从「营业中」开始。');
      }
      refuseIfStoreClosed(input.store);
      refuseIfMerchantSuspended(input.store);
      // AC-P03：费率在开台那一刻定死，之后改门店费率不影响这一单。
      if (!Number.isFinite(asNum(input.serviceFeeSnapshot))) {
        throw new DomainRepositoryError('BAD_REQUEST', '开台必须记下当时的服务费率快照。');
      }
    }
    if (context.entity === 'Store') {
      refuseIfQuotaSpent(input.merchant);
    }
    if (context.entity === 'Shift' && asText(input.shiftState) === '已发布') {
      refuseOverlappingShift(input.employee, input.startsAt, input.endsAt, '');
    }
    if (context.entity === 'OrderItem') {
      // AC-P08：历史订单显示发生时商品名与价格，所以两个快照列都不能空。
      if (asText(input.productNameSnapshot) === '' || !Number.isFinite(asNum(input.unitPriceSnapshot))) {
        throw new DomainRepositoryError('BAD_REQUEST', '提交明细必须带上发生时的商品名与单价快照。');
      }
      if (asNum(input.quantity) <= 0) {
        throw new DomainRepositoryError('BAD_REQUEST', '数量必须大于 0；要冲减请提交一条更正明细。');
      }
    }
    if (context.entity === 'TransferOrder') {
      const from = asText(input.fromStore);
      const to = asText(input.toStore);
      if (from !== '' && from === to) {
        throw new DomainRepositoryError('BAD_REQUEST', '转出与转入不能是同一家门店。');
      }
      if (asNum(input.sentQuantity) <= 0) {
        throw new DomainRepositoryError('BAD_REQUEST', '发出数量必须大于 0。');
      }
      const state = asText(input.transferState);
      if (state !== '' && state !== '待发出') {
        throw new DomainRepositoryError('BAD_REQUEST', '新调拨单只能从「待发出」开始。');
      }
    }
  },

  beforeUpdate(input, context) {
    const previous = (context.record ?? {}) as Record<string, unknown>;
    if (context.entity === 'Order') {
      const from = asText(previous.orderState);
      const to = asText(input.orderState);
      if (to !== '' && to !== from) refuseOffPath(ORDER_PATH, '订单', from, to);
      if (from === '已结账') {
        for (const field of ['itemsAmount', 'serviceFeeSnapshot', 'commissionRateSnapshot']) {
          if (input[field] !== undefined && String(input[field]) !== String(previous[field])) {
            throw new DomainRepositoryError('BAD_REQUEST', '已结账订单的金额与费率快照不可更改。');
          }
        }
      }
    }
    if (context.entity === 'Store') {
      const from = asText(previous.businessState);
      const to = asText(input.businessState);
      if (to !== '' && to !== from) refuseOffPath(STORE_PATH, '门店', from, to);
    }
    if (context.entity === 'Shift' && asText(input.shiftState) === '已发布') {
      refuseOverlappingShift(
        input.employee ?? previous.employee,
        input.startsAt ?? previous.startsAt,
        input.endsAt ?? previous.endsAt,
        asText(previous.id),
      );
    }
    if (context.entity === 'BottleStorage') {
      refuseCrossStorePickup(previous, input as Record<string, unknown>);
    }
    if (context.entity === 'TransferOrder') {
      const from = asText(previous.transferState);
      const to = asText(input.transferState);
      if (to !== '' && to !== from) refuseOffPath(TRANSFER_PATH, '调拨', from, to);
      // AC-I03：验收数量与发出数量不一致时不能静默完成，必须走差异处理。
      if (to === '已验收' && from === '在途') {
        const sent = asNum(input.sentQuantity ?? previous.sentQuantity);
        const received = asNum(input.receivedQuantity ?? previous.receivedQuantity);
        if (Number.isFinite(sent) && Number.isFinite(received) && sent !== received) {
          throw new DomainRepositoryError(
            'BAD_REQUEST',
            `验收 ${received} 与发出 ${sent} 不一致，必须先登记差异（差异处理），不能直接完成。`,
          );
        }
      }
      if (from === '已验收') {
        for (const field of ['sentQuantity', 'receivedQuantity']) {
          if (input[field] !== undefined && String(input[field]) !== String(previous[field])) {
            throw new DomainRepositoryError('BAD_REQUEST', '已验收的调拨数量不可更改。');
          }
        }
      }
    }
    if (context.entity === 'OrderItem') {
      // AC-P06：已提交明细不能无痕修改——要改就写下更正原因，原始明细保留。
      const changed = ['productNameSnapshot', 'unitPriceSnapshot', 'quantity']
        .some(field => input[field] !== undefined && String(input[field]) !== String(previous[field]));
      if (changed && asText(input.correctionReason ?? previous.correctionReason) === '') {
        throw new DomainRepositoryError(
          'BAD_REQUEST',
          '已提交明细的商品、单价或数量要改，必须写下更正原因，原始明细保留。',
        );
      }
    }
  },

  // AC-P07：修改楼面时不能删除正在营业的桌台，失败后原布局保持完整。
  beforeRemove(record, context) {
    if (context.entity !== 'StoreTable') return;
    const state = asText((record as unknown as Record<string, unknown>).tableState);
    if (state === '使用中') {
      throw new DomainRepositoryError(
        'BAD_REQUEST',
        '这张桌台正在营业中，不能删除；请先结账或取消该桌的订单。',
      );
    }
  },

  beforeTransition(context) {
    const previous = (context.record ?? {}) as Record<string, unknown>;
    const values = (context.values ?? {}) as Record<string, unknown>;
    const to = asText(context.to);
    if (context.entity === 'Order') {
      const from = asText(previous.orderState);
      if (to !== '' && to !== from) refuseOffPath(ORDER_PATH, '订单', from, to);
    }
    if (context.entity === 'Store') {
      const from = asText(previous.businessState);
      if (to !== '' && to !== from) refuseOffPath(STORE_PATH, '门店', from, to);
    }
    if (context.entity === 'Shift' && to === '已发布') {
      refuseOverlappingShift(previous.employee, previous.startsAt, previous.endsAt, asText(previous.id));
    }
    if (context.entity === 'BottleStorage' && to === '已领取') {
      refuseCrossStorePickup(previous, values);
    }
    if (context.entity === 'TransferOrder') {
      const from = asText(previous.transferState);
      if (to !== '' && to !== from) refuseOffPath(TRANSFER_PATH, '调拨', from, to);
      if (to === '已验收' && from === '在途') {
        const sent = asNum(previous.sentQuantity);
        const received = asNum(values.receivedQuantity ?? previous.receivedQuantity);
        if (Number.isFinite(sent) && Number.isFinite(received) && sent !== received) {
          throw new DomainRepositoryError(
            'BAD_REQUEST',
            `验收 ${received} 与发出 ${sent} 不一致，必须先登记差异（差异处理），不能直接完成。`,
          );
        }
      }
    }
  },
};
