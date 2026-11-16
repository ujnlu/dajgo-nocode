import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { BusinessPermissions, BusinessValue } from "../../contracts";
import type {
  BatchBActions,
  BatchBAppearance,
  BatchBContentProps,
} from "../shared/batchB";
import {
  BatchBCard,
  BatchBFrame,
  batchBValue,
  defineBatchBDescriptor,
} from "../shared/batchB";

const recipe = {
  name: "BookingView",
  role: "appointment-booking",
  itemRole: "bookable-slot",
  capability: "slot-selection",
  useWhen: "A person chooses one available appointment slot.",
  avoidWhen: "Multiple resources must be scheduled together.",
  variants: ["default", "compact", "focused"],
  emptyLabel: "Booking",
} as const;
export type BookingViewAppearance = BatchBAppearance;
export interface BookingViewActions {
  readonly selectSlot: {
    readonly slotId: string;
    readonly slotValue: BusinessValue;
  };
  readonly submitBooking: { readonly slotId: string };
}
export interface BookingViewProps extends BatchBContentProps {
  readonly appearance?: BookingViewAppearance;
  readonly permissions: BusinessPermissions<BookingViewActions>;
  readonly actions?: BatchBActions<BookingViewActions>;
  readonly selectedSlotId?: string;
}
export function BookingView({
  records = [],
  fields,
  state,
  labels,
  appearance,
  summary,
  permissions,
  actions,
  selectedSlotId,
}: BookingViewProps) {
  const [localSelection, setLocalSelection] = useState<string>();
  const selected = selectedSlotId ?? localSelection;
  const items = records.map((record) => {
    const value = batchBValue(record, fields);
    const isSelected = selected === record.id;
    return (
      <BatchBCard
        key={record.id}
        record={record}
        fields={fields}
        itemRole={recipe.itemRole}
        appearance={appearance}
        actions={
          <>
            {permissions.actions?.selectSlot &&
            actions?.custom?.selectSlot ? (
              <Button
                type="button"
                variant={isSelected ? "default" : "outline"}
                data-action="select-slot"
                onClick={() => {
                  setLocalSelection(record.id);
                  actions.custom?.selectSlot?.({
                    slotId: record.id,
                    slotValue: value,
                  });
                }}
              >
                {labels.select ?? "Select"}
              </Button>
            ) : null}
            {isSelected &&
            permissions.actions?.submitBooking &&
            actions?.custom?.submitBooking ? (
              <Button
                type="button"
                data-action="submit-booking"
                onClick={() =>
                  actions.custom?.submitBooking?.({ slotId: record.id })
                }
              >
                {labels.submit ?? "Confirm booking"}
              </Button>
            ) : null}
          </>
        }
      >
        <time data-content="bookable-slot">{String(value)}</time>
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
export const bookingViewDescriptor = defineBatchBDescriptor(recipe, [
  "selectSlot",
  "submitBooking",
]);
