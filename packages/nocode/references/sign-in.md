# The sign-in door

> **Owns:** the door `scaffold` already routed — `EvalSignIn`, the `evalAccess` passcode door, the `useSignInGate()` seam, and the 飞书 / Lark / 企业微信 half.
> **Read when:** `scaffold` has run and you want to change that door rather than build one, or it has to be 飞书 / Lark / 企业微信 instead of Manus OAuth.
> **Never:** never hand-author a login page, set `MANUS_TEST_PERSONAS=1`, edit `eval-sign-in.tsx`, or call `enter` with the role a passcode answer carries.

Read this when the request asks for a sign-in entry (`/login`, 「评测入口」, preset
accounts). Routed from SKILL.md's progressive context routing table.

## Signing in, when a product asks for a door

`EvalSignIn` (`components/structures/eval-sign-in.tsx`) ships with every scaffold: a
role chooser that binds the server's own test persona, plus a line on the page saying it
is a demo selector and not authentication. Import it and route it when a request asks for
a sign-in entry (`/login`, 「评测入口」, preset accounts); ignore it otherwise — the sidebar's
`RoleSwitcher` is the usual answer and needs no route.

**Do not hand-author one.** A real integration did, and the shape of what went wrong is
the reason this file exists rather than a documentation line: the page stored the chosen
role in `sessionStorage`, the role did not take effect, and the run fixed that by setting
`MANUS_TEST_PERSONAS=1` in the app's own `start` script. That switch is what makes the
server *ignore* a persona header it does not trust; turning it on in production turns role
enforcement off. The fact lives in `manus-domain/router.ts`, and nothing about writing a
login form suggests reading it. `EvalSignIn` renders a refusal instead of a form when the
server has not enabled personas, which is the property a hand-written one cannot know to
have.

It is not authentication and does not claim to be. Real identity is Manus OAuth
(`ctx.user`); this binds a persona for evaluation, the same mechanism `RoleSwitcher` uses.

## The passcode door, and why the role never crosses the wire

Every ToB build has one. `evalAccess` (`{ passcode, accounts: [{ identifier, role }] }`) is
compiled from the request's own 评测访问入口 table where it published one, and synthesized
otherwise — one account per declared role, identified by the role id, with a passcode
derived from the contract so a rescaffold reopens the same door. `evalAccess: false` in the
payload is how a product asks for none, and a ToC contract never gets one.

That default is the whole reason the machinery below is worth having. All of it keys on
`evalAccess` being present, and the delivered console it was written for had an account
table in its PRD. A request that never mentions one used to leave every piece of it dormant
and ship the identical product: anonymous reads every internal record, and the role menu
promotes whoever opens the URL — the same two blockers, against a different request.

It turns that chooser into a door the **server** checks. Two things change, and the second
one is the one that took a delivered product's whole score with it when it was missing:

- `EvalSignIn` asks for an identifier and a passcode, and `manusDomain.evalSignIn`
  compares them against `industry/domain-plan.json` — a file the browser never receives,
  because `projectContract` is an allowlist and this key is not on it.
- What comes back is **a session the server minted**, not a role name. The browser stores
  an opaque ticket (`eval-session.ts`); `actorFor` resolves it by looking the ticket up in
  the server's own table, and refuses the client-asserted `<id>:<role>` persona string
  outright for any build that declares accounts.

The second bullet is the whole point. Before it, the passcode was checked on the server
and then handed the browser *a role name to store* — and the same string is one line of
console JS away for anyone who never opened the door. An acceptance review reproduced
exactly that and filed it as a release blocker: 「从保安会话把 role 改成 admin 刷新，CSV
导入、车辆登记、编辑、删除全部出现，不需要任何凭据」. Every piece of that product's
sign-in was real; the binding was not, so the door was a picture of a door.

Two consequences worth knowing before you hand such a build over:

- **A visitor who has not signed in holds no permissions at all** — not the default
  role's, none. So `verify`'s `signIn` block now prints the identifiers and the passcode:
  without them the product reads as empty, which is its own delivered failure
  (「指定评测账号无法按要求登录」). Pass them along with the URL.
- **Changing role means signing in again.** `RoleSwitcher` collapses to the identity you
  are, and `smoke` / `judge` / browser QA sign in through the same door rather than
  writing a persona string (they read the passcode from the run root, which is on the same
  machine as the server; the browser only ever sees the ticket).

Still not authentication: the passcode is published with the delivery, so it answers
「不是所有人都能进」 and not 「你是谁」. That sentence stays on the page.

**Redesigning it.** Three levels, in order of how much you are changing:

- **Copy and scope** — `heading`, `prompt`, `footer` and `only` are props. One door per
  team is `only={p => frontDesk.includes(p.id)}`; a link to the real sign-in is `footer`.
- **Layout, or a different surface entirely** — write `client/src/pages/SignIn.tsx`.
  `scaffold` routes `/sign-in` to it instead of the built-in one whenever that file exists,
  and never writes to it. **The render reads that seam when it runs, so write the file
  before `scaffold` — or run `nocode render <root>` after, which re-renders against the
  contract already on disk.** Re-running `scaffold` is not the way back: forge refuses a
  second scaffold on a root it has written (`RUN_IN_PROGRESS`), and a run that hit that
  refusal wired the page into `main.tsx` by hand instead, outside `<ActorProvider>`, where
  `useSignInGate()` throws on its first render — a blank page that cost thirteen minutes to
  read, against a generated `App.tsx` that already renders `<SignIn />` inside the provider
  and outside the `Shell`. Do not route this page yourself; ask for the render.

  Everything visual still resolves to a pack token if it keeps using
  `bg-primary`/`Card`/`Button`, and forge's `styles` gate fails a control that leaves the
  palette. Import `useSignInGate()` and render anything. It
  returns `{ available, loading, personas, current, credentials, enter, enterWithSession }`,
  and three of those are the whole of what must survive: `available` is false when there is
  no door at all (offer nothing then — a chooser the server ignores is an inert control);
  `enter` binds through the actor rather than writing the role to storage, which is the
  thing that does not work and the thing a hand-written page reaches for; and
  `enterWithSession` is what a passcode door must call with the `session` that
  `manusDomain.evalSignIn` returns. Calling `enter` with the *role* that answer also
  carries is the one mistake that still compiles, still looks like it worked, and binds
  nothing — the server refuses a client-asserted role on any build that declares accounts.

**Do not edit `components/structures/eval-sign-in.tsx` itself.** `scaffold` overwrites that
whole directory on every run — measured: a line appended to it was gone after the next
render — which is what keeps a template fix reaching every app that re-scaffolds, and is
why the seam is a file the compiler never writes rather than a licence to edit one it does.
Same for `App.tsx`, `pages/views/*` and `view-registry.ts`: the compiler owns those.
Everything else in the generated app is yours and survives.

That split is deliberate. `RoleSwitcher` states the same rule as a comment — "replace the
whole control … these are the parts that must survive" — and a real integration replaced
it and kept none of them. A rule you import cannot be skipped by not having read it.

## 飞书 / Lark / 企业微信

Manus OAuth is the identity every scaffold routes, and it is not the only one a product
ships with: an app running inside a 飞书 tenant signs in through 飞书, and an app deployed
where Manus OAuth is not reachable has to sign in through something that is.

The template carries the server half already — `server/_core/feishu.ts` and its own
reference, `templates/web-db-user/references/feishu-oauth.md` inside the vendored forge
(`vendor/dajgo-forge/` in an installed skill, `new-sKills/` in a source checkout). Read that
for the exchange itself: the app id and secret, the callback route, and what it puts in the
session.

What belongs *here* is the half that is this renderer's: **the door on screen does not
change.** `EvalSignIn` binds a persona and refuses to render when the server has not enabled
them; a real login binds `ctx.user` and the persona header is ignored. They are two
mechanisms answering the same page, so wiring a 飞书 callback does not mean writing a second
sign-in surface — it means the same surface has a real identity behind it, and
`useSignInGate()` is still what a redesign imports.

One thing does change, and it is the one worth stating: with a real login the actor's role
comes from the identity rather than from the chooser, so a contract role id has to survive
the round trip. That is what `resolveActorRole` reads and what the `users.role` column
carries.
