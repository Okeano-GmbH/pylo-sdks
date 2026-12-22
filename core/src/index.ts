// Shared types
export type {
  QueryOperator,
  SortOrder,
  QueryInputCondition,
  QueryInput,
  SortInput,
  FilterInput,
  PaginationInput,
  PaginationData,
  PaginationSelect,
  SelectedPagination,
  WithPagination,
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
} from "./shared-types.js";

// SDK type system
export type {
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
  ListSelect,
  ListSelectConstraint,
  ListOptions,
  ByIdOptions,
  ListResult,
  SubscribeOptions,
  RequestOptions,
  MutationRequestOptions,
  FieldName,
  NumericFieldName,
  AggregateMetricInput,
  AggregateGroupByInput,
  AggregateOptions,
} from "./types.js";

// Query & mutation builders
export {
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
export {
  buildUpsertMutation,
  buildBulkUpsertMutation,
  buildDeleteMutation,
  buildIngestEventsMutation,
  buildSubscriptionMutation,
  buildDeleteSubscriptionMutation,
} from "./mutation-builder.js";

// Realtime
export { createRealtime } from "./realtime.js";
export type {
  RealtimeClient,
  RealtimeEvent,
  RealtimeEventKind,
  RealtimeHandlers,
  RealtimeOptions,
  RealtimeStatus,
  RealtimeSubscribeOptions,
  RealtimeSubscription,
  WebSocketConstructor,
} from "./realtime.js";

// File upload
export {
  CREATE_UPLOAD_MUTATION,
  CREATE_DOWNLOAD_MUTATION,
  toUploadPart,
  uploadToUrl,
  isUploadFileRef,
  splitEntityRelationPath,
  normalizeEntityRelationPath,
  buildCreateUploadInput,
  buildAttachMutation,
} from "./upload.js";
export type {
  UploadUrl,
  UploadProgress,
  UploadSource,
  UploadFileRef,
  UploadPart,
  UploadOptions,
  CreateUploadUrlOptions,
  CreateUploadInput,
  UploadAttachTarget,
  PyloUploadedFile,
  EntityRelationPath,
} from "./upload.js";

// Documents
export { buildGenerateDocumentMutation } from "./documents.js";
export type {
  DocumentGenerateOptions,
  DocumentPageOptions,
  DocumentTemplateMap,
  DocumentTemplateName,
  DocumentVariables,
  PyloRenderedDocument,
} from "./documents.js";

// Header utilities
export { mergeHeaders, extractHttpStatus } from "@pylo/auth";

export { graphqlRequest } from "./rate-limit.js";
export type { GraphQLRequestOptions } from "./rate-limit.js";

// Client
export {
  PyloError,
  createPyloClient,
  resolveEndpoint,
  toAggregateResult,
  flagsToHeaders,
  PYLO_DRY_RUN_HEADER,
  PYLO_DO_NOT_TRIGGER_FLOWS_HEADER,
} from "./client.js";

export type {
  AuthProvider,
  ClientOptions,
  RateLimitOptions,
  EntityClient,
  EntityAggregateApi,
  IngestEvents,
  EventsClient,
  Me,
  FilesClient,
  DocumentsClient,
  PyloClient,
} from "./client.js";

// Codegen types only (import defineConfig from "@pylo/core/codegen")
export type { PyloConfig } from "./codegen/index.js";
