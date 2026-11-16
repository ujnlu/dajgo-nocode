import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  type AnalyticsGovernanceBaseProps,
  defineAnalyticsGovernanceDescriptor,
  isStrictAnalyticsTimestamp,
  resolveAnalyticsAppearanceClassName,
} from "../shared/analyticsModels";

export interface RecentRecord {
  readonly id: string;
  readonly label: string;
  readonly lastOpenedAt: string;
}
export interface RecentRecordsViewActions {
  readonly openRecord: { readonly recordId: string; readonly lastOpenedAt: string };
}
export type RecentRecordsViewVariant = "timeline" | "compact-list";
export interface RecentRecordsViewProps
  extends AnalyticsGovernanceBaseProps<RecentRecordsViewActions, RecentRecordsViewVariant> {
  readonly records: readonly RecentRecord[];
}

export function RecentRecordsView({
  records, state, labels, permissions, actions, appearance,
}: RecentRecordsViewProps) {
  const canOpen = permissions.actions?.openRecord === true &&
    actions?.custom?.openRecord !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Recent records"}>
      <section data-view="RecentRecordsView" className={resolveAnalyticsAppearanceClassName(appearance)}>
        <ol className="relative border-l">
          {records.map((record) => {
            const hasValidTimestamp = isStrictAnalyticsTimestamp(record.lastOpenedAt);
            return <li key={record.id} className="ml-4 grid gap-1 py-3">
            {hasValidTimestamp ? <time dateTime={record.lastOpenedAt}>{record.lastOpenedAt}</time> : null}
            {canOpen && hasValidTimestamp ? <Button variant="link" data-action="open-record" onClick={() =>
              actions?.custom?.openRecord?.({ recordId: record.id, lastOpenedAt: record.lastOpenedAt })
            }>{record.label}</Button> : <span>{record.label}</span>}
          </li>;
          })}
        </ol>
      </section>
    </BusinessSurface>
  );
}

export const recentRecordsViewDescriptor = defineAnalyticsGovernanceDescriptor({
  name: "RecentRecordsView",
  description: "Presents supplied record recency without reordering or deriving activity.",
  capabilities: ["recent-records", "timestamps", "record-identity"],
  actions: ["openRecord"],
  variants: ["timeline", "compact-list"],
  baseComponents: ["Button"],
  useWhen: "A host supplies an ordered recent-record feed.",
  avoidWhen: "Recency would require local activity tracking.",
});
