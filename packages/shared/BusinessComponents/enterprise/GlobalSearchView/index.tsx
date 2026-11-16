import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BusinessSurface } from "../../shared";
import {
  defineEnterpriseWorkspaceDescriptor,
  type EnterpriseWorkspaceBaseProps,
  isNonEmptyWorkspaceString,
  resolveWorkspaceAppearanceClassName,
  resolveWorkspaceSlotClassName,
  snapshotReadyWorkspaceFacts,
} from "../shared/workspaceModels";

export interface GlobalSearchResult {
  readonly id: string;
  readonly label: string;
  readonly kind: string;
}
export interface GlobalSearchViewActions {
  readonly selectResult: { readonly resultId: string; readonly query: string };
}
export type GlobalSearchViewVariant = "inline" | "panel";
export interface GlobalSearchViewProps
  extends EnterpriseWorkspaceBaseProps<
    GlobalSearchViewActions,
    GlobalSearchViewVariant
  > {
  readonly query: string;
  readonly results: readonly GlobalSearchResult[];
  readonly onQueryChange?: (query: string) => void;
}
export function GlobalSearchView({
  query,
  results,
  onQueryChange,
  state,
  labels,
  permissions,
  actions,
  appearance,
}: GlobalSearchViewProps) {
  const safeResults = snapshotReadyWorkspaceFacts(state, results, []);
  return (
    <BusinessSurface state={state} title={labels.title ?? "Global search"}>
      <section
        data-view="GlobalSearchView"
        role="search"
        className={resolveWorkspaceAppearanceClassName(
          appearance,
          appearance?.variant === "panel" ? "grid grid-cols-[1fr_2fr]" : "grid",
        )}
      >
        <Input
          value={query}
          aria-label={labels.query ?? "Search query"}
          className={resolveWorkspaceSlotClassName(appearance, "input", "")}
          onChange={(event) => onQueryChange?.(event.currentTarget.value)}
        />
        <ul
          aria-live="polite"
          className={resolveWorkspaceSlotClassName(appearance, "content", "")}
        >
          {safeResults.map((result) => (
            <li
              key={result.id}
              data-result-id={result.id}
              data-item
              className={resolveWorkspaceSlotClassName(appearance, "item", "")}
            >
              <span>{result.label}</span>
              <small>{result.kind}</small>
              {isNonEmptyWorkspaceString(query) &&
              permissions.actions?.selectResult &&
              actions?.custom?.selectResult ? (
                <Button
                  type="button"
                  data-action="select-result"
                  className={resolveWorkspaceSlotClassName(
                    appearance,
                    "actions",
                    "",
                  )}
                  onClick={() =>
                    actions.custom?.selectResult?.({
                      resultId: result.id,
                      query,
                    })
                  }
                >
                  {labels.select ?? "Select"}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      </section>
    </BusinessSurface>
  );
}
export type GlobalSearchViewAppearance = GlobalSearchViewProps["appearance"];
export const globalSearchViewDescriptor =
  defineEnterpriseWorkspaceDescriptor<GlobalSearchViewActions>({
    name: "GlobalSearchView",
    description: "Controlled global query with supplied search results.",
    capabilities: ["global-search"],
    actions: ["selectResult"],
    requiredInputs: ["query", "results", "onQueryChange"],
    variants: ["inline", "panel"],
    baseComponents: ["Input", "Button"],
    useWhen: "A host supplies ranked cross-workspace results.",
    avoidWhen: "The component would need to execute a search itself.",
  });
