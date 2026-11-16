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
  assertFiniteAggregateSeries,
  defineAnalyticsGovernanceDescriptor,
  resolveAnalyticsAppearanceClassName,
} from "../shared/analyticsModels";

export interface SuppliedCohort {
  readonly id: string;
  readonly label: string;
  readonly suppliedSize: number;
  readonly suppliedRetention: number;
}
export interface CohortViewActions {
  readonly selectCohort: {
    readonly cohortId: string;
    readonly suppliedSize: number;
    readonly suppliedRetention: number;
  };
}
export type CohortViewVariant = "matrix" | "rows";
export interface CohortViewProps
  extends AnalyticsGovernanceBaseProps<CohortViewActions, CohortViewVariant> {
  readonly cohorts: readonly SuppliedCohort[];
}

export function CohortView({
  cohorts,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: CohortViewProps) {
  assertFiniteAggregateSeries(
    cohorts.flatMap((cohort) => [
      { id: `${cohort.id}-size`, label: cohort.label, value: cohort.suppliedSize },
      {
        id: `${cohort.id}-retention`,
        label: cohort.label,
        value: cohort.suppliedRetention,
      },
    ]),
  );
  const canSelect =
    permissions.actions?.selectCohort === true &&
    actions?.custom?.selectCohort !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Cohorts"}>
      <section
        data-view="CohortView"
        data-enterprise-task="supplied-cohort-analysis"
        data-layout={appearance?.variant ?? "matrix"}
        className={resolveAnalyticsAppearanceClassName(appearance)}
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{labels.cohort ?? "Cohort"}</TableHead>
              <TableHead>{labels.size ?? "Size"}</TableHead>
              <TableHead>{labels.retention ?? "Retention"}</TableHead>
              <TableHead>{labels.actions ?? "Actions"}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {cohorts.map((cohort) => (
              <TableRow key={cohort.id}>
                <TableCell>{cohort.label}</TableCell>
                <TableCell>{cohort.suppliedSize}</TableCell>
                <TableCell>{cohort.suppliedRetention}%</TableCell>
                <TableCell>
                  {canSelect ? (
                    <Button
                      type="button"
                      variant="ghost"
                      data-action="select-cohort"
                      onClick={() =>
                        actions?.custom?.selectCohort?.({
                          cohortId: cohort.id,
                          suppliedSize: cohort.suppliedSize,
                          suppliedRetention: cohort.suppliedRetention,
                        })
                      }
                    >
                      {labels.select ?? "Select cohort"}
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

export const cohortViewDescriptor = defineAnalyticsGovernanceDescriptor({
  name: "CohortView",
  description:
    "Cohort sizes and retention values supplied by the analytics host.",
  capabilities: ["cohort-analysis", "supplied-size", "supplied-retention"],
  actions: ["selectCohort"],
  variants: ["matrix", "rows"],
  baseComponents: ["Table", "Button"],
  useWhen: "Precomputed cohort size and retention need comparison.",
  avoidWhen: "Retention requires client-side derivation.",
});
