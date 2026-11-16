import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type {
  BusinessAppearance,
  BusinessComponentProps,
  BusinessRecord,
} from "../../contracts";
import { BusinessSurface } from "../../shared";
import {
  type CoreEditableFieldDefinition,
  coreRecipes,
  coreRecords,
  type EditableValueValidation,
  formatEditableValue,
  resolveCoreAppearanceClassName,
  validateEditableValue,
} from "../shared";

export { editableGridViewDescriptor } from "./descriptor";

export type EditableGridViewSlot =
  | "root"
  | "table"
  | "row"
  | "cell"
  | "input"
  | "actions";
export type EditableGridViewAppearance = BusinessAppearance<
  "grid" | "compact" | "spreadsheet",
  EditableGridViewSlot
>;
export interface EditableGridViewProps
  extends BusinessComponentProps<
    BusinessRecord,
    { readonly title: string },
    "grid" | "compact" | "spreadsheet",
    EditableGridViewSlot
  > {
  readonly columns: readonly CoreEditableFieldDefinition[];
  readonly appearance?: EditableGridViewAppearance;
}

interface EditableDraft {
  readonly input: string;
  readonly validation: EditableValueValidation;
}

function sameDrafts(
  left: Readonly<Record<string, EditableDraft>>,
  right: Readonly<Record<string, EditableDraft>>,
): boolean {
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  return (
    leftKeys.length === rightKeys.length &&
    leftKeys.every((key) => {
      const leftDraft = left[key];
      const rightDraft = right[key];
      if (!leftDraft || !rightDraft || leftDraft.input !== rightDraft.input) {
        return false;
      }
      return leftDraft.validation.valid
        ? rightDraft.validation.valid &&
            Object.is(leftDraft.validation.value, rightDraft.validation.value)
        : !rightDraft.validation.valid &&
            leftDraft.validation.error === rightDraft.validation.error;
    })
  );
}

function EditableRow({
  record,
  columns,
  canUpdate,
  onUpdate,
  saveLabel,
}: {
  readonly record: BusinessRecord;
  readonly columns: readonly CoreEditableFieldDefinition[];
  readonly canUpdate: boolean;
  readonly onUpdate?: (payload: {
    readonly recordId: string;
    readonly values: Partial<BusinessRecord["values"]>;
  }) => void;
  readonly saveLabel: string;
}) {
  const errorRootId = useId();
  const [dirtyDrafts, setDirtyDrafts] = useState<
    Readonly<Record<string, EditableDraft>>
  >({});

  useEffect(() => {
    setDirtyDrafts((current) => {
      const next = Object.fromEntries(
        Object.entries(current).flatMap(([key, draft]) => {
          const field = columns.find((candidate) => candidate.key === key);
          if (!field) {
            return [];
          }
          const validation = validateEditableValue(
            draft.input,
            field,
            record.values[key],
          );
          return validation.valid &&
            Object.is(validation.value, record.values[key])
            ? []
            : [[key, { input: draft.input, validation }] as const];
        }),
      );
      return sameDrafts(current, next) ? current : next;
    });
  }, [columns, record.values]);

  const save = () => {
    const validatedDrafts = Object.fromEntries(
      Object.entries(dirtyDrafts).flatMap(([key, draft]) => {
        const field = columns.find((candidate) => candidate.key === key);
        if (!field) {
          return [];
        }
        const validation = validateEditableValue(
          draft.input,
          field,
          record.values[key],
        );
        return [[key, { input: draft.input, validation }] as const];
      }),
    );
    setDirtyDrafts(validatedDrafts);
    if (
      Object.values(validatedDrafts).some(
        (draft) => !draft.validation.valid,
      )
    ) {
      return;
    }
    const patch = Object.fromEntries(
      Object.entries(validatedDrafts).map(([key, draft]) => [
        key,
        draft.validation.valid ? draft.validation.value : null,
      ]),
    );
    onUpdate?.({ recordId: record.id, values: patch });
  };

  return (
    <TableRow data-record-id={record.id}>
      {columns.map((column, columnIndex) => {
        const draft = dirtyDrafts[column.key];
        const error =
          draft && !draft.validation.valid
            ? draft.validation.error
            : undefined;
        return (
          <TableCell key={column.key}>
            {canUpdate && onUpdate ? (
              <>
                <Input
                  name={column.key}
                  aria-label={column.label}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={
                    error ? `${errorRootId}-${columnIndex}` : undefined
                  }
                  value={
                    draft?.input ??
                    formatEditableValue(record.values[column.key], column)
                  }
                  onChange={(event) => {
                    const nextValue = event.currentTarget.value;
                    const validation = validateEditableValue(
                      nextValue,
                      column,
                      record.values[column.key],
                    );
                    setDirtyDrafts((current) => {
                      const next = { ...current };
                      if (
                        validation.valid &&
                        Object.is(validation.value, record.values[column.key])
                      ) {
                        delete next[column.key];
                      } else {
                        next[column.key] = {
                          input: nextValue,
                          validation,
                        };
                      }
                      return next;
                    });
                  }}
                />
                {error ? (
                  <p
                    id={`${errorRootId}-${columnIndex}`}
                    role="alert"
                    className="mt-1 text-xs text-destructive"
                  >
                    {error}
                  </p>
                ) : null}
              </>
            ) : (
              formatEditableValue(record.values[column.key], column)
            )}
          </TableCell>
        );
      })}
      <TableCell>
        {canUpdate && onUpdate && Object.keys(dirtyDrafts).length > 0 ? (
          <Button
            type="button"
            size="sm"
            data-action="save"
            onClick={save}
          >
            {saveLabel}
          </Button>
        ) : null}
      </TableCell>
    </TableRow>
  );
}

export function EditableGridView({
  records: suppliedRecords,
  actions,
  permissions,
  state,
  labels,
  columns,
  appearance,
}: EditableGridViewProps) {
  const records = coreRecords(suppliedRecords);
  const tableClassName =
    appearance?.variant === "compact"
      ? `${coreRecipes.scroll} text-xs`
      : appearance?.variant === "spreadsheet"
        ? `${coreRecipes.scroll} min-w-max`
        : coreRecipes.scroll;
  return (
    <BusinessSurface
      state={state}
      title={labels.title ?? "Editable records"}
      description={labels.description}
      appearance={{
        variant: "workspace",
        classNames: { root: resolveCoreAppearanceClassName(appearance) },
      }}
    >
      <div
        data-view="EditableGridView"
        data-layout={appearance?.variant ?? "grid"}
        className={tableClassName}
      >
        <Table className={appearance?.classNames?.table}>
          <TableHeader>
            <TableRow>
              {columns.map((column) => (
                <TableHead key={column.key}>{column.label}</TableHead>
              ))}
              <TableHead>{labels.actions ?? "Actions"}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {records.map((record) => (
              <EditableRow
                key={record.id}
                record={record}
                columns={columns}
                canUpdate={permissions.canUpdate}
                onUpdate={actions?.onUpdate}
                saveLabel={labels.save ?? "Save"}
              />
            ))}
          </TableBody>
        </Table>
      </div>
    </BusinessSurface>
  );
}
