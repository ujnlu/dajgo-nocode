// 三条渲染器规则,读源码断言(结构文件是 TSX,node --test 跑不了它们本身;typecheck 由
// scaffold 的 verify 负责,这里钉的是「读了哪个声明」)。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { templateFile } from './paths.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => readFileSync(path.join(root, file), 'utf8');

test('statusTone 先读声明的 category,再查词表 —— 分段条和芯片同一顺序', () => {
  const source = read('template-fragment/structures/status-tone.tsx');
  const body = source.slice(source.indexOf('export function statusTone('));
  assert.match(body.slice(0, 1400), /declaredTone\(declared[^)]*\)\s*\?\?\s*matchedTone\(state, label\)\s*\?\?\s*'neutral'/u);
  assert.match(source, /export function statusSwatch\(/u);
  const summary = read('template-fragment/structures/collection-summary.tsx');
  assert.match(summary, /statusSwatch\(group\?\.options, bucket\.value/u);
  assert.match(summary, /declaredPolarity\(entity, group\.name\)/u);
});

test('出生日期词表两份拼写逐字相同,并认得葡/西/法/德/意/土语', () => {
  const pick = source => /const (?:SUBJECT_DATE|BIRTH_DATE)\s*=\s*(\/.*\/u);/u.exec(source)?.[1];
  const client = pick(read('template-fragment/structures/month-window.ts'));
  const seed = pick(read('scripts/fixtures.mjs'));
  assert.ok(client && seed, 'both regexes found');
  assert.equal(client, seed);
  const regex = new Function(`return ${client}`)();
  for (const word of ['data de nascimento', 'fecha de nacimiento', 'date de naissance', 'geburtsdatum', 'data di nascita', 'doğum tarihi', 'date of birth']) {
    assert.ok(regex.test(word), word);
  }
  assert.ok(!regex.test('data de batismo'), 'a baptism date is an event, not the subject');
  assert.ok(!regex.test('发生日期'), 'the 发生日期 collision stays excluded');
});

test('趋势卡优先选带真实金额列的实体;没有就退回第一个带时间轴的', () => {
  const source = read('template-fragment/structures/dashboard-view.tsx');
  assert.match(source, /<TrendCard entity=\{trendSubjectOf\(entities\)\} \/>/u);
  const fn = source.slice(source.indexOf('function trendSubjectOf('));
  assert.match(fn, /measure\?\.derived !== true/u);
  assert.match(fn, /\['currency', 'money'\]/u);
  assert.match(fn, /return ledger \?\? dated\[0\] \?\? entities\[0\];/u);
});

test('改密码入口有槽位就进槽位,没有才是右下角浮层;两个壳层都标了槽位', async () => {
  const widget = readFileSync(await templateFile('client/src/business/own-password-security.tsx'), 'utf8');
  assert.match(widget, /querySelector<HTMLElement>\('\[data-own-account-slot\]'\)/u);
  assert.match(widget, /slot \? createPortal\(trigger, slot\) : trigger/u);
  const shells = read('scripts/render-app.mjs');
  assert.equal((shells.match(/data-own-account-slot="true"/gu) ?? []).length, 2);
  // 提醒收件箱与角色切换器的相邻关系不变(reminder-inbox.test 钉的那条),但它现在钉的是
  // 「中间不插第三个控件」:轨道底部那一层分成了一排图标按钮和「当前身份」那一格两段。
  const inbox = shells.indexOf('<ReminderInbox className=');
  const switcher = shells.indexOf('<RoleSwitcher\n');
  assert.ok(inbox !== -1 && switcher > inbox);
  assert.doesNotMatch(shells.slice(inbox + 1, switcher), /<(?:AssistantLauncher|RecordSearch|SignInEntry)\b/u);
});
