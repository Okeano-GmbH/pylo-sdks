import { describe, it, expect, vi, beforeEach } from "vitest";

const graphqlRequest = vi.fn();

vi.mock("@pylo/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@pylo/auth")>();
  return { ...actual, graphqlRequest };
});

const { createPyloClient } = await import("../src/client.js");

const ALL = "pagination { total current_page per_page last_page has_more_pages }";

const client = (legacyPagination?: boolean) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  createPyloClient<any>({
    endpoint: "https://api.test/graphql",
    auth: async () => ({ apiKey: "k" }),
    ...(legacyPagination !== undefined ? { legacyPagination } : {}),
  });

const sentQuery = () => (graphqlRequest.mock.calls.at(-1)?.[1] as string).replace(/\s+/g, " ").trim();
const sentVariables = () => graphqlRequest.mock.calls.at(-1)?.[2];

beforeEach(() => {
  graphqlRequest.mockReset();
  graphqlRequest.mockResolvedValue({
    data: {
      contactList: { data: [] },
      contactById: { data: {} },
      pyloEventList: { data: [] },
      me: {},
    },
  });
});

describe("createPyloClient legacyPagination", () => {
  it("is off by default", async () => {
    await client().contact.list({ select: { id: true } });
    expect(sentQuery()).not.toContain("has_more_pages");
  });

  it("selects every pagination field on a list", async () => {
    await client(true).contact.list({ select: { id: true }, pagination: { page: 2 } });

    expect(sentQuery()).toContain(`contactList(pagination: $pagination) { data { id } ${ALL} }`);
    expect(sentVariables()).toEqual({ pagination: { page: 2 } });
  });

  it("selects them on a relation only when it has page arguments, at any depth", async () => {
    await client(true).contact.byId("1", {
      select: {
        parts: {
          select: { items: { select: { id: true }, pagination: { per_page: 1 } } },
        },
      },
    });

    expect(sentQuery()).toContain(
      `parts { data { items(pagination: $r_parts_items_pagination) { data { id } ${ALL} } } } }`,
    );
  });

  it("leaves a select with `_pagination` alone", async () => {
    await client(true).contact.list({
      select: {
        id: true,
        parts: { select: { id: true, _pagination: { total: true } }, pagination: { per_page: 1 } },
        _pagination: { has_more_pages: true },
      },
    });

    expect(sentQuery()).toContain("{ data { id } pagination { total } }");
    expect(sentQuery()).toContain("pagination { has_more_pages } }");
    expect(sentQuery()).not.toContain(ALL);
  });

  it("selects them on events.list, with and without options", async () => {
    await client(true).events.list();
    expect(sentQuery()).toContain(`data ${ALL} aggregations`);

    await client(true).events.list({ _pagination: { total: true } });
    expect(sentQuery()).toContain("data pagination { total } aggregations");
  });

  it("covers relations of me", async () => {
    await client(true).me({ select: { teams: { select: { id: true }, pagination: { page: 1 } } } });
    expect(sentQuery()).toContain(`{ data { id } ${ALL} }`);
  });

  it("does not change the caller's select", async () => {
    const select = { id: true, parts: { select: { id: true }, pagination: { page: 1 } } };
    const before = structuredClone(select);
    await client(true).contact.list({ select });
    expect(select).toEqual(before);
  });

  it("still requires a select", async () => {
    await expect(client(true).contact.list({ select: {} })).rejects.toThrow("requires an explicit 'select'");
  });
});
