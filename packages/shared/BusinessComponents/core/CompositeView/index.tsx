import { type ReactNode, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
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

export interface CompositeRegion {
  readonly id: string;
  readonly label: string;
  readonly content: ReactNode;
}
export type CompositeViewSlot =
  | "root"
  | "navigation"
  | "region"
  | "content";
export type CompositeViewAppearance = BusinessAppearance<
  "stack" | "workspace" | "focus",
  CompositeViewSlot
>;
export interface CompositeViewProps {
  readonly state: BusinessDataState;
  readonly labels: BusinessLabels;
  readonly regions: readonly CompositeRegion[];
  readonly activeRegion: string;
  readonly onRegionChange?: (regionId: string) => void;
  readonly appearance?: CompositeViewAppearance;
}

export function CompositeView({
  state,
  labels,
  regions,
  activeRegion,
  onRegionChange,
  appearance,
}: CompositeViewProps) {
  const [visibleRegion, setVisibleRegion] = useState(activeRegion);
  useEffect(() => setVisibleRegion(activeRegion), [activeRegion]);
  const selected = regions.find((region) => region.id === visibleRegion);
  const variant = appearance?.variant ?? "workspace";

  return (
    <BusinessSurface
      state={state}
      title={labels.title ?? "Workspace"}
      description={labels.description}
      appearance={{
        variant: "workspace",
        classNames: {
          root: resolveCoreAppearanceClassName(appearance),
          header: "grid-cols-1",
          toolbar: "col-start-1 row-start-auto justify-self-stretch",
        },
      }}
      toolbar={
        state.status === "ready" && variant === "workspace" ? (
          <nav
            aria-label={labels.navigation ?? "Workspace regions"}
            data-result-selector-group="regions"
            style={{ flexWrap: "nowrap" }}
            className={
              appearance?.classNames?.navigation ??
              `${coreRecipes.actions} max-w-full flex-nowrap overflow-x-auto pb-2 max-sm:pb-2`
            }
          >
            {regions.map((region) => (
              <Button
                key={region.id}
                type="button"
                size="sm"
                variant={region.id === visibleRegion ? "default" : "ghost"}
                data-region-id={region.id}
                data-result-selector-option={region.id}
                aria-current={region.id === visibleRegion ? "page" : undefined}
                onClick={() => {
                  setVisibleRegion(region.id);
                  onRegionChange?.(region.id);
                }}
              >
                {region.label}
              </Button>
            ))}
          </nav>
        ) : undefined
      }
    >
      <div
        data-view="CompositeView"
        data-active-region={visibleRegion}
        data-result-region="regions"
        data-layout={variant}
        className={
          appearance?.classNames?.content ??
          (variant === "stack" ? coreRecipes.stack : "min-w-0")
        }
      >
        {variant === "stack"
          ? regions.map((region) => (
              <section
                key={region.id}
                data-region-content={region.id}
                className={appearance?.classNames?.region}
              >
                <h3>{region.label}</h3>
                {region.content}
              </section>
            ))
          : selected?.content}
      </div>
    </BusinessSurface>
  );
}

export const compositeViewDescriptor = defineCoreDescriptor({
  name: "CompositeView",
  category: "core",
  description: "Host-controlled workspace that coordinates multiple semantic regions.",
  capabilities: ["region-composition", "workspace-navigation", "controlled-state"],
  industryTags: ["cross-industry"],
  useWhen: ["One task needs several related child views in a single workspace."],
  avoidWhen: ["Content is a simple linear section or unrelated destinations."],
  variants: ["stack", "workspace", "focus"],
  baseComponents: ["Card", "Button"],
  sharedComponents: ["BusinessSurface"],
  actions: ["change-region"],
  states: coreDataStates,
  responsive: ["region navigation wraps", "focused region stays primary"],
  copyRoot: "core/CompositeView",
  example: "examples/core/CompositeView.tsx",
});
