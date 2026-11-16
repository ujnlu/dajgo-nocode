import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseWorkspaceDescriptor,
  type EnterpriseWorkspaceBaseProps,
  resolveWorkspaceAppearanceClassName,
  resolveWorkspaceSlotClassName,
  snapshotReadyWorkspaceFacts,
} from "../shared/workspaceModels";

export interface QuickAction {
  readonly id: string;
  readonly label: string;
}
export interface QuickActionsViewActions {
  readonly invokeAction: { readonly actionId: string };
}
export type QuickActionsViewVariant = "grid" | "row";
export interface QuickActionsViewProps
  extends EnterpriseWorkspaceBaseProps<
    QuickActionsViewActions,
    QuickActionsViewVariant
  > {
  readonly items: readonly QuickAction[];
}
export function QuickActionsView({
  items,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: QuickActionsViewProps) {
  const safeItems = snapshotReadyWorkspaceFacts(state, items, []);
  return (
    <BusinessSurface state={state} title={labels.title ?? "Quick actions"}>
      <menu
        data-view="QuickActionsView"
        className={resolveWorkspaceAppearanceClassName(
          appearance,
          appearance?.variant === "row" ? "flex flex-wrap" : "grid grid-cols-2",
        )}
      >
        {safeItems.map((item) => (
          <li
            key={item.id}
            data-item
            className={resolveWorkspaceSlotClassName(appearance, "item", "")}
          >
            {permissions.actions?.invokeAction &&
            actions?.custom?.invokeAction ? (
              <Button
                type="button"
                data-action-id={item.id}
                className={resolveWorkspaceSlotClassName(
                  appearance,
                  "actions",
                  "",
                )}
                onClick={() =>
                  actions.custom?.invokeAction?.({ actionId: item.id })
                }
              >
                {item.label}
              </Button>
            ) : null}
          </li>
        ))}
      </menu>
    </BusinessSurface>
  );
}
export type QuickActionsViewAppearance = QuickActionsViewProps["appearance"];
export const quickActionsViewDescriptor =
  defineEnterpriseWorkspaceDescriptor<QuickActionsViewActions>({
    name: "QuickActionsView",
    description: "Compact authorized actions supplied by the host.",
    capabilities: ["quick-actions"],
    actions: ["invokeAction"],
    requiredInputs: ["items"],
    variants: ["grid", "row"],
    baseComponents: ["Button"],
    useWhen: "A short supplied action set needs fast access.",
    avoidWhen: "Actions should be inferred from records.",
  });
