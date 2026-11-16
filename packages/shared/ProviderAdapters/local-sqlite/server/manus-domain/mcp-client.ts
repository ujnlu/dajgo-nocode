// 一个够用的 MCP 客户端:Streamable HTTP 传输,JSON-RPC 2.0,不引任何依赖。
//
// 只做三件事:`initialize`(拿会话 id)、`tools/list`(发现工具)、`tools/call`(调用)。
// 服务器可能用普通 JSON 回,也可能用 `text/event-stream` 一段段推 —— 两种都读,只取和本次
// 请求 id 对得上的那条 `result` / `error`。不做 stdio:那等于让配置的人在产品主机上起进程,
// 见 `mcp-servers.ts` 的说明。
//
// `transport` 可注入,适配器测试用一个内存里的 JSON-RPC 处理器替掉 fetch。

export type McpTool = {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
  /** 服务器自己标注的性质;`readOnlyHint: true` 的工具在助手里当读工具直接执行。 */
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; title?: string };
};

export type McpCallResult = {
  content: Array<{ type: string; text?: string; [key: string]: unknown }>;
  isError?: boolean;
  structuredContent?: unknown;
};

export type McpTransport = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; headers: { get(name: string): string | null }; text(): Promise<string> }>;

export type McpEndpoint = { url: string; headers?: Record<string, string> };

const PROTOCOL_VERSION = '2025-03-26';
const REQUEST_TIMEOUT_MS = 30_000;

type JsonRpcResponse = { jsonrpc: '2.0'; id?: number | string | null; result?: unknown; error?: { code: number; message: string; data?: unknown } };

/** 从一段 SSE 文本里挑出所有 `data:` 行并解析成 JSON-RPC 消息。 */
function parseSse(text: string): JsonRpcResponse[] {
  const messages: JsonRpcResponse[] = [];
  for (const chunk of text.split(/\n\n+/u)) {
    const data = chunk.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trim()).join('\n');
    if (!data) continue;
    try { messages.push(JSON.parse(data) as JsonRpcResponse); } catch { /* 非 JSON 的心跳行 */ }
  }
  return messages;
}

export class McpClient {
  private sessionId: string | null = null;
  private nextId = 1;
  private initialized: Promise<void> | null = null;

  private readonly endpoint: McpEndpoint;
  private readonly transport: McpTransport;

  // 不用构造器参数属性:Node 的类型剥离模式不认它,适配器测试直接加载这个 .ts。
  constructor(endpoint: McpEndpoint, transport: McpTransport = fetch as unknown as McpTransport) {
    this.endpoint = endpoint;
    this.transport = transport;
  }

  private async post(payload: Record<string, unknown>, expectResult: boolean): Promise<JsonRpcResponse | null> {
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': PROTOCOL_VERSION,
      ...(this.endpoint.headers ?? {}),
    };
    if (this.sessionId) headers['mcp-session-id'] = this.sessionId;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    let response;
    try {
      response = await this.transport(this.endpoint.url, { method: 'POST', headers, body: JSON.stringify(payload), signal: controller.signal });
    } catch (error) {
      throw new Error(`MCP server unreachable: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      clearTimeout(timer);
    }
    const session = response.headers.get('mcp-session-id');
    if (session) this.sessionId = session;
    const text = await response.text();
    if (!response.ok) throw new Error(`MCP server answered ${response.status}: ${text.replace(/\s+/gu, ' ').slice(0, 200)}`);
    if (!expectResult) return null;
    const contentType = response.headers.get('content-type') ?? '';
    const messages = contentType.includes('text/event-stream') ? parseSse(text) : (() => {
      try { const parsed = JSON.parse(text) as JsonRpcResponse | JsonRpcResponse[]; return Array.isArray(parsed) ? parsed : [parsed]; }
      catch { throw new Error('MCP server answered with something that is not JSON-RPC'); }
    })();
    const mine = messages.find(message => message.id === payload.id);
    if (!mine) throw new Error('MCP server sent no response for this request');
    if (mine.error) throw new Error(`MCP error ${mine.error.code}: ${mine.error.message}`);
    return mine;
  }

  private ensureInitialized(): Promise<void> {
    if (!this.initialized) {
      this.initialized = (async () => {
        await this.post({
          jsonrpc: '2.0', id: this.nextId++, method: 'initialize',
          params: { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: 'dajgo-data-assistant', version: '1.0' } },
        }, true);
        await this.post({ jsonrpc: '2.0', method: 'notifications/initialized' }, false);
      })().catch(error => { this.initialized = null; throw error; });
    }
    return this.initialized;
  }

  async listTools(): Promise<McpTool[]> {
    await this.ensureInitialized();
    const tools: McpTool[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 20; page++) {
      const reply = await this.post({ jsonrpc: '2.0', id: this.nextId++, method: 'tools/list', params: cursor ? { cursor } : {} }, true);
      const result = (reply?.result ?? {}) as { tools?: McpTool[]; nextCursor?: string };
      for (const tool of result.tools ?? []) {
        if (typeof tool.name === 'string' && tool.name) tools.push({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema ?? { type: 'object' }, annotations: tool.annotations });
      }
      if (!result.nextCursor) break;
      cursor = result.nextCursor;
    }
    return tools;
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<McpCallResult> {
    await this.ensureInitialized();
    const reply = await this.post({ jsonrpc: '2.0', id: this.nextId++, method: 'tools/call', params: { name, arguments: args } }, true);
    const result = (reply?.result ?? {}) as McpCallResult;
    return { content: Array.isArray(result.content) ? result.content : [], isError: result.isError === true, structuredContent: result.structuredContent };
  }
}

/** 工具结果压成一段给模型读的文字:文本块拼起来,其余块只留类型。 */
export function mcpResultText(result: McpCallResult): string {
  const parts = result.content.map(block => (block.type === 'text' && typeof block.text === 'string' ? block.text : `[${block.type}]`));
  const text = parts.join('\n').trim();
  if (result.structuredContent !== undefined && !text) return JSON.stringify(result.structuredContent);
  return text || '(empty result)';
}
