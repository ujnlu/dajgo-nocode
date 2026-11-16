# Renderer maintenance: the corpus sweep and the browser gate

> **Owns:** how a shared-renderer change is verified — `nocode corpus` (static, `owner` split, `rendererStable`), the full suite, `bench/renderer-gate.mjs`.
> **Read when:** you are about to change a structure component, `ViewRenderer` or anything under `template-fragment/` — a change there hits all 416 packs.
> **Never:** never lower a `contract` count by inventing an undeclared surface, edit a component mid-sweep, read a lane with no observation as `pass`.

Read this before changing a structure component, `ViewRenderer`, or anything else under
`template-fragment/` — a change there is a change to all 416 packs at once.
Routed from SKILL.md's progressive context routing table.

## Maintaining the shared renderer

Every generated app renders through the same components, so a change to one of them is
a change to all 416 industry packs at once — in both directions. `nocode corpus` is the
regression check for that: it briefs, scaffolds and audits every pack and writes one
manifest naming each pack exactly once.

```bash
node "$NOCODE" corpus --out /tmp/corpus.json --jobs 4 --scratch /tmp/nocode-corpus
node --test 'tests/*.test.mjs'        # the capability table vs. the components
```

Three things about it are worth knowing before touching a structure component:

- **It scaffolds; it does not read `app-definition.json`.** What is under test is not
  the pack, it is what the renderer draws from it, and a static reading of the pack
  audits neither the compiler nor the components.
- **Every finding has an `owner`.** `renderer` means one shared change fixes it for all
  416 packs; `contract` means the pack's own scope decided it and the renderer's honest
  answer is to draw what it was given. Making a `contract` number go down by inventing
  a surface the pack never declared is the failure mode this split exists to prevent.
- **`rendererStable` must be `true`.** The run fingerprints everything a scaffold reads,
  before and after. Edit a component mid-run and the two hashes differ, which means half
  the corpus was measured against a different product and the totals mean nothing.

`references/corpus-sweep.md` is the last full run: coverage, before/after by rule, who
owns what is left, and the browser evidence behind each claim.

### Reporting the verification result

Before calling a shared-source change or merge verified, run the complete
`tests/*.test.mjs` suite against the final combined source. Report passed, failed and
skipped counts with the log path. A selected subset, an app build or an evaluation
score does not establish the result of the full suite.

Classify each failure against the current implementation. For an obsolete source-text
assertion, show where the behavior moved and retain an executable check of that
behavior when possible. Repair real product defects in the shared source; do not remove
coverage or adjust scoring to make the report pass. If tests or dependency resolution
changed, also run the packaged tests from an extracted installation outside the checkout.

### The browser pass this skill skips per app, run once per renderer change

`nocode corpus` is static. It scaffolds and audits 416 packs and never opens a browser,
which is the right trade for a sweep that size and leaves one thing unchecked: whether
the pages the renderer draws actually *work* in a browser. Skipping browser QA per app is
only a saving if the shared renderer has been through one — otherwise it is not moved,
it is cancelled.

```bash
node bench/renderer-gate.mjs            # 指纹没变就秒回；变了才跑三条泳道
node bench/renderer-gate.mjs --accept   # 读过一遍现状后，把它记成基线
```

It fingerprints the renderer surface (`template-fragment/**`, `render-app.mjs`,
`render-capabilities.mjs`, `compose.mjs` — 36 files), and when that digest matches
`bench/renderer-baseline.json` it returns immediately, so it is cheap enough to run on
every change. When the digest differs it runs the three bench PRDs through the full
pipeline with `verify --browser`, and reports **what this change introduced relative to
the baseline** — not the finding list, which is what a gate that gets bypassed reports.
Known, owned renderer debt lives in the baseline where it can be read and argued with.

Two rules it inherits from `bench/rubric.mjs`, both learned expensively: a lane with no
observation is `blocked`, never `pass` (`forge verify --force-browser` returns
`{"status":"ok","results":[]}` while the observation beside it says `failed`); and a
collector bucket this gate does not recognise is named in the report rather than skipped,
because a bucket nobody looks at and a bucket that is always empty read identically.

Lanes run one at a time. Three browsers at once is the only thing on this machine that has
ever had chrome killed by the kernel, and an OOM reads as a product defect
(`Target page closed`, a 231-byte observation). Parallelism belongs to
`bench/orchestrate.mjs`, which samples loadavg alongside it for exactly that reason.
