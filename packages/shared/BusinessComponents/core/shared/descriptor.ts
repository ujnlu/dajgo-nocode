import type { BusinessDataState } from "../../contracts";

export type CoreDataState = BusinessDataState["status"];

export interface CoreComponentDescriptor {
  readonly name: string;
  readonly category: "core";
  readonly description: string;
  readonly capabilities: readonly string[];
  readonly industryTags: readonly string[];
  readonly useWhen: readonly string[];
  readonly avoidWhen: readonly string[];
  readonly variants: readonly string[];
  readonly baseComponents: readonly string[];
  readonly sharedComponents: readonly string[];
  readonly actions: readonly string[];
  readonly states: readonly CoreDataState[];
  readonly responsive: readonly string[];
  readonly copyRoot: `core/${string}`;
  readonly example: `examples/core/${string}.tsx`;
}

export const coreDataStates = [
  "ready",
  "loading",
  "empty",
  "error",
  "permission",
] as const satisfies readonly CoreDataState[];

export function defineCoreDescriptor<
  const TDescriptor extends CoreComponentDescriptor,
>(descriptor: TDescriptor): TDescriptor {
  return descriptor;
}
