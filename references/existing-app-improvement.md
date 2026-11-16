# Existing application improvement

Use this workflow when product source already exists.

## Optimization layers

Select the smallest layer that removes the diagnosed root cause:

- `surface`: one component, region, or page has an isolated defect.
- `system`: typography, color, spacing, density, component language, or responsive behavior fails across pages.
- `architecture`: navigation, page skeleton, information architecture, or primary entry points obstruct core tasks.

AI may select `system` or `architecture` without requesting additional user authorization. Do not enlarge scope for novelty: the selected layer must be supported by baseline evidence and an expected task benefit.

Choose `system` from a shared root cause, not the number of affected pages. Two pages using one broken component can remain `surface`; one shared token or layout defect expressed across page families is `system`.

## Change contract

Capture `baseline-observation.json` once at desktop and `390 x 844`. Tools keep screenshots, DOM, and source details outside the model context; consume their structured summary and query only affected routes, page families, components, and failed quality categories.

Write `change-contract.json` with:

- Root-cause evidence and selected optimization layer.
- Expected task benefit and affected primary flows.
- Protected business invariants: entities, permissions, owner scope, state machines, Action authority, persistence, authentication boundaries, data scope, and critical task results.
- Before/after measures for task steps, scanability, mobile usability, visual hierarchy, and quality score.

Navigation topology, page architecture, typography, tokens, responsive strategy, and visual direction are presentation decisions and may change. After each bounded pass, replay affected and protected task flows. Stop and repair or revert when the candidate introduces a P0/P1 issue, breaks a business invariant, makes a primary task unreachable, or fails to score higher than the baseline.

No target measure may regress. A higher total score cannot compensate for worse task steps, scanability, mobile usability, visual hierarchy, accessibility, or any other outcome named in the change contract.

## Examples

### Surface example

Resource cards are hard to scan while navigation and other pages are effective. Change card density, hierarchy, and actions; verify the resource and upload flows.

### System example

Weak typography, spacing, contrast, and component rhythm affect several routes. Calibrate the shared visual system once, then inspect representative page families rather than patching every page independently.

### Architecture example

Users cannot reach upload and resource-management tasks directly because the landing structure and navigation duplicate discovery content. Recompose the page skeleton and navigation around those tasks, then verify destination identity, history, focus, scroll, mobile drawer state, and migrated entry points.

## Anti-pattern and correction

Anti-pattern: rewrite every route because a single card is weak, or preserve a blocking navigation and page skeleton merely because they already exist.

Correction: select the smallest effective layer from evidence, preserve business invariants rather than presentation defects, require every primary task to reach a visible terminal result, and reject candidates that fail to improve the baseline score.
