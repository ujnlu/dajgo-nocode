import {
  coreDataStates,
  defineCoreDescriptor,
} from "../shared";

export const editableGridViewDescriptor = defineCoreDescriptor({
  name: "EditableGridView",
  category: "core",
  description:
    "Dense multi-record field editor with row-level update authority.",
  capabilities: ["inline-edit", "record-grid", "row-save"],
  industryTags: ["cross-industry"],
  useWhen: ["Users must update the same fields across multiple records."],
  avoidWhen: ["Validation requires a guided form or records are read-only."],
  variants: ["grid", "compact", "spreadsheet"],
  baseComponents: ["Table", "Input", "Button"],
  sharedComponents: ["BusinessSurface"],
  actions: ["update"],
  states: coreDataStates,
  responsive: ["grid scrolls horizontally"],
  copyRoot: "core/EditableGridView",
  example: "examples/core/EditableGridView.tsx",
});
