// 数据助手背后的模型提供方 —— 两种线上协议,一个中立的消息形状。
//
// 主流的 API 只有两种形状:OpenAI 的 `chat/completions`(OpenAI / Codex 系、DeepSeek、
// 以及 one-api、new-api、LiteLLM 这类代理全都说这一门),和 Anthropic 的 `messages`。
// 这个文件把两种都翻成同一个 `AssistantMessage`,所以 `assistant.ts` 的工具循环只写一遍。
//
// 不用 `_core/llm.ts`:那个客户端把 key 和地址锁在环境变量上,而这里的凭证是每个账号自己的。
// 也不能从这个目录 import `../_core/*` —— 适配器测试(`node --test`)直接加载这里的 `.ts`,
// 那条路径在测试里不存在。
import type { AssistantProtocol, AssistantSettings } from './assistant-settings';

export type AssistantToolCall = { id: string; name: string; arguments: Record<string, unknown> };

/**
 * 人随消息附上的东西。图片按 data URL 原样送给视觉模型;表格只送列名、前几行样本和总行数 ——
 * 整张表留在浏览器里,导入时由客户端按模型给的列映射自己写库(`import_table`)。
 */
export type AssistantAttachment =
  | { kind: 'image'; id: string; name: string; mime: string; dataUrl: string }
  | { kind: 'table'; id: string; name: string; header: string[]; sampleRows: string[][]; rowCount: number }
  /** Word / PowerPoint / Markdown 之类:浏览器里抽出文字,模型读文字。 */
  | { kind: 'document'; id: string; name: string; text: string; truncated?: boolean }
  /** PDF:整个文件交给能读 PDF 的模型(OpenAI 的 file 块、Anthropic 的 document 块);浏览器不解析。 */
  | { kind: 'file'; id: string; name: string; mime: 'application/pdf'; dataUrl: string };

export type AssistantMessage =
  | { role: 'user'; content: string; attachments?: AssistantAttachment[] }
  | { role: 'assistant'; content: string; toolCalls?: AssistantToolCall[] }
  | { role: 'tool'; toolCallId: string; name: string; content: string };

export type AssistantTool = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
};

export type ProviderReply = {
  content: string;
  toolCalls: AssistantToolCall[];
  usage?: { input: number; output: number };
};

export type ProviderResponse = { ok: boolean; status: number; text(): Promise<string> };
export type ProviderTransport = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal },
) => Promise<ProviderResponse>;

export type AssistantPreset = {
  id: string;
  label: string;
  protocol: AssistantProtocol;
  baseUrl: string;
  model: string;
  /**
   * 这一档已知的模型名,给设置页画成下拉。**不是白名单** —— 表单里永远留着「自定义」一档,
   * 服务端也不校验模型名:这张表会过期(新模型发布、旧模型下线),而一个下拉如果拦住了人要填的
   * 名字,它就从便利变成了障碍。空数组 = 这一档没有已知清单(代理),表单直接给输入框。
   */
  models: readonly string[];
  /** 这一档要求填地址(代理),预设没有默认值。 */
  customBaseUrl?: boolean;
};

// 预设只决定协议、默认地址和默认模型名,三样都可以在设置里改。模型名会过期,所以它只是
// 一个起点,不是白名单。
export const ASSISTANT_PRESETS: readonly AssistantPreset[] = [
  { id: 'openai', label: 'OpenAI (GPT / Codex)', protocol: 'openai', baseUrl: 'https://api.openai.com', model: 'gpt-4o-mini',
    models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1', 'gpt-4.1-mini', 'o4-mini', 'o3'] },
  { id: 'anthropic', label: 'Anthropic (Claude)', protocol: 'anthropic', baseUrl: 'https://api.anthropic.com', model: 'claude-sonnet-5',
    models: ['claude-sonnet-5', 'claude-opus-5', 'claude-fable-5-1', 'claude-haiku-4-5-20251001'] },
  { id: 'deepseek', label: 'DeepSeek', protocol: 'openai', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat',
    models: ['deepseek-chat', 'deepseek-reasoner'] },
  // 代理档没有清单:那台服务器上有什么模型,只有配它的人知道。
  { id: 'custom', label: 'OpenAI-compatible proxy', protocol: 'openai', baseUrl: '', model: '', models: [], customBaseUrl: true },
  { id: 'custom-anthropic', label: 'Anthropic-compatible proxy', protocol: 'anthropic', baseUrl: '', model: '', models: [], customBaseUrl: true },
];

const REQUEST_TIMEOUT_MS = 90_000;
const MAX_OUTPUT_TOKENS = 2048;

/** `https://api.deepseek.com` 和 `https://api.openai.com/v1` 都是人会填的地址;两种都接受。 */
export function providerEndpoint(baseUrl: string, protocol: AssistantProtocol): string {
  const base = baseUrl.trim().replace(/\/+$/u, '');
  if (!base) throw new Error('Provider base URL is required');
  const path = protocol === 'anthropic' ? 'messages' : 'chat/completions';
  return /\/v1$/u.test(base) ? `${base}/${path}` : `${base}/v1/${path}`;
}

function parseArguments(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>;
  if (typeof raw !== 'string' || raw.trim() === '') return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map(part => (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string'
      ? (part as { text: string }).text : ''))
    .join('');
}

/** 附件里模型该读到的文字部分:表格印成列名 + 样本;图片只留一句「有这张图,id 是什么」。 */
export function attachmentText(attachment: AssistantAttachment): string {
  if (attachment.kind === 'image') return `[Attached image id="${attachment.id}" name="${attachment.name}"]`;
  if (attachment.kind === 'document') return `[Attached document id="${attachment.id}" name="${attachment.name}"${attachment.truncated ? ' (truncated)' : ''}]\n${attachment.text}`;
  if (attachment.kind === 'file') return `[Attached PDF id="${attachment.id}" name="${attachment.name}"] (the file itself is attached; read it if you can)`;
  const header = `| ${attachment.header.join(' | ')} |`;
  const divider = `|${attachment.header.map(() => '---').join('|')}|`;
  const rows = attachment.sampleRows.map(row => `| ${row.join(' | ')} |`).join('\n');
  return `[Attached table id="${attachment.id}" name="${attachment.name}" rows=${attachment.rowCount}]\nColumns: ${attachment.header.join(', ')}\nFirst ${attachment.sampleRows.length} rows:\n${header}\n${divider}\n${rows}`;
}

function userText(message: Extract<AssistantMessage, { role: 'user' }>): string {
  const parts = [message.content, ...(message.attachments ?? []).map(attachmentText)].filter(part => part.trim() !== '');
  return parts.join('\n\n');
}

function dataUrlParts(dataUrl: string): { mime: string; base64: string } | null {
  const match = /^data:([^;,]+)(?:;[^,]*)?;base64,(.+)$/su.exec(dataUrl);
  return match ? { mime: match[1], base64: match[2] } : null;
}

// ---------- OpenAI chat/completions ----------

export function openAiRequestBody(
  settings: Pick<AssistantSettings, 'model'>, system: string, messages: readonly AssistantMessage[], tools: readonly AssistantTool[],
): Record<string, unknown> {
  const wire: Record<string, unknown>[] = [{ role: 'system', content: system }];
  for (const message of messages) {
    if (message.role === 'user') {
      const images = (message.attachments ?? []).filter(item => item.kind === 'image');
      const files = (message.attachments ?? []).filter(item => item.kind === 'file');
      wire.push({
        role: 'user',
        content: images.length || files.length
          ? [
            { type: 'text', text: userText(message) },
            ...images.map(image => ({ type: 'image_url', image_url: { url: image.dataUrl } })),
            ...files.map(file => ({ type: 'file', file: { filename: file.name, file_data: file.dataUrl } })),
          ]
          : userText(message),
      });
    } else if (message.role === 'assistant') {
      // 既没有正文、也没有工具调用的那一条不能上线:这门协议要求两者至少有一个,发出去换回的是
      // 400「Invalid assistant message: content or tool_calls must be set」。历史里一旦存下这么
      // 一条,之后每一轮重放都会撞同一个 400 —— 整个会话就此再也打不开,而这条消息本身是空的,
      // 丢掉不损失任何东西。Anthropic 那一支早就是这么做的(下面的 `if (blocks.length)`),
      // 这里只是把同一条约定补写到另一端。
      if (!message.content && !message.toolCalls?.length) continue;
      const entry: Record<string, unknown> = { role: 'assistant', content: message.content || null };
      if (message.toolCalls?.length) {
        entry.tool_calls = message.toolCalls.map(call => ({
          id: call.id, type: 'function',
          function: { name: call.name, arguments: JSON.stringify(call.arguments) },
        }));
      }
      wire.push(entry);
    } else wire.push({ role: 'tool', tool_call_id: message.toolCallId, content: message.content });
  }
  const body: Record<string, unknown> = { messages: wire, max_tokens: MAX_OUTPUT_TOKENS };
  if (settings.model.trim()) body.model = settings.model.trim();
  if (tools.length) {
    body.tools = tools.map(tool => ({
      type: 'function', function: { name: tool.name, description: tool.description, parameters: tool.parameters },
    }));
    body.tool_choice = 'auto';
  }
  return body;
}

export function openAiReply(payload: unknown): ProviderReply {
  const choice = (payload as { choices?: Array<{ message?: Record<string, unknown> }> })?.choices?.[0];
  const message = choice?.message ?? {};
  const rawCalls = Array.isArray(message.tool_calls) ? message.tool_calls as Array<Record<string, unknown>> : [];
  const toolCalls = rawCalls.map((call, index) => {
    const fn = (call.function ?? {}) as { name?: unknown; arguments?: unknown };
    return {
      id: typeof call.id === 'string' && call.id ? call.id : `call_${index}`,
      name: typeof fn.name === 'string' ? fn.name : '',
      arguments: parseArguments(fn.arguments),
    };
  }).filter(call => call.name);
  const usage = (payload as { usage?: { prompt_tokens?: number; completion_tokens?: number } })?.usage;
  return {
    content: textOf(message.content),
    toolCalls,
    ...(usage ? { usage: { input: usage.prompt_tokens ?? 0, output: usage.completion_tokens ?? 0 } } : {}),
  };
}

// ---------- Anthropic messages ----------

export function anthropicRequestBody(
  settings: Pick<AssistantSettings, 'model'>, system: string, messages: readonly AssistantMessage[], tools: readonly AssistantTool[],
): Record<string, unknown> {
  const wire: Array<{ role: 'user' | 'assistant'; content: unknown }> = [];
  for (const message of messages) {
    if (message.role === 'user') {
      const images = (message.attachments ?? []).flatMap(item => (item.kind === 'image' ? [item] : []));
      const files = (message.attachments ?? []).flatMap(item => (item.kind === 'file' ? [item] : []));
      const blocks: Record<string, unknown>[] = [{ type: 'text', text: userText(message) }];
      for (const image of images) {
        const parts = dataUrlParts(image.dataUrl);
        if (parts) blocks.push({ type: 'image', source: { type: 'base64', media_type: parts.mime, data: parts.base64 } });
      }
      for (const file of files) {
        const parts = dataUrlParts(file.dataUrl);
        if (parts) blocks.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: parts.base64 }, title: file.name });
      }
      wire.push({ role: 'user', content: images.length || files.length ? blocks : userText(message) });
    } else if (message.role === 'assistant') {
      const blocks: Record<string, unknown>[] = [];
      if (message.content) blocks.push({ type: 'text', text: message.content });
      for (const call of message.toolCalls ?? []) blocks.push({ type: 'tool_use', id: call.id, name: call.name, input: call.arguments });
      if (blocks.length) wire.push({ role: 'assistant', content: blocks });
    } else {
      // 连续的工具结果要并进同一条 user 消息,这是这门协议的要求,不是偏好。
      const block = { type: 'tool_result', tool_use_id: message.toolCallId, content: message.content };
      const last = wire[wire.length - 1];
      if (last && last.role === 'user' && Array.isArray(last.content)
        && (last.content as Array<{ type?: string }>).every(item => item.type === 'tool_result')) {
        (last.content as unknown[]).push(block);
      } else wire.push({ role: 'user', content: [block] });
    }
  }
  const body: Record<string, unknown> = { model: settings.model.trim(), system, messages: wire, max_tokens: MAX_OUTPUT_TOKENS };
  if (tools.length) {
    body.tools = tools.map(tool => ({ name: tool.name, description: tool.description, input_schema: tool.parameters }));
  }
  return body;
}

export function anthropicReply(payload: unknown): ProviderReply {
  const blocks = Array.isArray((payload as { content?: unknown })?.content)
    ? (payload as { content: Array<Record<string, unknown>> }).content : [];
  const content = blocks.filter(block => block.type === 'text').map(block => String(block.text ?? '')).join('');
  const toolCalls = blocks.filter(block => block.type === 'tool_use').map((block, index) => ({
    id: typeof block.id === 'string' && block.id ? block.id : `toolu_${index}`,
    name: String(block.name ?? ''),
    arguments: parseArguments(block.input),
  })).filter(call => call.name);
  const usage = (payload as { usage?: { input_tokens?: number; output_tokens?: number } })?.usage;
  return {
    content, toolCalls,
    ...(usage ? { usage: { input: usage.input_tokens ?? 0, output: usage.output_tokens ?? 0 } } : {}),
  };
}

// ---------- the one call ----------

function headersFor(settings: AssistantSettings): Record<string, string> {
  if (settings.protocol === 'anthropic') {
    // 官方接口认 `x-api-key`;说这门协议的代理(Claude Code 的 ANTHROPIC_AUTH_TOKEN 那类)认
    // `Authorization: Bearer`。两个都发,哪个都不用人去猜。
    return {
      'content-type': 'application/json', 'x-api-key': settings.apiKey, authorization: `Bearer ${settings.apiKey}`,
      'anthropic-version': '2023-06-01',
    };
  }
  return { 'content-type': 'application/json', authorization: `Bearer ${settings.apiKey}` };
}

/** 错误正文可能回显请求;截短,并把 key 打掉。 */
function safeErrorText(text: string, apiKey: string): string {
  const trimmed = text.replace(/\s+/gu, ' ').trim().slice(0, 300);
  return apiKey ? trimmed.split(apiKey).join('••••') : trimmed;
}

export async function completeChat(input: {
  settings: AssistantSettings;
  system: string;
  messages: readonly AssistantMessage[];
  tools: readonly AssistantTool[];
  transport?: ProviderTransport;
}): Promise<ProviderReply> {
  const { settings } = input;
  if (!settings.apiKey.trim()) throw new Error('The assistant has no API key configured');
  if (settings.protocol === 'anthropic' && !settings.model.trim()) throw new Error('A model name is required for this provider');
  const body = settings.protocol === 'anthropic'
    ? anthropicRequestBody(settings, input.system, input.messages, input.tools)
    : openAiRequestBody(settings, input.system, input.messages, input.tools);
  const transport = input.transport ?? (fetch as unknown as ProviderTransport);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let response: ProviderResponse;
  try {
    response = await transport(providerEndpoint(settings.baseUrl, settings.protocol), {
      method: 'POST', headers: headersFor(settings), body: JSON.stringify(body), signal: controller.signal,
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Could not reach the model provider: ${safeErrorText(reason, settings.apiKey)}`);
  } finally {
    clearTimeout(timer);
  }
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`Model provider answered ${response.status}: ${safeErrorText(text, settings.apiKey) || 'no detail'}`);
  }
  let payload: unknown;
  try { payload = JSON.parse(text); } catch { throw new Error('Model provider answered with something that is not JSON'); }
  return settings.protocol === 'anthropic' ? anthropicReply(payload) : openAiReply(payload);
}

/** 设置页的「测试连接」:一条最短的问答,只证明地址、key 和模型名三样对得上。 */
export async function testProviderConnection(
  settings: AssistantSettings, transport?: ProviderTransport,
): Promise<{ ok: true; reply: string } | { ok: false; error: string }> {
  try {
    const reply = await completeChat({
      settings, transport, tools: [],
      system: 'You are a connectivity probe. Answer with the single word OK.',
      messages: [{ role: 'user', content: 'ping' }],
    });
    return { ok: true, reply: reply.content.trim().slice(0, 40) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
