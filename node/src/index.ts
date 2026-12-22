import { createPyloClient, PyloError } from "@pylo/core";
import type {
  AuthProvider,
  ClientOptions,
  PyloClient,
  DocumentTemplateMap,
  DocumentTemplateName,
  DocumentVariables,
  EntityName,
  EntitySelect,
  EntityResult,
} from "@pylo/core";

type TokenSource = string | (() => string | Promise<string>);

type NodeClientCredentials =
  | { apiKey: string; token?: never }
  | { token: TokenSource; apiKey?: never };

type NodeClientOptions = NodeClientCredentials & {
  endpoint?: string;
  headers?: Record<string, string>;
  /** How requests wait on a 429. On by default, `false` throws the 429 at once. */
  rateLimit?: ClientOptions["rateLimit"];
  // `subscribe` needs a WebSocket; Node before 22 has none built in.
  realtime?: { WebSocket?: NonNullable<ClientOptions["realtime"]>["WebSocket"] };
  /**
   * Fetch every pagination field when a select has no `_pagination`, as before 0.7.0.
   * @deprecated Temporary, for migrating to `_pagination`. The result types don't include these fields.
   */
  legacyPagination?: boolean;
};

// A JS caller can bypass the union, so the credential is checked at runtime too.
function resolveAuth(options: NodeClientOptions): AuthProvider {
  const token: TokenSource | undefined = options.token;
  if (token !== undefined) {
    return async () => ({
      token: typeof token === "function" ? await token() : token,
    });
  }

  const apiKey: string | undefined = options.apiKey;
  if (apiKey !== undefined) {
    return async () => ({ apiKey });
  }

  throw new PyloError("createPyloNode requires either `apiKey` or `token`");
}

export function createPyloNode<S, T = RegisteredDocumentTemplates>(
  options: NodeClientOptions,
): PyloClient<S, T> {
  return createPyloClient<S, T>({
    ...(options.endpoint !== undefined ? { endpoint: options.endpoint } : {}),
    auth: resolveAuth(options),
    ...(options.headers !== undefined ? { headers: options.headers } : {}),
    rateLimit: options.rateLimit ?? {},
    ...(options.realtime?.WebSocket !== undefined
      ? { realtime: { WebSocket: options.realtime.WebSocket } }
      : {}),
    ...(options.legacyPagination !== undefined ? { legacyPagination: options.legacyPagination } : {}),
  });
}

/**
 * Augmentable registry that lets a host pin the schema type for the injected
 * `pylo` client. Generated code augments it, e.g.:
 *
 *   declare module "@pylo/node" {
 *     interface PyloRegister {
 *       schema: PyloSchema
 *       documentTemplates: PyloDocumentTemplates
 *     }
 *   }
 *
 * With no augmentation the client falls back to an untyped (`any`) schema.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface PyloRegister {}

export type RegisteredSchema = PyloRegister extends { schema: infer S }
  ? S
  : any;

/**
 * The generated document-template map, when codegen registered one. Without it
 * `documents.generate` stays loosely typed rather than rejecting every key —
 * a tenant whose backend has no templates yet must still be able to compile.
 */
export type RegisteredDocumentTemplates = PyloRegister extends {
  documentTemplates: infer T;
}
  ? T
  : DocumentTemplateMap;

/** The `key` of a document template on the registered map. */
export type PyloDocumentTemplate = DocumentTemplateName<RegisteredDocumentTemplates>;

/**
 * The variables one template renders with:
 *
 * ```ts
 * type Vars = PyloDocumentVariables<"einwilligung-optik">;
 * ```
 */
export type PyloDocumentVariables<K extends PyloDocumentTemplate> =
  DocumentVariables<RegisteredDocumentTemplates, K>;

/**
 * Entity keys available on the registered schema — e.g. `"contact"`. Use as the
 * type parameter for {@link PyloSelect} / {@link PyloResult}.
 */
export type PyloEntity = EntityName<RegisteredSchema>;

/**
 * A reusable, type-safe selection for one entity on the registered schema.
 * Lets you define what to fetch once and reuse it across calls.
 *
 * Declare the selection with `satisfies` (not a plain `: PyloSelect<…>`
 * annotation) so the exact set of selected fields is preserved — that's what
 * keeps {@link PyloResult} precise:
 *
 * ```ts
 * const contactSelect = {
 *   name: true,
 *   email: true,
 *   company: { select: { name: true } },
 * } satisfies PyloSelect<"contact">;
 *
 * const { data } = await pylo.contact.list({ select: contactSelect });
 * type Contact = PyloResult<"contact", typeof contactSelect>;
 * ```
 */
export type PyloSelect<E extends PyloEntity> = EntitySelect<RegisteredSchema, E>;

/**
 * The row type returned for a given entity and selection. Pair with
 * `typeof <yourSelect>` (see {@link PyloSelect}) for an exact result type.
 */
export type PyloResult<
  E extends PyloEntity,
  Sel extends PyloSelect<E>,
> = EntityResult<RegisteredSchema, E, Sel>;

/**
 * Zero-config client for environments that inject a ready-made client onto
 * `globalThis.__PYLO_FLOW_CLIENT__` — e.g. the Pylo flow worker, which builds
 * the client from the flow's API key and the customer's schema before running
 * an action. Property access is forwarded to the current global client at
 * access time, so a worker reused across customers always sees the live one.
 */
// An action finishes long before events arrive, and an open socket would keep
// the worker busy.
const FLOW_SUBSCRIBE_ERROR =
  "Subscriptions are not available inside a flow action. Trigger the flow on the entity event instead.";

export const pylo: PyloClient<RegisteredSchema, RegisteredDocumentTemplates> = new Proxy(
  {} as PyloClient<RegisteredSchema, RegisteredDocumentTemplates>,
  {
    get(_target, prop) {
      const client = (globalThis as Record<string, unknown>)[
        "__PYLO_FLOW_CLIENT__"
      ] as Record<string | symbol, unknown> | undefined;
      if (!client) {
        throw new Error(
          "Pylo flow client unavailable (globalThis.__PYLO_FLOW_CLIENT__ is unset). `pylo` is only usable inside a Pylo flow action.",
        );
      }
      if (prop === "realtime") throw new PyloError(FLOW_SUBSCRIBE_ERROR);
      const value = client[prop];
      if ((typeof value !== "object" && typeof value !== "function") || value === null) {
        return value;
      }
      return new Proxy(value, {
        get(target, key) {
          if (key === "subscribe") throw new PyloError(FLOW_SUBSCRIBE_ERROR);
          return (target as Record<string | symbol, unknown>)[key];
        },
      });
    },
  },
);

// Re-export all types from @pylo/core
export type {
  QueryOperator,
  SortOrder,
  QueryInputCondition,
  QueryInput,
  SortInput,
  FilterInput,
  PaginationInput,
  PaginationData,
  SearchValueInput,
  PyloEvent,
  PyloEventInput,
  AggregateFunction,
  AggregateInput,
  TimeBucketInput,
  DimensionInput,
  EventListFilterInput,
  EventListOptions,
  PyloEventListResult,
  PyloEventProperty,
  PyloEventFieldValue,
  PyloEventPropertyKeysOptions,
  PyloEventFieldValuesOptions,
  EntityName,
  CallableEntityName,
  VirtualEntityName,
  SystemEntityName,
  EntityCapability,
  EntityNameWith,
  EntityMethodName,
  HasCapability,
  EntityFields,
  EntityRelations,
  EntitySelect,
  EntityResult,
  UpsertInput,
  NoExcess,
  SelectConstraint,
  ListOptions,
  ByIdOptions,
  ListResult,
  SubscribeOptions,
  RealtimeClient,
  RealtimeEvent,
  RealtimeEventKind,
  RealtimeHandlers,
  RealtimeStatus,
  RealtimeSubscription,
  WebSocketConstructor,
  RequestOptions,
  MutationRequestOptions,
  AuthProvider,
  ClientOptions,
  EntityClient,
  EntityAggregateApi,
  IngestEvents,
  EventsClient,
  Me,
  FilesClient,
  DocumentsClient,
  DocumentGenerateOptions,
  DocumentPageOptions,
  DocumentTemplateMap,
  DocumentTemplateName,
  DocumentVariables,
  PyloRenderedDocument,
  UploadUrl,
  UploadProgress,
  UploadSource,
  UploadOptions,
  CreateUploadUrlOptions,
  CreateUploadInput,
  UploadAttachTarget,
  PyloUploadedFile,
  EntityRelationPath,
  PyloClient,
  MetricValue,
  DimensionValue,
  AggregateInterval,
  AggregateIntervalUnit,
  RowKeyOf,
  AggregateSortKey,
  AggregateSortInput,
  AggregateFilterInput,
  AggregateTotal,
  AggregateRow,
  AggregateRows,
  AggregateResult,
  EventMetricInput,
  EventGroupByInput,
  EventAggregateOptions,
  FieldName,
  NumericFieldName,
  AggregateMetricInput,
  AggregateGroupByInput,
  AggregateOptions,
} from "@pylo/core";

export { PyloError } from "@pylo/core";

export { graphqlRequest, extractHttpStatus } from "@pylo/core";
export type { GraphQLRequestOptions, RateLimitOptions } from "@pylo/core";
