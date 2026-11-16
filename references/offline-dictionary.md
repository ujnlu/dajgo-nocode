# Offline data dictionary

Use this guide to locate bundled industry facts, business contracts, components, and visual advice without loading whole catalogs.

## Indexes

Index files live in `assets/manus-web-dev/indexes/` (gzipped as `<file>.jsonl.gz`). Never read them directly; query them through `search-business-fragments.mjs --references "$SKILL_ROOT/assets/manus-web-dev/indexes"`.

| Kind | Entries | File |
| --- | ---: | --- |
| industry | 414 | `manus-industry-index.jsonl` |
| entity | 1434 | `manus-entity-index.jsonl` |
| relation | 890 | `manus-relation-index.jsonl` |
| state-flow | 1183 | `manus-state-flow-index.jsonl` |
| workflow | 1042 | `manus-workflow-index.jsonl` |
| action | 546 | `manus-action-index.jsonl` |
| role | 1982 | `manus-role-index.jsonl` |
| rule | 2450 | `manus-rule-index.jsonl` |
| view | 4822 | `manus-view-index.jsonl` |
| component | 230 | `manus-component-index.jsonl` |
| primitive | 53 | `manus-primitive-index.jsonl` |
| knowledge | 20626 | `manus-knowledge-index.jsonl` |
| visual | 19036 | `manus-visual-index.jsonl` |

Query only the needed kind with `search-business-fragments.mjs --format compact --limit 3 --coverage`. Use `industry` to choose a pack; `entity`, `relation`, `state-flow`, `workflow`, `action`, `role`, `rule`, and `view` for business closure; `component` and `primitive` for implementation; `knowledge` for privacy, risk, authority, design, and acceptance facts; and `visual` for topology, typography, tokens, responsive behavior, signatures, and anti-patterns.

## Safety rules

The indexes are navigation aids, never authorities. Every result carries `sourcePath` and `sourcePointer`; source JSON remains authoritative. If coverage has `unmatchedTerms`, refine the query or inspect the source. If `truncated` is true, narrow the query or increase the bounded limit. Read a relevant source section or complete file whenever a compact result could omit a requested entity, View, workflow, permission, state, interaction, or visual constraint. Never infer absence from an empty index result. Final contract validation and app verification remain mandatory.
