---
"@pylo/core": minor
"@pylo/nextjs": minor
"@pylo/node": minor
"@pylo/react": minor
"@pylo/expo": minor
---

A `count` metric takes `distinct`, for entities and events. `{ count: "customer_id" }` counts different values, `{ count: "customer_id", distinct: false }` counts the rows that have one. On events, Pylo used to count every event for `{ count: field }`; it now counts different values there too.
