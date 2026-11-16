import type { KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseWorkspaceDescriptor,
  type EnterpriseWorkspaceBaseProps,
  isNonEmptyWorkspaceString,
  isOptionalWorkspaceString,
  resolveWorkspaceAppearanceClassName,
  resolveWorkspaceSlotClassName,
  snapshotReadyWorkspaceFacts,
} from "../shared/workspaceModels";

export interface DynamicTab {
  readonly id: string;
  readonly label: string;
  readonly content: string;
  readonly closable?: boolean;
  readonly revision: number;
}
export interface DynamicTabsViewActions {
  readonly activateTab: {
    readonly tabId: string;
    readonly expectedActiveTabId?: string;
  };
  readonly closeTab: {
    readonly tabId: string;
    readonly expectedRevision: number;
  };
}
export type DynamicTabsViewVariant = "scroll" | "wrap";
export interface DynamicTabsViewProps
  extends EnterpriseWorkspaceBaseProps<
    DynamicTabsViewActions,
    DynamicTabsViewVariant
  > {
  readonly tabs: readonly DynamicTab[];
  readonly activeTabId?: string;
}
export function DynamicTabsView({
  tabs,
  activeTabId,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: DynamicTabsViewProps) {
  const safeTabs = snapshotReadyWorkspaceFacts(state, tabs, []).filter(
    (tab) =>
      isNonEmptyWorkspaceString(tab.label) &&
      typeof tab.content === "string" &&
      Number.isInteger(tab.revision) &&
      tab.revision >= 0,
  );
  const focusableTabId = safeTabs.some((tab) => tab.id === activeTabId)
    ? activeTabId
    : safeTabs[0]?.id;
  const focusRelativeTab = (
    event: KeyboardEvent<HTMLButtonElement>,
  ) => {
    const tabs = Array.from(
      event.currentTarget
        .closest('[role="tablist"]')
        ?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? [],
    );
    const currentIndex = tabs.indexOf(event.currentTarget);
    if (currentIndex < 0 || tabs.length === 0) return;
    const targetIndex =
      event.key === "ArrowRight"
        ? (currentIndex + 1) % tabs.length
        : event.key === "ArrowLeft"
          ? (currentIndex - 1 + tabs.length) % tabs.length
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? tabs.length - 1
              : undefined;
    if (targetIndex !== undefined) {
      event.preventDefault();
      tabs[targetIndex]?.focus();
    }
  };
  return (
    <BusinessSurface state={state} title={labels.title ?? "Dynamic tabs"}>
      <div
        data-view="DynamicTabsView"
        className={resolveWorkspaceAppearanceClassName(
          appearance,
          "grid",
        )}
      >
        <div
          role="tablist"
          aria-label={labels.title ?? "Dynamic tabs"}
          className={resolveWorkspaceSlotClassName(
            appearance,
            "navigation",
            appearance?.variant === "wrap"
              ? "flex flex-wrap"
              : "flex overflow-x-auto",
          )}
        >
          {safeTabs.map((tab) => (
            <div
              key={tab.id}
              role="presentation"
              data-tab-id={tab.id}
              data-item
              className={resolveWorkspaceSlotClassName(
                appearance,
                "item",
                "",
              )}
            >
              <Button
                id={`workspace-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={tab.id === activeTabId}
                aria-controls={`workspace-panel-${tab.id}`}
                tabIndex={tab.id === focusableTabId ? 0 : -1}
                className={resolveWorkspaceSlotClassName(
                  appearance,
                  "actions",
                  "",
                )}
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
                onKeyDown={focusRelativeTab}
              >
                {tab.label}
              </Button>
              {tab.closable &&
              Number.isInteger(tab.revision) &&
              tab.revision >= 0 &&
              permissions.actions?.closeTab &&
              actions?.custom?.closeTab ? (
                <Button
                  type="button"
                  variant="ghost"
                  aria-label={`${labels.close ?? "Close"} ${tab.label}`}
                  data-action="close-tab"
                  className={resolveWorkspaceSlotClassName(
                    appearance,
                    "actions",
                    "",
                  )}
                  onClick={() =>
                    actions.custom?.closeTab?.({
                      tabId: tab.id,
                      expectedRevision: tab.revision,
                    })
                  }
                >
                  ×
                </Button>
              ) : null}
            </div>
          ))}
        </div>
        {safeTabs.map((tab) =>
          tab.id === activeTabId ? (
            <section
              key={`${tab.id}-panel`}
              id={`workspace-panel-${tab.id}`}
              role="tabpanel"
              aria-labelledby={`workspace-tab-${tab.id}`}
              className={resolveWorkspaceSlotClassName(
                appearance,
                "content",
                "",
              )}
            >
              {tab.content}
            </section>
          ) : null,
        )}
      </div>
    </BusinessSurface>
  );
}
export type DynamicTabsViewAppearance = DynamicTabsViewProps["appearance"];
export const dynamicTabsViewDescriptor =
  defineEnterpriseWorkspaceDescriptor<DynamicTabsViewActions>({
    name: "DynamicTabsView",
    description: "Controlled activation and closure of supplied tabs.",
    capabilities: ["dynamic-tabs", "close-tab"],
    actions: ["activateTab", "closeTab"],
    requiredInputs: ["tabs", "activeTabId"],
    variants: ["scroll", "wrap"],
    baseComponents: ["Button"],
    useWhen: "Host-owned tabs can be activated or closed.",
    avoidWhen: "Closing a tab should happen without host authority.",
  });
