// What a save is allowed to name, as a plain function of the payload and the role's
// field scope.
//
// Its own file, importing nothing, because `records.ts` reaches `@/lib/trpc` and
// `@/contract` at module load and so cannot be imported by `node --test`. The rule below
// is a pure one and the defect it answers was a *rule* defect, so it is asserted against
// the code that ships rather than against a regex over it. `useUpdateRecord` is its only
// caller; `business/index.ts` re-exports it, which is the path every call site knows.

// The server's own envelope. These four are columns, not fields: no contract declares
// them, `publicRecord` stamps them onto every row on the way out, and every edit surface
// in this renderer seeds its draft with `setEditValues(record)` — so they ride back in on
// every save. Dropped for every role, including one whose `updatableFields` is `true`,
// because writing them into the record's `data` blob shadows the columns they came from.
const RECORD_ENVELOPE = new Set(['id', 'version', 'createdAt', 'updatedAt']);

/**
 * What a save is actually allowed to name.
 *
 * The repository enforces the field scope by *name*, not by value, and refuses the whole
 * request when a name is not writable — deliberately, so a save cannot half-apply. The
 * client never held up its end: `RecordFormDialog` narrows the controls it *draws* to
 * `updatableFields`, but the draft it edits is a copy of the whole record, and that whole
 * record is what got submitted. Measured on a delivered product: 「Role customer may only
 * update … refused: status, customerName, phone, ownerId, id, version, createdAt,
 * updatedAt」 — a 403 on a form whose every visible control the role was allowed to change.
 *
 * So the narrowing has to happen on the payload, once, where every surface's save passes:
 * six call sites go through `useUpdateRecord` and each would otherwise be its own chance
 * to forget. Field scope only — an unchanged value is still submitted, because "the same
 * value" is not the same claim as "a field I may write", and diffing here would make a
 * concurrent edit look like no edit at all.
 *
 * `true` means the role may write anything the contract declares, so nothing is filtered
 * beyond the envelope: an undeclared key is the server's to refuse, not this layer's to
 * hide.
 */
export function submittableUpdate(
  data: Record<string, unknown>,
  updatableFields: true | readonly string[],
): Record<string, unknown> {
  const permitted = updatableFields === true ? null : new Set(updatableFields);
  const submitted: Record<string, unknown> = {};
  let offered = 0;
  for (const [name, value] of Object.entries(data)) {
    // `_canUpdate`, `_transitions` and the rest of the per-row authority the server
    // stamps on. The repository already ignores an underscore name; not sending it keeps
    // the request the size of the record rather than the size of the response.
    if (name.startsWith('_')) continue;
    if (RECORD_ENVELOPE.has(name)) continue;
    offered += 1;
    if (permitted && !permitted.has(name)) continue;
    submitted[name] = value;
  }
  // A form drawn entirely out of fields this role may not write is a defect on the surface
  // that drew it, and the honest answer to it is the server's by-name refusal. Narrowing it
  // to `{}` would turn that into a save that returns 200, bumps `version` and changes
  // nothing — the silent success this repository has paid for before. Nothing survived and
  // something was offered: send what was offered and let the refusal say so.
  return offered > 0 && Object.keys(submitted).length === 0 ? { ...data } : submitted;
}
