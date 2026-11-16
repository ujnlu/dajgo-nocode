import type { BatchBAppearance, BatchBContentProps } from "../shared/batchB";
import { Progress } from "@/components/ui/progress";
import {
  BatchBCard,
  BatchBFrame,
  batchBTitle,
  batchBValue,
  defineBatchBDescriptor,
} from "../shared/batchB";

const recipe = {
  name: "ProgressView",
  role: "progress-tracking",
  itemRole: "progress-measure",
  capability: "completion-awareness",
  useWhen: "Completion against a bounded goal must be visible.",
  avoidWhen: "Multiple conversion stages need aggregate analysis.",
  variants: ["default", "compact", "focused"],
  emptyLabel: "Progress",
} as const;

export type ProgressViewAppearance = BatchBAppearance;
export interface ProgressViewProps extends BatchBContentProps {
  readonly appearance?: ProgressViewAppearance;
}

export function ProgressView({
  records = [],
  fields,
  state,
  labels,
  appearance,
  summary,
}: ProgressViewProps) {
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
        <div data-content="progress-measure">
          <Progress value={typeof value === "number" ? value : 0} />
          <output>{String(value)}</output>
        </div>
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

export const progressViewDescriptor =
  defineBatchBDescriptor(recipe, [], ["Card", "Button", "Badge", "Progress"]);
