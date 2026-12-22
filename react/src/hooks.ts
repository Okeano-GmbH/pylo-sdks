"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePyloRealtime, usePyloTransport } from "./provider.js";
import type { LiveRealtime } from "./provider.js";
import { applyListEvent, applyPagesEvent, applyRowEvent } from "./live.js";
import type { LiveResult } from "./live.js";
import type { Transport } from "./transport.js";
import {
  useQuery,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
  hashKey,
  type QueryClient,
  type UseQueryOptions,
  type UseQueryResult,
  type UseInfiniteQueryOptions,
  type UseInfiniteQueryResult,
  type UseMutationResult,
  type UseMutationOptions,
  type InfiniteData,
} from "@tanstack/react-query";
import {
  buildListQuery,
  buildByIdQuery,
  buildMeQuery,
  mergeHeaders,
  flagsToHeaders,
  capitalize,
  toAggregateResult,
} from "@pylo/core";
import {
  buildUpsertMutation,
  buildBulkUpsertMutation,
  buildDeleteMutation,
  buildIngestEventsMutation,
  buildEntityAggregateQuery,
  buildEventAggregateQuery,
  buildEventListQuery,
  buildEventPropertyKeysQuery,
  buildEventFieldValuesQuery,
} from "@pylo/core";
import {
  CREATE_UPLOAD_MUTATION,
  CREATE_DOWNLOAD_MUTATION,
  buildCreateUploadInput,
  buildAttachMutation,
  uploadToUrl,
  toUploadPart,
} from "@pylo/core";
import type {
  UploadUrl,
  UploadProgress,
  UploadSource,
  UploadAttachTarget,
  PyloUploadedFile,
  EntityRelationPath,
} from "@pylo/core";
import type {
  PaginationData,
  PaginationSelect,
  WithPagination,
  PyloEvent,
  PyloEventInput,
  FilterInput,
  EntityName,
  EntityNameWith,
  EntityResult,
  ListOptions,
  ByIdOptions,
  UpsertInput,
  SelectConstraint,
  ListSelect,
  ListSelectConstraint,
  RequestOptions,
  MutationRequestOptions,
  EventListOptions,
  PyloEventListResult,
  PyloEventProperty,
  PyloEventFieldValue,
  PyloEventPropertyKeysOptions,
  PyloEventFieldValuesOptions,
  AggregateMetricInput,
  AggregateGroupByInput,
  AggregateOptions,
  AggregateResult,
  EventAggregateOptions,
  EventMetricInput,
  EventGroupByInput,
  RealtimeEvent,
  RealtimeHandlers,
  SubscribeOptions,
} from "@pylo/core";

interface HooksOptions {
  /** Defaults to reading the transport `PyloProvider` supplies. */
  useTransport?: () => Transport;
  /** Defaults to the connection `PyloProvider` supplies; `null` turns `live` off. */
  useRealtime?: () => LiveRealtime | null;
  headers?: Record<string, string>;
}

export interface LiveOption {
  /**
   * Keep the result current over the realtime connection: updates and removals
   * are patched into the cache, anything the cache can't place correctly
   * triggers a background refetch.
   */
  live?: boolean;
}

// The parts of a query the hooks own. `select` is Pylo's field selection.
type OwnedQueryOption = "queryKey" | "queryFn" | "queryHash" | "queryKeyHashFn" | "select";

/** TanStack Query options every read hook takes next to its own, e.g. `enabled` or `staleTime`. */
export type QueryHookOptions<T> = Omit<UseQueryOptions<T>, OwnedQueryOption>;

export type InfiniteQueryHookOptions<T> = Omit<
  // Later type parameters moved within v5, which the peer range covers from 5.0.
  UseInfiniteQueryOptions<T, Error, InfiniteData<T, number>>,
  OwnedQueryOption | "initialPageParam" | "getNextPageParam" | "getPreviousPageParam" | "maxPages"
>;

function toQueryOptions<O extends object>(options: O | undefined): Omit<O, OwnedQueryOption> {
  const rest = { ...options } as Record<string, unknown>;
  delete rest["select"];
  delete rest["queryKeyHashFn"];
  return rest as Omit<O, OwnedQueryOption>;
}

// The server replays a subscription's selection without request headers, so
// with headers (a variant header, say) events can't be trusted to match the
// cached shape and only trigger refetches.
function patchableWith(headers: Record<string, string> | undefined): boolean {
  return headers === undefined || Object.keys(headers).length === 0;
}

// Live events are matched to cached rows by id. Fetched whether or not the
// query is live, so turning `live` on can rely on rows already in the cache.
function withId<T>(select: T): T {
  return { ...select, id: true };
}

// A row inserted live shifts the server's offsets, so the next page can
// repeat the last row of the one before.
function dedupeById(rows: unknown[]): unknown[] {
  const seen = new Set<unknown>();
  return rows.filter((row) => {
    const id = (row as { id?: unknown } | null)?.id;
    if (id === undefined) return true;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

// More pages than this aren't refetched one by one after a reconnect; the
// list starts again from its first page.
const MAX_PAGES_TO_RESYNC = 5;

function invalidateEntity(
  queryClient: QueryClient,
  realtime: LiveRealtime | null,
  entity: string,
): Promise<void> {
  // Queries a live hook keeps current receive this write as an event.
  const live = realtime !== null && realtime.client.isLive(entity);
  return queryClient.invalidateQueries({
    queryKey: ["pylo", entity],
    ...(live ? { predicate: (query) => !realtime.liveQueries.has(query.queryHash) } : {}),
  });
}

// Distributes, so checking `isSuccess` still narrows `data`.
type RowsResult<R> = R extends unknown
  ? Omit<R, "refetch" | "promise"> & { refetch: UseQueryResult["refetch"] }
  : never;

// TanStack's result with the rows as `data`. `pagination` carries the fields
// `select._pagination` asked for, and is undefined until the first page loads.
// `refetch` resolves to the cached response, and `promise` is left out for the
// same reason: neither holds just the rows.
export type ListHookResult<T, Sel = unknown> = RowsResult<UseQueryResult<T[]>> & (WithPagination<Sel> extends { pagination: infer D }
  ? { pagination: D | undefined }
  : unknown);

// The hook owns the page arguments and always selects the fields it pages
// with; `select._pagination` adds to them.
export type InfiniteListOptions<S, E extends EntityNameWith<S, "list">, Sel extends ListSelect<S, E>> = {
  perPage?: number;
  select: Sel;
  filter?: FilterInput;
} & RequestOptions &
  LiveOption &
  InfiniteQueryHookOptions<InfiniteListPage>;

type InfinitePagination<Sel> = Pick<
  PaginationData,
  | "current_page"
  | "has_more_pages"
  | (Sel extends { _pagination: infer PS } ? keyof PS & keyof PaginationData : never)
>;

const INFINITE_PAGINATION_SELECT = { current_page: true, has_more_pages: true } as const;

/** What `usePyloList` caches. */
export interface ListQueryData {
  data: unknown[];
  pagination?: Partial<PaginationData>;
}

/** One cached page of `usePyloInfiniteList`. */
export interface InfiniteListPage {
  data: unknown[];
  pagination: Pick<PaginationData, "current_page" | "has_more_pages">;
}

export interface UploadHookOptions<S> {
  /**
   * The pyloMedia relation the files are destined for, e.g. `"contact.avatar"`.
   * The relation's mime-type/extension allowlists are enforced on upload.
   * Omit to upload unrestricted, unattached media.
   */
  entityRelationPath?: EntityRelationPath<S>;
  /** Create persistent public download URLs (no JWT). Requires `entityRelationPath`. */
  isPublic?: boolean;
  onProgress?: (progress: UploadProgress) => void;
  onSuccess?: (files: PyloUploadedFile[]) => void;
  onError?: (error: Error) => void;
  headers?: Record<string, string>;
}

export interface StartUploadOptions<S> {
  entityRelationPath?: EntityRelationPath<S>;
  isPublic?: boolean;
  /** Attach the uploaded file(s) to this record via the `entityRelationPath` relation. */
  attachTo?: UploadAttachTarget;
}

export interface UploadHookResult<S> {
  /** Uploads one or more files; resolves with the created pyloMedia rows. */
  startUpload: (
    files: UploadSource | UploadSource[],
    overrides?: StartUploadOptions<S>,
  ) => Promise<PyloUploadedFile[]>;
  isUploading: boolean;
  /**
   * 0–100 across the current batch, weighted by bytes. React Native streams
   * from a uri and reports no file size, so those batches weight files equally.
   */
  progress: number;
  error: Error | null;
  /** Results of the last successful batch. */
  uploadedFiles: PyloUploadedFile[];
  /** Cancels the in-flight batch. */
  abort: () => void;
  /** Clears progress, error, and results. */
  reset: () => void;
}

export function createPyloHooks<S>(options?: HooksOptions) {
  const useTransport = options?.useTransport ?? usePyloTransport;
  const useRealtime = options?.useRealtime ?? usePyloRealtime;
  const globalHeaders = options?.headers;

  // Subscribes with the query's own select and filter, so every event has the
  // shape of the cached rows, and folds events into that one cache entry.
  function useLive<T>(
    entity: string,
    queryKey: readonly unknown[],
    subscription: { select: unknown; filter?: FilterInput | undefined } | null,
    apply: (data: T, event: RealtimeEvent) => LiveResult<T>,
    beforeResync?: () => void,
  ): void {
    const realtime = useRealtime();
    const queryClient = useQueryClient();
    const keyHash = hashKey(queryKey);
    const latest = useRef({ queryKey, subscription, apply, beforeResync });
    latest.current = { queryKey, subscription, apply, beforeResync };
    const enabled = realtime !== null && subscription !== null;

    useEffect(() => {
      if (!enabled) return;
      const { queryKey, subscription } = latest.current;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let fireAt = Infinity;
      // Trailing, and an earlier deadline wins, so a burst refetches once.
      const scheduleRefetch = (delayMs: number) => {
        const at = Date.now() + delayMs;
        if (timer !== undefined && fireAt <= at) return;
        clearTimeout(timer);
        fireAt = at;
        timer = setTimeout(() => {
          timer = undefined;
          fireAt = Infinity;
          void queryClient.invalidateQueries({ queryKey, exact: true });
        }, delayMs);
      };

      const counts = realtime.liveQueries;
      counts.set(keyHash, (counts.get(keyHash) ?? 0) + 1);
      const sub = realtime.client.subscribe(entity, subscription!, {
        onEvent: (event) => {
          let refetch: LiveResult<T>["refetch"] = false;
          queryClient.setQueryData<T>(queryKey, (old) => {
            if (old === undefined) return old;
            const result = latest.current.apply(old, event);
            refetch = result.refetch;
            return result.data;
          });
          if (refetch) scheduleRefetch(refetch === "soon" ? 250 : 1_500);
        },
        onResync: () => {
          latest.current.beforeResync?.();
          void queryClient.invalidateQueries({ queryKey, exact: true });
        },
      });

      return () => {
        clearTimeout(timer);
        sub.unsubscribe();
        const left = (counts.get(keyHash) ?? 1) - 1;
        if (left > 0) counts.set(keyHash, left);
        else counts.delete(keyHash);
      };
    }, [enabled, realtime, queryClient, entity, keyHash]);
  }

  function usePyloList<
    E extends EntityNameWith<S, "list">,
    const Sel extends ListSelectConstraint<S, E, Sel>,
  >(
    entity: E,
    queryOptions: ListOptions<S, E, Sel> & RequestOptions & LiveOption & QueryHookOptions<ListQueryData>,
  ): ListHookResult<EntityResult<S, E, Sel>, Sel> {
    const transport = useTransport();
    const merged = mergeHeaders(globalHeaders, queryOptions?.headers);
    const queryKey = [
      "pylo",
      entity,
      "list",
      {
        filter: queryOptions?.filter,
        pagination: queryOptions?.pagination,
        select: queryOptions?.select,
        headers: merged,
      },
    ];

    const result = useQuery<ListQueryData>({
      ...toQueryOptions(queryOptions),
      queryKey,
      queryFn: async () => {
        const { query, variables } = buildListQuery(entity as string, {
          ...queryOptions,
          select: withId(queryOptions.select),
        } as unknown as Record<string, unknown>);

        const data = (await transport(query, variables, merged)) as Record<
          string,
          ListQueryData
        >;

        const listKey = `${entity as string}List`;
        return data[listKey]!;
      },
    });

    const patchable = patchableWith(merged);
    useLive<Parameters<typeof applyListEvent>[0]>(
      entity,
      queryKey,
      queryOptions.live && queryOptions.enabled !== false
        ? { select: queryOptions.select, filter: queryOptions.filter }
        : null,
      (data, event) =>
        patchable
          ? applyListEvent(data, event, queryOptions.filter?.sortby, {
              firstPage: (queryOptions.pagination?.page ?? 1) === 1,
              perPage: queryOptions.pagination?.per_page,
            })
          : { data, refetch: "later" },
    );

    const list: Record<string, unknown> = {};
    // Getters: TanStack renders again only for the fields a component has read.
    for (const key of Object.keys(result) as Array<keyof typeof result>) {
      if (key === "promise") continue;
      Object.defineProperty(list, key, { enumerable: true, configurable: true, get: () => result[key] });
    }
    return Object.defineProperties(list, {
      data: { enumerable: true, value: result.data?.data },
      isLoading: { enumerable: true, value: result.isLoading },
      error: { enumerable: true, value: result.error },
      ...("_pagination" in queryOptions.select && {
        pagination: { enumerable: true, value: result.data?.pagination },
      }),
    }) as ListHookResult<EntityResult<S, E, Sel>, Sel>;
  }

  function usePyloInfiniteList<
    E extends EntityNameWith<S, "list">,
    const Sel extends ListSelectConstraint<S, E, Sel>,
  >(
    entity: E,
    infiniteOptions: InfiniteListOptions<S, E, Sel>,
  ): UseInfiniteQueryResult<{
    data: Array<EntityResult<S, E, Sel>>;
    pages: Array<{
      data: Array<EntityResult<S, E, Sel>>;
      pagination: InfinitePagination<Sel>;
    }>;
  }> {
    const transport = useTransport();
    const queryClient = useQueryClient();
    const perPage = infiniteOptions?.perPage ?? 20;
    const merged = mergeHeaders(globalHeaders, infiniteOptions?.headers);
    const queryKey = [
      "pylo",
      entity,
      "infiniteList",
      {
        perPage,
        filter: infiniteOptions?.filter,
        select: infiniteOptions?.select,
        headers: merged,
      },
    ];

    const patchable = patchableWith(merged);
    useLive<Parameters<typeof applyPagesEvent>[0]>(
      entity,
      queryKey,
      infiniteOptions.live && infiniteOptions.enabled !== false
        ? { select: infiniteOptions.select, filter: infiniteOptions.filter }
        : null,
      (data, event) =>
        patchable
          ? applyPagesEvent(data, event, infiniteOptions.filter?.sortby)
          : { data, refetch: "later" },
      () =>
        queryClient.setQueryData<InfiniteData<InfiniteListPage, number>>(queryKey, (old) =>
          old && old.pages.length > MAX_PAGES_TO_RESYNC
            ? { pages: old.pages.slice(0, 1), pageParams: old.pageParams.slice(0, 1) }
            : old,
        ),
    );

    return useInfiniteQuery({
      // As `object`: its untyped page param would widen the callbacks below.
      ...(toQueryOptions(infiniteOptions) as object),
      queryKey,
      queryFn: async ({ pageParam }: { pageParam: number }) => {
        const select = infiniteOptions.select as { _pagination?: object };
        const runtimeOptions = {
          select: {
            ...withId(select),
            _pagination: { ...select._pagination, ...INFINITE_PAGINATION_SELECT },
          },
          filter: infiniteOptions?.filter,
          pagination: { page: pageParam, per_page: perPage },
        };

        const { query, variables } = buildListQuery(
          entity as string,
          runtimeOptions as Record<string, unknown>,
        );

        const data = (await transport(query, variables, merged)) as Record<
          string,
          InfiniteListPage
        >;

        const listKey = `${entity as string}List`;
        return data[listKey]!;
      },
      initialPageParam: 1,
      getNextPageParam: (lastPage: InfiniteListPage) => {
        if (lastPage.pagination.has_more_pages) {
          return lastPage.pagination.current_page + 1;
        }
        return undefined;
      },
      select: (queryData: InfiniteData<InfiniteListPage, number>) => {
        const allData = dedupeById(
          queryData.pages.flatMap((page: InfiniteListPage) => page.data),
        ) as Array<EntityResult<S, E, Sel>>;

        return {
          ...queryData,
          data: allData,
          pages: queryData.pages as Array<{
            data: Array<EntityResult<S, E, Sel>>;
            pagination: InfinitePagination<Sel>;
          }>,
        };
      },
    }) as UseInfiniteQueryResult<{
      data: Array<EntityResult<S, E, Sel>>;
      pages: Array<{
        data: Array<EntityResult<S, E, Sel>>;
        pagination: InfinitePagination<Sel>;
      }>;
    }>;
  }

  function usePyloById<
    E extends EntityNameWith<S, "byId">,
    const Sel extends SelectConstraint<S, E, Sel>,
  >(
    entity: E,
    id: string | null | undefined,
    queryOptions: ByIdOptions<S, E, Sel> &
      RequestOptions &
      LiveOption &
      QueryHookOptions<EntityResult<S, E, Sel> | null>,
  ): UseQueryResult<EntityResult<S, E, Sel> | null> {
    const transport = useTransport();
    const merged = mergeHeaders(globalHeaders, queryOptions?.headers);
    const queryKey = ["pylo", entity, "byId", id, { select: queryOptions?.select, headers: merged }];

    const patchable = patchableWith(merged);
    useLive<Parameters<typeof applyRowEvent>[0]>(
      entity,
      queryKey,
      queryOptions.live && id && queryOptions.enabled !== false
        ? {
            select: queryOptions.select,
            filter: { query: [{ condition: { field: "id", operator: "equal", value: id } }] },
          }
        : null,
      (data, event) => (patchable ? applyRowEvent(data, event) : { data, refetch: "later" }),
    );

    return useQuery({
      ...toQueryOptions(queryOptions),
      queryKey,
      queryFn: async () => {
        const { query, variables } = buildByIdQuery(entity as string, id!, {
          ...queryOptions,
          select: withId(queryOptions.select),
        } as unknown as Record<string, unknown>);

        const data = (await transport(query, variables, merged)) as Record<
          string,
          { data: unknown } | null
        >;

        const byIdKey = `${entity as string}ById`;
        const result = data[byIdKey];
        if (!result) return null;

        return result.data as EntityResult<S, E, Sel>;
      },
      enabled: id ? (queryOptions?.enabled ?? true) : false,
    });
  }

  // `me` is a virtual entity: it has no list/byId endpoints, so it is read
  // through its own query. Types exactly like `usePyloById` — same required
  // `select`, same result inference — minus the id, which the server resolves
  // from the request credentials.
  function usePyloMe<
    const Sel extends SelectConstraint<S, "me" & EntityName<S>, Sel>,
  >(
    queryOptions: ByIdOptions<S, "me" & EntityName<S>, Sel> &
      RequestOptions &
      QueryHookOptions<EntityResult<S, "me" & EntityName<S>, Sel>>,
  ): UseQueryResult<EntityResult<S, "me" & EntityName<S>, Sel>> {
    const transport = useTransport();
    const merged = mergeHeaders(globalHeaders, queryOptions?.headers);
    return useQuery({
      ...toQueryOptions(queryOptions),
      queryKey: ["pylo", "me", { select: queryOptions?.select, headers: merged }],
      queryFn: async () => {
        const { query, variables } = buildMeQuery(
          queryOptions as unknown as Record<string, unknown> | undefined,
        );

        const data = (await transport(query, variables, merged)) as Record<
          string,
          unknown
        >;

        // Unlike `<entity>ById`, `me` is not wrapped in a `data` envelope.
        return data["me"] as EntityResult<S, "me" & EntityName<S>, Sel>;
      },
    });
  }

  // Aggregate an entity: `metrics` keyed by alias, `groupBy` for breakdowns.
  // Resolves to `{ rows, total }` with the aliases you wrote typed on both.
  //
  // `E` is unconstrained, unlike the other hooks: `entityInstanceAggregate`
  // takes the entity name rather than being generated per entity, so it works
  // even for an entity with no endpoints of its own.
  function usePyloAggregate<
    E extends EntityName<S>,
    const M extends Record<string, AggregateMetricInput<S, E>>,
    const G extends readonly AggregateGroupByInput<S, E>[] = [],
  >(
    entity: E,
    queryOptions: AggregateOptions<S, E, M, G> & RequestOptions & QueryHookOptions<AggregateResult<M, G>>,
  ): UseQueryResult<AggregateResult<M, G>> {
    const transport = useTransport();
    const merged = mergeHeaders(globalHeaders, queryOptions?.headers);
    return useQuery({
      ...toQueryOptions(queryOptions),
      queryKey: [
        "pylo",
        entity,
        "aggregate",
        {
          metrics: queryOptions?.metrics,
          groupBy: queryOptions?.groupBy,
          filter: queryOptions?.filter,
          limit: queryOptions?.limit,
          headers: merged,
        },
      ],
      queryFn: async () => {
        const { query, variables } = buildEntityAggregateQuery(
          capitalize(entity as string),
          queryOptions as unknown as Record<string, unknown>,
        );

        const data = (await transport(query, variables, merged)) as Record<
          string,
          { rows: unknown; total: unknown }
        >;

        const result = data["entityInstanceAggregate"]!;
        return toAggregateResult(
          result.rows,
          result.total,
          queryOptions,
        ) as unknown as AggregateResult<M, G>;
      },
    });
  }

  // The event-store counterpart. Same options and the same `{ rows, total }`
  // result — the endpoint's `data` / `aggregations` envelope is normalized away.
  function usePyloEventAggregate<
    const M extends Record<string, EventMetricInput>,
    const G extends readonly EventGroupByInput[] = [],
  >(
    queryOptions: EventAggregateOptions<M, G> & RequestOptions & QueryHookOptions<AggregateResult<M, G>>,
  ): UseQueryResult<AggregateResult<M, G>> {
    const transport = useTransport();
    const merged = mergeHeaders(globalHeaders, queryOptions?.headers);
    return useQuery({
      ...toQueryOptions(queryOptions),
      queryKey: [
        "pylo",
        "events",
        "aggregate",
        {
          metrics: queryOptions?.metrics,
          groupBy: queryOptions?.groupBy,
          filter: queryOptions?.filter,
          limit: queryOptions?.limit,
          startTime: queryOptions?.startTime,
          headers: merged,
        },
      ],
      queryFn: async () => {
        const { query, variables } = buildEventAggregateQuery(
          queryOptions as unknown as Record<string, unknown>,
        );

        const data = (await transport(query, variables, merged)) as Record<
          string,
          { data: unknown; aggregations: unknown }
        >;

        const result = data["pyloEventList"]!;
        return toAggregateResult(
          result.data,
          result.aggregations,
          queryOptions,
        ) as unknown as AggregateResult<M, G>;
      },
    });
  }

  function usePyloUpsert<E extends EntityNameWith<S, "create" | "update">>(
    entity: E,
    mutationOptions?: Omit<
      UseMutationOptions<{ id: string }, Error, UpsertInput<S, E>>,
      "mutationFn"
    > & MutationRequestOptions,
  ): UseMutationResult<{ id: string }, Error, UpsertInput<S, E>> {
    const transport = useTransport();
    const queryClient = useQueryClient();
    const realtime = useRealtime();
    const merged = mergeHeaders(
      mergeHeaders(globalHeaders, mutationOptions?.headers),
      flagsToHeaders(mutationOptions ?? {}),
    );
    const isDryRun = mutationOptions?.dryRun === true;

    return useMutation({
      ...mutationOptions,
      mutationFn: async (input: UpsertInput<S, E>) => {
        const pascalName = capitalize(entity as string);

        const { query, variables, field } = buildUpsertMutation(
          entity as string,
          pascalName,
          input as Record<string, unknown>,
        );

        const data = (await transport(query, variables, merged)) as Record<
          string,
          { data: { id: string } }
        >;

        return data[field]!.data;
      },
      onSuccess: (data, variables, onMutateResult, context) => {
        if (!isDryRun) void invalidateEntity(queryClient, realtime, entity);
        mutationOptions?.onSuccess?.(data, variables, onMutateResult, context);
      },
    });
  }

  // Upserts many rows of one entity in a single all-or-nothing transaction.
  // Rows without an `id`/`_search_value` are created; the ids of the affected
  // rows come back newest record first, not in input order.
  function usePyloBulkUpsert<E extends EntityNameWith<S, "bulkUpsert">>(
    entity: E,
    mutationOptions?: Omit<
      UseMutationOptions<{ id: string }[], Error, UpsertInput<S, E>[]>,
      "mutationFn"
    > & MutationRequestOptions,
  ): UseMutationResult<{ id: string }[], Error, UpsertInput<S, E>[]> {
    const transport = useTransport();
    const queryClient = useQueryClient();
    const realtime = useRealtime();
    const merged = mergeHeaders(
      mergeHeaders(globalHeaders, mutationOptions?.headers),
      flagsToHeaders(mutationOptions ?? {}),
    );
    const isDryRun = mutationOptions?.dryRun === true;

    return useMutation({
      ...mutationOptions,
      mutationFn: async (inputs: UpsertInput<S, E>[]) => {
        const pascalName = capitalize(entity as string);

        const { query, variables, field } = buildBulkUpsertMutation(
          entity as string,
          pascalName,
          inputs as Record<string, unknown>[],
        );

        const data = (await transport(query, variables, merged)) as Record<
          string,
          { data: { id: string }[] }
        >;

        return data[field]!.data;
      },
      onSuccess: (data, variables, onMutateResult, context) => {
        if (!isDryRun) void invalidateEntity(queryClient, realtime, entity);
        mutationOptions?.onSuccess?.(data, variables, onMutateResult, context);
      },
    });
  }

  function usePyloDelete<E extends EntityNameWith<S, "delete">>(
    entity: E,
    mutationOptions?: Omit<
      UseMutationOptions<{ success: boolean }, Error, string[]>,
      "mutationFn"
    > & MutationRequestOptions,
  ): UseMutationResult<{ success: boolean }, Error, string[]> {
    const transport = useTransport();
    const queryClient = useQueryClient();
    const realtime = useRealtime();
    const merged = mergeHeaders(
      mergeHeaders(globalHeaders, mutationOptions?.headers),
      flagsToHeaders(mutationOptions ?? {}),
    );
    const isDryRun = mutationOptions?.dryRun === true;

    return useMutation({
      ...mutationOptions,
      mutationFn: async (ids: string[]) => {
        const pascalName = capitalize(entity as string);

        const { query, variables } = buildDeleteMutation(
          entity as string,
          pascalName,
          ids,
        );

        const data = (await transport(query, variables, merged)) as Record<
          string,
          { data: { success: boolean } }
        >;

        const mutationKey = `delete${pascalName}`;
        return data[mutationKey]!.data;
      },
      onSuccess: (data, variables, onMutateResult, context) => {
        if (!isDryRun) void invalidateEntity(queryClient, realtime, entity);
        mutationOptions?.onSuccess?.(data, variables, onMutateResult, context);
      },
    });
  }

  // Event names are namespaced under "custom." by the backend (the prefix is
  // added if missing) and `ts` is server-generated.
  function usePyloIngestEvents(
    mutationOptions?: Omit<
      UseMutationOptions<PyloEvent[], Error, PyloEventInput[]>,
      "mutationFn"
    > & MutationRequestOptions,
  ): UseMutationResult<PyloEvent[], Error, PyloEventInput[]> {
    const transport = useTransport();
    const merged = mergeHeaders(
      mergeHeaders(globalHeaders, mutationOptions?.headers),
      flagsToHeaders(mutationOptions ?? {}),
    );

    return useMutation({
      ...mutationOptions,
      mutationFn: async (events: PyloEventInput[]) => {
        const { query, variables } = buildIngestEventsMutation(events);

        const data = (await transport(query, variables, merged)) as Record<
          string,
          { data: PyloEvent[] }
        >;

        return data["ingestPyloEventData"]!.data;
      },
    });
  }

  // Reads custom events. In list mode returns raw event rows; when
  // `filter.dimensions` / `interval` / `group_by` are set, returns grouped
  // rows plus grand-total `aggregations`.
  function usePyloEventList<PS extends PaginationSelect = Record<never, never>>(
    queryOptions?: EventListOptions<PS> & RequestOptions & QueryHookOptions<PyloEventListResult<PS>>,
  ): UseQueryResult<PyloEventListResult<PS>> {
    const transport = useTransport();
    const merged = mergeHeaders(globalHeaders, queryOptions?.headers);
    return useQuery({
      ...toQueryOptions(queryOptions),
      queryKey: [
        "pylo",
        "events",
        "list",
        {
          filter: queryOptions?.filter,
          pagination: queryOptions?.pagination,
          _pagination: queryOptions?._pagination,
          select_fields: queryOptions?.select_fields,
          interval: queryOptions?.interval,
          timezone: queryOptions?.timezone,
          group_by: queryOptions?.group_by,
          startTime: queryOptions?.startTime,
          headers: merged,
        },
      ],
      queryFn: async () => {
        const { query, variables } = buildEventListQuery(queryOptions);

        const data = (await transport(query, variables, merged)) as Record<
          string,
          PyloEventListResult<PS>
        >;

        return data["pyloEventList"]!;
      },
    });
  }

  // Infers the property paths (and JSON types) present across recent events.
  function usePyloEventPropertyKeys(
    queryOptions?: PyloEventPropertyKeysOptions & RequestOptions & QueryHookOptions<PyloEventProperty[]>,
  ): UseQueryResult<PyloEventProperty[]> {
    const transport = useTransport();
    const merged = mergeHeaders(globalHeaders, queryOptions?.headers);
    return useQuery({
      ...toQueryOptions(queryOptions),
      queryKey: [
        "pylo",
        "events",
        "propertyKeys",
        { filter: queryOptions?.filter, headers: merged },
      ],
      queryFn: async () => {
        const { query, variables } = buildEventPropertyKeysQuery(queryOptions);

        const data = (await transport(query, variables, merged)) as Record<
          string,
          PyloEventProperty[]
        >;

        return data["pyloEventPropertyKeys"] ?? [];
      },
    });
  }

  // The most frequent distinct values of a single field, with their counts.
  // Disabled until `field` is set.
  function usePyloEventFieldValues(
    field: string | null | undefined,
    queryOptions?: PyloEventFieldValuesOptions & RequestOptions & QueryHookOptions<PyloEventFieldValue[]>,
  ): UseQueryResult<PyloEventFieldValue[]> {
    const transport = useTransport();
    const merged = mergeHeaders(globalHeaders, queryOptions?.headers);
    return useQuery({
      ...toQueryOptions(queryOptions),
      queryKey: [
        "pylo",
        "events",
        "fieldValues",
        field,
        {
          startTime: queryOptions?.startTime,
          limit: queryOptions?.limit,
          headers: merged,
        },
      ],
      queryFn: async () => {
        const { query, variables } = buildEventFieldValuesQuery(field!, queryOptions);

        const data = (await transport(query, variables, merged)) as Record<
          string,
          PyloEventFieldValue[]
        >;

        return data["pyloEventFieldValues"] ?? [];
      },
      enabled: field ? (queryOptions?.enabled ?? true) : false,
    });
  }

  // Uploads files through the Pylo two-step flow: requests an upload URL via
  // the API route (`createUpload`), then POSTs the bytes straight
  // from the browser to the returned fileservice URL (the expiring JWT in the
  // URL is the credential, so no bytes pass through the app server). Progress
  // is byte-accurate via XMLHttpRequest.
  function usePyloUpload(hookOptions?: UploadHookOptions<S>): UploadHookResult<S> {
    const transport = useTransport();
    const queryClient = useQueryClient();
    const [isUploading, setIsUploading] = useState(false);
    const [progress, setProgress] = useState(0);
    const [error, setError] = useState<Error | null>(null);
    const [uploadedFiles, setUploadedFiles] = useState<PyloUploadedFile[]>([]);
    const abortRef = useRef<AbortController | null>(null);

    // Latest options without re-creating startUpload on every render.
    const optionsRef = useRef(hookOptions);
    optionsRef.current = hookOptions;

    const startUpload = useCallback(
      async (
        files: UploadSource | UploadSource[],
        overrides?: StartUploadOptions<S>,
      ): Promise<PyloUploadedFile[]> => {
        const opts = { ...optionsRef.current, ...overrides };
        const merged = mergeHeaders(globalHeaders, opts.headers);
        const list = Array.isArray(files) ? files : [files];
        if (list.length === 0) return [];

        const controller = new AbortController();
        abortRef.current = controller;
        setIsUploading(true);
        setProgress(0);
        setError(null);
        setUploadedFiles([]);

        // Declared ahead of the try so the progress reporter below can close
        // over them, but `toUploadPart` throws for a nameless Blob and that must
        // land in the catch like any other failure.
        let parts: ReturnType<typeof toUploadPart>[] = [];
        let grandTotal: number | undefined;

        const loadedPerFile: number[] = new Array<number>(list.length).fill(0);
        const doneFlags: boolean[] = new Array<boolean>(list.length).fill(false);
        const reportProgress = () => {
          const loaded = loadedPerFile.reduce((sum, bytes) => sum + bytes, 0);
          const percent =
            grandTotal !== undefined
              ? grandTotal > 0
                ? Math.round((loaded / grandTotal) * 100)
                : 0
              : Math.round(
                  (doneFlags.filter(Boolean).length / doneFlags.length) * 100,
                );
          setProgress(percent);
          optionsRef.current?.onProgress?.({
            loaded,
            total: grandTotal ?? loaded,
            percent,
          });
        };

        try {
          parts = list.map((source) => toUploadPart(source));

          // A streamed React Native reference has no length, so a byte-weighted
          // total is unavailable. Weighting files equally keeps the percentage
          // monotonic either way.
          const sizes = parts.map((part) => part.size);
          grandTotal = sizes.every((size) => size !== undefined)
            ? sizes.reduce((sum, size) => sum + (size ?? 0), 0)
            : undefined;

          // Same pre-flight the server client runs — also rejects a multi-file
          // batch aimed at a `"set"` relation before any bytes are sent.
          const input = buildCreateUploadInput(opts, list.length);

          const results = await Promise.all(
            list.map(async (_source, index) => {
              const part = parts[index]!;
              const data = (await transport(
                CREATE_UPLOAD_MUTATION,
                { input },
                merged,
              )) as { createUpload: UploadUrl };
              const uploadUrl = data.createUpload;

              await uploadToUrl(uploadUrl.url, part.part, part.fileName, {
                signal: controller.signal,
                onProgress: (fileProgress) => {
                  loadedPerFile[index] = fileProgress.loaded;
                  reportProgress();
                },
              });
              loadedPerFile[index] = part.size ?? loadedPerFile[index]!;
              doneFlags[index] = true;
              reportProgress();

              return {
                id: uploadUrl.id,
                fileName: part.fileName,
                mimeType: part.mimeType,
                size: part.size ?? 0,
              } satisfies PyloUploadedFile;
            }),
          );

          // One attach mutation for the whole batch — per-file upserts against
          // the same record would race and overwrite each other.
          if (opts.attachTo) {
            const { query, variables, entityKey } = buildAttachMutation(
              opts.entityRelationPath as string,
              results.map((result) => result.id),
              opts.attachTo,
            );
            await transport(query, variables, merged);
            void queryClient.invalidateQueries({ queryKey: ["pylo", entityKey] });
          }

          // New pyloMedia rows exist now — refresh any media lists.
          void queryClient.invalidateQueries({ queryKey: ["pylo", "pyloMedia"] });
          setUploadedFiles(results);
          setProgress(100);
          optionsRef.current?.onSuccess?.(results);
          return results;
        } catch (thrown) {
          // Stop the siblings still in flight. Left running they would finish
          // in the background and create pyloMedia rows whose ids the caller
          // never receives — unreachable files nobody can clean up.
          controller.abort();
          const uploadError =
            thrown instanceof Error ? thrown : new Error(String(thrown));
          setError(uploadError);
          optionsRef.current?.onError?.(uploadError);
          throw uploadError;
        } finally {
          setIsUploading(false);
          // Only if a newer batch hasn't already claimed the slot.
          if (abortRef.current === controller) abortRef.current = null;
        }
      },
      [queryClient],
    );

    const abort = useCallback(() => {
      abortRef.current?.abort();
    }, []);

    const reset = useCallback(() => {
      setIsUploading(false);
      setProgress(0);
      setError(null);
      setUploadedFiles([]);
    }, []);

    return { startUpload, isUploading, progress, error, uploadedFiles, abort, reset };
  }

  // Creates a short-lived download URL for a pyloMedia id via `createDownload`.
  // Private-file URLs expire (default TTL ~5 minutes), so the result goes
  // stale after 4 minutes and refetches on next use — tune `staleTimeMs` if
  // the relation overrides its download TTL.
  function usePyloFileUrl(
    id: string | null | undefined,
    queryOptions?: { staleTimeMs?: number } & RequestOptions & QueryHookOptions<string>,
  ): UseQueryResult<string> {
    const transport = useTransport();
    const merged = mergeHeaders(globalHeaders, queryOptions?.headers);
    return useQuery({
      ...toQueryOptions(queryOptions),
      queryKey: ["pylo", "files", "downloadUrl", id, { headers: merged }],
      queryFn: async () => {
        const data = (await transport(
          CREATE_DOWNLOAD_MUTATION,
          { id: id! },
          merged,
        )) as { createDownload: { id: string; url: string } };

        return data.createDownload.url;
      },
      enabled: id ? (queryOptions?.enabled ?? true) : false,
      staleTime: queryOptions?.staleTime ?? queryOptions?.staleTimeMs ?? 4 * 60 * 1000,
    });
  }

  // Calls `onEvent` for each change to matching rows, without touching the
  // cache. The handler may change between renders without resubscribing.
  function usePyloSubscription<
    E extends EntityNameWith<S, "list">,
    const Sel extends SelectConstraint<S, E, Sel>,
  >(
    entity: E,
    subscribeOptions: SubscribeOptions<S, E, Sel> & { enabled?: boolean },
    onEvent: RealtimeHandlers<EntityResult<S, E, Sel>>["onEvent"],
    handlers?: Omit<RealtimeHandlers<EntityResult<S, E, Sel>>, "onEvent">,
  ): void {
    const realtime = useRealtime();
    const latest = useRef({ subscribeOptions, onEvent, handlers });
    latest.current = { subscribeOptions, onEvent, handlers };
    const enabled = realtime !== null && subscribeOptions.enabled !== false;
    const key = hashKey([
      subscribeOptions.select,
      subscribeOptions.filter,
      subscribeOptions.on,
    ]);

    useEffect(() => {
      if (!enabled) return;
      const { select, filter, on } = latest.current.subscribeOptions;
      const sub = realtime.client.subscribe<EntityResult<S, E, Sel>>(
        entity,
        { select, filter, on },
        {
          onEvent: (event) => latest.current.onEvent(event),
          onResync: () => latest.current.handlers?.onResync?.(),
          onError: (error) => latest.current.handlers?.onError?.(error),
        },
      );
      return () => sub.unsubscribe();
    }, [enabled, realtime, entity, key]);
  }

  return {
    usePyloList,
    usePyloInfiniteList,
    usePyloById,
    usePyloMe,
    usePyloAggregate,
    usePyloEventAggregate,
    usePyloUpsert,
    usePyloBulkUpsert,
    usePyloDelete,
    usePyloIngestEvents,
    usePyloEventList,
    usePyloEventPropertyKeys,
    usePyloEventFieldValues,
    usePyloUpload,
    usePyloFileUrl,
    usePyloSubscription,
  };
}
