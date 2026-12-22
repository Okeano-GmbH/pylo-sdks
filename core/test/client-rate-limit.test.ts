import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const graphqlRequest = vi.fn();

vi.mock("@pylo/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@pylo/auth")>();
  return { ...actual, graphqlRequest };
});

const { createPyloClient } = await import("../src/client.js");

type Schema = {
  contact: {
    fields: { id: string };
    relations: Record<never, never>;
    updateInput: Record<string, never>;
  };
};

const client = (
  rateLimit?: { maxWaitMs?: number } | false,
  credentials: { token?: string; apiKey?: string } = { apiKey: "k" },
) =>
  createPyloClient<Schema>({
    endpoint: "https://api.test/graphql",
    auth: async () => credentials,
    ...(rateLimit !== undefined ? { rateLimit } : {}),
  });

const sentWhenThrottled = async (pylo: ReturnType<typeof client>) => {
  graphqlRequest.mockResolvedValueOnce({
    errors: [{ message: "Too Many Attempts.", extensions: { httpStatus: 429, retryAfter: "1" } }],
  });
  const settled = Promise.allSettled([pylo.contact.list({ select: { id: true } })]);
  await vi.advanceTimersByTimeAsync(1_000);
  await settled;
  return graphqlRequest.mock.calls.length;
};

beforeEach(() => {
  vi.useFakeTimers();
  graphqlRequest.mockReset();
  graphqlRequest.mockResolvedValue({ data: { contactList: { data: [] } } });
});

afterEach(() => void vi.useRealTimers());

describe("createPyloClient rateLimit", () => {
  it("waits by default with an API key", async () => {
    expect(await sentWhenThrottled(client(undefined, { apiKey: "default" }))).toBe(2);
  });

  it("does not wait by default with a user's token", async () => {
    expect(await sentWhenThrottled(client(undefined, { token: "t" }))).toBe(1);
  });

  it("passes the client's options on", async () => {
    expect(await sentWhenThrottled(client({ maxWaitMs: 500 }, { apiKey: "short" }))).toBe(1);
  });

  it("can be turned off", async () => {
    expect(await sentWhenThrottled(client(false, { apiKey: "off" }))).toBe(1);
  });
});
