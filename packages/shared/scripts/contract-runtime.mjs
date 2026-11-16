import { readFile } from 'node:fs/promises';
import path from 'node:path';

// Thirteen spellings of one question, across seven files: `appDefinition?.audience`,
// `appDefinition.app.audience`, `app.audience`, `contract?.audience`. Two of those read
// different places, so a contract that carries its audience on `app` answered one check
// and not its neighbour -- which is how a consumer product kept getting an operator's
// module directory, and how a marker rule meant for ToB reached a ToC page.
//
// A contract may carry the audience at either level. This is the only place that has to
// know that.
export function contractAudience(contract) {
  return contract?.app?.audience ?? contract?.audience ?? null;
}

export function consumerFacing(contract) {
  return contractAudience(contract) === 'toc';
}

function declaredRoleEntries(rolePolicy) {
  const source = rolePolicy?.roles ?? rolePolicy ?? {};
  if (Array.isArray(source)) {
    return source
      .map(role => typeof role === 'string'
        ? { id: role, label: role }
        : { id: role?.id ?? role?.name ?? role?.value, label: role?.label ?? role?.name ?? role?.id })
      .filter(role => role.id);
  }
  return Object.entries(source)
    .filter(([id]) => !['accessPolicy', 'defaultRole', 'roles'].includes(id))
    .map(([id, role]) => ({
      id,
      label: typeof role === 'object' && role !== null ? (role.label ?? id) : id,
    }));
}

export function contractRequiresRoleSwitcher(app) {
  const declaredRoles = declaredRoleEntries(app?.roles);
  if (declaredRoles.length <= 1) return false;
  if (app?.auth?.loginRequired === true || (app?.views ?? []).some(view => view.type === 'LoginView')) {
    return true;
  }
  if ((app?.entities ?? []).length > 0) return true;
  const roleIds = declaredRoles.map(role => role.id);
  const navigation = app?.navigation ?? [];
  if (navigation.length === 0) return true;
  const navigationIsUniversal = navigation.every(item => {
    const roles = item.roles ?? [];
    return roles.length === 0 || roleIds.every(roleId => roles.includes(roleId));
  });
  const viewsAreUniversal = (app?.views ?? []).every(view => {
    const roles = view.roles ?? [];
    return roles.length === 0 || roleIds.every(roleId => roles.includes(roleId));
  });
  return !(navigationIsUniversal && viewsAreUniversal);
}

export async function readCompiledNavigation(root, shell) {
  shell ??= await readFile(path.join(root, 'client/src/App.tsx'), 'utf8').catch(() => '');
  if (!/\bCONTRACT\.navigation\b/u.test(shell)) return null;
  const source = await readFile(path.join(root, 'client/src/contract.ts'), 'utf8').catch(() => '');
  const literal = /AppContract\s*=\s*(\{[\s\S]*?\n\})\s*as const;/u.exec(source)?.[1];
  if (!literal) return null;
  try {
    const { navigation } = JSON.parse(literal);
    return Array.isArray(navigation) ? navigation : null;
  } catch {
    return null;
  }
}
