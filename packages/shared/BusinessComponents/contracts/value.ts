export type BusinessValue =
  | string
  | number
  | boolean
  | null
  | readonly BusinessValue[]
  | { readonly [key: string]: BusinessValue };

type FixedTupleKey<TValue extends readonly unknown[]> = Exclude<
  keyof TValue,
  keyof readonly unknown[]
>;

type IsTuple<TValue extends readonly unknown[]> = TValue extends readonly []
  ? true
  : [FixedTupleKey<TValue>] extends [never]
    ? false
    : true;

export type DeepReadonly<TValue> = TValue extends (
  ...args: infer _TArguments
) => infer _TResult
  ? TValue
  : TValue extends readonly unknown[]
    ? IsTuple<TValue> extends true
      ? { readonly [TKey in keyof TValue]: DeepReadonly<TValue[TKey]> }
      : readonly DeepReadonly<TValue[number]>[]
    : TValue extends object
      ? { readonly [TKey in keyof TValue]: DeepReadonly<TValue[TKey]> }
      : TValue;
