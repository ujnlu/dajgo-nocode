import type { BatchBAppearance, BatchBContentProps } from "../shared/batchB";
import {
  BatchBCard,
  BatchBFrame,
  batchBTitle,
  batchBValue,
  defineBatchBDescriptor,
} from "../shared/batchB";

const recipe = {
  name: "GanttView",
  role: "project-timeline",
  itemRole: "work-bar",
  capability: "dependency-planning",
  useWhen: "Work duration and sequencing must be coordinated.",
  avoidWhen: "Appointments are independent resource slots.",
  variants: ["default", "compact", "focused"],
  emptyLabel: "Project plan",
} as const;

export type GanttViewAppearance = BatchBAppearance;
export interface GanttViewProps extends BatchBContentProps {
  readonly appearance?: GanttViewAppearance;
}

export function GanttView({
  records = [],
  fields,
  state,
  labels,
  appearance,
  summary,
}: GanttViewProps) {
  const items = records.map((record) => {
    const value = batchBValue(record, fields);
    return (
      <BatchBCard
        key={record.id}
        record={record}
        fields={fields}
        itemRole={recipe.itemRole}
        appearance={appearance}
      >
        <div data-content="gantt-bar"><time>{String(value)}</time><div className="h-2 rounded bg-primary" /></div>
      </BatchBCard>
    );
  });
  return (
    <BatchBFrame
      recipe={recipe}
      state={state}
      labels={labels}
      appearance={appearance}
      summary={summary}
      items={items}
    />
  );
}

export const ganttViewDescriptor =
  defineBatchBDescriptor(recipe);
