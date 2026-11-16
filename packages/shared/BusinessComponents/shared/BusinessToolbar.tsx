import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  type BusinessActions,
  type BusinessDataState,
  type BusinessLabels,
  type BusinessPermissions,
  type BusinessRecord,
  defineBusinessClassNames,
} from "../contracts";
import { BusinessDataState as DataState } from "./BusinessDataState";
import {
  businessSlotClassName,
  type SharedBusinessAppearance,
} from "./businessAppearance";

export type BusinessToolbarSlot =
  | "root"
  | "toolbar"
  | "leading"
  | "actions"
  | "create";
export type BusinessToolbarVariant = "default" | "compact";

export const defineBusinessToolbarClassNames =
  defineBusinessClassNames<BusinessToolbarSlot>();

export interface BusinessToolbarProps<
  TRecord extends BusinessRecord = BusinessRecord,
  TCreatePayload = TRecord["values"],
> {
  readonly state: BusinessDataState;
  readonly permissions: BusinessPermissions;
  readonly actions?: BusinessActions<TRecord, TCreatePayload>;
  readonly createPayload?: TCreatePayload;
  readonly labels: BusinessLabels;
  readonly appearance?: SharedBusinessAppearance<
    BusinessToolbarVariant,
    BusinessToolbarSlot
  >;
  readonly children?: ReactNode;
}

export function BusinessToolbar<
  TRecord extends BusinessRecord = BusinessRecord,
  TCreatePayload = TRecord["values"],
>({
  state,
  permissions,
  actions,
  createPayload,
  labels,
  appearance,
  children,
}: BusinessToolbarProps<TRecord, TCreatePayload>) {
  const canCreate =
    permissions.canCreate &&
    actions?.onCreate !== undefined &&
    createPayload !== undefined;

  return (
    <DataState state={state}>
      <div
        role="toolbar"
        data-business-component="toolbar"
        data-variant={appearance?.variant ?? "default"}
        className={businessSlotClassName(
          appearance,
          "root",
          "flex items-center justify-between gap-3",
        )}
      >
        <div className={businessSlotClassName(appearance, "leading")}>
          {children}
        </div>
        <div
          className={businessSlotClassName(
            appearance,
            "actions",
            businessSlotClassName(appearance, "toolbar", "flex gap-2"),
          )}
        >
          {canCreate ? (
            <Button
              type="button"
              data-action="create"
              onClick={() => actions.onCreate?.(createPayload)}
              className={businessSlotClassName(appearance, "create")}
            >
              {labels.create ?? "Create"}
            </Button>
          ) : null}
        </div>
      </div>
    </DataState>
  );
}
