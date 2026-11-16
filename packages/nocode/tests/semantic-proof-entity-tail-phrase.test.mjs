// 「交易历史页：列表展示历史交易」—— 锚点（列表…展示）命中，抽出来的字段短语是「历史交易」，
// 而「交易」正是这条需求所关于的实体的标签。一个修饰词打头、实体标签收尾的短语说的是那些
// 记录本身，不是某一列；原来它落在 `explicit field phrase "历史交易" does not map to a declared
// field`，一份把交易历史页完整兑现的产品因此 needs-ai，`judge --business` 判 disqualified。
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSemanticProofLedger } from '../scripts/lib/semantic-proof.mjs';

const app = () => ({
  app: {
    entities: [{
      name: 'Transaction',
      label: '交易',
      fields: [
        { name: 'title', label: '交易摘要', type: 'text' },
        { name: 'amount', label: '金额', type: 'currency' },
        { name: 'occurredOn', label: '交易日期', type: 'date' },
      ],
    }],
    views: [{ id: 'transaction-history', type: 'EntityList', entity: 'Transaction', columns: ['title', 'amount', 'occurredOn'] }],
  },
});

test('a phrase that ends with the related entity label names the records, not a column', () => {
  const ledger = buildSemanticProofLedger([{
    id: 'r-history', source: 'user',
    text: '交易历史页：列表展示历史交易',
    contractKeys: ['view:transaction-history', 'entity:Transaction'],
  }], app(), {});
  const row = ledger.requirements[0];
  assert.ok(!/explicit field phrase "历史交易"/u.test(row.reason ?? ''), row.reason);
});

test('a phrase that ends with a column word is still looked up as a column', () => {
  const ledger = buildSemanticProofLedger([{
    id: 'r-missing', source: 'user',
    text: '交易历史页：列表展示交易手续费',
    contractKeys: ['view:transaction-history', 'entity:Transaction'],
  }], app(), {});
  assert.match(ledger.requirements[0].reason ?? '', /explicit field phrase "交易手续费"/u);
});
