import { type ReactNode, useId } from "react";
import { Field, FieldGroup } from "@/components/ui/field";
import {
  type BusinessDataState,
  type BusinessValue,
  defineBusinessClassNames,
} from "../contracts";
import { BusinessDataState as DataState } from "./BusinessDataState";
import {
  businessSlotClassName,
  type SharedBusinessAppearance,
} from "./businessAppearance";

export type BusinessFieldSlot =
  | "root"
  | "content"
  | "label"
  | "value"
  | "description";
export type BusinessFieldVariant = "stacked" | "inline";

export const defineBusinessFieldClassNames =
  defineBusinessClassNames<BusinessFieldSlot>();

export interface BusinessFieldProps {
  readonly state: BusinessDataState;
  readonly label: ReactNode;
  readonly value?: BusinessValue;
  readonly formatValue?: (value: BusinessValue | undefined) => string;
  readonly renderValue?: (value: BusinessValue | undefined) => ReactNode;
  readonly description?: ReactNode;
  readonly appearance?: SharedBusinessAppearance<
    BusinessFieldVariant,
    BusinessFieldSlot
  >;
  readonly children?: ReactNode;
}

function humanizeBusinessKey(key: string): string {
  const words = key
    .replace(/([a-z0-9])([A-Z])/gu, "$1 $2")
    .replace(/[_-]+/gu, " ")
    .trim();
  return words.length > 0
    ? `${words.charAt(0).toLocaleUpperCase()}${words.slice(1)}`
    : "Value";
}

function formatBusinessValue(
  value: BusinessValue | undefined,
  seen: WeakSet<object> = new WeakSet(),
  depth = 0,
): ReactNode {
  if (value === undefined) {
    return null;
  }
  if (typeof value === "string" || typeof value === "number") {
    return String(value);
  }
  if (typeof value === "boolean") {
    return value ? "Yes" : "No";
  }
  if (value === null) {
    return "—";
  }
  if (depth >= 3 || seen.has(value)) {
    return <span data-business-value="unavailable">—</span>;
  }

  seen.add(value);
  if (Array.isArray(value)) {
    const result =
      value.length === 0 ? (
        "—"
      ) : (
        <ul data-business-value="list" className="grid gap-1">
          {value.map((item, index) => (
            <li key={`${index}-${typeof item}`}>
              {formatBusinessValue(item, seen, depth + 1)}
            </li>
          ))}
        </ul>
      );
    seen.delete(value);
    return result;
  }

  try {
    const entries = Object.entries(value);
    const result =
      entries.length === 0 ? (
        "—"
      ) : (
        <dl data-business-value="properties" className="grid gap-2">
          {entries.map(([key, entryValue]) => (
            <div key={key} className="grid gap-1">
              <dt>{humanizeBusinessKey(key)}</dt>
              <dd>{formatBusinessValue(entryValue, seen, depth + 1)}</dd>
            </div>
          ))}
        </dl>
      );
    seen.delete(value);
    return result;
  } catch {
    seen.delete(value);
    return <span data-business-value="unavailable">—</span>;
  }
}

export function BusinessField({
  state,
  label,
  value,
  formatValue,
  renderValue,
  description,
  appearance,
  children,
}: BusinessFieldProps) {
  const labelId = useId();
  const variant = appearance?.variant ?? "stacked";
  const orientation = variant === "inline" ? "horizontal" : "vertical";
  const layoutClassName =
    variant === "inline"
      ? "grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] items-baseline gap-x-4 gap-y-2"
      : "grid gap-2";
  let resolvedValue: ReactNode;
  if (children !== undefined) {
    resolvedValue = children;
  } else if (renderValue !== undefined) {
    resolvedValue = renderValue(value);
  } else if (formatValue !== undefined) {
    resolvedValue = formatValue(value);
  } else {
    resolvedValue = formatBusinessValue(value);
  }

  return (
    <DataState state={state}>
      <FieldGroup
        data-business-component="field"
        data-variant={variant}
        className={businessSlotClassName(appearance, "root")}
      >
        <Field orientation={orientation}>
          <dl className="w-full">
            <div
              data-field-layout={variant}
              className={businessSlotClassName(
                appearance,
                "content",
                layoutClassName,
              )}
            >
              <dt
                id={labelId}
                className={businessSlotClassName(appearance, "label")}
              >
                {label}
              </dt>
              <dd
                aria-labelledby={labelId}
                className={businessSlotClassName(appearance, "value")}
              >
                {resolvedValue}
              </dd>
              {description ? (
                <dd
                  aria-labelledby={labelId}
                  className={businessSlotClassName(
                    appearance,
                    "description",
                    variant === "inline" ? "col-start-2" : undefined,
                  )}
                >
                  {description}
                </dd>
              ) : null}
            </div>
          </dl>
        </Field>
      </FieldGroup>
    </DataState>
  );
}
