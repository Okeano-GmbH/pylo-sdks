/**
 * Pylo user object returned from the API
 */
export interface PyloUser {
  id: string;
  email: string;
}

/**
 * Configuration options for Pylo Auth
 */
export interface PyloAuthConfig {
  /** GraphQL API endpoint. Default: 'https://api.pyloapp.com/graphql' */
  graphqlEndpoint?: string;
  /** Seconds before token expiry to trigger refresh. Default: 60 */
  tokenRefreshBuffer?: number;
}

/**
 * Cookie configuration options
 */
export interface CookieOptions {
  /** Use HTTPS only. Default: true in production */
  secure?: boolean;
  /** CSRF protection setting. Default: 'lax' */
  sameSite?: "strict" | "lax" | "none";
  /** Cookie domain for cross-subdomain sharing */
  domain?: string;
  /** Cookie path. Default: '/' */
  path?: string;
  /** Auth token lifetime in seconds. Default: 3600 (1 hour) */
  authMaxAge?: number;
  /** Refresh token lifetime in seconds. Default: 604800 (7 days) */
  refreshMaxAge?: number;
}

/**
 * Authentication result returned from login/refresh operations
 */
export interface AuthResult {
  success: boolean;
  user?: PyloUser;
  authToken?: string;
  refreshToken?: string;
  error?: AuthError;
}

export type SocialProvider = "google" | "microsoft";

/**
 * Authentication error
 */
export interface AuthError {
  code:
    | "INVALID_CREDENTIALS"
    | "TOKEN_EXPIRED"
    | "NETWORK_ERROR"
    | "SERVER_ERROR"
    | "LOGIN_FAILED"
    | "CANCELLED"
    /** An input was rejected, such as an invalid email address. `message` says why. */
    | "VALIDATION_ERROR"
    /** The account exists, but not in the app's customer. */
    | "NO_ACCESS"
    | "TOO_MANY_REQUESTS";
  message: string;
}

/**
 * Options for shouldRefreshToken
 */
export interface ShouldRefreshTokenOptions {
  /** Share of the token's lifetime that must elapse before it is refreshed. Default: 0.75 */
  elapsedFraction?: number;
  /** Lower bound on the buffer, used when the token carries no `iat`. Default: 10 */
  minBufferSeconds?: number;
}

/**
 * JWT token payload
 */
export interface TokenPayload {
  sub: string;
  email?: string;
  exp: number;
  iat: number;
}

/**
 * GraphQL response structure
 */
export interface GraphQLResponse<T> {
  data?: T;
  errors?: GraphQLError[] | CustomGraphQLError;
}

/**
 * Error codes the API sets on `extensions.code`. `NETWORK_ERROR` is the one the
 * SDK synthesizes itself, for a response that never reached the API intact.
 */
export type PyloErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "VALIDATION_ERROR"
  | "NOT_FOUND"
  | "TOO_MANY_REQUESTS"
  | "NO_ACCESS_TO_CUSTOMER"
  | "GRAPHQL_PARSE_FAILED"
  | "GRAPHQL_VALIDATION_FAILED"
  | "DATABASE_ERROR"
  | "INTERNAL_SERVER_ERROR"
  | "NETWORK_ERROR";

/**
 * Standard GraphQL error
 */
export interface GraphQLError {
  message: string;
  /** The SDK sets `httpStatus` on errors from a non-2xx response, and `retryAfter` to the `Retry-After` header of a 429. */
  extensions?: { code?: PyloErrorCode | string; httpStatus?: number; retryAfter?: string };
}

/**
 * Custom Pylo GraphQL error format
 */
export interface CustomGraphQLError {
  referenceId?: string;
  generalError?: {
    errorCode?: PyloErrorCode | string;
    message?: string;
  };
}

/**
 * Login API response
 */
export interface LoginResponse {
  login: {
    data: {
      auth_token: string;
      refresh_token: string;
    };
  };
}

/**
 * Login code request API response
 */
export interface RequestLoginCodeResponse {
  requestLoginCode: {
    data: {
      success: boolean;
    };
  };
}

/**
 * Refresh token API response
 */
export interface RefreshTokenResponse {
  refreshToken: {
    data: {
      auth_token: string;
      refresh_token: string;
    };
  };
}

/**
 * Me query API response
 */
export interface MeResponse {
  me: {
    current_user: {
      data: PyloUser;
    };
  };
}

/**
 * Login handoff redemption API response
 */
export interface LoginHandoffResponse {
  redeemLoginHandoff: {
    data: {
      auth_token: string;
      refresh_token: string;
      redirect: string | null;
    };
  };
}
