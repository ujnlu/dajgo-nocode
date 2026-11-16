// SaaS 补齐的三个界面:本人的安全设置、接受邀请的整页、平台运维那一节。
//
// 服务端那几半在 `new-sKills/tests/adapter-*.test.mjs` 里**执行**过。这里钉的是客户端的形状:
// 过程名和服务端对得上(对不上时这条比 typecheck 先开口,而且说得清是哪一个)、浏览器 QA 读的
// 标记、以及这批结构件的共同约定 —— 15 个语区齐全、每个按钮带焦点环、没有靠 `disabled` 变灰的
// 控件、没有裸 `rounded`。
//
// 「过程名自己去读服务端」这条规矩之所以要有一条测试:这三个界面和它们的路由是两个会话并行写的,
// 而一个写错的过程名在 tRPC 里是一个 `undefined` 上的属性访问 —— 运行时才炸,静态门一片绿。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sharedFile } from './paths.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = file => readFile(path.join(ROOT, file), 'utf8');
const security = await read('template-fragment/structures/security-self.tsx');
const invite = await read('template-fragment/structures/accept-invite.tsx');
const platform = await read('template-fragment/structures/platform-admin.tsx');
const adapter = await sharedFile('ProviderAdapters', 'local-sqlite', 'server', 'manus-domain');
const usersRouter = await readFile(path.join(adapter, 'users-router.ts'), 'utf8');
const retentionTs = await readFile(path.join(adapter, 'retention.ts'), 'utf8');
const platformRouter = await readFile(path.join(adapter, 'platform-router.ts'), 'utf8');

const FILES = [
  ['security-self.tsx', security],
  ['accept-invite.tsx', invite],
  ['platform-admin.tsx', platform],
];

// 客户端调用的每一个 `trpc.manusDomain.<name>` —— 查询、变更、失效三种写法都算。
function proceduresIn(source) {
  return new Set([...source.matchAll(/(?:trpc|utils)\.manusDomain\.([A-Za-z0-9_]+)\./gu)].map(match => match[1]));
}

test('本人安全设置调的四个过程,`users-router.ts` 里一个不少地存在', () => {
  const called = proceduresIn(security);
  for (const name of ['securityStatus', 'securityTotpBegin', 'securityTotpConfirm', 'securityTotpDisable']) {
    assert.ok(called.has(name), `security-self.tsx 没调 ${name}`);
    assert.match(usersRouter, new RegExp(`\\n {4}${name}: `, 'u'), `服务端没有 ${name} 这个过程`);
  }
  // 入参形状:确认与停用都只送一个 `code`,服务端两条都是 `z.object({ code: … })`。
  assert.match(security, /confirm\.mutate\(\{ code: entered \}/u);
  assert.match(security, /disable\.mutate\(\{ code: entered \}/u);
  assert.match(usersRouter, /securityTotpConfirm: businessProcedure\.input\(z\.object\(\{ code:/u);
  assert.match(usersRouter, /securityTotpDisable: businessProcedure\.input\(z\.object\(\{ code:/u);
  // `securityTotpBegin` 不收入参 —— 送一个对象过去会被 zod 之前的那一层拒掉。
  assert.match(usersRouter, /securityTotpBegin: businessProcedure\.mutation\(/u);
  assert.match(security, /begin\.mutate\(undefined, \{/u);
});

test('未登录返回 null,判据是 `useActor()` 的 signedIn,不是「查询还没回来」', () => {
  assert.match(security, /import \{ useActor \} from '@\/business';/u);
  assert.match(security, /const \{ signedIn, loading \} = useActor\(\);/u);
  assert.match(security, /if \(loading \|\| !signedIn\) return null;/u);
  // 查询也跟着这个判据走,否则未登录的页面每次都白打一次 401。
  assert.match(security, /useQuery\(undefined, \{ enabled: !loading && signedIn \}\)/u);
});

test('启用是三步:begin 拿密钥与 otpauth 链接 → 6 位码确认 → 恢复码只显示这一次', () => {
  assert.match(security, /data-security-totp-begin/u);
  assert.match(security, /data-security-totp-enrol/u);
  assert.match(security, /data-security-totp-confirm/u);
  assert.match(security, /enrolment\.secret/u, '手工密钥要画出来');
  assert.match(security, /enrolment\.otpauth/u, 'otpauth 链接要画出来');
  // 不画二维码:没有任何 QR 依赖被引进来。
  assert.doesNotMatch(security, /qrcode|QRCode|qr-code/u, '这一页不画二维码,靠密钥与链接');
  // 恢复码来自确认的答复,只在这次答复里存在,所以进的是组件状态不是任何 storage。
  assert.match(security, /setRecovery\(result\.recoveryCodes\)/u);
  assert.match(security, /data-security-recovery-codes/u);
  assert.doesNotMatch(security, /localStorage|sessionStorage/u, '密钥与恢复码不落浏览器存储');
});

test('停用要一枚码,而且写完两条路都失效 securityStatus', () => {
  assert.match(security, /data-security-totp-disable/u);
  assert.match(security, /COPY\.codeOrRecovery/u, '服务端认验证码也认恢复码,文案要说清');
  const refresh = /const refresh = \(\) => utils\.manusDomain\.securityStatus\.invalidate\(\);/u;
  assert.match(security, refresh);
  for (const name of ['confirm', 'disable']) {
    assert.match(security, new RegExp(`const ${name} = trpc\\.manusDomain\\.securityTotp[A-Za-z]+\\.useMutation\\(\\{ onSuccess: \\(\\) => \\{ void refresh\\(\\); \\} \\}\\)`, 'u'),
      `${name} 之后没有重新拉状态,页面还画着旧的开关`);
  }
});

test('接受邀请:令牌从路由段取,先 peek 再画表单', () => {
  assert.match(invite, /import \{ Link, useParams \} from 'wouter';/u);
  assert.match(invite, /const params = useParams<Record<string, string \| undefined>>\(\);/u);
  assert.match(invite, /params\.token/u);
  // 被邮件客户端重写过的链接会把令牌挪到查询串上 —— 两种形状都认。
  assert.match(invite, /new URLSearchParams\(window\.location\.search\)\.get\('token'\)/u);
  const called = proceduresIn(invite);
  for (const name of ['usersInvitePeek', 'usersInviteAccept']) {
    assert.ok(called.has(name), `accept-invite.tsx 没调 ${name}`);
    assert.match(usersRouter, new RegExp(`\\n {4}${name}: `, 'u'), `服务端没有 ${name} 这个过程`);
  }
  // 两条都是公开过程 —— 这一页在登录之前被打开。
  for (const name of ['usersInvitePeek', 'usersInviteAccept']) {
    assert.match(usersRouter, new RegExp(`${name}: publicProcedure`, 'u'), `${name} 必须是 publicProcedure`);
  }
  // 三种收场各有一个标记,浏览器 QA 与人都读得出现在是哪一种。
  for (const state of ['missing', 'invalid', 'valid', 'accepted']) {
    assert.match(invite, new RegExp(`data-accept-invite-state="${state}"`, 'u'), `缺 ${state} 这一支`);
  }
});

test('口令两次一致、至少 8 位,而且这两条在提交之前就判', () => {
  assert.match(invite, /const MIN_PASSWORD = 8;/u);
  assert.match(invite, /if \(password\.length < MIN_PASSWORD\) \{ setProblem\(COPY\.tooShort\); return; \}/u);
  assert.match(invite, /if \(password !== again\) \{ setProblem\(COPY\.mismatch\); return; \}/u);
  // 服务端同一条下限,所以客户端提前拦住的是一次白跑的请求,不是一条它自己发明的规则。
  assert.match(usersRouter, /usersInviteAccept: publicProcedure\.input\(z\.object\(\{ token: [\s\S]*?password: z\.string\(\)\.min\(8\)/u);
  // 成功之后指向登录页,不自动进去。
  assert.match(invite, /data-accept-invite-signin/u);
  assert.match(invite, /<Link href="\/sign-in"/u);
});

test('平台运维:过程名逐条和 `platform-router.ts` 对得上,非管理员什么都不画', () => {
  const called = proceduresIn(platform);
  for (const name of ['platformStatus', 'platformRecentErrors', 'platformRetentionSave', 'platformSweepNow']) {
    assert.ok(called.has(name), `platform-admin.tsx 没调 ${name}`);
    assert.match(platformRouter, new RegExp(`\\n {4}${name}: businessProcedure`, 'u'), `服务端没有 ${name} 这个过程`);
  }
  // 客户端不许发明一个服务端没有的名字 —— 这一条是这批并行工作里最容易犯的错。
  const declared = new Set([...platformRouter.matchAll(/\n {4}(platform[A-Za-z]+): businessProcedure/gu)].map(match => match[1]));
  for (const name of called) {
    if (!name.startsWith('platform')) continue;
    assert.ok(declared.has(name), `platform-admin.tsx 调了服务端没有的 ${name}`);
  }
  // 门是 `admin`,不是 `administrator` —— 服务端对非管理员答 `{ admin: false }` 而不是抛 403。
  assert.match(platformRouter, /if \(!isAdministrator\(actor\)\) return \{ admin: false as const \};/u);
  assert.match(platform, /const administrator = info\?\.admin === true;/u);
  assert.match(platform, /if \(!info \|\| info\.admin !== true\) return null;/u);
  // 错误正文只在管理员那儿拉:一条错误消息里可能带着它试图写的记录内容。
  assert.match(platform, /platformRecentErrors\.useQuery\(\{ limit: MAX_ERRORS \}, \{ enabled: administrator \}\)/u);
  assert.match(platformRouter, /kit\.requireAdministrator\(ctx, 'error log'\)/u);
  // 写完要失效:保存策略与立即清理都会改动摘要里讲的量。
  for (const name of ['platformRetentionSave', 'platformSweepNow']) {
    assert.match(platform, new RegExp(`${name}\\.useMutation\\(\\{ onSuccess: \\(\\) => \\{ void refresh\\(\\); \\} \\}\\)`, 'u'));
  }
  assert.match(platform, /utils\.manusDomain\.platformStatus\.invalidate\(\)/u);
  assert.match(platform, /utils\.manusDomain\.platformRecentErrors\.invalidate\(\)/u);
});

test('健康、存储、保留、错误四块都在,错误列表封在 20 条', () => {
  assert.match(platform, /data-platform-health=/u);
  assert.match(platform, /data-platform-storage=/u);
  assert.match(platform, /data-platform-retention\b/u);
  assert.match(platform, /data-platform-errors=/u);
  assert.match(platform, /const MAX_ERRORS = 20;/u);
  assert.match(platform, /\.slice\(0, MAX_ERRORS\)/u);
  // 保留策略的五个天数,和 `retention.ts` 的 `RetentionPolicy` 一一对上。
  for (const key of ['trashDays', 'auditDays', 'outboxDays', 'errorLogDays', 'orphanFileDays']) {
    assert.match(platform, new RegExp(`key: '${key}'`, 'u'), `保留策略表单少了 ${key}`);
    assert.match(retentionTs, new RegExp(`\\n  ${key}: number;`, 'u'), `服务端的 RetentionPolicy 里没有 ${key}`);
    assert.match(platformRouter, new RegExp(`\\n  ${key}: dayCount`, 'u'), `platformRetentionSave 不收 ${key}`);
  }
  // 0 的意思是「不清理」。服务端就是这么读的,所以表单必须把这句印出来。
  assert.match(retentionTs, /`0` 的那一项跳过/u);
  assert.match(platform, /COPY\.retentionNote/u);
  assert.match(platform, /zh: '每一项填几天。填 0 表示这一项永远不清理/u);
});

test('导出我的数据是一个同源的下载锚点,不是一段拼 blob 的代码', () => {
  // 外壳两处都要给它传形状(轨道占满一行、头部不被压扁),所以它收 className/triggerClassName。
  // 第三个 prop `iconOnly`:轨道底部那一层收成一排图标按钮,这个锚点在那里只画下载箭头。
  assert.match(platform, /export function MyDataExportButton\(\{ className, triggerClassName, iconOnly \}/u);
  assert.match(platform, /cn\(SECONDARY_ACTION, triggerClassName\)/u);
  // 一个锚点的可达名就是它的文字,而只剩图标时那段文字进了 `sr-only` —— 所以 `aria-label`
  // 无条件写在标签上,两种形态同一句话。
  assert.match(platform, /aria-label=\{COPY\.exportMine\}/u);
  assert.match(platform, /iconOnly \? 'sr-only' : undefined/u);
  assert.match(platform, /<a href="\/api\/me\/export\.json" download="my-data\.json" data-my-data-export/u);
  assert.doesNotMatch(platform, /createObjectURL|new Blob\(/u, '服务端已经把那份 JSON 摆在那儿了');
  // 服务端的那一端真的在:路由与它的路径都由 `retention.ts` 注册。
  assert.match(retentionTs, /export function registerPersonalExportRoute/u);
  assert.match(retentionTs, /'\/api\/me\/export\.json'/u);
});

test('三个文件共用的约定:15 个语区、焦点环、没有裸 rounded、没有靠 disabled 变灰的控件', () => {
  const LOCALES = ['zh', 'en', "'zh-TW'", 'ja', 'ko', 'pt', 'es', 'fr', 'de', 'it', 'ru', 'pl', 'ar', 'tr', 'in'];
  for (const [name, source] of FILES) {
    const tables = [...source.matchAll(/pick\(\{(?:[^{}]|\{[^{}]*\})*\}\)/gu)];
    assert.ok(tables.length >= 15, `${name} 的文案表太少: ${tables.length}`);
    for (const [table] of tables) {
      for (const locale of LOCALES) {
        assert.match(table, new RegExp(`(^|[{,\\s])${locale}\\s*:`, 'u'), `${name} 缺 ${locale}: ${table.slice(0, 60)}`);
      }
      // 检查器用 `})` 截断文案表,所以一句话里不能出现它。
      const strings = [...table.matchAll(/'((?:[^'\\]|\\.)*)'/gu)].map(match => match[1]);
      for (const value of strings) {
        assert.ok(!value.includes('})'), `${name} 的文案里出现了 })：${value.slice(0, 40)}`);
      }
    }
    // 每个 `<button>` 都从 design-system 取样式,那些常量自带 44px 地板与焦点环。
    const code = source.replace(/^\s*\/\/.*$/gmu, '').replace(/\{\/\*[\s\S]*?\*\/\}/gu, '');
    const buttons = [...code.matchAll(/<button\b[\s\S]*?>/gu)];
    assert.ok(buttons.length >= 1, `${name} 里一个按钮都没扫到`);
    for (const [element] of buttons) {
      assert.match(element, /\b(?:PRIMARY_ACTION|SECONDARY_ACTION|QUIET_ACTION|QUIET_DESTRUCTIVE|DESTRUCTIVE_ACTION|CARD_ACTION|ICON_ACTION|FOCUS_RING)\b/u,
        `${name} 的一个按钮没有焦点环:\n${element}`);
    }
    assert.doesNotMatch(code, /(?:^|['"`\s])rounded(?![-\w])/u, `${name} 里有裸 rounded`);
    assert.doesNotMatch(code, /\bdisabled=\{/u, `${name} 用 disabled 让控件变灰 —— 该缺席就缺席`);
    assert.doesNotMatch(code, /\bdark:/u, `${name} 手画了暗色`);
  }
});

test('控件缺席而不是变灰:开不了二次验证时那里只有一句说明', () => {
  assert.match(security, /!totp\.enabled && !canEnable && <p [^>]*data-security-enable="unavailable"/u);
  assert.match(security, /!totp\.enabled && canEnable && enrolment === null && \(/u,
    '能开的时候才画那颗按钮');
});
