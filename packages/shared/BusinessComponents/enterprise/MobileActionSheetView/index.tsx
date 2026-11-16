import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseWorkspaceDescriptor,
  type EnterpriseWorkspaceBaseProps,
  resolveWorkspaceAppearanceClassName,
  resolveWorkspaceSlotClassName,
  snapshotReadyWorkspaceFacts,
} from "../shared/workspaceModels";

export interface MobileSheetAction {
  readonly id: string;
  readonly label: string;
  readonly destructive?: boolean;
}
export interface MobileActionSheetViewActions {
  readonly chooseAction: { readonly actionId: string };
}
export type MobileActionSheetViewVariant = "sheet" | "popover";
export interface MobileActionSheetViewProps
  extends EnterpriseWorkspaceBaseProps<
    MobileActionSheetViewActions,
    MobileActionSheetViewVariant
  > {
  readonly items: readonly MobileSheetAction[];
}
export function MobileActionSheetView({
  items,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: MobileActionSheetViewProps) {
  const safeItems = snapshotReadyWorkspaceFacts(state, items, []);
  return (
    <BusinessSurface state={state} title={labels.title ?? "Actions"}>
      <section
        data-view="MobileActionSheetView"
        role="dialog"
        aria-label={labels.title ?? "Actions"}
        className={resolveWorkspaceAppearanceClassName(
          appearance,
          appearance?.variant === "popover"
            ? "grid max-w-sm shadow-xl"
            : "fixed inset-x-0 bottom-0 grid rounded-t-xl shadow-xl",
        )}
      >
        {safeItems.map((item) =>
          permissions.actions?.chooseAction &&
          actions?.custom?.chooseAction ? (
            <Button
              key={item.id}
              type="button"
              variant={item.destructive ? "destructive" : "ghost"}
              data-action-id={item.id}
              data-item
              className={resolveWorkspaceSlotClassName(
                appearance,
                "actions",
                resolveWorkspaceSlotClassName(appearance, "item", ""),
              )}
              onClick={() =>
                actions.custom?.chooseAction?.({ actionId: item.id })
              }
            >
              {item.label}
            </Button>
          ) : null,
        )}
      </section>
    </BusinessSurface>
  );
}
export type MobileActionSheetViewAppearance =
  MobileActionSheetViewProps["appearance"];
export const mobileActionSheetViewDescriptor =
  defineEnterpriseWorkspaceDescriptor<MobileActionSheetViewActions>({
    name: "MobileActionSheetView",
    description: "Accessible mobile action choice with supplied destructive tone.",
    capabilities: ["mobile-action-sheet"],
    actions: ["chooseAction"],
    requiredInputs: ["items"],
    variants: ["sheet", "popover"],
    baseComponents: ["Button"],
    useWhen: "Authorized actions need a mobile-first chooser.",
    avoidWhen: "Destructive tone would need inference.",
  });
