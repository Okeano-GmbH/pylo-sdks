// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { keepPreviousData, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { RealtimeClient } from "@pylo/core";
import { createPyloHooks } from "../src/hooks.js";

interface Schema {
  contact: {
    fields: { id: string; name: string };
    relations: Record<never, never>;
    updateInput: { id?: string; name?: string };
  };
  me: { fields: { id: string }; relations: Record<never, never>; virtual: true };
}

function setup() {
  const transport = vi.fn(async (query: string, variables?: Record<string, unknown>) => {
    const page = (variables?.["pagination"] as { page?: number } | undefined)?.page ?? 1;
    return {
      contactList: { data: [{ id: `p${page}` }], pagination: { current_page: page, has_more_pages: false } },
      contactById: { data: { id: "a" } },
      me: { id: "me" },
      entityInstanceAggregate: { rows: [], total: { n: 1 } },
      pyloEventList: { data: [], aggregations: {} },
      pyloEventPropertyKeys: [],
      pyloEventFieldValues: [],
      createDownload: { id: "m", url: "https://file.test" },
    };
  });
  const subscribe = vi.fn(() => ({ ready: Promise.resolve(), unsubscribe: vi.fn() }));
  const realtime = {
    client: { subscribe, isLive: () => true } as unknown as RealtimeClient,
    liveQueries: new Map<string, number>(),
  };
  const hooks = createPyloHooks<Schema>({ useTransport: () => transport, useRealtime: () => realtime });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return { hooks, transport, subscribe, queryClient, wrapper };
}

type Hooks = ReturnType<typeof setup>["hooks"];

const reads: Record<string, (hooks: Hooks, enabled: boolean) => unknown> = {
  usePyloList: (h, enabled) => h.usePyloList("contact", { select: { name: true }, enabled }),
  usePyloInfiniteList: (h, enabled) => h.usePyloInfiniteList("contact", { select: { name: true }, enabled }),
  usePyloById: (h, enabled) => h.usePyloById("contact", "a", { select: { name: true }, enabled }),
  usePyloMe: (h, enabled) => h.usePyloMe({ select: { id: true }, enabled }),
  usePyloAggregate: (h, enabled) => h.usePyloAggregate("contact", { metrics: { n: "count" }, enabled }),
  usePyloEventAggregate: (h, enabled) => h.usePyloEventAggregate({ metrics: { n: "count" }, enabled }),
  usePyloEventList: (h, enabled) => h.usePyloEventList({ enabled }),
  usePyloEventPropertyKeys: (h, enabled) => h.usePyloEventPropertyKeys({ enabled }),
  usePyloEventFieldValues: (h, enabled) => h.usePyloEventFieldValues("event", { enabled }),
  usePyloFileUrl: (h, enabled) => h.usePyloFileUrl("m", { enabled }),
};

afterEach(() => cleanup());

describe("TanStack options on read hooks", () => {
  it.each(Object.keys(reads))("%s sends nothing until enabled, under one query key", async (name) => {
    const t = setup();
    const { rerender } = renderHook(({ enabled }) => reads[name]!(t.hooks, enabled), {
      wrapper: t.wrapper,
      initialProps: { enabled: false },
    });
    expect(t.transport).not.toHaveBeenCalled();

    rerender({ enabled: true });
    await waitFor(() => expect(t.transport).toHaveBeenCalledTimes(1));
    expect(t.queryClient.getQueryCache().getAll()).toHaveLength(1);
  });

  it("stays off without an id, whatever `enabled` says", () => {
    const t = setup();
    renderHook(() => t.hooks.usePyloById("contact", null, { select: { name: true }, enabled: true }), {
      wrapper: t.wrapper,
    });
    renderHook(() => t.hooks.usePyloFileUrl(undefined, { enabled: true }), { wrapper: t.wrapper });
    renderHook(() => t.hooks.usePyloEventFieldValues(null, { enabled: true }), { wrapper: t.wrapper });
    expect(t.transport).not.toHaveBeenCalled();
  });

  it("opens no live subscription while disabled", () => {
    const t = setup();
    const { rerender } = renderHook(
      ({ enabled }) => {
        t.hooks.usePyloList("contact", { select: { name: true }, live: true, enabled });
        t.hooks.usePyloInfiniteList("contact", { select: { name: true }, live: true, enabled });
        t.hooks.usePyloById("contact", "a", { select: { name: true }, live: true, enabled });
      },
      { wrapper: t.wrapper, initialProps: { enabled: false } },
    );
    expect(t.subscribe).not.toHaveBeenCalled();

    rerender({ enabled: true });
    expect(t.subscribe).toHaveBeenCalledTimes(3);
  });

  it("keeps the previous page while the next one loads", async () => {
    const t = setup();
    const { result, rerender } = renderHook(
      ({ page }) =>
        t.hooks.usePyloList("contact", {
          select: { id: true },
          pagination: { page },
          placeholderData: keepPreviousData,
        }),
      { wrapper: t.wrapper, initialProps: { page: 1 } },
    );
    await waitFor(() => expect(result.current.data).toEqual([{ id: "p1" }]));

    rerender({ page: 2 });
    expect(result.current.data).toEqual([{ id: "p1" }]);
    await waitFor(() => expect(result.current.data).toEqual([{ id: "p2" }]));
  });

  it("returns the TanStack fields next to the rows", async () => {
    const t = setup();
    const { result, rerender } = renderHook(
      ({ page }) => {
        const list = t.hooks.usePyloList("contact", {
          select: { id: true, _pagination: { current_page: true } },
          pagination: { page },
          placeholderData: keepPreviousData,
        });
        return { rows: list.data, pagination: list.pagination, stale: list.isPlaceholderData, fetching: list.isFetching };
      },
      { wrapper: t.wrapper, initialProps: { page: 1 } },
    );
    await waitFor(() => expect(result.current).toMatchObject({ rows: [{ id: "p1" }], stale: false, fetching: false }));

    rerender({ page: 2 });
    expect(result.current).toMatchObject({ rows: [{ id: "p1" }], stale: true, fetching: true });
    await waitFor(() =>
      expect(result.current).toMatchObject({
        rows: [{ id: "p2" }],
        pagination: { current_page: 2 },
        stale: false,
        fetching: false,
      }),
    );
  });

  it("renders again for a background refetch only when the component reads isFetching", async () => {
    const t = setup();
    const renders = { plain: 0, fetching: 0 };
    const options = { select: { id: true } } as const;
    const plain = renderHook(
      () => {
        renders.plain++;
        return t.hooks.usePyloList("contact", options).data;
      },
      { wrapper: t.wrapper },
    );
    const fetching = renderHook(
      () => {
        renders.fetching++;
        const list = t.hooks.usePyloList("contact", options);
        return { rows: list.data, fetching: list.isFetching };
      },
      { wrapper: t.wrapper },
    );
    await waitFor(() => expect(plain.result.current).toHaveLength(1));
    await waitFor(() => expect(fetching.result.current.fetching).toBe(false));

    const before = { ...renders };
    const respond = Promise.withResolvers<void>();
    const answer = t.transport.getMockImplementation()!;
    t.transport.mockImplementationOnce(async (...args) => {
      await respond.promise;
      return answer(...args);
    });
    act(() => void t.queryClient.invalidateQueries({ queryKey: ["pylo", "contact"] }));
    await waitFor(() => expect(fetching.result.current.fetching).toBe(true));
    respond.resolve();
    await waitFor(() => expect(fetching.result.current.fetching).toBe(false));

    expect(t.transport).toHaveBeenCalledTimes(2);
    expect(renders.fetching).toBe(before.fetching + 2);
    expect(renders.plain).toBe(before.plain);
  });

  it("honors staleTime, and keeps staleTimeMs on usePyloFileUrl", async () => {
    const t = setup();
    const staleTimes = () =>
      t.queryClient.getQueryCache().getAll().map((query) => query.observers[0]?.options.staleTime);

    renderHook(() => t.hooks.usePyloList("contact", { select: { id: true }, staleTime: 5 }), { wrapper: t.wrapper });
    renderHook(() => t.hooks.usePyloFileUrl("a"), { wrapper: t.wrapper });
    renderHook(() => t.hooks.usePyloFileUrl("b", { staleTimeMs: 6 }), { wrapper: t.wrapper });
    renderHook(() => t.hooks.usePyloFileUrl("c", { staleTime: 7 }), { wrapper: t.wrapper });
    expect(staleTimes()).toEqual([5, 240_000, 6, 7]);
    await waitFor(() => expect(t.transport).toHaveBeenCalledTimes(4));
  });
});
