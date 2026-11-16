import { Badge } from "@/components/ui/badge";
import {
  type BusinessDataState,
  defineBusinessClassNames,
} from "../contracts";
import { BusinessDataState as DataState } from "./BusinessDataState";
import {
  businessSlotClassName,
  type SharedBusinessAppearance,
} from "./businessAppearance";

export type BusinessStatusTone =
  | "neutral"
  | "info"
  | "success"
  | "warning"
  | "danger";
export type BusinessStatusBadgeSlot = "root" | "badge";
export type BusinessStatusBadgeVariant = "solid" | "subtle" | "outline";

export const defineBusinessStatusBadgeClassNames =
  defineBusinessClassNames<BusinessStatusBadgeSlot>();

export interface BusinessStatusBadgeProps {
  readonly state: BusinessDataState;
  readonly label: string;
  readonly tone: BusinessStatusTone;
  readonly appearance?: SharedBusinessAppearance<
    BusinessStatusBadgeVariant,
    BusinessStatusBadgeSlot
  >;
}

const toneClasses: Readonly<Record<BusinessStatusTone, string>> = {
  neutral:
    "border-[var(--business-status-neutral-border)] bg-[var(--business-status-neutral-background)] text-[var(--business-status-neutral-foreground)]",
  info:
    "border-[var(--business-status-info-border)] bg-[var(--business-status-info-background)] text-[var(--business-status-info-foreground)]",
  success:
    "border-[var(--business-status-success-border)] bg-[var(--business-status-success-background)] text-[var(--business-status-success-foreground)]",
  warning:
    "border-[var(--business-status-warning-border)] bg-[var(--business-status-warning-background)] text-[var(--business-status-warning-foreground)]",
  danger:
    "border-[var(--business-status-danger-border)] bg-[var(--business-status-danger-background)] text-[var(--business-status-danger-foreground)]",
};

export function BusinessStatusBadge({
  state,
  label,
  tone,
  appearance,
}: BusinessStatusBadgeProps) {
  const badgeVariant =
    appearance?.variant === "outline"
      ? "outline"
      : tone === "danger" && appearance?.variant === "solid"
        ? "destructive"
        : "secondary";

  return (
    <DataState state={state}>
      <span
        data-business-component="status"
        className={businessSlotClassName(appearance, "root")}
      >
        <Badge
          variant={badgeVariant}
          data-tone={tone}
          className={businessSlotClassName(
            appearance,
            "badge",
            toneClasses[tone],
          )}
        >
          {label}
        </Badge>
      </span>
    </DataState>
  );
}
