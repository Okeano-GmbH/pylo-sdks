import { describe, expect, it } from "vitest";
import { loginError } from "../src/login-error.js";

describe("loginError", () => {
  it.each([
    ["UNAUTHENTICATED", "INVALID_CREDENTIALS"],
    ["TOO_MANY_REQUESTS", "TOO_MANY_REQUESTS"],
    ["NO_ACCESS_TO_CUSTOMER", "NO_ACCESS"],
    ["VALIDATION_ERROR", "VALIDATION_ERROR"],
    ["INTERNAL_SERVER_ERROR", "SERVER_ERROR"],
  ])("maps %s", (code, expected) => {
    expect(loginError({ errors: [{ message: "no", extensions: { code } }] })?.code).toBe(expected);
  });
});
