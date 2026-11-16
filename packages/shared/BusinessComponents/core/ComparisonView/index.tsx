import type { BatchBAppearance, BatchBContentProps } from "../shared/batchB";
import {
  BatchBCard,
  BatchBFrame,
  batchBTitle,
  batchBValue,
  defineBatchBDescriptor,
} from "../shared/batchB";

const recipe = {
  name: "ComparisonView",
  role: "option-comparison",
  itemRole: "comparison-option",
  capability: "attribute-comparison",
  useWhen: "A small set of options must be compared by attributes.",
  avoidWhen: "Options differ only by price tiers.",
  variants: ["default", "compact", "focused"],
  emptyLabel: "Comparison",
} as const;

export type ComparisonViewAppearance = BatchBAppearance;
export interface ComparisonViewProps extends BatchBContentProps {
  readonly appearance?: ComparisonViewAppearance;
}

export function ComparisonView({
  records = [],
  fields,
  state,
  labels,
  appearance,
  summary,
}: ComparisonViewProps) {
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
        <dl data-content="comparison-facts"><dt>{labels.value ?? "Value"}</dt><dd>{String(value)}</dd></dl>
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

export const comparisonViewDescriptor =
  defineBatchBDescriptor(recipe);
