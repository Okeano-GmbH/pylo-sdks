import type {
  GraphQLResponse,
  GraphQLError,
  CustomGraphQLError,
  PyloErrorCode,
} from "./types.js";

export const DEFAULT_GRAPHQL_ENDPOINT = "https://api.pyloapp.com/graphql";

/**
 * Extract error message from GraphQL response errors
 */
export function extractErrorMessage(
  errors: GraphQLError[] | CustomGraphQLError | undefined
): string | null {
  if (!errors) return null;

  if (Array.isArray(errors) && errors.length > 0) {
    return errors[0]?.message ?? null;
  }

  if (typeof errors === "object" && "generalError" in errors) {
    return errors.generalError?.message ?? null;
  }

  return null;
}

/**
 * Extract the API's error classification (`extensions.code`) from a response's
 * errors. The API sets this for every error it raises, which is more reliable
 * than matching on the message text.
 */
export function extractErrorCode(
  errors: GraphQLError[] | CustomGraphQLError | undefined
): PyloErrorCode | string | null {
  if (!errors) return null;

  if (Array.isArray(errors)) {
    return errors[0]?.extensions?.code ?? null;
  }

  if (typeof errors === "object" && "generalError" in errors) {
    return errors.generalError?.errorCode ?? null;
  }

  return null;
}

/**
 * The HTTP status behind an error, set by `graphqlRequest` on every non-2xx
 * response. Absent on errors that came back with a 2xx.
 */
export function extractHttpStatus(
  errors: GraphQLError[] | CustomGraphQLError | undefined
): number | null {
  if (!Array.isArray(errors)) return null;
  return errors[0]?.extensions?.httpStatus ?? null;
}

/**
 * Check if response has errors
 */
export function hasErrors(response: GraphQLResponse<unknown>): boolean {
  return extractErrorMessage(response.errors) !== null;
}

/**
 * Check if the error is an authentication error
 */
export function isUnauthorizedError(response: GraphQLResponse<unknown>): boolean {
  const errors = response.errors;
  if (!errors) return false;

  const authErrorPatterns = [
    "unauthorized",
    "unauthenticated",
    "not authenticated",
    "expired token",
    "token expired",
    "invalid token",
    "jwt expired",
  ];

  const authCodePatterns = [
    "unauthenticated",
    "authenticationexception",
  ];

  // The API's own code on a 401 is not reliable (a refresh token it cannot
  // decode comes back as INTERNAL_SERVER_ERROR), so the status decides. Only
  // 401 counts: a 403 from a proxy in front of the API must not end a session.
  if (extractHttpStatus(errors) === 401) return true;

  if (Array.isArray(errors)) {
    return errors.some((e) => {
      const msg = e.message?.toLowerCase() ?? "";
      const code = e.extensions?.code?.toLowerCase() ?? "";
      return (
        authCodePatterns.some((pattern) => code.includes(pattern)) ||
        authErrorPatterns.some((pattern) => msg.includes(pattern))
      );
    });
  }

  if (typeof errors === "object" && "generalError" in errors) {
    const msg = errors.generalError?.message?.toLowerCase() ?? "";
    const code = errors.generalError?.errorCode?.toLowerCase() ?? "";
    return (
      authCodePatterns.some((pattern) => code.includes(pattern)) ||
      authErrorPatterns.some((pattern) => msg.includes(pattern))
    );
  }

  return false;
}

export function mergeHeaders(
  global?: Record<string, string>,
  perOp?: Record<string, string>,
): Record<string, string> | undefined {
  if (!global && !perOp) return undefined;
  return { ...global, ...perOp };
}

const PROTECTED_HEADERS = new Set(["authorization", "pylo-api-key", "content-type"]);

function stripProtectedHeaders(
  custom: Record<string, string>,
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(custom)) {
    if (!PROTECTED_HEADERS.has(key.toLowerCase())) {
      result[key] = value;
    }
  }
  return result;
}

const MAX_BODY_EXCERPT = 200;

const truncate = (body: string) =>
  body.length <= MAX_BODY_EXCERPT ? body : `${body.slice(0, MAX_BODY_EXCERPT)}…`;

function synthesizeError<T>(message: string, httpStatus: number): GraphQLResponse<T> {
  const code: PyloErrorCode = ((): PyloErrorCode => {
    if (httpStatus === 401) return "UNAUTHENTICATED";
    if (httpStatus === 403) return "FORBIDDEN";
    return "NETWORK_ERROR";
  })();

  return { errors: [{ message, extensions: { code, httpStatus } }] };
}

export interface RateLimitOptions {
  /** Total time one request may spend waiting on 429s before the 429 is returned. Default 120 s. */
  maxWaitMs?: number;
  /** Requests waiting on the same credential are released highest first. Default 0. */
  priority?: number;
}

export interface GraphQLRequestOptions {
  token?: string;
  apiKey?: string;
  headers?: Record<string, string>;
  /** Wait for `Retry-After` and resend on a 429. Off unless set. */
  rateLimit?: RateLimitOptions | false;
  /** Asked again after a wait, so a token that was refreshed meanwhile is the one sent. */
  getCredentials?: () => Promise<{ token?: string; apiKey?: string }>;
}

// Above the API's 60 s window, or a full window could never be waited out.
const DEFAULT_MAX_WAIT_MS = 120_000;
// setTimeout overflows past this and fires at once.
const MAX_TIMER_MS = 2 ** 31 - 1;
const MAX_BACKOFF_MS = 60_000;

type Waiter = { priority: number; deadline: number; release: () => void };
type Block = { until: number; waiters: Waiter[]; timer?: ReturnType<typeof setTimeout> | undefined };

// The server counts per credential, so every client in the process holding it shares one block.
const blocks = new Map<string, Block>();

function bucketKey(endpoint: string, options: GraphQLRequestOptions): string {
  return `${endpoint}\n${options.token ?? ""}\n${options.apiKey ?? ""}`;
}

function retryAfterMs(response: Response, attempt: number): number {
  const header = response.headers.get("Retry-After");
  if (header) {
    const seconds = Number(header);
    if (Number.isFinite(seconds)) return Math.max(1, seconds) * 1000;
    const date = Date.parse(header);
    if (!Number.isNaN(date)) return Math.max(1000, date - Date.now());
  }
  return Math.min(MAX_BACKOFF_MS, 1000 * 2 ** attempt);
}

function block(key: string, ms: number): void {
  const now = Date.now();
  for (const [other, entry] of blocks) {
    if (entry.until <= now && entry.waiters.length === 0) blocks.delete(other);
  }

  const until = now + ms;
  const entry = blocks.get(key);
  if (!entry) {
    blocks.set(key, { until, waiters: [] });
    return;
  }
  if (entry.until >= until) return;
  entry.until = until;
  const waiters = entry.waiters;
  entry.waiters = waiters.filter((w) => w.deadline >= until);
  waiters.filter((w) => w.deadline < until).forEach((w) => w.release());
}

// Runs only while something waits, so a block alone never keeps a process alive.
function schedule(key: string, entry: Block): void {
  entry.timer = setTimeout(() => {
    entry.timer = undefined;
    if (entry.waiters.length === 0) return;
    // Timers can fire a moment early, and the block may have been extended.
    if (entry.until > Date.now()) return schedule(key, entry);
    blocks.delete(key);
    entry.waiters
      .sort((a, b) => b.priority - a.priority)
      .forEach((w) => w.release());
  }, Math.min(MAX_TIMER_MS, Math.max(1, entry.until - Date.now())));
}

// Resolves once the credential is unblocked, or right away if the block outlasts the deadline.
// The result says whether it waited.
async function waitForBucket(key: string, priority: number, deadline: number): Promise<boolean> {
  const entry = blocks.get(key);
  if (!entry || entry.until <= Date.now() || entry.until > deadline) return false;
  await new Promise<void>((release) => {
    entry.waiters.push({ priority, deadline, release });
    if (entry.timer === undefined) schedule(key, entry);
  });
  return true;
}

/**
 * Make a GraphQL request
 */
export async function graphqlRequest<T>(
  endpoint: string,
  query: string,
  variables?: Record<string, unknown>,
  options?: GraphQLRequestOptions
): Promise<GraphQLResponse<T>> {
  const rateLimit = options?.rateLimit;
  if (!options || !rateLimit) return (await send<T>(endpoint, query, variables, options)).result;

  let current = options;
  const deadline = Date.now() + (rateLimit.maxWaitMs ?? DEFAULT_MAX_WAIT_MS);
  const priority = rateLimit.priority ?? 0;

  for (let attempt = 0; ; attempt++) {
    if ((await waitForBucket(bucketKey(endpoint, current), priority, deadline)) && options.getCredentials) {
      const { token, apiKey } = await options.getCredentials();
      current = {
        rateLimit,
        ...(options.headers !== undefined ? { headers: options.headers } : {}),
        ...(token !== undefined ? { token } : {}),
        ...(apiKey !== undefined ? { apiKey } : {}),
      };
    }
    const { result, response } = await send<T>(endpoint, query, variables, current);
    if (response.status !== 429) return result;

    // The throttle answers before the request runs, so resending cannot apply a mutation twice.
    const wait = retryAfterMs(response, attempt);
    block(bucketKey(endpoint, current), wait);
    if (Date.now() + wait > deadline) return result;
  }
}

async function send<T>(
  endpoint: string,
  query: string,
  variables: Record<string, unknown> | undefined,
  options: GraphQLRequestOptions | undefined,
): Promise<{ result: GraphQLResponse<T>; response: Response }> {
  const headers: Record<string, string> = {
    ...(options?.headers ? stripProtectedHeaders(options.headers) : {}),
    "Content-Type": "application/json",
  };

  if (options?.token) {
    headers["Authorization"] = `Bearer ${options.token}`;
  }

  if (options?.apiKey) {
    headers["pylo-api-key"] = options.apiKey;
  }

  const response = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({ query, variables }),
  });

  return { response, result: await readResult<T>(response) };
}

async function readResult<T>(response: Response): Promise<GraphQLResponse<T>> {
  const body = await response.text();

  let parsed: GraphQLResponse<T> | undefined;
  try {
    parsed = JSON.parse(body) as GraphQLResponse<T>;
  } catch {
    parsed = undefined;
  }

  // The API answers every error with its own `errors` envelope, so anything
  // unparseable came from in front of it (a proxy's HTML 502, a gateway
  // timeout). Callers branch on `hasErrors`/`isUnauthorizedError`, so report it
  // in the same shape rather than throwing past them.
  if (parsed === undefined) {
    return synthesizeError(
      `Pylo returned a non-JSON response (HTTP ${response.status})${body === "" ? "" : `: ${truncate(body)}`}`,
      response.status,
    );
  }

  if (!response.ok && !hasErrors(parsed)) {
    return synthesizeError(
      `Pylo request failed (HTTP ${response.status})${body === "" ? "" : `: ${truncate(body)}`}`,
      response.status,
    );
  }

  if (!response.ok && Array.isArray(parsed.errors)) {
    const httpStatus = response.status;
    return {
      ...parsed,
      errors: parsed.errors.map((e) => ({
        ...e,
        extensions: { ...e.extensions, httpStatus },
      })),
    };
  }

  return parsed;
}
