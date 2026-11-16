import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseServiceDescriptor,
  type EnterpriseServiceBaseProps,
  resolveServiceAppearanceClassName,
  resolveServiceSlotClassName,
  resolveServiceVariantClassName,
  snapshotReadyServiceFacts,
} from "../shared/serviceModels";

export interface ServiceException {
  readonly id: string;
  readonly title: string;
  readonly status: string;
  readonly reason: string;
  readonly retryTargetId?: string;
}
export interface ExceptionCenterViewActions {
  readonly retry: {
    readonly exceptionId: string;
    readonly retryTargetId: string;
    readonly expectedStatus: string;
  };
}
export type ExceptionCenterViewVariant = "cards" | "compact";
export interface ExceptionCenterViewProps
  extends EnterpriseServiceBaseProps<
    ExceptionCenterViewActions,
    ExceptionCenterViewVariant
  > {
  readonly exceptions: readonly ServiceException[];
}

export function ExceptionCenterView({
  exceptions,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: ExceptionCenterViewProps) {
  const safeExceptions = snapshotReadyServiceFacts(state, exceptions, []);
  const canRetry =
    permissions.actions?.retry === true && actions?.custom?.retry !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Exceptions"}>
      <section
        data-view="ExceptionCenterView"
        data-enterprise-task="exception-center"
        data-layout={appearance?.variant ?? "cards"}
        className={resolveServiceSlotClassName(
          appearance,
          "root",
          resolveServiceAppearanceClassName(
            appearance,
            resolveServiceVariantClassName(appearance?.variant ?? "cards"),
          ),
        )}
      >
        {safeExceptions.map((exception) => {
          const retryTargetId = exception.retryTargetId;
          return (
            <Card
              key={exception.id}
              data-exception-id={exception.id}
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
                    {exception.title}
                  </strong>
                  <Badge
                    variant="destructive"
                    className={resolveServiceSlotClassName(
                      appearance,
                      "status",
                    )}
                  >
                    {exception.status}
                  </Badge>
                </div>
                <p
                  className={resolveServiceSlotClassName(
                    appearance,
                    "metadata",
                  )}
                >
                  {exception.reason}
                </p>
                {canRetry && retryTargetId ? (
                  <Button
                    type="button"
                    data-action="retry"
                    className={resolveServiceSlotClassName(
                      appearance,
                      "actions",
                    )}
                    onClick={() =>
                      actions?.custom?.retry?.({
                        exceptionId: exception.id,
                        retryTargetId,
                        expectedStatus: exception.status,
                      })
                    }
                  >
                    {labels.retry ?? "Retry"}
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

export const exceptionCenterViewDescriptor =
  defineEnterpriseServiceDescriptor<ExceptionCenterViewActions>({
    name: "ExceptionCenterView",
    description:
      "Service exceptions with supplied failure reasons and retry targets.",
    capabilities: ["exception-review", "failure-reason", "retry-target"],
    actions: ["retry"],
    requiredInputs: ["exceptions"],
    variants: ["cards", "compact"],
    baseComponents: ["Card", "Badge", "Button"],
    useWhen: "A failed service operation exposes an explicit retry target.",
    avoidWhen: "Retry target or current status is not supplied.",
  });
