import { hc, type ClientResponse } from "hono/client";
import type { ApiRoutes } from "@server/app";

export type ArgumentTypes<F extends Function> = F extends (
  ...args: infer A
) => any
  ? A
  : never;

export type ExtractData<T> =
  T extends ClientResponse<infer Data, any, any> ? Data : never;

const devServer = "http://localhost:3333";
const prodServer = "https://visioncoding.up.railway.app";
const baseUrl = import.meta.env.DEV ? devServer : prodServer;

let onSessionExpired: (() => void) | null = null;
export function setSessionExpiredHandler(fn: () => void) {
  onSessionExpired = fn;
}

let refreshPromise: Promise<boolean> | null = null;
function refreshSession() {
  refreshPromise ??= fetch(`${baseUrl}/api/v0/user/refresh`, {
    method: "POST",
    credentials: "include",
  })
    .then((res) => res.ok)
    .catch(() => false)
    .finally(() => {
      refreshPromise = null;
    });
  return refreshPromise;
}

const fetchWithRefresh = (async (
  input: RequestInfo | URL,
  init?: RequestInit,
) => {
  const res = await fetch(input, { ...init, credentials: "include" });
  if (res.status !== 401) return res;
  const url = input instanceof Request ? input.url : input.toString();
  if (url.includes("/api/v0/user/login")) return res;
  const refreshed = await refreshSession();
  if (!refreshed) {
    onSessionExpired?.();
    return res;
  }
  return fetch(input, { ...init, credentials: "include" });
}) as typeof fetch;

export const client = hc<ApiRoutes>(baseUrl, { fetch: fetchWithRefresh });
