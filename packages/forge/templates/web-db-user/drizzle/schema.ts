import { int, mysqlTable, text, timestamp, varchar } from "drizzle-orm/mysql-core";

/**
 * Core user table backing auth flow.
 * Extend this file with additional tables as your product grows.
 * Columns use camelCase to match both database fields and generated types.
 */
export const users = mysqlTable("users", {
  /**
   * Surrogate primary key. Auto-incremented numeric value managed by the database.
   * Use this for relations between tables.
   */
  id: int("id").autoincrement().primaryKey(),
  /** Manus OAuth identifier (openId) returned from the OAuth callback. Unique per user. */
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  /**
   * 这个身份的角色。`user`/`admin` 是平台义（`adminProcedure` 只认 `admin`），
   * 但这一列也可以直接存契约里声明的角色 id：`resolveActorRole` 命中声明表就原样直通，
   * 于是「谁是店长」这件事可以由登录承载，而不是只能靠 `MANUS_TEST_PERSONAS` 的演示身份。
   * 曾经的 `mysqlEnum(["user","admin"])` 是唯一挡住这条路的东西 —— 类型上挡住，
   * local-sqlite 适配器读出来时也跟着夹了一次。
   */
  role: varchar("role", { length: 64 }).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

// TODO: Add your tables here