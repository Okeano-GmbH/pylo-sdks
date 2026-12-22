import { describe, it, expect, vi, beforeEach } from "vitest";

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

const client = (rateLimit?: { maxWaitMs?: number } | false) =>
  createPyloClient<Schema>({
    endpoint: "https://api.test/graphql",
    auth: async () => ({ apiKey: "k" }),
    ...(rateLimit !== undefined ? { rateLimit } : {}),
  });

const optionsOfLastRequest = () => graphqlRequest.mock.calls.at(-1)?.[3];

beforeEach(() => {
  graphqlRequest.mockReset();
  graphqlRequest.mockResolvedValue({ data: { contactList: { data: [] } } });
});

describe("createPyloClient rateLimit", () => {
  it("leaves waiting off by default", async () => {
    await client().contact.list({ select: { id: true } });

    expect(optionsOfLastRequest()).toMatchObject({ apiKey: "k", rateLimit: false });
  });

  it("passes the client's options on", async () => {
    await client({ maxWaitMs: 5_000 }).contact.list({ select: { id: true } });

    expect(optionsOfLastRequest()).toMatchObject({ rateLimit: { maxWaitMs: 5_000 } });
  });

  it("can be turned off", async () => {
    await client(false).contact.list({ select: { id: true } });

    expect(optionsOfLastRequest()).toMatchObject({ rateLimit: false });
  });
});
