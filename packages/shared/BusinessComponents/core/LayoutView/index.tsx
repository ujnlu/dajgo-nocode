import type { BatchBAppearance, BatchBContentProps } from "../shared/batchB";
import {
  BatchBCard,
  BatchBFrame,
  batchBTitle,
  batchBValue,
  defineBatchBDescriptor,
} from "../shared/batchB";

const recipe = {
  name: "LayoutView",
  role: "region-layout",
  itemRole: "layout-region",
  capability: "region-composition",
  useWhen: "Host-provided regions need a responsive reading order.",
  avoidWhen: "A single content section is sufficient.",
  variants: ["default", "compact", "focused"],
  emptyLabel: "Layout",
} as const;

export type LayoutViewAppearance = BatchBAppearance;
export interface LayoutViewProps extends BatchBContentProps {
  readonly appearance?: LayoutViewAppearance;
}

export function LayoutView({
  records = [],
  fields,
  state,
  labels,
  appearance,
  summary,
}: LayoutViewProps) {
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
        <section data-content="layout-region" aria-label={batchBTitle(record, fields)}>{String(value)}</section>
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

export const layoutViewDescriptor =
  defineBatchBDescriptor(recipe);
