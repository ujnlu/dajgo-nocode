export function paginateRecords<T>(
  rows: readonly T[],
  requestedPage: number,
  size?: number,
) {
  const pageSize =
    size && Number.isFinite(size) && size > 0
      ? Math.floor(size) || 1
      : Math.max(1, rows.length);
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const page = Math.min(pages - 1, Math.max(0, Math.floor(requestedPage) || 0));
  return {
    rows: rows.slice(page * pageSize, (page + 1) * pageSize),
    page,
    pages,
    total: rows.length,
  };
}
