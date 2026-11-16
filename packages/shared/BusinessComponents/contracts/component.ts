import type { BusinessActions, BusinessPermissions } from "./actions";
import type { BusinessAppearance } from "./appearance";
import type {
  BusinessDataState,
  BusinessFieldMap,
  BusinessRecord,
} from "./entity";
import type { DeepReadonly } from "./value";

export type BusinessLabels = Readonly<Record<string, string>>;

export interface BusinessComponentProps<
  TRecord extends BusinessRecord = BusinessRecord,
  TFields extends BusinessFieldMap = BusinessFieldMap,
  TVariant extends string = string,
  TSlot extends string = never,
  TActionPayloads extends object = Record<never, never>,
  TCreatePayload = TRecord["values"],
  TUpdatePayload = {
    readonly recordId: string;
    readonly values: Partial<TRecord["values"]>;
  },
  TDeletePayload = DeepReadonly<TRecord>,
> {
  readonly records: readonly DeepReadonly<TRecord>[];
  readonly fields: TFields;
  readonly actions?: BusinessActions<
    TRecord,
    TCreatePayload,
    TUpdatePayload,
    TActionPayloads,
    TDeletePayload
  >;
  readonly permissions: BusinessPermissions<TActionPayloads>;
  readonly state: BusinessDataState;
  readonly labels: BusinessLabels;
  readonly appearance?: BusinessAppearance<TVariant, TSlot>;
}
