---
"@pylo/react": minor
"@pylo/nextjs": minor
"@pylo/expo": minor
---

Read hooks take TanStack Query options next to their own, as the mutation hooks already do: `enabled`, `staleTime`, `refetchInterval`, `placeholderData` and the rest.

```ts
usePyloList("contact", { select: { name: true }, enabled: isOpen, staleTime: 60_000 });
```

`queryKey`, `queryFn` and TanStack's `select` stay with the hook, since `select` is the Pylo field selection. `usePyloById`, `usePyloFileUrl` and `usePyloEventFieldValues` still wait for their id or field when `enabled` is true. With `enabled: false`, `live` opens no subscription.

`usePyloList` returns TanStack's other result fields too, such as `isFetching`, `isPlaceholderData` and `isSuccess`. `data` is still the array of rows.
