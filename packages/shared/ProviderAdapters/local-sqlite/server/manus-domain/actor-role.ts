/**
 * 没有身份提供方时的那个身份 —— 现在站在种子行真正留下的位置上。
 *
 * 两个字面量各自都是「一个稳定的值」，也各自都是「不等于任何一行」的值：种子行的租户是
 * `TAITING-SH` 这类由数据决定的标识，归属在 personas 打开时被认领成 `persona-<role>`，
 * 而这里发的是 `local-demo` / `local-demo-tenant`。于是 `record.tenantId == user.tenantId`
 * 和 `record.ownerId == user.id` 这两类按行授权对每一行都为假 —— 不带 persona 头打开产品，
 * 每张列表都是空的，换成 `persona-super_admin:super_admin` 又全都有数据。交付评审就是这么
 * 读到的：一个「所有页面都能打开、没有一页有内容」的产品，而每一道静态门都是绿的。
 *
 * 调用方传的是这批种子行自己算出来的归属与租户（见 demo-seed 的 `demoDefaultOwners` /
 * `demoPersonaTenants`）。传不进来就退回原来的字面量：多数产品既不分租户也不按行归属，
 * 那两个值本来就没人比较。给的仍然是身份，不是特权 —— 角色照旧是 `localDemoRole`。
 */
export function resolveLocalDemoActor(
  role: string,
  seeded: { ownerId?: string | null; tenantId?: string | null } = {},
) {
  return {
    id: seeded.ownerId || 'local-demo',
    role,
    tenantId: seeded.tenantId || 'local-demo-tenant',
  };
}

export function resolveActorRole(
  sourceRole: string,
  declaredRoles: readonly string[],
  defaultRole: string,
  contractAdministratorRole: string,
) {
  if (declaredRoles.includes(sourceRole)) return sourceRole;
  return sourceRole === 'admin' ? contractAdministratorRole : defaultRole;
}

export function resolveContractAdministratorRole(
  policies: ReadonlyArray<{
    kind: string;
    id: string;
    definition: Record<string, unknown>;
  }>,
  defaultRole: string,
) {
  return (
    policies.find(policy => policy.kind === 'role' && policy.definition.access === '*')?.id ??
    defaultRole
  );
}

export function resolveTestPersona(raw: string, declaredRoles: readonly string[]) {
  const [id, role, tenantId] = raw.split(':');
  if (!id || !role || !declaredRoles.includes(role)) return null;
  return { id, role, ...(tenantId ? { tenantId } : {}) };
}
