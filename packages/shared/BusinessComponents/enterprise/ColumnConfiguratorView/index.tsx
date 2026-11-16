import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { BusinessSurface } from "../../shared";
import { type AnalyticsGovernanceBaseProps, cloneJsonSnapshot, defineAnalyticsGovernanceDescriptor, hasCompleteAnalyticsAuthority, resolveAnalyticsAppearanceClassName } from "../shared/analyticsModels";

export interface ConfigurableColumn { readonly id: string; readonly label: string }
export interface ColumnConfiguration {
  readonly id: string; readonly availableColumns: readonly ConfigurableColumn[];
  readonly visibleColumnIds: readonly string[]; readonly expectedRevision: string;
}
export interface ColumnConfiguratorViewActions {
  readonly saveColumns: {
    readonly configurationId: string; readonly visibleColumnIds: readonly string[];
    readonly availableColumnIds: readonly string[]; readonly expectedRevision: string;
  };
}
export type ColumnConfiguratorViewVariant = "visibility-list" | "column-panel";
export interface ColumnConfiguratorViewProps extends AnalyticsGovernanceBaseProps<ColumnConfiguratorViewActions, ColumnConfiguratorViewVariant> {
  readonly configurations: readonly ColumnConfiguration[];
}

function ColumnConfigurationEditor({ config, canSave, onSave }: {
  readonly config: ColumnConfiguration;
  readonly canSave: boolean;
  readonly onSave: (visibleColumnIds: readonly string[]) => void;
}) {
  const [visibleColumnIds, setVisibleColumnIds] = useState<readonly string[]>(config.visibleColumnIds);
  useEffect(() => setVisibleColumnIds(config.visibleColumnIds), [config.visibleColumnIds]);
  return <fieldset className="grid gap-3 rounded-lg border p-4">
    <legend>Visible columns</legend>
    {config.availableColumns.map((column) => {
      const inputId = `${config.id}-${column.id}`;
      return <div key={column.id} className="flex items-center gap-2">
        <Checkbox
          id={inputId}
          data-column-id={column.id}
          checked={visibleColumnIds.includes(column.id)}
          onCheckedChange={(checked) => setVisibleColumnIds((current) => checked === true
            ? [...new Set([...current, column.id])]
            : current.filter((id) => id !== column.id))}
        />
        <Label htmlFor={inputId}>{column.label}</Label>
      </div>;
    })}
    {canSave ? <Button data-action="save-columns" onClick={() => onSave(visibleColumnIds)}>Save columns</Button> : null}
  </fieldset>;
}

export function ColumnConfiguratorView({ configurations, state, labels, permissions, actions, appearance }: ColumnConfiguratorViewProps) {
  const safeConfigurations = cloneJsonSnapshot(configurations);
  return <BusinessSurface state={state} title={labels.title ?? "Column configurator"}>
    <section data-view="ColumnConfiguratorView" className={resolveAnalyticsAppearanceClassName(appearance)}>
      {safeConfigurations.map((config) => {
        const canSave = hasCompleteAnalyticsAuthority(
          [config.id], [config.expectedRevision], [config.availableColumns], [config.visibleColumnIds],
        ) && config.visibleColumnIds.every((id) =>
          config.availableColumns.some((column) => column.id === id)) &&
          permissions.actions?.saveColumns === true && actions?.custom?.saveColumns !== undefined;
        return <ColumnConfigurationEditor
          key={config.id}
          config={config}
          canSave={canSave}
          onSave={(visibleColumnIds) => actions?.custom?.saveColumns?.({
            configurationId: config.id,
            visibleColumnIds: [...visibleColumnIds],
            availableColumnIds: config.availableColumns.map(({ id }) => id),
            expectedRevision: config.expectedRevision,
          })}
        />;
      })}
    </section>
  </BusinessSurface>;
}
export const columnConfiguratorViewDescriptor = defineAnalyticsGovernanceDescriptor({
  name: "ColumnConfiguratorView", description: "Reviews visible columns against the complete supplied column set.",
  capabilities: ["column-configuration", "visibility", "expected-revision"], actions: ["saveColumns"],
  variants: ["visibility-list", "column-panel"], baseComponents: ["Button", "Checkbox", "Label"],
  useWhen: "A host owns available and visible column identities.", avoidWhen: "Columns are discovered from rendered cells.",
});
