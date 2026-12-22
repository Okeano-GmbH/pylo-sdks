---
"@pylo/auth": minor
"@pylo/core": minor
"@pylo/node": minor
"@pylo/nextjs": minor
---

Requests with an API key wait out a 429 instead of failing. The client reads `Retry-After`, holds the request and every other request with the same credential in the process, and resends once the window resets. After `maxWaitMs` (120 s by default) it gives up and throws the 429 as before. The API rejects a throttled request before running it, so a resent mutation is applied once.

```ts
createPyloNode({ apiKey, rateLimit: { maxWaitMs: 180_000, priority: 1 } });
createPyloNode({ apiKey, rateLimit: false }); // throw the 429 at once, as before
```

Waiting requests are released highest `priority` first. With a token function, the token is read again after the wait, so one refreshed meanwhile is used.

`createPyloNode` waits with a token too. `createPyloClient` and `createPyloServer` wait by default only with an API key, so requests of a signed-in user still fail fast. `graphqlRequest` waits only when `rateLimit` is set, so login and token refresh never do.
