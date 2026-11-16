import type { BatchBAppearance, BatchBContentProps } from "../shared/batchB";
import {
  BatchBCard,
  BatchBFrame,
  batchBTitle,
  batchBValue,
  defineBatchBDescriptor,
} from "../shared/batchB";

const recipe = {
  name: "CommentsView",
  role: "discussion-thread",
  itemRole: "comment",
  capability: "threaded-discussion",
  useWhen: "Contextual discussion belongs beside a business object.",
  avoidWhen: "The content is a formal document section.",
  variants: ["default", "compact", "focused"],
  emptyLabel: "Comments",
} as const;

export type CommentsViewAppearance = BatchBAppearance;
export interface CommentsViewProps extends BatchBContentProps {
  readonly appearance?: CommentsViewAppearance;
}

export function CommentsView({
  records = [],
  fields,
  state,
  labels,
  appearance,
  summary,
}: CommentsViewProps) {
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
        <blockquote data-content="comment-body">{String(value)}</blockquote>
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

export const commentsViewDescriptor =
  defineBatchBDescriptor(recipe);
