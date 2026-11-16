import type { ReactNode } from "react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import {
  type BusinessDataState as BusinessDataStateContract,
  type BusinessLabels,
  defineBusinessClassNames,
} from "../contracts";
import {
  businessSlotClassName,
  type SharedBusinessAppearance,
} from "./businessAppearance";

export type BusinessDataStateSlot =
  | "root"
  | "header"
  | "content"
  | "loading"
  | "empty"
  | "error"
  | "permission"
  | "title"
  | "description"
  | "retry";

export type BusinessDataStateVariant = "inline" | "panel";

export const defineBusinessDataStateClassNames =
  defineBusinessClassNames<BusinessDataStateSlot>();

export interface BusinessDataStateProps {
  readonly state: BusinessDataStateContract;
  readonly labels?: BusinessLabels;
  readonly appearance?: SharedBusinessAppearance<
    BusinessDataStateVariant,
    BusinessDataStateSlot
  >;
  readonly children?: ReactNode;
}

export function BusinessDataState({
  state,
  labels = {},
  appearance,
  children,
}: BusinessDataStateProps) {
  if (state.status === "ready") {
    return (
      <div
        data-business-component="data-state"
        data-state="ready"
        className={businessSlotClassName(appearance, "root")}
      >
        <div className={businessSlotClassName(appearance, "content")}>
          {children}
        </div>
      </div>
    );
  }

  if (state.status === "loading") {
    return (
      <Skeleton
        role="status"
        aria-live="polite"
        aria-busy="true"
        aria-label={state.label ?? labels.loading ?? "Loading"}
        data-business-component="data-state"
        data-state="loading"
        className={businessSlotClassName(
          appearance,
          "root",
          businessSlotClassName(appearance, "loading", "min-h-24"),
        )}
      />
    );
  }

  if (state.status === "error") {
    return (
      <Alert
        variant="destructive"
        data-business-component="data-state"
        data-state="error"
        className={businessSlotClassName(
          appearance,
          "root",
          businessSlotClassName(appearance, "error"),
        )}
      >
        <AlertTitle className={businessSlotClassName(appearance, "title")}>
          {state.title}
        </AlertTitle>
        <AlertDescription
          className={businessSlotClassName(appearance, "description")}
        >
          {state.description}
          {state.onRetry ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-action="retry"
              onClick={state.onRetry}
              className={businessSlotClassName(appearance, "retry")}
            >
              {labels.retry ?? "Retry"}
            </Button>
          ) : null}
        </AlertDescription>
      </Alert>
    );
  }

  const stateSlot = state.status === "permission" ? "permission" : "empty";

  return (
    <Empty
      data-business-component="data-state"
      data-state={state.status}
      data-empty-state={state.status === "empty" ? "true" : undefined}
      className={businessSlotClassName(
        appearance,
        "root",
        businessSlotClassName(appearance, stateSlot),
      )}
    >
      <EmptyHeader className={businessSlotClassName(appearance, "header")}>
        <EmptyTitle className={businessSlotClassName(appearance, "title")}>
          {state.title}
        </EmptyTitle>
        <EmptyDescription
          className={businessSlotClassName(appearance, "description")}
        >
          {state.description}
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
