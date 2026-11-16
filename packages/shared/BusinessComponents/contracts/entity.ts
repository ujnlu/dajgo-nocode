import type { BusinessValue } from "./value";

export interface BusinessRecord {
  readonly id: string;
  readonly values: Readonly<Record<string, BusinessValue>>;
}

export interface BusinessFieldMap {
  readonly title: string;
  readonly status?: string;
  readonly owner?: string;
  readonly image?: string;
}

export type BusinessDataState =
  | { readonly status: "ready" }
  | { readonly status: "loading"; readonly label?: string }
  | {
      readonly status: "empty";
      readonly title: string;
      readonly description: string;
    }
  | {
      readonly status: "error";
      readonly title: string;
      readonly description: string;
      readonly onRetry?: () => void;
    }
  | {
      readonly status: "permission";
      readonly title: string;
      readonly description: string;
    };
