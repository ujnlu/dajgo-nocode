# Verification

`forge verify` runs in two tiers, and the split is the token argument for the whole
design.

## Tier one: static, nearly free

- `typecheck` — `tsc --noEmit`
- `build` — the production build
- `markers` — every View id in the contract has a matching `data-view-id` in
  `client/src`

While any of these fails, the browser pass does not run. That refusal is
deliberate: a browser run over a product that does not compile spends the expensive
stage to rediscover what `tsc` already printed. Fix, rerun, and the browser pass
happens once.

`--force-browser` overrides it. Use it when you need browser evidence for a
different question and accept that some routes will be broken.

## Tier two: the browser pass

Delegates to the main skill's collector, which checks roughly twenty categories
including console errors, hidden critical controls, duplicated semantic sections,
inert actions, form projection, route state, role switching, and mobile layout.

## Reading a marker failure

`views without data-view-id: <ids>` almost never means the page is missing. It
usually means the View rendered inside a component that did not forward the
attribute, or the marker landed on a wrapper that a conditional never mounted. Put
it on the node that actually renders the View's content.

## What is not here

There is no repair loop. `verify` reports and stops; the diagnosis and the fix are
yours. The main skill's `begin-repair` / `context-brief` cycle, with its bounded
rounds and failure fingerprinting, is not wired into this skill.
