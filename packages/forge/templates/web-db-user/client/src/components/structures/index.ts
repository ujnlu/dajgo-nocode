// Structures a primitive does not carry.
//
// Six, not thirty. The library these replace shipped 230 components of which 149
// were a label on a shared frame and the rest averaged five tags of their own; the
// names that sounded structural were the emptiest -- `GanttView` rendered no chart,
// `PivotTable` and `MapView` rendered nothing at all.
//
// So the bar for a file here is: an author writing it from `@/components/ui` plus JSX
// would get the arithmetic wrong, not merely spend longer. Drag-and-drop that
// actually drops, bars positioned and clamped on a real time axis, a month grid that
// squares off and buckets in local time. Everything else is composition, and
// composition is the author's.
//
// None of them takes `permissions`, `state`, `fields` or `actions`. Those come from
// `@/business`, which reads them from the server; a component that also had an
// opinion would be a second source of truth for what an actor may do.
//
// Three of the six exist because a browser pass kept reporting the same three things
// against pages that looked finished: `missing create form`, `did not bind declared
// field <x>`, and `state-transition:<view>:missing-control`. A rule in a document did
// not stop them recurring; a component that satisfies the rule by construction does.
//
// `record-table` is the fourth of those and the clearest case of it. The brief has asked
// in prose since it was written that a dense table become prioritized rows or cards on a
// phone, and delivered products kept shipping the wide table with a horizontal scrollbar
// under it. The arithmetic an author gets wrong here is not layout — it is keeping the
// two readings' markers identical, so a field check does not pass on desktop and fail at
// 390px.
export * from './kanban-board';
export * from './gantt-chart';
export * from './schedule-calendar';
export * from './record-fields';
export * from './entity-form';
export * from './lifecycle-stepper';
export * from './record-table';
