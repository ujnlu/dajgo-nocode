import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { BusinessSurface } from "../../shared";
import {
  type AnalyticsGovernanceBaseProps,
  defineAnalyticsGovernanceDescriptor,
  resolveAnalyticsAppearanceClassName,
} from "../shared/analyticsModels";

export interface DeclaredDecision {
  readonly id: string;
  readonly inputLabel: string;
  readonly outcome: string;
  readonly status: string;
}
export interface DecisionTableViewActions {
  readonly inspectDecision: {
    readonly decisionId: string;
    readonly expectedOutcome: string;
    readonly expectedStatus: string;
  };
}
export type DecisionTableViewVariant = "table" | "compact";
export interface DecisionTableViewProps
  extends AnalyticsGovernanceBaseProps<
    DecisionTableViewActions,
    DecisionTableViewVariant
  > {
  readonly decisions: readonly DeclaredDecision[];
}

export function DecisionTableView({
  decisions,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: DecisionTableViewProps) {
  const canInspect =
    permissions.actions?.inspectDecision === true &&
    actions?.custom?.inspectDecision !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Decision table"}>
      <section
        data-view="DecisionTableView"
        data-enterprise-task="declared-decision-table"
        data-layout={appearance?.variant ?? "table"}
        className={resolveAnalyticsAppearanceClassName(appearance)}
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{labels.input ?? "Input"}</TableHead>
              <TableHead>{labels.outcome ?? "Outcome"}</TableHead>
              <TableHead>{labels.status ?? "Status"}</TableHead>
              <TableHead>{labels.actions ?? "Actions"}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {decisions.map((decision) => (
              <TableRow key={decision.id} data-decision-id={decision.id}>
                <TableCell>{decision.inputLabel}</TableCell>
                <TableCell>{decision.outcome}</TableCell>
                <TableCell>
                  <Badge variant="outline">{decision.status}</Badge>
                </TableCell>
                <TableCell>
                  {canInspect ? (
                    <Button
                      type="button"
                      variant="ghost"
                      data-action="inspect-decision"
                      onClick={() =>
                        actions?.custom?.inspectDecision?.({
                          decisionId: decision.id,
                          expectedOutcome: decision.outcome,
                          expectedStatus: decision.status,
                        })
                      }
                    >
                      {labels.open ?? "Inspect"}
                    </Button>
                  ) : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>
    </BusinessSurface>
  );
}

export const decisionTableViewDescriptor =
  defineAnalyticsGovernanceDescriptor({
    name: "DecisionTableView",
    description:
      "Declared decision inputs and host-supplied outcomes in an auditable table.",
    capabilities: ["decision-table", "declared-outcome", "decision-status"],
    actions: ["inspectDecision"],
    variants: ["table", "compact"],
    baseComponents: ["Table", "Badge", "Button"],
    useWhen: "Supplied rule decisions need row-level inspection.",
    avoidWhen: "The UI would execute or reinterpret decision logic.",
  });
