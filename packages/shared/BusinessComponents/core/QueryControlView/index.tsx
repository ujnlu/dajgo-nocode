import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type {
  BusinessActions,
  BusinessAppearance,
  BusinessDataState,
  BusinessLabels,
  BusinessPermissions,
  BusinessRecord,
} from "../../contracts";
import { BusinessSurface } from "../../shared";
import {
  coreDataStates,
  coreRecipes,
  defineCoreDescriptor,
  resolveCoreAppearanceClassName,
} from "../shared";

export interface QueryControl {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly placeholder?: string;
}
export interface QueryApplyPayload {
  readonly values: Readonly<Record<string, string>>;
}
export interface QueryControlActionPayloads {
  readonly apply: QueryApplyPayload;
}
export type QueryControlViewSlot =
  | "root"
  | "controls"
  | "control"
  | "input"
  | "actions";
export type QueryControlViewAppearance = BusinessAppearance<
  "toolbar" | "panel" | "inline",
  QueryControlViewSlot
>;
export interface QueryControlViewProps {
  readonly state: BusinessDataState;
  readonly labels: BusinessLabels;
  readonly controls: readonly QueryControl[];
  readonly permissions: BusinessPermissions<QueryControlActionPayloads>;
  readonly actions?: BusinessActions<
    BusinessRecord,
    BusinessRecord["values"],
    { readonly recordId: string; readonly values: Partial<BusinessRecord["values"]> },
    QueryControlActionPayloads
  >;
  readonly appearance?: QueryControlViewAppearance;
}

export function QueryControlView({
  state,
  labels,
  controls,
  permissions,
  actions,
  appearance,
}: QueryControlViewProps) {
  const instanceId = useId();
  const [values, setValues] = useState<Readonly<Record<string, string>>>(
    Object.fromEntries(controls.map((control) => [control.id, control.value])),
  );
  const canApply = permissions.actions?.apply && actions?.custom?.apply;
  const variant = appearance?.variant ?? "toolbar";
  const controlsClassName =
    variant === "panel"
      ? coreRecipes.stack
      : variant === "inline"
        ? coreRecipes.actions
        : coreRecipes.toolbar;

  return (
    <BusinessSurface
      state={state}
      title={labels.title ?? "Search and filters"}
      description={labels.description}
      appearance={{
        variant: "inset",
        classNames: { root: resolveCoreAppearanceClassName(appearance) },
      }}
    >
      <form
        data-view="QueryControlView"
        data-variant={variant}
        data-layout={variant}
        className={appearance?.classNames?.controls ?? controlsClassName}
        onSubmit={(event) => {
          event.preventDefault();
          if (permissions.actions?.apply) {
            actions?.custom?.apply?.({ values });
          }
        }}
      >
        {controls.map((control) => (
          <div key={control.id} className={appearance?.classNames?.control}>
            <Label htmlFor={`${instanceId}-${control.id}`}>
              {control.label}
            </Label>
            <Input
              id={`${instanceId}-${control.id}`}
              name={control.id}
              value={values[control.id] ?? ""}
              placeholder={control.placeholder}
              onChange={(event) =>
                setValues((current) => ({
                  ...current,
                  [control.id]: event.currentTarget.value,
                }))
              }
              className={appearance?.classNames?.input}
            />
          </div>
        ))}
        {canApply ? (
          <Button type="submit" data-action="apply">
            {labels.apply ?? "Apply"}
          </Button>
        ) : null}
      </form>
    </BusinessSurface>
  );
}

export const queryControlViewDescriptor = defineCoreDescriptor({
  name: "QueryControlView",
  category: "core",
  description: "Declarative search and filter controls that emit a portable query payload.",
  capabilities: ["search-controls", "filter-input", "query-submit"],
  industryTags: ["cross-industry"],
  useWhen: ["Users need explicit, reusable controls for a data query."],
  avoidWhen: ["A single unstructured text search is sufficient."],
  variants: ["toolbar", "panel", "inline"],
  baseComponents: ["Input", "Label", "Button", "Card"],
  sharedComponents: ["BusinessSurface"],
  actions: ["apply"],
  states: coreDataStates,
  responsive: ["controls wrap into a vertical stack"],
  copyRoot: "core/QueryControlView",
  example: "examples/core/QueryControlView.tsx",
});
