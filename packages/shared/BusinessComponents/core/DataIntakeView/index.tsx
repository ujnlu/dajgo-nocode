import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { BusinessPermissions, BusinessValue } from "../../contracts";
import type {
  BatchBActions,
  BatchBAppearance,
  BatchBContentProps,
} from "../shared/batchB";
import {
  BatchBCard,
  BatchBFrame,
  batchBValue,
  defineBatchBDescriptor,
} from "../shared/batchB";

const recipe = {
  name: "DataIntakeView",
  role: "guided-intake",
  itemRole: "intake-field-group",
  capability: "structured-submission",
  useWhen: "Information is collected in a guided business intake.",
  avoidWhen: "A general-purpose entity editor is sufficient.",
  variants: ["default", "compact", "focused"],
  emptyLabel: "Data intake",
} as const;
export type DataIntakeViewAppearance = BatchBAppearance;
export interface DataIntakeViewActions {
  readonly submitIntake: {
    readonly values: Readonly<Record<string, BusinessValue>>;
  };
}
export interface DataIntakeViewProps extends BatchBContentProps {
  readonly appearance?: DataIntakeViewAppearance;
  readonly permissions: BusinessPermissions<DataIntakeViewActions>;
  readonly actions?: BatchBActions<DataIntakeViewActions>;
}
export function DataIntakeView({
  records = [],
  fields,
  state,
  labels,
  appearance,
  summary,
  permissions,
  actions,
}: DataIntakeViewProps) {
  const [drafts, setDrafts] = useState<Readonly<Record<string, string>>>({});
  const values = Object.fromEntries(
    records.map((record) => [
      record.id,
      drafts[record.id] ?? String(batchBValue(record, fields)),
    ]),
  );
  const items = records.map((record) => (
    <BatchBCard
      key={record.id}
      record={record}
      fields={fields}
      itemRole={recipe.itemRole}
      appearance={appearance}
    >
      <Input
        value={values[record.id] ?? ""}
        disabled={
          permissions.actions?.submitIntake !== true ||
          actions?.custom?.submitIntake === undefined
        }
        data-intake-field={record.id}
        aria-label={`${labels.field ?? "Field"} ${record.id}`}
        onChange={(event) =>
          setDrafts((current) => ({
            ...current,
            [record.id]: event.currentTarget.value,
          }))
        }
      />
    </BatchBCard>
  ));
  return (
    <BatchBFrame
      recipe={recipe}
      state={state}
      labels={labels}
      appearance={appearance}
      summary={
        <div>
          {summary}
          {permissions.actions?.submitIntake &&
          actions?.custom?.submitIntake ? (
            <Button
              type="button"
              data-action="submit-intake"
              onClick={() => actions.custom?.submitIntake?.({ values })}
            >
              {labels.submit ?? "Submit intake"}
            </Button>
          ) : null}
        </div>
      }
      items={items}
    />
  );
}
export const dataIntakeViewDescriptor = defineBatchBDescriptor(recipe, [
  "submitIntake",
]);
