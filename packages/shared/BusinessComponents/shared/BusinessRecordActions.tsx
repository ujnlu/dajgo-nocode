import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  type BusinessActions,
  type BusinessDataState,
  type BusinessLabels,
  type BusinessPermissions,
  type BusinessRecord,
  type DeepReadonly,
  defineBusinessClassNames,
} from "../contracts";
import { BusinessDataState as DataState } from "./BusinessDataState";
import {
  businessSlotClassName,
  type SharedBusinessAppearance,
} from "./businessAppearance";

type ActionKey<TActionPayloads extends object> = Extract<
  keyof TActionPayloads,
  string
>;

type CustomCallbacks<TActionPayloads extends object> = Readonly<{
  [TAction in ActionKey<TActionPayloads>]?: (
    payload: TActionPayloads[TAction],
  ) => void;
}>;

export type BusinessCustomAction<TActionPayloads extends object> = {
  [TAction in ActionKey<TActionPayloads>]: {
    readonly action: TAction;
    readonly label: ReactNode;
    readonly payload: TActionPayloads[TAction];
  };
}[ActionKey<TActionPayloads>];

export type BusinessRecordActionsSlot =
  | "root"
  | "actions"
  | "update"
  | "delete"
  | "custom";
export type BusinessRecordActionsVariant = "buttons" | "compact";

export const defineBusinessRecordActionsClassNames =
  defineBusinessClassNames<BusinessRecordActionsSlot>();

export interface BusinessRecordActionsProps<
  TRecord extends BusinessRecord,
  TUpdatePayload = {
    readonly recordId: string;
    readonly values: Partial<TRecord["values"]>;
  },
  TActionPayloads extends object = Record<never, never>,
> {
  readonly state: BusinessDataState;
  readonly record: DeepReadonly<TRecord>;
  readonly permissions: BusinessPermissions<TActionPayloads>;
  readonly actions?: BusinessActions<
    TRecord,
    TRecord["values"],
    TUpdatePayload,
    TActionPayloads
  >;
  readonly updatePayload?: TUpdatePayload;
  readonly customActions?: readonly BusinessCustomAction<TActionPayloads>[];
  readonly labels: BusinessLabels;
  readonly appearance?: SharedBusinessAppearance<
    BusinessRecordActionsVariant,
    BusinessRecordActionsSlot
  >;
}

function invokeCustomAction<
  TActionPayloads extends object,
>(
  callbacks: CustomCallbacks<TActionPayloads> | undefined,
  item: BusinessCustomAction<TActionPayloads>,
) {
  const callback = callbacks?.[item.action] as
    | ((payload: typeof item.payload) => void)
    | undefined;
  callback?.(item.payload);
}

export function BusinessRecordActions<
  TRecord extends BusinessRecord,
  TUpdatePayload = {
    readonly recordId: string;
    readonly values: Partial<TRecord["values"]>;
  },
  TActionPayloads extends object = Record<never, never>,
>({
  state,
  record,
  permissions,
  actions,
  updatePayload,
  customActions = [],
  labels,
  appearance,
}: BusinessRecordActionsProps<TRecord, TUpdatePayload, TActionPayloads>) {
  return (
    <DataState state={state}>
      <div
        data-business-component="record-actions"
        data-variant={appearance?.variant ?? "buttons"}
        className={businessSlotClassName(
          appearance,
          "root",
          businessSlotClassName(appearance, "actions", "flex gap-2"),
        )}
      >
        {permissions.canUpdate &&
        actions?.onUpdate &&
        updatePayload !== undefined ? (
          <Button
            type="button"
            variant="outline"
            data-action="update"
            onClick={() => actions.onUpdate?.(updatePayload)}
            className={businessSlotClassName(appearance, "update")}
          >
            {labels.update ?? "Update"}
          </Button>
        ) : null}
        {permissions.canDelete && actions?.onDelete ? (
          <Button
            type="button"
            variant="destructive"
            data-action="delete"
            onClick={() => actions.onDelete?.(record)}
            className={businessSlotClassName(appearance, "delete")}
          >
            {labels.delete ?? "Delete"}
          </Button>
        ) : null}
        {customActions.map((item) =>
          permissions.actions?.[item.action] &&
          actions?.custom?.[item.action] ? (
            <Button
              type="button"
              variant="secondary"
              key={item.action}
              data-action={item.action}
              onClick={() => invokeCustomAction(actions.custom, item)}
              className={businessSlotClassName(appearance, "custom")}
            >
              {item.label}
            </Button>
          ) : null,
        )}
      </div>
    </DataState>
  );
}
