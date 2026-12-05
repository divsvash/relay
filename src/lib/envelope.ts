export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  total_pages: number;
}

export function success<T>(data: T, meta?: PaginationMeta) {
  return meta ? { success: true, data, meta } : { success: true, data };
}

export function paginate<T>(
  items: T[],
  page: number,
  limit: number,
  total: number,
): { data: T[]; meta: PaginationMeta } {
  return {
    data: items,
    meta: { page, limit, total, total_pages: total === 0 ? 0 : Math.ceil(total / limit) },
  };
}

export function clampPage(page: number | undefined): number {
  return page && page > 0 ? Math.floor(page) : 1;
}

export function clampLimit(limit: number | undefined): number {
  if (!limit || limit <= 0) return 20;
  return Math.min(Math.floor(limit), 100);
}
