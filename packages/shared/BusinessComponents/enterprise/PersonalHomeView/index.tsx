import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseWorkspaceDescriptor,
  type EnterpriseWorkspaceBaseProps,
  resolveWorkspaceAppearanceClassName,
  resolveWorkspaceSlotClassName,
  snapshotReadyWorkspaceFacts,
} from "../shared/workspaceModels";

export interface PersonalHomeCard {
  readonly id: string;
  readonly title: string;
  readonly summary: string;
}
export interface PersonalHomeViewActions {
  readonly openCard: { readonly cardId: string };
}
export type PersonalHomeViewVariant = "dashboard" | "feed";
export interface PersonalHomeViewProps
  extends EnterpriseWorkspaceBaseProps<
    PersonalHomeViewActions,
    PersonalHomeViewVariant
  > {
  readonly cards: readonly PersonalHomeCard[];
}
export function PersonalHomeView({
  cards,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: PersonalHomeViewProps) {
  const safeCards = snapshotReadyWorkspaceFacts(state, cards, []);
  return (
    <BusinessSurface state={state} title={labels.title ?? "Home"}>
      <main
        data-view="PersonalHomeView"
        className={resolveWorkspaceAppearanceClassName(
          appearance,
          appearance?.variant === "feed"
            ? "flex flex-col"
            : "grid md:grid-cols-2",
        )}
      >
        {safeCards.map((card) => (
          <article
            key={card.id}
            data-card-id={card.id}
            data-item
            className={resolveWorkspaceSlotClassName(appearance, "item", "")}
          >
            <h3>{card.title}</h3>
            <p>{card.summary}</p>
            {permissions.actions?.openCard && actions?.custom?.openCard ? (
              <Button
                type="button"
                className={resolveWorkspaceSlotClassName(
                  appearance,
                  "actions",
                  "",
                )}
                onClick={() =>
                  actions.custom?.openCard?.({ cardId: card.id })
                }
              >
                {labels.open ?? "Open"}
              </Button>
            ) : null}
          </article>
        ))}
      </main>
    </BusinessSurface>
  );
}
export type PersonalHomeViewAppearance = PersonalHomeViewProps["appearance"];
export const personalHomeViewDescriptor =
  defineEnterpriseWorkspaceDescriptor<PersonalHomeViewActions>({
    name: "PersonalHomeView",
    description: "Personalized home cards supplied by the host.",
    capabilities: ["personal-workspace-home"],
    actions: ["openCard"],
    requiredInputs: ["cards"],
    variants: ["dashboard", "feed"],
    baseComponents: ["Button"],
    useWhen: "A host supplies personal work summaries.",
    avoidWhen: "Personal data would need to be inferred.",
  });
