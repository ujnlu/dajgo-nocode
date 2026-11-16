import type { BatchBAppearance, BatchBContentProps } from "../shared/batchB";
import {
  BatchBCard,
  BatchBFrame,
  batchBTitle,
  batchBValue,
  defineBatchBDescriptor,
} from "../shared/batchB";
import { coreRecords } from "../shared";
import { RecordVisual } from "../shared/RecordVisual";

const recipe = {
  name: "BentoGridView",
  role: "editorial-bento",
  itemRole: "bento-feature",
  capability: "asymmetric-highlights",
  useWhen: "Mixed-priority stories need an editorial overview.",
  avoidWhen: "Rows must have equal analytical weight.",
  variants: ["default", "compact", "focused"],
  emptyLabel: "Highlights",
} as const;

export type BentoGridViewAppearance = BatchBAppearance;
export interface BentoGridViewProps extends BatchBContentProps {
  readonly appearance?: BentoGridViewAppearance;
}

export function BentoGridView({
  records: suppliedRecords = [],
  fields,
  state,
  labels,
  appearance,
  summary,
}: BentoGridViewProps) {
  const records = coreRecords(suppliedRecords);
  const items = records.map((record) => {
    const value = batchBValue(record, fields);
    const image = fields?.image === undefined ? undefined : record.values[fields.image];
    const description =
      fields?.description === undefined ? undefined : record.values[fields.description];
    const title = batchBTitle(record, fields);
    return (
      <BatchBCard
        key={record.id}
        record={record}
        fields={fields}
        itemRole={recipe.itemRole}
        appearance={appearance}
      >
        <article data-content="bento-feature" className="grid gap-3">
          {fields?.image ? (
            <RecordVisual
              image={typeof image === "string" ? image : undefined}
              recordId={record.id}
              alt={title}
              className="aspect-[4/3] w-full rounded-lg object-cover"
            />
          ) : null}
          {description === undefined || description === null ? null : (
            <p className="text-sm leading-6 text-muted-foreground">
              {String(description)}
            </p>
          )}
          <p className="font-medium">{String(value)}</p>
        </article>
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

export const bentoGridViewDescriptor =
  defineBatchBDescriptor(recipe);
