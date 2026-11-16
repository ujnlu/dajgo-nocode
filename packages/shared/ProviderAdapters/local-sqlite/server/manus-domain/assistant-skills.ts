// 助手技能:管理员写给这个产品的操作规程,模型按需读、照着做。
//
// 为什么要有它:系统提示只知道实体、字段和授权,不知道「月底结账先把已上菜的订单全部结账,
// 再把桌台翻台,最后导出当月订单」这种店里的规矩。规矩写在这里,模型在系统提示里只看到
// 名字和一句描述,做某件规程覆盖的事之前调 `load_skill` 读全文 —— 不把所有规程都塞进每一轮。
//
// 边界:技能是**说明**不是**授权**。规程里写的每一步仍然走原来的工具和授权检查,
// 写不了的照样写不了;它改变的是模型怎么组织步骤,不是它能碰什么。
import { randomBytes } from 'node:crypto';
import { domainDatabase } from './database';

export type AssistantSkill = {
  id: string;
  name: string;
  /** 一句话:什么时候该用它。进系统提示。 */
  description: string;
  /** 全文:步骤、判断、注意事项。只在 load_skill 时给模型。 */
  body: string;
  enabled: boolean;
  /** 允许看到并使用它的角色;空 = 所有能用助手的角色。 */
  allowedRoles: string[];
  updatedAt: number;
};

export const SKILL_LIMITS = { name: 80, description: 300, body: 20_000 } as const;

domainDatabase.exec(`
  CREATE TABLE IF NOT EXISTS manus_assistant_skills (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    allowed_roles TEXT NOT NULL DEFAULT '[]',
    updated_at INTEGER NOT NULL
  );
`);

type Row = { id: string; name: string; description: string; body: string; enabled: number; allowed_roles: string; updated_at: number };

function parseRoles(raw: string): string[] {
  try { const parsed = JSON.parse(raw) as unknown; return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : []; }
  catch { return []; }
}

const toSkill = (row: Row): AssistantSkill => ({
  id: row.id, name: row.name, description: row.description, body: row.body, enabled: row.enabled === 1, allowedRoles: parseRoles(row.allowed_roles), updatedAt: row.updated_at,
});

export function listAssistantSkills(): AssistantSkill[] {
  return (domainDatabase.prepare('SELECT * FROM manus_assistant_skills ORDER BY name COLLATE NOCASE').all() as Row[]).map(toSkill);
}

/** 这个角色此刻能用的技能:启用的,且角色在名单里(名单为空 = 都能用)。 */
export function skillsFor(role: string): AssistantSkill[] {
  return listAssistantSkills().filter(skill => skill.enabled && (skill.allowedRoles.length === 0 || skill.allowedRoles.includes(role)));
}

export function saveAssistantSkill(input: { id?: string; name: string; description?: string; body: string; enabled?: boolean; allowedRoles?: string[] }): AssistantSkill {
  const name = input.name.trim();
  const description = (input.description ?? '').trim();
  const body = input.body.trim();
  if (!name) throw new Error('A skill needs a name');
  if (name.length > SKILL_LIMITS.name) throw new Error(`Skill name is longer than ${SKILL_LIMITS.name} characters`);
  if (description.length > SKILL_LIMITS.description) throw new Error(`Skill description is longer than ${SKILL_LIMITS.description} characters`);
  if (!body) throw new Error('A skill needs its steps');
  if (body.length > SKILL_LIMITS.body) throw new Error(`Skill body is longer than ${SKILL_LIMITS.body} characters`);
  const existing = input.id ? listAssistantSkills().find(skill => skill.id === input.id) : undefined;
  if (input.id && !existing) throw new Error('No such skill');
  // 名字是模型调用时的键,产品内必须唯一。
  if (listAssistantSkills().some(skill => skill.name.toLowerCase() === name.toLowerCase() && skill.id !== existing?.id)) throw new Error(`A skill named ${name} already exists`);
  const id = existing?.id ?? randomBytes(8).toString('hex');
  const updatedAt = Date.now();
  domainDatabase.prepare(`
    INSERT INTO manus_assistant_skills (id, name, description, body, enabled, allowed_roles, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET name = excluded.name, description = excluded.description, body = excluded.body,
      enabled = excluded.enabled, allowed_roles = excluded.allowed_roles, updated_at = excluded.updated_at
  `).run(id, name, description, body, input.enabled === false ? 0 : 1, JSON.stringify(input.allowedRoles ?? existing?.allowedRoles ?? []), updatedAt);
  return { id, name, description, body, enabled: input.enabled !== false, allowedRoles: input.allowedRoles ?? existing?.allowedRoles ?? [], updatedAt };
}

export function deleteAssistantSkill(id: string): void {
  domainDatabase.prepare('DELETE FROM manus_assistant_skills WHERE id = ?').run(id);
}
