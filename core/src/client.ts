import {
  DEFAULT_GRAPHQL_ENDPOINT,
  hasErrors,
  extractErrorMessage,
  extractErrorCode,
  extractHttpStatus,
  mergeHeaders,
} from "@pylo/auth";
import type {
  GraphQLError,
  CustomGraphQLError,
  PyloErrorCode,
} from "@pylo/auth";
import { graphqlRequest } from "./rate-limit.js";
import type { RateLimitOptions } from "./rate-limit.js";
import {
  buildListQuery,
  buildByIdQuery,
  buildEntityAggregateQuery,
  buildEventAggregateQuery,
  buildEventListQuery,
  buildEventPropertyKeysQuery,
  buildEventFieldValuesQuery,
  buildMeQuery,
  capitalize,
} from "./query-builder.js";
import { legacyEventListOptions, legacyListOptions, legacyRowOptions } from "./legacy-pagination.js";
import {
  buildUpsertMutation,
  buildBulkUpsertMutation,
  buildDeleteMutation,
  buildIngestEventsMutation,
} from "./mutation-builder.js";
import {
  CREATE_UPLOAD_MUTATION,
  CREATE_DOWNLOAD_MUTATION,
  buildCreateUploadInput,
  buildAttachMutation,
  toUploadPart,
  uploadToUrl,
} from "./upload.js";
import type {
  UploadUrl,
  UploadSource,
  UploadOptions,
  CreateUploadUrlOptions,
  CreateUploadInput,
  PyloUploadedFile,
} from "./upload.js";
import { buildGenerateDocumentMutation } from "./documents.js";
import { createRealtime } from "./realtime.js";
import type {
  RealtimeClient,
  RealtimeHandlers,
  RealtimeOptions,
  RealtimeSubscription,
} from "./realtime.js";
import type {
  DocumentGenerateOptions,
  DocumentTemplateMap,
  DocumentTemplateName,
  PyloRenderedDocument,
} from "./documents.js";
import type {
  AggregateResult,
  EventAggregateOptions,
  EventGroupByInput,
  EventMetricInput,
  MetricValue,
  PaginationData,
  PaginationSelect,
  PyloEvent,
  PyloEventInput,
  EventListOptions,
  PyloEventListResult,
  PyloEventProperty,
  PyloEventFieldValue,
  PyloEventPropertyKeysOptions,
  PyloEventFieldValuesOptions,
  QueryInput,
} from "./shared-types.js";
import type {
  AggregateGroupByInput,
  AggregateMetricInput,
  AggregateOptions,
  EntityName,
  EntityResult,
  ListOptions,
  ByIdOptions,
  ListResult,
  SelectConstraint,
  SubscribeOptions,
  ListSelectConstraint,
  EntityMethodName,
  UpsertInput,
  RequestOptions,
  MutationRequestOptions,
} from "./types.js";

export type { RateLimitOptions };

export const PYLO_DRY_RUN_HEADER = "pylo-dry-run";
export const PYLO_DO_NOT_TRIGGER_FLOWS_HEADER = "pylo-do-not-trigger-flow";

export function flagsToHeaders(flags: {
  dryRun?: boolean;
  doNotTriggerFlows?: boolean;
}): Record<string, string> | undefined {
  if (!flags.dryRun && !flags.doNotTriggerFlows) return undefined;
  const headers: Record<string, string> = {};
  if (flags.dryRun) headers[PYLO_DRY_RUN_HEADER] = "1";
  if (flags.doNotTriggerFlows) headers[PYLO_DO_NOT_TRIGGER_FLOWS_HEADER] = "1";
  return headers;
}

export class PyloError extends Error {
  /**
   * The API's own classification of the failure, from `extensions.code`. Match
   * on this rather than on `message`, which is human-facing and unstable.
   */
  code: PyloErrorCode | string | null;
  /** The HTTP status of a non-2xx response; null when the API answered 2xx. */
  httpStatus: number | null;
  graphqlErrors: GraphQLError[] | CustomGraphQLError | undefined;

  constructor(
    message: string,
    graphqlErrors?: GraphQLError[] | CustomGraphQLError,
  ) {
    super(message);
    this.name = "PyloError";
    this.graphqlErrors = graphqlErrors;
    this.code = extractErrorCode(graphqlErrors);
    this.httpStatus = extractHttpStatus(graphqlErrors);
  }
}

export type AuthProvider = () => Promise<{ token?: string; apiKey?: string }>;

// The credentials of each request, plus how it waits on a 429.
type RequestAuth = () => Promise<{ token?: string; apiKey?: string; rateLimit?: RateLimitOptions | false }>;

export interface ClientOptions {
  endpoint?: string;
  auth: AuthProvider;
  headers?: Record<string, string>;
  /** On a 429, wait for `Retry-After` and resend, up to `maxWaitMs`. By default only requests with an API key wait. */
  rateLimit?: RateLimitOptions | false;
  // Node before 22 has no global WebSocket; pass one, e.g. from `ws`.
  realtime?: Pick<RealtimeOptions, "WebSocket" | "windowEvents">;
  /**
   * Fetch every pagination field when a select has no `_pagination`, as before 0.9.0.
   * @deprecated Temporary, for migrating to `_pagination`. The result types don't include these fields.
   */
  legacyPagination?: boolean;
}

// Aggregation over an entity. Split out from the rest of `EntityClient` because
// it is the one thing every entity can do, whatever its capabilities say.
export interface EntityAggregateApi<S, E extends EntityName<S>> {
  // Metrics are keyed by alias (`{ revenue: { sum: "amount" } }`) and read back
  // by the same keys: `total.revenue`. `groupBy` adds breakdown rows; without it
  // the backend returns none, and `rows` types as the empty tuple.
  aggregate<
    const M extends Record<string, AggregateMetricInput<S, E>>,
    const G extends readonly AggregateGroupByInput<S, E>[] = [],
  >(
    options: AggregateOptions<S, E, M, G> & RequestOptions,
  ): Promise<AggregateResult<M, G>>;

  // How many rows match — the common case of the above, without the ceremony.
  count(options?: { query?: QueryInput[] } & RequestOptions): Promise<number>;
}

// What an entity with no endpoints of its own is left with. `EntityClient`
// resolves to exactly this when the entity's capability set is empty.
export type AggregateOnlyClient<S, E extends EntityName<S>> = EntityAggregateApi<S, E>;

// Every generic method, before the entity's own capabilities narrow it down.
interface FullEntityClient<S, E extends EntityName<S>> {
  list<Sel extends ListSelectConstraint<S, E, Sel>>(
    options: ListOptions<S, E, Sel> & RequestOptions,
  ): Promise<ListResult<EntityResult<S, E, Sel>, Sel>>;

  byId<Sel extends SelectConstraint<S, E, Sel>>(
    id: string,
    options: ByIdOptions<S, E, Sel> & RequestOptions,
  ): Promise<EntityResult<S, E, Sel> | null>;

  upsert(input: UpsertInput<S, E>, options?: MutationRequestOptions): Promise<{ id: string }>;

  // Upserts many rows in a single all-or-nothing transaction. Each element is
  // upserted individually — rows without an `id`/`_search_value` are created —
  // and the ids of the affected rows come back newest record first, not in
  // input order.
  bulkUpsert(
    inputs: UpsertInput<S, E>[],
    options?: MutationRequestOptions,
  ): Promise<{ id: string }[]>;

  delete(ids: string[], options?: MutationRequestOptions): Promise<{ success: boolean }>;

  // Streams creates, updates and deletes of rows matching `filter`, each
  // carrying the row under `select`. Shares one socket with every other
  // subscription of this client; identical subscriptions share one server
  // registration.
  subscribe<Sel extends SelectConstraint<S, E, Sel>>(
    options: SubscribeOptions<S, E, Sel>,
    handlers: RealtimeHandlers<EntityResult<S, E, Sel>>,
  ): RealtimeSubscription;
}

// What `client.<entity>` exposes: the methods the entity's endpoints support,
// plus aggregation, which every entity supports. A method the backend has no
// endpoint for is not on the type at all, so calling it is a compile error
// rather than a request the server rejects.
export type EntityClient<S, E extends EntityName<S>> = Pick<
  FullEntityClient<S, E>,
  EntityMethodName<S, E>
> &
  EntityAggregateApi<S, E>;

// Ingests custom events. Event names are namespaced under "custom." by the
// backend (the prefix is added if missing) and `ts` is server-generated.
// "ingestEvents" is a reserved key on the client — it shadows any entity of
// the same name.
export type IngestEvents = (
  events: PyloEventInput[],
  options?: MutationRequestOptions,
) => Promise<PyloEvent[]>;

// Reads custom events from the event store. Exposed as `client.events`, a
// reserved key that shadows any entity of the same name (events are namespaced
// under "custom." server-side, so a real entity collision is unlikely).
export interface EventsClient {
  // List raw events, or — when `filter.dimensions` / `interval` / `group_by`
  // are set — grouped/analytics rows plus grand-total `aggregations`.
  list<PS extends PaginationSelect = Record<never, never>>(
    options?: EventListOptions<PS> & RequestOptions,
  ): Promise<PyloEventListResult<PS>>;

  // Aggregate the event store. Identical in shape to `<entity>.aggregate`, and
  // returns the same `{ rows, total }` — the underlying endpoint's `data` /
  // `aggregations` envelope is normalized away. Fields are top-level columns or
  // dotted property paths; there is no schema to check them against.
  aggregate<
    const M extends Record<string, EventMetricInput>,
    const G extends readonly EventGroupByInput[] = [],
  >(
    options: EventAggregateOptions<M, G> & RequestOptions,
  ): Promise<AggregateResult<M, G>>;

  // How many events match.
  count(
    options?: {
      filter?: { query?: QueryInput[] };
      startTime?: string;
    } & RequestOptions,
  ): Promise<number>;

  // Infer the property paths (and JSON types) present across recent events.
  propertyKeys(
    options?: PyloEventPropertyKeysOptions & RequestOptions,
  ): Promise<PyloEventProperty[]>;

  // The most frequent distinct values of a single field, with their counts.
  fieldValues(
    field: string,
    options?: PyloEventFieldValuesOptions & RequestOptions,
  ): Promise<PyloEventFieldValue[]>;
}

// Reads the authenticated principal. `me` is a virtual entity — its shape comes
// from the generated schema like any other entity, so `select` and the result
// type work exactly as they do on `byId`, but it is reached through this
// dedicated endpoint because there is no `meById`. Takes no id: the server
// resolves the subject from the request's credentials.
export type Me<S> = "me" extends EntityName<S>
  ? <Sel extends SelectConstraint<S, "me" & EntityName<S>, Sel>>(
      options: ByIdOptions<S, "me" & EntityName<S>, Sel> & RequestOptions,
    ) => Promise<EntityResult<S, "me" & EntityName<S>, Sel>>
  : never;

// Keys the client reserves for itself. They shadow any entity of the same name.
type ReservedClientKey =
  | "ingestEvents"
  | "events"
  | "me"
  | "files"
  | "documents"
  | "realtime";

// Renders the tenant's document templates. Exposed as `client.documents`, a
// reserved key that shadows any entity of the same name.
//
// `T` is the generated template map — template key to the variables that
// template declares. Without a generated one it falls back to
// `DocumentTemplateMap`, which accepts any key and any variables.
export interface DocumentsClient<T> {
  // Renders `template`, stores the PDF, and resolves with the document row —
  // `media_id` is the file, for `files.getDownloadUrl`. Rendering is
  // synchronous, so a template the renderer chokes on rejects rather than
  // returning a failed row.
  //
  // The variables are checked against the template's own inputs: an entity
  // input takes the record's id, or an object that identifies one (`id` or
  // `_search_value`) whose other keys override the fetched fields for this
  // render.
  generate<K extends DocumentTemplateName<T>>(
    template: K,
    variables: T[K],
    options?: DocumentGenerateOptions & MutationRequestOptions,
  ): Promise<PyloRenderedDocument>;
}

// File upload/download. Pylo uploads are a two-step uploadUrl flow: `createUpload`
// returns `{ id, url }` (id = the future pyloMedia id, url = an expiring Pylo
// fileservice endpoint), then the bytes are POSTed to that url — see
// `./upload.ts`. Exposed as `client.files`, a reserved key that shadows any
// entity of the same name.
export interface FilesClient<S> {
  // Uploads a file and returns the new pyloMedia row's id. Pass
  // `entityRelationPath` to enforce the relation's mime/extension allowlists,
  // and `attachTo` to connect the file to a record in the same call.
  upload(
    source: UploadSource,
    options?: UploadOptions<S> & RequestOptions,
  ): Promise<PyloUploadedFile>;

  // Lower-level escape hatch: requests the upload URL without sending bytes
  // (e.g. to hand it to another process). It expires (~1h).
  createUploadUrl(
    options?: CreateUploadUrlOptions<S> & RequestOptions,
  ): Promise<UploadUrl>;

  // Creates a fresh download URL for a pyloMedia id. Private-file URLs expire
  // quickly (default ~5 minutes) — don't cache them.
  getDownloadUrl(id: string, options?: RequestOptions): Promise<string>;
}

// Every entity is reachable; what it carries depends on its endpoints. One with
// none left — a read-only report, say — still aggregates, since
// `entityInstanceAggregate` is keyed by entity name rather than generated per
// entity. `me` and the other reserved keys are excluded and defined below.
export type PyloClient<S, T = DocumentTemplateMap> = {
  [E in Exclude<EntityName<S>, ReservedClientKey>]: EntityClient<S, E>;
} & {
  ingestEvents: IngestEvents;
  events: EventsClient;
  me: Me<S>;
  files: FilesClient<S>;
  documents: DocumentsClient<T>;
  // The connection behind `<entity>.subscribe`, opened on first use.
  realtime: RealtimeClient;
};

export function resolveEndpoint(endpoint?: string): string {
  if (endpoint) return endpoint;
  // Browser and React Native bundles have no `process`, so reading it directly
  // throws a ReferenceError rather than yielding undefined.
  const fromEnv =
    typeof process !== "undefined"
      ? process.env["PYLO_GRAPHQL_ENDPOINT"]
      : undefined;
  return fromEnv ?? DEFAULT_GRAPHQL_ENDPOINT;
}

async function executeGraphQL<T>(
  endpoint: string,
  query: string,
  variables: Record<string, unknown>,
  auth: RequestAuth,
  headers?: Record<string, string>,
): Promise<T> {
  const credentials = await auth();

  const response = await graphqlRequest<T>(endpoint, query, variables, {
    ...credentials,
    getCredentials: auth,
    ...(headers !== undefined ? { headers } : {}),
  });

  if (hasErrors(response)) {
    const message = extractErrorMessage(response.errors) ?? "GraphQL request failed";
    throw new PyloError(message, response.errors);
  }

  if (!response.data) {
    throw new PyloError("No data returned from GraphQL request");
  }

  return response.data;
}

// The API is inconsistent about how it types metric values on the wire: `count`
// arrives as a JSON number, but `sum`/`avg`/`min`/`max` over a *custom* entity
// arrive as strings, because Postgres returns `numeric` as a string through PDO
// (e.g. "10.815217391304348"). System entities, whose fields are native columns,
// return numbers throughout. Callers shouldn't have to know which case they are
// in, so metric values are coerced here.
function coerceMetricValue(value: unknown): MetricValue {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return Number.isNaN(value) ? null : value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return null;
}

// Coerce only the keys we know are metrics — the aliases just sent — so
// breakdown values pass through exactly as received. That matters: a group key
// can legitimately be a numeric-looking string and must not be rewritten.
//
// Every requested alias is materialized, including ones the payload omits (the
// endpoint returns a null `aggregations` when it computed nothing). The result
// type promises a key per metric, so leaving one out would make that a lie.
function coerceMetrics(
  row: Record<string, unknown>,
  aliases: string[],
): Record<string, unknown> {
  const result: Record<string, unknown> = { ...row };
  for (const alias of aliases) {
    result[alias] = coerceMetricValue(result[alias]);
  }
  return result;
}

function metricAliases(options: { metrics?: unknown }): string[] {
  const metrics = options.metrics;
  if (!metrics || typeof metrics !== "object") return [];
  return Object.keys(metrics as Record<string, unknown>);
}

/**
 * Normalize an aggregate payload into the `{ rows, total }` both surfaces
 * return, coercing metric values to numbers. Exported because the React hooks
 * talk to the API route directly rather than through the client, and must not
 * re-implement the coercion.
 *
 * Entity payloads supply `rows` / `total`; event payloads supply `data` /
 * `aggregations` (pass them in that order).
 */
export function toAggregateResult(
  rows: unknown,
  total: unknown,
  options: { metrics?: unknown },
): { rows: unknown[]; total: Record<string, unknown> } {
  const aliases = metricAliases(options);
  return {
    rows: Array.isArray(rows)
      ? rows.map((row) => coerceMetrics((row ?? {}) as Record<string, unknown>, aliases))
      : [],
    total: coerceMetrics((total ?? {}) as Record<string, unknown>, aliases),
  };
}

async function runEntityAggregate(
  entityKey: string,
  endpoint: string,
  auth: RequestAuth,
  options: { metrics?: unknown } & RequestOptions,
  globalHeaders?: Record<string, string>,
): Promise<{ rows: unknown[]; total: Record<string, unknown> }> {
  const { query, variables } = buildEntityAggregateQuery(
    capitalize(entityKey),
    options as Record<string, unknown>,
  );

  const data = await executeGraphQL<
    Record<string, { rows: unknown; total: unknown } | null>
  >(endpoint, query, variables, auth, mergeHeaders(globalHeaders, options?.headers));

  const result = data["entityInstanceAggregate"];
  if (!result) {
    throw new PyloError("Unexpected response shape — missing entityInstanceAggregate");
  }

  return toAggregateResult(result.rows, result.total, options);
}

async function runEventAggregate(
  endpoint: string,
  auth: RequestAuth,
  options: { metrics?: unknown } & RequestOptions,
  globalHeaders?: Record<string, string>,
): Promise<{ rows: unknown[]; total: Record<string, unknown> }> {
  const { query, variables } = buildEventAggregateQuery(options as Record<string, unknown>);

  const data = await executeGraphQL<
    Record<string, { data: unknown; aggregations: unknown } | null>
  >(endpoint, query, variables, auth, mergeHeaders(globalHeaders, options?.headers));

  const result = data["pyloEventList"];
  if (!result) {
    throw new PyloError("Unexpected response shape — missing pyloEventList");
  }

  // `pyloEventList` names the grouped rows `data` and the grand total
  // `aggregations`; rename both so the two aggregate surfaces are identical to
  // callers. `aggregations` is null when the query ran without metrics.
  return toAggregateResult(result.data, result.aggregations, options);
}

// Builds every method, whatever the entity's capabilities say — the narrowing
// is a type-level gate, and there is nothing useful to do at runtime for a
// method the caller could not have reached in the first place.
function createEntityClient<S, E extends EntityName<S>>(
  entityKey: string,
  endpoint: string,
  auth: RequestAuth,
  getRealtime: () => RealtimeClient,
  globalHeaders?: Record<string, string>,
): FullEntityClient<S, E> & EntityAggregateApi<S, E> {
  return {
    subscribe(options, handlers) {
      return getRealtime().subscribe(entityKey, options, handlers);
    },

    async list(options) {
      const { query, variables } = buildListQuery(
        entityKey,
        options as unknown as Record<string, unknown>,
      );

      const data = await executeGraphQL<Record<string, { data: unknown[]; pagination?: PaginationData }>>(
        endpoint,
        query,
        variables,
        auth,
        mergeHeaders(globalHeaders, options?.headers),
      );

      const listKey = `${entityKey}List`;
      const result = data[listKey];
      if (!result) {
        throw new PyloError(`Unexpected response shape — missing ${listKey}`);
      }

      // Runtime returns raw data; type safety is at the generic layer
      return result as never;
    },

    async byId(id, options) {
      const { query, variables } = buildByIdQuery(
        entityKey,
        id,
        options as unknown as Record<string, unknown>,
      );

      const data = await executeGraphQL<Record<string, { data: unknown } | null>>(
        endpoint,
        query,
        variables,
        auth,
        mergeHeaders(globalHeaders, options?.headers),
      );

      const byIdKey = `${entityKey}ById`;
      const result = data[byIdKey];
      if (!result) return null as never;

      return result.data as never;
    },

    async aggregate(options) {
      const result = await runEntityAggregate(
        entityKey,
        endpoint,
        auth,
        options as { metrics?: unknown } & RequestOptions,
        globalHeaders,
      );

      return result as never;
    },

    async count(options) {
      const { total } = await runEntityAggregate(
        entityKey,
        endpoint,
        auth,
        {
          metrics: { count: "count" },
          ...(options?.query !== undefined ? { filter: { query: options.query } } : {}),
          ...(options?.headers !== undefined ? { headers: options.headers } : {}),
        },
        globalHeaders,
      );

      return (total["count"] as number | null) ?? 0;
    },

    async upsert(input, options) {
      const pascalName = capitalize(entityKey);

      const { query, variables, field } = buildUpsertMutation(
        entityKey,
        pascalName,
        input as Record<string, unknown>,
      );

      const data = await executeGraphQL<Record<string, { data: { id: string } }>>(
        endpoint,
        query,
        variables,
        auth,
        mergeHeaders(
          mergeHeaders(globalHeaders, options?.headers),
          flagsToHeaders(options ?? {}),
        ),
      );

      const result = data[field];
      if (!result) {
        throw new PyloError(`Unexpected response shape — missing ${field}`);
      }

      return result.data;
    },

    async bulkUpsert(inputs, options) {
      const pascalName = capitalize(entityKey);

      const { query, variables, field } = buildBulkUpsertMutation(
        entityKey,
        pascalName,
        inputs as Record<string, unknown>[],
      );

      const data = await executeGraphQL<Record<string, { data: { id: string }[] }>>(
        endpoint,
        query,
        variables,
        auth,
        mergeHeaders(
          mergeHeaders(globalHeaders, options?.headers),
          flagsToHeaders(options ?? {}),
        ),
      );

      const result = data[field];
      if (!result) {
        throw new PyloError(`Unexpected response shape — missing ${field}`);
      }

      return result.data;
    },

    async delete(ids, options) {
      const pascalName = capitalize(entityKey);

      const { query, variables } = buildDeleteMutation(
        entityKey,
        pascalName,
        ids,
      );

      const data = await executeGraphQL<Record<string, { data: { success: boolean } }>>(
        endpoint,
        query,
        variables,
        auth,
        mergeHeaders(
          mergeHeaders(globalHeaders, options?.headers),
          flagsToHeaders(options ?? {}),
        ),
      );

      const mutationKey = `delete${pascalName}`;
      const result = data[mutationKey];
      if (!result) {
        throw new PyloError(`Unexpected response shape — missing ${mutationKey}`);
      }

      return result.data;
    },
  };
}

function createIngestEvents(
  endpoint: string,
  auth: RequestAuth,
  globalHeaders?: Record<string, string>,
): IngestEvents {
  return async (events, options) => {
    const { query, variables } = buildIngestEventsMutation(events);

    const data = await executeGraphQL<Record<string, { data: PyloEvent[] }>>(
      endpoint,
      query,
      variables,
      auth,
      mergeHeaders(
        mergeHeaders(globalHeaders, options?.headers),
        flagsToHeaders(options ?? {}),
      ),
    );

    const result = data["ingestPyloEventData"];
    if (!result) {
      throw new PyloError("Unexpected response shape — missing ingestPyloEventData");
    }

    return result.data;
  };
}

function createEventsClient(
  endpoint: string,
  auth: RequestAuth,
  globalHeaders?: Record<string, string>,
): EventsClient {
  return {
    async list(options) {
      const { query, variables } = buildEventListQuery(options);

      const data = await executeGraphQL<Record<string, PyloEventListResult>>(
        endpoint,
        query,
        variables,
        auth,
        mergeHeaders(globalHeaders, options?.headers),
      );

      const result = data["pyloEventList"];
      if (!result) {
        throw new PyloError("Unexpected response shape — missing pyloEventList");
      }

      return result as never;
    },

    async aggregate(options) {
      const result = await runEventAggregate(
        endpoint,
        auth,
        options as { metrics?: unknown } & RequestOptions,
        globalHeaders,
      );

      return result as never;
    },

    async count(options) {
      const { total } = await runEventAggregate(
        endpoint,
        auth,
        {
          metrics: { count: "count" },
          ...(options?.filter !== undefined ? { filter: options.filter } : {}),
          ...(options?.startTime !== undefined ? { startTime: options.startTime } : {}),
          ...(options?.headers !== undefined ? { headers: options.headers } : {}),
        },
        globalHeaders,
      );

      return (total["count"] as number | null) ?? 0;
    },

    async propertyKeys(options) {
      const { query, variables } = buildEventPropertyKeysQuery(options);

      const data = await executeGraphQL<Record<string, PyloEventProperty[]>>(
        endpoint,
        query,
        variables,
        auth,
        mergeHeaders(globalHeaders, options?.headers),
      );

      return data["pyloEventPropertyKeys"] ?? [];
    },

    async fieldValues(field, options) {
      const { query, variables } = buildEventFieldValuesQuery(field, options);

      const data = await executeGraphQL<Record<string, PyloEventFieldValue[]>>(
        endpoint,
        query,
        variables,
        auth,
        mergeHeaders(globalHeaders, options?.headers),
      );

      return data["pyloEventFieldValues"] ?? [];
    },
  };
}

function createMe<S>(
  endpoint: string,
  auth: RequestAuth,
  globalHeaders?: Record<string, string>,
): Me<S> {
  const me = async (options: { select: unknown } & RequestOptions) => {
    const { query, variables } = buildMeQuery(
      options as unknown as Record<string, unknown>,
    );

    const data = await executeGraphQL<Record<string, unknown>>(
      endpoint,
      query,
      variables,
      auth,
      mergeHeaders(globalHeaders, options?.headers),
    );

    // Unlike `<entity>ById`, `me` is not wrapped in a `data` envelope.
    const result = data["me"];
    if (result === undefined || result === null) {
      throw new PyloError("Unexpected response shape — missing me");
    }

    return result;
  };

  return me as Me<S>;
}

function createFilesClient<S>(
  endpoint: string,
  auth: RequestAuth,
  globalHeaders?: Record<string, string>,
): FilesClient<S> {
  async function requestUploadUrl(
    input: CreateUploadInput | null,
    options?: RequestOptions,
  ): Promise<UploadUrl> {
    const data = await executeGraphQL<{ createUpload: UploadUrl }>(
      endpoint,
      CREATE_UPLOAD_MUTATION,
      { input },
      auth,
      mergeHeaders(globalHeaders, options?.headers),
    );

    const result = data.createUpload;
    if (!result) {
      throw new PyloError("Unexpected response shape — missing createUpload");
    }
    return result;
  }

  return {
    // `async` so a bad option combination surfaces as a rejection rather than
    // a synchronous throw from a Promise-returning method.
    async createUploadUrl(options?: CreateUploadUrlOptions<S> & RequestOptions) {
      return requestUploadUrl(buildCreateUploadInput(options), options);
    },

    async upload(source, options) {
      // Validate before touching the bytes so bad option combinations fail
      // without creating a pyloMedia row.
      const input = buildCreateUploadInput(options);
      const part = toUploadPart(source, options);
      const uploadUrl = await requestUploadUrl(input, options);

      await uploadToUrl(uploadUrl.url, part.part, part.fileName, options ?? {});

      if (options?.attachTo) {
        const { query, variables } = buildAttachMutation(
          options.entityRelationPath as string,
          uploadUrl.id,
          options.attachTo,
        );
        await executeGraphQL(
          endpoint,
          query,
          variables,
          auth,
          mergeHeaders(globalHeaders, options.headers),
        );
      }

      return {
        id: uploadUrl.id,
        fileName: part.fileName,
        mimeType: part.mimeType,
        size: part.size ?? 0,
      };
    },

    async getDownloadUrl(id, options) {
      const data = await executeGraphQL<{ createDownload: { id: string; url: string } }>(
        endpoint,
        CREATE_DOWNLOAD_MUTATION,
        { id },
        auth,
        mergeHeaders(globalHeaders, options?.headers),
      );

      const result = data.createDownload;
      if (!result) {
        throw new PyloError("Unexpected response shape — missing createDownload");
      }
      return result.url;
    },
  };
}

function createDocumentsClient<T>(
  endpoint: string,
  auth: RequestAuth,
  globalHeaders?: Record<string, string>,
): DocumentsClient<T> {
  return {
    async generate(template, variables, options) {
      const { query, variables: gqlVariables } = buildGenerateDocumentMutation(
        template,
        variables,
        options,
      );

      const data = await executeGraphQL<Record<string, PyloRenderedDocument | null>>(
        endpoint,
        query,
        gqlVariables,
        auth,
        mergeHeaders(
          mergeHeaders(globalHeaders, options?.headers),
          flagsToHeaders(options ?? {}),
        ),
      );

      const result = data["generateDocument"];
      if (!result) {
        throw new PyloError("Unexpected response shape — missing generateDocument");
      }

      return result;
    },
  };
}

export function createPyloClient<S, T = DocumentTemplateMap>(
  options: ClientOptions,
): PyloClient<S, T> {
  const endpoint = resolveEndpoint(options.endpoint);
  const auth: RequestAuth = async () => {
    const credentials = await options.auth();
    // One API key carries a whole integration's traffic; a signed-in user has a bucket of their own.
    return { ...credentials, rateLimit: options.rateLimit ?? (credentials.apiKey ? {} : false) };
  };
  const globalHeaders = options.headers;

  const ingestEvents = createIngestEvents(endpoint, auth, globalHeaders);
  const events = createEventsClient(endpoint, auth, globalHeaders);
  const me = createMe<S>(endpoint, auth, globalHeaders);
  const files = createFilesClient<S>(endpoint, auth, globalHeaders);
  const documents = createDocumentsClient<T>(endpoint, auth, globalHeaders);
  let realtime: RealtimeClient | undefined;
  const getRealtime = () =>
    (realtime ??= createRealtime({
      ...options.realtime,
      request: (query, variables) =>
        executeGraphQL(endpoint, query, variables, auth, globalHeaders),
      auth,
    }));

  return new Proxy({} as PyloClient<S, T>, {
    get(_target, prop) {
      if (typeof prop !== "string") return undefined;
      if (prop === "ingestEvents") return ingestEvents;
      if (prop === "events") {
        if (!options.legacyPagination) return events;
        return {
          ...events,
          list: (listOptions) => events.list(legacyEventListOptions(listOptions)),
        } satisfies EventsClient;
      }
      if (prop === "me") {
        if (!options.legacyPagination) return me;
        return ((meOptions) => me(legacyRowOptions(meOptions))) as Me<S>;
      }
      if (prop === "files") return files;
      if (prop === "documents") return documents;
      if (prop === "realtime") return getRealtime();
      const entity = createEntityClient<S, EntityName<S>>(prop, endpoint, auth, getRealtime, globalHeaders);
      if (!options.legacyPagination) return entity;
      return {
        ...entity,
        list: (listOptions) => entity.list(legacyListOptions(listOptions)),
        byId: (id, byIdOptions) => entity.byId(id, legacyRowOptions(byIdOptions)),
      } satisfies typeof entity;
    },
  });
}
