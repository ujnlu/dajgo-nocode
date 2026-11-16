import type { BusinessValue } from "../../contracts";
import type { CoreFieldDefinition } from "./models";

export type CoreEditableFieldType = "string" | "number" | "boolean";
export type CoreEditableInputKind =
  | "text"
  | "email"
  | "url"
  | "tel"
  | "number"
  | "date"
  | "datetime-local"
  | "file"
  | "textarea"
  | "select"
  | "checkbox";

export interface CoreEditableFieldOption {
  readonly value: string;
  readonly label: string;
}

export interface CoreEditableFieldDefinition extends CoreFieldDefinition {
  readonly type?: CoreEditableFieldType;
  readonly inputKind?: CoreEditableInputKind;
  readonly accept?: string;
  readonly required?: boolean;
  readonly readOnly?: boolean;
  readonly options?: readonly CoreEditableFieldOption[];
  readonly nullable?: boolean;
  readonly formatter?: (value: BusinessValue | undefined) => string;
  readonly parser?: (
    input: string,
    previous: BusinessValue | undefined,
  ) => BusinessValue;
}

export type EditableValueValidation =
  | {
      readonly valid: true;
      readonly value: BusinessValue;
    }
  | {
      readonly valid: false;
      readonly error: string;
    };

export function formatEditableValue(
  value: BusinessValue | undefined,
  field: CoreEditableFieldDefinition,
): string {
  if (field.formatter) {
    return field.formatter(value);
  }
  if (value === undefined || value === null) {
    return "";
  }
  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return String(value);
  }
  return JSON.stringify(value);
}

export function parseEditableValue(
  input: string,
  field: CoreEditableFieldDefinition,
  previous: BusinessValue | undefined,
): BusinessValue {
  if (field.parser) {
    return field.parser(input, previous);
  }
  const fieldType =
    field.type ??
    (typeof previous === "number"
      ? "number"
      : typeof previous === "boolean"
        ? "boolean"
        : "string");
  if (fieldType === "number") {
    if (input.trim() === "") {
      if (field.nullable === false) {
        throw new Error(`${field.label} is required`);
      }
      return null;
    }
    const parsed = Number(input);
    if (!Number.isFinite(parsed)) {
      throw new Error(`${field.label} must be a finite number`);
    }
    return parsed;
  }
  if (fieldType === "boolean") {
    if (input === "" && field.nullable === true) {
      return null;
    }
    if (input === "true") {
      return true;
    }
    if (input === "false") {
      return false;
    }
    throw new Error(`${field.label} must be true or false`);
  }
  return input;
}

export function validateEditableValue(
  input: string,
  field: CoreEditableFieldDefinition,
  previous: BusinessValue | undefined,
): EditableValueValidation {
  try {
    return {
      valid: true,
      value: parseEditableValue(input, field, previous),
    };
  } catch (error) {
    return {
      valid: false,
      error:
        error instanceof Error ? error.message : `${field.label} is invalid`,
    };
  }
}
