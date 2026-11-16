// The two record surfaces whose subject is a file: a picture catalogue and a document
// library. Both are `EntityListView` in a different layout — see the comment on that
// component for why one component owns all three — so everything below is the decision
// about *whether* the layout applies.
//
// The decision is the point. Routing a `GalleryView` to a card grid when the entity
// declares no image field produces a grid of empty frames, which is worse than the table
// it replaced; the archetype states an intent, and the contract states whether the intent
// can be met. Archetype first, contract second, fall back rather than draw nothing — the
// same rule `BoardView` follows when an entity has no lifecycle.
import { readableEntityFields, usePermissions } from '@/business';
import type { ViewContract } from '@/business/types';
import { EntityListView } from './entity-list-view';
import { isAttachmentField, isImageField } from './field-render';

export function GalleryView({ view }: { view: ViewContract }) {
  const entity = view.entities[0] ?? '';
  const fields = readableEntityFields(entity, usePermissions(entity).readableFields);
  const hasImage = fields.some(field => isImageField(field.type));
  return <EntityListView view={view} layout={hasImage ? 'gallery' : 'table'} />;
}

export function AttachmentsView({ view }: { view: ViewContract }) {
  const entity = view.entities[0] ?? '';
  const fields = readableEntityFields(entity, usePermissions(entity).readableFields);
  const hasFile = fields.some(field => isAttachmentField(field.type));
  // No image fallback here. A file library whose entity declares neither a file nor a
  // locator is a list of records with names, and a list of records with names is a table.
  return <EntityListView view={view} layout={hasFile ? 'files' : 'table'} />;
}
