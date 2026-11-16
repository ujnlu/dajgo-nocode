import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseWorkspaceDescriptor,
  type EnterpriseWorkspaceBaseProps,
  isNonEmptyWorkspaceString,
  resolveWorkspaceAppearanceClassName,
  resolveWorkspaceSlotClassName,
  snapshotReadyWorkspaceFacts,
} from "../shared/workspaceModels";

export interface WorkspaceMention {
  readonly id: string;
  readonly authorLabel: string;
  readonly excerpt: string;
  readonly sourceId: string;
}
export interface MentionsViewActions {
  readonly openMention: { readonly mentionId: string; readonly sourceId: string };
}
export type MentionsViewVariant = "inbox" | "compact";
export interface MentionsViewProps
  extends EnterpriseWorkspaceBaseProps<
    MentionsViewActions,
    MentionsViewVariant
  > {
  readonly mentions: readonly WorkspaceMention[];
}
export function MentionsView({
  mentions,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: MentionsViewProps) {
  const safeMentions = snapshotReadyWorkspaceFacts(state, mentions, []);
  return (
    <BusinessSurface state={state} title={labels.title ?? "Mentions"}>
      <ul
        data-view="MentionsView"
        className={resolveWorkspaceAppearanceClassName(
          appearance,
          appearance?.variant === "compact"
            ? "grid divide-y text-sm"
            : "grid gap-3",
        )}
      >
        {safeMentions.map((mention) => (
          <li
            key={mention.id}
            data-mention-id={mention.id}
            data-item
            className={resolveWorkspaceSlotClassName(appearance, "item", "")}
          >
            <strong>{mention.authorLabel}</strong>
            <blockquote>{mention.excerpt}</blockquote>
            {isNonEmptyWorkspaceString(mention.sourceId) &&
            permissions.actions?.openMention &&
            actions?.custom?.openMention ? (
              <Button
                type="button"
                className={resolveWorkspaceSlotClassName(
                  appearance,
                  "actions",
                  "",
                )}
                onClick={() =>
                  actions.custom?.openMention?.({
                    mentionId: mention.id,
                    sourceId: mention.sourceId,
                  })
                }
              >
                {labels.open ?? "Open mention"}
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </BusinessSurface>
  );
}
export type MentionsViewAppearance = MentionsViewProps["appearance"];
export const mentionsViewDescriptor =
  defineEnterpriseWorkspaceDescriptor<MentionsViewActions>({
    name: "MentionsView",
    description: "Supplied mention excerpts linked to exact sources.",
    capabilities: ["mention-inbox"],
    actions: ["openMention"],
    requiredInputs: ["mentions"],
    variants: ["inbox", "compact"],
    baseComponents: ["Button"],
    useWhen: "Mentions and their source identifiers are supplied.",
    avoidWhen: "Source links would need discovery.",
  });
