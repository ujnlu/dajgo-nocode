import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseServiceDescriptor,
  type EnterpriseServiceBaseProps,
  isChecklistComplete,
  isSuppliedServiceIdentifier,
  resolveServiceAppearanceClassName,
  resolveServiceSlotClassName,
  resolveServiceVariantClassName,
  snapshotReadyServiceFacts,
} from "../shared/serviceModels";

export interface ResolutionChecklistItem {
  readonly id: string;
  readonly label: string;
  readonly status: "pending" | "complete" | "blocked";
  readonly required: boolean;
}
export interface ResolutionChecklistViewActions {
  readonly setCompletion: {
    readonly incidentId: string;
    readonly itemId: string;
    readonly complete: boolean;
    readonly expectedStatus: ResolutionChecklistItem["status"];
  };
}
export type ResolutionChecklistViewVariant = "checklist" | "compact";
export interface ResolutionChecklistViewProps
  extends EnterpriseServiceBaseProps<
    ResolutionChecklistViewActions,
    ResolutionChecklistViewVariant
  > {
  readonly incidentId: string;
  readonly items: readonly ResolutionChecklistItem[];
}

export function ResolutionChecklistView({
  incidentId,
  items,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: ResolutionChecklistViewProps) {
  const safeItems = snapshotReadyServiceFacts(state, items, []);
  const canChange =
    isSuppliedServiceIdentifier(incidentId) &&
    permissions.actions?.setCompletion === true &&
    actions?.custom?.setCompletion !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Resolution checklist"}>
      <section
        data-view="ResolutionChecklistView"
        data-enterprise-task="incident-resolution-checklist"
        data-layout={appearance?.variant ?? "checklist"}
        data-required-complete={isChecklistComplete(safeItems)}
        className={resolveServiceSlotClassName(
          appearance,
          "root",
          resolveServiceAppearanceClassName(
            appearance,
            resolveServiceVariantClassName(
              appearance?.variant ?? "checklist",
            ),
          ),
        )}
      >
        <ul
          className={resolveServiceSlotClassName(
            appearance,
            "content",
            "grid gap-3",
          )}
        >
          {safeItems.map((item) => (
            <li
              key={item.id}
              data-item-id={item.id}
              className={resolveServiceSlotClassName(
                appearance,
                "item",
                "flex flex-wrap items-center justify-between gap-3 rounded-md border p-3",
              )}
            >
              <span
                className={resolveServiceSlotClassName(appearance, "heading")}
              >
                {item.label}
              </span>
              <Badge
                variant="outline"
                className={resolveServiceSlotClassName(appearance, "status")}
              >
                {item.status}
              </Badge>
              {item.required ? (
                <span
                  className={resolveServiceSlotClassName(
                    appearance,
                    "metadata",
                  )}
                >
                  {labels.required ?? "Required"}
                </span>
              ) : null}
              {canChange && item.status !== "blocked" ? (
                <Button
                  type="button"
                  variant="outline"
                  data-action="set-completion"
                  className={resolveServiceSlotClassName(
                    appearance,
                    "actions",
                  )}
                  onClick={() =>
                    actions?.custom?.setCompletion?.({
                      incidentId,
                      itemId: item.id,
                      complete: item.status !== "complete",
                      expectedStatus: item.status,
                    })
                  }
                >
                  {item.status === "complete"
                    ? labels.reopen ?? "Reopen"
                    : labels.complete ?? "Complete"}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      </section>
    </BusinessSurface>
  );
}

export const resolutionChecklistViewDescriptor =
  defineEnterpriseServiceDescriptor<ResolutionChecklistViewActions>({
    name: "ResolutionChecklistView",
    description:
      "Incident-scoped required resolution facts with expected-state completion.",
    capabilities: ["resolution-items", "required-state", "completion-intent"],
    actions: ["setCompletion"],
    requiredInputs: ["incidentId", "items"],
    variants: ["checklist", "compact"],
    baseComponents: ["Badge", "Button"],
    useWhen: "An incident has supplied resolution steps and completion state.",
    avoidWhen: "Resolution requirements would need to be invented.",
  });
