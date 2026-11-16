import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import type {
  BusinessAppearance,
  BusinessDataState,
  BusinessLabels,
} from "../../contracts";
import { BusinessSurface } from "../../shared";
import {
  coreDataStates,
  coreRecipes,
  defineCoreDescriptor,
  resolveCoreAppearanceClassName,
} from "../shared";

export interface SplitPane {
  readonly label: string;
  readonly content: ReactNode;
}
export type SplitViewSlot =
  | "root"
  | "controls"
  | "panes"
  | "primary"
  | "secondary"
  | "separator";
export type SplitViewAppearance = BusinessAppearance<
  "horizontal" | "vertical" | "master-detail",
  SplitViewSlot
>;
export interface SplitViewProps {
  readonly state: BusinessDataState;
  readonly labels: BusinessLabels;
  readonly primary: SplitPane;
  readonly secondary: SplitPane;
  readonly activePane: "primary" | "secondary";
  readonly onActivePaneChange?: (pane: "primary" | "secondary") => void;
  readonly appearance?: SplitViewAppearance;
}

export function SplitView({
  state,
  labels,
  primary,
  secondary,
  activePane,
  onActivePaneChange,
  appearance,
}: SplitViewProps) {
  const variant = appearance?.variant ?? "horizontal";
  const orientation = variant === "vertical" ? "vertical" : "horizontal";
  const paneClassName =
    variant === "vertical"
      ? coreRecipes.stack
      : variant === "master-detail"
        ? "grid min-w-0 gap-4 md:grid-cols-[minmax(16rem,1fr)_minmax(0,2fr)]"
        : coreRecipes.split;
  return (
    <BusinessSurface
      state={state}
      title={labels.title ?? "Split workspace"}
      description={labels.description}
      appearance={{
        variant: "workspace",
        classNames: { root: resolveCoreAppearanceClassName(appearance) },
      }}
      toolbar={
        state.status === "ready" ? (
          <div className={appearance?.classNames?.controls ?? coreRecipes.actions}>
            <Button
              type="button"
              size="sm"
              variant={activePane === "primary" ? "default" : "ghost"}
              data-pane-id="primary"
              onClick={() => onActivePaneChange?.("primary")}
            >
              {primary.label}
            </Button>
            <Button
              type="button"
              size="sm"
              variant={activePane === "secondary" ? "default" : "ghost"}
              data-pane-id="secondary"
              onClick={() => onActivePaneChange?.("secondary")}
            >
              {secondary.label}
            </Button>
          </div>
        ) : undefined
      }
    >
      <p
        data-active-pane-result
        className="mb-3 text-sm font-medium text-muted-foreground"
      >
        {labels.currentPane ?? "Current pane"}: {activePane === "primary" ? primary.label : secondary.label}
      </p>
      <div
        data-view="SplitView"
        data-active-pane={activePane}
        data-variant={variant}
        data-orientation={orientation}
        className={appearance?.classNames?.panes ?? paneClassName}
      >
        <section
          aria-label={primary.label}
          data-pane-active={activePane === "primary"}
          className={appearance?.classNames?.primary}
        >
          {primary.content}
        </section>
        <Separator
          orientation={orientation === "vertical" ? "horizontal" : "vertical"}
          className={appearance?.classNames?.separator}
        />
        <section
          aria-label={secondary.label}
          data-pane-active={activePane === "secondary"}
          className={appearance?.classNames?.secondary}
        >
          {secondary.content}
        </section>
      </div>
    </BusinessSurface>
  );
}

export const splitViewDescriptor = defineCoreDescriptor({
  name: "SplitView",
  category: "core",
  description: "Two-pane workspace with host-controlled mobile focus.",
  capabilities: ["two-pane-layout", "master-detail", "controlled-focus"],
  industryTags: ["cross-industry"],
  useWhen: ["Two related views must remain visible together on wide screens."],
  avoidWhen: ["Content has more than two peers or follows a linear reading order."],
  variants: ["horizontal", "vertical", "master-detail"],
  baseComponents: ["Card", "Button", "Separator"],
  sharedComponents: ["BusinessSurface"],
  actions: ["change-pane"],
  states: coreDataStates,
  responsive: ["host-controlled active pane supports drill-in"],
  copyRoot: "core/SplitView",
  example: "examples/core/SplitView.tsx",
});
