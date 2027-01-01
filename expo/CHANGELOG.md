# @pylo/expo

## 0.15.0

### Minor Changes

- c309096: Log users in with a code sent by email instead of a password. `usePyloAuth` has `requestLoginCode(email)` and `loginWithCode(email, code)`. In Next.js, call `requestLoginCode` from `@pylo/auth-nextjs/client` in the browser and `loginWithCode` from `@pylo/auth-nextjs` in a server action.
  
  `loginWithInvite(inviteCode, password)` redeems an invite or password reset code. In Next.js, `login` and `loginWithCode` take `{ appId, endpoint }` for apps that serve more than one Pylo app.
  
  `login` now says why it failed: `error.code` is `TOO_MANY_REQUESTS` when a limit is reached, `NO_ACCESS` when the account belongs to another customer, `VALIDATION_ERROR` when an input was rejected, `SERVER_ERROR` when Pylo failed, and `NETWORK_ERROR` instead of a thrown error when Pylo cannot be reached. Before, every error from the API was `INVALID_CREDENTIALS`.

### Patch Changes

- Updated dependencies [c309096]
  - @pylo/auth@0.5.0
  - @pylo/react@0.14.0
  - @pylo/core@0.17.1

## 0.14.0

### Minor Changes

- 9346ab7: A `count` metric takes `distinct`, for entities and events. `{ count: "customer_id" }` counts different values, `{ count: "customer_id", distinct: false }` counts the rows that have one. On events, Pylo used to count every event for `{ count: field }`; it now counts different values there too.

### Patch Changes

- Updated dependencies [9346ab7]
  - @pylo/core@0.17.0
  - @pylo/react@0.13.0

## 0.13.1

### Patch Changes

- Updated dependencies [ae23790]
  - @pylo/auth@0.4.0
  - @pylo/core@0.16.0
  - @pylo/react@0.12.1

## 0.13.0

### Minor Changes

- 294d0aa: Read hooks take TanStack Query options next to their own, as the mutation hooks already do: `enabled`, `staleTime`, `refetchInterval`, `placeholderData` and the rest.
  
  ```ts
  usePyloList("contact", { select: { name: true }, enabled: isOpen, staleTime: 60_000 });
  ```
  
  `queryKey`, `queryFn` and TanStack's `select` stay with the hook, since `select` is the Pylo field selection. `usePyloById`, `usePyloFileUrl` and `usePyloEventFieldValues` still wait for their id or field when `enabled` is true. With `enabled: false`, `live` opens no subscription.
  
  `usePyloList` returns TanStack's other result fields too, such as `isFetching`, `isPlaceholderData` and `isSuccess`. `data` is still the array of rows.

### Patch Changes

- Updated dependencies [9b69212]
- Updated dependencies [294d0aa]
- Updated dependencies [c934d18]
  - @pylo/core@0.15.0
  - @pylo/react@0.12.0
  - @pylo/auth@0.3.0

## 0.12.1

### Patch Changes

- bac2aef: Stores the session tokens in the keychain with `AFTER_FIRST_UNLOCK` instead of the default `WHEN_UNLOCKED`. An app woken in the background on a locked iPhone, for a push or a Live Activity token update, could not read its tokens and showed the login screen; a refresh in that state rotated the token on the server but failed to save it, so the next start sent the old one and Pylo ended the session. Tokens saved by older versions keep working and take the new setting on their next refresh.

## 0.12.0

### Minor Changes

- 7468e9c: `pylo generate` writes a pointer to Pylo's Design Guide into `AGENTS.md`, and into `CLAUDE.md` when one exists, so coding agents read how to build on Pylo before they rebuild permissions or computed values in app code. The block sits between `pylo-agent-rules` markers and is updated in place; the rest of the file is left alone. Set `agentRules: false` in `pylo.config.ts` to turn it off.

### Patch Changes

- Updated dependencies [7468e9c]
  - @pylo/core@0.14.0
  - @pylo/react@0.11.4

## 0.11.3

### Patch Changes

- Updated dependencies [099bcd0]
  - @pylo/auth@0.2.1
  - @pylo/core@0.13.1
  - @pylo/react@0.11.3

## 0.11.2

### Patch Changes

- Updated dependencies [0355e4a]
  - @pylo/core@0.13.0
  - @pylo/react@0.11.2

## 0.11.1

### Patch Changes

- Updated dependencies [fe94efc]
  - @pylo/react@0.11.1

## 0.11.0

### Minor Changes

- 8a4d39b: `client.<entity>.subscribe({ select, filter }, { onEvent, onResync, onError })` streams creates, updates and deletes of the matching rows over one shared websocket. Each event carries the row under `select`, or `removed: true` when the row was deleted or left the filter. Identical subscriptions share one server registration; the connection reconnects, re-registers and calls `onResync` on its own, and a dropped subscription is deleted server-side. `client.realtime` exposes `isLive(entity)`, `getStatus()`, `wake()` and `close()`, and `createRealtime` builds the same connection on a custom transport.
  
  `createPyloNode` takes `realtime: { WebSocket }` for Node before 22, which has no global WebSocket. Subscribing through the injected flow-action client throws, because an action ends before events arrive.
  
  `usePyloList`, `usePyloInfiniteList` and `usePyloById` take `live: true`: updates and removals are patched into the cache, and anything the cache can't place correctly (a row entering the filter, a changed sort field, a create under a non-newest-first sort) triggers a background refetch. Mutation hooks skip refetching queries a live hook keeps current. `usePyloSubscription` calls a handler per event without touching the cache. With request headers set, events only trigger refetches, since the server can't apply headers to the event projection.
  
  `@pylo/expo` checks the connection when the app returns to the foreground. `@pylo/nextjs` adds `createPyloWsTokenRoute`, mounted at `/api/pylo/ws-token` by default, which the browser's socket authenticates through.

### Patch Changes

- Updated dependencies [8a4d39b]
  - @pylo/core@0.12.0
  - @pylo/react@0.11.0

## 0.10.1

### Patch Changes

- Updated dependencies [2ff9c05]
  - @pylo/core@0.11.0
  - @pylo/react@0.10.1

## 0.10.0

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

## 0.9.0

### Minor Changes

- 712768b: Say login instead of sign-in, matching `login()`, `logout()` and `loggedIn()`. Renamed, with no aliases:

  - `usePyloAuth()`: `isSignedIn` → `isLoggedIn`, `signInWith` → `loginWith`, `completeSignIn` → `completeLogin`
  - `AuthError["code"]`: `"SIGN_IN_FAILED"` → `"LOGIN_FAILED"`
  - Session status: `"signedIn"` / `"signedOut"` → `"loggedIn"` / `"loggedOut"`
  - `createSessionStore` options: `onSignIn` / `onSignOut` → `onLogin` / `onLogout`
  - Types: `SocialSignIn` → `SocialLogin`, `SocialSignInResult` → `SocialLoginResult`

  Error messages now say "Login failed" and "Login was cancelled".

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

## 0.8.0

### Minor Changes

- 1fd27b6: Social sign-in with Google or Microsoft through the Pylo login broker.

  - `@pylo/auth`: handoff primitives shared by the SDKs: verifier and challenge, the broker start URL, callback parsing, `safeRedirectPath`, and the `redeemLoginHandoff` mutation.
  - `@pylo/react`: `signInWith(provider, { returnUrl })` on `usePyloAuth`, typed by the providers and return URLs codegen registers.
  - `@pylo/expo`: `signInWith` runs the flow in the system browser. `expo-web-browser` and `expo-crypto` (`>=14`, Expo SDK 52+) are new peer dependencies. Install both, since Metro resolves them when it bundles. Both are native modules, but they only load when sign-in runs, so an existing binary keeps working and you only need a native rebuild before using social sign-in.
  - `@pylo/auth-nextjs`: `createSocialStartRoute` and `createSocialCallbackRoute` start the flow and redeem the handoff on the server.
  - `@pylo/core`: with `appId` in `pylo.config.ts`, `pylo generate` emits the app's enabled sign-in providers and return URLs and registers them on `PyloRegister`.

  `AuthError["code"]` gained `SIGN_IN_FAILED` and `CANCELLED`. An exhaustive `switch` over it needs cases for both.

### Patch Changes

- Updated dependencies [1fd27b6]
  - @pylo/auth@0.1.0
  - @pylo/react@0.8.0
  - @pylo/core@0.8.0

## 0.7.0

### Minor Changes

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

### Patch Changes

- Updated dependencies [129571a]
  - @pylo/react@0.7.0
  - @pylo/core@0.7.0
