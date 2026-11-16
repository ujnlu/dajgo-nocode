import { Button } from "@/components/ui/button";
import type { BusinessPermissions, BusinessValue } from "../../contracts";
import type { BatchBActions, BatchBAppearance, BatchBContentProps } from "../shared/batchB";
import {
  BatchBCard,
  BatchBFrame,
  batchBTitle,
  batchBValue,
  defineBatchBDescriptor,
} from "../shared/batchB";
import { coreRecords } from "../shared";
import { RecordVisual } from "../shared/RecordVisual";

const recipe = {
  name: "GalleryView",
  role: "visual-collection",
  itemRole: "gallery-item",
  capability: "media-browsing",
  useWhen: "People scan a visual collection before opening an item.",
  avoidWhen: "Text comparison is the primary task.",
  variants: ["default", "compact", "focused"],
  emptyLabel: "Gallery",
} as const;

export type GalleryViewAppearance = BatchBAppearance;
export interface GallerySelectionPayload {
  readonly entryId: string;
  readonly value: BusinessValue;
}
export interface GalleryViewActions {
  readonly selectEntry: GallerySelectionPayload;
}
export interface GalleryViewProps extends BatchBContentProps {
  readonly appearance?: GalleryViewAppearance;
  readonly fallbackImage?: string;
  readonly permissions?: BusinessPermissions<GalleryViewActions>;
  readonly actions?: BatchBActions<GalleryViewActions>;
}

export function GalleryView({
  records: suppliedRecords = [],
  fields,
  state,
  labels,
  appearance,
  summary,
  fallbackImage,
  permissions,
  actions,
}: GalleryViewProps) {
  const records = coreRecords(suppliedRecords);
  const items = records.map((record) => {
    const value = batchBValue(record, fields);
    const suppliedImage = fields?.image ? record.values[fields.image] : undefined;
    const image = typeof suppliedImage === "string" && /^(?:data:image\/|https?:\/\/|\/)/u.test(suppliedImage)
      ? suppliedImage
      : fallbackImage;
    return (
      <BatchBCard
        key={record.id}
        record={record}
        fields={fields}
        itemRole={recipe.itemRole}
        appearance={appearance}
        actions={permissions?.actions?.selectEntry && actions?.custom?.selectEntry ? (
          <Button
            type="button"
            variant="outline"
            data-action="select-entry"
            onClick={() => actions.custom?.selectEntry?.({ entryId: record.id, value })}
          >
            {labels.action ?? "Open"}
          </Button>
        ) : null}
      >
        <figure data-content="gallery-media">
          <RecordVisual
            image={image}
            recordId={record.id}
            alt={batchBTitle(record, fields)}
            className="aspect-video w-full rounded-lg object-cover"
          />
          <figcaption>{String(value)}</figcaption>
        </figure>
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

export const galleryViewDescriptor =
  defineBatchBDescriptor(recipe, ["selectEntry"]);
