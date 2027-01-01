# @pylo/auth-nextjs

## 0.3.0

### Minor Changes

- c309096: Log users in with a code sent by email instead of a password. `usePyloAuth` has `requestLoginCode(email)` and `loginWithCode(email, code)`. In Next.js, call `requestLoginCode` from `@pylo/auth-nextjs/client` in the browser and `loginWithCode` from `@pylo/auth-nextjs` in a server action.
  
  `loginWithInvite(inviteCode, password)` redeems an invite or password reset code. In Next.js, `login` and `loginWithCode` take `{ appId, endpoint }` for apps that serve more than one Pylo app.
  
  `login` now says why it failed: `error.code` is `TOO_MANY_REQUESTS` when a limit is reached, `NO_ACCESS` when the account belongs to another customer, `VALIDATION_ERROR` when an input was rejected, `SERVER_ERROR` when Pylo failed, and `NETWORK_ERROR` instead of a thrown error when Pylo cannot be reached. Before, every error from the API was `INVALID_CREDENTIALS`.

### Patch Changes

- Updated dependencies [c309096]
  - @pylo/auth@0.5.0

## 0.2.5

### Patch Changes

- Updated dependencies [ae23790]
  - @pylo/auth@0.4.0

## 0.2.4

### Patch Changes

- Updated dependencies [c934d18]
  - @pylo/auth@0.3.0

## 0.2.3

### Patch Changes

- 07fbf8e: When the middleware refreshes the tokens on a page read (a document, RSC navigation or prefetch GET), it now answers with a 307 to the same URL that carries the new cookies, instead of passing the request through. On Vercel, a prerendered page or segment prefetch comes from the CDN cache, which dropped the Set-Cookie of the pass-through response. The browser kept the rotated refresh token, and once the API's 60 s grace period had passed it took the next refresh for a replay and deleted the session. Users with an idle open tab were logged out this way. API routes and Server Actions still pass through with the new token.

## 0.2.2

### Patch Changes

- 099bcd0: `graphqlRequest` records the HTTP status on every error of a non-2xx response, and `isUnauthorizedError` treats any 401 as unauthorized. The API answers an undecodable refresh token with 401 and `INTERNAL_SERVER_ERROR`, which the middleware had taken for a transient failure, so it kept a dead session and retried the refresh on every request. The middleware also drops client-sent `x-pylo-auth-*` headers, so only it can hand route handlers a token or an auth flag.
- Updated dependencies [099bcd0]
  - @pylo/auth@0.2.1

## 0.2.1

### Patch Changes

- Updated dependencies [712768b]
  - @pylo/auth@0.2.0

## 0.2.0

### Minor Changes

- 1fd27b6: Social sign-in with Google or Microsoft through the Pylo login broker.

  - `@pylo/auth`: handoff primitives shared by the SDKs: verifier and challenge, the broker start URL, callback parsing, `safeRedirectPath`, and the `redeemLoginHandoff` mutation.
  - `@pylo/react`: `signInWith(provider, { returnUrl })` on `usePyloAuth`, typed by the providers and return URLs codegen registers.
  - `@pylo/expo`: `signInWith` runs the flow in the system browser. `expo-web-browser` and `expo-crypto` (`>=14`, Expo SDK 52+) are new peer dependencies. Install both, since Metro resolves them when it bundles. Both are native modules, but they only load when sign-in runs, so an existing binary keeps working and you only need a native rebuild before using social sign-in.
  - `@pylo/auth-nextjs`: `createSocialStartRoute` and `createSocialCallbackRoute` start the flow and redeem the handoff on the server.
  - `@pylo/core`: with `appId` in `pylo.config.ts`, `pylo generate` emits the app's enabled sign-in providers and return URLs and registers them on `PyloRegister`.

  `AuthError["code"]` gained `SIGN_IN_FAILED` and `CANCELLED`. An exhaustive `switch` over it needs cases for both.

### Patch Changes

- a3be2c2: Fix the JSDoc examples: they imported from `@okeano-gmbh/pylo-auth-nextjs`, which does not exist on
  npm. The `createPyloProxy` example no longer carries its own `config.matcher` — that belongs to the
  setup guide, and the copy here had a broken escape.
- Updated dependencies [1fd27b6]
  - @pylo/auth@0.1.0

## 0.1.8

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

## 0.1.7

### Patch Changes

- fix: better error parsing and token refreshing periods
- Updated dependencies
  - @pylo/auth@0.0.6

## 0.1.6

### Patch Changes

- internal config

## 0.1.5

### Patch Changes

- only clear cookies for failed refresh attempts due to invalid token

## 0.1.4

### Patch Changes

- fix ts error
- Updated dependencies
  - @pylo/auth@0.0.5

## 0.1.3

### Patch Changes

- support for next js api route import

## 0.1.2

### Patch Changes

- Updated dependencies
  - @pylo/auth@0.0.4

## 0.1.1

### Patch Changes

- fixes a bug in the core package
- Updated dependencies
  - @pylo/auth@0.0.3
