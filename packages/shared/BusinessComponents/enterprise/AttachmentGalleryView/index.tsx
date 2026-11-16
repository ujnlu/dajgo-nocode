import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseSalesDescriptor,
  type EnterpriseSalesBaseProps,
  hasValidSalesFacts,
  resolveSalesAppearanceClassName,
  resolveSalesSlotClassName,
} from "../shared/salesModels";

export interface SalesAttachment {
  readonly id: string;
  readonly name: string;
  readonly mediaType: string;
  readonly sizeLabel?: string;
  readonly previewUrl?: string;
  readonly previewAlt?: string;
}
export interface AttachmentGalleryViewActions {
  readonly requestAttachment: {
    readonly attachmentId: string;
    readonly intent: "open" | "download";
  };
}
export type AttachmentGalleryViewVariant = "grid" | "list";
export interface AttachmentGalleryViewProps
  extends EnterpriseSalesBaseProps<
    AttachmentGalleryViewActions,
    AttachmentGalleryViewVariant
  > {
  readonly attachments: readonly SalesAttachment[];
}

export function AttachmentGalleryView({
  attachments,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: AttachmentGalleryViewProps) {
  const canRequest =
    permissions.actions?.requestAttachment === true &&
    actions?.custom?.requestAttachment !== undefined;
  const variant = appearance?.variant ?? "grid";
  return (
    <BusinessSurface state={state} title={labels.title ?? "Attachments"}>
      <section
        data-view="AttachmentGalleryView"
        data-enterprise-task="attachment-gallery"
        data-layout={variant}
        className={resolveSalesAppearanceClassName(appearance)}
      >
        <div
          data-attachment-layout={variant}
          className={resolveSalesSlotClassName(
            appearance,
            "content",
            variant === "list"
              ? "flex flex-col gap-3"
              : "grid gap-4 sm:grid-cols-2 lg:grid-cols-3",
          )}
        >
          {attachments.map((attachment) => (
            <Card
              key={attachment.id}
              data-attachment-id={attachment.id}
              className={resolveSalesSlotClassName(appearance, "item")}
            >
              <CardContent className="flex flex-col gap-3">
                {attachment.previewUrl ? (
                  <img
                    src={attachment.previewUrl}
                    alt={attachment.previewAlt ?? attachment.name}
                    className="aspect-video w-full rounded-md object-cover"
                  />
                ) : (
                  <div
                    aria-hidden="true"
                    className="aspect-video rounded-md border bg-muted"
                  />
                )}
                <strong
                  className={resolveSalesSlotClassName(appearance, "heading")}
                >
                  {attachment.name}
                </strong>
                <div className="flex flex-wrap gap-2">
                  <Badge
                    variant="outline"
                    className={resolveSalesSlotClassName(
                      appearance,
                      "status",
                      resolveSalesSlotClassName(appearance, "metadata"),
                    )}
                  >
                    {attachment.mediaType}
                  </Badge>
                  {attachment.sizeLabel ? (
                    <span
                      className={resolveSalesSlotClassName(
                        appearance,
                        "metadata",
                      )}
                    >
                      {attachment.sizeLabel}
                    </span>
                  ) : null}
                </div>
                {canRequest &&
                hasValidSalesFacts(
                  attachment.id,
                  attachment.name,
                  attachment.mediaType,
                )
                  ? (["open", "download"] as const).map((intent) => (
                      <Button
                        key={intent}
                        type="button"
                        size="sm"
                        variant="outline"
                        data-action="request-attachment"
                        data-intent={intent}
                        className={resolveSalesSlotClassName(
                          appearance,
                          "actions",
                        )}
                        onClick={() =>
                          actions?.custom?.requestAttachment?.({
                            attachmentId: attachment.id,
                            intent,
                          })
                        }
                      >
                        {intent === "open"
                          ? labels.open ?? "Open attachment"
                          : labels.download ?? "Download attachment"}
                      </Button>
                    ))
                  : null}
              </CardContent>
            </Card>
          ))}
        </div>
      </section>
    </BusinessSurface>
  );
}

export const attachmentGalleryViewDescriptor =
  defineEnterpriseSalesDescriptor({
    name: "AttachmentGalleryView",
    description: "Supplied attachment metadata with host-owned access intent.",
    capabilities: ["attachment-gallery", "media-metadata", "attachment-intent"],
    actions: ["requestAttachment"],
    requiredInputs: ["state", "labels", "permissions", "attachments"],
    variants: ["grid", "list"],
    baseComponents: ["Card", "Badge", "Button"],
    useWhen: "Users inspect attachments already scoped by the host.",
    avoidWhen: "The UI would construct or expand storage access.",
  });
