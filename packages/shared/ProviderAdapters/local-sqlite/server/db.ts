import type { InsertUser, User } from '../drizzle/schema';
import { domainDatabase } from './manus-domain/database';

domainDatabase.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    open_id TEXT NOT NULL UNIQUE,
    name TEXT,
    email TEXT,
    login_method TEXT,
    role TEXT NOT NULL DEFAULT 'user',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    last_signed_in INTEGER NOT NULL
  );
`);

export async function getDb() {
  return domainDatabase;
}

// 已经在库里的那一行是权威的，调用方只送来它这次知道的字段。
//
// 早先每一列都无条件写成 `excluded.<列>`，而 `InsertUser` 的字段全是可选的：
// `authenticateRequest` 在每个已登录请求的末尾调一次 `upsertUser({ openId, lastSignedIn })`，
// 只为盖一个时间戳。实测（登录写入 name/email/loginMethod/role 之后发一次普通请求）：
// 三个文本列全部变成 NULL，role 被 `?? 'user'` 重置 —— 登录那一刻刚写进去的姓名，
// 在下一个请求就没了，分配好的角色也一样。MySQL 版（`templates/web-db-user/server/db.ts`）
// 一直是「undefined 就不碰这一列」，两个适配器在这件事上分了岔，nocode 走的恰好是错的那个。
export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) throw new Error('User openId is required for upsert');
  const now = Date.now();

  // 没有显式 role 时，只有 `OWNER_OPEN_ID` 能提权，且只在这一行第一次被插入时 ——
  // 与 MySQL 版同义。冲突分支里不重算它：提权是一次性的授予，不是每次登录复评的判断。
  const ownerOpenId = process.env.OWNER_OPEN_ID ?? '';
  const insertRole = user.role ?? (ownerOpenId && user.openId === ownerOpenId ? 'admin' : 'user');

  // 冲突时更新的，只有这次真的送来的列。
  const updates = ['updated_at = excluded.updated_at'];
  if (user.name !== undefined) updates.push('name = excluded.name');
  if (user.email !== undefined) updates.push('email = excluded.email');
  if (user.loginMethod !== undefined) updates.push('login_method = excluded.login_method');
  if (user.role !== undefined) updates.push('role = excluded.role');
  if (user.lastSignedIn !== undefined) updates.push('last_signed_in = excluded.last_signed_in');

  domainDatabase
    .prepare(`
      INSERT INTO users (open_id, name, email, login_method, role, created_at, updated_at, last_signed_in)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(open_id) DO UPDATE SET
        ${updates.join(',\n        ')}
    `)
    .run(
      user.openId,
      user.name ?? null,
      user.email ?? null,
      user.loginMethod ?? null,
      insertRole,
      now,
      now,
      user.lastSignedIn?.getTime() ?? now,
    );
}

export async function getUserByOpenId(openId: string): Promise<User | undefined> {
  const row = domainDatabase.prepare('SELECT * FROM users WHERE open_id = ?').get(openId) as
    | Record<string, unknown>
    | undefined;
  if (!row) return undefined;
  return {
    id: Number(row.id),
    openId: String(row.open_id),
    name: row.name === null ? null : String(row.name),
    email: row.email === null ? null : String(row.email),
    loginMethod: row.login_method === null ? null : String(row.login_method),
    // 契约角色直通。`manus-domain/actor-role.ts` 的 `resolveActorRole` 早就支持
    // 「值等于契约声明的某个角色就用它」，是这里把它夹回了两个值，于是店长/教练这类
    // 契约角色永远到不了 actor —— 真实登录的用户只可能是 user 或 admin，多角色产品
    // 只能靠 `MANUS_TEST_PERSONAS` 的演示身份，那扇门 `npm start` 是不开的。
    role: typeof row.role === 'string' && row.role.length > 0 ? row.role : 'user',
    createdAt: new Date(Number(row.created_at)),
    updatedAt: new Date(Number(row.updated_at)),
    lastSignedIn: new Date(Number(row.last_signed_in)),
  };
}
