import type { BatchBAppearance, BatchBContentProps } from "../shared/batchB";
import {
  BatchBCard,
  BatchBFrame,
  batchBTitle,
  batchBValue,
  defineBatchBDescriptor,
} from "../shared/batchB";

const recipe = {
  name: "MatrixView",
  role: "decision-matrix",
  itemRole: "matrix-cell",
  capability: "two-axis-assessment",
  useWhen: "Items are evaluated across two meaningful dimensions.",
  avoidWhen: "A single ranked score is sufficient.",
  variants: ["default", "compact", "focused"],
  emptyLabel: "Matrix",
} as const;

export type MatrixViewAppearance = BatchBAppearance;
export interface MatrixViewProps extends BatchBContentProps {
  readonly appearance?: MatrixViewAppearance;
}

export function MatrixView({
  records = [],
  fields,
  state,
  labels,
  appearance,
  summary,
}: MatrixViewProps) {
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
        <dl data-content="matrix-cell"><dt>{labels.axis ?? "Assessment"}</dt><dd>{String(value)}</dd></dl>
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

export const matrixViewDescriptor =
  defineBatchBDescriptor(recipe);
