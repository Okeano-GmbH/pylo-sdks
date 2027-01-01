# @pylo/auth

## 0.5.0

### Minor Changes

- c309096: Log users in with a code sent by email instead of a password. `usePyloAuth` has `requestLoginCode(email)` and `loginWithCode(email, code)`. In Next.js, call `requestLoginCode` from `@pylo/auth-nextjs/client` in the browser and `loginWithCode` from `@pylo/auth-nextjs` in a server action.
  
  `loginWithInvite(inviteCode, password)` redeems an invite or password reset code. In Next.js, `login` and `loginWithCode` take `{ appId, endpoint }` for apps that serve more than one Pylo app.
  
  `login` now says why it failed: `error.code` is `TOO_MANY_REQUESTS` when a limit is reached, `NO_ACCESS` when the account belongs to another customer, `VALIDATION_ERROR` when an input was rejected, `SERVER_ERROR` when Pylo failed, and `NETWORK_ERROR` instead of a thrown error when Pylo cannot be reached. Before, every error from the API was `INVALID_CREDENTIALS`.

## 0.4.0

### Minor Changes

- ae23790: The wait on a 429 moves from `@pylo/auth` to `@pylo/core`, which exports a `graphqlRequest` that takes `rateLimit`. `@pylo/node` exports it too, so a server that sends its own GraphQL documents needs no other package. `graphqlRequest` in `@pylo/auth` no longer takes `rateLimit` or `getCredentials`. It reports the `Retry-After` header of a 429 as `extensions.retryAfter`.

## 0.3.0

### Minor Changes

- c934d18: Requests with an API key wait out a 429 instead of failing. The client reads `Retry-After`, holds the request and every other request with the same credential in the process, and resends once the window resets. After `maxWaitMs` (120 s by default) it gives up and throws the 429 as before. The API rejects a throttled request before running it, so a resent mutation is applied once.
  
  ```ts
  createPyloNode({ apiKey, rateLimit: { maxWaitMs: 180_000, priority: 1 } });
  createPyloNode({ apiKey, rateLimit: false }); // throw the 429 at once, as before
  ```
  
  Waiting requests are released highest `priority` first. With a token function, the token is read again after the wait, so one refreshed meanwhile is used.
  
  `createPyloNode` waits with a token too. `createPyloClient` and `createPyloServer` wait by default only with an API key, so requests of a signed-in user still fail fast. `graphqlRequest` waits only when `rateLimit` is set, so login and token refresh never do.

## 0.2.1

### Patch Changes

- 099bcd0: `graphqlRequest` records the HTTP status on every error of a non-2xx response, and `isUnauthorizedError` treats any 401 as unauthorized. The API answers an undecodable refresh token with 401 and `INTERNAL_SERVER_ERROR`, which the middleware had taken for a transient failure, so it kept a dead session and retried the refresh on every request. The middleware also drops client-sent `x-pylo-auth-*` headers, so only it can hand route handlers a token or an auth flag.

## 0.2.0

### Minor Changes

- 712768b: Say login instead of sign-in, matching `login()`, `logout()` and `loggedIn()`. Renamed, with no aliases:

  - `usePyloAuth()`: `isSignedIn` → `isLoggedIn`, `signInWith` → `loginWith`, `completeSignIn` → `completeLogin`
  - `AuthError["code"]`: `"SIGN_IN_FAILED"` → `"LOGIN_FAILED"`
  - Session status: `"signedIn"` / `"signedOut"` → `"loggedIn"` / `"loggedOut"`
  - `createSessionStore` options: `onSignIn` / `onSignOut` → `onLogin` / `onLogout`
  - Types: `SocialSignIn` → `SocialLogin`, `SocialSignInResult` → `SocialLoginResult`

  Error messages now say "Login failed" and "Login was cancelled".

## 0.1.0

### Minor Changes

- 1fd27b6: Social sign-in with Google or Microsoft through the Pylo login broker.

  - `@pylo/auth`: handoff primitives shared by the SDKs: verifier and challenge, the broker start URL, callback parsing, `safeRedirectPath`, and the `redeemLoginHandoff` mutation.
  - `@pylo/react`: `signInWith(provider, { returnUrl })` on `usePyloAuth`, typed by the providers and return URLs codegen registers.
  - `@pylo/expo`: `signInWith` runs the flow in the system browser. `expo-web-browser` and `expo-crypto` (`>=14`, Expo SDK 52+) are new peer dependencies. Install both, since Metro resolves them when it bundles. Both are native modules, but they only load when sign-in runs, so an existing binary keeps working and you only need a native rebuild before using social sign-in.
  - `@pylo/auth-nextjs`: `createSocialStartRoute` and `createSocialCallbackRoute` start the flow and redeem the handoff on the server.
  - `@pylo/core`: with `appId` in `pylo.config.ts`, `pylo generate` emits the app's enabled sign-in providers and return URLs and registers them on `PyloRegister`.

  `AuthError["code"]` gained `SIGN_IN_FAILED` and `CANCELLED`. An exhaustive `switch` over it needs cases for both.

## 0.0.6

### Patch Changes

- fix: better error parsing and token refreshing periods

## 0.0.5

### Patch Changes

- fix ts error

## 0.0.4

### Patch Changes

- see commit

## 0.0.3

### Patch Changes

- fixes a bug in the core package
