import {
  DEFAULT_GRAPHQL_ENDPOINT,
  extractErrorCode,
  extractErrorMessage,
  graphqlRequest,
  hasErrors,
} from "./graphql.js";
import { networkError } from "./login-error.js";
import { REQUEST_LOGIN_CODE_MUTATION } from "./mutations.js";
import type {
  AuthError,
  AuthResult,
  GraphQLResponse,
  RequestLoginCodeResponse,
} from "./types.js";

/**
 * Emails a login code. Succeeds for unknown addresses too, so it does not tell who has an account.
 *
 * Call it from the browser or app: Pylo limits requests per IP address, and behind a server all
 * users share one.
 */
export async function requestLoginCode(
  email: string,
  options: { appId?: string; endpoint?: string } = {},
): Promise<AuthResult> {
  let response: GraphQLResponse<RequestLoginCodeResponse>;
  try {
    response = await graphqlRequest<RequestLoginCodeResponse>(
      options.endpoint ?? DEFAULT_GRAPHQL_ENDPOINT,
      REQUEST_LOGIN_CODE_MUTATION,
      { input: { email, ...(options.appId ? { pylo_app_id: options.appId } : {}) } },
    );
  } catch (error) {
    return { success: false, error: networkError(error) };
  }

  if (!hasErrors(response) && response.data) return { success: true };

  const code = ((): AuthError["code"] => {
    switch (extractErrorCode(response.errors)) {
      case "TOO_MANY_REQUESTS":
        return "TOO_MANY_REQUESTS";
      case "VALIDATION_ERROR":
        return "VALIDATION_ERROR";
      default:
        return "SERVER_ERROR";
    }
  })();

  return {
    success: false,
    error: { code, message: extractErrorMessage(response.errors) ?? "No data returned" },
  };
}
