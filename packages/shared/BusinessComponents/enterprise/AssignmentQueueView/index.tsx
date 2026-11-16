import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseServiceDescriptor,
  type EnterpriseServiceBaseProps,
  resolveServiceAppearanceClassName,
  resolveServiceSlotClassName,
  resolveServiceVariantClassName,
  snapshotReadyServiceFacts,
} from "../shared/serviceModels";

export interface AssignmentQueueItem {
  readonly id: string;
  readonly title: string;
  readonly status: string;
  readonly targetAssigneeId?: string;
}
export interface AssignmentQueueViewActions {
  readonly assign: {
    readonly itemId: string;
    readonly targetAssigneeId: string;
    readonly expectedStatus: string;
  };
}
export type AssignmentQueueViewVariant = "queue" | "compact";
export interface AssignmentQueueViewProps
  extends EnterpriseServiceBaseProps<
    AssignmentQueueViewActions,
    AssignmentQueueViewVariant
  > {
  readonly items: readonly AssignmentQueueItem[];
}

export function AssignmentQueueView({
  items,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: AssignmentQueueViewProps) {
  const safeItems = snapshotReadyServiceFacts(state, items, []);
  return (
    <BusinessSurface state={state} title={labels.title ?? "Assignment queue"}>
      <section
        data-view="AssignmentQueueView"
        data-enterprise-task="assignment-queue"
        data-layout={appearance?.variant ?? "queue"}
        className={resolveServiceSlotClassName(
          appearance,
          "root",
          resolveServiceAppearanceClassName(
            appearance,
            resolveServiceVariantClassName(appearance?.variant ?? "queue"),
          ),
        )}
      >
        <ol
          className={resolveServiceSlotClassName(
            appearance,
            "content",
            "grid gap-3",
          )}
        >
          {safeItems.map((item) => {
            const targetAssigneeId = item.targetAssigneeId;
            const canAssign =
              targetAssigneeId !== undefined &&
              permissions.actions?.assign === true &&
              actions?.custom?.assign !== undefined;
            return (
              <li
                key={item.id}
                data-item-id={item.id}
                className={resolveServiceSlotClassName(
                  appearance,
                  "item",
                  "flex flex-wrap items-center justify-between gap-3 rounded-md border p-3",
                )}
              >
                <strong
                  className={resolveServiceSlotClassName(
                    appearance,
                    "heading",
                  )}
                >
                  {item.title}
                </strong>
                <Badge
                  variant="outline"
                  className={resolveServiceSlotClassName(
                    appearance,
                    "status",
                    resolveServiceSlotClassName(appearance, "metadata"),
                  )}
                >
                  {item.status}
                </Badge>
                {canAssign ? (
                  <Button
                    type="button"
                    data-action="assign"
                    className={resolveServiceSlotClassName(
                      appearance,
                      "actions",
                    )}
                    onClick={() =>
                      actions?.custom?.assign?.({
                        itemId: item.id,
                        targetAssigneeId,
                        expectedStatus: item.status,
                      })
                    }
                  >
                    {labels.assign ?? "Assign"}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ol>
      </section>
    </BusinessSurface>
  );
}

export const assignmentQueueViewDescriptor =
  defineEnterpriseServiceDescriptor<AssignmentQueueViewActions>({
    name: "AssignmentQueueView",
    description:
      "Unassigned service work with supplied target-assignee intents.",
    capabilities: ["assignment-queue", "status-display", "assignment-intent"],
    actions: ["assign"],
    requiredInputs: ["items"],
    variants: ["queue", "compact"],
    baseComponents: ["Badge", "Button"],
    useWhen: "Supplied work and assignee targets need assignment.",
    avoidWhen: "Ownership would need to be inferred.",
  });
