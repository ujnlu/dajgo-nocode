import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { BusinessPermissions } from "../../contracts";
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
  name: "ValueCalculatorView",
  role: "value-calculator",
  itemRole: "calculation-input",
  capability: "scenario-calculation",
  useWhen: "Editable assumptions produce a decision value.",
  avoidWhen: "Values are static report metrics.",
  variants: ["default", "compact", "focused"],
  emptyLabel: "Calculator",
} as const;
export type ValueCalculatorViewAppearance = BatchBAppearance;
export interface ValueCalculatorFormula {
  readonly factors?: Readonly<Record<string, number>>;
  readonly offset?: number;
}
export interface ValueCalculatorViewActions {
  readonly calculate: {
    readonly values: Readonly<Record<string, number>>;
    readonly result: number;
  };
}
export interface ValueCalculatorViewProps extends BatchBContentProps {
  readonly appearance?: ValueCalculatorViewAppearance;
  readonly formula?: ValueCalculatorFormula;
  readonly permissions: BusinessPermissions<ValueCalculatorViewActions>;
  readonly actions?: BatchBActions<ValueCalculatorViewActions>;
}
export function ValueCalculatorView({
  records = [],
  fields,
  state,
  labels,
  appearance,
  summary,
  formula,
  permissions,
  actions,
}: ValueCalculatorViewProps) {
  const initialValues = useMemo(
    () =>
      Object.fromEntries(
        records.map((record) => {
          const value = batchBValue(record, fields);
          return [record.id, typeof value === "number" ? String(value) : ""];
        }),
      ),
    [records, fields],
  );
  const [drafts, setDrafts] =
    useState<Readonly<Record<string, string>>>(initialValues);
  const values = Object.fromEntries(
    records.map((record) => [record.id, Number(drafts[record.id] ?? "")]),
  );
  const isValid = Object.values(values).every(Number.isFinite);
  const result = isValid
    ? Object.entries(values).reduce(
        (total, [id, value]) => total + value * (formula?.factors?.[id] ?? 1),
        formula?.offset ?? 0,
      )
    : Number.NaN;
  const items = records.map((record) => (
    <BatchBCard
      key={record.id}
      record={record}
      fields={fields}
      itemRole={recipe.itemRole}
      appearance={appearance}
    >
      <Input
        type="number"
		disabled={!(permissions.actions?.calculate && actions?.custom?.calculate)}
        value={drafts[record.id] ?? ""}
        data-calculation-input={record.id}
        aria-label={`${labels.input ?? "Input"} ${record.id}`}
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
          <output>{isValid ? String(result) : labels.invalid ?? "Invalid"}</output>
          {permissions.actions?.calculate && actions?.custom?.calculate ? (
            <Button
              type="button"
              data-action="calculate"
              disabled={!isValid}
              onClick={() => {
                if (isValid) {
                  actions.custom?.calculate?.({ values, result });
                }
              }}
            >
              {labels.calculate ?? "Calculate"}
            </Button>
          ) : null}
        </div>
      }
      items={items}
    />
  );
}
export const valueCalculatorViewDescriptor = defineBatchBDescriptor(recipe, [
  "calculate",
]);
