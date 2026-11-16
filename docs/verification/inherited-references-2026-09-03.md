# Inherited assignment references

A field may explicitly declare `referenceFrom: { via, field }` to inherit an existing assignment from a parent the actor can read and update. The compiler and repository accept only direct, single-record references with matching target entities. Parent and target lookup use exact IDs. The actor's subject, parent, target and destination must declare the same-named tenant relation to the subject's tenant entity and match the actor's tenant, including persisted tenant metadata.

Existing account, lifecycle, capability and mutation-veto checks still apply. Inheritance neither grants target read access nor updates the parent's source field. An unchanged historical reference is preserved only while its parent is unchanged; parent-only updates and hook changes recheck the effective parent. Declarations using different tenant field names are deliberately unsupported and refused.

Three portable tests verify compilation and two actual SQLite domains. They include separate subject/target entities, invalid tenant relation shapes, ID/label collisions, aliases, altered stored tenants, parent authorization and transaction/audit rollback. An explicitly invalid runtime directory fails rather than resolving dependencies from an ancestor. The seven mutation/period-grid composition tests also pass.

In an isolated copy of the product database, the real manager payload creates one next-week timesheet, six negative operations leave records/audits unchanged, and member reads remain denied. A separate legacy fixture verifies copying an unassigned period with a historical job name while assigned periods still require exact IDs. The product declaration and hook patch are separate from the generic engine patch.

The final no-code suite reports 2,042 total, 2,038 passed, zero failed and four existing AST/dependency skips. A normally regenerated document product using this combined provider passes 23 actual SQLite checks, TypeScript checking and its build. Logs are under `temp/saas-batch-b/integration/root-round5-final-readonly-full.log` and `temp/saas-batch-b/evidence/complex-saas-26/custom-documents/final-readonly-*.log`.

This is source and isolated-runtime evidence. The UI candidate and stable timesheet services have not received this increment, and the manager/employee browser chain remains pending because the browser tool connection closed. No full product acceptance or main-workspace integration is claimed.
