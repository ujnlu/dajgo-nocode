// Composio 接入:一把 API key 换来 Gmail、Slack、飞书、GitHub 这一千多个应用的工具。
//
// Composio 现在的主线是「会话」(Session,旧称 Tool Router):用 API key 调一次 REST 建会话,
// 会话自带一个 Streamable HTTP 的 MCP 地址;那个 MCP 上只有几个元工具 —— 搜工具、连账号、执行
// —— 应用本身的上千个工具由 Composio 那边按需加载,不会灌进模型的上下文。
//
// 会话绑定一个 `user_id`:账号授权(OAuth)挂在它名下。产品里默认一人一个会话(店长连的是店长
// 自己的邮箱),管理员也可以选「全产品共用」—— 所有人走同一个 user_id,连一次大家都能用。
//
// 这里只有 REST 建会话这一件事;MCP 调用走 `mcp-client.ts`。`transport` 可注入,测试用内存
// 处理器替掉 fetch;地址可改,走代理的产品把 `baseUrl` 指到自己的反代即可。
import type { McpTransport } from './mcp-client';

export const COMPOSIO_DEFAULT_BASE_URL = 'https://backend.composio.dev';
export const COMPOSIO_KEY_HEADER = 'x-api-key';
const SESSION_TIMEOUT_MS = 30_000;

export type ComposioSession = { sessionId: string; url: string; createdAt: number };
export type ComposioScope = 'account' | 'product';

/**
 * Composio 元工具里不改外部世界的那几个:搜工具、取 schema、等连接。`COMPOSIO_MANAGE_CONNECTIONS`
 * 也在这里 —— 它产生的是一个授权链接,真正的授权由人在浏览器里点完成;把它压到提案卡上只会让
 * 人为了「拿一个链接」多点一次。会真的执行应用动作的是 `COMPOSIO_MULTI_EXECUTE_TOOL` 和沙箱的两个,
 * 它们照旧停在提案卡。
 */
export const COMPOSIO_READ_ONLY_TOOLS = new Set([
  'COMPOSIO_SEARCH_TOOLS', 'COMPOSIO_GET_TOOL_SCHEMAS', 'COMPOSIO_MANAGE_CONNECTIONS',
  'COMPOSIO_WAIT_FOR_CONNECTION', 'COMPOSIO_WAIT_FOR_CONNECTIONS',
]);

export type ComposioSessionRequest = {
  baseUrl: string;
  apiKey: string;
  userId: string;
  /** 限定的应用 slug(gmail、slack…);空 = Composio 项目里启用的全部。 */
  toolkits: string[];
};

function scrub(text: string, apiKey: string): string {
  return apiKey ? text.split(apiKey).join('[key]') : text;
}

/** 建一个会话,拿回它的 MCP 地址。每个 (服务器, user_id) 一个;调用方负责存。 */
export async function createComposioSession(request: ComposioSessionRequest, transport: McpTransport = fetch as unknown as McpTransport): Promise<ComposioSession> {
  const base = request.baseUrl.replace(/\/+$/u, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SESSION_TIMEOUT_MS);
  let response;
  try {
    response = await transport(`${base}/api/v3.1/tool_router/session`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', [COMPOSIO_KEY_HEADER]: request.apiKey },
      body: JSON.stringify({
        user_id: request.userId,
        ...(request.toolkits.length ? { toolkits: request.toolkits } : {}),
        // 让模型自己发起账号连接:工具会回一个授权链接,助手把链接交给人。
        manage_connections: { enable: true },
      }),
      signal: controller.signal,
    });
  } catch (error) {
    throw new Error(`Composio unreachable: ${scrub(error instanceof Error ? error.message : String(error), request.apiKey)}`);
  } finally {
    clearTimeout(timer);
  }
  const text = await response.text();
  if (!response.ok) throw new Error(`Composio answered ${response.status}: ${scrub(text.replace(/\s+/gu, ' ').slice(0, 200), request.apiKey)}`);
  let parsed: { session_id?: unknown; mcp?: { url?: unknown } };
  try { parsed = JSON.parse(text) as typeof parsed; } catch { throw new Error('Composio answered with something that is not JSON'); }
  const sessionId = typeof parsed.session_id === 'string' ? parsed.session_id : '';
  const url = typeof parsed.mcp?.url === 'string' ? parsed.mcp.url : '';
  if (!sessionId || !/^https?:\/\//u.test(url)) throw new Error('Composio session has no MCP url');
  return { sessionId, url, createdAt: Date.now() };
}

/** 会话过期或被删时 Composio 的 MCP 端回 404/410;这时丢掉存着的会话重建一次。 */
export function looksLikeLostSession(error: unknown): boolean {
  return error instanceof Error && /answered (?:404|410)\b/u.test(error.message);
}
