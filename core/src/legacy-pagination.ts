// Temporary: core before 0.9.0 returned pagination fields without `_pagination`.
// Delete this file with `ClientOptions.legacyPagination` once no caller needs it.
import type { PaginationSelect } from "./shared-types.js";

type Fields = Record<string, unknown>;
type SelectOptions = { select?: unknown };

const ALL_FIELDS: Required<PaginationSelect> = {
  total: true,
  current_page: true,
  per_page: true,
  last_page: true,
  has_more_pages: true,
};

const isObject = (value: unknown): value is Fields => typeof value === "object" && value !== null;

function expandSelect(select: unknown, paginated: boolean): unknown {
  // An empty select stays empty, so the query builder still rejects it.
  if (!isObject(select) || Object.keys(select).length === 0) return select;

  const expanded: Fields = {};
  for (const [key, value] of Object.entries(select)) {
    expanded[key] =
      key !== "_pagination" && isObject(value)
        ? { ...value, select: expandSelect(value["select"], value["pagination"] !== undefined) }
        : value;
  }
  return paginated ? { _pagination: ALL_FIELDS, ...expanded } : expanded;
}

export function legacyListOptions<O>(options: O): O {
  return { ...options, select: expandSelect((options as SelectOptions | undefined)?.select, true) };
}

export function legacyRowOptions<O>(options: O): O {
  return { ...options, select: expandSelect((options as SelectOptions | undefined)?.select, false) };
}

export function legacyEventListOptions<O>(options: O): O {
  return { _pagination: ALL_FIELDS, ...options };
}
