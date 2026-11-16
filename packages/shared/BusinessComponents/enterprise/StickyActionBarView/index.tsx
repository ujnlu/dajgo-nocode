import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseWorkspaceDescriptor,
  type EnterpriseWorkspaceBaseProps,
  resolveWorkspaceAppearanceClassName,
  resolveWorkspaceSlotClassName,
  snapshotReadyWorkspaceFacts,
} from "../shared/workspaceModels";

export interface StickyAction {
  readonly id: string;
  readonly label: string;
  readonly tone?: "default" | "danger";
}
export interface StickyActionBarViewActions {
  readonly invokeAction: { readonly actionId: string };
}
export type StickyActionBarViewVariant = "bottom" | "top";
export interface StickyActionBarViewProps
  extends EnterpriseWorkspaceBaseProps<
    StickyActionBarViewActions,
    StickyActionBarViewVariant
  > {
  readonly items: readonly StickyAction[];
}
export function StickyActionBarView({
  items,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: StickyActionBarViewProps) {
  const safeItems = snapshotReadyWorkspaceFacts(state, items, []);
  return (
    <BusinessSurface state={state} title={labels.title ?? "Actions"}>
      <menu
        data-view="StickyActionBarView"
        data-position={appearance?.variant ?? "bottom"}
        className={resolveWorkspaceAppearanceClassName(
          appearance,
          appearance?.variant === "top"
            ? "sticky top-0 flex border-b"
            : "sticky bottom-0 flex border-t",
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
                variant={item.tone === "danger" ? "destructive" : "default"}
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
export type StickyActionBarViewAppearance =
  StickyActionBarViewProps["appearance"];
export const stickyActionBarViewDescriptor =
  defineEnterpriseWorkspaceDescriptor<StickyActionBarViewActions>({
    name: "StickyActionBarView",
    description: "Persistent host-authorized actions with supplied tone.",
    capabilities: ["sticky-actions"],
    actions: ["invokeAction"],
    requiredInputs: ["items"],
    variants: ["bottom", "top"],
    baseComponents: ["Button"],
    useWhen: "Known actions must remain reachable while content scrolls.",
    avoidWhen: "Action authority is not supplied.",
  });
