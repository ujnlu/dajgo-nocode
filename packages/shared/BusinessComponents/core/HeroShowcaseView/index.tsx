import type { BatchBAppearance, BatchBContentProps } from "../shared/batchB";
import {
  BatchBCard,
  BatchBFrame,
  batchBTitle,
  batchBValue,
  defineBatchBDescriptor,
} from "../shared/batchB";

const recipe = {
  name: "HeroShowcaseView",
  role: "featured-showcase",
  itemRole: "featured-story",
  capability: "primary-storytelling",
  useWhen: "One featured offering needs strong context and a next action.",
  avoidWhen: "Dense operations are the primary workspace.",
  variants: ["default", "compact", "focused"],
  emptyLabel: "Showcase",
} as const;

export type HeroShowcaseViewAppearance = BatchBAppearance;
export interface HeroShowcaseViewProps extends BatchBContentProps {
  readonly appearance?: HeroShowcaseViewAppearance;
}

export function HeroShowcaseView({
  records = [],
  fields,
  state,
  labels,
  appearance,
  summary,
}: HeroShowcaseViewProps) {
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
        <article data-content="featured-story"><p className="text-lg">{String(value)}</p></article>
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

export const heroShowcaseViewDescriptor =
  defineBatchBDescriptor(recipe);
