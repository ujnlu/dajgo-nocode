# Install resolution, and what `doctor` is checking

> **Owns:** Where forge and the pack corpus resolve from — vendored copy, sibling install, dev layout, `DAJGO_FORGE_ROOT` override — and what `doctor` checks.
> **Read when:** `doctor` reports `not-ready`, or forge / the pack corpus resolve to an install other than the one you meant.
> **Never:** Never hand-author the product around a `not-ready`, and never re-derive forge's compiler here — it is not the slow part; `doctor` names the fix.

Read this when `doctor` reports `not-ready`, or when forge / the pack corpus resolve to
an install other than the one you meant. Routed from SKILL.md's progressive context
routing table.

## What this depends on

This skill owns no pack corpus, no component library, no compiler. It shells out to
`forge scaffold` for everything up through `client/src/contract.ts` — the database,
the tRPC domain API, prompt-scope pruning, dependency install. Re-deriving that
compiler independently was considered and rejected: forge's own README is largely a
record of bugs found and fixed in exactly that logic, and reimplementing it risks
reintroducing them for no benefit — the compiler is not the slow part.

**This install is self-contained.** `build.mjs` vendors a full copy of dajgo-forge
into `vendor/dajgo-forge/` inside this skill — one skill to install, not two, the same
move dajgo-forge itself makes with `assets/manus-web-dev` rather than requiring the
corpus installed separately. It is assembled from forge's sources through
`new-sKills/package-tree.mjs`, the same function forge's own build uses, rather than by
copying forge's `dist/` — that detour made the archive a function of when forge was last
packaged, silently (a forge template edited afterwards was simply absent, and this build
still succeeded). The build refuses to run over an uncommitted change under `new-sKills/`
or `assets/` unless given `--allow-dirty-forge`. `scripts/lib/assets.mjs`
resolves it in this order: the vendored copy first, then a sibling `dajgo-forge`
skill installed alongside this one (for a deploy that would rather share one forge
install across several tools), then dev-layout relative paths inside
`dajago-app-template`. `DAJGO_FORGE_ROOT` / `DAJGO_ASSETS_ROOT` override all of it.
`doctor` fails loudly and names the fix if none of these resolve.
