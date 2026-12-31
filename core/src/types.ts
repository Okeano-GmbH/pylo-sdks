// Core type system — conditional types that power the SDK's type safety.

import type {
  AggregateFilterInput,
  AggregateInterval,
  FilterInput,
  PaginationInput,
  PaginationSelect,
  WithPagination,
} from "./shared-types.js";

// Extract entity key strings from a PyloSchema
export type EntityName<S> = string & keyof S;

// Entities with no `entity_instances` rows behind them — codegen marks them
// `virtual: true` from `is_virtual`. Their shape stays in the schema so
// `select` and `EntityResult` still work (and so relations can point at them),
// but they are read through their own endpoints (`client.me()`,
// `client.events`) rather than the generic ones.
export type VirtualEntityName<S> = {
  [E in EntityName<S>]: S[E] extends { virtual: true } ? E : never;
}[EntityName<S>];

// Pylo-internal entities (`PyloUser`, `PyloMedia`, …), marked `system: true`.
// They are ordinary callables — what sets them apart is that their fields live
// in native columns rather than `entity_field_instances`.
export type SystemEntityName<S> = {
  [E in EntityName<S>]: S[E] extends { system: true } ? E : never;
}[EntityName<S>];

// The generic endpoints an entity can expose. Aggregation is not among them:
// `entityInstanceAggregate` takes the entity name rather than being generated
// per entity, so it works even where nothing else does.
export type EntityCapability =
  | "list"
  | "byId"
  | "create"
  | "update"
  | "bulkUpsert"
  | "delete";

// What codegen recorded for this entity. A schema generated before capabilities
// existed declares none, and is read as "everything the entity is not barred
// from" — the behaviour the SDK had when it could not ask.
type DeclaredCapabilities<S, E extends EntityName<S>> = S[E] extends {
  capabilities: infer C;
}
  ? C
  : S[E] extends { virtual: true }
    ? never
    : EntityCapability;

// Whether the entity has *any* of the given endpoints. A union asks an "either"
// question — `HasCapability<S, E, 'create' | 'update'>` is what makes `upsert`
// reachable, since without an id it creates and with one it updates.
export type HasCapability<
  S,
  E extends EntityName<S>,
  C extends EntityCapability,
> = [Extract<DeclaredCapabilities<S, E>, C>] extends [never] ? false : true;

// Entity keys that expose the given endpoint, for constraining a call site to
// the entities it can actually be used with.
export type EntityNameWith<S, C extends EntityCapability> = {
  [E in EntityName<S>]: HasCapability<S, E, C> extends true ? E : never;
}[EntityName<S>];

// Entity keys with at least one endpoint. Everything else is aggregate-only.
export type CallableEntityName<S> = EntityNameWith<S, EntityCapability>;

// The client methods an entity exposes, as a union of their names.
export type EntityMethodName<S, E extends EntityName<S>> =
  | (HasCapability<S, E, "list"> extends true ? "list" | "subscribe" : never)
  | (HasCapability<S, E, "byId"> extends true ? "byId" : never)
  | (HasCapability<S, E, "create" | "update"> extends true ? "upsert" : never)
  | (HasCapability<S, E, "bulkUpsert"> extends true ? "bulkUpsert" : never)
  | (HasCapability<S, E, "delete"> extends true ? "delete" : never);

// Extract the scalar fields record for an entity
export type EntityFields<S, E extends EntityName<S>> = S[E] extends {
  fields: infer F;
}
  ? F
  : never;

// Extract the relations record for an entity
export type EntityRelations<S, E extends EntityName<S>> = S[E] extends {
  relations: infer R;
}
  ? R
  : never;

// The payload `upsert` takes. The update input is the wider of the two — it
// carries the identifiers on top of the same body — so it wins where both
// exist; an entity that can only be created falls back to its create input.
export type UpsertInput<S, E extends EntityName<S>> = S[E] extends {
  updateInput: infer U;
}
  ? U
  : S[E] extends { createInput: infer C }
    ? C
    : Record<string, unknown>;

// Helper: remove keys whose value is `never`
type OmitNever<T> = {
  [K in keyof T as T[K] extends never ? never : K]: T[K];
};

// Valid select shape for an entity. Relations must be selected explicitly —
// there is no `true` "expand all fields" shortcut.
// Scalar fields → `true`
// hasOne relations → `{ select, filter? }`
// hasMany relations → `{ select, filter?, pagination? }`, where `select` may
//   also hold `_pagination`
export type EntitySelect<S, E extends EntityName<S>> = OmitNever<{
  [K in keyof EntityFields<S, E>]?: true;
}> &
  {
    [K in keyof EntityRelations<S, E>]?: EntityRelations<
      S,
      E
    >[K] extends { type: "hasOne"; entity: infer Target }
      ? Target extends EntityName<S>
        ? {
            select: EntitySelect<S, Target>;
            filter?: FilterInput;
          }
        : never
      : EntityRelations<S, E>[K] extends {
            type: "hasMany";
            entity: infer Target;
          }
        ? Target extends EntityName<S>
          ? {
              select: ListSelect<S, Target>;
              filter?: FilterInput;
              pagination?: PaginationInput;
            }
          : never
        : never;
  };

// The select of a list: entity fields plus `_pagination`, the fields of the
// list's `pagination` block. The `_` prefix is reserved, so it can't name a field.
export type ListSelect<S, E extends EntityName<S>> = EntitySelect<S, E> & {
  _pagination?: PaginationSelect;
};

// Compute return type from a select object.
// - Scalar field with `true` → field's type from schema
// - hasOne relation → `{ data: TargetResult } | null`
// - hasMany relation → `{ data: TargetResult[] }`, plus the `pagination` fields
//   its `_pagination` asked for
export type EntityResult<
  S,
  E extends EntityName<S>,
  Select extends EntitySelect<S, E>,
> = Select extends EntitySelect<S, E>
  ? OmitNever<ScalarResult<S, E, Select> & RelationResult<S, E, Select>>
  : EntityFields<S, E>;

// Compute scalar fields from select
type ScalarResult<
  S,
  E extends EntityName<S>,
  Select extends EntitySelect<S, E>,
> = {
  [K in keyof Select &
    keyof EntityFields<S, E>]: Select[K] extends true
    ? EntityFields<S, E>[K]
    : never;
};

// Compute relation fields from select. Relations are always explicit objects
// `{ select, … }`.
type RelationResult<
  S,
  E extends EntityName<S>,
  Select extends EntitySelect<S, E>,
> = {
  [K in keyof Select &
    keyof EntityRelations<S, E>]: EntityRelations<S, E>[K] extends {
    type: "hasOne";
    entity: infer Target;
  }
    ? Target extends EntityName<S>
      ? Select[K] extends { select: infer SubSelect }
        ? SubSelect extends EntitySelect<S, Target>
          ? {
              data: EntityResult<S, Target, SubSelect>;
            } | null
          : never
        : never
      : never
    : EntityRelations<S, E>[K] extends {
          type: "hasMany";
          entity: infer Target;
        }
      ? Target extends EntityName<S>
        ? Select[K] extends { select: infer SubSelect }
          ? SubSelect extends EntitySelect<S, Target>
            ? {
                data: Array<EntityResult<S, Target, SubSelect>>;
              } & WithPagination<SubSelect>
            : never
          : never
        : never
      : never;
};

// Rejects unknown keys. Belongs in a type parameter's *constraint*, never as the
// declared type of `select` — an intersection there becomes the only inference
// site for `Sel`, and reverse-mapping it drops relations that carry `filter` or
// `pagination` from `EntityResult`.
export type NoExcess<Sel, Valid> = Record<Exclude<keyof Sel, keyof Valid>, never>;

export type SelectConstraint<S, E extends EntityName<S>, Sel> = EntitySelect<
  S,
  E
> &
  NoExcess<Sel, EntitySelect<S, E>>;

export type ListSelectConstraint<S, E extends EntityName<S>, Sel> = ListSelect<S, E> &
  NoExcess<Sel, ListSelect<S, E>>;

// Options for list queries. `select` is required — there is no implicit
// "all fields" default.
export type ListOptions<
  S,
  E extends EntityName<S>,
  Sel extends ListSelect<S, E>,
> = {
  select: Sel;
  filter?: FilterInput;
  pagination?: PaginationInput;
};

// Options for byId queries. `select` is required.
export type ByIdOptions<
  S,
  E extends EntityName<S>,
  Sel extends EntitySelect<S, E>,
> = {
  select: Sel;
};

// Options for subscribe. Relation `filter`/`pagination` inside `select` are
// fixed when the subscription registers.
export type SubscribeOptions<
  S,
  E extends EntityName<S>,
  Sel extends EntitySelect<S, E>,
> = {
  select: Sel;
  filter?: FilterInput | undefined;
  // Defaults to all three.
  on?: readonly ("create" | "update" | "delete")[] | undefined;
};

export type ListResult<T, Sel = unknown> = { data: T[] } & WithPagination<Sel>;

// Transport-level options for individual operations
export interface RequestOptions {
  headers?: Record<string, string>;
}

//
// Aggregates — the entity-specific half
//
// The schema-free shapes (metrics-by-alias, `groupBy`, the result types) live in
// `shared-types.ts` and are used by both stores. What differs for entities is
// that a generated `PyloSchema` is available, so field names and the numeric
// guard can be checked at compile time instead of round-tripping to a 400.

// Fields addressable by name on an entity.
export type FieldName<S, E extends EntityName<S>> = keyof EntityFields<S, E> & string;

// Fields `sum`/`avg`/`min`/`max` accept — the backend rejects anything
// non-numeric ("Cannot apply `sum` to non-numeric field `comment` … (type: text)").
//
// `integer_id` is excluded on custom entities: it is a native column on
// `entity_instances`, but a custom entity's field values are read out of
// `entity_field_instances`, so a metric over it resolves to NULL — silently, with
// no error. System entities keep every field in native columns, so there it is a
// real metric and stays offered.
export type NumericFieldName<S, E extends EntityName<S>> = Exclude<
  {
    [K in keyof EntityFields<S, E>]: NonNullable<EntityFields<S, E>[K]> extends number
      ? K
      : never;
  }[keyof EntityFields<S, E>] &
    string,
  E extends SystemEntityName<S> ? never : "integer_id"
>;

// One metric. `"count"` is shorthand for counting rows; `{ count: field }` counts
// that field's distinct values, and with `distinct: false` the rows that have a
// value in it.
export type AggregateMetricInput<S, E extends EntityName<S>> =
  | "count"
  | { count: FieldName<S, E> | "*"; distinct?: boolean }
  | { sum: NumericFieldName<S, E> }
  | { avg: NumericFieldName<S, E> }
  | { min: NumericFieldName<S, E> }
  | { max: NumericFieldName<S, E> };

// One breakdown axis. A plain string groups by that field — dotted relation
// paths ("device_type.name", multi-hop) are supported by the backend but can't be
// enumerated from the schema, so `string & {}` keeps them legal without losing
// autocomplete on direct fields. An object is a time bucket.
//
// `timeBucket.field` can't be narrowed to datetime fields: codegen maps
// DATE/DATETIME/TIME to `string`, indistinguishable from TEXT. The backend
// validates it and errors clearly.
export type AggregateGroupByInput<S, E extends EntityName<S>> =
  | FieldName<S, E>
  | (string & {})
  | {
      field: FieldName<S, E> | (string & {});
      interval: AggregateInterval;
      timezone?: string;
    };

export interface AggregateOptions<
  S,
  E extends EntityName<S>,
  M extends Record<string, AggregateMetricInput<S, E>>,
  G extends readonly AggregateGroupByInput<S, E>[],
> {
  metrics: M;
  groupBy?: G;
  filter?: AggregateFilterInput<M, G>;
  // Cap on returned grouped rows (after sort). No effect on `total`.
  limit?: number;
}

// Mutation-only transport options. Mutations accept the same `headers` as
// reads, plus typed flags that map to Pylo-specific request headers:
// - `dryRun: true`     → `pylo-dry-run: 1`              (backend rolls back the transaction)
// - `doNotTriggerFlows: true` → `pylo-do-not-trigger-flow: 1` (suppresses downstream automation flows)
export interface MutationRequestOptions extends RequestOptions {
  dryRun?: boolean;
  doNotTriggerFlows?: boolean;
}
