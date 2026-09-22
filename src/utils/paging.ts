/** Pax8 list endpoints cap page size at 200. Default 10 on the API is too small for MSP lookups. */
export const MAX_PAGE_SIZE = 200;
export const DEFAULT_PAGE_SIZE = 50;

export function clampPage(page: number | undefined): number {
  if (page === undefined || !Number.isFinite(page)) return 0;
  return Math.max(0, Math.floor(page));
}

export function clampSize(size: number | undefined): number {
  if (size === undefined || !Number.isFinite(size)) return DEFAULT_PAGE_SIZE;
  return Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(size)));
}

export function pageParams(
  page: number | undefined,
  size: number | undefined
): Record<string, string> {
  return {
    page: String(clampPage(page)),
    size: String(clampSize(size)),
  };
}

export function assignParam(
  params: Record<string, string>,
  key: string,
  value: string | number | boolean | undefined
): void {
  if (value === undefined || value === "") return;
  params[key] = String(value);
}
