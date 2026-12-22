import { extractHttpStatus, graphqlRequest as sendRequest } from "@pylo/auth";
import type { GraphQLResponse } from "@pylo/auth";

export interface RateLimitOptions {
  /** Total time one request may spend waiting on 429s before the 429 is returned. Default 120 s. */
  maxWaitMs?: number;
  /** Requests waiting on the same credential are released highest first. Default 0. */
  priority?: number;
}

type Credentials = { token?: string; apiKey?: string };

export interface GraphQLRequestOptions extends Credentials {
  headers?: Record<string, string>;
  /** Wait for `Retry-After` and resend on a 429. Off unless set. */
  rateLimit?: RateLimitOptions | false;
  /** Asked again after a wait, so a token that was refreshed meanwhile is the one sent. */
  getCredentials?: () => Promise<Credentials>;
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

function bucketKey(endpoint: string, options: Credentials): string {
  return `${endpoint}\n${options.token ?? ""}\n${options.apiKey ?? ""}`;
}

function retryAfterMs(header: string | undefined, attempt: number): number {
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

const retryAfterHeader = (response: GraphQLResponse<unknown>) =>
  Array.isArray(response.errors) ? response.errors[0]?.extensions?.retryAfter : undefined;

const send = <T>(
  endpoint: string,
  query: string,
  variables: Record<string, unknown> | undefined,
  { token, apiKey }: Credentials,
  headers: Record<string, string> | undefined,
): Promise<GraphQLResponse<T>> =>
  sendRequest<T>(endpoint, query, variables, {
    ...(token !== undefined ? { token } : {}),
    ...(apiKey !== undefined ? { apiKey } : {}),
    ...(headers !== undefined ? { headers } : {}),
  });

/** Send a GraphQL document. With `rateLimit` set, a 429 is waited out and the request resent. */
export async function graphqlRequest<T>(
  endpoint: string,
  query: string,
  variables?: Record<string, unknown>,
  options?: GraphQLRequestOptions,
): Promise<GraphQLResponse<T>> {
  const rateLimit = options?.rateLimit;
  if (!options || !rateLimit) return send<T>(endpoint, query, variables, options ?? {}, options?.headers);

  let current: Credentials = options;
  const deadline = Date.now() + (rateLimit.maxWaitMs ?? DEFAULT_MAX_WAIT_MS);
  const priority = rateLimit.priority ?? 0;

  for (let attempt = 0; ; attempt++) {
    if ((await waitForBucket(bucketKey(endpoint, current), priority, deadline)) && options.getCredentials) {
      current = await options.getCredentials();
    }
    const response = await send<T>(endpoint, query, variables, current, options.headers);
    if (extractHttpStatus(response.errors) !== 429) return response;

    // The throttle answers before the request runs, so resending cannot apply a mutation twice.
    const wait = retryAfterMs(retryAfterHeader(response), attempt);
    block(bucketKey(endpoint, current), wait);
    if (Date.now() + wait > deadline) return response;
  }
}
