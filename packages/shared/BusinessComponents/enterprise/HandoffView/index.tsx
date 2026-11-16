import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseWorkspaceDescriptor,
  type EnterpriseWorkspaceBaseProps,
  isNonEmptyWorkspaceString,
  resolveWorkspaceAppearanceClassName,
  resolveWorkspaceSlotClassName,
  snapshotReadyWorkspaceFacts,
} from "../shared/workspaceModels";

export interface WorkHandoff {
  readonly id: string;
  readonly title: string;
  readonly fromLabel: string;
  readonly toLabel: string;
  readonly status: string;
}
export interface HandoffViewActions {
  readonly acceptHandoff: {
    readonly handoffId: string;
    readonly expectedStatus: string;
  };
}
export type HandoffViewVariant = "queue" | "cards";
export interface HandoffViewProps
  extends EnterpriseWorkspaceBaseProps<
    HandoffViewActions,
    HandoffViewVariant
  > {
  readonly handoffs: readonly WorkHandoff[];
}
export function HandoffView({
  handoffs,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: HandoffViewProps) {
  const safeHandoffs = snapshotReadyWorkspaceFacts(state, handoffs, []);
  return (
    <BusinessSurface state={state} title={labels.title ?? "Handoffs"}>
      <section
        data-view="HandoffView"
        className={resolveWorkspaceAppearanceClassName(
          appearance,
          appearance?.variant === "cards"
            ? "grid sm:grid-cols-2"
            : "grid divide-y",
        )}
      >
        {safeHandoffs.map((handoff) => (
          <article
            key={handoff.id}
            data-handoff-id={handoff.id}
            data-item
            className={resolveWorkspaceSlotClassName(appearance, "item", "")}
          >
            <h3>{handoff.title}</h3>
            <p>{`${handoff.fromLabel} → ${handoff.toLabel}`}</p>
            <Badge
              variant="outline"
              className={resolveWorkspaceSlotClassName(
                appearance,
                "status",
                "",
              )}
            >
              {handoff.status}
            </Badge>
            {isNonEmptyWorkspaceString(handoff.status) &&
            permissions.actions?.acceptHandoff &&
            actions?.custom?.acceptHandoff ? (
              <Button
                type="button"
                className={resolveWorkspaceSlotClassName(
                  appearance,
                  "actions",
                  "",
                )}
                onClick={() =>
                  actions.custom?.acceptHandoff?.({
                    handoffId: handoff.id,
                    expectedStatus: handoff.status,
                  })
                }
              >
                {labels.accept ?? "Accept"}
              </Button>
            ) : null}
          </article>
        ))}
      </section>
    </BusinessSurface>
  );
}
export type HandoffViewAppearance = HandoffViewProps["appearance"];
export const handoffViewDescriptor =
  defineEnterpriseWorkspaceDescriptor<HandoffViewActions>({
    name: "HandoffView",
    description: "Explicit work handoffs with optimistic status authority.",
    capabilities: ["work-handoff"],
    actions: ["acceptHandoff"],
    requiredInputs: ["handoffs"],
    variants: ["queue", "cards"],
    baseComponents: ["Badge", "Button"],
    useWhen: "Supplied handoffs require explicit acceptance.",
    avoidWhen: "Ownership should change implicitly.",
  });
