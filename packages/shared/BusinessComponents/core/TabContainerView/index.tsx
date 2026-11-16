import type { ReactNode } from "react";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import type {
  BusinessAppearance,
  BusinessDataState,
  BusinessLabels,
} from "../../contracts";
import { BusinessSurface } from "../../shared";
import {
  coreDataStates,
  defineCoreDescriptor,
  resolveCoreAppearanceClassName,
} from "../shared";

export interface TabContainerItem {
  readonly id: string;
  readonly label: string;
  readonly content: ReactNode;
  readonly disabled?: boolean;
}
export type TabContainerViewSlot =
  | "root"
  | "tabs"
  | "list"
  | "trigger"
  | "content";
export type TabContainerViewAppearance = BusinessAppearance<
  "line" | "pills" | "contained",
  TabContainerViewSlot
>;
export interface TabContainerViewProps {
  readonly state: BusinessDataState;
  readonly labels: BusinessLabels;
  readonly tabs: readonly TabContainerItem[];
  readonly value: string;
  readonly onValueChange?: (value: string) => void;
  readonly appearance?: TabContainerViewAppearance;
}

export function TabContainerView({
  state,
  labels,
  tabs,
  value,
  onValueChange,
  appearance,
}: TabContainerViewProps) {
  const variant = appearance?.variant ?? "line";
  const listClassName =
    variant === "pills"
      ? "rounded-full"
      : variant === "contained"
        ? "w-full justify-start"
        : "rounded-none border-b bg-transparent";
  return (
    <BusinessSurface
      state={state}
      title={labels.title ?? "Sections"}
      description={labels.description}
      appearance={{
        variant: "panel",
        classNames: { root: resolveCoreAppearanceClassName(appearance) },
      }}
    >
      <Tabs
        value={value}
        onValueChange={onValueChange}
        activationMode="manual"
        data-view="TabContainerView"
        data-variant={variant}
        data-layout={variant}
        data-result-region="tabs"
        className={appearance?.classNames?.tabs}
      >
        <TabsList
          data-result-selector-group="tabs"
          className={["min-h-11", appearance?.classNames?.list ?? listClassName]
            .filter(Boolean)
            .join(" ")}
        >
          {tabs.map((tab) => (
            <TabsTrigger
              key={tab.id}
              value={tab.id}
              disabled={tab.disabled}
              data-tab-id={tab.id}
              data-result-selector-option={tab.id}
              className={["min-h-11", appearance?.classNames?.trigger]
                .filter(Boolean)
                .join(" ")}
            >
              {tab.label}
            </TabsTrigger>
          ))}
        </TabsList>
        {tabs.map((tab) => (
          <TabsContent
            key={tab.id}
            value={tab.id}
            className={appearance?.classNames?.content}
          >
            {tab.content}
          </TabsContent>
        ))}
      </Tabs>
    </BusinessSurface>
  );
}

export const tabContainerViewDescriptor = defineCoreDescriptor({
  name: "TabContainerView",
  category: "core",
  description: "Controlled in-page tabs for peer sections of one business object.",
  capabilities: ["tab-navigation", "content-composition", "controlled-state"],
  industryTags: ["cross-industry"],
  useWhen: ["Peer content sections share one page and context."],
  avoidWhen: ["Sections represent global destinations or a sequential workflow."],
  variants: ["line", "pills", "contained"],
  baseComponents: ["Tabs", "Card"],
  sharedComponents: ["BusinessSurface"],
  actions: ["change-tab"],
  states: coreDataStates,
  responsive: ["tab list remains horizontally accessible"],
  copyRoot: "core/TabContainerView",
  example: "examples/core/TabContainerView.tsx",
});
