import { useEffect, useId, useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type {
  BusinessActions,
  BusinessAppearance,
  BusinessDataState,
  BusinessLabels,
  BusinessPermissions,
  BusinessRecord,
  BusinessValue,
} from "../../contracts";
import { BusinessForm, BusinessSurface } from "../../shared";
import {
  type CoreEditableFieldDefinition,
  coreDataStates,
  coreRecipes,
  defineCoreDescriptor,
  formatEditableValue,
  parseEditableValue,
  resolveCoreAppearanceClassName,
} from "../shared";

export type EntityFormSlot =
  | "root"
  | "fields"
  | "field"
  | "label"
  | "input"
  | "actions";
export type EntityFormAppearance = BusinessAppearance<
  "single-column" | "two-column" | "compact",
  EntityFormSlot
>;

interface EntityFormBaseProps {
  readonly fields: readonly CoreEditableFieldDefinition[];
  readonly values: Readonly<Record<string, BusinessValue>>;
  readonly actions?: BusinessActions<BusinessRecord>;
  readonly permissions: BusinessPermissions;
  readonly state: BusinessDataState;
  readonly labels: BusinessLabels;
  readonly appearance?: EntityFormAppearance;
}

export type EntityFormProps = EntityFormBaseProps &
  (
    | { readonly mode: "create"; readonly recordId?: never }
    | { readonly mode: "update"; readonly recordId: string }
  );

function initialInputs(
  fields: readonly CoreEditableFieldDefinition[],
  values: Readonly<Record<string, BusinessValue>>,
): Readonly<Record<string, string>> {
  return Object.fromEntries(
    fields.map((field) => [
      field.key,
      formatEditableValue(values[field.key], field),
    ]),
  );
}

export function controlledSelectValue(
  draftInputs: Readonly<Record<string, string>>,
  fieldKey: string,
): string {
  return draftInputs[fieldKey] ?? "";
}

export function EntityForm(props: EntityFormProps) {
  // `values` is a record's own bag, read off a record by the page that mounts this form.
  // A record that lost that bag hands `undefined` straight through, and the form is
  // usually mounted beside the list that already had to survive the same record.
  const values = props.values ?? {};
  if (props.mode === "update" && props.recordId.trim().length === 0) {
    throw new Error("EntityForm update recordId must not be empty");
  }

  const instanceId = useId();
  const [draftInputs, setDraftInputs] = useState<
    Readonly<Record<string, string>>
  >(() => initialInputs(props.fields, values));

  useEffect(() => {
    setDraftInputs(initialInputs(props.fields, values));
  }, [props.fields, values]);

  function parseDraftValues(): Readonly<Record<string, BusinessValue>> {
    return {
      ...values,
      ...Object.fromEntries(
        props.fields.map((field) => [
          field.key,
          parseEditableValue(
            draftInputs[field.key] ?? "",
            field,
            values[field.key],
          ),
        ]),
      ),
    };
  }
  const variantClassName =
    props.appearance?.variant === "compact"
      ? coreRecipes.compactStack
      : props.appearance?.variant === "two-column"
        ? coreRecipes.fields
        : coreRecipes.stack;

  const renderedFields = props.fields.map((field) => {
    const fieldId = `${instanceId}-${field.key}`;
    const descriptionId = `${fieldId}-description`;
    const inputKind =
      field.inputKind ??
      (field.type === "number"
        ? "number"
        : field.type === "boolean"
          ? "checkbox"
          : "text");
    const updateDraft = (nextValue: string) => {
      setDraftInputs((current) => ({
        ...current,
        [field.key]: nextValue,
      }));
    };
    const control =
      inputKind === "select" ? (
        <Select
          value={controlledSelectValue(draftInputs, field.key)}
          onValueChange={updateDraft}
          required={field.required}
          disabled={field.readOnly}
        >
          <SelectTrigger
            id={fieldId}
            data-qa-field={field.key}
            className="min-h-11 w-full"
            aria-required={field.required}
            aria-describedby={field.description ? descriptionId : undefined}
          >
            <SelectValue
              placeholder={`${props.labels.selectPlaceholder ?? "Select"} ${field.label}`}
            />
          </SelectTrigger>
          <SelectContent>
            {(field.options ?? []).map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : inputKind === "textarea" ? (
        <Textarea
          id={fieldId}
          data-qa-field={field.key}
          name={field.key}
          value={draftInputs[field.key] ?? ""}
          onInput={(event) => updateDraft(event.currentTarget.value)}
          required={field.required}
          readOnly={field.readOnly}
          aria-required={field.required}
          aria-describedby={field.description ? descriptionId : undefined}
          className="min-h-11"
        />
      ) : inputKind === "checkbox" ? (
        <Checkbox
          id={fieldId}
          name={field.key}
          checked={(draftInputs[field.key] ?? "false") === "true"}
          onCheckedChange={(checked) => updateDraft(String(checked === true))}
          required={field.required}
          disabled={field.readOnly}
          aria-required={field.required}
          aria-describedby={field.description ? descriptionId : undefined}
          className="size-11"
        />
      ) : inputKind === "file" ? (
        <Input
          id={fieldId}
          name={field.key}
          type="file"
          accept={field.accept}
          onChange={(event) =>
            updateDraft(event.currentTarget.files?.[0]?.name ?? "")
          }
          required={field.required}
          disabled={field.readOnly}
          aria-required={field.required}
          aria-describedby={field.description ? descriptionId : undefined}
          className="min-h-11"
        />
      ) : (
        <Input
          id={fieldId}
          name={field.key}
          type={inputKind === "number" ? "text" : inputKind}
          inputMode={inputKind === "number" ? "decimal" : undefined}
          value={draftInputs[field.key] ?? ""}
          onInput={(event) => updateDraft(event.currentTarget.value)}
          required={field.required}
          readOnly={field.readOnly}
          aria-required={field.required}
          aria-describedby={field.description ? descriptionId : undefined}
          className="min-h-11"
        />
      );
    return (
      <div key={field.key} className={props.appearance?.classNames?.field}>
        <Label htmlFor={fieldId} className={props.appearance?.classNames?.label}>{field.label}</Label>
        {props.appearance?.classNames?.input ? (
          <div className={props.appearance.classNames.input}>{control}</div>
        ) : (
          control
        )}
        {field.description ? (
          <p id={descriptionId}>{field.description}</p>
        ) : null}
      </div>
    );
  });

  return (
    <BusinessSurface
      state={props.state}
      title={
        props.labels.title ??
        (props.mode === "create" ? "Create record" : "Edit record")
      }
      description={props.labels.description}
      appearance={{
        variant: "panel",
        classNames: {
          root: resolveCoreAppearanceClassName(props.appearance),
        },
      }}
    >
      <div
        data-view="EntityForm"
        data-mode={props.mode}
        data-selected-record-id={props.mode === "update" ? props.recordId : undefined}
        data-layout={props.appearance?.variant ?? "single-column"}
      >
        {props.mode === "create" ? (
          <BusinessForm
            state={props.state}
            variant="create"
            permissions={props.permissions}
            actions={{
              ...props.actions,
              onCreate: props.actions?.onCreate
                ? () => props.actions?.onCreate?.(parseDraftValues())
                : undefined,
            }}
            payload={values}
            labels={props.labels}
            appearance={{
              classNames: {
                fields: [variantClassName, props.appearance?.classNames?.fields].filter(Boolean).join(' '),
                actions: props.appearance?.classNames?.actions,
              },
            }}
          >
            {renderedFields}
          </BusinessForm>
        ) : (
          <BusinessForm
            state={props.state}
            variant="update"
            permissions={props.permissions}
            actions={{
              ...props.actions,
              onUpdate: props.actions?.onUpdate
                ? () =>
                    props.actions?.onUpdate?.({
                      recordId: props.recordId,
                      values: parseDraftValues(),
                    })
                : undefined,
            }}
            payload={{ recordId: props.recordId, values }}
            labels={props.labels}
            appearance={{
              classNames: {
                fields: [variantClassName, props.appearance?.classNames?.fields].filter(Boolean).join(' '),
                actions: props.appearance?.classNames?.actions,
              },
            }}
          >
            {renderedFields}
          </BusinessForm>
        )}
      </div>
    </BusinessSurface>
  );
}

export const entityFormDescriptor = defineCoreDescriptor({
  name: "EntityForm",
  category: "core",
  description:
    "Permission-aware create or update form driven by portable field definitions.",
  capabilities: ["record-create", "record-update", "field-input"],
  industryTags: ["cross-industry"],
  useWhen: ["Users must submit structured entity values."],
  avoidWhen: ["The task is read-only detail inspection."],
  variants: ["single-column", "two-column", "compact"],
  baseComponents: [
    "Input",
    "Label",
    "Select",
    "Textarea",
    "Checkbox",
    "Button",
    "Card",
  ],
  sharedComponents: ["BusinessForm", "BusinessSurface"],
  actions: ["create", "update"],
  states: coreDataStates,
  responsive: ["two columns collapse to one"],
  copyRoot: "core/EntityForm",
  example: "examples/core/EntityForm.tsx",
});
