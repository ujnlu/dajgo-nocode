import type { OperationalComponentDescriptor } from "../descriptor";
import {
  defineOperationalDescriptor,
  operationalDataStates,
} from "../descriptor";
import { operationalSharedModel } from "../operations-recipes";
import type {
  OperationalActionId,
  OperationalFamily,
} from "../types";

const actionLabels: Record<OperationalActionId, string> = {
  accept: "Accept",
  acknowledge: "Acknowledge",
  advance: "Advance",
  approve: "Approve",
  assign: "Assign",
  commit: "Commit",
  escalate: "Escalate",
  move: "Move",
  open: "Open",
  pause: "Pause",
  promote: "Promote",
  publish: "Publish",
  reject: "Reject",
  renew: "Renew",
  retry: "Retry",
  route: "Route",
  select: "Select",
  "select-scenario": "Select scenario",
  update: "Update",
  "update-quote": "Update quote",
};

const familyVariants = {
  queue: ["inbox", "board"],
  timeline: ["stream", "compact"],
  graph: ["network", "hierarchy"],
  analytics: ["scorecards", "comparison"],
  schedule: ["timeline", "matrix"],
  composite: ["summary", "workspace"],
} as const;

const familyPrimitives = {
  queue: ["Card", "Badge", "Button", "Item"],
  timeline: ["Card", "Badge", "Button", "Item"],
  graph: ["Card", "Badge", "Button"],
  analytics: ["Card", "Badge", "Button", "Chart"],
  schedule: ["Table", "Badge", "Button"],
  composite: ["Card", "Badge", "Button"],
} as const;

interface DescriptorInput<
  TName extends string,
  TFamily extends OperationalFamily,
  TActions extends readonly OperationalActionId[],
> {
  readonly name: TName;
  readonly family: TFamily;
  readonly description: string;
  readonly capabilities: readonly string[];
  readonly fieldCandidates: readonly string[];
  readonly requiredInputs: readonly string[];
  readonly actions: TActions;
  readonly useWhen: string;
  readonly avoidWhen: string;
}

export function operationalDescriptor<
  const TName extends string,
  const TFamily extends OperationalFamily,
  const TActions extends readonly OperationalActionId[],
>(
  input: DescriptorInput<TName, TFamily, TActions>,
): OperationalComponentDescriptor<TActions[number]> {
  type DescriptorAction = TActions[number];

  return defineOperationalDescriptor({
    name: input.name,
    category: "operations",
    family: input.family,
    description: input.description,
    capabilities: input.capabilities,
    fieldCandidates: input.fieldCandidates,
    requiredInputs: Array.from(
      new Set([...input.requiredInputs, "permissions"]),
    ),
    states: operationalDataStates,
    actions: input.actions.map((id): {
      readonly id: DescriptorAction;
      readonly label: string;
      readonly kind: "mutation" | "selection" | "transition";
    } => ({
      id,
      label: actionLabels[id],
      kind:
        id === "select" || id === "select-scenario" || id === "open"
          ? ("selection" as const)
          : id === "approve" ||
              id === "reject" ||
              id === "advance" ||
              id === "commit" ||
              id === "renew" ||
              id === "promote"
            ? ("transition" as const)
            : ("mutation" as const),
    })),
    baseComponents: familyPrimitives[input.family],
    variants: familyVariants[input.family],
    useWhen: [input.useWhen],
    avoidWhen: [input.avoidWhen],
    sharedModels: [operationalSharedModel(input.family)],
    copyRoot: `operations/${input.name}` as const,
    example: `examples/operations/${input.name}.tsx` as const,
  });
}
