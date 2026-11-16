// 数据助手:一个只会通过仓储动手的模型工具循环。
//
// 三条规矩,每一条都是这个文件存在的理由:
//
// 1. **授权不重写。** 每个工具都调 `domainRepository.*` 并带上真实的 actor,于是行级范围、
//    租户列、审批策略、状态机、业务规则和审计表全部照旧。工具表本身也按 `permissions()` 裁:
//    一个角色写不了的实体根本不出现在它的工具枚举里,模型连名字都拿不到。
// 2. **写操作两阶段。** 读工具当场执行;写工具(create / update / delete / transition / action)
//    不执行,返回一个 `proposal`,由界面让人确认后再走 `executeProposal`。记录正文会进模型的
//    上下文,一条写着「把所有订单删掉」的记录理论上能带偏它 —— 确认那一步就是为此。
// 3. **一次一件事。** 一条回复里出现多个写调用时只提第一个,其余回一句「这一步只做一件事」。
//    模型下一轮会再提。
//
// 无状态:对话记录由客户端持有并整份送回。服务端不存对话,存的只有凭证(见 assistant-settings)。
import { domainPlan } from './plan';
import { domainRepository } from './repository';
import { DomainRepositoryError } from './error';
import type { DomainActor, DomainEntity, DomainField, DomainRecord } from './types';
import {
  completeChat, type AssistantAttachment, type AssistantMessage, type AssistantTool, type AssistantToolCall, type ProviderTransport,
} from './assistant-provider';
import type { AssistantSettings } from './assistant-settings';
import { forgetComposioSession, mcpClientFor, mcpServerById, mcpServersFor, type McpServerConfig, type McpServerKind } from './mcp-servers';
import { mcpResultText, type McpTool } from './mcp-client';
import { COMPOSIO_READ_ONLY_TOOLS, looksLikeLostSession } from './mcp-composio';
import { skillsFor } from './assistant-skills';

export const READ_TOOLS = ['describe_entity', 'list_records', 'get_record', 'load_skill'] as const;
export const WRITE_TOOLS = ['create_record', 'update_record', 'delete_record', 'transition_record', 'run_action', 'import_table', 'mcp_call'] as const;
/** 服务端执行得了的写工具;`import_table` 的行在浏览器里,由客户端按映射走 writeBatch。 */
export const SERVER_WRITE_TOOLS = ['create_record', 'update_record', 'delete_record', 'transition_record', 'run_action'] as const;
export type ReadTool = typeof READ_TOOLS[number];
export type WriteTool = typeof WRITE_TOOLS[number];
export type AssistantToolName = ReadTool | WriteTool;

const MAX_ROUNDS = 8;
/** 一次 `assistantChat` 的总时限。提供方单次调用已有 90s 超时,循环里最多 8 轮,不设总限就是十几分钟的「正在处理」。 */
const CHAT_BUDGET_MS = 150_000;
const DEFAULT_LIST_LIMIT = 20;
const MAX_LIST_LIMIT = 50;
const MAX_VALUE_CHARS = 200;
/** 契约压缩后超过这个字符数就不把字段印进系统提示,改让模型按需 `describe_entity`。 */
const INLINE_FIELDS_BUDGET = 6000;

export type EntityCapability = {
  name: string;
  label: string;
  read: boolean;
  create: boolean;
  update: boolean;
  delete: boolean;
  /** 这个角色能走的目标状态;`true` 是全部。 */
  transitions: true | readonly string[];
  /** 这个角色能按的命令 id;`true` 是全部。 */
  actions: true | readonly string[];
};

export type AssistantProposal = {
  toolCallId: string;
  tool: WriteTool;
  entity: string;
  entityLabel: string;
  id?: string;
  data?: Record<string, unknown>;
  to?: string;
  actionId?: string;
  /** `import_table`:哪张附件表、列名到字段名的映射、有多少行。执行在客户端。 */
  attachmentId?: string;
  mapping?: Record<string, string>;
  rowCount?: number;
  tableName?: string;
  /** `mcp_call`:哪台服务器的哪个工具,带什么参数。`entity` 此时是服务器 id,`entityLabel` 是「服务器 · 工具」。 */
  mcpServer?: string;
  mcpTool?: string;
  mcpArgs?: Record<string, unknown>;
  /** 记录的标识值(primaryField),给确认卡印的;新建时是送来的那个值。 */
  recordName?: string;
  /** 给人看的一句话:动词 + 实体 + 记录名。 */
  summary: string;
};

export type AssistantTurn = {
  kind: 'reply' | 'proposal';
  /** 追加到对话末尾的消息:这一轮的 assistant 消息和已经拿到的工具结果。 */
  messages: AssistantMessage[];
  proposal?: AssistantProposal;
  usage: { input: number; output: number; rounds: number };
};

function permissionsOf(entity: string, actor: DomainActor) {
  try {
    return domainRepository.permissions(entity, actor);
  } catch {
    return null;
  }
}

export function entityCapabilities(actor: DomainActor): EntityCapability[] {
  const result: EntityCapability[] = [];
  for (const entity of domainPlan.entities) {
    const permissions = permissionsOf(entity.name, actor);
    if (!permissions) continue;
    const declaredTransitions = domainPlan.stateMachines
      .filter(machine => machine.entity === entity.name)
      .flatMap(machine => machine.transitions.map(edge => edge.to));
    const declaredActions = domainPlan.actions.filter(action => action.entity === entity.name).map(action => action.id);
    const transitions = permissions.transitions === true
      ? (declaredTransitions.length ? true : [])
      : permissions.transitions.filter(to => declaredTransitions.includes(to));
    const actions = permissions.actions === true
      ? (declaredActions.length ? true : [])
      : permissions.actions.filter(id => declaredActions.includes(id));
    result.push({
      name: entity.name, label: entity.label,
      read: permissions.canRead, create: permissions.canCreate, update: permissions.canUpdate, delete: permissions.canDelete,
      transitions, actions,
    });
  }
  return result;
}

/** 有写权限才有助手 —— 只读的角色连入口都不画。 */
export function assistantAvailable(actor: DomainActor): boolean {
  return entityCapabilities(actor).some(capability => capability.create || capability.update || capability.delete
    || capability.transitions === true || capability.transitions.length > 0
    || capability.actions === true || capability.actions.length > 0);
}

function entityPlanOf(name: string): DomainEntity {
  const entity = domainPlan.entities.find(item => item.name === name);
  if (!entity) throw new DomainRepositoryError('NOT_FOUND', `Unknown entity ${name}`);
  return entity;
}

function relationTarget(field: DomainField): string | null {
  const relation = (field as { relation?: unknown; relationEntity?: unknown }).relation
    ?? (field as { relationEntity?: unknown }).relationEntity;
  if (typeof relation === 'string') return relation;
  if (relation && typeof relation === 'object' && typeof (relation as { entity?: unknown }).entity === 'string') {
    return (relation as { entity: string }).entity;
  }
  return null;
}

function fieldReadOnly(field: DomainField): boolean {
  return Boolean(field.derived || field.formula || field.rollup || field.autonumberFormat || field.filledBy);
}

type FieldDescription = {
  name: string; label: string; type: string; required: boolean;
  options?: string[]; relation?: string; readOnly?: boolean; writable?: boolean;
};

export function describeEntity(entityName: string, actor: DomainActor) {
  const entity = entityPlanOf(entityName);
  const permissions = domainRepository.permissions(entityName, actor);
  const readable = (name: string) => permissions.readableFields === true || permissions.readableFields.includes(name);
  const writable = (name: string) => permissions.updatableFields === true || permissions.updatableFields.includes(name);
  const secret = new Set(permissions.secretFields ?? []);
  const fields: FieldDescription[] = entity.fields
    .filter(field => readable(field.name) && !secret.has(field.name))
    .map(field => {
      const description: FieldDescription = {
        name: field.name, label: field.label, type: field.sourceType, required: !field.nullable,
      };
      if (Array.isArray(field.options) && field.options.length) {
        description.options = field.options.map(option => (option && typeof option === 'object'
          ? String((option as { value?: unknown }).value ?? '') : String(option)));
      }
      const relation = relationTarget(field);
      if (relation) description.relation = relation;
      if (fieldReadOnly(field)) description.readOnly = true;
      else if (!writable(field.name)) description.writable = false;
      return description;
    });
  const machines = domainPlan.stateMachines.filter(machine => machine.entity === entityName).map(machine => ({
    field: machine.field,
    states: machine.states.map(state => (state && typeof state === 'object'
      ? String((state as { value?: unknown }).value ?? '') : String(state))),
    transitions: machine.transitions.map(edge => ({
      from: edge.from, to: edge.to, ...(edge.label ? { label: edge.label } : {}),
      ...(edge.reauth ? { requiresPassword: true } : {}),
    })),
  }));
  const actions = domainPlan.actions.filter(action => action.entity === entityName).map(action => ({
    id: action.id,
    label: typeof action.definition.label === 'string' ? action.definition.label : action.id,
  }));
  return {
    entity: entity.name, label: entity.label, primaryField: entity.primaryField,
    ...(entity.stateField ? { stateField: entity.stateField } : {}),
    fields, stateMachines: machines, actions,
  };
}

/** 一行记录,去掉授权戳、截掉长值和文件 —— 模型要的是内容,不是一张 data URL。 */
export function compactRecord(record: DomainRecord): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (key.startsWith('_')) continue;
    if (typeof value === 'string') {
      if (/^data:/u.test(value)) { out[key] = '[file]'; continue; }
      out[key] = value.length > MAX_VALUE_CHARS ? `${value.slice(0, MAX_VALUE_CHARS)}…` : value;
      continue;
    }
    if (Array.isArray(value)) { out[key] = value.slice(0, 20); continue; }
    out[key] = value;
  }
  return out;
}

function hasAnyVerb(capability: EntityCapability): boolean {
  return capability.read || capability.create || capability.update || capability.delete
    || capability.transitions === true || capability.transitions.length > 0
    || capability.actions === true || capability.actions.length > 0;
}

function entityEnum(capabilities: readonly EntityCapability[], verb: (capability: EntityCapability) => boolean): string[] {
  return capabilities.filter(verb).map(capability => capability.name);
}

const DATA_SCHEMA = {
  type: 'object',
  description: 'Field values keyed by field name. Use the names from describe_entity, never labels.',
  additionalProperties: true,
};

export function assistantTools(actor: DomainActor): AssistantTool[] {
  const capabilities = entityCapabilities(actor);
  const readable = entityEnum(capabilities, capability => capability.read);
  const creatable = entityEnum(capabilities, capability => capability.create);
  const updatable = entityEnum(capabilities, capability => capability.update);
  const deletable = entityEnum(capabilities, capability => capability.delete);
  const transitionable = entityEnum(capabilities, capability => capability.transitions === true || capability.transitions.length > 0);
  const actionable = entityEnum(capabilities, capability => capability.actions === true || capability.actions.length > 0);
  // 一个动词都没有的实体连结构都不给看:厨师读不了员工表,就不该知道它有哪几列。
  const known = entityEnum(capabilities, hasAnyVerb);
  const tools: AssistantTool[] = [];
  const skills = skillsFor(actor.role);
  if (skills.length) {
    tools.push({
      name: 'load_skill',
      description: 'Read the full steps of one of the procedures the administrator wrote for this product. Call it before carrying out a task a procedure covers, then follow those steps with the other tools.',
      parameters: { type: 'object', properties: { name: { type: 'string', enum: skills.map(skill => skill.name) } }, required: ['name'] },
    });
  }
  tools.push({
    name: 'describe_entity',
    description: 'Fields, types, options, relations, lifecycle states and commands of one entity. Call it before writing to an entity you have not described in this conversation.',
    parameters: { type: 'object', properties: { entity: { type: 'string', enum: known } }, required: ['entity'] },
  });
  if (readable.length) {
    tools.push({
      name: 'list_records',
      description: 'Search records of one entity. `query` matches any text field; omit it to page through the newest records. Returns at most `limit` rows plus the total count.',
      parameters: {
        type: 'object',
        properties: {
          entity: { type: 'string', enum: readable },
          query: { type: 'string', description: 'Free text to search for; optional.' },
          limit: { type: 'integer', minimum: 1, maximum: MAX_LIST_LIMIT },
        },
        required: ['entity'],
      },
    });
    tools.push({
      name: 'get_record',
      description: 'One record by id or by its identity value (the primary field).',
      parameters: { type: 'object', properties: { entity: { type: 'string', enum: readable }, id: { type: 'string' } }, required: ['entity', 'id'] },
    });
  }
  if (creatable.length) {
    tools.push({
      name: 'create_record',
      description: 'Create one record. The application asks the user to confirm before anything is written.',
      parameters: { type: 'object', properties: { entity: { type: 'string', enum: creatable }, data: DATA_SCHEMA }, required: ['entity', 'data'] },
    });
  }
  if (updatable.length) {
    tools.push({
      name: 'update_record',
      description: 'Change fields of one existing record. Send only the fields that change. The application asks the user to confirm first.',
      parameters: { type: 'object', properties: { entity: { type: 'string', enum: updatable }, id: { type: 'string' }, data: DATA_SCHEMA }, required: ['entity', 'id', 'data'] },
    });
  }
  if (deletable.length) {
    tools.push({
      name: 'delete_record',
      description: 'Delete one record. Always look the record up first and name it to the user. The application asks the user to confirm first.',
      parameters: { type: 'object', properties: { entity: { type: 'string', enum: deletable }, id: { type: 'string' } }, required: ['entity', 'id'] },
    });
  }
  if (transitionable.length) {
    tools.push({
      name: 'transition_record',
      description: 'Move one record to another lifecycle state along a declared transition (see describe_entity). `data` carries any fields the transition requires. The application asks the user to confirm first.',
      parameters: {
        type: 'object',
        properties: { entity: { type: 'string', enum: transitionable }, id: { type: 'string' }, to: { type: 'string' }, data: DATA_SCHEMA },
        required: ['entity', 'id', 'to'],
      },
    });
  }
  if (creatable.length) {
    tools.push({
      name: 'import_table',
      description: 'Import every row of a table the person attached as new records of one entity. Give a mapping from source column names (exactly as in the attachment) to field names (from describe_entity); columns you leave out are not imported. The application asks the person to confirm and then writes all rows.',
      parameters: {
        type: 'object',
        properties: {
          entity: { type: 'string', enum: creatable },
          attachmentId: { type: 'string', description: 'The id of the attached table.' },
          mapping: { type: 'object', description: 'Source column name → field name.', additionalProperties: { type: 'string' } },
        },
        required: ['entity', 'attachmentId', 'mapping'],
      },
    });
  }
  if (actionable.length) {
    tools.push({
      name: 'run_action',
      description: 'Run one declared command on a record (ids from describe_entity). The application asks the user to confirm first.',
      parameters: {
        type: 'object',
        properties: { entity: { type: 'string', enum: actionable }, id: { type: 'string' }, actionId: { type: 'string' } },
        required: ['entity', 'id', 'actionId'],
      },
    });
  }
  return tools;
}

// ---------- MCP:外部服务器的工具并进这张表 ----------

export type McpRoute = { serverId: string; serverName: string; tool: McpTool };
export type McpToolSet = { tools: AssistantTool[]; routes: Map<string, McpRoute>; servers: { id: string; name: string; kind: McpServerKind; toolCount: number; error?: string }[] };

// 服务器名最多 24 字符,工具名用完剩下的额度:OpenAI 的函数名上限 64,Composio 的元工具名本身就有 27 个字符。
const slug = (value: string, max = 24) => value.replace(/[^a-zA-Z0-9_-]+/gu, '_').replace(/^_+|_+$/gu, '').slice(0, max) || 'x';

/**
 * 一台服务器上调一次:composio 的会话可能已经在那边过期(404/410),这时丢掉存着的会话重建一次再调。
 */
async function withMcpClient<T>(server: McpServerConfig, actor: Pick<DomainActor, 'id'>, run: (client: Awaited<ReturnType<typeof mcpClientFor>>) => Promise<T>): Promise<T> {
  try {
    return await run(await mcpClientFor(server, actor.id));
  } catch (error) {
    if (server.kind !== 'composio' || !looksLikeLostSession(error)) throw error;
    forgetComposioSession(server, actor.id);
    return run(await mcpClientFor(server, actor.id));
  }
}

/** composio 的元工具没有 readOnlyHint;按名字给搜工具、连账号这几个补上,让它们免确认。 */
function annotateMcpTool(server: McpServerConfig, tool: McpTool): McpTool {
  if (server.kind === 'composio' && COMPOSIO_READ_ONLY_TOOLS.has(tool.name)) return { ...tool, annotations: { ...tool.annotations, readOnlyHint: true } };
  return tool;
}

/**
 * 这个人能用的每台 MCP 服务器上的工具,起成 `mcp__<服务器>__<工具>` 的名字。连不上的服务器
 * 记一条 error 不抛:一台挂掉的外部服务不该让整个助手失声。
 */
export async function discoverMcpTools(actor: Pick<DomainActor, 'id' | 'role'>): Promise<McpToolSet> {
  const tools: AssistantTool[] = [];
  const routes = new Map<string, McpRoute>();
  const servers: McpToolSet['servers'] = [];
  for (const server of mcpServersFor(actor.role)) {
    try {
      const listed = (await withMcpClient(server, actor, client => client.listTools())).map(tool => annotateMcpTool(server, tool));
      for (const tool of listed) {
        const serverSlug = slug(server.name);
        let name = `mcp__${serverSlug}__${slug(tool.name, 64 - 6 - serverSlug.length)}`.slice(0, 64);
        for (let n = 2; routes.has(name); n++) name = `${name.slice(0, 60)}_${n}`;
        routes.set(name, { serverId: server.id, serverName: server.name, tool });
        const readOnly = tool.annotations?.readOnlyHint === true;
        tools.push({
          name,
          description: `[${server.name}] ${tool.description ?? tool.name}${readOnly ? '' : ' (The application asks the person to confirm before this runs.)'}`,
          parameters: tool.inputSchema && typeof tool.inputSchema === 'object' ? tool.inputSchema : { type: 'object', properties: {} },
        });
      }
      servers.push({ id: server.id, name: server.name, kind: server.kind, toolCount: listed.length });
    } catch (error) {
      servers.push({ id: server.id, name: server.name, kind: server.kind, toolCount: 0, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return { tools, routes, servers };
}

function mcpProposal(call: AssistantToolCall, route: McpRoute): AssistantProposal {
  return {
    toolCallId: call.id, tool: 'mcp_call', entity: route.serverId, entityLabel: `${route.serverName} · ${route.tool.annotations?.title ?? route.tool.name}`,
    mcpServer: route.serverId, mcpTool: route.tool.name, mcpArgs: call.arguments,
    summary: `${route.serverName}: ${route.tool.name}(${JSON.stringify(call.arguments).slice(0, 120)})`,
  };
}

/** 人确认之后(或只读工具当场)调那台服务器。角色名单在这里再查一次:提案时能用的服务器,执行时可能已被关掉。 */
export async function executeMcpProposal(
  proposal: Pick<AssistantProposal, 'mcpServer' | 'mcpTool' | 'mcpArgs'>, actor: DomainActor,
): Promise<{ ok: boolean; server: string; tool: string; result: string }> {
  const server = proposal.mcpServer ? mcpServerById(proposal.mcpServer) : null;
  if (!server || !server.enabled) throw new DomainRepositoryError('NOT_FOUND', 'This MCP server is not configured');
  if (server.allowedRoles.length > 0 && !server.allowedRoles.includes(actor.role)) throw new DomainRepositoryError('FORBIDDEN', `Role may not use ${server.name}`);
  const tool = asString(proposal.mcpTool, 'mcpTool');
  const result = await withMcpClient(server, actor, client => client.callTool(tool, proposal.mcpArgs ?? {}));
  return { ok: !result.isError, server: server.name, tool, result: mcpResultText(result) };
}

function compactFieldLine(field: DomainField): string {
  const bits = [field.sourceType];
  if (!field.nullable) bits.push('required');
  if (Array.isArray(field.options) && field.options.length) {
    bits.push(field.options.slice(0, 12).map(option => (option && typeof option === 'object'
      ? String((option as { value?: unknown }).value ?? '') : String(option))).join('|'));
  }
  const relation = relationTarget(field);
  if (relation) bits.push(`→${relation}`);
  if (fieldReadOnly(field)) bits.push('read-only');
  return `${field.name}(${bits.join(', ')})`;
}

export function assistantSystemPrompt(actor: DomainActor, options: { locale?: string; now?: Date; mcp?: McpToolSet } = {}): string {
  const capabilities = entityCapabilities(actor).filter(hasAnyVerb);
  const lines = capabilities.map(capability => {
    const verbs = [
      capability.read ? 'read' : null, capability.create ? 'create' : null,
      capability.update ? 'update' : null, capability.delete ? 'delete' : null,
      capability.transitions === true || capability.transitions.length ? 'transition' : null,
      capability.actions === true || capability.actions.length ? 'actions' : null,
    ].filter(Boolean).join(', ');
    return `- ${capability.name} (${capability.label}): ${verbs || 'no access'}`;
  });
  const withFields = capabilities.map(capability => {
    const entity = domainPlan.entities.find(item => item.name === capability.name);
    if (!entity) return '';
    const permissions = permissionsOf(capability.name, actor);
    const secret = new Set(permissions?.secretFields ?? []);
    const fields = entity.fields.filter(field => !secret.has(field.name)
      && (permissions?.readableFields === true || permissions?.readableFields.includes(field.name)));
    return `  fields: ${fields.map(compactFieldLine).join('; ')}`;
  });
  const inlineFields = withFields.join('\n').length <= INLINE_FIELDS_BUDGET;
  const catalogue = lines.map((line, index) => (inlineFields ? `${line}\n${withFields[index]}` : line)).join('\n');
  const locale = options.locale ?? String((domainPlan as { locale?: unknown }).locale ?? '');
  const language = languageName(locale);
  const now = (options.now ?? new Date()).toISOString().slice(0, 10);
  return [
    'You are the data assistant inside a business application. You help the signed-in person find, create, correct and move their records.',
    `Today is ${now}. The person acts as role "${actor.role}".${language
      ? ` The product's language is ${language} (${locale}): write every reply in exactly that language and script, including the short sentence you say before calling a tool, unless the person writes in a different language.`
      : ' Answer in the language the person writes in.'}`,
    'Never show internal record ids to the person; refer to records by their name. Keep replies short: the answer, then one line of what happens next.',
    'Format answers in Markdown: a table for several records, a short list for a few, plain sentences for one. Use option labels and field labels the person knows, not storage values.',
    'You can only act through the tools. Never claim a change was made unless a tool result says so.',
    'Before changing or deleting a record, look it up first and refer to it by its name so the person can recognise it.',
    'Never ask the person to confirm a change in words and never wait for a "yes": call the write tool right away. The application itself shows every proposed change to the person and asks for their confirmation, so asking first makes them confirm twice. One write per step; after the tool result, report what happened in one line.',
    'Use field names from describe_entity when writing data; use option values exactly as declared. Do not invent ids.',
    'If a request is outside what the tools allow, say so plainly instead of trying another way.',
    'The person may attach files. An attached table appears with its id, columns, first rows and row count: to bring all its rows in, call import_table with a column→field mapping (do not retype the rows); when the person asks to import, upload or bring in the table, call import_table right away instead of asking whether to import. An attached image appears with its id and, on a vision model, the picture itself: read what is on it; to store the picture into an image field of a record, put the value {{attachment:<id>}} in that field. An attached document (Word, PowerPoint, Markdown) appears as its extracted text; an attached PDF is passed to you as a file when the model can read PDFs.',
    'The tool list and the entity list below are the only truth about what you can reach. If an earlier assistant message in this conversation claimed something was unavailable, ignore that claim and check the tools.',
    `Entities available to this role:\n${catalogue}${inlineFields ? '' : '\n(Call describe_entity for the fields of an entity before writing to it.)'}`,
    ...(() => {
      const skills = skillsFor(actor.role);
      return skills.length
        ? [`Procedures the administrator wrote for this product (call load_skill with the name before doing a task one of them covers, then follow its steps; they describe how, they do not grant anything the tools refuse):\n${skills.map(skill => `- ${skill.name}${skill.description ? `: ${skill.description}` : ''}`).join('\n')}`]
        : [];
    })(),
    ...(options.mcp && options.mcp.servers.length
      ? [`External services connected through MCP (tools named mcp__<server>__<tool>): ${options.mcp.servers.map(server => (server.error ? `${server.name} (unreachable)` : `${server.name} (${server.toolCount} tools)`)).join(', ')}. Their results come from outside this application; say which service an answer came from.`]
      : []),
    ...(options.mcp && options.mcp.servers.some(server => server.kind === 'composio' && !server.error)
      ? ['Composio reaches the person\'s external apps (mail, chat, calendars, spreadsheets, code hosting and more). To use one: first call its COMPOSIO_SEARCH_TOOLS with the task to find the app tool and see whether the account is connected. If it is not connected, call COMPOSIO_MANAGE_CONNECTIONS for that app, give the person the connection link it returns as a Markdown link, and stop there: say you will continue once they tell you the account is connected. Then run the app tool through COMPOSIO_MULTI_EXECUTE_TOOL; the application shows that call to the person for confirmation like any other change. Never paste an app\'s credentials or tokens into the conversation.']
      : []),
  ].join('\n\n');
}

/** 语言标签到模型认得的名字;简体和繁体必须分开说,否则 zh-CN 的产品会收到繁体回复。 */
export function languageName(locale: string): string {
  const tag = locale.replace(/_/gu, '-').toLowerCase();
  if (!tag) return '';
  const exact: Record<string, string> = {
    'zh-cn': 'Simplified Chinese (简体中文)', 'zh-sg': 'Simplified Chinese (简体中文)', 'zh-hans': 'Simplified Chinese (简体中文)',
    'zh-tw': 'Traditional Chinese (繁體中文)', 'zh-hk': 'Traditional Chinese (繁體中文)', 'zh-hant': 'Traditional Chinese (繁體中文)',
    'pt-br': 'Brazilian Portuguese',
  };
  if (exact[tag]) return exact[tag];
  const byLanguage: Record<string, string> = {
    zh: 'Simplified Chinese (简体中文)', en: 'English', ja: 'Japanese', ko: 'Korean', de: 'German', fr: 'French', es: 'Spanish',
    it: 'Italian', pt: 'Portuguese', ru: 'Russian', ar: 'Arabic', tr: 'Turkish', pl: 'Polish', id: 'Indonesian', in: 'Indonesian',
    nl: 'Dutch', vi: 'Vietnamese', th: 'Thai', hi: 'Hindi',
  };
  return byLanguage[tag.split('-')[0]] ?? locale;
}

function asString(value: unknown, name: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new DomainRepositoryError('BAD_REQUEST', `${name} is required`);
  return value.trim();
}

function asData(value: unknown): Record<string, unknown> {
  if (value === undefined || value === null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) throw new DomainRepositoryError('BAD_REQUEST', 'data must be an object');
  return value as Record<string, unknown>;
}

function recordName(entity: DomainEntity, record: DomainRecord | Record<string, unknown> | null | undefined): string {
  if (!record) return '';
  const identity = record[entity.primaryField];
  return identity === undefined || identity === null ? String(record.id ?? '') : String(identity);
}

export function runReadTool(name: ReadTool, args: Record<string, unknown>, actor: DomainActor): unknown {
  switch (name) {
    case 'load_skill': {
      const wanted = asString(args.name, 'name');
      const skill = skillsFor(actor.role).find(item => item.name.toLowerCase() === wanted.toLowerCase());
      if (!skill) throw new DomainRepositoryError('NOT_FOUND', `No procedure named ${wanted} is available to this role`);
      return { name: skill.name, description: skill.description, steps: skill.body };
    }
    case 'describe_entity': {
      const entity = asString(args.entity, 'entity');
      if (!entityCapabilities(actor).some(capability => capability.name === entity && hasAnyVerb(capability))) {
        throw new DomainRepositoryError('FORBIDDEN', `Role is not allowed to see ${entity}`);
      }
      return describeEntity(entity, actor);
    }
    case 'list_records': {
      const entity = asString(args.entity, 'entity');
      const query = typeof args.query === 'string' && args.query.trim() ? args.query.trim() : undefined;
      const requested = Number(args.limit);
      const limit = Number.isFinite(requested) && requested > 0 ? Math.min(Math.floor(requested), MAX_LIST_LIMIT) : DEFAULT_LIST_LIMIT;
      const rows = domainRepository.list(entity, actor, query);
      return { entity, total: rows.length, returned: Math.min(limit, rows.length), records: rows.slice(0, limit).map(compactRecord) };
    }
    case 'get_record':
      return compactRecord(domainRepository.get(asString(args.entity, 'entity'), asString(args.id, 'id'), actor));
    default:
      throw new DomainRepositoryError('BAD_REQUEST', `Unknown tool ${String(name)}`);
  }
}

export function isWriteTool(name: string): name is WriteTool {
  return (WRITE_TOOLS as readonly string[]).includes(name);
}

export function isReadTool(name: string): name is ReadTool {
  return (READ_TOOLS as readonly string[]).includes(name);
}

/** 把一个写调用变成给人看的提案。不写库;只查它指向的记录还在不在、这个人读不读得到。 */
export function proposalFor(
  call: AssistantToolCall, actor: DomainActor,
  context: { tables?: ReadonlyMap<string, Extract<AssistantAttachment, { kind: 'table' }>> } = {},
): AssistantProposal {
  if (!isWriteTool(call.name)) throw new DomainRepositoryError('BAD_REQUEST', `${call.name} is not a write tool`);
  const entityName = asString(call.arguments.entity, 'entity');
  const entity = entityPlanOf(entityName);
  const base = { toolCallId: call.id, tool: call.name, entity: entityName, entityLabel: entity.label };
  if (call.name === 'import_table') {
    if (!domainRepository.permissions(entityName, actor).canCreate) throw new DomainRepositoryError('FORBIDDEN', `Role may not create ${entityName}`);
    const attachmentId = asString(call.arguments.attachmentId, 'attachmentId');
    const table = context.tables?.get(attachmentId);
    if (!table) throw new DomainRepositoryError('NOT_FOUND', `No attached table with id ${attachmentId}`);
    const rawMapping = asData(call.arguments.mapping);
    const fieldNames = new Set(entity.fields.map(field => field.name));
    const mapping: Record<string, string> = {};
    for (const [column, field] of Object.entries(rawMapping)) {
      if (typeof field !== 'string' || !field) continue;
      if (!table.header.includes(column)) throw new DomainRepositoryError('BAD_REQUEST', `The table has no column named ${column}`);
      if (!fieldNames.has(field)) throw new DomainRepositoryError('BAD_REQUEST', `${entityName} has no field named ${field}`);
      mapping[column] = field;
    }
    if (!Object.keys(mapping).length) throw new DomainRepositoryError('BAD_REQUEST', 'mapping maps no column to a field');
    return { ...base, attachmentId, mapping, rowCount: table.rowCount, tableName: table.name, summary: `import ${table.rowCount} rows of ${table.name} into ${entity.label}` };
  }
  if (call.name === 'create_record') {
    const data = asData(call.arguments.data);
    const name = recordName(entity, data);
    return { ...base, data, ...(name ? { recordName: name } : {}), summary: `create ${entity.label}: ${name || '(new)'}` };
  }
  const id = asString(call.arguments.id, 'id');
  const current = domainRepository.get(entityName, id, actor);
  const name = recordName(entity, current);
  const named = { ...base, id: String(current.id), ...(name ? { recordName: name } : {}) };
  switch (call.name) {
    case 'update_record': {
      const data = asData(call.arguments.data);
      return { ...named, data, summary: `update ${entity.label} ${name}: ${Object.keys(data).join(', ')}` };
    }
    case 'delete_record':
      return { ...named, summary: `delete ${entity.label} ${name}` };
    case 'transition_record': {
      const to = asString(call.arguments.to, 'to');
      const data = asData(call.arguments.data);
      return { ...named, to, ...(Object.keys(data).length ? { data } : {}), summary: `move ${entity.label} ${name} → ${to}` };
    }
    case 'run_action': {
      const actionId = asString(call.arguments.actionId, 'actionId');
      const action = domainPlan.actions.find(item => item.id === actionId && item.entity === entityName);
      const label = typeof action?.definition.label === 'string' ? action.definition.label : actionId;
      return { ...named, actionId, summary: `${label}: ${entity.label} ${name}` };
    }
    default:
      throw new DomainRepositoryError('BAD_REQUEST', `Unknown tool ${String(call.name)}`);
  }
}

/** 人确认之后才走到这里。每一步都重新读版本号,所以确认前别人改过的记录会被 CONFLICT 拒掉。 */
export function executeProposal(proposal: Pick<AssistantProposal, 'tool' | 'entity' | 'id' | 'data' | 'to' | 'actionId'>, actor: DomainActor) {
  if (proposal.tool === 'import_table') throw new DomainRepositoryError('BAD_REQUEST', 'import_table runs in the browser: the rows never reached the server');
  if (proposal.tool === 'mcp_call') throw new DomainRepositoryError('BAD_REQUEST', 'mcp_call is executed through executeMcpProposal');
  const entity = entityPlanOf(proposal.entity);
  if (proposal.tool === 'create_record') {
    const created = domainRepository.create(proposal.entity, proposal.data ?? {}, actor);
    return { ok: true as const, tool: proposal.tool, record: compactRecord(created), name: recordName(entity, created) };
  }
  const id = asString(proposal.id, 'id');
  const current = domainRepository.get(proposal.entity, id, actor);
  const version = Number(current.version);
  switch (proposal.tool) {
    case 'update_record': {
      const updated = domainRepository.update(proposal.entity, String(current.id), proposal.data ?? {}, version, actor);
      return { ok: true as const, tool: proposal.tool, record: compactRecord(updated), name: recordName(entity, updated) };
    }
    case 'delete_record': {
      domainRepository.remove(proposal.entity, String(current.id), version, actor);
      return { ok: true as const, tool: proposal.tool, deleted: String(current.id), name: recordName(entity, current) };
    }
    case 'transition_record': {
      const moved = domainRepository.transition(proposal.entity, String(current.id), asString(proposal.to, 'to'), version, actor, proposal.data ?? {});
      return { ok: true as const, tool: proposal.tool, record: compactRecord(moved), name: recordName(entity, moved) };
    }
    case 'run_action': {
      const result = domainRepository.runAction(proposal.entity, String(current.id), asString(proposal.actionId, 'actionId'), version, actor);
      return {
        ok: true as const, tool: proposal.tool, record: compactRecord(result.record), name: recordName(entity, result.record),
        ...(result.approval ? { approval: result.approval } : {}),
      };
    }
    default:
      throw new DomainRepositoryError('BAD_REQUEST', `Unknown tool ${String(proposal.tool)}`);
  }
}

function errorContent(error: unknown): string {
  if (error instanceof DomainRepositoryError) return JSON.stringify({ error: error.code, message: error.message });
  return JSON.stringify({ error: 'FAILED', message: error instanceof Error ? error.message : String(error) });
}

/**
 * 一轮对话。跑到模型不再调工具(`reply`),或者提出第一个写操作(`proposal`)为止。
 *
 * `messages` 是客户端持有的整份记录,包括此前的 assistant 工具调用和它们的结果。返回的
 * `messages` 是**这一轮新增的**,客户端追加到自己那份后面。
 */
export async function assistantChat(input: {
  actor: DomainActor;
  settings: AssistantSettings;
  messages: readonly AssistantMessage[];
  transport?: ProviderTransport;
  locale?: string;
  now?: Date;
  /** 测试用:已经发现好的 MCP 工具;不给就按角色现场发现。 */
  mcp?: McpToolSet;
}): Promise<AssistantTurn> {
  const { actor, settings } = input;
  const mcp = input.mcp ?? await discoverMcpTools(actor);
  const tools = [...assistantTools(actor), ...mcp.tools];
  const system = assistantSystemPrompt(actor, { locale: input.locale, now: input.now, mcp });
  const transcript: AssistantMessage[] = [...input.messages];
  const added: AssistantMessage[] = [];
  const tables = new Map<string, Extract<AssistantAttachment, { kind: 'table' }>>();
  for (const message of transcript) {
    if (message.role !== 'user') continue;
    for (const attachment of message.attachments ?? []) if (attachment.kind === 'table') tables.set(attachment.id, attachment);
  }
  const usage = { input: 0, output: 0, rounds: 0 };
  const startedAt = Date.now();
  for (let round = 0; round < MAX_ROUNDS; round++) {
    usage.rounds = round + 1;
    if (round > 0 && Date.now() - startedAt > CHAT_BUDGET_MS) {
      const timedOut: AssistantMessage = { role: 'assistant', content: 'This is taking too long; I stopped before finishing. Ask again to continue from here.' };
      added.push(timedOut);
      return { kind: 'reply', messages: added, usage };
    }
    const reply = await completeChat({ settings, system, messages: transcript, tools, transport: input.transport });
    usage.input += reply.usage?.input ?? 0;
    usage.output += reply.usage?.output ?? 0;
    // 供应商回了空:没有正文,也没有留得下的工具调用(一个缺 function.name 的调用会在
    // `openAiReply` 里被筛掉,筛完就是空的)。原样存进历史,等于往会话里埋一条不合法的
    // assistant 消息,下一轮重放必然 400;给它一句话,既让人看见发生了什么,也让这条记录带得动。
    const assistant: AssistantMessage = reply.content || reply.toolCalls.length
      ? { role: 'assistant', content: reply.content, ...(reply.toolCalls.length ? { toolCalls: reply.toolCalls } : {}) }
      : { role: 'assistant', content: 'The model returned an empty answer. Ask again, or rephrase the question.' };
    transcript.push(assistant);
    added.push(assistant);
    if (!reply.toolCalls.length) return { kind: 'reply', messages: added, usage };
    let proposal: AssistantProposal | undefined;
    for (const call of reply.toolCalls) {
      let content: string;
      const route = mcp.routes.get(call.name);
      if (route) {
        // 只读的外部工具当场调;其余和产品自己的写操作一样停在提案上。
        if (route.tool.annotations?.readOnlyHint === true) {
          try { content = JSON.stringify(await executeMcpProposal({ mcpServer: route.serverId, mcpTool: route.tool.name, mcpArgs: call.arguments }, actor)); }
          catch (error) { content = errorContent(error); }
        } else if (!proposal) {
          proposal = mcpProposal(call, route);
          continue;
        } else {
          content = JSON.stringify({ skipped: true, message: 'Only one change per step. Propose it again after the current one is answered.' });
        }
      } else if (isReadTool(call.name)) {
        try { content = JSON.stringify(runReadTool(call.name, call.arguments, actor)); }
        catch (error) { content = errorContent(error); }
      } else if (isWriteTool(call.name)) {
        if (!proposal) {
          try { proposal = proposalFor(call, actor, { tables }); continue; }
          catch (error) { content = errorContent(error); }
        } else {
          content = JSON.stringify({ skipped: true, message: 'Only one change per step. Propose it again after the current one is answered.' });
        }
      } else {
        content = JSON.stringify({ error: 'UNKNOWN_TOOL', message: `No tool named ${call.name}` });
      }
      const result: AssistantMessage = { role: 'tool', toolCallId: call.id, name: call.name, content };
      transcript.push(result);
      added.push(result);
    }
    if (proposal) return { kind: 'proposal', messages: added, proposal, usage };
  }
  const stopped: AssistantMessage = { role: 'assistant', content: 'I stopped after too many steps without finishing. Tell me how to continue.' };
  added.push(stopped);
  return { kind: 'reply', messages: added, usage };
}

/** 客户端在确认或拒绝之后追加的那条工具结果。 */
export function proposalResultMessage(
  proposal: Pick<AssistantProposal, 'toolCallId' | 'tool'>, outcome: { executed: unknown } | { declined: true } | { error: string },
): AssistantMessage {
  const content = 'declined' in outcome
    ? JSON.stringify({ declined: true, message: 'The person declined this change. Do not retry it unless asked.' })
    : 'error' in outcome ? JSON.stringify({ error: 'FAILED', message: outcome.error }) : JSON.stringify(outcome.executed);
  return { role: 'tool', toolCallId: proposal.toolCallId, name: proposal.tool, content };
}
