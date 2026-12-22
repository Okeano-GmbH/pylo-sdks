// @pylo/react — main entry point
// Re-exports shared types, SDK types, and PyloError from @pylo/core

import type {
  EntityName,
  EntitySelect,
  EntityResult,
} from "@pylo/core";
import type { SocialProvider } from "@pylo/auth";
import { usePyloAuth as usePyloAuthUntyped } from "./provider.js";
import type { PyloAuth } from "./provider.js";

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
  RequestOptions,
  MutationRequestOptions,
  IngestEvents,
  Me,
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
  EntityAggregateApi,
  FilesClient,
  UploadUrl,
  UploadProgress,
  UploadSource,
  UploadOptions,
  CreateUploadUrlOptions,
  CreateUploadInput,
  UploadAttachTarget,
  PyloUploadedFile,
  EntityRelationPath,
} from "@pylo/core";

export { PyloError } from "@pylo/core";

/**
 * Augmentable registry that pins the schema type for the `PyloSelect` /
 * `PyloResult` helpers. Generated code augments it, e.g.:
 *
 *   declare module "@pylo/react" {
 *     interface PyloRegister { schema: PyloSchema }
 *   }
 *
 * With no augmentation the helpers fall back to an untyped (`any`) schema.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface PyloRegister {}

export type RegisteredSchema = PyloRegister extends { schema: infer S }
  ? S
  : any;

/**
 * Entity keys available on the registered schema — e.g. `"contact"`. Use as the
 * type parameter for {@link PyloSelect} / {@link PyloResult}.
 */
export type PyloEntity = EntityName<RegisteredSchema>;

/**
 * A reusable, type-safe selection for one entity on the registered schema.
 * Lets you define what to fetch once and reuse it across hooks.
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
 * const { data } = usePyloList("contact", { select: contactSelect });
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

/** Providers `loginWith` accepts. Codegen narrows it to those enabled for the app. */
export type RegisteredSocialProvider = PyloRegister extends {
  socialProvider: infer P extends string;
}
  ? P
  : SocialProvider;

/** Return URLs `loginWith` accepts. Codegen narrows it to the app's allowlist. */
export type RegisteredSocialReturnUrl = PyloRegister extends {
  socialReturnUrl: infer U extends string;
}
  ? U
  : string;

export const usePyloAuth = usePyloAuthUntyped as () => PyloAuth<
  RegisteredSocialProvider,
  RegisteredSocialReturnUrl
>;

export { PyloProvider, usePyloClient, usePyloRealtime, usePyloTransport } from "./provider.js";
export type { PyloProviderProps, PyloAuth, LiveRealtime } from "./provider.js";
export type { OpenAuthSession, SocialLogin, SocialLoginResult } from "./session/social.js";
export { createLocalStorageAdapter, createMemoryStorage } from "./session/storage.js";
export type { PyloStorage } from "./session/storage.js";
export { createSessionStore } from "./session/store.js";
export type {
  SessionState,
  SessionStatus,
  SessionStore,
  SessionStoreOptions,
} from "./session/store.js";
export { createDirectTransport } from "./transport.js";
export type { Transport, DirectTransportOptions } from "./transport.js";
export { createPyloHooks } from "./hooks.js";
export type {
  ListHookResult,
  InfiniteListOptions,
  LiveOption,
  QueryHookOptions,
  InfiniteQueryHookOptions,
  ListQueryData,
  InfiniteListPage,
  UploadHookOptions,
  StartUploadOptions,
  UploadHookResult,
} from "./hooks.js";
export type { PyloUser, AuthResult, HandoffCrypto, SocialProvider } from "@pylo/auth";
