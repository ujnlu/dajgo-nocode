import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  type ChecklistFact,
  defineEnterpriseServiceDescriptor,
  type EnterpriseServiceBaseProps,
  isChecklistComplete,
  isSuppliedServiceIdentifier,
  resolveServiceAppearanceClassName,
  resolveServiceSlotClassName,
  resolveServiceVariantClassName,
  snapshotReadyServiceFacts,
} from "../shared/serviceModels";

export interface ServiceChecklistItem extends ChecklistFact {
  readonly id: string;
  readonly label: string;
}
export interface ChecklistViewActions {
  readonly setCompletion: {
    readonly checklistId: string;
    readonly itemId: string;
    readonly complete: boolean;
    readonly expectedStatus: string;
  };
}
export type ChecklistViewVariant = "list" | "compact";
export interface ChecklistViewProps
  extends EnterpriseServiceBaseProps<
    ChecklistViewActions,
    ChecklistViewVariant
  > {
  readonly checklistId: string;
  readonly items: readonly ServiceChecklistItem[];
}

export function ChecklistView({
  checklistId,
  items,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: ChecklistViewProps) {
  const safeItems = snapshotReadyServiceFacts(state, items, []);
  const canSetCompletion =
    isSuppliedServiceIdentifier(checklistId) &&
    permissions.actions?.setCompletion === true &&
    actions?.custom?.setCompletion !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Checklist"}>
      <section
        data-view="ChecklistView"
        data-enterprise-task="service-checklist"
        data-layout={appearance?.variant ?? "list"}
        data-complete={isChecklistComplete(safeItems)}
        className={resolveServiceSlotClassName(
          appearance,
          "root",
          resolveServiceAppearanceClassName(
            appearance,
            resolveServiceVariantClassName(appearance?.variant ?? "list"),
          ),
        )}
      >
        <ul
          className={resolveServiceSlotClassName(
            appearance,
            "content",
            "grid gap-2",
          )}
        >
          {safeItems.map((item) => {
            const complete = item.status === "complete";
            return (
              <li
                key={item.id}
                className={resolveServiceSlotClassName(
                  appearance,
                  "item",
                  "flex flex-wrap items-center justify-between gap-2 border-b py-2",
                )}
              >
                <span
                  className={resolveServiceSlotClassName(
                    appearance,
                    "heading",
                  )}
                >
                  {item.label}
                  {item.required ? (
                    <span
                      className={resolveServiceSlotClassName(
                        appearance,
                        "metadata",
                        "text-muted-foreground",
                      )}
                    >
                      {" "}
                      {labels.required ?? "Required"}
                    </span>
                  ) : null}
                </span>
                <Badge
                  variant={complete ? "default" : "outline"}
                  className={resolveServiceSlotClassName(
                    appearance,
                    "status",
                  )}
                >
                  {item.status}
                </Badge>
                {canSetCompletion && item.status !== "blocked" ? (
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
                        checklistId,
                        itemId: item.id,
                        complete: !complete,
                        expectedStatus: item.status,
                      })
                    }
                  >
                    {complete
                      ? (labels.undo ?? "Mark incomplete")
                      : (labels.complete ?? "Mark complete")}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      </section>
    </BusinessSurface>
  );
}

export const checklistViewDescriptor =
  defineEnterpriseServiceDescriptor<ChecklistViewActions>({
  name: "ChecklistView",
  description:
    "Required and optional checklist facts with expected-state completion intents.",
  capabilities: ["checklist", "required-items", "completion-intent"],
  actions: ["setCompletion"],
  requiredInputs: ["checklistId", "items"],
  variants: ["list", "compact"],
  baseComponents: ["Badge", "Button"],
  useWhen: "A declared checklist needs host-authorized completion changes.",
  avoidWhen: "Completion would be inferred from an unrelated workflow state.",
  });
