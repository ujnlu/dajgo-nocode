import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  type AnalyticsGovernanceBaseProps,
  defineAnalyticsGovernanceDescriptor,
  resolveAnalyticsAppearanceClassName,
} from "../shared/analyticsModels";

export interface RelatedRecord {
  readonly id: string;
  readonly label: string;
  readonly status: string;
}
export interface RelatedListViewActions {
  readonly openRelated: {
    readonly primaryRecordId: string;
    readonly relatedRecordId: string;
    readonly relationId: string;
  };
}
export type RelatedListViewVariant = "relation-list" | "relation-cards";
export interface RelatedListViewProps
  extends AnalyticsGovernanceBaseProps<RelatedListViewActions, RelatedListViewVariant> {
  readonly primaryRecordId: string;
  readonly relationId: string;
  readonly records: readonly RelatedRecord[];
}

export function RelatedListView({
  primaryRecordId, relationId, records, state, labels, permissions, actions, appearance,
}: RelatedListViewProps) {
  const canOpen = permissions.actions?.openRelated === true &&
    actions?.custom?.openRelated !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Related records"}>
      <section data-view="RelatedListView" data-relation-id={relationId}
        className={resolveAnalyticsAppearanceClassName(appearance)}>
        <ul className="divide-y rounded-lg border">
          {records.map((record) => (
            <li key={record.id} className="flex items-center justify-between gap-3 p-3">
              <span>{record.label}</span><Badge variant="outline">{record.status}</Badge>
              {canOpen ? <Button variant="outline" data-action="open-related" onClick={() =>
                actions?.custom?.openRelated?.({
                  primaryRecordId, relatedRecordId: record.id, relationId,
                })
              }>{labels.open ?? "Open related"}</Button> : null}
            </li>
          ))}
        </ul>
      </section>
    </BusinessSurface>
  );
}

export const relatedListViewDescriptor = defineAnalyticsGovernanceDescriptor({
  name: "RelatedListView",
  description: "Lists declared relations with both primary and related identities.",
  capabilities: ["related-records", "relation-identity", "record-status"],
  actions: ["openRelated"],
  variants: ["relation-list", "relation-cards"],
  baseComponents: ["Badge", "Button"],
  useWhen: "A host supplies a named relation and its records.",
  avoidWhen: "The relationship would be guessed client-side.",
});
