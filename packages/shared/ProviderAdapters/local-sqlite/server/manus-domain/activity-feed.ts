export type ActivityCursor = { at: number; id: string };

export function encodeActivityCursor(value: ActivityCursor): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

export function decodeActivityCursor(cursor: string | null | undefined): ActivityCursor | null {
  if (!cursor) return null;
  try {
    const value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as ActivityCursor;
    return Number.isFinite(value?.at) && typeof value?.id === 'string' && value.id
      ? { at: value.at, id: value.id } : null;
  } catch {
    return null;
  }
}
