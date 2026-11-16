/** Locale-specific content comes from declared, readable fields only. */
export function inboxCopy(
  record: Record<string, unknown>,
  fields: Readonly<Record<string, string>>,
  locale: string,
  readable: readonly string[],
): string {
  const language = locale.toLowerCase().split("-")[0];
  const selected =
    Object.entries(fields).find(
      ([key]) => key.toLowerCase() === locale.toLowerCase(),
    )?.[1] ??
    Object.entries(fields).find(
      ([key]) => key.toLowerCase().split("-")[0] === language,
    )?.[1];
  for (const field of [...new Set([selected, ...Object.values(fields)])]) {
    if (!field || !readable.includes(field)) continue;
    const value = record[field];
    if (typeof value === "string" && value.trim()) return value;
  }
  return "";
}

export function inboxTarget(
  record: Record<string, unknown>,
  field: string,
  view?: { path: string; archetype: string | null },
): string | null {
  const value = record[field];
  if (
    !view ||
    !view.path.startsWith("/") ||
    view.path.startsWith("//") ||
    view.path.includes("\\") ||
    !["Detail", "EntityDetail", "DetailView", "EntityDetailView"].includes(
      view.archetype ?? "",
    )
  )
    return null;
  return typeof value === "string" && value
    ? `${view.path.replace(/\/$/u, "")}/${encodeURIComponent(value)}`
    : null;
}

export function inboxRows<T extends Record<string, unknown>>(
  rows: readonly T[],
  readField: string,
  dateField: string,
  unreadOnly: boolean,
): T[] {
  const timestamp = (value: unknown) => {
    const at = new Date(
      typeof value === "number" ? value : String(value ?? ""),
    ).getTime();
    return Number.isFinite(at) ? at : 0;
  };
  return rows
    .filter((row) => !unreadOnly || row[readField] !== true)
    .sort((a, b) => timestamp(b[dateField]) - timestamp(a[dateField]));
}
