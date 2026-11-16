import type { BatchBAppearance, BatchBContentProps } from "../shared/batchB";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
} from "@/components/ui/table";
import {
  BatchBCard,
  BatchBFrame,
  batchBTitle,
  batchBValue,
  defineBatchBDescriptor,
} from "../shared/batchB";

const recipe = {
  name: "PivotTable",
  role: "pivot-summary",
  itemRole: "aggregate-cell",
  capability: "grouped-aggregation",
  useWhen: "Records need grouped cross-tab aggregation.",
  avoidWhen: "Individual record editing is the job.",
  variants: ["default", "compact", "focused"],
  emptyLabel: "Pivot table",
} as const;

export type PivotTableAppearance = BatchBAppearance;
export interface PivotTableProps extends BatchBContentProps {
  readonly appearance?: PivotTableAppearance;
}

export function PivotTable({
  records = [],
  fields,
  state,
  labels,
  appearance,
  summary,
}: PivotTableProps) {
  const items = records.map((record) => {
    const value = batchBValue(record, fields);
    return (
      <BatchBCard
        key={record.id}
        record={record}
        fields={fields}
        itemRole={recipe.itemRole}
        appearance={appearance}
      >
        <Table data-content="pivot-cell">
          <TableBody>
            <TableRow>
              <TableHead>{batchBTitle(record, fields)}</TableHead>
              <TableCell>{String(value)}</TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </BatchBCard>
    );
  });
  return (
    <BatchBFrame
      recipe={recipe}
      state={state}
      labels={labels}
      appearance={appearance}
      summary={summary}
      items={items}
    />
  );
}

export const pivotTableDescriptor =
  defineBatchBDescriptor(recipe, [], ["Card", "Button", "Badge", "Table"]);
