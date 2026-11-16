import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseWorkspaceDescriptor,
  type EnterpriseWorkspaceBaseProps,
  isOptionalWorkspaceString,
  resolveWorkspaceAppearanceClassName,
  resolveWorkspaceSlotClassName,
  snapshotReadyWorkspaceFacts,
} from "../shared/workspaceModels";

export interface WorkspaceTab {
  readonly id: string;
  readonly label: string;
}
export interface WorkspaceTabsViewActions {
  readonly activateTab: {
    readonly tabId: string;
    readonly expectedActiveTabId?: string;
  };
}
export type WorkspaceTabsViewVariant = "underline" | "pills";
export interface WorkspaceTabsViewProps
  extends EnterpriseWorkspaceBaseProps<
    WorkspaceTabsViewActions,
    WorkspaceTabsViewVariant
  > {
  readonly tabs: readonly WorkspaceTab[];
  readonly activeTabId?: string;
}
export function WorkspaceTabsView({
  tabs,
  activeTabId,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: WorkspaceTabsViewProps) {
  const safeTabs = snapshotReadyWorkspaceFacts(state, tabs, []);
  return (
    <BusinessSurface state={state} title={labels.title ?? "Workspace tabs"}>
      <div
        data-view="WorkspaceTabsView"
        data-active-tab={activeTabId}
        className={resolveWorkspaceSlotClassName(
          appearance,
          "navigation",
          resolveWorkspaceAppearanceClassName(
            appearance,
            appearance?.variant === "pills"
              ? "flex flex-wrap rounded-lg border"
              : "flex border-b",
          ),
        )}
        role="tablist"
      >
        {safeTabs.map((tab) => (
          <Button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={tab.id === activeTabId}
            data-item
            className={resolveWorkspaceSlotClassName(
              appearance,
              "actions",
              resolveWorkspaceSlotClassName(appearance, "item", ""),
            )}
            data-tab-id={tab.id}
            variant={tab.id === activeTabId ? "default" : "ghost"}
            disabled={
              !isOptionalWorkspaceString(activeTabId) ||
              !permissions.actions?.activateTab ||
              !actions?.custom?.activateTab
            }
            onClick={() =>
              actions?.custom?.activateTab?.({
                tabId: tab.id,
                expectedActiveTabId: activeTabId,
              })
            }
          >
            {tab.label}
          </Button>
        ))}
      </div>
    </BusinessSurface>
  );
}
export type WorkspaceTabsViewAppearance =
  WorkspaceTabsViewProps["appearance"];
export const workspaceTabsViewDescriptor =
  defineEnterpriseWorkspaceDescriptor<WorkspaceTabsViewActions>({
    name: "WorkspaceTabsView",
    description: "Controlled workspace tab navigation.",
    capabilities: ["controlled-tabs"],
    actions: ["activateTab"],
    requiredInputs: ["tabs", "activeTabId"],
    variants: ["underline", "pills"],
    baseComponents: ["Button"],
    useWhen: "A host controls the active workspace tab.",
    avoidWhen: "The component should own navigation authority.",
  });
