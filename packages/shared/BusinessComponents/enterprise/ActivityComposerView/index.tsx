import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseSalesDescriptor,
  type EnterpriseSalesBaseProps,
  hasValidSalesFacts,
  isValidActivityDraft,
  resolveSalesAppearanceClassName,
  resolveSalesSlotClassName,
} from "../shared/salesModels";

export interface ActivityComposerContext {
  readonly customerId: string;
}
export interface ActivityComposerViewActions {
  readonly submitActivity: {
    readonly customerId: string;
    readonly subject: string;
    readonly body: string;
  };
}
export type ActivityComposerViewVariant = "form" | "compact";
export interface ActivityComposerViewProps
  extends EnterpriseSalesBaseProps<
    ActivityComposerViewActions,
    ActivityComposerViewVariant
  > {
  readonly context: ActivityComposerContext;
  readonly initialSubject?: string;
  readonly initialBody?: string;
}

export function ActivityComposerView({
  context,
  initialSubject = "",
  initialBody = "",
  state,
  labels,
  permissions,
  actions,
  appearance,
}: ActivityComposerViewProps) {
  const [subject, setSubject] = useState(initialSubject);
  const [body, setBody] = useState(initialBody);
  const canSubmit =
    permissions.actions?.submitActivity === true &&
    actions?.custom?.submitActivity !== undefined &&
    hasValidSalesFacts(context.customerId) &&
    isValidActivityDraft({ subject, body });
  const variant = appearance?.variant ?? "form";
  return (
    <BusinessSurface state={state} title={labels.title ?? "Compose activity"}>
      <form
        data-view="ActivityComposerView"
        data-enterprise-task="activity-compose"
        data-customer-id={context.customerId}
        data-layout={variant}
        className={resolveSalesAppearanceClassName(
          appearance,
          resolveSalesSlotClassName(
            appearance,
            "content",
            variant === "compact"
              ? "grid gap-3 sm:grid-cols-[1fr_2fr_auto] sm:items-end"
              : "flex flex-col gap-4",
          ),
        )}
        onSubmit={(event) => {
          event.preventDefault();
          if (canSubmit) {
            actions?.custom?.submitActivity?.({
              customerId: context.customerId,
              subject: subject.trim(),
              body: body.trim(),
            });
          }
        }}
      >
        <label className={resolveSalesSlotClassName(appearance, "item")}>
          <span className={resolveSalesSlotClassName(appearance, "heading")}>
            {labels.subject ?? "Subject"}
          </span>
          <Input
            name="subject"
            value={subject}
            className={resolveSalesSlotClassName(appearance, "metadata")}
            onChange={(event) => setSubject(event.currentTarget.value)}
          />
        </label>
        <label className={resolveSalesSlotClassName(appearance, "item")}>
          <span className={resolveSalesSlotClassName(appearance, "heading")}>
            {labels.body ?? "Details"}
          </span>
          <Textarea
            name="body"
            value={body}
            className={resolveSalesSlotClassName(appearance, "metadata")}
            onChange={(event) => setBody(event.currentTarget.value)}
          />
        </label>
        {permissions.actions?.submitActivity === true &&
        actions?.custom?.submitActivity !== undefined &&
        hasValidSalesFacts(context.customerId) ? (
          <Button
            type="submit"
            data-action="submit-activity"
            disabled={!canSubmit}
            className={resolveSalesSlotClassName(
              appearance,
              "actions",
              resolveSalesSlotClassName(appearance, "status"),
            )}
          >
            {labels.submit ?? "Add activity"}
          </Button>
        ) : null}
      </form>
    </BusinessSurface>
  );
}

export const activityComposerViewDescriptor =
  defineEnterpriseSalesDescriptor({
    name: "ActivityComposerView",
    description: "Controlled customer activity authoring with explicit submit.",
    capabilities: ["activity-compose", "controlled-input", "activity-submit"],
    actions: ["submitActivity"],
    requiredInputs: ["state", "labels", "permissions", "context"],
    variants: ["form", "compact"],
    baseComponents: ["Input", "Textarea", "Button"],
    useWhen: "A user authors a customer-scoped activity for host submission.",
    avoidWhen: "The view is read-only activity history.",
  });
