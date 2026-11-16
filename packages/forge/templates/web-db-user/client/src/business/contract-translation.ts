import type { AppContract, ViewContract } from "./types";

type Translation = NonNullable<AppContract["translations"]>[string];

/** Generated pages can pass a declared view directly, so translate at dispatch too. */
export function translateView<T extends ViewContract>(view: T, table?: Translation): T {
  if (!table) return view;
  return {
    ...view,
    title: table.views?.[view.id] ?? view.title,
    ...(view.metrics
      ? {
          metrics: view.metrics.map(metric => ({
            ...metric,
            label: table.metrics?.[metric.label] ?? metric.label,
            ...(metric.queryLabel
              ? { queryLabel: table.queries?.[metric.queryLabel] ?? metric.queryLabel }
              : {}),
          })),
        }
      : {}),
    ...(view.charts
      ? {
          charts: view.charts.map(chart => ({
            ...chart,
            title: table.charts?.[chart.id ?? ""] ?? chart.title,
          })),
        }
      : {}),
  };
}

/** Translate server report copy without changing its keys, formulas or money values. */
export function translateReport<T extends {
  id: string;
  label: string;
  columns: readonly { key: string; label: string }[];
  snapshots: readonly { key: string; label: string }[];
}>(report: T, table?: Translation): T {
  const copy = table?.reports?.[report.id];
  if (!copy) return report;
  return {
    ...report,
    label: copy.label ?? report.label,
    columns: report.columns.map(column => ({
      ...column,
      label: copy.columns?.[column.key] ?? column.label,
    })),
    snapshots: report.snapshots.map(snapshot => ({
      ...snapshot,
      label: copy.snapshots?.[snapshot.key] ?? snapshot.label,
    })),
  };
}

/** Translate presentation copy only; record values, routes and permission keys stay stable. */
export function translateContract<T extends AppContract>(
  source: T,
  locale: string
): T {
  if (!locale || locale === source.locale) return source;
  const table = source.translations?.[locale];
  if (!table) return source;
  return {
    ...source,
    locale,
    name: table.name ?? source.name,
    subtitle: table.subtitle ?? source.subtitle,
    entities: source.entities.map(entity => {
      const copy = table.entities?.[entity.name];
      return {
        ...entity,
        label: copy?.label ?? entity.label,
        fields: entity.fields.map(field => ({
          ...field,
          label: copy?.fields?.[field.name] ?? field.label,
          ...(copy?.optionLabels?.[field.name]
            ? {
                optionLabels: {
                  ...field.optionLabels,
                  ...copy.optionLabels[field.name],
                },
              }
            : {}),
        })),
      };
    }),
    roles: source.roles.map(role => ({
      ...role,
      label: table.roles?.[role.id] ?? role.label,
    })),
    stateMachines: source.stateMachines.map(machine => ({
      ...machine,
      fieldLabel:
        table.entities?.[machine.entity]?.fields?.[machine.field] ??
        machine.fieldLabel,
      transitions: machine.transitions.map(transition => ({
        ...transition,
        label: table.transitions?.[transition.label] ?? transition.label,
      })),
    })),
    actions: source.actions.map(action => ({
      ...action,
      label: table.actions?.[action.id] ?? action.label,
    })),
    views: source.views.map(view => translateView(view, table)),
    navigation: source.navigation.map(entry => ({
      ...entry,
      label: table.navigation?.[entry.view] ?? table.views?.[entry.view] ?? entry.label,
      ...(entry.group ? { group: table.navigationGroups?.[entry.group] ?? entry.group } : {}),
    })),
  };
}
