import type { BatchBAppearance, BatchBContentProps } from "../shared/batchB";
import {
  BatchBCard,
  BatchBFrame,
  batchBTitle,
  batchBValue,
  defineBatchBDescriptor,
} from "../shared/batchB";

const recipe = {
  name: "ResourceMapView",
  role: "resource-topology",
  itemRole: "resource-node",
  capability: "resource-relationship-mapping",
  useWhen: "Resources and their operational relationships need spatial grouping.",
  avoidWhen: "Geographic points are the actual subject.",
  variants: ["default", "compact", "focused"],
  emptyLabel: "Resource map",
} as const;

export type ResourceMapViewAppearance = BatchBAppearance;
export interface ResourceMapViewProps extends BatchBContentProps {
  readonly appearance?: ResourceMapViewAppearance;
}

export function ResourceMapView({
  records = [],
  fields,
  state,
  labels,
  appearance,
  summary,
}: ResourceMapViewProps) {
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
        <nav data-content="resource-node" aria-label={batchBTitle(record, fields)}>{String(value)}</nav>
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

export const resourceMapViewDescriptor =
  defineBatchBDescriptor(recipe);
