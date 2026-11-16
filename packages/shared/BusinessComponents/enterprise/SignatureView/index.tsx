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

export interface ServiceSignatureRequest {
  readonly id: string;
  readonly title: string;
  readonly status: string;
  readonly signerId: string;
  readonly signerLabel: string;
  readonly purpose: string;
}
export interface SignatureViewActions {
  readonly requestSignature: {
    readonly requestId: string;
    readonly signerId: string;
    readonly purpose: string;
    readonly expectedStatus: string;
  };
}
export type SignatureViewVariant = "cards" | "compact";
export interface SignatureViewProps
  extends EnterpriseServiceBaseProps<
    SignatureViewActions,
    SignatureViewVariant
  > {
  readonly requests: readonly ServiceSignatureRequest[];
}

export function SignatureView({
  requests,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: SignatureViewProps) {
  const safeRequests = snapshotReadyServiceFacts(state, requests, []);
  const canRequest =
    permissions.actions?.requestSignature === true &&
    actions?.custom?.requestSignature !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Signatures"}>
      <section
        data-view="SignatureView"
        data-enterprise-task="signature-request"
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
        {safeRequests.map((request) => (
          <Card
            key={request.id}
            data-signature-request-id={request.id}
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
                  {request.title}
                </strong>
                <Badge
                  variant="outline"
                  className={resolveServiceSlotClassName(
                    appearance,
                    "status",
                  )}
                >
                  {request.status}
                </Badge>
              </div>
              <dl
                className={resolveServiceSlotClassName(
                  appearance,
                  "metadata",
                  "grid gap-2",
                )}
              >
                <div>
                  <dt>{labels.signer ?? "Signer"}</dt>
                  <dd>{request.signerLabel}</dd>
                </div>
                <div>
                  <dt>{labels.purpose ?? "Purpose"}</dt>
                  <dd>{request.purpose}</dd>
                </div>
              </dl>
              {canRequest ? (
                <Button
                  type="button"
                  data-action="request-signature"
                  className={resolveServiceSlotClassName(
                    appearance,
                    "actions",
                  )}
                  onClick={() =>
                    actions?.custom?.requestSignature?.({
                      requestId: request.id,
                      signerId: request.signerId,
                      purpose: request.purpose,
                      expectedStatus: request.status,
                    })
                  }
                >
                  {labels.request ?? "Request signature"}
                </Button>
              ) : null}
            </CardContent>
          </Card>
        ))}
      </section>
    </BusinessSurface>
  );
}

export const signatureViewDescriptor =
  defineEnterpriseServiceDescriptor<SignatureViewActions>({
  name: "SignatureView",
  description:
    "Signature request facts that emit host intent without capturing a signature.",
  capabilities: ["signature-request", "signer-purpose", "host-intent"],
  actions: ["requestSignature"],
  requiredInputs: ["requests"],
  variants: ["cards", "compact"],
  baseComponents: ["Card", "Badge", "Button"],
  useWhen: "A known signer should receive a host-managed signature request.",
  avoidWhen:
    "The UI is expected to sign, verify identity, or store signature evidence.",
  });
