import { Badge } from "@/components/ui/badge";
import type {
  BusinessAppearance,
  BusinessComponentProps,
  BusinessRecord,
} from "../../contracts";
import { BusinessSurface } from "../../shared";
import {
  coreDataStates,
  coreRecipes,
  coreRecords,
  defineCoreDescriptor,
  formatCoreValue,
  resolveCoreAppearanceClassName,
  sortRecordsByField,
} from "../shared";

export type TimelineSlot = "root" | "list" | "event" | "marker" | "content" | "time";
export type TimelineAppearance = BusinessAppearance<
  "activity" | "compact" | "alternating",
  TimelineSlot
>;
export interface TimelineProps
  extends BusinessComponentProps<
    BusinessRecord,
    { readonly title: string; readonly status?: string }
  > {
  readonly dateField: string;
  readonly direction?: "asc" | "desc";
  readonly appearance?: TimelineAppearance;
}

export function Timeline({
  records: suppliedRecords,
  fields,
  state,
  labels,
  dateField,
  direction = "desc",
  appearance,
}: TimelineProps) {
  const records = coreRecords(suppliedRecords);
  const ordered = sortRecordsByField(records, dateField, direction);
  const variant = appearance?.variant ?? "activity";
  const listClassName =
    variant === "compact"
      ? coreRecipes.compactStack
      : variant === "alternating"
        ? `${coreRecipes.stack} [&>li:nth-child(even)]:flex-row-reverse`
        : coreRecipes.stack;

  return (
    <BusinessSurface
      state={state}
      title={labels.title ?? "Timeline"}
      description={labels.description}
      appearance={{
        variant: "panel",
        classNames: { root: resolveCoreAppearanceClassName(appearance) },
      }}
    >
      <ol
        data-view="Timeline"
        data-variant={variant}
        data-layout={variant}
        className={appearance?.classNames?.list ?? listClassName}
      >
        {ordered.map((record) => (
          <li
            key={record.id}
            data-record-id={record.id}
            className={appearance?.classNames?.event ?? coreRecipes.row}
          >
            <span className={appearance?.classNames?.marker}>
              <Badge variant="outline">
                {formatCoreValue(record.values[dateField])}
              </Badge>
            </span>
            <div className={appearance?.classNames?.content}>
              <strong>{formatCoreValue(record.values[fields.title])}</strong>
              {fields.status ? (
                <p className={coreRecipes.muted}>
                  {formatCoreValue(record.values[fields.status])}
                </p>
              ) : null}
            </div>
          </li>
        ))}
      </ol>
    </BusinessSurface>
  );
}

export const timelineDescriptor = defineCoreDescriptor({
  name: "Timeline",
  category: "core",
  description: "Chronological activity stream ordered by a host-selected field.",
  capabilities: ["chronology", "activity-stream", "event-status"],
  industryTags: ["cross-industry"],
  useWhen: ["Sequence and timing are more important than field comparison."],
  avoidWhen: ["Records need state transitions across parallel lanes."],
  variants: ["activity", "compact", "alternating"],
  baseComponents: ["Badge", "Card"],
  sharedComponents: ["BusinessSurface"],
  actions: [],
  states: coreDataStates,
  responsive: ["events remain a single readable stack"],
  copyRoot: "core/Timeline",
  example: "examples/core/Timeline.tsx",
});
