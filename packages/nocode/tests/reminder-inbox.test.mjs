// 已经在跑、却没有任何页面读它的那条链路。
//
// 载荷用 `reminders` 声明「到期前 N 天提醒」，`projectContract` 把它带进 `contract.ts`，
// 服务端 `reminders.ts` + `outbox-sweep.ts` 每 60 秒扫一趟写进发件箱，`router.ts` 用
// `outbox` / `outboxRetry` / `outboxSweep` 暴露出来 —— 然后没有任何一个页面读它。
// 声明在、计算在、接口在，面没有。一份交付的验收记成「把通知/搜索/账户形成更清晰的顶部
// 工具层」，那一项 0.69、权重 20%。
//
// 钉两件事：控件在契约没东西可发时**不画**（那是那个空铃铛），以及它在两个外壳里都接上了。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = file => readFile(path.join(ROOT, file), 'utf8');
const control = await read('template-fragment/structures/reminder-inbox.tsx');
const shell = await read('scripts/render-app.mjs');

test('发件箱恒空的产品不长出一个空铃铛', () => {
  assert.match(control, /if \(!declared\) return null;/u,
    '判据要在契约上：没有 reminders 也没有 integrations 的产品，这个控件不该存在');
  // 判据本身在 `useOutbox` 里，而它读的是契约而不是查询结果 —— 读结果会让控件在第一帧闪一下
  // 再消失，而浏览器 QA 正是在页面刚 settle 时截屏的。
  assert.match(control, /const \{ declared[^}]*\} = useOutbox\(\)/u);
});

test('角标数的是还需要有人管的加上没看过的，不是全部', () => {
  // 把已发送的也算进去，角标永远是红的，那和没有角标是一回事。「没看过的」是这个浏览器
  // 上次打开面板之后新到的那些：in_app 的收件人就是看面板的人，对他来说那才是未读。
  assert.match(control, /const badge = outstanding \+ unseen;/u);
  assert.match(control, /badge > 0 &&/u);
  assert.match(control, /localStorage\.setItem\(SEEN_KEY/u, '已读要记住，否则每次刷新角标又亮');
  assert.match(control, /if \(!open \|\| unseen === 0\) return;/u, '打开面板即视为读过');
  assert.doesNotMatch(control, /messages\.length > 0 &&\s*\(\s*<span[^>]*data-reminder-badge/u,
    '不能拿总条数当角标');
});

test('两个外壳都接上了，而且接在账户旁边', () => {
  assert.match(shell, /import \{ ReminderInbox \} from '@\/components\/structures\/reminder-inbox';/u);
  // ToC 顶栏：通知 / 外观 / 语言 / 账户 —— 评审说的那个「顶部工具层」就是这一排。
  assert.match(shell, /<ReminderInbox \/>\s*\n\s*<ThemeSwitcher \/>/u,
    'ToC 壳里要和主题/语言/角色同一排');
  // ToB 控制台把这一层放在轨道底部,那是这个外壳里账户已经在的地方。
  //
  // 钉的是「排在角色切换器前面、中间不插第三个控件」,不是当时那一串类名。原来这里逐字写着
  // `<ReminderInbox className="mb-1 w-full" />` 紧跟 `<RoleSwitcher` —— 那是轨道底部还摞着
  // 六个整行描边盒子那一版**当时的样子**。现在这一层分成两段(一排图标按钮,然后「当前身份」
  // 那一格),提醒收件箱是图标那一排的最后一个,和角色切换器之间隔着一个 `</div>` 和一行小字。
  // 「挨着账户」这件事没变,变的是它们之间有没有别的**控件**,而那正是这条判据要守的东西。
  const inbox = shell.indexOf('<ReminderInbox className=');
  const switcher = shell.indexOf('<RoleSwitcher\n');
  assert.ok(inbox !== -1 && switcher > inbox, 'ToB 壳里提醒收件箱要在角色切换器前面');
  assert.doesNotMatch(
    shell.slice(inbox + 1, switcher),
    /<(?:NotificationsBell|MyDataExportButton|SettingsEntry|AssistantLauncher|RecordSearch|SignInEntry)\b/u,
    '两者之间只能有外壳自己的结构与文案,不能插进第三个控件');
});

test('控件带齐浏览器 QA 读的那几个标记', () => {
  // `data-business-utility` 少了，QA 会把它当成一个「按了没反应」的业务动作报出来 ——
  // 用一个新缺陷换掉一个旧缺陷。
  assert.match(control, /data-business-utility="true"/u);
  assert.match(control, /data-reminder-inbox="true"/u);
  assert.match(control, /min-h-11/u, '触控地板：QA 量每一个可交互控件，44px 以下报 undersized');
  assert.match(control, /whitespace-nowrap/u, 'CJK 文案会在任意一个字之间断行');
});

test('发失败的把原因说出来', () => {
  // 一条只说「发送失败」的提醒等于让人去翻服务端日志，而发件箱存在的理由正是不必去翻。
  assert.match(control, /message\.lastError/u);
});
