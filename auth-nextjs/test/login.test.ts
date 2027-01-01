import { beforeEach, describe, expect, it, vi } from "vitest";

const graphqlRequest = vi.fn();
const setCookie = vi.fn();

vi.mock("next/headers.js", () => ({
  cookies: async () => ({ get: () => undefined, set: setCookie, delete: () => {} }),
  headers: async () => new Headers(),
}));

vi.mock("@pylo/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@pylo/auth")>();
  return { ...actual, graphqlRequest };
});

const { login, loginWithCode, loginWithInvite } = await import("../src/server.js");

const user = { id: "u1", email: "a@b.c" };

const acceptLogin = () =>
  graphqlRequest
    .mockResolvedValueOnce({
      data: { login: { data: { auth_token: "a1", refresh_token: "r1" } } },
    })
    .mockResolvedValueOnce({ data: { me: { current_user: { data: user } } } });

beforeEach(() => {
  graphqlRequest.mockReset();
  setCookie.mockClear();
  process.env.PYLO_APP_ID = "app1";
});

describe("loginWithCode", () => {
  it("logs in with the code alone and sets the cookies", async () => {
    acceptLogin();

    expect(await loginWithCode("a@b.c", "K7M-4QX")).toMatchObject({
      success: true,
      authToken: "a1",
      user,
    });
    expect(graphqlRequest.mock.calls[0]?.[2]).toEqual({
      input: { email: "a@b.c", login_code: "K7M-4QX", pylo_app_id: "app1" },
    });
    expect(setCookie).toHaveBeenCalled();
  });

  it("sets no cookies for a wrong code", async () => {
    graphqlRequest.mockResolvedValue({
      errors: [{ message: "Unauthenticated.", extensions: { code: "UNAUTHENTICATED" } }],
    });

    expect((await loginWithCode("a@b.c", "WRONG1")).error?.code).toBe("INVALID_CREDENTIALS");
    expect(setCookie).not.toHaveBeenCalled();
  });
});

describe("login", () => {
  it("takes the app and the endpoint per call", async () => {
    acceptLogin();

    await login("a@b.c", "pw", { appId: "app2", endpoint: "https://other.test/graphql" });

    expect(graphqlRequest.mock.calls[0]?.[0]).toBe("https://other.test/graphql");
    expect(graphqlRequest.mock.calls[0]?.[2]).toEqual({
      input: { email: "a@b.c", password: "pw", pylo_app_id: "app2" },
    });
    // the user is read from the same endpoint, with the new token
    expect(graphqlRequest.mock.calls[1]?.[0]).toBe("https://other.test/graphql");
    expect(graphqlRequest.mock.calls[1]?.[3]).toEqual({ token: "a1" });
    expect(setCookie.mock.calls[0]?.[0]).toBe("pylo_auth_token_app1");
  });

  it("stays logged in when the user cannot be read afterwards", async () => {
    graphqlRequest
      .mockResolvedValueOnce({
        data: { login: { data: { auth_token: "a1", refresh_token: "r1" } } },
      })
      .mockRejectedValueOnce(new Error("offline"));

    expect(await login("a@b.c", "pw")).toEqual({
      success: true,
      authToken: "a1",
      refreshToken: "r1",
    });
  });

  it("reports an unreachable API instead of throwing", async () => {
    graphqlRequest.mockRejectedValue(new Error("offline"));
    expect((await login("a@b.c", "pw")).error?.code).toBe("NETWORK_ERROR");
  });
});

describe("loginWithInvite", () => {
  it("sends only the code and the new password", async () => {
    acceptLogin();

    expect((await loginWithInvite("invite-1", "pw")).success).toBe(true);
    expect(graphqlRequest.mock.calls[0]?.[2]).toEqual({
      input: { password: "pw", pylo_user_invite_code: "invite-1" },
    });
  });
});
