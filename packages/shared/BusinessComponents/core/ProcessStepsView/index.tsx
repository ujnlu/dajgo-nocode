import type { BatchBAppearance, BatchBContentProps } from "../shared/batchB";
import {
  BatchBCard,
  BatchBFrame,
  batchBTitle,
  batchBValue,
  defineBatchBDescriptor,
} from "../shared/batchB";

const recipe = {
  name: "ProcessStepsView",
  role: "guided-process",
  itemRole: "process-step",
  capability: "step-guidance",
  useWhen: "A known sequence needs current-step guidance.",
  avoidWhen: "Work moves freely across workflow states.",
  variants: ["default", "compact", "focused"],
  emptyLabel: "Process",
} as const;

export type ProcessStepsViewAppearance = BatchBAppearance;
export interface ProcessStepsViewProps extends BatchBContentProps {
  readonly appearance?: ProcessStepsViewAppearance;
}

export function ProcessStepsView({
  records = [],
  fields,
  state,
  labels,
  appearance,
  summary,
}: ProcessStepsViewProps) {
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
        <ol data-content="process-step"><li>{String(value)}</li></ol>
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

export const processStepsViewDescriptor =
  defineBatchBDescriptor(recipe);
