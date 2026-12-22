import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { graphqlRequest } from "../src/index.js";
import type { RateLimitOptions } from "../src/index.js";

const fetchMock = vi.fn();

const respond = (status: number, body: unknown, headers: Record<string, string> = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: new Headers(headers),
  text: async () => JSON.stringify(body),
});

const ok = (n: number) => respond(200, { data: { n } });
const throttled = (retryAfter?: string) =>
  respond(
    429,
    { data: null, errors: [{ message: "Too Many Attempts.", extensions: { code: "TOO_MANY_REQUESTS" } }] },
    retryAfter === undefined ? {} : { "Retry-After": retryAfter },
  );

let key = 0;
const request = (rateLimit: RateLimitOptions | false | undefined, apiKey = `key-${key}`) => graphqlRequest("https://api.test/graphql", "query { n }", undefined, { apiKey, rateLimit });

beforeEach(() => {
  key++;
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("graphqlRequest rate limit", () => {
  it("returns a 429 at once without rateLimit", async () => {
    fetchMock.mockResolvedValueOnce(throttled("5"));

    const response = await request(undefined);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(response.errors).toEqual([
      expect.objectContaining({ extensions: expect.objectContaining({ httpStatus: 429 }) }),
    ]);
  });

  it("waits for Retry-After and resends", async () => {
    fetchMock.mockResolvedValueOnce(throttled("5")).mockResolvedValueOnce(ok(1));

    const pending = request({});
    await vi.advanceTimersByTimeAsync(4_999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);

    expect(await pending).toEqual({ data: { n: 1 } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("backs off when Retry-After is missing", async () => {
    fetchMock
      .mockResolvedValueOnce(throttled())
      .mockResolvedValueOnce(throttled())
      .mockResolvedValueOnce(ok(1));

    const pending = request({});
    await vi.advanceTimersByTimeAsync(1_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(2_000);

    expect(await pending).toEqual({ data: { n: 1 } });
  });

  it("returns the 429 when the wait would pass maxWaitMs", async () => {
    fetchMock.mockResolvedValueOnce(throttled("30"));

    const response = await request({ maxWaitMs: 10_000 });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(response.errors).toBeDefined();
  });

  it("holds other requests with the same credential until the block ends", async () => {
    fetchMock.mockResolvedValueOnce(throttled("5")).mockResolvedValue(ok(1));

    const first = request({}, "shared");
    await vi.advanceTimersByTimeAsync(0);
    const second = request({}, "shared");
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(5_000);
    await Promise.all([first, second]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("does not hold requests with another credential", async () => {
    fetchMock.mockResolvedValueOnce(throttled("5")).mockResolvedValue(ok(1));

    void request({}, "a");
    await vi.advanceTimersByTimeAsync(0);

    expect(await request({}, "b")).toEqual({ data: { n: 1 } });
  });

  it("releases waiting requests highest priority first", async () => {
    const order: string[] = [];
    fetchMock.mockImplementation(async (_url: string, init: RequestInit) => {
      const label = (init.headers as Record<string, string>)["x-label"] ?? "first";
      order.push(label);
      return label === "first" ? throttled("5") : ok(1);
    });

    const send = (label: string | undefined, priority: number, maxWaitMs = 10_000) =>
      graphqlRequest("https://api.test/graphql", "query { n }", undefined, {
        apiKey: "prio",
        ...(label ? { headers: { "x-label": label } } : {}),
        rateLimit: { priority, maxWaitMs },
      });

    const first = send(undefined, 0, 1_000);
    await vi.advanceTimersByTimeAsync(0);
    const low = send("low", 1);
    const high = send("high", 3);
    const mid = send("mid", 2);
    await vi.advanceTimersByTimeAsync(5_000);
    await Promise.all([first, low, high, mid]);

    expect(order).toEqual(["first", "high", "mid", "low"]);
  });
});
