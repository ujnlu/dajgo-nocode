import assert from 'node:assert/strict';
import test from 'node:test';

import { deliveryStance } from '../scripts/lib/business-score.mjs';

// 两次实测会话的同一个坑:产品早已 verify 全绿、smoke 全绿、真数据入库,`judge --business`
// 却因为 `needsAi > 0` 判 disqualified,而这条 finding 只说下一步怎么修、从不说什么时候该停。
// 一次会话为此买了一轮 30 分钟被杀的 smoke(零产出),另一次为了凑一张回执给「流程模板」加了
// 「生效日期不得晚于当天」的拒绝规则 —— 把一个正确的业务动作改成了 400。用户那一小时里
// 什么都没拿到,而产品其实在第 15 分钟就能交。

test('只剩「没证明」且已超墙钟时,立场是带说明交付并叫停', () => {
  const stance = deliveryStance({
    disqualifying: [{ rule: 'requestSemanticRepairNeeded', severity: 'blocker' }],
    unproven: [
      { text: '合同审批管理模块：固定审批路径为业务方提交→法务审核', reason: 'business sentence has no executable invariant' },
      { text: '支持图片上传、CSV、Excel上传进行批量信息录入', reason: 'compiled capability has no requirement-owned runtime evidence' },
    ],
    budget: { targetMs: 900_000, elapsedMs: 3_600_000 },
  });

  assert.equal(stance.stance, 'deliverable-with-disclosure');
  // 这一条是整段的理由:再修一轮的期望收益,已经低于让读者再等一小时。
  assert.equal(stance.stopNow, true);
  assert.match(stance.why, /45m past its 15m target/u);
  // 「记着」的那份原料:每条没证明的需求,连同它为什么没证明。
  assert.equal(stance.disclose.length, 2);
  assert.match(stance.disclose[0].means, /no executable form/u);
  assert.match(stance.disclose[1].means, /banked no runtime receipt/u);
  // 下一步必须是交付,而且要点名那条最贵的错误动作。
  assert.match(stance.next, /Hand the product over now/u);
  assert.match(stance.next, /smoke --max/u);
});

test('同样只剩「没证明」,但还在墙钟之内时,再修一轮是划算的', () => {
  const stance = deliveryStance({
    disqualifying: [{ rule: 'requestSemanticRepairNeeded' }],
    unproven: [{ text: '按部门维度统计预算', reason: 'business sentence has no executable invariant' }],
    budget: { targetMs: 900_000, elapsedMs: 480_000 },
  });
  assert.equal(stance.stance, 'deliverable-with-disclosure');
  assert.equal(stance.stopNow, false);
  assert.match(stance.next, /One lap is still affordable/u);
});

test('只要混进一条讲产品本身的拦路项,立场就不是交付', () => {
  const stance = deliveryStance({
    disqualifying: [
      { rule: 'requestSemanticRepairNeeded' },
      { rule: 'capabilityUnbuilt' },
    ],
    unproven: [{ text: 'x', reason: 'compiled capability has no requirement-owned runtime evidence' }],
    budget: { targetMs: 900_000, elapsedMs: 3_600_000 },
  });
  assert.equal(stance.stance, 'blocked-on-the-product');
  assert.equal(stance.stopNow, false);
  // 一句说明关不掉一个真的缺口,这句话必须说出口。
  assert.match(stance.why, /capabilityUnbuilt/u);
  assert.equal(stance.disclose, undefined);
});

test('没有拦路项时不产生立场', () => {
  assert.equal(deliveryStance({ disqualifying: [] }), null);
});
