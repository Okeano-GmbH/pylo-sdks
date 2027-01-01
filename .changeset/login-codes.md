---
"@pylo/auth": minor
"@pylo/auth-nextjs": minor
"@pylo/react": minor
"@pylo/expo": minor
---

Log users in with a code sent by email instead of a password. `usePyloAuth` has `requestLoginCode(email)` and `loginWithCode(email, code)`. In Next.js, call `requestLoginCode` from `@pylo/auth-nextjs/client` in the browser and `loginWithCode` from `@pylo/auth-nextjs` in a server action.

`loginWithInvite(inviteCode, password)` redeems an invite or password reset code. In Next.js, `login` and `loginWithCode` take `{ appId, endpoint }` for apps that serve more than one Pylo app.

`login` now says why it failed: `error.code` is `TOO_MANY_REQUESTS` when a limit is reached, `NO_ACCESS` when the account belongs to another customer, `VALIDATION_ERROR` when an input was rejected, `SERVER_ERROR` when Pylo failed, and `NETWORK_ERROR` instead of a thrown error when Pylo cannot be reached. Before, every error from the API was `INVALID_CREDENTIALS`.
