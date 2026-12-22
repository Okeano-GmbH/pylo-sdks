import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const graphqlRequest = vi.fn();

vi.mock("@pylo/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@pylo/auth")>();
  return { ...actual, graphqlRequest };
});
vi.mock("@pylo/auth-nextjs/core", () => ({ getAuthToken: async () => "user-token" }));

const { createPyloServer } = await import("../src/server.js");

interface TestSchema {
  contact: {
    fields: { id: string };
    relations: Record<never, never>;
    updateInput: Record<string, never>;
  };
}

beforeEach(() => {
  graphqlRequest.mockReset();
  graphqlRequest.mockResolvedValue({ data: { contactList: { data: [] } } });
});

describe("createPyloServer rateLimit", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it.each([
    ["an API key", { apiKey: "k" }, { apiKey: "k" }, 2],
    ["the signed-in user", {}, { token: "user-token" }, 1],
    ["an override", { rateLimit: { maxWaitMs: 5_000 } }, { token: "user-token" }, 2],
  ])("with %s", async (_name, options, credentials, sent) => {
    graphqlRequest.mockResolvedValueOnce({
      errors: [{ message: "Too Many Attempts.", extensions: { httpStatus: 429, retryAfter: "1" } }],
    });
    const settled = Promise.allSettled([
      createPyloServer<TestSchema>(options).contact.list({ select: { id: true } }),
    ]);
    // Clears the block an earlier case left on the same token.
    await vi.advanceTimersByTimeAsync(3_000);
    await settled;

    expect(graphqlRequest).toHaveBeenCalledTimes(sent);
    expect(graphqlRequest.mock.calls[0]?.[3]).toMatchObject(credentials);
  });
});
