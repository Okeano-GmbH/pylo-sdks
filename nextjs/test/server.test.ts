import { describe, it, expect, vi, beforeEach } from "vitest";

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
  it.each([
    ["an API key", { apiKey: "k" }, { apiKey: "k", rateLimit: {} }],
    ["the signed-in user", {}, { token: "user-token", rateLimit: false }],
    ["an override", { rateLimit: { maxWaitMs: 5 } }, { rateLimit: { maxWaitMs: 5 } }],
  ])("with %s", async (_name, options, sent) => {
    await createPyloServer<TestSchema>(options).contact.list({ select: { id: true } });

    expect(graphqlRequest.mock.calls[0]?.[3]).toMatchObject(sent);
  });
});
