import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseServiceDescriptor,
  type EnterpriseServiceBaseProps,
  isStrictIsoTimestamp,
  resolveServiceAppearanceClassName,
  resolveServiceSlotClassName,
  resolveServiceVariantClassName,
  snapshotReadyServiceFacts,
} from "../shared/serviceModels";

export interface ServiceRetryAttempt {
  readonly id: string;
  readonly label: string;
  readonly status: string;
  readonly retryToken?: string;
  readonly lastAttemptAt?: string;
}
export interface RetryConsoleViewActions {
  readonly retry: {
    readonly attemptId: string;
    readonly retryToken: string;
    readonly expectedStatus: string;
  };
}
export type RetryConsoleViewVariant = "console" | "compact";
export interface RetryConsoleViewProps
  extends EnterpriseServiceBaseProps<
    RetryConsoleViewActions,
    RetryConsoleViewVariant
  > {
  readonly attempts: readonly ServiceRetryAttempt[];
}

export function RetryConsoleView({
  attempts,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: RetryConsoleViewProps) {
  const safeAttempts = snapshotReadyServiceFacts(state, attempts, []);
  const canRetry =
    permissions.actions?.retry === true && actions?.custom?.retry !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Retry console"}>
      <section
        data-view="RetryConsoleView"
        data-enterprise-task="retry-console"
        data-layout={appearance?.variant ?? "console"}
        className={resolveServiceSlotClassName(
          appearance,
          "root",
          resolveServiceAppearanceClassName(
            appearance,
            resolveServiceVariantClassName(appearance?.variant ?? "console"),
          ),
        )}
      >
        {safeAttempts.map((attempt) => {
          const retryToken = attempt.retryToken;
          const hasValidAttemptTime =
            attempt.lastAttemptAt === undefined ||
            isStrictIsoTimestamp(attempt.lastAttemptAt);
          return (
            <Card
              key={attempt.id}
              data-attempt-id={attempt.id}
              className={resolveServiceSlotClassName(appearance, "item")}
            >
              <CardContent
                className={resolveServiceSlotClassName(
                  appearance,
                  "content",
                  "grid gap-3",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <strong
                    className={resolveServiceSlotClassName(
                      appearance,
                      "heading",
                    )}
                  >
                    {attempt.label}
                  </strong>
                  <Badge
                    variant="outline"
                    className={resolveServiceSlotClassName(
                      appearance,
                      "status",
                    )}
                  >
                    {attempt.status}
                  </Badge>
                </div>
                {attempt.lastAttemptAt && hasValidAttemptTime ? (
                  <time
                    dateTime={attempt.lastAttemptAt}
                    className={resolveServiceSlotClassName(
                      appearance,
                      "metadata",
                    )}
                  >
                    {attempt.lastAttemptAt}
                  </time>
                ) : attempt.lastAttemptAt ? (
                  <span
                    className={resolveServiceSlotClassName(
                      appearance,
                      "metadata",
                    )}
                  >
                    {attempt.lastAttemptAt}
                  </span>
                ) : null}
                {canRetry && retryToken && hasValidAttemptTime ? (
                  <Button
                    type="button"
                    data-action="retry"
                    className={resolveServiceSlotClassName(
                      appearance,
                      "actions",
                    )}
                    onClick={() =>
                      actions?.custom?.retry?.({
                        attemptId: attempt.id,
                        retryToken,
                        expectedStatus: attempt.status,
                      })
                    }
                  >
                    {labels.retry ?? "Retry attempt"}
                  </Button>
                ) : null}
              </CardContent>
            </Card>
          );
        })}
      </section>
    </BusinessSurface>
  );
}

export const retryConsoleViewDescriptor =
  defineEnterpriseServiceDescriptor<RetryConsoleViewActions>({
  name: "RetryConsoleView",
  description:
    "Retry attempts that emit only the host-supplied opaque retry token.",
  capabilities: ["retry-attempts", "opaque-token", "expected-state"],
  actions: ["retry"],
  requiredInputs: ["attempts"],
  variants: ["console", "compact"],
  baseComponents: ["Card", "Badge", "Button"],
  useWhen: "A retryable attempt includes a host-issued retry token.",
  avoidWhen: "A token would need to be created or reconstructed in the view.",
  });
