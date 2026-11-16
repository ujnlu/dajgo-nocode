// 产品级的 MCP 服务器配置 —— 管理员配,按角色放行,助手把它们的工具并进自己的工具表。
//
// 两种服务器:
// - `http`:任意 Streamable HTTP 的 MCP 地址 + 请求头。
// - `composio`:只存一把 Composio API key;地址是按人建出来的会话(见 `mcp-composio.ts`),
//   存在 `options.sessions` 里,key 是 user_id。
//
// 三条边界:
// - **只有 Streamable HTTP。** stdio 等于让配置的人在产品主机上起任意进程;这个口子不开。
// - **只有管理员(`access: '*'`)能配。** 记录内容会随工具参数流向那台服务器,和模型提供方是
//   同一类外流,配置权要收在同一个人手里。
// - **请求头加密存。** Authorization / x-api-key 之类的值走 `assistant-settings.ts` 同一套密钥
//   材料;读回接口只给出头的名字。
import { randomBytes } from 'node:crypto';
import { domainDatabase } from './database';
import { decryptSecret, encryptSecret } from './assistant-settings';
import { McpClient, type McpTool, type McpTransport } from './mcp-client';
import { COMPOSIO_DEFAULT_BASE_URL, COMPOSIO_KEY_HEADER, createComposioSession, type ComposioScope, type ComposioSession } from './mcp-composio';

export type McpServerKind = 'http' | 'composio';

export type McpServerOptions = {
  /** composio:限定的应用 slug;空 = 全部。 */
  toolkits?: string[];
  /** composio:会话归属 —— 一人一个(默认)还是全产品共用一个。 */
  scope?: ComposioScope;
  /** composio:已建的会话,按 user_id。 */
  sessions?: Record<string, ComposioSession>;
};

export type McpServerConfig = {
  id: string;
  kind: McpServerKind;
  name: string;
  /** http:MCP 地址;composio:REST 的基地址(走代理时改)。 */
  url: string;
  /** 请求头,值为明文;只在服务端内部出现。composio 存的是 `x-api-key`。 */
  headers: Record<string, string>;
  enabled: boolean;
  /** 允许使用这台服务器工具的角色;空数组 = 所有能用助手的角色。 */
  allowedRoles: string[];
  options: McpServerOptions;
  updatedAt: number;
};

export type McpServerView = Omit<McpServerConfig, 'headers' | 'options'> & {
  headerNames: string[];
  toolkits: string[];
  scope: ComposioScope;
  /** composio:已经建了会话的人数(共用时是 0 或 1)。 */
  sessionCount: number;
  stale?: boolean;
};

domainDatabase.exec(`
  CREATE TABLE IF NOT EXISTS manus_assistant_mcp_servers (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    url TEXT NOT NULL,
    headers_ciphertext TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    allowed_roles TEXT NOT NULL DEFAULT '[]',
    updated_at INTEGER NOT NULL
  );
`);
// 第一版没有这两列;老库补上。
{
  const columns = (domainDatabase.prepare('PRAGMA table_info(manus_assistant_mcp_servers)').all() as { name: string }[]).map(column => column.name);
  if (!columns.includes('kind')) domainDatabase.exec(`ALTER TABLE manus_assistant_mcp_servers ADD COLUMN kind TEXT NOT NULL DEFAULT 'http'`);
  if (!columns.includes('options')) domainDatabase.exec(`ALTER TABLE manus_assistant_mcp_servers ADD COLUMN options TEXT NOT NULL DEFAULT '{}'`);
}

type Row = { id: string; kind: string; name: string; url: string; headers_ciphertext: string; enabled: number; allowed_roles: string; options: string; updated_at: number };

function rows(): Row[] {
  return domainDatabase.prepare('SELECT * FROM manus_assistant_mcp_servers ORDER BY updated_at DESC').all() as Row[];
}

function parseRoles(raw: string): string[] {
  try { const parsed = JSON.parse(raw) as unknown; return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : []; }
  catch { return []; }
}

function parseOptions(raw: string): McpServerOptions {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const source = parsed as Record<string, unknown>;
    const options: McpServerOptions = {};
    if (Array.isArray(source.toolkits)) options.toolkits = source.toolkits.filter((item): item is string => typeof item === 'string');
    if (source.scope === 'account' || source.scope === 'product') options.scope = source.scope;
    if (source.sessions && typeof source.sessions === 'object') {
      const sessions: Record<string, ComposioSession> = {};
      for (const [userId, session] of Object.entries(source.sessions as Record<string, unknown>)) {
        const candidate = session as Partial<ComposioSession> | null;
        if (candidate && typeof candidate.sessionId === 'string' && typeof candidate.url === 'string') {
          sessions[userId] = { sessionId: candidate.sessionId, url: candidate.url, createdAt: typeof candidate.createdAt === 'number' ? candidate.createdAt : 0 };
        }
      }
      options.sessions = sessions;
    }
    return options;
  } catch { return {}; }
}

function headersOf(row: Row): Record<string, string> | null {
  const plain = decryptSecret(row.headers_ciphertext);
  if (plain === null) return null;
  try { const parsed = JSON.parse(plain) as unknown; return parsed && typeof parsed === 'object' ? parsed as Record<string, string> : {}; }
  catch { return {}; }
}

const kindOf = (row: Row): McpServerKind => (row.kind === 'composio' ? 'composio' : 'http');

function toConfig(row: Row): McpServerConfig | null {
  const headers = headersOf(row);
  if (headers === null) return null;
  return { id: row.id, kind: kindOf(row), name: row.name, url: row.url, headers, enabled: row.enabled === 1, allowedRoles: parseRoles(row.allowed_roles), options: parseOptions(row.options), updatedAt: row.updated_at };
}

function toView(row: Row): McpServerView {
  const headers = headersOf(row);
  const options = parseOptions(row.options);
  return {
    id: row.id, kind: kindOf(row), name: row.name, url: row.url, enabled: row.enabled === 1, allowedRoles: parseRoles(row.allowed_roles), updatedAt: row.updated_at,
    headerNames: Object.keys(headers ?? {}), toolkits: options.toolkits ?? [], scope: options.scope ?? 'account',
    sessionCount: Object.keys(options.sessions ?? {}).length,
    ...(headers === null ? { stale: true } : {}),
  };
}

export function listMcpServers(): McpServerView[] {
  return rows().map(toView);
}

/** 用户在表单里写的 `gmail, slack` → 规整的 slug 列表。 */
export function normaliseToolkits(input: readonly string[] | string | undefined): string[] {
  const raw = typeof input === 'string' ? input.split(/[,\s，、]+/u) : input ?? [];
  return [...new Set(raw.map(item => item.trim().toLowerCase().replace(/[^a-z0-9_-]/gu, '')).filter(Boolean))];
}

export function saveMcpServer(input: {
  id?: string; kind?: McpServerKind; name: string; url?: string; headers?: Record<string, string>;
  /** composio:API key;不送 = 沿用已存的。 */
  apiKey?: string;
  toolkits?: readonly string[] | string; scope?: ComposioScope;
  enabled?: boolean; allowedRoles?: string[];
}): McpServerView {
  const existing = input.id ? rows().find(row => row.id === input.id) : undefined;
  if (input.id && !existing) throw new Error('No such MCP server');
  const kind: McpServerKind = input.kind ?? (existing ? kindOf(existing) : 'http');
  const previousOptions = existing ? parseOptions(existing.options) : {};
  let headers: Record<string, string>;
  let url: string;
  const options: McpServerOptions = {};
  if (kind === 'composio') {
    const key = input.apiKey?.trim() ?? '';
    const stored = existing ? headersOf(existing) ?? {} : {};
    headers = key ? { [COMPOSIO_KEY_HEADER]: key } : stored;
    if (!headers[COMPOSIO_KEY_HEADER]) throw new Error('Composio needs an API key');
    url = (input.url?.trim() || existing?.url || COMPOSIO_DEFAULT_BASE_URL).replace(/\/+$/u, '');
    options.toolkits = input.toolkits === undefined ? previousOptions.toolkits ?? [] : normaliseToolkits(input.toolkits);
    options.scope = input.scope ?? previousOptions.scope ?? 'account';
    // 会话绑定 key、地址、应用范围和归属;其中任何一样变了,存着的会话就作废。
    const unchanged = existing && kindOf(existing) === 'composio' && !key && url === existing.url
      && JSON.stringify(options.toolkits) === JSON.stringify(previousOptions.toolkits ?? []) && options.scope === (previousOptions.scope ?? 'account');
    options.sessions = unchanged ? previousOptions.sessions ?? {} : {};
  } else {
    url = (input.url ?? '').trim();
    if (!/^https?:\/\/\S+$/u.test(url)) throw new Error('An MCP server needs an http(s) URL');
    // 没送 headers = 沿用已存的;送了(哪怕空对象)= 整个替换。
    headers = input.headers ?? (existing ? headersOf(existing) ?? {} : {});
  }
  const id = existing?.id ?? randomBytes(8).toString('hex');
  const updatedAt = Date.now();
  domainDatabase.prepare(`
    INSERT INTO manus_assistant_mcp_servers (id, kind, name, url, headers_ciphertext, enabled, allowed_roles, options, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET kind = excluded.kind, name = excluded.name, url = excluded.url, headers_ciphertext = excluded.headers_ciphertext,
      enabled = excluded.enabled, allowed_roles = excluded.allowed_roles, options = excluded.options, updated_at = excluded.updated_at
  `).run(id, kind, input.name.trim(), url, encryptSecret(JSON.stringify(headers)), input.enabled === false ? 0 : 1,
    JSON.stringify(input.allowedRoles ?? []), JSON.stringify(options), updatedAt);
  forgetMcpClient(id);
  return toView(rows().find(row => row.id === id)!);
}

export function deleteMcpServer(id: string): void {
  domainDatabase.prepare('DELETE FROM manus_assistant_mcp_servers WHERE id = ?').run(id);
  forgetMcpClient(id);
}

/** 这个角色此刻能用的服务器:启用的,且角色在名单里(名单为空 = 都能用)。 */
export function mcpServersFor(role: string): McpServerConfig[] {
  return rows().map(toConfig).filter((config): config is McpServerConfig => Boolean(config))
    .filter(config => config.enabled && (config.allowedRoles.length === 0 || config.allowedRoles.includes(role)));
}

export function mcpServerById(id: string): McpServerConfig | null {
  const row = rows().find(item => item.id === id);
  return row ? toConfig(row) : null;
}

// 每台服务器(composio 是每台服务器的每个人)一个客户端,会话 id 在里面;连不上或配置改了就丢掉重连。
const clients = new Map<string, McpClient>();
let transportOverride: McpTransport | null = null;

/** 测试用:把 fetch 换成内存里的 JSON-RPC 处理器(Composio 的 REST 建会话也走它)。 */
export function setMcpTransportForTests(transport: McpTransport | null): void {
  transportOverride = transport;
  clients.clear();
}

/** composio:会话挂在哪个 user_id 名下。 */
export function composioUserId(server: McpServerConfig, accountId: string): string {
  return server.options.scope === 'product' ? 'product' : accountId;
}

function writeSessions(serverId: string, sessions: Record<string, ComposioSession>): void {
  const row = rows().find(item => item.id === serverId);
  if (!row) return;
  const options = { ...parseOptions(row.options), sessions };
  domainDatabase.prepare('UPDATE manus_assistant_mcp_servers SET options = ? WHERE id = ?').run(JSON.stringify(options), serverId);
}

async function composioSessionFor(server: McpServerConfig, accountId: string): Promise<ComposioSession> {
  const userId = composioUserId(server, accountId);
  // 调用方手里的配置可能是丢掉会话之前读的;以库里此刻的为准。
  const stored = (mcpServerById(server.id) ?? server).options.sessions?.[userId];
  if (stored) return stored;
  const session = await createComposioSession({
    baseUrl: server.url, apiKey: server.headers[COMPOSIO_KEY_HEADER] ?? '', userId, toolkits: server.options.toolkits ?? [],
  }, transportOverride ?? undefined);
  // 存的时候重读一遍:同一台服务器别的人可能刚建完自己的。
  const fresh = mcpServerById(server.id);
  writeSessions(server.id, { ...(fresh?.options.sessions ?? {}), [userId]: session });
  return session;
}

/** 这个人调这台服务器用的客户端。composio 会按需建会话,所以是异步的。 */
export async function mcpClientFor(server: McpServerConfig, accountId: string): Promise<McpClient> {
  const key = server.kind === 'composio' ? `${server.id}:${composioUserId(server, accountId)}` : server.id;
  let client = clients.get(key);
  if (!client) {
    const endpoint = server.kind === 'composio'
      ? { url: (await composioSessionFor(server, accountId)).url, headers: { [COMPOSIO_KEY_HEADER]: server.headers[COMPOSIO_KEY_HEADER] ?? '' } }
      : { url: server.url, headers: server.headers };
    client = new McpClient(endpoint, transportOverride ?? undefined);
    clients.set(key, client);
  }
  return client;
}

/** composio:丢掉这个人存着的会话(Composio 那边 404 了),下次调用重建。 */
export function forgetComposioSession(server: McpServerConfig, accountId: string): void {
  const userId = composioUserId(server, accountId);
  clients.delete(`${server.id}:${userId}`);
  const fresh = mcpServerById(server.id);
  const sessions = { ...(fresh?.options.sessions ?? {}) };
  delete sessions[userId];
  writeSessions(server.id, sessions);
}

export function forgetMcpClient(id: string): void {
  for (const key of [...clients.keys()]) if (key === id || key.startsWith(`${id}:`)) clients.delete(key);
}

/** 「测试连接」:连上并列出工具,不缓存会话(composio 会为发起测试的人建一个临时会话)。 */
export async function probeMcpServer(
  server: Pick<McpServerConfig, 'url' | 'headers'> & { kind?: McpServerKind; toolkits?: readonly string[] },
  accountId = 'probe',
): Promise<{ ok: true; tools: McpTool[] } | { ok: false; error: string }> {
  try {
    const endpoint = server.kind === 'composio'
      ? {
        url: (await createComposioSession({ baseUrl: server.url || COMPOSIO_DEFAULT_BASE_URL, apiKey: server.headers[COMPOSIO_KEY_HEADER] ?? '', userId: accountId, toolkits: normaliseToolkits(server.toolkits) }, transportOverride ?? undefined)).url,
        headers: { [COMPOSIO_KEY_HEADER]: server.headers[COMPOSIO_KEY_HEADER] ?? '' },
      }
      : { url: server.url, headers: server.headers };
    const client = new McpClient(endpoint, transportOverride ?? undefined);
    return { ok: true, tools: await client.listTools() };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
