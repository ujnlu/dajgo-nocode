import { Button } from "@/components/ui/button";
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
  name: "PricingView",
  role: "pricing-tiers",
  itemRole: "price-plan",
  capability: "plan-selection",
  useWhen: "Buyers compare packaged plans and choose one.",
  avoidWhen: "Line-item charges have already been incurred.",
  variants: ["default", "compact", "focused"],
  emptyLabel: "Pricing",
} as const;
export type PricingViewAppearance = BatchBAppearance;
export interface PricingViewActions {
  readonly choosePlan: { readonly planId: string };
}
export interface PricingViewProps extends BatchBContentProps {
  readonly appearance?: PricingViewAppearance;
  readonly permissions: BusinessPermissions<PricingViewActions>;
  readonly actions?: BatchBActions<PricingViewActions>;
}
export function PricingView({
  records = [],
  fields,
  state,
  labels,
  appearance,
  summary,
  permissions,
  actions,
}: PricingViewProps) {
  const items = records.map((record) => {
    const value = batchBValue(record, fields);
    return (
      <BatchBCard
        key={record.id}
        record={record}
        fields={fields}
        itemRole={recipe.itemRole}
        appearance={appearance}
        actions={
          permissions.actions?.choosePlan &&
          actions?.custom?.choosePlan ? (
            <Button
              type="button"
              data-action="choose-plan"
              onClick={() =>
                actions.custom?.choosePlan?.({ planId: record.id })
              }
            >
              {labels.action ?? "Choose plan"}
            </Button>
          ) : null
        }
      >
        <dl data-content="price-plan"><dt>{labels.price ?? "Price"}</dt><dd>{String(value)}</dd></dl>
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
export const pricingViewDescriptor =
  defineBatchBDescriptor(recipe, ["choosePlan"]);
