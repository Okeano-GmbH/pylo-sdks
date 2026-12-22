import { createPyloClient, PyloError } from "@pylo/core";
import type { ClientOptions, PyloClient } from "@pylo/core";
import type { RegisteredDocumentTemplates } from "./index.js";
import { getAuthToken } from "@pylo/auth-nextjs/core";

interface ServerOptions {
  endpoint?: string;
  apiKey?: string;
  headers?: Record<string, string>;
  /** How requests wait on a 429. On by default with an `apiKey`, off for the signed-in user. */
  rateLimit?: ClientOptions["rateLimit"];
}

export type PyloServer<S, T = RegisteredDocumentTemplates> = PyloClient<S, T>;

export function createPyloServer<S, T = RegisteredDocumentTemplates>(
  options: ServerOptions,
): PyloServer<S, T> {
  const auth = options.apiKey
    ? async () => ({ apiKey: options.apiKey! })
    : async () => {
        const token = await getAuthToken();
        if (!token) throw new PyloError("Not authenticated — no auth token found");
        return { token };
      };

  return createPyloClient<S, T>({
    ...(options.endpoint !== undefined ? { endpoint: options.endpoint } : {}),
    auth,
    ...(options.headers !== undefined ? { headers: options.headers } : {}),
    ...(options.rateLimit !== undefined ? { rateLimit: options.rateLimit } : {}),
  });
}

export { PyloError } from "@pylo/core";
