import { afterEach, describe, expect, it, vi } from "vitest";
import { requestLoginCode } from "../src/login-code.js";

const respond = (body: unknown, status = 200) => {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};
const failWith = (code: string) => ({ errors: [{ message: "no", extensions: { code } }] });

afterEach(() => vi.unstubAllGlobals());

describe("requestLoginCode", () => {
  it("sends the address and the app", async () => {
    const fetchMock = respond({ data: { requestLoginCode: { data: { success: true } } } });

    expect(
      await requestLoginCode("a@b.c", { appId: "app-1", endpoint: "https://api.test/graphql" }),
    ).toEqual({ success: true });

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.test/graphql");
    expect(JSON.parse(init.body as string).variables).toEqual({
      input: { email: "a@b.c", pylo_app_id: "app-1" },
    });
  });

  it.each([
    ["TOO_MANY_REQUESTS", 429, "TOO_MANY_REQUESTS"],
    ["VALIDATION_ERROR", 200, "VALIDATION_ERROR"],
    ["INTERNAL_SERVER_ERROR", 500, "SERVER_ERROR"],
  ])("reports %s", async (code, status, expected) => {
    respond(failWith(code), status);
    expect((await requestLoginCode("a@b.c")).error?.code).toBe(expected);
  });

  it("reports an unreachable API instead of throwing", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    expect(await requestLoginCode("a@b.c")).toEqual({
      success: false,
      error: { code: "NETWORK_ERROR", message: "offline" },
    });
  });
});
