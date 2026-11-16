import type { FormEvent, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { FieldGroup } from "@/components/ui/field";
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

export type BusinessFormSlot =
  | "root"
  | "content"
  | "footer"
  | "fields"
  | "actions"
  | "submit";
export type BusinessFormVariant = "create" | "update";

export const defineBusinessFormClassNames =
  defineBusinessClassNames<BusinessFormSlot>();

interface BusinessFormBaseProps {
  readonly state: BusinessDataState;
  readonly permissions: BusinessPermissions;
  readonly labels: BusinessLabels;
  readonly appearance?: SharedBusinessAppearance<
    BusinessFormVariant,
    BusinessFormSlot
  >;
  readonly children?: ReactNode;
}

type BusinessFormActionProps<
  TRecord extends BusinessRecord,
  TCreatePayload,
  TUpdatePayload,
> =
  | {
      readonly variant: "create";
      readonly actions?: BusinessActions<TRecord, TCreatePayload, TUpdatePayload>;
      readonly payload: TCreatePayload;
    }
  | {
      readonly variant: "update";
      readonly actions?: BusinessActions<TRecord, TCreatePayload, TUpdatePayload>;
      readonly payload: TUpdatePayload;
    };

export type BusinessFormProps<
  TRecord extends BusinessRecord = BusinessRecord,
  TCreatePayload = TRecord["values"],
  TUpdatePayload = {
    readonly recordId: string;
    readonly values: Partial<TRecord["values"]>;
  },
> = BusinessFormBaseProps &
  BusinessFormActionProps<TRecord, TCreatePayload, TUpdatePayload>;

export function BusinessForm<
  TRecord extends BusinessRecord = BusinessRecord,
  TCreatePayload = TRecord["values"],
  TUpdatePayload = {
    readonly recordId: string;
    readonly values: Partial<TRecord["values"]>;
  },
>(props: BusinessFormProps<TRecord, TCreatePayload, TUpdatePayload>) {
  const canSubmit =
    props.variant === "create"
      ? props.permissions.canCreate && props.actions?.onCreate !== undefined
      : props.permissions.canUpdate && props.actions?.onUpdate !== undefined;

  // The submit control carries data-business-capability as well as data-action: the
  // identity audit reads that attribute first and otherwise matches the button label
  // against a Chinese/English create vocabulary. A localized app labels this button in
  // its own language ("Enviar foto"), so the label match fails and the audit reports a
  // missing create affordance on a form that renders one. The attribute is the only
  // locale-independent evidence, and the shared form is where every app inherits it.
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (props.variant === "create" && props.permissions.canCreate) {
      props.actions?.onCreate?.(props.payload);
    } else if (props.variant === "update" && props.permissions.canUpdate) {
      props.actions?.onUpdate?.(props.payload);
    }
  }

  return (
    <DataState state={props.state}>
      <form
        data-business-component="form"
        data-variant={props.variant}
        onSubmit={submit}
        className={businessSlotClassName(props.appearance, "root")}
      >
        <FieldGroup
          className={businessSlotClassName(
            props.appearance,
            "fields",
            businessSlotClassName(props.appearance, "content"),
          )}
        >
          {props.children}
        </FieldGroup>
        {canSubmit ? (
          <footer
            className={businessSlotClassName(
              props.appearance,
              "footer",
              businessSlotClassName(props.appearance, "actions"),
            )}
          >
            <Button
              type="submit"
              data-action={props.variant}
              data-business-capability={props.variant}
              className={["min-h-11", businessSlotClassName(props.appearance, "submit")]
                .filter(Boolean)
                .join(" ")}
            >
              {props.labels.submit ?? "Submit"}
            </Button>
          </footer>
        ) : null}
      </form>
    </DataState>
  );
}
