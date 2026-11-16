import type { BatchBAppearance, BatchBContentProps } from "../shared/batchB";
import {
  BatchBCard,
  BatchBFrame,
  batchBTitle,
  batchBValue,
  defineBatchBDescriptor,
} from "../shared/batchB";

const recipe = {
  name: "CountdownView",
  role: "deadline-countdown",
  itemRole: "countdown-milestone",
  capability: "deadline-awareness",
  useWhen: "A meaningful deadline needs persistent time context.",
  avoidWhen: "The full project schedule is required.",
  variants: ["default", "compact", "focused"],
  emptyLabel: "Countdown",
} as const;

export type CountdownViewAppearance = BatchBAppearance;
export interface CountdownViewProps extends BatchBContentProps {
  readonly appearance?: CountdownViewAppearance;
}

export function CountdownView({
  records = [],
  fields,
  state,
  labels,
  appearance,
  summary,
}: CountdownViewProps) {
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
        <div data-content="countdown"><time>{String(value)}</time></div>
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

export const countdownViewDescriptor =
  defineBatchBDescriptor(recipe);
