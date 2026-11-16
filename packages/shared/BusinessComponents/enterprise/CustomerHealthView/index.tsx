import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseSalesDescriptor,
  type EnterpriseSalesBaseProps,
  formatSalesValue,
  hasValidSalesFacts,
  resolveSalesAppearanceClassName,
  resolveSalesSlotClassName,
} from "../shared/salesModels";

export interface CustomerHealthSignal {
  readonly id: string;
  readonly label: string;
  readonly value: string | number | boolean | null;
  readonly status: string;
  readonly description?: string;
}
export interface CustomerHealthViewActions {
  readonly openSignal: {
    readonly customerId: string;
    readonly signalId: string;
  };
}
export type CustomerHealthViewVariant = "signals" | "summary";
export interface CustomerHealthViewProps
  extends EnterpriseSalesBaseProps<
    CustomerHealthViewActions,
    CustomerHealthViewVariant
  > {
  readonly customerId: string;
  readonly suppliedScore?: number;
  readonly signals: readonly CustomerHealthSignal[];
}

export function CustomerHealthView({
  customerId,
  suppliedScore,
  signals,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: CustomerHealthViewProps) {
  const canOpen =
    permissions.actions?.openSignal === true &&
    actions?.custom?.openSignal !== undefined;
  const variant = appearance?.variant ?? "signals";
  return (
    <BusinessSurface state={state} title={labels.title ?? "Customer health"}>
      <section
        data-view="CustomerHealthView"
        data-enterprise-task="supplied-health-signals"
        data-customer-id={customerId}
        data-layout={variant}
        className={resolveSalesAppearanceClassName(appearance)}
      >
        {suppliedScore === undefined || !Number.isFinite(suppliedScore) ? null : (
          <output
            data-supplied-score={suppliedScore}
            className={resolveSalesSlotClassName(appearance, "metadata")}
          >
            {labels.score ?? "Supplied score"}: {suppliedScore}
          </output>
        )}
        {variant === "summary" ? (
          <dl
            data-health-summary
            className={resolveSalesSlotClassName(
              appearance,
              "content",
              "grid gap-3",
            )}
          >
            {signals.map((signal) => (
              <div
                key={signal.id}
                data-signal-id={signal.id}
                className={resolveSalesSlotClassName(appearance, "item")}
              >
                <dt
                  className={resolveSalesSlotClassName(appearance, "heading")}
                >
                  {signal.label}
                </dt>
                <dd
                  className={resolveSalesSlotClassName(
                    appearance,
                    "status",
                    resolveSalesSlotClassName(appearance, "metadata"),
                  )}
                >
                  {formatSalesValue(signal.value)} · {signal.status}
                </dd>
                {canOpen &&
                hasValidSalesFacts(
                  customerId,
                  signal.id,
                  signal.label,
                  signal.status,
                ) ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    data-action="open-signal"
                    className={resolveSalesSlotClassName(
                      appearance,
                      "actions",
                    )}
                    onClick={() =>
                      actions?.custom?.openSignal?.({
                        customerId,
                        signalId: signal.id,
                      })
                    }
                  >
                    {labels.open ?? "Open signal"}
                  </Button>
                ) : null}
              </div>
            ))}
          </dl>
        ) : (
          <div
            className={resolveSalesSlotClassName(
              appearance,
              "content",
              "grid gap-4 md:grid-cols-2",
            )}
          >
          {signals.map((signal) => (
            <Card
              key={signal.id}
              data-signal-id={signal.id}
              className={resolveSalesSlotClassName(appearance, "item")}
            >
              <CardContent className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <strong
                    className={resolveSalesSlotClassName(
                      appearance,
                      "heading",
                    )}
                  >
                    {signal.label}
                  </strong>
                  <Badge
                    variant="outline"
                    className={resolveSalesSlotClassName(appearance, "status")}
                  >
                    {signal.status}
                  </Badge>
                </div>
                <span
                  className={resolveSalesSlotClassName(
                    appearance,
                    "metadata",
                  )}
                >
                  {formatSalesValue(signal.value)}
                </span>
                {signal.description ? <p>{signal.description}</p> : null}
                {canOpen &&
                hasValidSalesFacts(
                  customerId,
                  signal.id,
                  signal.label,
                  signal.status,
                ) ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    data-action="open-signal"
                    className={resolveSalesSlotClassName(
                      appearance,
                      "actions",
                    )}
                    onClick={() =>
                      actions?.custom?.openSignal?.({
                        customerId,
                        signalId: signal.id,
                      })
                    }
                  >
                    {labels.open ?? "Open signal"}
                  </Button>
                ) : null}
              </CardContent>
            </Card>
          ))}
          </div>
        )}
      </section>
    </BusinessSurface>
  );
}

export const customerHealthViewDescriptor = defineEnterpriseSalesDescriptor({
  name: "CustomerHealthView",
  description: "Host-supplied customer score and health signals.",
  capabilities: ["customer-health", "supplied-score", "signal-open"],
  actions: ["openSignal"],
  requiredInputs: [
    "state",
    "labels",
    "permissions",
    "customerId",
    "signals",
  ],
  variants: ["signals", "summary"],
  baseComponents: ["Card", "Badge", "Button"],
  useWhen: "Precomputed health signals need customer-scoped review.",
  avoidWhen: "Health values would need client-side derivation.",
});
