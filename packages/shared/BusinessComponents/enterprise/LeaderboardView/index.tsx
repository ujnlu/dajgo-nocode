import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  type AnalyticsGovernanceBaseProps,
  assertFiniteAggregateSeries,
  defineAnalyticsGovernanceDescriptor,
  resolveAnalyticsAppearanceClassName,
} from "../shared/analyticsModels";

export interface SuppliedLeaderboardEntry {
  readonly id: string;
  readonly label: string;
  readonly suppliedRank: number;
  readonly suppliedScore: number;
}
export interface LeaderboardViewActions {
  readonly openEntry: {
    readonly entryId: string;
    readonly suppliedRank: number;
    readonly suppliedScore: number;
  };
}
export type LeaderboardViewVariant = "ranked-list" | "podium";
export interface LeaderboardViewProps
  extends AnalyticsGovernanceBaseProps<
    LeaderboardViewActions,
    LeaderboardViewVariant
  > {
  readonly entries: readonly SuppliedLeaderboardEntry[];
}

export function LeaderboardView({
  entries,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: LeaderboardViewProps) {
  assertFiniteAggregateSeries(
    entries.flatMap((entry) => [
      { id: `${entry.id}-rank`, label: entry.label, value: entry.suppliedRank },
      { id: `${entry.id}-score`, label: entry.label, value: entry.suppliedScore },
    ]),
  );
  const canOpen =
    permissions.actions?.openEntry === true &&
    actions?.custom?.openEntry !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Leaderboard"}>
      <section
        data-view="LeaderboardView"
        data-enterprise-task="supplied-leaderboard"
        data-layout={appearance?.variant ?? "ranked-list"}
        className={resolveAnalyticsAppearanceClassName(appearance)}
      >
        <ol className="grid gap-2">
          {entries.map((entry) => (
            <li
              key={entry.id}
              className="grid grid-cols-[auto_1fr_auto_auto] items-center gap-3 rounded-md border p-3"
            >
              <Badge>{entry.suppliedRank}</Badge>
              <strong>{entry.label}</strong>
              <data value={entry.suppliedScore}>{entry.suppliedScore}</data>
              {canOpen ? (
                <Button
                  type="button"
                  variant="ghost"
                  data-action="open-entry"
                  onClick={() =>
                    actions?.custom?.openEntry?.({
                      entryId: entry.id,
                      suppliedRank: entry.suppliedRank,
                      suppliedScore: entry.suppliedScore,
                    })
                  }
                >
                  {labels.open ?? "Open"}
                </Button>
              ) : null}
            </li>
          ))}
        </ol>
      </section>
    </BusinessSurface>
  );
}

export const leaderboardViewDescriptor =
  defineAnalyticsGovernanceDescriptor({
    name: "LeaderboardView",
    description: "Supplied ranks and scores with stable entry identities.",
    capabilities: ["leaderboard", "supplied-rank", "supplied-score"],
    actions: ["openEntry"],
    variants: ["ranked-list", "podium"],
    baseComponents: ["Badge", "Button"],
    useWhen: "A host-generated ranking needs transparent display.",
    avoidWhen: "The view would sort or calculate authoritative ranks.",
  });
