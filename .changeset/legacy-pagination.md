---
"@pylo/core": minor
"@pylo/node": minor
---

`legacyPagination: true` on `createPyloNode` and `createPyloClient` returns pagination fields without `_pagination`, as versions before `@pylo/node` 0.7.0 and `@pylo/core` 0.9.0 did. Lists and `events.list()` fetch every field, relations fetch them when `pagination` is set. A select with `_pagination` keeps the new behavior, so callers can be migrated one at a time.

The option is temporary and deprecated from the start. It is off by default, and the result types don't include the extra fields.
