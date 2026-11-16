// 数据助手的入口:只画给能改数据的人,两个外壳都接上,写操作停在确认卡上。
//
// 服务端那一半在 `new-sKills/tests/adapter-assistant.test.mjs` 里**执行**过(工具表按授权裁、
// 写操作停在提案、确认后走仓储)。这里钉的是客户端与外壳的形状:入口的判据、外壳的接线、
// 浏览器 QA 读的标记,以及「没有 key 时按钮不能是灰的」这条旧账。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sharedFile } from './paths.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = file => readFile(path.join(ROOT, file), 'utf8');
const panel = await read('template-fragment/structures/assistant-panel.tsx');
const shell = await read('scripts/render-app.mjs');
// 按技能自己的解析层取,不按开发检出的相对路径拼:装好的技能里语料在 vendor/ 下。
const adapter = await sharedFile('ProviderAdapters', 'local-sqlite', 'server', 'manus-domain');
const router = await readFile(path.join(adapter, 'router.ts'), 'utf8');

test('入口只画给有写授权的人,判据是 useActor 的授权表,不是角色名', () => {
  assert.match(panel, /const canWrite = !loading && signedIn && hasWriteGrant\(permissions\);/u);
  assert.match(panel, /grant\.canCreate \|\| grant\.canUpdate \|\| grant\.canDelete/u);
  assert.match(panel, /if \(!canWrite \|\| !status\.data\?\.available\) return null;/u,
    '没有写授权、或服务端说不可用时,控件不存在 —— 不是灰掉');
  // 服务端同一条判据:五条过程全过 requireAssistant,状态查询对无写授权的角色答 available:false。
  assert.match(router, /function requireAssistant\(/u);
  assert.match(router, /if \(!assistantAvailable\(actor\)\) throw new TRPCError\(\{ code: 'FORBIDDEN'/u);
  for (const procedure of ['assistantSaveSettings', 'assistantClearSettings', 'assistantTestSettings', 'assistantChat', 'assistantExecute']) {
    const body = router.slice(router.indexOf(`  ${procedure}:`), router.indexOf(`  ${procedure}:`) + 1200);
    assert.match(body, /requireAssistant\(ctx\)/u, `${procedure} 必须过 requireAssistant`);
  }
});

test('两个外壳都接上了:toc 头部在搜索前面,tob 轨道在搜索上面', () => {
  assert.match(shell, /import \{ AssistantLauncher \} from '@\/components\/structures\/assistant-panel';/u);
  assert.match(shell, /<AssistantLauncher \/>\s*\n\s*<RecordSearch/u, 'toc 头部');
  // 「紧挨着搜索」这一条**撤了**,它钉的是位置不是机制。
  //
  // 这条断言的上一版逐字写死了 `className="mb-1 w-full" triggerClassName={cn(RAIL_CONTROL,
  // 'justify-start gap-2')}`,那是轨道底部还摞着六个整行描边盒子那一版的样子;那一版被收成
  // 一排图标之后,断言退到「助手紧挨着搜索」。但相邻本身从来不是任何东西的前提 —— 一排等重
  // 的图标里,助手是唯一一个由**入口 + 齿轮**两件东西组成的控件,两个图标都没有字,于是它在
  // 屏幕上不再读作一件东西,齿轮还和三格外的系统设置撞脸。它因此拿回一整行,不再和搜索相邻。
  //
  // 真正必须为真的是这三件,一件都不能少:它在轨道那一块里(不是右下角的固定浮层,也不是被
  // 挪去了页头)、它拿轨道自己的调色板(`RAIL_*`)而不是页面的、以及它和它的齿轮同属一个
  // 控件(那是 `assistant-panel.tsx` 自己的事,在下面另一条里钉)。
  // 轨道那一块的边界:第一处 `RAIL_ICON_CONTROL` 往前一段,到**它后面**那个角色切换器为止。
  // `indexOf('<RoleSwitcher')` 不行 —— 第一个角色切换器在 toc 的页头上,位置在轨道之前,
  // 那样切出来的是一段空串,而空串让下面每一条 `match` 都失败得像是控件不见了。
  const railIcons = shell.indexOf('RAIL_ICON_CONTROL');
  const railBlock = shell.slice(railIcons - 4000, shell.indexOf('<RoleSwitcher', railIcons));
  assert.ok(railBlock.length > 1000, '轨道那一块要真的切出来了,否则下面每一条都是假失败');
  assert.match(railBlock, /<AssistantLauncher [^>]*triggerClassName=\{cn\(RAIL_[A-Z_]+/u,
    'tob 轨道:助手在轨道那一块里,拿的是轨道的调色板');
  // 独占一行:`w-full` 是「这一格是一行」,而这一行外面没有把它裹进图标那一排的 flex 容器。
  assert.match(railBlock, /<AssistantLauncher className="mb-1 w-full"/u, '助手独占一行');
  assert.doesNotMatch(
    railBlock,
    /<AssistantLauncher [^>]*iconOnly/u,
    '独占一行的入口要带名字 —— iconOnly 会把它变回一个没有字的图标',
  );
  // 不是右下角的固定浮层 —— 两个浮层共用一个锚点的旧账。
  assert.doesNotMatch(panel, /fixed bottom-/u);
});

test('浏览器 QA 读的标记齐全,没有 key 时发送按钮不是灰的', () => {
  assert.match(panel, /data-business-utility="true"/u, '少了它 QA 会把入口当成按了没反应的业务动作');
  assert.match(panel, /data-assistant-open="true"/u);
  assert.match(panel, /data-assistant-proposal="true"/u);
  assert.match(panel, /data-assistant-apply="true"/u);
  assert.match(panel, /data-assistant-decline="true"/u);
  assert.match(panel, /min-h-11/u, '触控地板');
  assert.doesNotMatch(panel, /disabled=\{/u, 'disabled 控件会让 Playwright 等到超时;该缺席就缺席,该忽略就忽略');
  // 没配 key:服务端答 PRECONDITION_FAILED + ASSISTANT_NOT_CONFIGURED,客户端切到设置页。
  assert.match(router, /code: 'PRECONDITION_FAILED', message: 'ASSISTANT_NOT_CONFIGURED'/u);
  assert.match(panel, /if \(text === 'ASSISTANT_NOT_CONFIGURED'\) \{ setError\(COPY\.notConfigured\); onNeedSettings\(\); return; \}/u);
});

test('写操作两阶段:确认卡 → assistantExecute → 失效领域查询 → 把结果交回模型', () => {
  assert.match(panel, /const executed = await execute\.mutateAsync\(\{/u);
  assert.match(panel, /await invalidate\(\);/u, '写完必须失效领域查询,否则列表还是旧的');
  assert.match(panel, /await continueWith\(\[\.\.\.base, proposalResult\(current, outcome\)\]\);/u);
  // 删除用破坏性样式,其余用主操作样式。
  assert.match(panel, /proposal\.tool === 'delete_record' \? DESTRUCTIVE_ACTION : PRIMARY_ACTION/u);
});

test('key 只往服务端走,读回来只有末四位', async () => {
  assert.match(panel, /type="password"/u);
  assert.match(panel, /profile\.keyHint/u);
  // 多套配置:列表 + 使用中 + 对话行的切换下拉。
  assert.match(panel, /data-assistant-profiles="true"/u);
  assert.match(panel, /data-assistant-profile-switch="true"/u);
  assert.match(panel, /data-assistant-use-profile=\{profile\.id\}/u);
  // 浏览器里可以存的只有「以后这类改动直接执行」的名单;密钥字段永远不进任何 storage。
  assert.doesNotMatch(panel, /(?:localStorage|sessionStorage)[^\n]*apiKey|apiKey[^\n]*(?:localStorage|sessionStorage)/u, 'key 不落浏览器');
  assert.match(panel, /localStorage\.setItem\(AUTO_KEY\(role\)/u);
  // 服务端的读回接口没有明文的形状。
  const settings = await readFile(path.join(adapter, 'assistant-settings.ts'), 'utf8');
  assert.match(settings, /export type StoredAssistantSettings = Omit<AssistantSettings, 'apiKey'>/u);
  assert.match(settings, /createCipheriv\('aes-256-gcm'/u);
});

test('每一句界面文案都有 zh 与 en 两门,和其它结构件同一张表', () => {
  const tables = [...panel.matchAll(/pick\(\{([\s\S]*?)\}\)/gu)];
  assert.ok(tables.length >= 20, `文案表太少: ${tables.length}`);
  for (const [, body] of tables) {
    for (const locale of ['zh', 'en', "'zh-TW'", 'ja', 'ko', 'ar', 'tr', 'de', 'fr', 'es', 'pt', 'it', 'ru', 'pl', 'in']) {
      assert.match(body, new RegExp(`(^|[{,\\s])${locale.replace(/'/gu, "'")}\\s*:`, 'u'), `缺 ${locale}: ${body.slice(0, 60)}`);
    }
  }
});

test('发出去立刻看见、切页签不丢、回复按 Markdown 渲染 —— 真实用户报的三条', () => {
  // 1) 人刚说的那句先画出来,再等模型:setChat 在 mutateAsync 之前。
  const cont = panel.slice(panel.indexOf('async function continueWith'), panel.indexOf('function send()'));
  assert.ok(cont.indexOf('setChat(previous => ({ ...previous, messages: transcript') < cont.indexOf('await chatMutation.mutateAsync'),
    '用户消息必须在请求发出之前就进对话记录');
  // 2) 对话状态在弹窗之上(关掉再开、去一趟设置回来都在);刷新也在(sessionStorage)。
  assert.match(panel, /const \[chat, setChat\] = useState<ChatState>\(\(\) => loadTranscript\(role\)\);/u);
  assert.match(panel, /sessionStorage\.setItem\(TRANSCRIPT_KEY\(role\)/u);
  // 设置不是对话里的页签:助手按钮旁边一颗齿轮开另一扇门。用户原话「这两个 tab 完全没必要」。
  assert.doesNotMatch(panel, /data-assistant-tab=/u, '不要页签');
  assert.match(panel, /data-assistant-settings-open="true"/u, '齿轮入口');
  assert.match(panel, /aria-label=\{COPY\.settings\}/u, '只有图标的按钮要有名字');
  assert.match(panel, /onSaved=\{changed => \{[\s\S]*?setView\('chat'\);/u, '保存完直接回到对话');
  // 3) 回复走 Streamdown(表格、列表、```mermaid),模板自己就带它;CSS 要点名它的样式来源。
  assert.match(panel, /import \{ Streamdown \} from 'streamdown';/u);
  assert.match(panel, /<Streamdown>\{message\.content\}<\/Streamdown>/u);
});

test('模板的 index.css 点名了 Streamdown 的样式来源,否则表格与代码块全是裸的', async () => {
  const { templateFile } = await import('./paths.mjs');
  const css = await readFile(await templateFile('client', 'src', 'index.css'), 'utf8');
  assert.match(css, /@source "\.\.\/\.\.\/node_modules\/streamdown\/dist\/index\.js";/u);
});

test('每条消息可复制,用户消息可编辑重发,任一条可删除;换模型自动开新对话', () => {
  assert.match(panel, /data-assistant-copy="true"/u);
  assert.match(panel, /data-assistant-edit="true"/u);
  assert.match(panel, /data-assistant-remove="true"/u);
  // 编辑重发 = 内容回输入框 + 记录截到这句之前。
  assert.match(panel, /setDraft\(message\.content\);\s*\n\s*setChat\(previous => \(\{ \.\.\.previous, messages: previous\.messages\.slice\(0, index\)/u);
  // 换了提供方/地址/模型就清对话:上一个模型说过「我查不到 X」会被下一个模型当真。
  assert.match(panel, /if \(changed\) setChat\(\(\) => EMPTY_CHAT\);/u);
  // 服务端提示词也说了:以工具表为准,不信上文。
});

test('弹窗按标题栏可拖动:位置走外边距偏移,不碰 Radix 的 translate,按钮上按下不算拖', () => {
  assert.match(panel, /data-assistant-drag-handle="true"/u);
  assert.match(panel, /style=\{\{ marginLeft: offset\.x, marginTop: offset\.y \}\}/u);
  assert.match(panel, /closest\('button, a, input, select, textarea'\)\) return;/u, '关闭按钮、输入框上按下不该开始拖');
  assert.match(panel, /setPointerCapture\(event\.pointerId\)/u, '指针离开标题栏也要跟着走');
  assert.match(panel, /touch-none/u, '触屏上拖动不能变成页面滚动');
});

test('「以后这类改动直接执行」:按动词×实体记,删除永远要问,设置里能撤销;空状态是示例问题不是重复的介绍', () => {
  assert.match(panel, /data-assistant-remember="true"/u);
  assert.match(panel, /proposed\.tool !== 'delete_record' && proposed\.tool !== 'import_table' && auto\.includes\(kindKey\(proposed\)\)/u, '删除与整表导入不进自动执行');
  assert.match(panel, /data-assistant-revoke=\{kind\}/u);
  assert.match(panel, /data-assistant-revoke-all="true"/u);
  assert.match(panel, /data-assistant-suggestions="true"/u);
  // 弹窗描述已经说了那句介绍,空状态不再重复一遍。
  const emptyState = panel.slice(panel.indexOf('messages.length === 0 && !busy'), panel.indexOf('messages.length === 0 && !busy') + 900);
  assert.doesNotMatch(emptyState, /COPY\.intro/u, '空状态里不该再印一遍 intro');
});

test('附件:图片与表格进对话;整张表留在浏览器,导入按映射走 writeBatch;图片以可存的 data URL 进字段', () => {
  assert.match(panel, /data-assistant-attach="true"/u);
  assert.match(panel, /accept="image\/png,image\/jpeg,image\/webp,image\/gif,[^"]*\.csv,\.tsv,\.txt,\.xlsx,\.xls[^"]*"/u);
  assert.doesNotMatch(panel, /image\/\*/u, '`/*` 会被 fragment 格式测试当成注释起点');
  // 表格的行只留在浏览器,发给模型的是样本;导入在客户端分批 256 行走 writeBatch。
  assert.match(panel, /sampleRows: parsed\.rows\.slice\(0, 5\)/u);
  assert.match(panel, /start \+= 256/u);
  assert.match(panel, /writeBatch\.write\(chunk\.map/u);
  // 图片进字段要带文件名和 SHA-256:走模板同一套 withFileName / withFileDigest。
  assert.match(panel, /withFileDigest\(named, digest\)/u);
  assert.match(panel, /const PLACEHOLDER = /u);
  // 图片的 data URL 不进 sessionStorage。
  assert.match(panel, /attachments\.filter\(item => item\.kind !== 'image' && item\.kind !== 'file'\)/u, '图片和 PDF 的字节都不进 sessionStorage');
  // 整表导入不进「以后直接执行」名单。
  assert.match(panel, /current\.tool !== 'import_table'\) grantAuto/u);
});

test('MCP:管理员配置外部服务器,写工具停在提案卡,只读工具当场执行,名单外的角色拿不到', async () => {
  assert.match(panel, /data-assistant-mcp-add="true"/u);
  assert.match(panel, /data-assistant-mcp-call="true"/u);
  assert.match(panel, /if \(!mcp\.admin\) \{/u, '非管理员没有配置区');
  const assistantTs = await readFile(path.join(adapter, 'assistant.ts'), 'utf8');
  assert.match(assistantTs, /route\.tool\.annotations\?\.readOnlyHint === true/u, '只有服务器标了只读的工具才免确认');
  const servers = await readFile(path.join(adapter, 'mcp-servers.ts'), 'utf8');
  assert.match(servers, /encryptSecret\(JSON\.stringify\(headers\)\)/u, '请求头加密存');
  assert.doesNotMatch(servers, /child_process|spawn\(/u, '不做 stdio');
  assert.match(router, /Only an administrator may configure \$\{what\}/u);
  assert.match(router, /function requireAssistantAdministrator\(ctx: [^)]*, what = 'MCP servers'\)/u);
});

test('Composio:管理员一把 key 接入,会话按人建,搜工具/连账号免确认,执行停在提案卡', async () => {
  assert.match(panel, /data-assistant-mcp-composio="true"/u, '设置面板有「接入 Composio」入口');
  assert.match(panel, /data-assistant-mcp-form=\{form\.kind\}/u);
  assert.match(panel, /id="assistant-mcp-key" type="password"/u, 'key 是密码框');
  assert.match(panel, /id="assistant-mcp-scope"/u, '可选每人各自 / 全产品共用');
  assert.doesNotMatch(panel, /apiKey: form\.apiKey\b(?!\.trim)/u, '空 key 不送(编辑时沿用已存的)');
  const composio = await readFile(path.join(adapter, 'mcp-composio.ts'), 'utf8');
  assert.match(composio, /\/api\/v3\.1\/tool_router\/session/u, '走 Composio 的会话 REST');
  assert.match(composio, /manage_connections: \{ enable: true \}/u, '让模型自己发起账号连接');
  assert.match(composio, /COMPOSIO_MULTI_EXECUTE_TOOL/u);
  assert.doesNotMatch(composio, /COMPOSIO_READ_ONLY_TOOLS = new Set\(\[[^\]]*COMPOSIO_MULTI_EXECUTE_TOOL/u, '执行工具不在免确认名单里');
  const servers = await readFile(path.join(adapter, 'mcp-servers.ts'), 'utf8');
  assert.match(servers, /ADD COLUMN kind TEXT NOT NULL DEFAULT 'http'/u, '老库补列');
  assert.match(servers, /throw new Error\('Composio needs an API key'\)/u);
  const assistantTs = await readFile(path.join(adapter, 'assistant.ts'), 'utf8');
  assert.match(assistantTs, /looksLikeLostSession\(error\)/u, '会话丢了重建一次');
  assert.match(assistantTs, /COMPOSIO_SEARCH_TOOLS with the task/u, '系统提示写了 Composio 的三步用法');
});

test('Excel:没装 SheetJS 时退到自带的最小读取器,不再只回一句「另存为 CSV」', () => {
  assert.match(panel, /import \{ parseXlsxLite \} from '\.\/xlsx-lite';/u);
  assert.match(panel, /try \{ table = await parseXlsxLite\(bytes\); \}/u);
});

test('文档附件:Word/PowerPoint 在浏览器里抽文字、PDF 整个交给模型;多张工作表是灰字说明不是红字错误;弹窗头部不被压扁', async () => {
  assert.match(panel, /import \{ extractDocxText, extractPptxText \} from '\.\/office-lite';/u);
  assert.match(panel, /extension === 'pdf' \|\| file\.type === 'application\/pdf'/u);
  assert.match(panel, /kind: 'file', id, name: file\.name, mime: 'application\/pdf'/u);
  assert.match(panel, /\.pdf,\.docx,\.pptx,\.md,\.json"/u, '选择器接受这些扩展名');
  assert.match(panel, /notes\.push\(\.\.\.sheetNote\(file\.name, table\.sheets \?\? \[\]\)\)/u, '多表说明进 notes 不进 problems');
  assert.match(panel, /data-assistant-notice="true" className="px-1 text-xs text-muted-foreground"/u, '说明是灰字');
  assert.match(panel, /className="shrink-0 cursor-move touch-none select-none"/u, '头部 shrink-0,长对话不会把标题压到日志上');
  const office = await read('template-fragment/structures/office-lite.ts');
  assert.match(office, /word\/document\.xml/u);
  assert.match(office, /ppt\\\/slides\\\/slide/u);
  const provider = await readFile(path.join(adapter, 'assistant-provider.ts'), 'utf8');
  assert.match(provider, /type: 'file', file: \{ filename: file\.name, file_data: file\.dataUrl \}/u, 'OpenAI 的 PDF 块');
  assert.match(provider, /type: 'document', source: \{ type: 'base64', media_type: 'application\/pdf'/u, 'Anthropic 的 PDF 块');
  assert.match(router, /kind: z\.literal\('file'\)[^\n]*application\\\/pdf/u);
});

test('技能:管理员写规程,模型先 load_skill 再照做;技能只说明不授权', async () => {
  assert.match(panel, /data-assistant-skill-add="true"/u);
  assert.match(panel, /data-assistant-skill-form="true"/u);
  assert.match(panel, /if \(!skills\.admin\) \{/u, '非管理员只看名单');
  const skillsTs = await readFile(path.join(adapter, 'assistant-skills.ts'), 'utf8');
  assert.match(skillsTs, /CREATE TABLE IF NOT EXISTS manus_assistant_skills/u);
  assert.match(skillsTs, /already exists/u, '名字唯一');
  const assistantTs = await readFile(path.join(adapter, 'assistant.ts'), 'utf8');
  assert.match(assistantTs, /'get_record', 'load_skill'\] as const/u, 'load_skill 是读工具,免确认');
  assert.match(assistantTs, /they describe how, they do not grant anything the tools refuse/u);
  assert.match(router, /Only an administrator may configure \$\{what\}/u);
  assert.match(router, /requireAssistantAdministrator\(ctx, 'assistant skills'\)/u);
});

test('模型是下拉不是输入框,但清单不是白名单 —— 不认识的名字一开始就落在输入框里', async () => {
  assert.match(panel, /data-assistant-model-choice="true"/u, '已知模型画成下拉');
  assert.match(panel, /<option value=\{CUSTOM_MODEL\}>\{COPY\.modelCustom\}<\/option>/u, '最后一档是自定义');
  // 清单为空的档(代理)直接给输入框;人选了自定义也给输入框。
  assert.match(panel, /knownModels\.length === 0 \|\| customModel \?/u);
  // 存着的名字不在清单里时一开始就是输入框 —— 下拉找不到当前值会显示成第一项,那等于替人改配置。
  assert.match(panel, /!knownModels\.includes\(form\.model\)/u);
  assert.match(panel, /setCustomModel\(false\);[\s\S]{0,200}provider: preset\.id/u, '换提供方回到那一档的下拉');
  const provider = await readFile(path.join(adapter, 'assistant-provider.ts'), 'utf8');
  assert.match(provider, /models: readonly string\[\];/u);
  assert.match(provider, /models: \['claude-sonnet-5'/u);
  assert.match(provider, /model: '', models: \[\], customBaseUrl: true/u, '代理档没有清单');
  // 服务端不校验模型名:清单会过期,拦住人要填的名字就是把便利变成障碍。
  assert.doesNotMatch(router, /models\.includes\(input\.model\)/u);
});
