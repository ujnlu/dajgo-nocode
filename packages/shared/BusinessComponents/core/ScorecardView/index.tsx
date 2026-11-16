import type { BatchBAppearance, BatchBContentProps } from "../shared/batchB";
import {
  BatchBCard,
  BatchBFrame,
  batchBTitle,
  batchBValue,
  defineBatchBDescriptor,
} from "../shared/batchB";

const recipe = {
  name: "ScorecardView",
  role: "performance-scorecard",
  itemRole: "score-metric",
  capability: "target-assessment",
  useWhen: "Metrics must be judged against targets or thresholds.",
  avoidWhen: "Only unconstrained trend exploration is needed.",
  variants: ["default", "compact", "focused"],
  emptyLabel: "Scorecard",
} as const;

export type ScorecardViewAppearance = BatchBAppearance;
export interface ScorecardViewProps extends BatchBContentProps {
  readonly appearance?: ScorecardViewAppearance;
}

export function ScorecardView({
  records = [],
  fields,
  state,
  labels,
  appearance,
  summary,
}: ScorecardViewProps) {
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
        <dl data-content="score-metric"><dt>{labels.score ?? "Score"}</dt><dd><output>{String(value)}</output></dd></dl>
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

export const scorecardViewDescriptor =
  defineBatchBDescriptor(recipe);
