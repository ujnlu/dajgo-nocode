import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { BusinessSurface } from "../../shared";
import {
  type AnalyticsGovernanceBaseProps,
  defineAnalyticsGovernanceDescriptor,
  resolveAnalyticsAppearanceClassName,
} from "../shared/analyticsModels";

export interface RecordHighlight {
  readonly id: string;
  readonly label: string;
  readonly value: string;
}
export interface RecordHighlightsViewActions {
  readonly openHighlight: { readonly recordId: string; readonly highlightId: string };
}
export type RecordHighlightsViewVariant = "highlight-cards" | "fact-strip";
export interface RecordHighlightsViewProps
  extends AnalyticsGovernanceBaseProps<RecordHighlightsViewActions, RecordHighlightsViewVariant> {
  readonly recordId: string;
  readonly highlights: readonly RecordHighlight[];
}

export function RecordHighlightsView({
  recordId, highlights, state, labels, permissions, actions, appearance,
}: RecordHighlightsViewProps) {
  const canOpen = permissions.actions?.openHighlight === true &&
    actions?.custom?.openHighlight !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Record highlights"}>
      <section data-view="RecordHighlightsView" className={resolveAnalyticsAppearanceClassName(appearance)}>
        <div className="grid gap-3 sm:grid-cols-2">
          {highlights.map((highlight) => (
            <Card key={highlight.id}>
              <CardContent className="grid gap-2">
                <span className="text-sm text-muted-foreground">{highlight.label}</span>
                <strong>{highlight.value}</strong>
                {canOpen ? (
                  <Button variant="ghost" data-action="open-highlight" onClick={() =>
                    actions?.custom?.openHighlight?.({ recordId, highlightId: highlight.id })
                  }>{labels.open ?? "Open"}</Button>
                ) : null}
              </CardContent>
            </Card>
          ))}
        </div>
      </section>
    </BusinessSurface>
  );
}

export const recordHighlightsViewDescriptor = defineAnalyticsGovernanceDescriptor({
  name: "RecordHighlightsView",
  description: "Surfaces host-selected facts while preserving their record identity.",
  capabilities: ["record-highlights", "identity", "fact-cards"],
  actions: ["openHighlight"],
  variants: ["highlight-cards", "fact-strip"],
  baseComponents: ["Card", "Button"],
  useWhen: "A record has supplied priority facts.",
  avoidWhen: "Highlights must be inferred from arbitrary record content.",
});
