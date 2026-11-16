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

export interface BreadcrumbItem {
  readonly id: string;
  readonly label: string;
}
export interface BreadcrumbViewActions {
  readonly navigate: {
    readonly itemId: string;
    readonly currentId: string;
  };
}
export type BreadcrumbViewVariant = "trail" | "stacked";
export interface BreadcrumbViewProps
  extends EnterpriseWorkspaceBaseProps<
    BreadcrumbViewActions,
    BreadcrumbViewVariant
  > {
  readonly items: readonly BreadcrumbItem[];
  readonly currentId: string;
}
export function BreadcrumbView({
  items,
  currentId,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: BreadcrumbViewProps) {
  const safeItems = snapshotReadyWorkspaceFacts(state, items, []);
  return (
    <BusinessSurface state={state} title={labels.title ?? "Breadcrumb"}>
      <nav
        data-view="BreadcrumbView"
        aria-label={labels.title ?? "Breadcrumb"}
        className={resolveWorkspaceAppearanceClassName(
          appearance,
          appearance?.variant === "stacked" ? "grid" : "flex items-center",
        )}
      >
        <ol className={appearance?.variant === "stacked" ? "grid" : "flex"}>
          {safeItems.map((item) => (
            <li
              key={item.id}
              data-breadcrumb-id={item.id}
              data-item
              className={resolveWorkspaceSlotClassName(appearance, "item", "")}
            >
              {item.id === currentId ? (
                <span aria-current="page">{item.label}</span>
              ) : isNonEmptyWorkspaceString(currentId) &&
                permissions.actions?.navigate &&
                actions?.custom?.navigate ? (
                <Button
                  type="button"
                  variant="link"
                  className={resolveWorkspaceSlotClassName(
                    appearance,
                    "actions",
                    "",
                  )}
                  onClick={() =>
                    actions.custom?.navigate?.({
                      itemId: item.id,
                      currentId,
                    })
                  }
                >
                  {item.label}
                </Button>
              ) : (
                <span>{item.label}</span>
              )}
            </li>
          ))}
        </ol>
      </nav>
    </BusinessSurface>
  );
}
export type BreadcrumbViewAppearance = BreadcrumbViewProps["appearance"];
export const breadcrumbViewDescriptor =
  defineEnterpriseWorkspaceDescriptor<BreadcrumbViewActions>({
    name: "BreadcrumbView",
    description: "Controlled hierarchical navigation trail.",
    capabilities: ["hierarchy-navigation"],
    actions: ["navigate"],
    requiredInputs: ["items", "currentId"],
    variants: ["trail", "stacked"],
    baseComponents: ["Button"],
    useWhen: "A host supplies a known hierarchy and current node.",
    avoidWhen: "The hierarchy would need to be inferred.",
  });
