import {
  graphqlRequest,
  hasErrors,
  extractErrorMessage,
  isUnauthorizedError,
  loginError,
  networkError,
  DEFAULT_GRAPHQL_ENDPOINT,
  LOGIN_MUTATION,
  REFRESH_TOKEN_MUTATION,
  ME_QUERY,
  type PyloUser,
  type AuthResult,
  type GraphQLResponse,
  type LoginResponse,
  type RefreshTokenResponse,
  type MeResponse,
} from "@pylo/auth";
import type { RequireAuthOptions } from "./types.js";
import { NotAuthenticatedError } from "./types.js";
import { getAuthToken, getRefreshToken, setAuthCookies, clearAuthCookies } from "./cookies.js";

export const getEndpoint = (): string =>
  process.env.PYLO_GRAPHQL_ENDPOINT ?? process.env.GRAPHQL_ENDPOINT ?? DEFAULT_GRAPHQL_ENDPOINT;

/**
 * Get the currently authenticated user.
 * Returns null if not authenticated.
 *
 * @example
 * ```ts
 * import { getUser } from '@pylo/auth-nextjs'
 *
 * export default async function ProfilePage() {
 *   const user = await getUser()
 *
 *   if (!user) {
 *     return <p>Not logged in</p>
 *   }
 *
 *   return <p>Email: {user.email}</p>
 * }
 * ```
 */
export async function getUser(): Promise<PyloUser | null> {
  const token = await getAuthToken();
  if (!token) return null;

  return fetchUser(token, getEndpoint());
}

async function fetchUser(token: string, endpoint: string): Promise<PyloUser | null> {
  const response = await graphqlRequest<MeResponse>(
    endpoint,
    ME_QUERY,
    undefined,
    { token }
  );

  if (hasErrors(response) || !response.data) {
    return null;
  }

  return response.data.me.current_user.data;
}

/**
 * Check if the current request is authenticated.
 *
 * @example
 * ```ts
 * import { loggedIn } from '@pylo/auth-nextjs'
 *
 * export default async function Page() {
 *   if (await loggedIn()) {
 *     return <AuthenticatedContent />
 *   }
 *   return <PublicContent />
 * }
 * ```
 */
export async function loggedIn(): Promise<boolean> {
  const token = await getAuthToken();
  return token !== undefined;
}

/**
 * Get the user or handle unauthenticated requests.
 *
 * Supports two modes:
 * - `"redirect"` (default): Redirects to the login page. Use in Server Components / pages.
 * - `"throw"`: Throws a `NotAuthenticatedError`. Use in API Route Handlers.
 *
 * @example Server Component (default redirect mode)
 * ```ts
 * import { requireAuth } from '@pylo/auth-nextjs'
 *
 * export default async function DashboardPage() {
 *   const user = await requireAuth()
 *   return <Dashboard user={user} />
 * }
 * ```
 *
 * @example API Route Handler (throw mode)
 * ```ts
 * import { requireAuth } from '@pylo/auth-nextjs'
 *
 * export async function GET() {
 *   const user = await requireAuth({ mode: "throw" })
 *   return Response.json({ user })
 * }
 * ```
 */
export async function requireAuth(options?: RequireAuthOptions): Promise<PyloUser> {
  const user = await getUser();

  if (!user) {
    if (options?.mode === "throw") {
      throw new NotAuthenticatedError();
    }

    // Lazy import to avoid pulling in next/navigation at module parse time,
    // which fails in Route Handlers where app-router-context is unavailable.
    const nav = await import("next/navigation.js");
    const redirectTo = options?.redirectTo ?? "/auth/login";
    nav.redirect(redirectTo);
    // redirect() throws internally and never returns, but TS doesn't know that
    // from a dynamic import. This line is unreachable.
    throw new Error("Unreachable");
  }

  return user;
}

export interface LoginOptions {
  /**
   * The app to log in to. Default: `PYLO_APP_ID`, which names the session cookies in any case.
   */
  appId?: string;
  /** GraphQL API endpoint. Default: `PYLO_GRAPHQL_ENDPOINT` */
  endpoint?: string;
}

/**
 * Authenticate a user with email and password.
 * Sets auth cookies on success.
 *
 * @example
 * ```ts
 * 'use server'
 * import { login } from '@pylo/auth-nextjs'
 *
 * export async function loginAction(formData: FormData) {
 *   const email = formData.get('email') as string
 *   const password = formData.get('password') as string
 *   return login(email, password)
 * }
 * ```
 */
export async function login(
  email: string,
  password: string,
  options: LoginOptions = {},
): Promise<AuthResult> {
  return startSession({ email, password, ...appInput(options) }, options);
}

/**
 * Authenticate a user with a code sent by email.
 * Sets auth cookies on success. Request the code in the browser, with `requestLoginCode` from
 * `@pylo/auth-nextjs/client`.
 *
 * @example
 * ```ts
 * 'use server'
 * import { loginWithCode } from '@pylo/auth-nextjs'
 *
 * export async function loginWithCodeAction(email: string, code: string) {
 *   const { success, error } = await loginWithCode(email, code)
 *   return { success, error }
 * }
 * ```
 */
export async function loginWithCode(
  email: string,
  code: string,
  options: LoginOptions = {},
): Promise<AuthResult> {
  return startSession({ email, login_code: code, ...appInput(options) }, options);
}

/**
 * Redeem the code of an invite or a password reset: sets the user's password and logs them in.
 * The code names the user and the app, so it needs neither.
 */
export async function loginWithInvite(
  inviteCode: string,
  password: string,
  options: Pick<LoginOptions, "endpoint"> = {},
): Promise<AuthResult> {
  return startSession({ password, pylo_user_invite_code: inviteCode }, options);
}

function appInput({ appId = process.env.PYLO_APP_ID }: LoginOptions) {
  return appId ? { pylo_app_id: appId } : {};
}

async function startSession(
  input: Record<string, string>,
  { endpoint = getEndpoint() }: Pick<LoginOptions, "endpoint">,
): Promise<AuthResult> {
  let response: GraphQLResponse<LoginResponse>;
  try {
    response = await graphqlRequest<LoginResponse>(endpoint, LOGIN_MUTATION, { input });
  } catch (error) {
    return { success: false, error: networkError(error) };
  }

  const error = loginError(response);
  if (error) return { success: false, error };

  const { auth_token, refresh_token } = response.data!.login.data;

  await setAuthCookies(auth_token, refresh_token);

  // With the new token: `getAuthToken` can still see the one the request came with.
  const user = await fetchUser(auth_token, endpoint).catch(() => null);

  return {
    success: true,
    authToken: auth_token,
    refreshToken: refresh_token,
    ...(user ? { user } : {}),
  };
}

/**
 * Clear auth cookies and end the session.
 *
 * @example
 * ```ts
 * 'use server'
 * import { logout } from '@pylo/auth-nextjs'
 * import { redirect } from 'next/navigation'
 *
 * export async function logoutAction() {
 *   await logout()
 *   redirect('/auth/login')
 * }
 * ```
 */
export async function logout(): Promise<void> {
  await clearAuthCookies();
}

/**
 * Manually refresh the auth token.
 * Usually not needed since middleware handles this automatically.
 */
export async function refreshTokens(): Promise<AuthResult> {
  const refreshToken = await getRefreshToken();

  if (!refreshToken) {
    return {
      success: false,
      error: { code: "TOKEN_EXPIRED", message: "No refresh token" },
    };
  }

  const response = await graphqlRequest<RefreshTokenResponse>(
    getEndpoint(),
    REFRESH_TOKEN_MUTATION,
    { input: { refresh_token: refreshToken } }
  );

  if (hasErrors(response)) {
    const message = extractErrorMessage(response.errors) ?? "Refresh failed";
    // Only end the session when the refresh token itself was rejected. A
    // transient backend error (5xx, mid-deploy, etc.) must NOT clear cookies,
    // otherwise every backend blip logs the user out.
    if (isUnauthorizedError(response)) {
      await clearAuthCookies();
      return {
        success: false,
        error: { code: "TOKEN_EXPIRED", message },
      };
    }
    return {
      success: false,
      error: { code: "SERVER_ERROR", message },
    };
  }

  if (!response.data) {
    // No errors but no data either - treat as a transient server problem and
    // keep the session rather than logging the user out.
    return {
      success: false,
      error: { code: "SERVER_ERROR", message: "No data returned" },
    };
  }

  const { auth_token, refresh_token } = response.data.refreshToken.data;

  await setAuthCookies(auth_token, refresh_token);

  return {
    success: true,
    authToken: auth_token,
    refreshToken: refresh_token,
  };
}
