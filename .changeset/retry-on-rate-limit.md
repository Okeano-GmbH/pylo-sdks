---
"@pylo/auth": minor
"@pylo/core": minor
"@pylo/node": minor
---

A `createPyloNode` client waits out a 429 instead of failing. It reads `Retry-After`, holds the request and every other request with the same credential in the process, and resends once the window resets. After `maxWaitMs` (120 s by default) it gives up and throws the 429 as before. The API rejects a throttled request before running it, so a resent mutation is applied once.

```ts
createPyloNode({ apiKey, rateLimit: { maxWaitMs: 180_000, priority: 1 } });
createPyloNode({ apiKey, rateLimit: false }); // throw the 429 at once, as before
```

Waiting requests are released highest `priority` first. `createPyloClient` and `graphqlRequest` take the same `rateLimit` option and leave it off by default, so the React and Next.js clients, login and token refresh still fail fast.
