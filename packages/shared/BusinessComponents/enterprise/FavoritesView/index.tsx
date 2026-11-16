import { Button } from "@/components/ui/button";
import { BusinessSurface } from "../../shared";
import {
  type AnalyticsGovernanceBaseProps,
  defineAnalyticsGovernanceDescriptor,
  hasCompleteAnalyticsAuthority,
  resolveAnalyticsAppearanceClassName,
} from "../shared/analyticsModels";

export interface FavoriteRecord {
  readonly id: string;
  readonly label: string;
  readonly favorite: boolean;
  readonly expectedRevision: string;
}
export interface FavoritesViewActions {
  readonly setFavorite: {
    readonly recordId: string;
    readonly favorite: boolean;
    readonly expectedFavorite: boolean;
    readonly expectedRevision: string;
  };
}
export type FavoritesViewVariant = "favorite-grid" | "starred-list";
export interface FavoritesViewProps
  extends AnalyticsGovernanceBaseProps<FavoritesViewActions, FavoritesViewVariant> {
  readonly records: readonly FavoriteRecord[];
}

export function FavoritesView({
  records, state, labels, permissions, actions, appearance,
}: FavoritesViewProps) {
  const canSet = hasCompleteAnalyticsAuthority(
    records.map(({ id }) => id),
    records.map(({ expectedRevision }) => expectedRevision),
  ) &&
    permissions.actions?.setFavorite === true &&
    actions?.custom?.setFavorite !== undefined;
  return (
    <BusinessSurface state={state} title={labels.title ?? "Favorites"}>
      <section data-view="FavoritesView" className={resolveAnalyticsAppearanceClassName(appearance)}>
        <ul className="grid gap-2 sm:grid-cols-2">
          {records.map((record) => <li key={record.id} className="flex items-center justify-between rounded-lg border p-3">
            <span><span aria-hidden>{record.favorite ? "★" : "☆"}</span> {record.label}</span>
            {canSet ? <Button variant="outline" data-action="set-favorite" onClick={() =>
              actions?.custom?.setFavorite?.({
                recordId: record.id, favorite: !record.favorite,
                expectedFavorite: record.favorite, expectedRevision: record.expectedRevision,
              })
            }>{record.favorite ? "Remove" : "Add"}</Button> : null}
          </li>)}
        </ul>
      </section>
    </BusinessSurface>
  );
}

export const favoritesViewDescriptor = defineAnalyticsGovernanceDescriptor({
  name: "FavoritesView",
  description: "Toggles favorite intent against supplied state and revision facts.",
  capabilities: ["favorites", "optimistic-state", "record-identity"],
  actions: ["setFavorite"],
  variants: ["favorite-grid", "starred-list"],
  baseComponents: ["Button"],
  useWhen: "Favorite state is supplied with an expected revision.",
  avoidWhen: "Favorite persistence is browser-local.",
});
