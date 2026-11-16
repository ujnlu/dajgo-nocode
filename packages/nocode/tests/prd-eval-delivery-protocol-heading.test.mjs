import test from 'node:test';
import assert from 'node:assert/strict';
import { prdAccessRoles, sectionsByHeading } from '../scripts/prd-prose.mjs';

// The credential table is under a heading `EVAL_HEADING` did not name.
//
// `prdAccessRoles` is the only reader of the `| 角色 | 登录标识 | 密码 | 预期落点 |` table,
// and everything downstream of it is already wired: `prd-draft.mjs:502` compiles the rows
// into `evalAccess: { passcode, accounts }`, `verify.mjs` / `smoke.mjs` / `preview.mjs`
// read that key, and the server checks the passcode. So when the table is not read, the
// product ships with no sign-in door at all and the stated account cannot log in --
// not because the door is broken, but because nothing ever declared one.
//
// Two things had to be true at once for the table to go unread, and this file pins both:
//
//   1. A request in this family closes with *two* sections about evaluation. The first,
//      「验收场景与评测入口」, matches the heading vocabulary and carries only an unordered
//      list. The second, 「评测交付协议」, carries the table and matched nothing.
//   2. `sectionsByHeading` closes a section at the next heading of the same depth, so the
//      table under the second `##` is not merely last -- it is outside every section the
//      matcher returned.
//
// Keyed on the heading's own vocabulary, never on a role, an address or a passcode: the
// assertions below read whatever the request declares and check that the three columns
// survive, so the same test passes over any request in the family.
const PRD = `# 数字纪念馆

## 9. 验收场景与评测入口
**验收场景**
1. 访客在首页搜索姓名。

**评测专用测试账号**（仅用于评测交付）
- 管理员账号：legacy.admin@example.com
- 密码：LegacyOnly!1999

## 评测交付协议（非业务需求）
以下账号仅用于确定性评测。

登录入口：\`/admin/login\`

| 角色 | 登录标识 | 密码 | 预期落点 | 演示数据 |
|---|---|---|---|---|
| 管理员 | \`eval.admin@memorial.example.test\` | \`EvalOnly!2026\` | \`纪念馆管理仪表盘\` | 逝者、照片、评论 |
`;

test('the section carrying the credential table is one of the sections read', () => {
  const sections = sectionsByHeading(PRD, /(评测交付协议|评测入口)/u);
  const tabled = sections.filter(lines => lines.some(line => /^\|.*\|\s*$/u.test(line.trim())));
  assert.ok(
    tabled.length > 0,
    'a request that prints a pipe table under an evaluation heading must have that table '
    + 'inside one of the returned sections, or no reader can reach it',
  );
});

test('the access contract table is read even when a later heading carries it', () => {
  const roles = prdAccessRoles(PRD);
  assert.ok(
    roles.length > 0,
    'prdAccessRoles returned no role at all, so `evalAccess` compiles to null and the '
    + 'delivered product has no sign-in door for the account the request states',
  );
});

test('the identifier and passcode read back are the ones the table states, not the list above it', () => {
  const roles = prdAccessRoles(PRD);
  const [role] = roles;
  assert.ok(role, 'no role read');
  // The list in §9 states an older account. Reading rows rather than list items is what
  // keeps the table authoritative -- widening the *line* shape instead would have read
  // the superseded address and shipped a door nobody can open.
  assert.match(role.identifier, /@/u, 'the identifier column is the login address');
  assert.ok(
    !role.identifier.startsWith('legacy.'),
    `read \`${role.identifier}\` -- that is the superseded list item, not the table row`,
  );
  assert.ok(role.passcode, 'the passcode column must survive: it is what the server checks');
  assert.ok(role.landing, 'the landing column must survive: it is where the role must open');
});
