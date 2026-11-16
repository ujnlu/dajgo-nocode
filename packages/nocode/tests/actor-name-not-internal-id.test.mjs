// 活动流和流程历史那一列印的是「谁做的」。`auditActor` 解析不出人名时会退回角色 id,于是那一列
// 印出来的是 `staff-admin` `staff-nurse` `staff-front` —— 一串同前缀的内部标识。
//
//   D8.6 | complex-saas-01                 0.5
//     患者、检验和金额数据具体且关系大体可信,但 live 审计操作者显示为重复前缀的内部标识,
//     削弱专业可信度。
//   D8.6 | frappe-complex-03               0.5
//     …但内部编号、通用生成式说明和技术化活动表达削弱业务可信度。
//
// 动作那一侧早就修过了(`historyLabel`,它的注释里记着「操作:seed-initial-dataSystem」那次),
// 操作者这一侧一直是原样打印。两处渲染是同一句话,所以判据也只有一个 `actorName`。
//
// 这条测试把函数从 TSX 里抠出来真跑 —— 本地没有 TS 编译器,但这个函数是自洽的纯函数,
// 去掉类型标注就能求值。只做文本断言会放过「正则写错把中文名拆开」这一类。

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const SOURCE = new URL('../template-fragment/structures/record-detail-dialog.tsx', import.meta.url);

async function loadActorName() {
  const source = await readFile(SOURCE, 'utf8');
  const at = source.indexOf('export function actorName(');
  assert.ok(at > 0, 'actorName 不在 record-detail-dialog.tsx 里了 —— 两处渲染共用它');
  const body = source.slice(at, source.indexOf('\n}\n', at) + 3)
    .replace('export function actorName(label: string | null | undefined): string | null {',
      'function actorName(label) {')
    .replace(/let core = /u, 'let core = ');
  assert.doesNotMatch(body, /: string/u, '还有类型标注没去掉,求值会炸');
  return new Function(`${body}; return actorName;`)();
}

test('像标识的操作者名不再原样印出来', async () => {
  const actorName = await loadActorName();
  // 同前缀的一串角色 id —— 判词说的就是这个形状。
  assert.equal(actorName('staff-admin'), 'Staff admin');
  assert.equal(actorName('staff-nurse'), 'Staff nurse');
  assert.equal(actorName('clinic_owner'), 'Clinic owner');
  assert.equal(actorName('persona-nurse'), 'Nurse');
  assert.equal(actorName('eval:site-manager'), 'Site manager');
  // 最后一截才是身份;前面是存储用的前缀。
  assert.equal(actorName('account:Staff:front-desk'), 'Front desk');
});

test('不透明的标识一个字都不印 —— 印出来正是「内部标识」本身', async () => {
  const actorName = await loadActorName();
  for (const opaque of [
    'account:Staff:7',
    '0192837465ab',
    '8f14e45f-ceea-467a-9d2b-1a2b3c4d5e6f',
    '000123',
  ]) {
    assert.equal(actorName(opaque), null, `${opaque} 不该出现在界面上`);
  }
  assert.equal(actorName(''), null);
  assert.equal(actorName(undefined), null);
  assert.equal(actorName(null), null);
});

test('真名整条原样送出去 —— 把人名拆开重拼是更大的事故', async () => {
  const actorName = await loadActorName();
  for (const real of [
    '张医生',
    'Ayşe Yılmaz',
    'أحمد المنصور',
    "O'Brien",
    '田中 花子',
    'Ana-María Pérez',
    'Dr. Wong',
    'System',
  ]) {
    assert.equal(actorName(real), real, `${real} 被改写了`);
  }
});

test('两处渲染都过 actorName,没有一处还在直接印 label', async () => {
  const detail = await readFile(SOURCE, 'utf8');
  const feed = await readFile(
    new URL('../template-fragment/structures/activity-feed.tsx', import.meta.url), 'utf8');
  for (const [name, source] of [['record-detail-dialog', detail], ['activity-feed', feed]]) {
    assert.doesNotMatch(source, /\{(row|event)\.actor\.label\}/u,
      `${name} 还有一处直接印 actor.label —— 修一处不修另一处,同一个 id 换个面板还是会露出来`);
    assert.match(source, /actorName\((row|event)\.actor\?\.label\)/u,
      `${name} 要过 actorName`);
  }
});

test('活动流的失败提示跟着产品语言走,不再硬编码中文', async () => {
  const feed = await readFile(
    new URL('../template-fragment/structures/activity-feed.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(feed, /role="alert">活动更新失败/u,
    '一份土耳其语交付的首屏上会原样印出中文');
  assert.match(feed, /ACTIVITY_COPY\.stale/u);
  const copy = feed.slice(feed.indexOf('const ACTIVITY_COPY'), feed.indexOf('ACTIVITY_POLL_MS'));
  for (const locale of ['zh', 'en', 'tr', 'ar', 'ja', 'ko', 'ru', 'es', 'fr', 'de', 'pt']) {
    assert.match(copy, new RegExp(`(^|[\\s,{])'?${locale}'?:`, 'mu'),
      `${locale} 没有文案 —— pick 会落回默认语言,又是一次中文印在土耳其语界面上`);
  }
});
