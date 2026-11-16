import { Button } from "@/components/ui/button";
import type { BusinessPermissions } from "../../contracts";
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
  name: "MediaPlayerView",
  role: "media-playback",
  itemRole: "media-chapter",
  capability: "playback-control",
  useWhen: "Business media and chapters need controlled playback context.",
  avoidWhen: "Static imagery is sufficient.",
  variants: ["default", "compact", "focused"],
  emptyLabel: "Media",
} as const;
export type MediaPlayerViewAppearance = BatchBAppearance;
export interface MediaPlayerViewActions {
  readonly controlPlayback: {
    readonly mediaId: string;
    readonly command: "play" | "pause" | "restart";
  };
}
export interface MediaPlayerViewProps extends BatchBContentProps {
  readonly appearance?: MediaPlayerViewAppearance;
  readonly permissions: BusinessPermissions<MediaPlayerViewActions>;
  readonly actions?: BatchBActions<MediaPlayerViewActions>;
}
export function MediaPlayerView({
  records = [],
  fields,
  state,
  labels,
  appearance,
  summary,
  permissions,
  actions,
}: MediaPlayerViewProps) {
  const items = records.map((record) => {
    const value = batchBValue(record, fields);
    return (
      <BatchBCard
        key={record.id}
        record={record}
        fields={fields}
        itemRole={recipe.itemRole}
        appearance={appearance}
        actions={
          permissions.actions?.controlPlayback &&
          actions?.custom?.controlPlayback ? (
            (["play", "pause", "restart"] as const).map((command) => (
              <Button
                key={command}
                type="button"
                variant="outline"
                data-action={`media-${command}`}
                onClick={() =>
                  actions.custom?.controlPlayback?.({
                    mediaId: record.id,
                    command,
                  })
                }
              >
                {labels[command] ?? command}
              </Button>
            ))
          ) : null
        }
      >
        <figure data-content="media-chapter">
          <div className="aspect-video bg-muted" aria-hidden="true" />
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
export const mediaPlayerViewDescriptor = defineBatchBDescriptor(recipe, [
  "controlPlayback",
]);
