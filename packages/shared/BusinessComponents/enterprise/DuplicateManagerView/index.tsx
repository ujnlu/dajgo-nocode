import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { BusinessSurface } from "../../shared";
import {
  type AnalyticsGovernanceBaseProps,
  cloneJsonSnapshot,
  defineAnalyticsGovernanceDescriptor,
  resolveAnalyticsAppearanceClassName,
} from "../shared/analyticsModels";

export interface DuplicateGroup {
  readonly id: string;
  readonly canonicalRecordId: string;
  readonly candidateRecordIds: readonly string[];
  readonly expectedRevisions: Readonly<Record<string, string>>;
}
export interface DuplicateManagerViewActions {
  readonly reviewDuplicates: {
    readonly groupId: string;
    readonly canonicalRecordId: string;
    readonly candidateRecordIds: readonly string[];
    readonly expectedRevisions: Readonly<Record<string, string>>;
  };
}
export type DuplicateManagerViewVariant = "group-cards" | "review-queue";
export interface DuplicateManagerViewProps
  extends AnalyticsGovernanceBaseProps<DuplicateManagerViewActions, DuplicateManagerViewVariant> {
  readonly groups: readonly DuplicateGroup[];
}

export function DuplicateManagerView({
  groups, state, labels, permissions, actions, appearance,
}: DuplicateManagerViewProps) {
  const safeGroups = cloneJsonSnapshot(groups);
  const canReview = permissions.actions?.reviewDuplicates === true &&
    actions?.custom?.reviewDuplicates !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Duplicate manager"}>
      <section data-view="DuplicateManagerView" className={resolveAnalyticsAppearanceClassName(appearance)}>
        {safeGroups.map((group) => <Card key={group.id}><CardContent className="grid gap-2">
          <strong>Canonical: {group.canonicalRecordId}</strong>
          <p>Candidates: {group.candidateRecordIds.join(", ")}</p>
          {canReview ? <Button data-action="review-duplicates" onClick={() =>
            actions?.custom?.reviewDuplicates?.({
              groupId: group.id,
              canonicalRecordId: group.canonicalRecordId,
              candidateRecordIds: [...group.candidateRecordIds],
              expectedRevisions: cloneJsonSnapshot(group.expectedRevisions),
            })
          }>{labels.open ?? "Review duplicates"}</Button> : null}
        </CardContent></Card>)}
      </section>
    </BusinessSurface>
  );
}

export const duplicateManagerViewDescriptor = defineAnalyticsGovernanceDescriptor({
  name: "DuplicateManagerView",
  description: "Reviews supplied canonical and candidate identities with revisions.",
  capabilities: ["duplicate-review", "canonical-identity", "expected-revisions"],
  actions: ["reviewDuplicates"],
  variants: ["group-cards", "review-queue"],
  baseComponents: ["Card", "Button"],
  useWhen: "Duplicate candidates were determined by an authoritative host.",
  avoidWhen: "The browser would need to decide whether records are duplicates.",
});
