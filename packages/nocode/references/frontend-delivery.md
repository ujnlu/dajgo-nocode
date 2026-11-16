# Client-only manifest

> **Owns:** The `frontend-only` manifest: schema, the finite view kinds and routes, the shared financial-ledger data contract, role split, what `dist/` claims.
> **Read when:** `brief` has run and `delivery` validated a `frontend-only` DeliveryDecision, before `derive --frontend-manifest`.
> **Never:** Never add app-specific routes or executable strings, claim React/TypeScript/Vite or a backend, or read its gates as a score or security boundary.

Use only after a validated `frontend-only` [DeliveryDecision](delivery-decision.md).
`derive <root> --frontend-manifest <file>` saves the manifest with its request and
decision hashes. Changed requests, decisions or manifest contents require re-derive
and scaffold. A stale frontend manifest cannot override a server decision.

This is a finite financial-record workspace renderer, not an arbitrary-code hook.
Do not add app-specific routes or executable strings. Expand unsupported capability
families in the shared renderer with regression evidence.

```json
{
  "schemaVersion": 1,
  "id": "team-spending-demo",
  "name": "Team spending",
  "shortName": "Team",
  "locale": "zh-CN",
  "groupLabel": "团队",
  "recordLabel": "支出",
  "roles": ["owner", "admin", "member"],
  "views": [{"path":"/dashboard","title":"概览","kind":"dashboard","icon":"grid"}],
  "seed": {
    "groups": [], "users": [], "records": [], "categories": [], "vendors": [],
    "budgets": [], "notifications": [], "activities": [], "invitations": [],
    "settings": {"largePurchase":200}
  }
}
```

Supported view kinds: dashboard, records, scan, paste, reports, budgets, categories,
vendors, members, profile, settings, activity, notifications. Each kind may appear once. Its `path` is authoritative for navigation, identity
landings, quick actions and post-action return. Default journey routes are `/dashboard`, `/expenses`, `/scan-receipt`, `/paste-sms`, `/reports`,
`/budgets`, `/categories`, `/vendors`, `/members`, `/profile`, `/settings`,
`/activity`, `/notifications`; these may be renamed (the browser regression uses
`/overview` and `/movements`). Identity pages are provided by the shell.
`groupLabel` and `recordLabel` customize workspace-owned wording without replacing
record values. The supported domain is shared financial ledgers, not arbitrary industries.

Data contract:

- Group: id, name, currency, theme, language, notifications, ai.
- User: id, groupId, name, email, password (demo only), role, avatar, theme, notifications.
- Record: id, groupId, date (`YYYY-MM-DD`), amount (>0), vendorId, categoryId,
  userId, notes, receipt (optional `{name,type,url,size}`), source.
- Category: id, groupId, name, color (hex), icon, archived.
- Vendor: id, groupId, name, aliases (array), categoryId, userId, confidence.
- Budget: id, groupId, month (`YYYY-MM`), amount, userId (empty means group budget).
- Notification: id, groupId, type, text, readBy (array), date.
- Activity: id, groupId, userId, text, date.
- Invitation: id, token, email, groupId, status (`pending` / `accepted`), date.

Owner manages membership and all workspace capabilities. Admin manages records,
categories, vendor mappings, invitations, budgets and reports. Member reads group
statistics/budgets, manages personal records/profile. Removing a member retains
historical records. Every write re-reads browser storage, applies the shared guarded
action, then commits the next JSON state. Storage failures retain the form for retry.
No production authorization or cross-device persistence is claimed.

The generated `dist/` is a static-host artifact. `serve.mjs` is only a development
file server and accepts GET/HEAD, without API routes or a business data layer.
`build.mjs` produces `dist/`; the source of reusable behavior remains this Skill.

## Delivery checks and limits

For validated `frontend-only` delivery, author a **declarative** frontend manifest
using [frontend delivery](references/frontend-delivery.md) and run:

```bash
node "$NOCODE" derive ./app --frontend-manifest ./frontend-manifest.json
```

Continue the same `scaffold / fixtures --apply / verify / preview / smoke / judge`
sequence. This route is component-based native ES modules and local JSON state; it
must not claim React/TypeScript/Vite or a backend implementation. Its financial
record, membership, review, budget and settings components are shared source, not
per-app authored pages. A different domain must use only capabilities that the
manifest can actually express; unsupported behavior is an explicit gap.

The frontend `verify` and `judge --business` are unscored structural gates. `smoke`
exercises the shared client journeys against the manifest; `judge --url` reuses the
existing visual probe and thresholds. These checks never imply an official score
or replace the user's frozen PRD acceptance matrix. Simulated identity and AI must
be identified in the product, and frontend permissions are demo behavior, not a
production security boundary.
