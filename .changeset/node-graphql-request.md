---
"@pylo/auth": minor
"@pylo/core": minor
"@pylo/node": minor
---

The wait on a 429 moves from `@pylo/auth` to `@pylo/core`, which exports a `graphqlRequest` that takes `rateLimit`. `@pylo/node` exports it too, so a server that sends its own GraphQL documents needs no other package. `graphqlRequest` in `@pylo/auth` no longer takes `rateLimit` or `getCredentials`. It reports the `Retry-After` header of a 429 as `extensions.retryAfter`.
