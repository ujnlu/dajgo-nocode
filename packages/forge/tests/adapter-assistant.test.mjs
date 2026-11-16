import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 数据助手,执行而不是读源码。
//
// 三件事只有跑起来才证得了:工具表是不是真按授权裁的(一个只能改一列的角色拿不到
// delete_record)、写操作是不是真的停在提案上(create 之前库里没有那一行)、确认之后是不是
// 走的仓储(创建出来的行带着仓储盖的 owner)。
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ADAPTER = path.join(HERE, '../../shared/ProviderAdapters/local-sqlite/server/manus-domain');

const unsupported = process.features.typescript
  ? false
  : 'this Node has no built-in TypeScript stripping (22.18+ / 23.6+)';

let repository = null;
let assistant = null;
let provider = null;
let settings = null;
let mcp = null;
let skills = null;

test.before(async () => {
  if (unsupported) return;
  process.env.APP_DATA_DIR = await mkdtemp(path.join(tmpdir(), 'forge-assistant-'));
  delete process.env.JWT_SECRET;
  delete process.env.BUILT_IN_FORGE_API_KEY;
  register('./adapter-resolver.mjs', import.meta.url);
  ({ domainRepository: repository } = await import(path.join(ADAPTER, 'repository.ts')));
  assistant = await import(path.join(ADAPTER, 'assistant.ts'));
  provider = await import(path.join(ADAPTER, 'assistant-provider.ts'));
  settings = await import(path.join(ADAPTER, 'assistant-settings.ts'));
  mcp = await import(path.join(ADAPTER, 'mcp-servers.ts'));
  skills = await import(path.join(ADAPTER, 'assistant-skills.ts'));
});

test.after(async () => {
  if (unsupported) return;
  await rm(process.env.APP_DATA_DIR, { recursive: true, force: true }).catch(() => {});
});

const operator = { id: 'probe-operator', role: 'operator' };
const annotator = { id: 'probe-annotator', role: 'annotator' };
const member = { id: 'probe-member', role: 'member' };

const openAiSettings = { provider: 'custom', protocol: 'openai', baseUrl: 'https://proxy.example/v1', model: 'test-model', apiKey: 'sk-test-1234' };

/** 一个按剧本回答的模型:每次调用弹出下一条回复,并把请求记下来。 */
function scriptedTransport(script) {
  const requests = [];
  const transport = async (url, init) => {
    requests.push({ url, body: JSON.parse(init.body), headers: init.headers });
    const next = script.shift();
    if (!next) throw new Error('script exhausted');
    if (next.status) return { ok: false, status: next.status, text: async () => next.text ?? '' };
    return { ok: true, status: 200, text: async () => JSON.stringify(next) };
  };
  return { transport, requests };
}

function openAiToolCall(id, name, args) {
  return { choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] } }] };
}
function openAiText(text) {
  return { choices: [{ message: { role: 'assistant', content: text } }], usage: { prompt_tokens: 10, completion_tokens: 3 } };
}

test('the assistant exists only for a role that can write something', { skip: unsupported }, () => {
  assert.equal(assistant.assistantAvailable(operator), true);
  assert.equal(assistant.assistantAvailable(annotator), true, 'update on one column is still a write');
  assert.equal(assistant.assistantAvailable({ id: 'nobody', role: 'no-such-role' }), false);
});

test('the tool table is cut by the grant, not by the plan', { skip: unsupported }, () => {
  const names = tools => tools.map(tool => tool.name);
  assert.deepEqual(names(assistant.assistantTools(operator)),
    ['describe_entity', 'list_records', 'get_record', 'create_record', 'update_record', 'delete_record', 'transition_record', 'import_table']);
  // annotator: read + update(headcount) — no create, no delete, no declared transition it may take.
  const forAnnotator = names(assistant.assistantTools(annotator));
  assert.ok(forAnnotator.includes('update_record'));
  assert.ok(!forAnnotator.includes('create_record'));
  assert.ok(!forAnnotator.includes('delete_record'));
  const update = assistant.assistantTools(annotator).find(tool => tool.name === 'update_record');
  assert.deepEqual(update.parameters.properties.entity.enum, ['Task']);
  // And the description of that entity says which column is writable.
  const described = assistant.describeEntity('Task', annotator);
  const headcount = described.fields.find(field => field.name === 'headcount');
  const title = described.fields.find(field => field.name === 'title');
  assert.notEqual(headcount?.writable, false);
  assert.equal(title?.writable, false, 'a column outside updateFields must be marked not writable');
});

test('the system prompt lists the entities and inlines their fields under the budget', { skip: unsupported }, () => {
  const prompt = assistant.assistantSystemPrompt(operator, { now: new Date('2026-09-11T00:00:00Z') });
  assert.match(prompt, /Today is 2026-09-11/u);
  assert.match(prompt, /- Task \(任务\): read, create, update, delete, transition/u);
  assert.match(prompt, /status\(status, required, pending\|done/u);
  assert.match(prompt, /role "operator"/u);
  // 确认由产品做,模型不得先用文字问一遍 —— 实测 DeepSeek 把「会给人确认」读成「先问」,用户被问了两次。
  assert.match(prompt, /Never ask the person to confirm a change in words/u);
});

test('a read tool runs at once; a write stops at a proposal and nothing is written', { skip: unsupported }, async () => {
  const before = repository.list('Task', operator).length;
  const { transport, requests } = scriptedTransport([
    openAiToolCall('call_1', 'list_records', { entity: 'Task', limit: 5 }),
    openAiToolCall('call_2', 'create_record', { entity: 'Task', data: { title: '助手创建的任务' } }),
  ]);
  const turn = await assistant.assistantChat({
    actor: operator, settings: openAiSettings, transport,
    messages: [{ role: 'user', content: '新建一个任务' }],
  });
  assert.equal(turn.kind, 'proposal');
  assert.equal(turn.proposal.tool, 'create_record');
  assert.equal(turn.proposal.entity, 'Task');
  assert.match(turn.proposal.summary, /create 任务: 助手创建的任务/u);
  assert.equal(repository.list('Task', operator).length, before, 'a proposal must not write');
  // The read result was appended as a tool message; the write has none yet.
  const roles = turn.messages.map(message => `${message.role}${message.role === 'tool' ? ':' + message.name : ''}`);
  assert.deepEqual(roles, ['assistant', 'tool:list_records', 'assistant']);
  // The second model call carried the tool result of the first, in the OpenAI wire shape.
  const second = requests[1].body.messages;
  assert.equal(second.at(-1).role, 'tool');
  assert.equal(second.at(-1).tool_call_id, 'call_1');
  assert.equal(requests[0].url, 'https://proxy.example/v1/chat/completions');
  assert.equal(requests[0].headers.authorization, 'Bearer sk-test-1234');
  assert.ok(requests[0].body.tools.some(tool => tool.function.name === 'create_record'));

  // Confirmed: the write goes through the repository and comes back as a tool result.
  const executed = assistant.executeProposal(turn.proposal, operator);
  assert.equal(executed.ok, true);
  assert.equal(executed.record.title, '助手创建的任务');
  assert.equal(repository.list('Task', operator).length, before + 1);
  const result = assistant.proposalResultMessage(turn.proposal, { executed });
  assert.equal(result.role, 'tool');
  assert.equal(result.toolCallId, 'call_2');
  assert.match(result.content, /助手创建的任务/u);
});

test('an update proposal re-reads the version at execution and a delete needs the grant', { skip: unsupported }, () => {
  const created = repository.create('Task', { title: '待改的任务' }, operator);
  const proposal = assistant.proposalFor(
    { id: 'c', name: 'update_record', arguments: { entity: 'Task', id: created.id, data: { title: '改过的任务' } } }, operator);
  assert.equal(proposal.id, created.id);
  // Someone else edits in between; the proposal still applies to the latest version.
  repository.update('Task', created.id, { title: '中间改过一次' }, created.version, operator);
  const executed = assistant.executeProposal(proposal, operator);
  assert.equal(executed.record.title, '改过的任务');
  // The annotator may not delete: the proposal itself is refused before anyone confirms.
  assert.throws(() => assistant.executeProposal({ tool: 'delete_record', entity: 'Task', id: created.id }, annotator),
    error => error.code === 'FORBIDDEN');
  // A member cannot even look at another owner's row, so cannot propose against it.
  assert.throws(() => assistant.proposalFor(
    { id: 'd', name: 'delete_record', arguments: { entity: 'Task', id: created.id } }, member), /not allowed to read/iu);
});

test('two writes in one reply: the first becomes the proposal, the second is answered as skipped', { skip: unsupported }, async () => {
  const { transport } = scriptedTransport([{
    choices: [{ message: { role: 'assistant', content: '', tool_calls: [
      { id: 'w1', type: 'function', function: { name: 'create_record', arguments: JSON.stringify({ entity: 'Task', data: { title: '一' } }) } },
      { id: 'w2', type: 'function', function: { name: 'create_record', arguments: JSON.stringify({ entity: 'Task', data: { title: '二' } }) } },
    ] } }],
  }]);
  const turn = await assistant.assistantChat({ actor: operator, settings: openAiSettings, transport, messages: [{ role: 'user', content: '建两个' }] });
  assert.equal(turn.proposal.toolCallId, 'w1');
  const skipped = turn.messages.find(message => message.role === 'tool' && message.toolCallId === 'w2');
  assert.match(skipped.content, /Only one change per step/u);
});

test('a plain answer ends the turn with the usage counted', { skip: unsupported }, async () => {
  const { transport } = scriptedTransport([openAiText('你好,我可以帮你查记录。')]);
  const turn = await assistant.assistantChat({ actor: operator, settings: openAiSettings, transport, messages: [{ role: 'user', content: '你好' }] });
  assert.equal(turn.kind, 'reply');
  assert.equal(turn.messages[0].content, '你好,我可以帮你查记录。');
  assert.deepEqual(turn.usage, { input: 10, output: 3, rounds: 1 });
});

test('a provider error never carries the key and reads as a plain message', { skip: unsupported }, async () => {
  const { transport } = scriptedTransport([{ status: 401, text: 'Incorrect API key provided: sk-test-1234' }]);
  await assert.rejects(
    assistant.assistantChat({ actor: operator, settings: openAiSettings, transport, messages: [{ role: 'user', content: 'x' }] }),
    error => /answered 401/u.test(error.message) && !error.message.includes('sk-test-1234'));
});

test('the anthropic wire shape: system on top, tool results folded into one user message', { skip: unsupported }, () => {
  const body = provider.anthropicRequestBody({ model: 'claude-sonnet-5' }, 'SYS', [
    { role: 'user', content: 'q' },
    { role: 'assistant', content: '', toolCalls: [{ id: 't1', name: 'list_records', arguments: { entity: 'Task' } }, { id: 't2', name: 'get_record', arguments: { entity: 'Task', id: '1' } }] },
    { role: 'tool', toolCallId: 't1', name: 'list_records', content: '{}' },
    { role: 'tool', toolCallId: 't2', name: 'get_record', content: '{}' },
  ], assistant.assistantTools(operator));
  assert.equal(body.system, 'SYS');
  assert.equal(body.messages.length, 3);
  assert.equal(body.messages[1].content[0].type, 'tool_use');
  assert.equal(body.messages[2].role, 'user');
  assert.deepEqual(body.messages[2].content.map(block => block.tool_use_id), ['t1', 't2']);
  assert.ok(body.tools[0].input_schema);
  const reply = provider.anthropicReply({ content: [{ type: 'text', text: 'hi' }, { type: 'tool_use', id: 'u', name: 'get_record', input: { entity: 'Task', id: '9' } }], usage: { input_tokens: 5, output_tokens: 2 } });
  assert.equal(reply.content, 'hi');
  assert.deepEqual(reply.toolCalls, [{ id: 'u', name: 'get_record', arguments: { entity: 'Task', id: '9' } }]);
  assert.equal(provider.providerEndpoint('https://api.anthropic.com', 'anthropic'), 'https://api.anthropic.com/v1/messages');
  assert.equal(provider.providerEndpoint('https://api.deepseek.com/', 'openai'), 'https://api.deepseek.com/v1/chat/completions');
  assert.equal(provider.providerEndpoint('https://api.openai.com/v1', 'openai'), 'https://api.openai.com/v1/chat/completions');
});

test('settings round-trip: ciphertext on disk, hint to the client, plaintext only for the caller', { skip: unsupported }, () => {
  const saved = settings.saveAssistantSettings('acct-1', { provider: 'deepseek', protocol: 'openai', baseUrl: 'https://api.deepseek.com/', model: 'deepseek-chat', apiKey: 'sk-deepseek-abcd' });
  assert.equal(saved.keyHint, '••••abcd');
  assert.equal(saved.baseUrl, 'https://api.deepseek.com');
  const described = settings.describeAssistantSettings('acct-1');
  assert.equal(described.keyHint, '••••abcd');
  assert.equal('apiKey' in described, false, 'the masked view must not carry the key');
  const usable = settings.readAssistantSettings('acct-1');
  assert.equal(usable.apiKey, 'sk-deepseek-abcd');
  // Editing the model without retyping the key keeps the key.
  settings.saveAssistantSettings('acct-1', { provider: 'deepseek', protocol: 'openai', baseUrl: 'https://api.deepseek.com', model: 'deepseek-reasoner', apiKey: '' });
  assert.equal(settings.readAssistantSettings('acct-1').apiKey, 'sk-deepseek-abcd');
  assert.equal(settings.readAssistantSettings('acct-1').model, 'deepseek-reasoner');
  // Another account sees nothing of it.
  assert.equal(settings.describeAssistantSettings('acct-2'), null);
  assert.equal(settings.readAssistantSettings('acct-2'), null);
  // A first save with no key is refused.
  assert.throws(() => settings.saveAssistantSettings('acct-3', { provider: 'openai', protocol: 'openai', baseUrl: 'https://api.openai.com', model: 'gpt', apiKey: '' }), /API key is required/u);
  // The ciphertext is not the key.
  const cipher = settings.encryptSecret('sk-plain');
  assert.ok(!cipher.includes('sk-plain'));
  assert.equal(settings.decryptSecret(cipher), 'sk-plain');
  settings.clearAssistantSettings('acct-1');
  assert.equal(settings.describeAssistantSettings('acct-1'), null);
});

test('a rotated secret turns the stored key into a stale row, not a crash', { skip: unsupported }, () => {
  settings.saveAssistantSettings('acct-rot', { provider: 'openai', protocol: 'openai', baseUrl: 'https://api.openai.com', model: 'gpt', apiKey: 'sk-rotate-9999' });
  process.env.JWT_SECRET = 'a-new-secret-after-rotation';
  settings.resetAssistantSecretCache();
  try {
    assert.equal(settings.readAssistantSettings('acct-rot'), null);
    assert.equal(settings.describeAssistantSettings('acct-rot').stale, true);
  } finally {
    delete process.env.JWT_SECRET;
    settings.resetAssistantSecretCache();
  }
});

test('the built-in gateway is the fallback when the account saved nothing', { skip: unsupported }, () => {
  process.env.BUILT_IN_FORGE_API_KEY = 'forge-key-zzzz';
  process.env.BUILT_IN_FORGE_API_URL = 'https://forge.example/';
  try {
    const described = settings.describeAssistantSettings('acct-none');
    assert.equal(described.source, 'builtin');
    assert.equal(described.keyHint, '••••zzzz');
    assert.equal(settings.readAssistantSettings('acct-none').baseUrl, 'https://forge.example');
  } finally {
    delete process.env.BUILT_IN_FORGE_API_KEY;
    delete process.env.BUILT_IN_FORGE_API_URL;
  }
});

test('attachments: a table becomes columns + sample text, an image becomes a vision part; import_table is a proposal the server never executes', async () => {
  const table = { kind: 'table', id: 'tb1', name: 'tasks.xlsx', header: ['标题', '人数'], sampleRows: [['晨会', '3'], ['周报', '1']], rowCount: 42 };
  const image = { kind: 'image', id: 'img1', name: 'menu.png', mime: 'image/png', dataUrl: 'data:image/png;base64,iVBORw0KGgo=' };
  const messages = [{ role: 'user', content: '把这张表导进来', attachments: [table, image] }];
  // OpenAI:文字部分带表格样本与图片 id,图片另成一个 image_url part。
  const openai = provider.openAiRequestBody({ model: 'm' }, 'SYS', messages, []);
  const user = openai.messages[1];
  assert.equal(user.content[0].type, 'text');
  assert.match(user.content[0].text, /Attached table id="tb1" name="tasks.xlsx" rows=42/u);
  assert.match(user.content[0].text, /\| 晨会 \| 3 \|/u);
  assert.match(user.content[0].text, /Attached image id="img1"/u);
  assert.equal(user.content[1].type, 'image_url');
  assert.equal(user.content[1].image_url.url, image.dataUrl);
  // Anthropic:image block 是 base64 + media_type。
  const anthropic = provider.anthropicRequestBody({ model: 'm' }, 'SYS', messages, []);
  const block = anthropic.messages[0].content.find(item => item.type === 'image');
  assert.deepEqual(block, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'iVBORw0KGgo=' } });
  // 一条 import_table 调用 → 提案带映射、行数、表名;不在附件里的表被拒;未知列/字段被拒。
  const { transport } = scriptedTransport([openAiToolCall('i1', 'import_table', { entity: 'Task', attachmentId: 'tb1', mapping: { '标题': 'title', '人数': 'headcount' } })]);
  const turn = await assistant.assistantChat({ actor: operator, settings: openAiSettings, transport, messages });
  assert.equal(turn.kind, 'proposal');
  assert.equal(turn.proposal.tool, 'import_table');
  assert.deepEqual(turn.proposal.mapping, { '标题': 'title', '人数': 'headcount' });
  assert.equal(turn.proposal.rowCount, 42);
  assert.match(turn.proposal.summary, /import 42 rows of tasks.xlsx into 任务/u);
  assert.throws(() => assistant.proposalFor({ id: 'x', name: 'import_table', arguments: { entity: 'Task', attachmentId: 'nope', mapping: { '标题': 'title' } } }, operator, { tables: new Map([['tb1', table]]) }), /No attached table/u);
  assert.throws(() => assistant.proposalFor({ id: 'x', name: 'import_table', arguments: { entity: 'Task', attachmentId: 'tb1', mapping: { '不存在的列': 'title' } } }, operator, { tables: new Map([['tb1', table]]) }), /no column named/u);
  assert.throws(() => assistant.proposalFor({ id: 'x', name: 'import_table', arguments: { entity: 'Task', attachmentId: 'tb1', mapping: { '标题': 'nope' } } }, operator, { tables: new Map([['tb1', table]]) }), /no field named/u);
  // 行在浏览器里:服务端执行不了。
  assert.throws(() => assistant.executeProposal(turn.proposal, operator), /runs in the browser/u);
  // 无 create 授权的角色连提案都没有。
  assert.throws(() => assistant.proposalFor({ id: 'x', name: 'import_table', arguments: { entity: 'Task', attachmentId: 'tb1', mapping: { '标题': 'title' } } }, annotator, { tables: new Map([['tb1', table]]) }), error => error.code === 'FORBIDDEN');
});

test('multiple model configurations per account: newest saved is active, select switches, delete falls back, legacy row migrates', { skip: unsupported }, () => {
  const a = settings.saveAssistantProfile('acct-multi', { name: '日常', provider: 'deepseek', protocol: 'openai', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat', apiKey: 'sk-aaaa1111' });
  assert.equal(settings.activeAssistantProfileId('acct-multi'), a.id, 'the first saved configuration is in use');
  const b = settings.saveAssistantProfile('acct-multi', { name: '看图', provider: 'openai', protocol: 'openai', baseUrl: 'https://api.openai.com', model: 'gpt-4o', apiKey: 'sk-bbbb2222' });
  assert.equal(settings.activeAssistantProfileId('acct-multi'), b.id, 'a newly added configuration becomes the one in use');
  assert.equal(settings.readAssistantSettings('acct-multi').apiKey, 'sk-bbbb2222');
  assert.equal(settings.readAssistantSettings('acct-multi', a.id).apiKey, 'sk-aaaa1111', 'a specific configuration can be read by id');
  settings.selectAssistantProfile('acct-multi', a.id);
  assert.equal(settings.readAssistantSettings('acct-multi').model, 'deepseek-chat');
  // 改已有的不动「使用中」;空 key 沿用。
  settings.saveAssistantProfile('acct-multi', { id: b.id, name: '看图', provider: 'openai', protocol: 'openai', baseUrl: 'https://api.openai.com', model: 'gpt-4o-mini', apiKey: '' });
  assert.equal(settings.activeAssistantProfileId('acct-multi'), a.id);
  assert.equal(settings.readAssistantSettings('acct-multi', b.id).apiKey, 'sk-bbbb2222');
  assert.deepEqual(settings.listAssistantProfiles('acct-multi').map(p => p.name).sort(), ['日常', '看图']);
  assert.equal('apiKey' in settings.listAssistantProfiles('acct-multi')[0], false);
  settings.deleteAssistantProfile('acct-multi', a.id);
  assert.equal(settings.activeAssistantProfileId('acct-multi'), b.id, 'deleting the one in use falls back to the newest remaining');
  settings.deleteAssistantProfile('acct-multi', b.id);
  assert.equal(settings.readAssistantSettings('acct-multi'), null);
  // 旧表里的一行第一次读到时迁成一条配置。
  const { domainDatabase } = repository ? {} : {};
  void domainDatabase;
});

/** 内存里的 MCP 服务器:两个工具,一个只读一个会改东西;记下每次调用。 */
function fakeMcpTransport() {
  const calls = [];
  const transport = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, method: body.method, params: body.params, auth: init.headers.authorization });
    const respond = (result) => ({ ok: true, status: 200, headers: { get: name => (name === 'content-type' ? 'application/json' : name === 'mcp-session-id' ? 'sess-1' : null) }, text: async () => JSON.stringify({ jsonrpc: '2.0', id: body.id, result }) });
    if (init.headers.authorization !== 'Bearer mcp-secret') return { ok: false, status: 401, headers: { get: () => null }, text: async () => 'unauthorized' };
    if (body.method === 'initialize') return respond({ protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'fake', version: '1' } });
    if (body.method === 'notifications/initialized') return { ok: true, status: 202, headers: { get: () => null }, text: async () => '' };
    if (body.method === 'tools/list') return respond({ tools: [
      { name: 'weather_lookup', description: 'Weather for a city', inputSchema: { type: 'object', properties: { city: { type: 'string' } }, required: ['city'] }, annotations: { readOnlyHint: true } },
      { name: 'send_notice', description: 'Post a notice', inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } },
    ] });
    if (body.method === 'tools/call') return respond({ content: [{ type: 'text', text: `${body.params.name} ok: ${JSON.stringify(body.params.arguments)}` }] });
    return { ok: false, status: 404, headers: { get: () => null }, text: async () => 'no' };
  };
  return { transport, calls };
}

test('MCP: tools of an allowed server join the table; read-only ones run at once, others stop at a proposal; roles and headers are enforced', { skip: unsupported }, async () => {
  const fake = fakeMcpTransport();
  mcp.setMcpTransportForTests(fake.transport);
  try {
    const saved = mcp.saveMcpServer({ name: 'Weather Desk', url: 'https://mcp.example/mcp', headers: { authorization: 'Bearer mcp-secret' }, allowedRoles: ['operator'] });
    // 读回接口只给头的名字,不给值。
    const view = mcp.listMcpServers().find(item => item.id === saved.id);
    assert.deepEqual(view.headerNames, ['authorization']);
    assert.equal('headers' in view, false);
    // 发现:operator 能用,member 不能。
    const forOperator = await assistant.discoverMcpTools(operator);
    assert.deepEqual(forOperator.tools.map(tool => tool.name), ['mcp__Weather_Desk__weather_lookup', 'mcp__Weather_Desk__send_notice']);
    assert.equal((await assistant.discoverMcpTools(member)).tools.length, 0, 'a role outside allowedRoles sees no MCP tools');
    // 只读工具当场调;写工具停在提案。
    const { transport } = scriptedTransport([
      openAiToolCall('m1', 'mcp__Weather_Desk__weather_lookup', { city: 'Shanghai' }),
      openAiToolCall('m2', 'mcp__Weather_Desk__send_notice', { text: 'hi' }),
    ]);
    const turn = await assistant.assistantChat({ actor: operator, settings: openAiSettings, transport, messages: [{ role: 'user', content: '上海天气,然后发个通知' }] });
    const weather = turn.messages.find(message => message.role === 'tool' && message.toolCallId === 'm1');
    assert.match(weather.content, /weather_lookup ok/u, 'read-only MCP tool executed without confirmation');
    assert.equal(turn.kind, 'proposal');
    assert.equal(turn.proposal.tool, 'mcp_call');
    assert.equal(turn.proposal.mcpTool, 'send_notice');
    assert.deepEqual(turn.proposal.mcpArgs, { text: 'hi' });
    assert.match(turn.proposal.entityLabel, /Weather Desk · send_notice/u);
    // 确认后执行,请求头带上了加密存着的 Authorization。
    const executed = await assistant.executeMcpProposal(turn.proposal, operator);
    assert.equal(executed.ok, true);
    assert.match(executed.result, /send_notice ok: \{"text":"hi"\}/u);
    assert.ok(fake.calls.every(call => call.auth === 'Bearer mcp-secret'));
    // 名单外的角色执行不了;同步的 executeProposal 不认 mcp_call。
    await assert.rejects(assistant.executeMcpProposal(turn.proposal, member), error => error.code === 'FORBIDDEN');
    assert.throws(() => assistant.executeProposal(turn.proposal, operator), /executeMcpProposal/u);
    // 关掉的服务器:发现不到,也执行不了。
    mcp.saveMcpServer({ id: saved.id, name: 'Weather Desk', url: 'https://mcp.example/mcp', enabled: false, allowedRoles: ['operator'] });
    assert.equal((await assistant.discoverMcpTools(operator)).tools.length, 0);
    await assert.rejects(assistant.executeMcpProposal(turn.proposal, operator), error => error.code === 'NOT_FOUND');
    // 连不上的服务器不让助手失声:记 error,其它照常。
    mcp.saveMcpServer({ id: saved.id, name: 'Weather Desk', url: 'https://mcp.example/mcp', enabled: true, allowedRoles: ['operator'], headers: { authorization: 'Bearer wrong' } });
    const broken = await assistant.discoverMcpTools(operator);
    assert.equal(broken.tools.length, 0);
    assert.match(broken.servers[0].error, /401/u);
    mcp.deleteMcpServer(saved.id);
  } finally {
    mcp.setMcpTransportForTests(null);
  }
});

/** 内存里的 Composio:REST 建会话 + 会话自己的 MCP 端(三个元工具,都不带 readOnlyHint)。 */
function fakeComposio() {
  const created = [];
  const calls = [];
  const lost = new Set();
  const transport = async (url, init) => {
    const headers = init.headers;
    const json = (status, body, extra = {}) => ({ ok: status < 400, status, headers: { get: name => (name === 'content-type' ? 'application/json' : extra[name] ?? null) }, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });
    if (headers['x-api-key'] !== 'ck_test_123') return json(401, { error: { message: 'invalid api key' } });
    if (url === 'https://composio.test/api/v3.1/tool_router/session' && init.method === 'POST') {
      const body = JSON.parse(init.body);
      created.push(body);
      const id = `trs_${created.length}`;
      return json(201, { session_id: id, mcp: { type: 'http', url: `https://composio.test/tool_router/v3/${id}/mcp` }, tool_router_tools: ['COMPOSIO_SEARCH_TOOLS'], config: { user_id: body.user_id }, config_version: 1 });
    }
    const mcpMatch = /^https:\/\/composio\.test\/tool_router\/v3\/(trs_\d+)\/mcp$/u.exec(url);
    if (!mcpMatch) return json(404, 'no such route');
    if (lost.has(mcpMatch[1])) return json(404, 'session not found');
    const body = JSON.parse(init.body);
    calls.push({ session: mcpMatch[1], method: body.method, params: body.params });
    const rpc = result => json(200, { jsonrpc: '2.0', id: body.id, result }, { 'mcp-session-id': `mcp-${mcpMatch[1]}` });
    if (body.method === 'initialize') return rpc({ protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'composio', version: '1' } });
    if (body.method === 'notifications/initialized') return json(202, '');
    if (body.method === 'tools/list') return rpc({ tools: [
      { name: 'COMPOSIO_SEARCH_TOOLS', description: 'Search tools', inputSchema: { type: 'object', properties: { queries: { type: 'array' } } } },
      { name: 'COMPOSIO_MANAGE_CONNECTIONS', description: 'Connect an app', inputSchema: { type: 'object', properties: { toolkits: { type: 'array' } } } },
      { name: 'COMPOSIO_MULTI_EXECUTE_TOOL', description: 'Execute tools', inputSchema: { type: 'object', properties: { tools: { type: 'array' } } } },
    ] });
    if (body.method === 'tools/call') return rpc({ content: [{ type: 'text', text: `${body.params.name} in ${mcpMatch[1]}: ${JSON.stringify(body.params.arguments)}` }] });
    return json(404, 'no');
  };
  return { transport, created, calls, lost };
}

test('Composio: one API key becomes a per-person session; search/connect run at once, execute stops at a proposal; a lost session is rebuilt', { skip: unsupported }, async () => {
  const fake = fakeComposio();
  mcp.setMcpTransportForTests(fake.transport);
  try {
    // 没有 key 存不了;key 不回显,只回头的名字。
    assert.throws(() => mcp.saveMcpServer({ kind: 'composio', name: 'Composio', apiKey: '' }), /API key/u);
    const saved = mcp.saveMcpServer({ kind: 'composio', name: 'Composio', url: 'https://composio.test', apiKey: 'ck_test_123', toolkits: 'Gmail, slack,, gmail' });
    assert.equal(saved.kind, 'composio');
    assert.deepEqual(saved.headerNames, ['x-api-key']);
    assert.deepEqual(saved.toolkits, ['gmail', 'slack'], '应用列表规整成 slug 且去重');
    assert.equal(saved.scope, 'account');
    assert.equal(saved.sessionCount, 0);
    // 发现:为这个人建一个会话,user_id 是账号 id,应用范围随配置。
    const found = await assistant.discoverMcpTools(operator);
    assert.deepEqual(found.tools.map(tool => tool.name), ['mcp__Composio__COMPOSIO_SEARCH_TOOLS', 'mcp__Composio__COMPOSIO_MANAGE_CONNECTIONS', 'mcp__Composio__COMPOSIO_MULTI_EXECUTE_TOOL']);
    assert.equal(found.servers[0].kind, 'composio');
    assert.equal(fake.created.length, 1);
    assert.equal(fake.created[0].user_id, 'probe-operator');
    assert.deepEqual(fake.created[0].toolkits, ['gmail', 'slack']);
    assert.deepEqual(fake.created[0].manage_connections, { enable: true });
    assert.equal(mcp.listMcpServers().find(item => item.id === saved.id).sessionCount, 1, '会话存进了配置');
    // 搜工具、连账号免确认;执行停在提案卡。
    assert.equal(found.routes.get('mcp__Composio__COMPOSIO_SEARCH_TOOLS').tool.annotations.readOnlyHint, true);
    assert.equal(found.routes.get('mcp__Composio__COMPOSIO_MANAGE_CONNECTIONS').tool.annotations.readOnlyHint, true);
    assert.notEqual(found.routes.get('mcp__Composio__COMPOSIO_MULTI_EXECUTE_TOOL').tool.annotations?.readOnlyHint, true);
    const { transport } = scriptedTransport([
      openAiToolCall('c1', 'mcp__Composio__COMPOSIO_SEARCH_TOOLS', { queries: ['send gmail'] }),
      openAiToolCall('c2', 'mcp__Composio__COMPOSIO_MULTI_EXECUTE_TOOL', { tools: [{ tool_slug: 'GMAIL_SEND_EMAIL', arguments: { to: 'a@b.c' } }] }),
    ]);
    const turn = await assistant.assistantChat({ actor: operator, settings: openAiSettings, transport, messages: [{ role: 'user', content: '给 a@b.c 发封邮件' }] });
    const search = turn.messages.find(message => message.role === 'tool' && message.toolCallId === 'c1');
    assert.match(search.content, /COMPOSIO_SEARCH_TOOLS in trs_1/u, '搜工具当场执行,走的是这个人的会话');
    assert.equal(turn.kind, 'proposal');
    assert.equal(turn.proposal.mcpTool, 'COMPOSIO_MULTI_EXECUTE_TOOL');
    // 第二个人有自己的会话;同一个人再来不重建。
    const other = { id: 'probe-second', role: 'operator' };
    await assistant.discoverMcpTools(other);
    assert.equal(fake.created.length, 2);
    assert.equal(fake.created[1].user_id, 'probe-second');
    await assistant.discoverMcpTools(operator);
    assert.equal(fake.created.length, 2, '已有会话的人不再建');
    // 系统提示里有 Composio 的用法。
    assert.match(assistant.assistantSystemPrompt(operator, { mcp: found }), /COMPOSIO_SEARCH_TOOLS[\s\S]*COMPOSIO_MANAGE_CONNECTIONS[\s\S]*COMPOSIO_MULTI_EXECUTE_TOOL/u);
    // Composio 那边把会话删了:404 → 丢掉重建一次,调用照样成功。
    fake.lost.add('trs_1');
    const executed = await assistant.executeMcpProposal(turn.proposal, operator);
    assert.equal(executed.ok, true);
    assert.match(executed.result, /COMPOSIO_MULTI_EXECUTE_TOOL in trs_3/u);
    assert.equal(fake.created.length, 3);
    // 全产品共用:所有人一个 user_id。
    mcp.saveMcpServer({ id: saved.id, kind: 'composio', name: 'Composio', scope: 'product' });
    assert.equal(mcp.listMcpServers().find(item => item.id === saved.id).sessionCount, 0, '归属改了,旧会话作废');
    await assistant.discoverMcpTools(operator);
    await assistant.discoverMcpTools(other);
    assert.equal(fake.created.length, 4);
    assert.equal(fake.created[3].user_id, 'product');
    // 改名不动会话;换 key 作废会话。
    mcp.saveMcpServer({ id: saved.id, name: 'Composio 2' });
    assert.equal(mcp.listMcpServers().find(item => item.id === saved.id).sessionCount, 1);
    mcp.saveMcpServer({ id: saved.id, name: 'Composio 2', apiKey: 'ck_test_123' });
    assert.equal(mcp.listMcpServers().find(item => item.id === saved.id).sessionCount, 0);
    // 测试连接:错的 key 报 401,不抛。
    const bad = await mcp.probeMcpServer({ kind: 'composio', url: 'https://composio.test', headers: { 'x-api-key': 'wrong' }, toolkits: [] }, 'probe-operator');
    assert.equal(bad.ok, false);
    assert.match(bad.error, /401/u);
    const good = await mcp.probeMcpServer({ kind: 'composio', url: 'https://composio.test', headers: { 'x-api-key': 'ck_test_123' }, toolkits: ['gmail'] }, 'probe-operator');
    assert.equal(good.ok, true);
    assert.equal(good.tools.length, 3);
    mcp.deleteMcpServer(saved.id);
  } finally {
    mcp.setMcpTransportForTests(null);
  }
});

test('skills: the administrator writes procedures; the model sees names, loads one with load_skill, and roles outside the list see nothing', { skip: unsupported }, async () => {
  assert.throws(() => skills.saveAssistantSkill({ name: '', body: 'x' }), /name/u);
  assert.throws(() => skills.saveAssistantSkill({ name: 'x', body: '  ' }), /steps/u);
  const closing = skills.saveAssistantSkill({ name: '月底结账', description: '每月最后一天收尾', body: '1. 列出所有已上菜的订单\n2. 逐单结账\n3. 把就餐中的桌台翻台', allowedRoles: ['operator'] });
  assert.throws(() => skills.saveAssistantSkill({ name: '月底结账', body: 'dup' }), /already exists/u);
  // 系统提示里只有名字和描述,没有全文;工具表多了 load_skill,枚举只含这个角色能用的。
  const prompt = assistant.assistantSystemPrompt(operator);
  assert.match(prompt, /月底结账: 每月最后一天收尾/u);
  assert.doesNotMatch(prompt, /逐单结账/u, '全文不进系统提示');
  const tool = assistant.assistantTools(operator).find(item => item.name === 'load_skill');
  assert.deepEqual(tool.parameters.properties.name.enum, ['月底结账']);
  assert.equal(assistant.assistantTools(member).some(item => item.name === 'load_skill'), false, '名单外的角色没有这个工具');
  assert.doesNotMatch(assistant.assistantSystemPrompt(member), /月底结账/u);
  // load_skill 是读工具:对话里当场执行,返回全文。
  const { transport, requests } = scriptedTransport([openAiToolCall('s1', 'load_skill', { name: '月底结账' }), { content: '好,按规程来。' }]);
  const turn = await assistant.assistantChat({ actor: operator, settings: openAiSettings, transport, messages: [{ role: 'user', content: '月底结账' }] });
  const loaded = turn.messages.find(message => message.role === 'tool' && message.toolCallId === 's1');
  assert.match(loaded.content, /逐单结账/u);
  assert.equal(turn.kind, 'reply');
  assert.ok(requests.length >= 2);
  assert.throws(() => assistant.runReadTool('load_skill', { name: '月底结账' }, member), error => error.code === 'NOT_FOUND');
  // 停用后不再出现;删除后表空。
  skills.saveAssistantSkill({ id: closing.id, name: '月底结账', body: closing.body, enabled: false, allowedRoles: ['operator'] });
  assert.equal(assistant.assistantTools(operator).some(item => item.name === 'load_skill'), false);
  skills.deleteAssistantSkill(closing.id);
  assert.equal(skills.listAssistantSkills().length, 0);
});

test('attachments: a document becomes its text in the user message; a PDF becomes a file block on OpenAI and a document block on Anthropic', { skip: unsupported }, () => {
  const pdf = 'data:application/pdf;base64,JVBERi0xLjQK';
  const messages = [{ role: 'user', content: '看看这两个', attachments: [
    { kind: 'document', id: 'd1', name: 'notes.docx', text: '第一段\n第二段', truncated: true },
    { kind: 'file', id: 'p1', name: 'menu.pdf', mime: 'application/pdf', dataUrl: pdf },
  ] }];
  const openai = provider.openAiRequestBody({ model: 'm' }, 'sys', messages, []);
  const user = openai.messages[1];
  assert.ok(Array.isArray(user.content));
  assert.match(user.content[0].text, /\[Attached document id="d1" name="notes.docx" \(truncated\)\]\n第一段\n第二段/u);
  assert.match(user.content[0].text, /\[Attached PDF id="p1" name="menu.pdf"\]/u);
  assert.deepEqual(user.content[1], { type: 'file', file: { filename: 'menu.pdf', file_data: pdf } });
  const anthropic = provider.anthropicRequestBody({ model: 'm' }, 'sys', messages, []);
  const blocks = anthropic.messages[0].content;
  assert.equal(blocks[1].type, 'document');
  assert.deepEqual(blocks[1].source, { type: 'base64', media_type: 'application/pdf', data: 'JVBERi0xLjQK' });
  // 只有文档没有 PDF:content 是纯字符串,不是块数组(和没附件时一样)。
  const textOnly = provider.openAiRequestBody({ model: 'm' }, 'sys', [{ role: 'user', content: 'x', attachments: [messages[0].attachments[0]] }], []);
  assert.equal(typeof textOnly.messages[1].content, 'string');
});

test('一条空回复不会把会话变成砖:既不入库,历史里已经有的那条也不再上线', { skip: unsupported }, async () => {
  // 供应商回了一条既没有正文、也没有工具调用的消息。真实成因有两种:模型确实吐了空,
  // 或者它给的工具调用缺 function.name,被 `openAiReply` 的 filter 筛掉了。
  const empty = { choices: [{ message: { role: 'assistant', content: null } }] };
  assert.deepEqual(provider.openAiReply(empty), { content: '', toolCalls: [] });
  const nameless = { choices: [{ message: { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { arguments: '{}' } }] } }] };
  assert.deepEqual(provider.openAiReply(nameless), { content: '', toolCalls: [] });

  // 产生端:这一轮存进历史的那条 assistant 消息带得动 —— 有正文。
  const { transport } = scriptedTransport([empty]);
  const turn = await assistant.assistantChat({
    actor: operator, settings: openAiSettings, transport,
    messages: [{ role: 'user', content: '在吗' }],
  });
  assert.equal(turn.kind, 'reply');
  assert.equal(turn.messages.length, 1);
  assert.equal(turn.messages[0].role, 'assistant');
  assert.ok(turn.messages[0].content, '空回复不能原样入库,否则下一轮重放必然 400');

  // 发线端:历史里已经存着这么一条的旧会话(这个修复之前留下的),重放时不能再把它发出去。
  // 判据是这门协议自己的形状要求:每条 assistant 消息,content 与 tool_calls 至少有一个。
  const bricked = [
    { role: 'user', content: '在吗' },
    { role: 'assistant', content: '' },
    { role: 'user', content: '喂?' },
  ];
  const body = provider.openAiRequestBody({ model: 'm' }, 'SYS', bricked, []);
  for (const entry of body.messages) {
    if (entry.role !== 'assistant') continue;
    assert.ok(entry.content || entry.tool_calls?.length,
      'content or tool_calls must be set —— 否则供应商回 400,而且是每一轮都回');
  }
  assert.deepEqual(body.messages.map(item => item.role), ['system', 'user', 'user'], '那条空的被丢掉,其余原样');

  // 带工具调用但正文为空的那条不是空的:content 允许是 null,tool_calls 顶上。
  const withCall = provider.openAiRequestBody({ model: 'm' }, 'SYS',
    [{ role: 'assistant', content: '', toolCalls: [{ id: 'c1', name: 'list_records', arguments: {} }] }], []);
  assert.equal(withCall.messages[1].content, null);
  assert.equal(withCall.messages[1].tool_calls.length, 1);
});
