// A request that describes a surface with no login, against a contract where every
// role has one.
//
// The resolver deliberately refuses to build two applications from inferred cues:
// `hybrid` doubles the scaffold, the batches, the browser pass and the release, and a
// request that merely mentions an admin screen beside a public one is one application
// with an authorized role. That reading is right, and it has a second half nothing
// checked -- whether the pack it landed on actually declares that role.
//
// Half the catalog does: 210 of 416 packs name a visitor, guest, customer or member.
// The other half is pure back-office, and landing there drops the public product in
// silence. Measured on a digital-memorial request whose public half was most of the
// product -- search, the per-person memorial page, visitor submissions, candles and
// flowers. It resolved to `tob/digital-memorial-operations`, whose roles are `admin`
// and `content_manager`, and scaffolded eight administrative Views and no public one.
//
// `coverage` and `REQUEST_GAP` were both reporting at the time. Neither could say
// this: they list business nouns the contract has no home for, and "the public half
// of this product has no role" is not a noun. It is a condition, and a decidable one.

const PUBLIC_ROLE = /visitor|public|guest|anonymous|customer|member|subscriber|client|访客|公众|游客|用户|会员|顾客/iu;

// What the request says about who may see it. Deliberately narrow: a product that
// merely has customers is not one with an anonymous surface, and the point of this
// check is the surface, not the audience.
const PUBLIC_SURFACE = [
  /无需登录|不需要登录|免登录|不用登录|无须登录/u,
  /公开(?:访问|浏览|页面|区域|展示)/u,
  /公众(?:访客|用户|可以)/u,
  /访客(?:可以|无需|不需|区域|端)/u,
  /任何人(?:都)?(?:可以|能)/u,
  /对外(?:公开|开放)/u,
  /\bno[- ]login\b/iu,
  /\bpublic(?:ly)?[- ](?:accessible|facing|browsable|visible)\b/iu,
  /\bwithout (?:an? )?(?:account|login|signing in)\b/iu,
  /\banonymous (?:visitor|user|access)/iu,
  // A submission surface for people who have no account: a candidate application portal,
  // a sign-up entry, a visitor submission. 「候选人自助投递门户（Web Form）」 was a P0 row of
  // an HR request that resolved to `tob/hr-core-operations`; nothing above matched it, the
  // brief said nothing, and the delivered product had no way for a candidate to apply. The
  // subject is what makes it public: 会员自助预约 is a signed-in member and is not listed.
  // Measured: 0 of the 46 request-corpus prompts fire; 3 of the 101 PRDs do, all of them
  // public (申请入口, 访客提交 ×2 — one of them the memorial request this file opens with).
  /(?:候选人|求职者|应聘者|访客|公众|外部人员|外部用户)(?:自助)?(?:投递|报名|申请|提交|登记)/u,
  /(?:投递|报名|申请)(?:门户|入口|页面)/u,
  /(?:对外|公开)(?:表单|投递|报名)/u,
  /\bweb\s*form\b/iu,
];

export function requestsPublicSurface(prompt) {
  const text = String(prompt ?? '');
  return PUBLIC_SURFACE.filter(pattern => pattern.test(text)).map(pattern => {
    const match = pattern.exec(text);
    return match ? match[0] : null;
  }).filter(Boolean);
}

// A role anyone can hold. Three ways a contract can say so, because packs say it
// three ways: the role's own name, an open access policy, or a View that declares it
// needs no auth.
export function publicRoles({ roles = [], views = [], accessPolicy = null }) {
  const named = roles
    .filter(role => PUBLIC_ROLE.test(`${role.id ?? ''} ${role.label ?? ''}`))
    .map(role => role.id ?? role.label);
  const openViews = views
    .filter(view => view.authRequired === false || view.adminOnly === false)
    .map(view => view.id);
  return {
    roles: named,
    openViews,
    openPolicy: accessPolicy === 'open' || accessPolicy === 'public',
    any: named.length > 0 || openViews.length > 0 || accessPolicy === 'open' || accessPolicy === 'public',
  };
}

// The gap, or nothing. Returned rather than warned so the caller decides where it
// goes, and phrased as a condition with a named fix rather than as a list of words
// to think about -- `REQUEST_GAP` already does the second thing, and a run that gets
// two lists of candidates reads neither.
export function publicSurfaceGap({ prompt, roles = [], views = [], accessPolicy = null }) {
  const signals = requestsPublicSurface(prompt);
  if (signals.length === 0) return null;
  const found = publicRoles({ roles, views, accessPolicy });
  if (found.any) return null;
  const roleNames = roles.map(role => role.id ?? role.label).filter(Boolean);
  return {
    signals,
    roles: roleNames,
    reason: `The request describes a surface with no login (${signals.join('、')}), and none of `
      + `the ${roleNames.length} role(s) this contract declares is a public one`
      + `${roleNames.length > 0 ? `: ${roleNames.join(', ')}` : ''}. `
      + 'Every View is behind a login, so the public half of this product has nowhere to live.',
    decide:
      'If the product really is administrative only, ignore this. If it has a public '
      + 'side, `forge extend <root> --stdin` with a role for it — `{"roles": {"visitor": '
      + '{"label": "…", "entities": {"<Entity>": {"read": true, "create": false, '
      + '"update": false, "delete": false}}}}}` — and the Views it reaches, each with '
      + '`roles: ["visitor"]`. Do it before you author pages: a public page written '
      + 'against an admin-only contract renders for nobody.',
    // 这两条是照上面做完之后**仍然打不开**的两个原因，各被实测撞过一次。
    //
    // 一份理发店预约系统按上面的建议加了 `visitor` 角色、给每张公开 View 标了
    // `roles: ["visitor"]`，然后匿名读任何实体仍然是 `UNAUTHORIZED` —— 建议是对的，但不完整。
    alsoRequired: [
      // `domain-plan.mjs` 的 `hasPublicReader` 第一行就是 `if (audience !== 'toc') return false`。
      // 门挡多宽（`evalAccess.scope`）由契约形状推导，而推导的前提是这一位：一个 `tob` 受众
      // 加一个 visitor 角色，推出来仍然是 `scope: "all"`，公开半边整个消失。
      // 一个公开面 + 一个登录后台是**一个 toc 产品**，不是 tob 产品加一个角色。
      '`audience: "toc"` on the payload. The door\'s width is derived from the contract\'s '
      + 'shape, and `hasPublicReader` returns false outright on a `tob` audience — so a visitor '
      + 'role on a `tob` contract still compiles to `evalAccess.scope: "all"` and the public half '
      + 'stays shut. A public face plus a signed-in back office is one *toc* product.',
      // 公开面最常见的形状是「可提交、不可读」：预约、报名、联系表单、投稿、工单提交。
      // 上面模板里的 `create: false` 只适合纯浏览的公开面。
      'If the public side *submits* — a booking, an application, a contact form — give it '
      + '`create: true` and leave `read` off. A stranger should be able to file one and not read '
      + 'everybody else\'s: the create form renders from the entity\'s declared fields, so it '
      + 'does not need a read grant, and granting read instead publishes every submitter\'s '
      + 'name and phone number.',
    ],
  };
}
