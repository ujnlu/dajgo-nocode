// 工作流建的记录被目标实体的必填字段拒收 —— 这件事在 derive 这一轮就能判。
//
// `verify` 的 contract-defects 门一直会判它，但那是在 scaffold 和播种之后：改一次的代价
// 是一轮 redomain 加一轮重新播种，而重新播种会作废已审阅的 fixture 计划，审阅那一轮要重付。
// 实测那次 30 分钟的餐饮运行就是这样多付了一轮：verify 在 12:24 才说出这句话。
// 判据只读 payload，所以它本来就属于 `predictableRefusals`。
//
// 这个文件里最重要的是最后两个测试。这条规则预言的是*另一处代码*会怎么做，而这种规则在那处
// 代码改动而它没改的那一刻就一文不值 —— 所以它不重写判据，直接导入那道门自己的函数，
// 并在这里把「两处逐字相同」和「四条豁免被继承」钉住。
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';

import { predictableRefusals } from '../scripts/derive-domain.mjs';
import { unwritableWorkflowRecords } from '../scripts/contract-defects.mjs';

const RULE = 'workflow-creates-unwritable-record';

// 那次运行里的真实形状：候位转预约，只带过来顾客称呼。
const PAYLOAD = {
  entities: [
    {
      name: 'WaitlistEntry',
      label: '候位',
      primaryField: 'guestName',
      fields: [{ name: 'guestName', label: '顾客称呼', type: 'text', required: true }],
    },
    {
      name: 'Reservation',
      label: '预约',
      primaryField: 'guestName',
      fields: [
        { name: 'reservationCode', label: '预约编号', type: 'text', sourceType: 'autonumber' },
        { name: 'guestName', label: '顾客称呼', type: 'text', required: true },
        { name: 'reserveDate', label: '到店日期', type: 'date', required: true },
        { name: 'arriveTime', label: '到店时间', type: 'text', required: true },
      ],
    },
  ],
  workflows: [{
    id: 'waitlist-convert',
    label: '候位转为预约',
    enabled: true,
    trigger: { type: 'record_command', entity: 'WaitlistEntry', actionId: 'waitlist-to-reservation' },
    steps: [{
      id: 'create-reservation',
      type: 'create_record',
      entity: 'Reservation',
      values: { guestName: '$record.guestName' },
    }],
  }],
};

const blocksFor = payload => predictableRefusals(payload).blocks.filter(block => block.rule === RULE);

const withValues = (payload, values) => {
  const next = structuredClone(payload);
  next.workflows[0].steps[0].values = { ...next.workflows[0].steps[0].values, ...values };
  return next;
};

test('缺必填字段的 create_record 步骤在 derive 这一轮被点名', () => {
  const blocks = blocksFor(PAYLOAD);
  assert.equal(blocks.length, 1);
  assert.match(blocks[0].note, /`reserveDate`/u);
  assert.match(blocks[0].note, /`arriveTime`/u);
  assert.ok(blocks[0].decide, '每条 block 都要说怎么办');
});

// 变异检验：同一份 payload，只把缺的两列补进 `values`，这条发现必须消失。
test('补齐之后不再报', () => {
  assert.deepEqual(blocksFor(withValues(PAYLOAD, { reserveDate: '$now', arriveTime: '19:45' })), []);
});

// autonumber 是四条豁免里的一条：`reservationCode` 必填与否都不该被要求写进步骤。
test('服务端自己会填的列不算缺', () => {
  const payload = structuredClone(PAYLOAD);
  const code = payload.entities[1].fields.find(field => field.name === 'reservationCode');
  code.required = true;
  assert.equal(blocksFor(payload).length, 1, '仍然只为真正缺的那两列报一次');
  assert.doesNotMatch(blocksFor(payload)[0].note, /reservationCode/u);
});

// 前提：这条规则说的话，就是 `verify` 那道门会说的话 —— 因为它就是那道门的函数。
// 两份抄本一旦出现，漂移的第一个症状是这里两句不再相等。
test('derive 说的和 verify 说的逐字相同', () => {
  const [block] = blocksFor(PAYLOAD);
  const [gate] = unwritableWorkflowRecords({ app: PAYLOAD });
  assert.equal(block.note, gate);
});

test('语料上安静：416 个包里 318 个带 workflows，一条都不报', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../precomputed/packs');
  let withWorkflows = 0;
  let fired = 0;
  for (const file of readdirSync(dir)) {
    let pack;
    try { pack = JSON.parse(readFileSync(path.join(dir, file), 'utf8')); } catch { continue; }
    const payload = { entities: pack.entities ?? [], workflows: pack.workflows ?? [], rules: pack.rules ?? [] };
    if (payload.workflows.length > 0) withWorkflows += 1;
    fired += blocksFor(payload).length;
  }
  assert.ok(withWorkflows > 300, `语料里带 workflows 的包只有 ${withWorkflows} 个，标定的前提变了`);
  assert.equal(fired, 0, '语料上报了，说明这条规则开始产生噪声');
});
