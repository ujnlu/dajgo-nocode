import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { BusinessAppearance } from "../contracts";
import { BusinessSurface } from "../shared";
import { businessSlotClassName } from "../shared/businessAppearance";
import type { OperationalComponentDescriptor } from "./descriptor";
import {
	operationalRecipes,
	resolveOperationalAppearanceClassName,
} from "./operations-recipes";
import type {
	OperationalActionId,
	OperationalActions,
	OperationalPermissions,
	OperationalQueueViewProps,
	OperationalSlot,
} from "./types";
import {
  createOperationalActionPayload,
  dispatchOperationalAction,
  type OperationalActionFacts,
} from "./types";

export interface OperationalFrameProps {
  readonly descriptor: OperationalComponentDescriptor;
  readonly state: OperationalQueueViewProps["state"];
  readonly labels: OperationalQueueViewProps["labels"];
  readonly appearance?: BusinessAppearance<string, OperationalSlot>;
  readonly children: ReactNode;
}

export function OperationalFrame({
  descriptor,
  state,
  labels,
  appearance,
  children,
}: OperationalFrameProps) {
  return (
    <BusinessSurface
      state={state}
      title={labels.title ?? descriptor.name}
      description={labels.description ?? descriptor.description}
    >
      <section
        data-view={descriptor.name}
        data-operational-family={descriptor.family}
        data-operational-task={descriptor.capabilities[0]}
        data-variant={appearance?.variant}
        data-mobile-presentation={appearance?.mobilePresentation}
        className={businessSlotClassName(
          appearance,
          "root",
          [
            operationalRecipes.root,
            resolveOperationalAppearanceClassName(appearance),
          ]
            .filter(Boolean)
            .join(" "),
        )}
      >
        {children}
      </section>
    </BusinessSurface>
  );
}

export interface OperationalActionButtonsProps<
  TAction extends OperationalActionId,
> {
  readonly descriptor: OperationalComponentDescriptor<TAction>;
  readonly permissions: OperationalPermissions<TAction>;
  readonly actions?: OperationalActions<TAction>;
  readonly facts: OperationalActionFacts;
  readonly appearance?: BusinessAppearance<string, OperationalSlot>;
}

export function OperationalActionButtons<TAction extends OperationalActionId>({
  descriptor,
  permissions,
  actions,
  facts,
  appearance,
}: OperationalActionButtonsProps<TAction>) {
  const available = descriptor.actions.flatMap((action) => {
    const payload = createOperationalActionPayload(action.id, facts);
    return permissions.actions?.[action.id] === true &&
      actions?.custom?.[action.id] !== undefined &&
      payload !== undefined
      ? [{ action, payload }]
      : [];
  });
  if (available.length === 0) {
    return null;
  }
  return (
    <div
      className={businessSlotClassName(
        appearance,
        "actions",
        operationalRecipes.actions,
      )}
    >
      {available.map(({ action, payload }) => {
        return (
          <Button
            key={action.id}
            type="button"
            size="sm"
            variant="outline"
            data-action={action.id}
            onClick={() => {
              if (actions !== undefined) {
                dispatchOperationalAction(actions, action.id, payload);
              }
            }}
          >
            {action.label}
          </Button>
        );
      })}
    </div>
  );
}
