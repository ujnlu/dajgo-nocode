// 这两条规则都是在 101 份语料上标定出来的,而它们各自都有一个「差一点就删掉正确内容」
// 的边界。测试钉的是那个边界,不是标定出来的数字。
import test from 'node:test';
import assert from 'node:assert/strict';
import {statedRules, ruleKinds} from '../scripts/lib/stated-rules.mjs';

const chapter = lines => ['## 6. 状态、规则、权限与异常', ...lines.map(l => `- ${l}`), '', '## 7. 其他'].join('\n');

test('运维句不进账本 —— 账本是作者要照做的清单',()=>{
 const kept = statedRules(chapter([
   '生产环境仅开放22端口，通过SSH密钥访问。',
   '部署仅允许Docker，禁用PM2。',
   '处理UTF-8编码，插入前强制设置连接字符集为utf8mb4。',
   '已交付的订单不可更改。',
 ]));
 assert.deepEqual(kept, ['已交付的订单不可更改。']);
});

test('收窄的那两个词:`服务器`/`环境变量` 会吃掉真业务规则',()=>{
 // 标定时这三条被误剪过。它们必须留在账本里。
 const rules = [
   '结账时，所有价格计算必须在服务器端验证/重新计算，不允许客户端计算价格。',
   '所有服务器操作（createPlan、addSession）需通过教练角色检查。',
   '创建账户时必须提供正确的邀请码，该码加密存储在环境变量中。',
 ];
 assert.deepEqual(statedRules(chapter(rules)), rules);
});

test('`标记为`/`设为` 与 `状态改为` 是同一个动作',()=>{
 assert.ok(ruleKinds('自动将合同标记为“担保执行中”。').includes('transitions'));
 assert.ok(ruleKinds('删除时 active 设为 false；列表只显示 active=true 的记录。').includes('transitions'));
});

test('被否决的两支不能悄悄回来',()=>{
 // roles 加 `允许|开放`:标定时新增 5 条全是运维句,0 条业务授权。
 // 这句已被 INFRASTRUCTURE 挡在账本外,这里直接测分类器不认它。
 assert.deepEqual(ruleKinds('部署仅允许Docker，禁用PM2'), []);
 // workflow 加 `更换`:「答完自动更换」是 UI 交互,不是工作流。
 assert.ok(!ruleKinds('题目随机生成，答完自动更换。').includes('workflow'));
});

// 通知/提醒是 workflow —— 一份 HR PRD 六行通知表一条 `kinds` 都没有,作者跳过了整族。
test('通知与提醒句落到 workflow;箭头后面的「生成」也是',()=>{
 assert.ok(ruleKinds('通知：「面试指定」「Offer 发放」「请假通过」三类在通知记录中可见。').includes('workflow'));
 assert.ok(ruleKinds('支付失败邮件/短信通知').includes('workflow'));
 assert.ok(ruleKinds('建 Offer → 审批 → 发放 → 接受 → 生成员工档案。').includes('workflow'));
 // 孤立的「通知」二字不算:这是一个栏目名,不是一条要执行的规则。
 assert.ok(!ruleKinds('通知栏可打开。').includes('workflow'));
});

// 审批是自己的一族 —— 「结果需医生批准」此前一个词都不认,作者把它并进了交付边(实测判成 blocker)。
test('需/由/经/待 + 审批/批准/核准 落到 approval;孤立的「审核」不算', () => {
  assert.ok(ruleKinds('结果需医生批准。').includes('approval'));
  assert.ok(ruleKinds('报销单经主管核准后方可付款。').includes('approval'));
  assert.ok(ruleKinds('审批通过后自动生成合同。').includes('approval'));
  assert.ok(ruleKinds('建 Offer → 审批 → 发放 → 接受 → 生成员工档案。').includes('approval'));
  assert.ok(!ruleKinds('内容审核由运营处理。').includes('approval'));
  assert.ok(!ruleKinds('资料审核页面可筛选。').includes('approval'));
  // 已钉住的 deepEqual 不能被这一族打扰。
  assert.deepEqual(ruleKinds('计划状态：draft（草稿）和 published（已发布）。'), ['transitions']);
});
