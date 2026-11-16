import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseServiceDescriptor,
  type EnterpriseServiceBaseProps,
  resolveServiceAppearanceClassName,
  resolveServiceSlotClassName,
  resolveServiceVariantClassName,
  snapshotServiceFact,
} from "../shared/serviceModels";

export interface AgentCapacityFact {
  readonly id: string;
  readonly name: string;
  readonly status: string;
  readonly suppliedCapacity: number;
  readonly suppliedAssigned: number;
  readonly suppliedAvailable: number;
  readonly suppliedUtilizationPercent?: number;
  readonly candidateWorkItemId?: string;
}
export interface AgentCapacityViewActions {
  readonly requestAssignment: {
    readonly agentId: string;
    readonly workItemId: string;
    readonly expectedAssigned: number;
  };
}
export type AgentCapacityViewVariant = "meters" | "compact";
export interface AgentCapacityViewProps
  extends EnterpriseServiceBaseProps<
    AgentCapacityViewActions,
    AgentCapacityViewVariant
  > {
  readonly agents: readonly AgentCapacityFact[];
}

export function AgentCapacityView({
  agents,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: AgentCapacityViewProps) {
  const safeAgents =
    state.status === "ready" ? (snapshotServiceFact(agents) ?? []) : [];
  return (
    <BusinessSurface state={state} title={labels.title ?? "Agent capacity"}>
      <section
        data-view="AgentCapacityView"
        data-enterprise-task="supplied-agent-capacity"
        data-layout={appearance?.variant ?? "meters"}
        className={resolveServiceSlotClassName(
          appearance,
          "root",
          resolveServiceAppearanceClassName(
            appearance,
            resolveServiceVariantClassName(appearance?.variant ?? "meters"),
          ),
        )}
      >
        <ul
          className={resolveServiceSlotClassName(
            appearance,
            "content",
            "grid gap-4",
          )}
        >
          {safeAgents.map((agent) => {
            const candidateWorkItemId = agent.candidateWorkItemId;
            const canAssign =
              candidateWorkItemId !== undefined &&
              Number.isFinite(agent.suppliedCapacity) &&
              agent.suppliedCapacity >= 0 &&
              Number.isFinite(agent.suppliedAssigned) &&
              agent.suppliedAssigned >= 0 &&
              Number.isFinite(agent.suppliedAvailable) &&
              agent.suppliedAvailable > 0 &&
              permissions.actions?.requestAssignment === true &&
              actions?.custom?.requestAssignment !== undefined;
            return (
              <li
                key={agent.id}
                data-agent-id={agent.id}
                className={resolveServiceSlotClassName(
                  appearance,
                  "item",
                  "grid gap-2",
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong
                    className={resolveServiceSlotClassName(
                      appearance,
                      "heading",
                    )}
                  >
                    {agent.name}
                  </strong>
                  <Badge
                    variant="outline"
                    className={resolveServiceSlotClassName(
                      appearance,
                      "status",
                    )}
                  >
                    {agent.status}
                  </Badge>
                </div>
                <dl
                  className={resolveServiceSlotClassName(
                    appearance,
                    "metadata",
                    "grid grid-cols-3 gap-2",
                  )}
                >
                  <div>
                    <dt>{labels.capacity ?? "Capacity"}</dt>
                    <dd>{agent.suppliedCapacity}</dd>
                  </div>
                  <div>
                    <dt>{labels.assigned ?? "Assigned"}</dt>
                    <dd>{agent.suppliedAssigned}</dd>
                  </div>
                  <div>
                    <dt>{labels.available ?? "Available"}</dt>
                    <dd>{agent.suppliedAvailable}</dd>
                  </div>
                </dl>
                {agent.suppliedUtilizationPercent === undefined ||
                !Number.isFinite(agent.suppliedUtilizationPercent) ||
                agent.suppliedUtilizationPercent < 0 ||
                agent.suppliedUtilizationPercent > 100 ? null : (
                  <Progress
                    value={agent.suppliedUtilizationPercent}
                    aria-label={`${agent.name}: ${agent.suppliedUtilizationPercent}%`}
                    data-supplied-utilization={agent.suppliedUtilizationPercent}
                  />
                )}
                {canAssign && candidateWorkItemId ? (
                  <Button
                    type="button"
                    data-action="request-assignment"
                    className={resolveServiceSlotClassName(
                      appearance,
                      "actions",
                    )}
                    onClick={() =>
                      actions?.custom?.requestAssignment?.({
                        agentId: agent.id,
                        workItemId: candidateWorkItemId,
                        expectedAssigned: agent.suppliedAssigned,
                      })
                    }
                  >
                    {labels.assign ?? "Request assignment"}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      </section>
    </BusinessSurface>
  );
}

export const agentCapacityViewDescriptor =
  defineEnterpriseServiceDescriptor<AgentCapacityViewActions>({
    name: "AgentCapacityView",
    description:
      "Supplied capacity, assignment, availability, and utilization facts.",
    capabilities: ["capacity-facts", "utilization-display", "assignment-intent"],
    actions: ["requestAssignment"],
    requiredInputs: ["agents"],
    variants: ["meters", "compact"],
    baseComponents: ["Progress", "Badge", "Button"],
    useWhen: "Precomputed agent capacity facts need review.",
    avoidWhen: "Capacity or availability would need client-side derivation.",
  });
