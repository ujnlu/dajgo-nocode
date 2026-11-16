import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseServiceDescriptor,
  type EnterpriseServiceBaseProps,
  isStrictServiceTemporalValue,
  resolveServiceAppearanceClassName,
  resolveServiceSlotClassName,
  resolveServiceVariantClassName,
  snapshotReadyServiceFacts,
} from "../shared/serviceModels";

export interface ServiceEntitlement {
  readonly id: string;
  readonly label: string;
  readonly scope: string;
  readonly status: string;
  readonly validFrom?: string;
  readonly validUntil?: string;
}
export interface EntitlementViewActions {
  readonly requestReview: {
    readonly entitlementId: string;
    readonly expectedStatus: string;
    readonly expectedScope: string;
  };
}
export type EntitlementViewVariant = "facts" | "compact";
export interface EntitlementViewProps
  extends EnterpriseServiceBaseProps<
    EntitlementViewActions,
    EntitlementViewVariant
  > {
  readonly entitlements: readonly ServiceEntitlement[];
}

export function EntitlementView({
  entitlements,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: EntitlementViewProps) {
  const safeEntitlements = snapshotReadyServiceFacts(
    state,
    entitlements,
    [],
  );
  const canReview =
    permissions.actions?.requestReview === true &&
    actions?.custom?.requestReview !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Entitlements"}>
      <section
        data-view="EntitlementView"
        data-enterprise-task="entitlement-facts"
        data-layout={appearance?.variant ?? "facts"}
        className={resolveServiceSlotClassName(
          appearance,
          "root",
          resolveServiceAppearanceClassName(
            appearance,
            resolveServiceVariantClassName(appearance?.variant ?? "facts"),
          ),
        )}
      >
        <dl
          className={resolveServiceSlotClassName(
            appearance,
            "content",
            "grid gap-4 md:grid-cols-2",
          )}
        >
          {safeEntitlements.map((entitlement) => {
            const hasValidTemporalFacts =
              (entitlement.validFrom === undefined ||
                isStrictServiceTemporalValue(entitlement.validFrom)) &&
              (entitlement.validUntil === undefined ||
                isStrictServiceTemporalValue(entitlement.validUntil)) &&
              (entitlement.validFrom === undefined ||
                entitlement.validUntil === undefined ||
                Date.parse(entitlement.validUntil) >=
                  Date.parse(entitlement.validFrom));
            return (
            <div
              key={entitlement.id}
              data-entitlement-id={entitlement.id}
              className={resolveServiceSlotClassName(
                appearance,
                "item",
                "grid gap-2 rounded-md border p-3",
              )}
            >
              <dt className="flex items-center justify-between gap-2">
                <strong
                  className={resolveServiceSlotClassName(
                    appearance,
                    "heading",
                  )}
                >
                  {entitlement.label}
                </strong>
                <Badge
                  variant="outline"
                  className={resolveServiceSlotClassName(
                    appearance,
                    "status",
                  )}
                >
                  {entitlement.status}
                </Badge>
              </dt>
              <dd
                className={resolveServiceSlotClassName(appearance, "metadata")}
              >
                {entitlement.scope}
              </dd>
              {entitlement.validFrom && hasValidTemporalFacts ? (
                <dd>
                  {labels.validFrom ?? "From"}:{" "}
                  <time dateTime={entitlement.validFrom}>
                    {entitlement.validFrom}
                  </time>
                </dd>
              ) : entitlement.validFrom ? (
                <dd>
                  {labels.validFrom ?? "From"}: {entitlement.validFrom}
                </dd>
              ) : null}
              {entitlement.validUntil && hasValidTemporalFacts ? (
                <dd>
                  {labels.validUntil ?? "Until"}:{" "}
                  <time dateTime={entitlement.validUntil}>
                    {entitlement.validUntil}
                  </time>
                </dd>
              ) : entitlement.validUntil ? (
                <dd>
                  {labels.validUntil ?? "Until"}: {entitlement.validUntil}
                </dd>
              ) : null}
              {canReview && hasValidTemporalFacts ? (
                <dd>
                  <Button
                    type="button"
                    data-action="request-review"
                    className={resolveServiceSlotClassName(
                      appearance,
                      "actions",
                    )}
                    onClick={() =>
                      actions?.custom?.requestReview?.({
                        entitlementId: entitlement.id,
                        expectedStatus: entitlement.status,
                        expectedScope: entitlement.scope,
                      })
                    }
                  >
                    {labels.review ?? "Request review"}
                  </Button>
                </dd>
              ) : null}
            </div>
            );
          })}
        </dl>
      </section>
    </BusinessSurface>
  );
}

export const entitlementViewDescriptor =
  defineEnterpriseServiceDescriptor<EntitlementViewActions>({
    name: "EntitlementView",
    description:
      "Host-provided service scope, validity, and entitlement status facts.",
    capabilities: ["entitlement-facts", "validity-display", "review-intent"],
    actions: ["requestReview"],
    requiredInputs: ["entitlements"],
    variants: ["facts", "compact"],
    baseComponents: ["Badge", "Button"],
    useWhen: "Supplied service entitlements need review.",
    avoidWhen: "Entitlement eligibility would need to be inferred by the view.",
  });
