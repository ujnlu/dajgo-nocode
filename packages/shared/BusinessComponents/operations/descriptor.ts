import type { BusinessDataState } from "../contracts";
import type {
  OperationalActionId,
  OperationalFamily,
} from "./types";

export type OperationalDataState = BusinessDataState["status"];

export interface OperationalDescriptorAction {
  readonly id: OperationalActionId;
  readonly label: string;
  readonly kind: "mutation" | "selection" | "transition";
}

export interface OperationalComponentDescriptor<
  TAction extends OperationalActionId = OperationalActionId,
> {
  readonly name: string;
  readonly category: "operations";
  readonly family: OperationalFamily;
  readonly description: string;
  readonly capabilities: readonly string[];
  readonly fieldCandidates: readonly string[];
  readonly requiredInputs: readonly string[];
  readonly states: readonly OperationalDataState[];
  readonly actions: readonly (OperationalDescriptorAction & {
    readonly id: TAction;
  })[];
  readonly baseComponents: readonly string[];
  readonly variants: readonly string[];
  readonly useWhen: readonly string[];
  readonly avoidWhen: readonly string[];
  readonly sharedModels: readonly string[];
  readonly copyRoot: `operations/${string}`;
  readonly example: `examples/operations/${string}.tsx`;
}

export const operationalDataStates = [
  "ready",
  "loading",
  "empty",
  "error",
  "permission",
] as const satisfies readonly OperationalDataState[];

export function defineOperationalDescriptor<
  const TAction extends OperationalActionId,
  const TDescriptor extends OperationalComponentDescriptor<TAction>,
>(descriptor: TDescriptor): TDescriptor {
  return descriptor;
}
