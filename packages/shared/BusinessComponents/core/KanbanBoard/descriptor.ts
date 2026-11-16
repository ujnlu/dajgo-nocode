import {
  coreDataStates,
  defineCoreDescriptor,
} from "../shared";

export const kanbanBoardDescriptor = defineCoreDescriptor({
  name: "KanbanBoard",
  category: "core",
  description: "State-grouped record lanes with authority-gated transitions.",
  capabilities: ["state-board", "workflow-transition", "record-scan"],
  industryTags: ["cross-industry"],
  useWhen: ["Records progress through a small, visible set of states."],
  avoidWhen: [
    "Order is primarily chronological or fields require dense comparison.",
  ],
  variants: ["default", "compact", "swimlane"],
  baseComponents: ["Card", "Badge", "Button"],
  sharedComponents: ["BusinessSurface"],
  actions: ["transition"],
  states: coreDataStates,
  responsive: ["lanes scroll horizontally"],
  copyRoot: "core/KanbanBoard",
  example: "examples/core/KanbanBoard.tsx",
});
