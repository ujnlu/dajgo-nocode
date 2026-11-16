import type { BusinessRecord } from "./entity";
import type { DeepReadonly } from "./value";

type ActionKey<TActionPayloads extends object> = Extract<
  keyof TActionPayloads,
  string
>;

type ExtraActionFacts<TActionPayloads extends object> = [
  ActionKey<TActionPayloads>,
] extends [never]
  ? never
  : Readonly<Partial<Record<ActionKey<TActionPayloads>, boolean>>>;

type ExtraActionCallbacks<TActionPayloads extends object> = [
  ActionKey<TActionPayloads>,
] extends [never]
  ? never
  : Readonly<{
      [TAction in ActionKey<TActionPayloads>]?: (
        payload: TActionPayloads[TAction],
      ) => void;
    }>;

export interface BusinessPermissions<
  TActionPayloads extends object = Record<never, never>,
> {
  readonly canCreate: boolean;
  readonly canUpdate: boolean;
  readonly canDelete: boolean;
  readonly actions?: ExtraActionFacts<TActionPayloads>;
}

export interface BusinessActions<
  TRecord extends BusinessRecord = BusinessRecord,
  TCreatePayload = TRecord["values"],
  TUpdatePayload = {
    readonly recordId: string;
    readonly values: Partial<TRecord["values"]>;
  },
  TActionPayloads extends object = Record<never, never>,
  TDeletePayload = DeepReadonly<TRecord>,
> {
  readonly onCreate?: (payload: TCreatePayload) => void;
  readonly onUpdate?: (payload: TUpdatePayload) => void;
  readonly onDelete?: (payload: TDeletePayload) => void;
  readonly custom?: ExtraActionCallbacks<TActionPayloads>;
}
