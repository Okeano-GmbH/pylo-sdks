import { describe, it, expect, vi, beforeEach } from "vitest";

const graphqlRequest = vi.fn();

vi.mock("@pylo/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@pylo/auth")>();
  return { ...actual, graphqlRequest };
});

const { createSessionStore } = await import("../src/session/store.js");
const { createMemoryStorage } = await import("../src/session/storage.js");
const { REDEEM_LOGIN_HANDOFF_MUTATION } = await import("@pylo/auth");

function makeToken(payload: Record<string, unknown>): string {
  const b64 = (value: object) => btoa(JSON.stringify(value)).replace(/=+$/, "");
  return `${b64({ alg: "none" })}.${b64(payload)}.sig`;
}

// exp far out, iat now — `shouldRefreshToken` leaves this alone.
const fresh = (): string => {
  const now = Math.floor(Date.now() / 1000);
  return makeToken({ sub: "u1", iat: now, exp: now + 3600 });
};

// 90% of its lifetime elapsed — past the default 0.75 threshold.
const stale = (): string => {
  const now = Math.floor(Date.now() / 1000);
  return makeToken({ sub: "u1", iat: now - 900, exp: now + 100 });
};

const options = () => ({
  endpoint: "https://api.test/graphql",
  storage: createMemoryStorage(),
});

beforeEach(() => {
  graphqlRequest.mockReset();
});

describe("init", () => {
  it("starts loading and settles logged out with no stored token", async () => {
    const store = createSessionStore(options());
    expect(store.getState().status).toBe("loading");
    await store.init();
    expect(store.getState()).toEqual({ status: "loggedOut", token: null });
  });

  it("settles logged in when storage holds a token", async () => {
    const storage = createMemoryStorage();
    const token = fresh();
    await storage.setItem("pylo.auth_token", token);
    await storage.setItem("pylo.refresh_token", "r1");

    const store = createSessionStore({ ...options(), storage });
    await store.init();

    expect(store.getState()).toEqual({ status: "loggedIn", token });
  });

  it("namespaces its keys with the configured prefix", async () => {
    const storage = createMemoryStorage();
    const token = fresh();
    await storage.setItem("tenant-a.auth_token", token);

    const store = createSessionStore({ ...options(), storage, keyPrefix: "tenant-a" });
    await store.init();

    expect(store.getState().token).toBe(token);
  });

  it("settles logged out when storage cannot be read", async () => {
    const storage = createMemoryStorage();
    storage.getItem = async () => {
      throw new Error("keystore locked");
    };

    const store = createSessionStore({ ...options(), storage });
    await store.init();

    expect(store.getState()).toEqual({ status: "loggedOut", token: null });
  });

  it("reads storage once however often it is called", async () => {
    const storage = createMemoryStorage();
    const getItem = vi.spyOn(storage, "getItem");

    const store = createSessionStore({ ...options(), storage });
    await Promise.all([store.init(), store.init()]);
    await store.init();

    expect(getItem).toHaveBeenCalledTimes(2);
  });
});

describe("login", () => {
  it("stores both tokens and signs in", async () => {
    const token = fresh();
    graphqlRequest.mockResolvedValue({
      data: { login: { data: { auth_token: token, refresh_token: "r1" } } },
    });

    const storage = createMemoryStorage();
    const store = createSessionStore({ ...options(), storage });
    await store.init();

    const result = await store.login("a@b.c", "pw");

    expect(result.success).toBe(true);
    expect(store.getState()).toEqual({ status: "loggedIn", token });
    expect(await storage.getItem("pylo.refresh_token")).toBe("r1");
  });

  it("notifies onLogin after a login but not after a refresh", async () => {
    const onLogin = vi.fn();
    graphqlRequest.mockResolvedValue({
      data: { login: { data: { auth_token: stale(), refresh_token: "r1" } } },
    });

    const store = createSessionStore({ ...options(), onLogin });
    await store.login("a@b.c", "pw");
    expect(onLogin).toHaveBeenCalledTimes(1);

    graphqlRequest.mockResolvedValue({
      data: { refreshToken: { data: { auth_token: fresh(), refresh_token: "r2" } } },
    });
    await store.getToken();
    expect(graphqlRequest).toHaveBeenCalledTimes(2);
    expect(onLogin).toHaveBeenCalledTimes(1);
  });

  it("reports failure without logging in", async () => {
    graphqlRequest.mockResolvedValue({
      errors: [{ message: "Bad credentials", extensions: { code: "UNAUTHENTICATED" } }],
    });

    const store = createSessionStore(options());
    await store.init();
    const result = await store.login("a@b.c", "wrong");

    expect(result.success).toBe(false);
    expect(result.error?.code).toBe("INVALID_CREDENTIALS");
    expect(store.getState().status).toBe("loggedOut");
  });

  it("sends the app id when one is configured", async () => {
    graphqlRequest.mockResolvedValue({
      data: { login: { data: { auth_token: fresh(), refresh_token: "r1" } } },
    });

    const store = createSessionStore({ ...options(), appId: "app-1" });
    await store.init();
    await store.login("a@b.c", "pw");

    expect(graphqlRequest.mock.calls[0]?.[2]).toEqual({
      input: { email: "a@b.c", password: "pw", pylo_app_id: "app-1" },
    });
  });

  it("omits the app id when none is configured", async () => {
    graphqlRequest.mockResolvedValue({
      data: { login: { data: { auth_token: fresh(), refresh_token: "r1" } } },
    });

    const store = createSessionStore(options());
    await store.init();
    await store.login("a@b.c", "pw");

    expect(graphqlRequest.mock.calls[0]?.[2]).toEqual({
      input: { email: "a@b.c", password: "pw" },
    });
  });
});

describe("loginWithCode", () => {
  it("sends the code without a password and signs in", async () => {
    const token = fresh();
    graphqlRequest.mockResolvedValue({
      data: { login: { data: { auth_token: token, refresh_token: "r1" } } },
    });

    const store = createSessionStore({ ...options(), appId: "app-1" });
    const result = await store.loginWithCode("a@b.c", "K7M-4QX");

    expect(result.success).toBe(true);
    expect(store.getState()).toEqual({ status: "loggedIn", token });
    expect(graphqlRequest.mock.calls[0]?.[2]).toEqual({
      input: { email: "a@b.c", login_code: "K7M-4QX", pylo_app_id: "app-1" },
    });
  });

  it("tells a reached limit from a wrong code", async () => {
    graphqlRequest.mockResolvedValue({
      errors: [{ message: "Too many", extensions: { code: "TOO_MANY_REQUESTS" } }],
    });

    const store = createSessionStore(options());
    const result = await store.loginWithCode("a@b.c", "K7M-4QX");

    expect(result.error?.code).toBe("TOO_MANY_REQUESTS");
    expect(store.getState().status).toBe("loggedOut");
  });
});

describe("loginWithInvite", () => {
  it("sends only the code and the new password", async () => {
    graphqlRequest.mockResolvedValue({
      data: { login: { data: { auth_token: fresh(), refresh_token: "r1" } } },
    });

    const store = createSessionStore({ ...options(), appId: "app-1" });

    expect((await store.loginWithInvite("invite-1", "pw")).success).toBe(true);
    expect(graphqlRequest.mock.calls[0]?.[2]).toEqual({
      input: { password: "pw", pylo_user_invite_code: "invite-1" },
    });
  });
});

describe("redeemHandoff", () => {
  const redeemed = (token: string, redirect: string | null) => ({
    data: {
      redeemLoginHandoff: { data: { auth_token: token, refresh_token: "r1", redirect } },
    },
  });

  it("sends the code and verifier, stores both tokens and signs in", async () => {
    const token = fresh();
    graphqlRequest.mockResolvedValue(redeemed(token, "/x"));
    const onLogin = vi.fn();
    const storage = createMemoryStorage();
    const store = createSessionStore({ ...options(), storage, onLogin });
    await store.init();

    const result = await store.redeemHandoff("c", "v");

    expect(graphqlRequest.mock.calls[0]?.[1]).toBe(REDEEM_LOGIN_HANDOFF_MUTATION);
    expect(graphqlRequest.mock.calls[0]?.[2]).toEqual({
      input: { code: "c", handoff_verifier: "v" },
    });
    expect(result).toMatchObject({ success: true, authToken: token, redirect: "/x" });
    expect(store.getState()).toEqual({ status: "loggedIn", token });
    expect(await storage.getItem("pylo.refresh_token")).toBe("r1");
    expect(onLogin).toHaveBeenCalledTimes(1);
  });

  it("drops a redirect that leaves the app", async () => {
    graphqlRequest.mockResolvedValue(redeemed(fresh(), "//evil.com"));
    const store = createSessionStore(options());

    const result = await store.redeemHandoff("c", "v");

    expect(result.success).toBe(true);
    expect(result.redirect).toBeUndefined();
  });

  it("leaves an existing session alone when the code is rejected", async () => {
    const storage = createMemoryStorage();
    const token = fresh();
    await storage.setItem("pylo.auth_token", token);
    await storage.setItem("pylo.refresh_token", "r1");
    const onLogout = vi.fn();
    graphqlRequest.mockResolvedValue({
      errors: [{ message: "Invalid code", extensions: { code: "UNAUTHENTICATED" } }],
    });

    const store = createSessionStore({ ...options(), storage, onLogout });
    await store.init();
    const result = await store.redeemHandoff("c", "v");

    expect(result.success).toBe(false);
    expect(result.error?.code).toBe("LOGIN_FAILED");
    expect(store.getState()).toEqual({ status: "loggedIn", token });
    expect(await storage.getItem("pylo.refresh_token")).toBe("r1");
    expect(onLogout).not.toHaveBeenCalled();
  });
});

describe("redeemHandoff before init settles", () => {
  it("stays logged in when slow storage finishes loading after the redeem", async () => {
    const memory = createMemoryStorage();
    const storage = {
      ...memory,
      getItem: async (key: string) => {
        const value = await memory.getItem(key);
        await new Promise((resolve) => setTimeout(resolve, 20));
        return value;
      },
    };
    const token = fresh();
    graphqlRequest.mockResolvedValue({
      data: { redeemLoginHandoff: { data: { auth_token: token, refresh_token: "r1", redirect: null } } },
    });

    const store = createSessionStore({ ...options(), storage });
    void store.init();
    const result = await store.redeemHandoff("c", "v");
    await store.init();

    expect(result.success).toBe(true);
    expect(store.getState()).toEqual({ status: "loggedIn", token });
  });
});

describe("redeemHandoff network failure", () => {
  it("resolves a failure and keeps the existing session", async () => {
    const storage = createMemoryStorage();
    const token = fresh();
    await storage.setItem("pylo.auth_token", token);
    await storage.setItem("pylo.refresh_token", "r1");
    const onLogout = vi.fn();
    graphqlRequest.mockRejectedValue(new TypeError("Failed to fetch"));

    const store = createSessionStore({ ...options(), storage, onLogout });
    await store.init();
    const result = await store.redeemHandoff("c", "v");

    expect(result).toEqual({
      success: false,
      error: { code: "LOGIN_FAILED", message: "Failed to fetch" },
    });
    expect(store.getState()).toEqual({ status: "loggedIn", token });
    expect(await storage.getItem("pylo.refresh_token")).toBe("r1");
    expect(onLogout).not.toHaveBeenCalled();
  });
});

describe("getToken", () => {
  it("refreshes a token that is past its threshold", async () => {
    const storage = createMemoryStorage();
    await storage.setItem("pylo.auth_token", stale());
    await storage.setItem("pylo.refresh_token", "r1");

    const rotated = fresh();
    graphqlRequest.mockResolvedValue({
      data: { refreshToken: { data: { auth_token: rotated, refresh_token: "r2" } } },
    });

    const store = createSessionStore({ ...options(), storage });
    await store.init();

    expect(await store.getToken()).toBe(rotated);
    expect(await storage.getItem("pylo.refresh_token")).toBe("r2");
  });

  it("issues one refresh for concurrent callers", async () => {
    const storage = createMemoryStorage();
    await storage.setItem("pylo.auth_token", stale());
    await storage.setItem("pylo.refresh_token", "r1");

    graphqlRequest.mockResolvedValue({
      data: { refreshToken: { data: { auth_token: fresh(), refresh_token: "r2" } } },
    });

    const store = createSessionStore({ ...options(), storage });
    await store.init();

    await Promise.all([store.getToken(), store.getToken(), store.getToken()]);

    expect(graphqlRequest).toHaveBeenCalledTimes(1);
  });

  it("leaves a fresh token alone", async () => {
    const storage = createMemoryStorage();
    const token = fresh();
    await storage.setItem("pylo.auth_token", token);
    await storage.setItem("pylo.refresh_token", "r1");

    const store = createSessionStore({ ...options(), storage });
    await store.init();

    expect(await store.getToken()).toBe(token);
    expect(graphqlRequest).not.toHaveBeenCalled();
  });

  it("waits for init before answering", async () => {
    const storage = createMemoryStorage();
    const token = fresh();
    await storage.setItem("pylo.auth_token", token);

    // No explicit init: a hook mounting before the provider's effect.
    const store = createSessionStore({ ...options(), storage });
    expect(store.getState().status).toBe("loading");

    await expect(store.getToken()).resolves.toBe(token);
    expect(store.getState().status).toBe("loggedIn");
  });

  it("returns null when there is no session", async () => {
    const store = createSessionStore(options());
    await store.init();
    expect(await store.getToken()).toBeNull();
    expect(graphqlRequest).not.toHaveBeenCalled();
  });
});

describe("refresh failure", () => {
  it("signs out when the refresh token itself is rejected", async () => {
    const storage = createMemoryStorage();
    await storage.setItem("pylo.auth_token", stale());
    await storage.setItem("pylo.refresh_token", "r1");
    const onLogout = vi.fn();

    graphqlRequest.mockResolvedValue({
      errors: [{ message: "Invalid token", extensions: { code: "UNAUTHENTICATED" } }],
    });

    const store = createSessionStore({ ...options(), storage, onLogout });
    await store.init();
    await store.getToken();

    expect(store.getState()).toEqual({ status: "loggedOut", token: null });
    expect(await storage.getItem("pylo.refresh_token")).toBeNull();
    expect(onLogout).toHaveBeenCalledTimes(1);
  });

  it("keeps the session on a transient server error", async () => {
    const storage = createMemoryStorage();
    await storage.setItem("pylo.auth_token", stale());
    await storage.setItem("pylo.refresh_token", "r1");
    const onLogout = vi.fn();

    graphqlRequest.mockResolvedValue({
      errors: [{ message: "boom", extensions: { code: "INTERNAL_SERVER_ERROR" } }],
    });

    const store = createSessionStore({ ...options(), storage, onLogout });
    await store.init();
    await store.getToken();

    expect(store.getState().status).toBe("loggedIn");
    expect(await storage.getItem("pylo.refresh_token")).toBe("r1");
    expect(onLogout).not.toHaveBeenCalled();
  });

  it("signs out when a stored session has no refresh token", async () => {
    const storage = createMemoryStorage();
    await storage.setItem("pylo.auth_token", stale());

    const store = createSessionStore({ ...options(), storage });
    await store.init();

    expect(await store.getToken()).toBeNull();
    expect(store.getState().status).toBe("loggedOut");
    expect(graphqlRequest).not.toHaveBeenCalled();
  });
});

describe("refresh while logged out", () => {
  it("returns null without touching storage, state or the cache", async () => {
    const onLogout = vi.fn();
    const store = createSessionStore({ ...options(), onLogout });
    await store.init();
    const listener = vi.fn();
    store.subscribe(listener);

    expect(await store.refresh()).toBeNull();

    expect(graphqlRequest).not.toHaveBeenCalled();
    expect(onLogout).not.toHaveBeenCalled();
    expect(listener).not.toHaveBeenCalled();
    expect(store.getState().status).toBe("loggedOut");
  });
});

describe("logout", () => {
  it("clears storage and state", async () => {
    const storage = createMemoryStorage();
    await storage.setItem("pylo.auth_token", fresh());
    await storage.setItem("pylo.refresh_token", "r1");
    const onLogout = vi.fn();

    const store = createSessionStore({ ...options(), storage, onLogout });
    await store.init();
    await store.logout();

    expect(store.getState()).toEqual({ status: "loggedOut", token: null });
    expect(await storage.getItem("pylo.auth_token")).toBeNull();
    expect(onLogout).toHaveBeenCalledTimes(1);
  });
});

describe("subscribe", () => {
  it("notifies on every state change and stops after unsubscribe", async () => {
    const listener = vi.fn();
    const store = createSessionStore(options());
    const unsubscribe = store.subscribe(listener);

    await store.init();
    expect(listener).toHaveBeenCalled();

    unsubscribe();
    const before = listener.mock.calls.length;
    await store.logout();
    expect(listener.mock.calls.length).toBe(before);
  });
});
