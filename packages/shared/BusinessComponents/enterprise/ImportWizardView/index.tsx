import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { BusinessSurface } from "../../shared";
import { type AnalyticsGovernanceBaseProps, cloneJsonSnapshot, defineAnalyticsGovernanceDescriptor, hasCompleteAnalyticsAuthority, resolveAnalyticsAppearanceClassName } from "../shared/analyticsModels";

export interface ImportFieldMapping { readonly sourceField: string; readonly targetField: string }
export interface ImportPlan {
  readonly id: string; readonly fileName: string; readonly status: string;
  readonly mappings: readonly ImportFieldMapping[];
}
export interface ImportWizardViewActions {
  readonly startImport: {
    readonly importId: string; readonly fileName: string;
    readonly mappings: readonly ImportFieldMapping[]; readonly expectedStatus: string;
  };
}
export type ImportWizardViewVariant = "step-review" | "mapping-summary";
export interface ImportWizardViewProps extends AnalyticsGovernanceBaseProps<ImportWizardViewActions, ImportWizardViewVariant> {
  readonly plans: readonly ImportPlan[];
}
export function ImportWizardView({ plans, state, labels, permissions, actions, appearance }: ImportWizardViewProps) {
  const safePlans = cloneJsonSnapshot(plans);
  const canStart = hasCompleteAnalyticsAuthority(
    safePlans.map(({ id }) => id),
    safePlans.map(({ fileName }) => fileName),
    safePlans.map(({ status }) => status),
    safePlans.map(({ mappings }) => mappings),
  ) && permissions.actions?.startImport === true && actions?.custom?.startImport !== undefined;
  return <BusinessSurface state={state} title={labels.title ?? "Import wizard"}>
    <section data-view="ImportWizardView" className={resolveAnalyticsAppearanceClassName(appearance)}>
      {safePlans.map((plan) => <Card key={plan.id}><CardContent className="grid gap-3">
        <div className="flex justify-between gap-2"><strong>{plan.fileName}</strong><Badge variant="outline">{plan.status}</Badge></div>
        <ol>{plan.mappings.map((mapping) => <li key={`${mapping.sourceField}:${mapping.targetField}`}><code>{mapping.sourceField}</code> → <code>{mapping.targetField}</code></li>)}</ol>
        {canStart ? <Button data-action="start-import" onClick={() => actions?.custom?.startImport?.({
          importId: plan.id, fileName: plan.fileName, mappings: cloneJsonSnapshot(plan.mappings), expectedStatus: plan.status,
        })}>{labels.submit ?? "Start import"}</Button> : null}
      </CardContent></Card>)}
    </section>
  </BusinessSurface>;
}
export const importWizardViewDescriptor = defineAnalyticsGovernanceDescriptor({
  name: "ImportWizardView", description: "Reviews supplied import mappings before emitting an import intent.",
  capabilities: ["import-plan", "field-mappings", "expected-status"], actions: ["startImport"],
  variants: ["step-review", "mapping-summary"], baseComponents: ["Card", "Badge", "Button"],
  useWhen: "A validated import plan is supplied by the host.", avoidWhen: "The browser would parse or mutate source files.",
});
