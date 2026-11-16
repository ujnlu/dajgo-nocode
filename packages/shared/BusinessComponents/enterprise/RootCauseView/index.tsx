import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { BusinessValue } from "../../contracts";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseServiceDescriptor,
  displayServiceValue,
  type EnterpriseServiceBaseProps,
  resolveServiceAppearanceClassName,
  resolveServiceSlotClassName,
  resolveServiceVariantClassName,
  snapshotServiceFact,
} from "../shared/serviceModels";

export interface RootCauseEvidence {
  readonly id: string;
  readonly label: string;
  readonly value: BusinessValue;
}
export interface RootCauseCandidate {
  readonly id: string;
  readonly title: string;
  readonly status: string;
  readonly evidence: readonly RootCauseEvidence[];
}
export interface RootCauseViewActions {
  readonly confirmCause: {
    readonly causeId: string;
    readonly expectedStatus: string;
    readonly evidenceIds: readonly string[];
  };
}
export type RootCauseViewVariant = "evidence" | "compact";
export interface RootCauseViewProps
  extends EnterpriseServiceBaseProps<
    RootCauseViewActions,
    RootCauseViewVariant
  > {
  readonly causes: readonly RootCauseCandidate[];
}

function displayEvidence(value: BusinessValue): string {
  return displayServiceValue(value) ?? "Unavailable";
}

export function RootCauseView({
  causes,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: RootCauseViewProps) {
  const safeCauses =
    state.status === "ready" ? (snapshotServiceFact(causes) ?? []) : [];
  const canConfirm =
    permissions.actions?.confirmCause === true &&
    actions?.custom?.confirmCause !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Root cause"}>
      <section
        data-view="RootCauseView"
        data-enterprise-task="root-cause-evidence"
        data-layout={appearance?.variant ?? "evidence"}
        className={resolveServiceSlotClassName(
          appearance,
          "root",
          resolveServiceAppearanceClassName(
            appearance,
            resolveServiceVariantClassName(appearance?.variant ?? "evidence"),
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
          {safeCauses.map((cause) => (
            <li
              key={cause.id}
              data-cause-id={cause.id}
              className={resolveServiceSlotClassName(appearance, "item")}
            >
              <Card>
                <CardContent className="grid gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <strong
                      className={resolveServiceSlotClassName(
                        appearance,
                        "heading",
                      )}
                    >
                      {cause.title}
                    </strong>
                    <Badge
                      variant="outline"
                      className={resolveServiceSlotClassName(
                        appearance,
                        "status",
                      )}
                    >
                      {cause.status}
                    </Badge>
                  </div>
                  <dl
                    className={resolveServiceSlotClassName(
                      appearance,
                      "metadata",
                      "grid gap-2",
                    )}
                  >
                    {cause.evidence.map((evidence) => (
                      <div key={evidence.id} data-evidence-id={evidence.id}>
                        <dt>{evidence.label}</dt>
                        <dd>{displayEvidence(evidence.value)}</dd>
                      </div>
                    ))}
                  </dl>
                  {canConfirm && cause.evidence.length > 0 ? (
                    <Button
                      type="button"
                      data-action="confirm-cause"
                      className={resolveServiceSlotClassName(
                        appearance,
                        "actions",
                      )}
                      onClick={() =>
                        actions?.custom?.confirmCause?.({
                          causeId: cause.id,
                          expectedStatus: cause.status,
                          evidenceIds: cause.evidence.map(({ id }) => id),
                        })
                      }
                    >
                      {labels.confirm ?? "Confirm cause"}
                    </Button>
                  ) : null}
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      </section>
    </BusinessSurface>
  );
}

export const rootCauseViewDescriptor =
  defineEnterpriseServiceDescriptor<RootCauseViewActions>({
  name: "RootCauseView",
  description: "Root-cause candidates linked to explicit supplied evidence.",
  capabilities: ["cause-candidates", "evidence-list", "cause-confirmation"],
  actions: ["confirmCause"],
  requiredInputs: ["causes"],
  variants: ["evidence", "compact"],
  baseComponents: ["Card", "Badge", "Button"],
  useWhen: "Supplied cause candidates and evidence need confirmation.",
  avoidWhen: "The view would infer a cause or fabricate evidence.",
  });
