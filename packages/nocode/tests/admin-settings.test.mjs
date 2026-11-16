// 系统设置那一页,和把它挂进外壳的两处接线。
//
// 钉的是形状与判据,不是外观:入口该不该画由服务端答(`usersStatus.administrator`)而不是由
// 角色名猜;页签存在地址栏里而不是组件状态里;两页(设置、接受邀请)真的进了路由表;通知铃与
// 设置入口在两个外壳里都在。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = file => readFile(path.join(ROOT, file), 'utf8');
const settings = await read('template-fragment/structures/admin-settings.tsx');
const entry = await read('template-fragment/structures/settings-entry.tsx');
const shell = await read('scripts/render-app.mjs');

test('系统设置是一页六个页签,页签存在地址栏而不是组件状态', () => {
  assert.match(settings, /export function AdminSettingsPage\(\): JSX\.Element/u);
  for (const id of ['users', 'security', 'developer', 'audit', 'plan', 'platform']) {
    assert.match(settings, new RegExp(`id: '${id}'`, 'u'), `缺页签 ${id}`);
  }
  // 地址栏:互发链接与刷新都要落回同一页。
  assert.match(settings, /const search = useSearch\(\);/u);
  assert.match(settings, /navigate\(`\/system-settings\?tab=\$\{tab\.id\}`\)/u);
  assert.doesNotMatch(settings, /useState<TabId>/u, '页签不能只存在组件状态里');
  // 六节各自问服务端,页面不替它们判权限。
  for (const component of ['UsersAdminSection', 'SecuritySelfSection', 'DeveloperAdminSection',
    'AuditAdminSection', 'QuotaAdminSection', 'PlatformAdminSection']) {
    assert.match(settings, new RegExp(`import \\{ ${component} \\}`, 'u'), `缺 ${component}`);
    assert.match(settings, new RegExp(`<${component} />`, 'u'));
  }
  // 可访问性:tablist / tab / tabpanel 三件套齐全,面板用 hidden 而不是卸载(切回来不重查)。
  assert.match(settings, /role="tablist"/u);
  assert.match(settings, /role="tab"\n/u);
  assert.match(settings, /role="tabpanel"/u);
  assert.match(settings, /hidden=\{current !== id\}/u);
});

test('设置入口按服务端的回答画,不是按角色名猜,也不是灰掉', () => {
  assert.match(entry, /trpc\.manusDomain\.usersStatus\.useQuery/u);
  assert.match(entry, /if \(status\.data\?\.administrator !== true\) return null;/u);
  assert.doesNotMatch(entry, /disabled=/u, '不该画一个点不动的入口');
  assert.match(entry, /data-settings-entry="true"/u);
  // 轨道会传 className/triggerClassName 进来,必须真的合并。
  //
  // `iconOnly` 是第三个 prop:轨道底部那一层收成一排图标按钮之后,这个入口在那里只画齿轮。
  // 钉的仍然是「接住外壳给的形状」,所以三个名字都要在 —— 而 `iconOnly` 那一半单独再钉一次:
  // 只把文字藏掉、不留 `sr-only`,就是把一个控件的名字删了,那正是图标按钮最常见的坏法。
  assert.match(entry, /\{ className, triggerClassName, iconOnly \}/u);
  assert.match(entry, /cn\(QUIET_ACTION, FOCUS_RING, triggerClassName\)/u);
  assert.match(entry, /iconOnly \? 'sr-only' : undefined/u, '只剩图标时名字要进 sr-only,不能消失');
});

test('两页进了路由表,通知铃与设置入口在两个外壳里都在', () => {
  assert.match(shell, /<Route path="\/system-settings" component=\{AdminSettingsPage\} \/>/u);
  assert.match(shell, /<Route path="\/invite\/:token" component=\{AcceptInvitePage\} \/>/u);
  for (const name of ['AdminSettingsPage', 'AcceptInvitePage', 'SettingsEntry', 'NotificationsBell']) {
    assert.match(shell, new RegExp(`import \\{ ${name} \\} from '@/components/structures/`, 'u'), `外壳没导入 ${name}`);
  }
  // 两个外壳各一处:tob 的轨道(拿一个 `RAIL_*` 的外形)、toc 的头部一排(裸标签)。
  //
  // 钉的是「轨道那一处要按轨道的调色板给外形」,不是当时那一串类名。原来的判据逐字写着
  // `className="mb-1 w-full" triggerClassName={cn(RAIL_CONTROL, …)}` —— 那是「六个各占
  // 一整行的描边盒子」这一版**当时的样子**,而那一摞占掉了整条轨道 29% 的高度。形状改成
  // 一排图标按钮之后,唯一还必须为真的是:轨道那一处传的是 `RAIL_` 开头的令牌(页面的
  // 焦点环和页面的 muted 在导轨那块平面上量出来是 3.48:1),头部那一处不传。
  for (const name of ['NotificationsBell', 'SettingsEntry']) {
    assert.match(shell, new RegExp(`<${name} [^>]*triggerClassName=\\{RAIL_[A-Z_]+\\}`, 'u'),
      `轨道里的 ${name} 要拿一个 RAIL_ 令牌当外形`);
  }
  assert.match(shell, /<NotificationsBell className="shrink-0" \/>/u);
  assert.match(shell, /<SettingsEntry className="shrink-0" \/>/u);
});
