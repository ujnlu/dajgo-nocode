import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  type AnalyticsGovernanceBaseProps,
  defineAnalyticsGovernanceDescriptor,
  hasCompleteAnalyticsAuthority,
  resolveAnalyticsAppearanceClassName,
} from "../shared/analyticsModels";

export interface FollowRecord {
  readonly id: string;
  readonly label: string;
  readonly following: boolean;
  readonly expectedRevision: string;
}
export interface RecordFollowViewActions {
  readonly setFollowing: {
    readonly recordId: string;
    readonly following: boolean;
    readonly expectedFollowing: boolean;
    readonly expectedRevision: string;
  };
}
export type RecordFollowViewVariant = "subscription-list" | "follow-cards";
export interface RecordFollowViewProps
  extends AnalyticsGovernanceBaseProps<RecordFollowViewActions, RecordFollowViewVariant> {
  readonly records: readonly FollowRecord[];
}

export function RecordFollowView({
  records, state, labels, permissions, actions, appearance,
}: RecordFollowViewProps) {
  const canSet = hasCompleteAnalyticsAuthority(
    records.map(({ id }) => id),
    records.map(({ expectedRevision }) => expectedRevision),
  ) &&
    permissions.actions?.setFollowing === true &&
    actions?.custom?.setFollowing !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Record following"}>
      <section data-view="RecordFollowView" className={resolveAnalyticsAppearanceClassName(appearance)}>
        <ul className="space-y-2">{records.map((record) => <li key={record.id}
          className="flex items-center gap-3 rounded-lg bg-muted/40 p-3">
          <span className="flex-1">{record.label}</span>
          <Badge variant="outline">{record.following ? "Following" : "Not following"}</Badge>
          {canSet ? <Button data-action="set-following" onClick={() =>
            actions?.custom?.setFollowing?.({
              recordId: record.id, following: !record.following,
              expectedFollowing: record.following, expectedRevision: record.expectedRevision,
            })
          }>{record.following ? "Unfollow" : "Follow"}</Button> : null}
        </li>)}</ul>
      </section>
    </BusinessSurface>
  );
}

export const recordFollowViewDescriptor = defineAnalyticsGovernanceDescriptor({
  name: "RecordFollowView",
  description: "Emits subscription intent with expected following state and revision.",
  capabilities: ["record-following", "expected-state", "expected-revision"],
  actions: ["setFollowing"],
  variants: ["subscription-list", "follow-cards"],
  baseComponents: ["Badge", "Button"],
  useWhen: "Record subscription state is host-owned.",
  avoidWhen: "Following is only a local presentation preference.",
});
