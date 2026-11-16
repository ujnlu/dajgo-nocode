import type { BatchBAppearance, BatchBContentProps } from "../shared/batchB";
import {
  BatchBCard,
  BatchBFrame,
  batchBTitle,
  batchBValue,
  defineBatchBDescriptor,
} from "../shared/batchB";

const recipe = {
  name: "FunnelView",
  role: "conversion-funnel",
  itemRole: "funnel-stage",
  capability: "conversion-analysis",
  useWhen: "Stage drop-off and throughput must be compared.",
  avoidWhen: "Progress belongs to one individual record.",
  variants: ["default", "compact", "focused"],
  emptyLabel: "Funnel",
} as const;

export type FunnelViewAppearance = BatchBAppearance;
export interface FunnelViewProps extends BatchBContentProps {
  readonly appearance?: FunnelViewAppearance;
}

export function FunnelView({
  records = [],
  fields,
  state,
  labels,
  appearance,
  summary,
}: FunnelViewProps) {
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
        <div data-content="funnel-stage"><output>{String(value)}</output><div className="h-3 bg-primary" /></div>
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

export const funnelViewDescriptor =
  defineBatchBDescriptor(recipe);
