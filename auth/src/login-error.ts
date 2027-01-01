import { extractErrorCode, extractErrorMessage, hasErrors } from "./graphql.js";
import type { AuthError, GraphQLResponse, LoginResponse } from "./types.js";

export const networkError = (error: unknown): AuthError => ({
  code: "NETWORK_ERROR",
  message: error instanceof Error ? error.message : "Pylo could not be reached",
});

/** Why a login failed, or `null` if it did not. */
export function loginError(response: GraphQLResponse<LoginResponse>): AuthError | null {
  if (!hasErrors(response)) {
    return response.data ? null : { code: "SERVER_ERROR", message: "No data returned" };
  }

  const code = ((): AuthError["code"] => {
    switch (extractErrorCode(response.errors)) {
      case "UNAUTHENTICATED":
        return "INVALID_CREDENTIALS";
      case "TOO_MANY_REQUESTS":
        return "TOO_MANY_REQUESTS";
      case "NO_ACCESS_TO_CUSTOMER":
        return "NO_ACCESS";
      case "VALIDATION_ERROR":
        return "VALIDATION_ERROR";
      default:
        return "SERVER_ERROR";
    }
  })();

  return { code, message: extractErrorMessage(response.errors) ?? "Login failed" };
}
