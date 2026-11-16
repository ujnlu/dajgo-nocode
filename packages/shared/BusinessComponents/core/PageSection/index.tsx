import type { BatchBAppearance, BatchBContentProps } from "../shared/batchB";
import {
  BatchBCard,
  BatchBFrame,
  batchBTitle,
  batchBValue,
  defineBatchBDescriptor,
} from "../shared/batchB";

const recipe = {
  name: "PageSection",
  role: "content-section",
  itemRole: "section-block",
  capability: "content-grouping",
  useWhen: "Related content needs a titled page region.",
  avoidWhen: "The whole workspace layout is being composed.",
  variants: ["default", "compact", "focused"],
  emptyLabel: "Section",
} as const;

export type PageSectionAppearance = BatchBAppearance;
export interface PageSectionProps extends BatchBContentProps {
  readonly appearance?: PageSectionAppearance;
}

export function PageSection({
  records = [],
  fields,
  state,
  labels,
  appearance,
  summary,
}: PageSectionProps) {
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
        <section data-content="page-section"><p>{String(value)}</p></section>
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

export const pageSectionDescriptor =
  defineBatchBDescriptor(recipe);
