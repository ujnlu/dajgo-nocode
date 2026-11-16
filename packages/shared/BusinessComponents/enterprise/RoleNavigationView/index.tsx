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

export interface RoleNavigationItem {
  readonly id: string;
  readonly label: string;
  readonly allowedRoles: readonly string[];
}
export interface RoleNavigationViewActions {
  readonly navigate: { readonly itemId: string; readonly role: string };
}
export type RoleNavigationViewVariant = "sidebar" | "menubar";
export interface RoleNavigationViewProps
  extends EnterpriseWorkspaceBaseProps<
    RoleNavigationViewActions,
    RoleNavigationViewVariant
  > {
  readonly items: readonly RoleNavigationItem[];
  readonly currentRole: string;
}
export function RoleNavigationView({
  items,
  currentRole,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: RoleNavigationViewProps) {
  const safeItems = snapshotReadyWorkspaceFacts(state, items, []).filter(
    (item) => item.allowedRoles.includes(currentRole),
  );
  return (
    <BusinessSurface state={state} title={labels.title ?? "Role navigation"}>
      <nav
        data-view="RoleNavigationView"
        data-role={currentRole}
        aria-label={labels.title ?? "Role navigation"}
        className={resolveWorkspaceAppearanceClassName(
          appearance,
          appearance?.variant === "menubar" ? "flex" : "grid w-60",
        )}
      >
        {safeItems.map((item) => (
          <Button
            key={item.id}
            type="button"
            data-navigation-id={item.id}
            data-item
            className={resolveWorkspaceSlotClassName(
              appearance,
              "actions",
              resolveWorkspaceSlotClassName(appearance, "item", ""),
            )}
            disabled={
              !isNonEmptyWorkspaceString(currentRole) ||
              !permissions.actions?.navigate ||
              !actions?.custom?.navigate
            }
            onClick={() =>
              actions?.custom?.navigate?.({ itemId: item.id, role: currentRole })
            }
          >
            {item.label}
          </Button>
        ))}
      </nav>
    </BusinessSurface>
  );
}
export type RoleNavigationViewAppearance =
  RoleNavigationViewProps["appearance"];
export const roleNavigationViewDescriptor =
  defineEnterpriseWorkspaceDescriptor<RoleNavigationViewActions>({
    name: "RoleNavigationView",
    description: "Role-filtered navigation that never expands supplied access.",
    capabilities: ["role-navigation"],
    actions: ["navigate"],
    requiredInputs: ["items", "currentRole"],
    variants: ["sidebar", "menubar"],
    baseComponents: ["Button"],
    useWhen: "Navigation items carry explicit allowed roles.",
    avoidWhen: "Role access would need to be inferred.",
  });
