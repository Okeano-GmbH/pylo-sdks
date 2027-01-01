# @pylo/nextjs

## 0.13.1

### Patch Changes

- Updated dependencies [c309096]
  - @pylo/auth@0.5.0
  - @pylo/auth-nextjs@0.3.0
  - @pylo/react@0.14.0
  - @pylo/core@0.17.1

## 0.13.0

### Minor Changes

- 9346ab7: A `count` metric takes `distinct`, for entities and events. `{ count: "customer_id" }` counts different values, `{ count: "customer_id", distinct: false }` counts the rows that have one. On events, Pylo used to count every event for `{ count: field }`; it now counts different values there too.

### Patch Changes

- Updated dependencies [9346ab7]
  - @pylo/core@0.17.0
  - @pylo/react@0.13.0

## 0.12.1

### Patch Changes

- Updated dependencies [ae23790]
  - @pylo/auth@0.4.0
  - @pylo/core@0.16.0
  - @pylo/auth-nextjs@0.2.5
  - @pylo/react@0.12.1

## 0.12.0

### Minor Changes

- 294d0aa: Read hooks take TanStack Query options next to their own, as the mutation hooks already do: `enabled`, `staleTime`, `refetchInterval`, `placeholderData` and the rest.
  
  ```ts
  usePyloList("contact", { select: { name: true }, enabled: isOpen, staleTime: 60_000 });
  ```
  
  `queryKey`, `queryFn` and TanStack's `select` stay with the hook, since `select` is the Pylo field selection. `usePyloById`, `usePyloFileUrl` and `usePyloEventFieldValues` still wait for their id or field when `enabled` is true. With `enabled: false`, `live` opens no subscription.
  
  `usePyloList` returns TanStack's other result fields too, such as `isFetching`, `isPlaceholderData` and `isSuccess`. `data` is still the array of rows.
- c934d18: Requests with an API key wait out a 429 instead of failing. The client reads `Retry-After`, holds the request and every other request with the same credential in the process, and resends once the window resets. After `maxWaitMs` (120 s by default) it gives up and throws the 429 as before. The API rejects a throttled request before running it, so a resent mutation is applied once.
  
  ```ts
  createPyloNode({ apiKey, rateLimit: { maxWaitMs: 180_000, priority: 1 } });
  createPyloNode({ apiKey, rateLimit: false }); // throw the 429 at once, as before
  ```
  
  Waiting requests are released highest `priority` first. With a token function, the token is read again after the wait, so one refreshed meanwhile is used.
  
  `createPyloNode` waits with a token too. `createPyloClient` and `createPyloServer` wait by default only with an API key, so requests of a signed-in user still fail fast. `graphqlRequest` waits only when `rateLimit` is set, so login and token refresh never do.

### Patch Changes

- Updated dependencies [9b69212]
- Updated dependencies [294d0aa]
- Updated dependencies [c934d18]
  - @pylo/core@0.15.0
  - @pylo/react@0.12.0
  - @pylo/auth@0.3.0
  - @pylo/auth-nextjs@0.2.4

## 0.11.0

### Minor Changes

- 7468e9c: `pylo generate` writes a pointer to Pylo's Design Guide into `AGENTS.md`, and into `CLAUDE.md` when one exists, so coding agents read how to build on Pylo before they rebuild permissions or computed values in app code. The block sits between `pylo-agent-rules` markers and is updated in place; the rest of the file is left alone. Set `agentRules: false` in `pylo.config.ts` to turn it off.

### Patch Changes

- Updated dependencies [7468e9c]
  - @pylo/core@0.14.0
  - @pylo/react@0.11.4

## 0.10.1

### Patch Changes

- Updated dependencies [07fbf8e]
  - @pylo/auth-nextjs@0.2.3

## 0.10.0

### Minor Changes

- a3ee60f: Hook requests that fail now throw a `PyloError` that carries `httpStatus` and the API's `code`, so an app can tell an ended session apart from other errors without matching on the message. `isPyloUnauthorized(error)` does that check. `createApiRouteTransport` and `fetchWsToken` are exported from `@pylo/nextjs/hooks` for apps that build their own provider or realtime connection.

## 0.9.4

### Patch Changes

- Updated dependencies [099bcd0]
  - @pylo/auth@0.2.1
  - @pylo/auth-nextjs@0.2.2
  - @pylo/core@0.13.1
  - @pylo/react@0.11.3

## 0.9.3

### Patch Changes

- f7389bf: `createPyloApiRoute` answers 401 when Pylo rejects the session's token, instead of 200. Clients branch on that status to send the user back to login, so a rejected token had looked like an ordinary GraphQL error.

## 0.9.2

### Patch Changes

- Updated dependencies [0355e4a]
  - @pylo/core@0.13.0
  - @pylo/react@0.11.2

## 0.9.1

### Patch Changes

- Updated dependencies [fe94efc]
  - @pylo/react@0.11.1

## 0.9.0

### Minor Changes

- 8a4d39b: `client.<entity>.subscribe({ select, filter }, { onEvent, onResync, onError })` streams creates, updates and deletes of the matching rows over one shared websocket. Each event carries the row under `select`, or `removed: true` when the row was deleted or left the filter. Identical subscriptions share one server registration; the connection reconnects, re-registers and calls `onResync` on its own, and a dropped subscription is deleted server-side. `client.realtime` exposes `isLive(entity)`, `getStatus()`, `wake()` and `close()`, and `createRealtime` builds the same connection on a custom transport.
  
  `createPyloNode` takes `realtime: { WebSocket }` for Node before 22, which has no global WebSocket. Subscribing through the injected flow-action client throws, because an action ends before events arrive.
  
  `usePyloList`, `usePyloInfiniteList` and `usePyloById` take `live: true`: updates and removals are patched into the cache, and anything the cache can't place correctly (a row entering the filter, a changed sort field, a create under a non-newest-first sort) triggers a background refetch. Mutation hooks skip refetching queries a live hook keeps current. `usePyloSubscription` calls a handler per event without touching the cache. With request headers set, events only trigger refetches, since the server can't apply headers to the event projection.
  
  `@pylo/expo` checks the connection when the app returns to the foreground. `@pylo/nextjs` adds `createPyloWsTokenRoute`, mounted at `/api/pylo/ws-token` by default, which the browser's socket authenticates through.

### Patch Changes

- Updated dependencies [8a4d39b]
  - @pylo/core@0.12.0
  - @pylo/react@0.11.0

## 0.8.1

### Patch Changes

- Updated dependencies [2ff9c05]
  - @pylo/core@0.11.0
  - @pylo/react@0.10.1

## 0.8.0

### Minor Changes

- 2bd1205: Generated types use `_search_value` and `_replace_vars` instead of `__search_value` and `__replace_vars`. GraphQL reserves the `__` prefix for introspection, so strict tools reject the old names.
  
  After running `pylo generate` again, rename the keys in your upserts and document template inputs:
  
  ```ts
  await client.contact.upsert({
    _search_value: { field: "email", value: "a@b.de" }, // was __search_value
    name: "Ada",
  });
  ```
  
  Requires a Pylo backend that accepts the new keys. The backend still accepts the old names, so code that is not regenerated keeps working at runtime.

### Patch Changes

- Updated dependencies [2bd1205]
  - @pylo/core@0.10.0
  - @pylo/react@0.10.0

## 0.7.0

### Minor Changes

- 8b4d780: Pagination fields are selected like any other field, under the reserved `_pagination` key in `select`. The result carries exactly the fields you pick, and without `_pagination` none are requested. `pagination` still takes only the page arguments.

  ```ts
  const { data, pagination } = await client.contact.list({
    select: { id: true, _pagination: { has_more_pages: true } },
    pagination: { page: 2 },
  });
  pagination.has_more_pages; // `total` is neither fetched nor typed
  ```

  This applies to `<entity>.list()`, `usePyloList()` and nested hasMany relations. Previously, list queries always fetched every pagination field, and relations fetched them all whenever `pagination` was set. `events.list()` and `usePyloEventList()` have no `select`, so they take `_pagination` as an option. `usePyloInfiniteList()` always returns `current_page` and `has_more_pages`, and `_pagination` adds more fields.

  On entity lists, picking fewer fields also makes the query cheaper: the server only counts rows when you select `total`, `last_page` or `has_more_pages`, and for a top-level list with only `has_more_pages` the count is capped.

### Patch Changes

- Updated dependencies [712768b]
- Updated dependencies [8b4d780]
  - @pylo/auth@0.2.0
  - @pylo/react@0.9.0
  - @pylo/core@0.9.0
  - @pylo/auth-nextjs@0.2.1

## 0.6.2

### Patch Changes

- Updated dependencies [a3be2c2]
- Updated dependencies [1fd27b6]
  - @pylo/auth-nextjs@0.2.0
  - @pylo/auth@0.1.0
  - @pylo/react@0.8.0
  - @pylo/core@0.8.0

## 0.6.1

### Patch Changes

- 129571a: Add `@pylo/react` and `@pylo/expo`, and move `@pylo/nextjs` onto the shared hook
  factory.

  `@pylo/react` ships the fifteen hooks, a session provider with login, logout and
  automatic refresh, and a typed client, for single-page React apps.
  `@pylo/expo` re-exports it with SecureStore as the token store, and refetches
  stale queries when the app returns to the foreground.

  `@pylo/core` accepts a React Native file reference as an upload source and no
  longer assumes `process` exists, so it works in browser and Metro bundles.

  `@pylo/nextjs` keeps its public surface. Every package now declares a `default`
  export condition and exports `./package.json`.

- Updated dependencies [129571a]
  - @pylo/react@0.7.0
  - @pylo/core@0.7.0
  - @pylo/auth-nextjs@0.1.8

## 0.6.0

### Minor Changes

- ea68e18: fix: use the new upsert mutations of the backend for sdk upsert functions

### Patch Changes

- Updated dependencies [ea68e18]
  - @pylo/core@0.6.0

## 0.5.0

### Minor Changes

- 0dc8089: Typed document rendering: `pylo.documents.generate(templateKey, variables, options?)` calls `generateDocument`, stores the PDF and returns the document row with its `media_id`. Codegen reads each template's `input_schema` and emits a `PyloDocumentTemplates` map plus an `<Entity>DocumentRef` per addressed entity, so the variables are checked against the template the key names: an entity input takes the record's id, or an object that identifies one (`id` / `__search_value`) and overrides the fetched fields for that render.

### Patch Changes

- Updated dependencies [0dc8089]
  - @pylo/core@0.5.0

## 0.4.5

### Patch Changes

- Updated dependencies
  - @pylo/auth-nextjs@0.1.7
  - @pylo/auth@0.0.6
  - @pylo/core@0.4.5

## 0.4.4

### Patch Changes

- fix: fix codegen ´
- Updated dependencies
  - @pylo/core@0.4.4

## 0.4.3

### Patch Changes

- aee2fc7: fix: allow relation selects of any depth

  `EntitySelect` and `EntityResult` carried a manual `Depth`/`Increment` recursion
  counter that capped nesting at 4 usable relation hops — the 5th hop's `select`
  collapsed to `Record<string, never>`, so a valid query failed to compile with
  `Type '{ select: … }' is not assignable to type 'never'`, and the result type
  widened to `Record<string, unknown>`.

  The runtime query builder never had this limit, and neither does the backend, so
  any query deeper than four hops was a type error on a request that would have
  succeeded.

  The counter turned out to be unnecessary. `EntitySelect` recurses only in a
  mapped type's property-type position (lazily evaluated), and `EntityResult`
  recurses over `keyof Select & keyof EntityRelations` — driven by the finite
  select object. Neither can diverge, even on a cyclic relation graph. Removing it
  also drops ~2,000 type instantiations, since `Depth` forced six separate
  uncacheable instantiations per entity.

  Selects are now unbounded and stay fully typed at the leaf; unknown fields and
  relations are still rejected at any depth.

- Updated dependencies [aee2fc7]
  - @pylo/core@0.4.3

## 0.4.2

### Patch Changes

- Fix the generated type of variant fields, and select `is_default`

  Variant fields are queried enveloped — `<field>_variants { data { value variant } }` — but codegen typed them as a bare list, so `row.title_variants.map(…)` type-checked and then blew up at runtime. The read type is now `{ data: { variant, value, is_default }[] } | null`, matching the wire and the shape relations already use.

  The selection also asks for `is_default`, the flag marking the variant a field falls back to. It was never requested before, so it could not be read at all.

  Write types are unchanged: inputs still take the bare `{ variant, value }[]`.

  Re-run codegen after upgrading. Reads of variant fields need a `.data` hop — `row.title_variants?.data` — which will surface as type errors where the old flat shape was assumed.

- Updated dependencies
  - @pylo/core@0.4.2

## 0.4.1

### Patch Changes

- Gate entity endpoints on `is_virtual` instead of `is_system_entity`

  Codegen treated every system entity as having no list/byId/upsert/delete endpoints, which is wrong: `PyloUser`, `PyloFlow`, `PyloMedia` and friends have the same endpoints as any custom entity. It now reads `is_virtual` from `entityList`, so only genuinely virtual entities (`PyloMe`, `PyloEvent`) are held back — and those are dropped from the client entirely, since they are reached through `client.me()` and `client.events`.

  System entities are marked `system: true` in the generated `PyloSchema`, which is what keeps `integer_id` valid as an aggregate metric on them (their fields are native columns).

  Re-run codegen after upgrading: a schema generated by the previous version still marks system entities `virtual: true`. `AggregateOnlyClient` is removed — virtual entities no longer surface as aggregate-only clients.

- Updated dependencies
  - @pylo/core@0.4.1

## 0.4.0

### Minor Changes

- feat: adds functions and hooks for file upload to sdk

### Patch Changes

- Updated dependencies
  - @pylo/core@0.4.0

## 0.3.0

### Minor Changes

- Add aggregates for entities and events

  Pylo can aggregate two stores, and the SDK reached neither well. Entity
  aggregation (`entityInstanceAggregate` — count/sum/avg/min/max with filtering,
  breakdowns and sorting) wasn't exposed at all, so it meant hand-writing GraphQL.
  Event aggregation was reachable only through `events.list({ filter: { aggregate,
dimensions } })`, which returned grouped rows under `data` from a method called
  `list`, typed as `Record<string, unknown>`.

  Both now share one idiom:

  ```ts
  const { rows, total } = await pylo.creditNoteItem.aggregate({
    metrics: { revenue: { sum: "amount" }, orders: "count" },
    groupBy: [{ field: "created_at", interval: "1 month" }, "status"],
    filter: {
      query: [
        { condition: { field: "status", operator: "equal", value: "open" } },
      ],
      sortby: [{ field: "revenue", order: "desc" }],
    },
    limit: 30,
  });

  total.revenue; // number | null — typed from the keys you wrote
  rows[0].bucket; // string

  // Same shape against the event store
  await pylo.events.aggregate({
    metrics: { hits: "count" },
    groupBy: [{ interval: "1 day", timezone: "Europe/Berlin" }],
  });
  ```

  Metrics are keyed by alias rather than passed as `[{ function, field, alias }]`.
  The API requires an alias on every metric and requires it to be unique, so
  keying by it removes a footgun — omitting one is an error both resolvers raise,
  including for the default alias the event resolver generates itself — and lets
  the result type be read back off the keys you wrote. `sum`/`avg`/`min`/`max` are
  restricted to numeric fields, intervals are checked against `<integer> <unit>`,
  and `sortby` accepts only a metric alias, a breakdown field, or `"bucket"`.

  Also added:

  - `pylo.<entity>.count()` and `pylo.events.count()` for the common case.
  - `usePyloAggregate` / `usePyloEventAggregate` in `@pylo/nextjs`. Entity
    aggregates sit under the `["pylo", entity]` query key, so the existing mutation
    hooks already invalidate them.
  - System entities (`PyloUser`, `PyloMedia`, …) now surface an aggregate-only
    client. They have no list/byId/upsert endpoints but are aggregatable, so
    `pylo.pyloUser.aggregate(...)` works while the rest of the surface stays absent.
  - Metric values are coerced to numbers. The API returns `count` as a JSON number
    but `sum`/`avg`/`min`/`max` over a custom entity as strings (Postgres `numeric`
    through PDO), which would otherwise make `number | null` untrue.

  Two behaviours worth knowing, both upstream:

  - **Grouping by an enum field returns the enum value's UUID**, not the value —
    reading the same field through `list`/`byId` returns e.g. `"open"`. Breakdown
    values are therefore typed `string | number | boolean | null` rather than the
    field's declared type, since promising the enum union would be wrong.
  - **`integer_id` is not aggregatable on custom entities.** It is a native column
    while custom field values live in `entity_field_instances`, so a metric over it
    resolves to `null` with no error. It is excluded from the metric field types
    for custom entities and kept for system ones, where it does work.

  `events.list` is unchanged.

### Patch Changes

- Type the nested payload of a relation upsert

  Upserting a relation goes through the `<relation><suffix>` keys on a create/update
  input — `company_set`, `contacts_connect`, and so on. Codegen typed their value as
  `Record<string, unknown>` (`Record<string, unknown>[]` for hasMany), so the nested
  object had no autocomplete and no checking: a misspelled field, a field belonging to
  a different entity, or a wrong scalar type all compiled, and only failed at the API.

  The GraphQL schema already declares these precisely, with one pattern and no
  exceptions:

  ```graphql
  hasOne    <rel>_set: <Target>Input
  hasMany   <rel>_set / _connect / _disconnect: [<Target>Input!]
  ```

  The payload is the _bare_ `<Target>Input` — a type distinct from
  `Update<Target>Input` and `Create<Target>Input`. It carries `id` and
  `__search_value` (so a nested row can be identified) alongside the target's own
  scalars and relation keys, which makes it recursive: a nested payload can keep
  upserting further relations down the graph.

  Codegen now emits `<Entity>Input` for every entity and points the relation keys at
  it, matching the schema exactly. The bare input is emitted for virtual entities too
  — they have no mutation endpoints of their own, but relations still target them, so
  the type has to exist.

  Also fixes which suffixes a hasMany relation gets. Codegen assumed
  `_connect`/`_disconnect` everywhere, but the schema uses `_add`/`_remove` when a
  relation runs between two Pylo _system_ entities — both endpoints have to be system
  entities, so `PyloUser.pylo_aros` is `_add`/`_remove` while `PyloUser.comments`
  (system → business) and `RecyclingCompany.pylo_users` (business → system) stay
  `_connect`/`_disconnect`. 39 relations were previously generated with keys the API
  does not accept; all of them are on Pylo platform entities, so schema-defined
  business entities were unaffected. hasOne relations still expose only `_set`.

  Renames `replace_variables` to `__replace_vars`, which is what the schema declares
  (alongside the other underscored directive, `__search_value`). The old name was not
  a field the API accepts, so any upsert setting it was rejected. It is also added to
  the create inputs, where the schema has it too and codegen previously omitted it.
  Its typed union of field names is kept — that is a strict subtype of the declared
  `[String!]`, so it stays wire-compatible while giving autocomplete — and falls back
  to `string[]` for an entity whose content is all relations. `id` stays in the union
  on update inputs and is dropped from the create input's, which has no `id` field.

  Verified against a live schema: 190 entities, 2136 relation keys, every emitted key
  present and identical to the introspected SDL, no dangling references, and a
  four-level nested upsert (mixing hasOne and hasMany, identifying rows by
  `__search_value`) type-checks under `--strict`. No schema-defined business entity
  has a remaining mismatch; the leftovers are all on Pylo platform types (a few extra
  foreign-key scalars and identifier keys, and 4 relation keys the schema's inputs do
  not declare).

  Type-level only; no emitted JavaScript or wire-format changes. Existing calls that
  passed a correct payload keep compiling. Calls that passed a _wrong_ payload now
  fail at compile time instead of at the API — that is the point of the change, but it
  can surface pre-existing mistakes in code that previously type-checked.

- Updated dependencies
- Updated dependencies
  - @pylo/core@0.3.0

## 0.2.2

### Patch Changes

- Add `client.me()`, and make virtual entities uncallable

  `entityList` returns virtual entities such as `me` and `pyloEventData` alongside
  real ones. Codegen emitted them like any other entity, so the generated schema
  advertised `client.me.list()` and `client.pyloEventData.upsert()` — calls that
  can never succeed, because these entities have no endpoints.

  Codegen now marks entities flagged `is_system_entity` with `virtual: true` in
  `PyloSchema` and emits no create/update input types for them. Their field and
  relation shapes stay in the schema, so `select` and `EntityResult` keep working
  against them; `PyloClient` drops the keys, so `client.me` / `client.pyloEventData`
  are no longer callable as entities. The `usePylo*` hooks are constrained the
  same way.

  `me` is served by a dedicated endpoint that types exactly like `byId` — same
  required `select`, same result inference, no `id` argument (the server resolves
  the subject from the request credentials):

  ```ts
  const me = await client.me({
    select: {
      authenticaton_method: true,
      current_user: { select: { id: true, email: true } },
      my_users: { select: { id: true }, pagination: { per_page: 10 } },
    },
  });
  me.current_user?.data.email;
  ```

  The selection is built with the same machinery as `byId`, so relations, nested
  selects, filters and pagination all behave identically. Unlike `<entity>ById`,
  the `me` payload is not wrapped in a `data` envelope.

  `@pylo/nextjs` gains a matching `usePyloMe` hook with the same signature minus
  the id:

  ```ts
  const { data, isLoading } = usePyloMe({
    select: {
      authenticaton_method: true,
      current_user: { select: { email: true } },
    },
  });
  ```

  New exported types: `Me`, `CallableEntityName`, `VirtualEntityName`. The
  `buildMeQuery` builder is exported from `@pylo/core` alongside `buildByIdQuery`.

  `@pylo/auth` keeps its own narrower `ME_QUERY` for the login flow, so
  `getUser()` in `@pylo/auth-nextjs` is unchanged.

- Updated dependencies
  - @pylo/core@0.2.2

## 0.2.1

### Patch Changes

- e78e3c1: Fix relations being dropped from query result types

  On `list()` / `byId()` (`@pylo/core`, `@pylo/node`), selecting a relation that also
  carried a `filter` or `pagination` key silently removed that relation from the
  returned type, so `row.order_lines` did not exist on the result. Scalar fields were
  unaffected and there was no compile error at the call site — only the relation went
  missing.

  The cause was `ListOptions.select` being typed as `StrictSelect<Sel, Valid>`, i.e.
  `Valid & { [K in keyof Sel]: ... }`. That made a mapped type the only inference site
  for `Sel`, so TypeScript reverse-mapped the selection and lost the literal shape of
  any relation entry with extra keys. `RelationResult` then failed its
  `Select[K] extends { select: infer SubSelect }` check and produced `never`, which
  `OmitNever` stripped from the result.

  `select` is now typed as the bare `Sel`, which preserves exact inference, and the
  unknown-key check moved into the type parameter's constraint via the new
  `SelectConstraint` / `NoExcess` helpers.

  The `usePyloList` / `usePyloInfiniteList` / `usePyloById` hooks (`@pylo/nextjs`) were
  broken more severely and for a different reason: they infer the entity `E` from their
  first argument, so `Sel`'s constraint could not be used to contextually type the
  select. `true` widened to `boolean`, `Sel` fell back to its constraint, and _every_
  relation was dropped — with or without `filter` / `pagination`. Their `Sel` is now a
  `const` type parameter, which preserves the literal selection without relying on a
  contextual type.

  Known gap: because the hooks' `select` has no contextual type, an unknown key nested
  inside a relation's `select` is not rejected there (unknown top-level keys, unknown
  keys via a variable, and `relation: true` still are). `list()` / `byId()` reject all
  of these.

  `StrictSelect` is no longer exported; it was only ever used to type `select`.

- Updated dependencies [e78e3c1]
  - @pylo/core@0.2.1

## 0.2.0

### Minor Changes

- adds upsert functionality to sdks

### Patch Changes

- Updated dependencies
  - @pylo/core@0.2.0

## 0.1.3

### Patch Changes

- Updated dependencies
  - @pylo/auth-nextjs@0.1.6

## 0.1.2

### Patch Changes

- Updated dependencies
  - @pylo/auth-nextjs@0.1.5

## 0.1.1

### Patch Changes

- fixed json fields in schema generation
- Updated dependencies
  - @pylo/core@0.1.1

## 0.0.15

### Patch Changes

- adds option to list pylo event data
- Updated dependencies
  - @pylo/core@0.0.14

## 0.0.14

### Patch Changes

- adds functions for ingesting events in pylo
- Updated dependencies
  - @pylo/core@0.0.13

## 0.0.13

### Patch Changes

- fix ts error
- Updated dependencies
  - @pylo/auth-nextjs@0.1.4
  - @pylo/core@0.0.12
  - @pylo/auth@0.0.5

## 0.0.12

### Patch Changes

- 47d3886: adds option for dry run and do not trigger flows to sdk
- Updated dependencies [47d3886]
  - @pylo/core@0.0.11

## 0.0.11

### Patch Changes

- feat: adds support for enum fields
- Updated dependencies
  - @pylo/core@0.0.10

## 0.0.10

### Patch Changes

- support for next js api route import
- Updated dependencies
  - @pylo/auth-nextjs@0.1.3

## 0.0.9

### Patch Changes

- fix types for \_set types
- Updated dependencies
  - @pylo/core@0.0.9

## 0.0.8

### Patch Changes

- Updated dependencies
  - @pylo/core@0.0.8

## 0.0.7

### Patch Changes

- fix by id query
- Updated dependencies
  - @pylo/core@0.0.7

## 0.0.6

### Patch Changes

- see commit
- Updated dependencies
  - @pylo/core@0.0.6

## 0.0.5

### Patch Changes

- see commit
- Updated dependencies
  - @pylo/auth@0.0.4
  - @pylo/core@0.0.5
  - @pylo/auth-nextjs@0.1.2

## 0.0.4

### Patch Changes

- fixes for the cli

## 0.0.3

### Patch Changes

- fixes the reexport of the cli bin
- Updated dependencies
  - @pylo/core@0.0.4

## 0.0.2

### Patch Changes

- fixes a bug in the core package
- Updated dependencies
  - @pylo/auth-nextjs@0.1.1
  - @pylo/auth@0.0.3
  - @pylo/core@0.0.3
