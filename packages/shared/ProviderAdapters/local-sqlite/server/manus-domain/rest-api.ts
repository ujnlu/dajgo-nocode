// 对外的 REST 接口 —— `/api/v1/<entity>`,Bearer API key 当身份,一切走 `domainRepository`。
//
// 这层薄得刻意:它只做「HTTP ↔ 仓储调用」的翻译。授权、审批、状态机、字段级收窄、审计、
// 工作流都在仓储里,REST 一条都不重做,也一条都绕不过 —— 一把绑了 `member` 的 key 在这里
// 看到的正好是 `member` 在页面上看到的。
//
// 请求先被折成 `RestRequest`(方法、路径、头、查询、正文)再处理,`registerRestApiRoutes` 只是
// 把 Express 的 req/res 翻成这个形状 —— 测试直接调 `handleRestRequest`,不起服务。
//
// 错误统一是 `{ error: { code, message } }`;状态码按仓储的错误码映射,限流是 429 加 Retry-After。
import { randomUUID } from 'node:crypto';
import { consumeRateToken, resolveApiKey, type ApiKeyView } from './api-keys';
import { demoPersonaTenants } from './demo-seed';
import { DomainRepositoryError } from './error';
import { domainPlan } from './plan';
import { domainRepository } from './repository';
import type { DomainActor, DomainEntity, DomainField } from './types';

export const REST_BASE_PATH = '/api/v1';
const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 200;

export type RestRequest = {
  method: string;
  /** 完整路径,如 `/api/v1/Task/abc`;查询串另给。 */
  path: string;
  headers: Record<string, string | string[] | undefined>;
  query: Record<string, string | string[] | undefined>;
  body?: unknown;
};

export type RestResponse = {
  status: number;
  headers: Record<string, string>;
  body: unknown;
};

class RestError extends Error {
  readonly status: number;
  readonly code: string;
  readonly headers: Record<string, string>;
  constructor(status: number, code: string, message: string, headers: Record<string, string> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.headers = headers;
  }
}

const STATUS_BY_CODE: Record<string, number> = {
  BAD_REQUEST: 400, UNAUTHORIZED: 401, FORBIDDEN: 403, NOT_FOUND: 404, CONFLICT: 409,
  PRECONDITION_FAILED: 412, UNPROCESSABLE_CONTENT: 422, TOO_MANY_REQUESTS: 429, INTERNAL_SERVER_ERROR: 500,
};

function headerValue(headers: RestRequest['headers'], name: string): string | undefined {
  const raw = headers[name] ?? headers[name.toLowerCase()];
  return Array.isArray(raw) ? raw[0] : raw;
}

function queryValue(query: RestRequest['query'], name: string): string | undefined {
  const raw = query[name];
  return Array.isArray(raw) ? raw[0] : raw;
}

/** 一把 key 的身份:id 带着 key 的 id(行级归属按它算),角色是 key 绑的,租户按演示身份表补。 */
export function actorForApiKey(key: Pick<ApiKeyView, 'id' | 'role'>): DomainActor {
  const tenantId = demoPersonaTenants.get(key.role);
  return { id: `api-key:${key.id}`, role: key.role, ...(tenantId ? { tenantId } : {}) };
}

function authenticate(request: RestRequest, now: number): { key: ApiKeyView; actor: DomainActor; rate: Record<string, string> } {
  const authorization = headerValue(request.headers, 'authorization') ?? '';
  const bearer = /^Bearer\s+(\S+)$/iu.exec(authorization)?.[1];
  if (!bearer) throw new RestError(401, 'UNAUTHORIZED', 'Send an API key as `Authorization: Bearer <key>`', { 'WWW-Authenticate': 'Bearer' });
  const resolved = resolveApiKey(bearer, now);
  if (!resolved.ok) {
    const message = resolved.reason === 'expired' ? 'This API key has expired'
      : resolved.reason === 'disabled' ? 'This API key is disabled' : 'Unknown API key';
    throw new RestError(401, 'UNAUTHORIZED', message, { 'WWW-Authenticate': 'Bearer' });
  }
  const decision = consumeRateToken(resolved.key, now);
  const rate = { 'X-RateLimit-Limit': String(decision.limit), 'X-RateLimit-Remaining': String(decision.remaining) };
  if (!decision.allowed) {
    const seconds = Math.max(1, Math.ceil(decision.retryAfterMs / 1000));
    throw new RestError(429, 'TOO_MANY_REQUESTS', `Rate limit of ${decision.limit} requests per minute reached; retry in ${seconds}s`, { ...rate, 'Retry-After': String(seconds) });
  }
  return { key: resolved.key, actor: actorForApiKey(resolved.key), rate };
}

function entityByName(name: string): DomainEntity {
  const entity = domainPlan.entities.find(candidate => candidate.name === name);
  if (!entity) throw new RestError(404, 'ENTITY_NOT_FOUND', `No entity named ${name}; GET ${REST_BASE_PATH} lists the available ones`);
  return entity;
}

function objectBody(request: RestRequest): Record<string, unknown> {
  const body = request.body;
  if (body === undefined || body === null || body === '') return {};
  if (typeof body !== 'object' || Array.isArray(body)) throw new RestError(400, 'BAD_REQUEST', 'The request body must be a JSON object');
  return body as Record<string, unknown>;
}

/** 写操作要带版本(乐观锁)。正文 `version`、`If-Match` 头都认;都没有就读一次当前版本。 */
function expectedVersionFor(request: RestRequest, body: Record<string, unknown>, entity: string, id: string, actor: DomainActor): number {
  const fromBody = body.version ?? body.expectedVersion;
  const fromHeader = headerValue(request.headers, 'if-match')?.replace(/^W\//u, '').replace(/"/gu, '');
  const candidate = fromBody !== undefined ? Number(fromBody) : fromHeader !== undefined ? Number(fromHeader) : NaN;
  if (Number.isInteger(candidate) && candidate >= 1) return candidate;
  if (fromBody !== undefined || fromHeader !== undefined) throw new RestError(400, 'BAD_REQUEST', 'version must be a positive integer');
  return Number(domainRepository.get(entity, id, actor).version);
}

function withoutVersion(body: Record<string, unknown>): Record<string, unknown> {
  const { version: _version, expectedVersion: _expected, ...rest } = body;
  return rest;
}

function encodeCursor(offset: number): string {
  return Buffer.from(String(offset), 'utf8').toString('base64url');
}

function decodeCursor(cursor: string | undefined): number {
  if (!cursor) return 0;
  const offset = Number(Buffer.from(cursor, 'base64url').toString('utf8'));
  if (!Number.isInteger(offset) || offset < 0) throw new RestError(400, 'BAD_REQUEST', 'cursor is not one this API issued');
  return offset;
}

function equalsFilter(value: unknown, wanted: string): boolean {
  if (Array.isArray(value)) return value.some(item => equalsFilter(item, wanted));
  if (value === null || value === undefined) return wanted === '' || wanted === 'null';
  if (typeof value === 'boolean') return String(value) === wanted;
  if (typeof value === 'number') return String(value) === wanted || Number(wanted) === value;
  return String(value) === wanted;
}

function listRecords(request: RestRequest, entity: DomainEntity, actor: DomainActor): unknown {
  const query = request.query;
  const search = queryValue(query, 'q') ?? queryValue(query, 'query');
  const limitRaw = queryValue(query, 'limit');
  const limit = limitRaw === undefined ? DEFAULT_PAGE_SIZE : Number(limitRaw);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) throw new RestError(400, 'BAD_REQUEST', `limit must be an integer between 1 and ${MAX_PAGE_SIZE}`);
  const pageRaw = queryValue(query, 'page');
  let offset = decodeCursor(queryValue(query, 'cursor'));
  if (pageRaw !== undefined) {
    const page = Number(pageRaw);
    if (!Number.isInteger(page) || page < 1) throw new RestError(400, 'BAD_REQUEST', 'page must be a positive integer');
    offset = (page - 1) * limit;
  }
  const declared = new Set(entity.fields.map(field => field.name));
  const filters = Object.entries(query)
    .map(([name, raw]) => {
      const key = /^filter\[(.+)\]$/u.exec(name)?.[1] ?? name;
      return [key, Array.isArray(raw) ? raw[0] : raw] as const;
    })
    .filter(([key, value]) => (declared.has(key) || key === 'id') && typeof value === 'string');
  const all = domainRepository.list(entity.name, actor, search);
  const filtered = filters.length === 0 ? all : all.filter(record => filters.every(([key, value]) => equalsFilter(record[key], value as string)));
  const data = filtered.slice(offset, offset + limit);
  const nextOffset = offset + limit;
  return {
    data,
    page: {
      limit,
      offset,
      total: filtered.length,
      nextCursor: nextOffset < filtered.length ? encodeCursor(nextOffset) : null,
    },
  };
}

// —— OpenAPI ————————————————————————————————————————————————————————————————

function schemaOf(field: DomainField): Record<string, unknown> {
  const base: Record<string, unknown> = { description: field.label };
  if (field.nullable) base.nullable = true;
  if (Array.isArray(field.options) && field.options.length > 0) {
    const values = field.options.map(option => (option && typeof option === 'object' && 'value' in (option as object)) ? (option as { value: unknown }).value : option);
    return { ...base, type: 'string', enum: values };
  }
  switch (field.logicalType) {
    case 'number': case 'integer': case 'decimal': case 'currency': case 'percent':
      return { ...base, type: 'number' };
    case 'boolean':
      return { ...base, type: 'boolean' };
    case 'date':
      return { ...base, type: 'string', format: 'date' };
    case 'datetime': case 'timestamp':
      return { ...base, type: 'string', format: 'date-time' };
    case 'array': case 'list':
      return { ...base, type: 'array', items: { type: 'string' } };
    case 'object': case 'json':
      return { ...base, type: 'object' };
    default:
      return { ...base, type: 'string', ...(field.sourceType === 'relation' && typeof field.relation === 'string' ? { 'x-relation': field.relation } : {}) };
  }
}

function transitionsOf(entity: DomainEntity): { to: string; from: string[]; label?: string }[] {
  return domainPlan.stateMachines
    .filter(machine => machine.entity === entity.name)
    .flatMap(machine => machine.transitions.map(transition => ({ to: transition.to, from: transition.from, ...(transition.label ? { label: transition.label } : {}) })));
}

function actionsOf(entity: DomainEntity): { id: string; label?: string }[] {
  return domainPlan.actions
    .filter(action => action.entity === entity.name)
    .map(action => ({ id: action.id, ...(typeof action.definition.label === 'string' ? { label: action.definition.label } : {}) }));
}

const ERROR_SCHEMA = { type: 'object', properties: { error: { type: 'object', properties: { code: { type: 'string' }, message: { type: 'string' } }, required: ['code', 'message'] } } };

/** 简版 OpenAPI 3:每个实体的字段、动词、可走的转移与动作。够生成客户端,不追求覆盖每条约束。 */
export function restOpenApiDocument(): Record<string, unknown> {
  const productName = typeof domainPlan.name === 'string' ? domainPlan.name : typeof (domainPlan.app as { name?: unknown } | undefined)?.name === 'string' ? String((domainPlan.app as { name: string }).name) : 'Product';
  const schemas: Record<string, unknown> = { Error: ERROR_SCHEMA };
  const paths: Record<string, unknown> = {};
  const errorResponses = {
    '400': { description: 'Bad request', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
    '401': { description: 'Missing, unknown, disabled or expired API key' },
    '403': { description: 'The key’s role is not allowed to do this' },
    '404': { description: 'Not found' },
    '409': { description: 'Version conflict: the record changed since you read it' },
    '429': { description: 'Rate limit reached; see Retry-After' },
  };
  for (const entity of domainPlan.entities) {
    const properties: Record<string, unknown> = {
      id: { type: 'string', readOnly: true }, version: { type: 'integer', readOnly: true },
      createdAt: { type: 'integer', readOnly: true }, updatedAt: { type: 'integer', readOnly: true },
    };
    const writable: Record<string, unknown> = {};
    const required: string[] = [];
    for (const field of entity.fields) {
      properties[field.name] = schemaOf(field);
      if (field.derived) continue;
      writable[field.name] = schemaOf(field);
      if (!field.nullable && field.default === undefined && !field.assignedOnCreate) required.push(field.name);
    }
    schemas[entity.name] = { type: 'object', description: entity.label, properties };
    schemas[`${entity.name}Input`] = { type: 'object', properties: writable, ...(required.length ? { required } : {}) };
    const ref = { $ref: `#/components/schemas/${entity.name}` };
    const inputRef = { $ref: `#/components/schemas/${entity.name}Input` };
    const json = (schema: unknown) => ({ 'application/json': { schema } });
    const tag = entity.label;
    const filterParameters = entity.fields.map(field => ({ name: field.name, in: 'query', required: false, schema: { type: 'string' }, description: `Equals filter on ${field.label}` }));
    paths[`${REST_BASE_PATH}/${entity.name}`] = {
      get: {
        tags: [tag], summary: `List ${entity.label}`,
        parameters: [
          { name: 'q', in: 'query', required: false, schema: { type: 'string' }, description: 'Full-text search over the declared fields' },
          { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: MAX_PAGE_SIZE, default: DEFAULT_PAGE_SIZE } },
          { name: 'cursor', in: 'query', required: false, schema: { type: 'string' }, description: 'Opaque cursor from the previous page' },
          { name: 'page', in: 'query', required: false, schema: { type: 'integer', minimum: 1 }, description: 'Page number, an alternative to cursor' },
          ...filterParameters,
        ],
        responses: { '200': { description: 'A page of records', content: json({ type: 'object', properties: { data: { type: 'array', items: ref }, page: { type: 'object', properties: { limit: { type: 'integer' }, offset: { type: 'integer' }, total: { type: 'integer' }, nextCursor: { type: 'string', nullable: true } } } } }) }, ...errorResponses },
      },
      post: {
        tags: [tag], summary: `Create ${entity.label}`,
        requestBody: { required: true, content: json(inputRef) },
        responses: { '201': { description: 'Created', content: json({ type: 'object', properties: { data: ref } }) }, ...errorResponses },
      },
    };
    const idParameter = { name: 'id', in: 'path', required: true, schema: { type: 'string' } };
    paths[`${REST_BASE_PATH}/${entity.name}/{id}`] = {
      get: { tags: [tag], summary: `Read one ${entity.label}`, parameters: [idParameter], responses: { '200': { description: 'The record', content: json({ type: 'object', properties: { data: ref } }) }, ...errorResponses } },
      patch: {
        tags: [tag], summary: `Update ${entity.label}`, parameters: [idParameter],
        requestBody: { required: true, content: json({ allOf: [inputRef, { type: 'object', properties: { version: { type: 'integer', description: 'The version you read; omitted = current' } } }] }) },
        responses: { '200': { description: 'Updated', content: json({ type: 'object', properties: { data: ref } }) }, ...errorResponses },
      },
      delete: { tags: [tag], summary: `Delete ${entity.label}`, parameters: [idParameter, { name: 'version', in: 'query', required: false, schema: { type: 'integer' } }], responses: { '200': { description: 'Deleted', content: json({ type: 'object', properties: { data: { type: 'object', properties: { id: { type: 'string' }, deleted: { type: 'boolean' } } } } }) }, ...errorResponses } },
    };
    const transitions = transitionsOf(entity);
    if (transitions.length > 0) {
      paths[`${REST_BASE_PATH}/${entity.name}/{id}/transition`] = {
        post: {
          tags: [tag], summary: `Move ${entity.label} to another state`, parameters: [idParameter],
          description: `Declared transitions: ${transitions.map(transition => `${transition.from.join('|')} → ${transition.to}`).join('; ')}`,
          requestBody: { required: true, content: json({ type: 'object', required: ['to'], properties: { to: { type: 'string', enum: [...new Set(transitions.map(transition => transition.to))] }, version: { type: 'integer' }, data: { type: 'object', description: 'Fields the transition requires' } } }) },
          responses: { '200': { description: 'Moved', content: json({ type: 'object', properties: { data: ref } }) }, ...errorResponses },
        },
      };
    }
    for (const action of actionsOf(entity)) {
      paths[`${REST_BASE_PATH}/${entity.name}/{id}/actions/${action.id}`] = {
        post: {
          tags: [tag], summary: action.label ? `${action.label} (${action.id})` : `Run ${action.id}`, parameters: [idParameter],
          requestBody: { required: false, content: json({ type: 'object', properties: { version: { type: 'integer' } } }) },
          responses: { '200': { description: 'Ran', content: json({ type: 'object', properties: { data: ref, approval: { type: 'object' } } }) }, ...errorResponses },
        },
      };
    }
  }
  return {
    openapi: '3.0.3',
    info: { title: `${productName} REST API`, version: '1', description: 'Authenticate with `Authorization: Bearer <api key>`. A key acts as the role it was issued for; the same authorization, approvals and audit apply as in the product itself.' },
    servers: [{ url: '/' }],
    components: { securitySchemes: { apiKey: { type: 'http', scheme: 'bearer' } }, schemas },
    security: [{ apiKey: [] }],
    paths,
  };
}

/** `GET /api/v1` 的正文:实体目录 + 内嵌的 OpenAPI 文档地址。 */
export function restCatalogue(): Record<string, unknown> {
  return {
    version: 1,
    openapi: `${REST_BASE_PATH}/openapi.json`,
    entities: domainPlan.entities.map(entity => ({
      name: entity.name, label: entity.label, primaryField: entity.primaryField,
      ...(entity.stateField ? { stateField: entity.stateField } : {}),
      path: `${REST_BASE_PATH}/${entity.name}`,
      fields: entity.fields.map(field => ({ name: field.name, label: field.label, type: field.logicalType, required: !field.nullable, ...(field.derived ? { derived: true } : {}) })),
      transitions: transitionsOf(entity),
      actions: actionsOf(entity),
    })),
  };
}

// —— 分发 ————————————————————————————————————————————————————————————————————

function respond(status: number, body: unknown, headers: Record<string, string> = {}): RestResponse {
  return { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers }, body };
}

function failure(error: unknown, extra: Record<string, string> = {}): RestResponse {
  if (error instanceof RestError) return respond(error.status, { error: { code: error.code, message: error.message } }, { ...extra, ...error.headers });
  if (error instanceof DomainRepositoryError) {
    const status = STATUS_BY_CODE[String(error.code)] ?? 400;
    return respond(status, { error: { code: String(error.code), message: error.message } }, extra);
  }
  const message = error instanceof Error ? error.message : String(error);
  return respond(500, { error: { code: 'INTERNAL_SERVER_ERROR', message } }, extra);
}

export async function handleRestRequest(request: RestRequest, now = Date.now()): Promise<RestResponse> {
  const method = request.method.toUpperCase();
  const pathname = request.path.split('?')[0].replace(/\/+$/u, '') || '/';
  if (pathname !== REST_BASE_PATH && !pathname.startsWith(`${REST_BASE_PATH}/`)) {
    return respond(404, { error: { code: 'NOT_FOUND', message: `Nothing is served at ${pathname}` } });
  }
  const segments = pathname.slice(REST_BASE_PATH.length).split('/').filter(Boolean).map(segment => decodeURIComponent(segment));
  // 目录与 OpenAPI 文档是公开的:它们只描述契约,不带数据。
  if (segments.length === 0 || (segments.length === 1 && segments[0] === 'openapi.json')) {
    if (method !== 'GET') return respond(405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'Only GET is served here' } }, { Allow: 'GET' });
    return respond(200, segments.length === 0 ? restCatalogue() : restOpenApiDocument());
  }
  let rate: Record<string, string> = {};
  try {
    const auth = authenticate(request, now);
    rate = auth.rate;
    const actor = auth.actor;
    const entity = entityByName(segments[0]);
    const [, id, verb, actionId] = segments;
    if (segments.length === 1) {
      if (method === 'GET') return respond(200, listRecords(request, entity, actor), rate);
      if (method === 'POST') {
        const record = domainRepository.create(entity.name, withoutVersion(objectBody(request)), actor);
        return respond(201, { data: record }, { ...rate, Location: `${REST_BASE_PATH}/${entity.name}/${record.id}` });
      }
      return respond(405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'Use GET to list or POST to create' } }, { ...rate, Allow: 'GET, POST' });
    }
    if (segments.length === 2) {
      if (method === 'GET') return respond(200, { data: domainRepository.get(entity.name, id, actor) }, rate);
      if (method === 'PATCH' || method === 'PUT') {
        const body = objectBody(request);
        const version = expectedVersionFor(request, body, entity.name, id, actor);
        return respond(200, { data: domainRepository.update(entity.name, id, withoutVersion(body), version, actor) }, rate);
      }
      if (method === 'DELETE') {
        const body = objectBody(request);
        const fromQuery = queryValue(request.query, 'version');
        const version = expectedVersionFor(request, fromQuery !== undefined ? { ...body, version: fromQuery } : body, entity.name, id, actor);
        domainRepository.remove(entity.name, id, version, actor);
        return respond(200, { data: { id, deleted: true } }, rate);
      }
      return respond(405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'Use GET, PATCH or DELETE on a record' } }, { ...rate, Allow: 'GET, PATCH, PUT, DELETE' });
    }
    if (method !== 'POST') return respond(405, { error: { code: 'METHOD_NOT_ALLOWED', message: 'Transitions and actions are POST' } }, { ...rate, Allow: 'POST' });
    if (segments.length === 3 && verb === 'transition') {
      const body = objectBody(request);
      const to = typeof body.to === 'string' ? body.to.trim() : '';
      if (!to) throw new RestError(400, 'BAD_REQUEST', 'Body must carry `to`: the target state');
      const version = expectedVersionFor(request, body, entity.name, id, actor);
      const data = body.data && typeof body.data === 'object' && !Array.isArray(body.data) ? body.data as Record<string, unknown> : {};
      const idempotencyKey = headerValue(request.headers, 'idempotency-key') ?? randomUUID();
      return respond(200, { data: domainRepository.transition(entity.name, id, to, version, actor, data, idempotencyKey) }, rate);
    }
    if (segments.length === 4 && verb === 'actions' && actionId) {
      const body = objectBody(request);
      const version = expectedVersionFor(request, body, entity.name, id, actor);
      const idempotencyKey = headerValue(request.headers, 'idempotency-key') ?? randomUUID();
      const result = domainRepository.runAction(entity.name, id, actionId, version, actor, idempotencyKey);
      return respond(200, { data: result.record, ...(result.approval ? { approval: result.approval } : {}), ...(result.navigateTo ? { navigateTo: result.navigateTo } : {}) }, rate);
    }
    throw new RestError(404, 'NOT_FOUND', `No route ${method} ${pathname}; see ${REST_BASE_PATH}/openapi.json`);
  } catch (error) {
    return failure(error, rate);
  }
}

type ExpressLike = {
  all(path: string, handler: (req: ExpressRequestLike, res: ExpressResponseLike) => void): unknown;
};
type ExpressRequestLike = {
  method: string;
  path: string;
  originalUrl?: string;
  headers: Record<string, string | string[] | undefined>;
  query: Record<string, unknown>;
  body?: unknown;
};
type ExpressResponseLike = {
  status(code: number): ExpressResponseLike;
  setHeader(name: string, value: string): unknown;
  json(body: unknown): unknown;
};

function flattenQuery(query: Record<string, unknown>): RestRequest['query'] {
  const out: RestRequest['query'] = {};
  for (const [key, value] of Object.entries(query)) {
    if (typeof value === 'string') out[key] = value;
    else if (Array.isArray(value)) out[key] = value.filter((item): item is string => typeof item === 'string');
    else if (value && typeof value === 'object') {
      // `qs` 会把 `filter[status]=done` 解析成 `{ filter: { status: 'done' } }`;拍平回原来的键。
      for (const [inner, innerValue] of Object.entries(value as Record<string, unknown>)) {
        if (typeof innerValue === 'string') out[`${key}[${inner}]`] = innerValue;
      }
    }
  }
  return out;
}

/** 挂到 Express 上。JSON 正文由模板的 `express.json()` 先解析好。 */
export function registerRestApiRoutes(app: import('express').Express): void {
  const handler = async (req: ExpressRequestLike, res: ExpressResponseLike) => {
    const path = (req.originalUrl ?? req.path).split('?')[0];
    const response = await handleRestRequest({ method: req.method, path, headers: req.headers, query: flattenQuery(req.query), body: req.body });
    for (const [name, value] of Object.entries(response.headers)) res.setHeader(name, value);
    res.status(response.status).json(response.body);
  };
  const mount = app as unknown as ExpressLike;
  mount.all(REST_BASE_PATH, (req, res) => { void handler(req, res); });
  mount.all(`${REST_BASE_PATH}/*`, (req, res) => { void handler(req, res); });
}
