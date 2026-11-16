// 行级收窄声明了,而没有人能满足它 —— 那一页开局必然全空。
//
// `record.<字段> == user.subjectId` 这类授权按 `actor.subjectId` / `actor.subjectIdentity`
// 比对(`actor-subject.ts` 两个键都认)。这两个值只有在**登录身份绑定到一条主体记录**时才
// 存在:契约里由角色的 `subject: { entity, roleField }` 声明,由 `evalAccess.accounts[].subject`
// 或该主体实体上的登录标识把具体那一行绑上去。
//
// 缺了这一环,表达式对每一行都为假。实测:一份四角色的事件管理产品声明了
// `record.assignee == user.subjectId`,三个评测账号登进去看到的是 **0 条记录** —— 而
// 每一道静态门都是绿的:授权写得完全正确,只是没有任何身份能满足它。评审看到的是空页面。
//
// 这道门问的是那一问:**谁来当这个 subject**。它不检查表达式对不对(那是授权作者的事),
// 只检查「声明了按主体收窄的角色,有没有一条路让登录身份绑上主体」。
const SUBJECT_REFERENCE = /\brecord\.[A-Za-z_][A-Za-z0-9_]*\s*==\s*user\.subjectId\b/u;

/** 一个角色的授权里,有没有按主体收窄的表达式。 */
export function rolesNarrowedBySubject(payload) {
  const app = payload?.app ?? payload ?? {};
  const roles = app.roles?.roles ?? app.roles ?? {};
  const out = [];
  for (const [id, definition] of Object.entries(roles)) {
    if (!definition || typeof definition !== 'object') continue;
    const grants = definition.entities ?? definition.grants ?? {};
    const narrowed = Object.entries(grants)
      .filter(([, grant]) => typeof grant?.read === 'string' && SUBJECT_REFERENCE.test(grant.read))
      .map(([entity]) => entity);
    // `scope: 'own'` 走的是 `_ownerId`,不是主体 —— 它有自己的失效方式,不归这道门管。
    if (narrowed.length) out.push({ role: id, entities: narrowed, hasSubject: Boolean(definition.subject?.entity) });
  }
  return out;
}

/** 评测账号里,哪些角色被绑到了一条具体的主体记录。 */
export function accountsBoundToSubject(payload) {
  const app = payload?.app ?? payload ?? {};
  const accounts = app.evalAccess?.accounts ?? [];
  const bound = new Set();
  for (const account of accounts) {
    if (account?.subject?.entity && account?.subject?.id) bound.add(String(account.role ?? ''));
  }
  return bound;
}

export const SUBJECT_BINDING_CODE = 'NOCODE_SUBJECT_BINDING_MISSING';
export const SUBJECT_BINDING_ESCAPE_FLAG = '--allow-unbound-subject';

export function subjectBindingFinding(payload, { allowUnboundSubject = false } = {}) {
  if (allowUnboundSubject) return null;
  const narrowed = rolesNarrowedBySubject(payload);
  if (!narrowed.length) return null;
  const bound = accountsBoundToSubject(payload);
  // 两条路都算数:账号显式绑了一条主体记录,或者角色声明了 `subject` 让运行时自己解析。
  const stranded = narrowed.filter(row => !row.hasSubject && !bound.has(row.role));
  if (!stranded.length) return null;
  return {
    severity: 'block',
    code: SUBJECT_BINDING_CODE,
    detail: `${stranded.length} 个角色按主体收窄了读授权`
      + `(${stranded.map(r => `${r.role}→${r.entities.join('/')}`).join('、')})，`
      + '而没有任何一条路把登录身份绑到一条主体记录上。',
    why: '`record.<字段> == user.subjectId` 按 `actor.subjectId` / `actor.subjectIdentity` 比对，'
      + '这两个值只在登录身份绑定到一条主体记录时才存在。缺了这一环，表达式对**每一行**都为假：'
      + '不是拒绝，是空列表。一次实测里，一份四角色产品的三个评测账号登进去各看到 0 条记录，'
      + '而授权本身写得完全正确 —— 每一道静态门都绿着，评审看到的是三张空页面。',
    fix: '两条路，任选其一：在角色上声明 `"subject": { "entity": "<主体实体>", "roleField": "<角色列>" }`，'
      + '让运行时按登录账号解析出那一行；或者在 `evalAccess.accounts[]` 上写 '
      + '`"subject": { "entity": "<主体实体>", "id": "<那条种子记录的 id>" }`，把账号钉到一条记录。'
      + '**不要靠删掉收窄来让页面有内容** —— 那把「只看自己的」换成了「看所有人的」，'
      + `是另一个方向的错。确实要全员可见就把 read 写成 \`true\`，那是一个决定；`
      + `本轮不做行级隔离就用 \`${SUBJECT_BINDING_ESCAPE_FLAG}\` 重跑。`,
    roles: stranded,
  };
}
