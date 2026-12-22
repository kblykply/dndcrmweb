import { API } from "./api";
import {
  authedHeaders,
  clearSession,
  getAuthSessionVersion,
  getAccessToken,
  getRefreshToken,
  getUser,
  setAccessToken,
  updateSessionUser,
} from "./auth";

let pendingRefresh: {
  version: number;
  token: string | null;
  promise: Promise<string>;
} | undefined;

export async function refreshAccessToken(workMode?: "CALLCENTER" | "SALES") {
  // Explicit work-mode changes are separate requests, never cached.
  if (workMode) return requestRefresh(workMode);
  const version = getAuthSessionVersion();
  const token = getRefreshToken();
  if (pendingRefresh?.version === version && pendingRefresh.token === token) {
    return pendingRefresh.promise;
  }
  const promise = requestRefresh();
  pendingRefresh = { version, token, promise };
  try {
    return await promise;
  } finally {
    if (pendingRefresh?.promise === promise) pendingRefresh = undefined;
  }
}

async function requestRefresh(workMode?: "CALLCENTER" | "SALES") {
  const sessionVersion = getAuthSessionVersion();
  const current = getUser();
  const selectedMode =
    workMode ??
    (current?.salesModeEnabled && current.role === "SALES"
      ? "SALES"
      : undefined);
  const refreshToken = getRefreshToken();

  if (!refreshToken) {
    clearSession();
    throw new Error("No refresh token");
  }

  const res = await fetch(`${API}/auth/refresh`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ refreshToken, workMode: selectedMode }),
    cache: "no-store",
  });

  const isCurrentSession = () =>
    getAuthSessionVersion() === sessionVersion &&
    getRefreshToken() === refreshToken &&
    getUser()?.id === current?.id &&
    getUser()?.role === current?.role;
  if (!isCurrentSession()) throw new Error("Session changed");
  if (!res.ok) {
    clearSession();

    if (typeof window !== "undefined") {
      window.location.href = "/";
    }

    throw new Error("Session expired");
  }

  const data = await res.json();
  if (!isCurrentSession()) throw new Error("Session changed");

  if (!data?.accessToken) {
    clearSession();
    throw new Error("Refresh failed");
  }

  if (data.user?.id && data.user?.role) {
    if (current?.id && data.user.id !== current.id)
      throw new Error("Session changed");
    updateSessionUser(data.user, data.accessToken);
  } else {
    setAccessToken(data.accessToken);
  }

  return data.accessToken;
}

async function parseError(res: Response) {
  const contentType = res.headers.get("content-type");

  try {
    if (contentType?.includes("application/json")) {
      const errorData = await res.json();
      return typeof errorData === "object"
        ? JSON.stringify(errorData)
        : String(errorData);
    }

    return await res.text();
  } catch {
    return `Request failed (${res.status})`;
  }
}

export async function authedFetch(
  path: string,
  init: RequestInit = {},
  responseType?: "blob",
) {
  const makeRequest = (headersOverride?: Record<string, string>) => {
    const isFormData =
      typeof FormData !== "undefined" && init.body instanceof FormData;
    const headers: Record<string, string> = {
      ...authedHeaders(),
      ...(headersOverride || {}),
      ...(init.headers as Record<string, string> | undefined),
    };

    if (!isFormData && !headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }

    return fetch(`${API}${path}`, {
      ...init,
      headers,
      cache: "no-store",
    });
  };

  const version = getAuthSessionVersion();
  const initialRefresh = getRefreshToken();
  const initialAccess = getAccessToken();
  const sameSession = () =>
    version === getAuthSessionVersion() && initialRefresh === getRefreshToken();
  let res = await makeRequest();

  if (res.status === 401) {
    if (!sameSession()) throw new Error("Session changed");
    const current = getAccessToken();
    const newAccessToken = current && current !== initialAccess ? current : await refreshAccessToken();
    if (!sameSession()) throw new Error("Session changed");

    res = await makeRequest({
      Authorization: `Bearer ${newAccessToken}`,
    });
  }

  if (res.status === 401) {
    if (!sameSession()) throw new Error("Session changed");
    clearSession();

    if (typeof window !== "undefined") {
      window.location.href = "/";
    }

    throw new Error("Unauthorized");
  }

  if (!res.ok) {
    throw Object.assign(
      new Error((await parseError(res)) || `Request failed (${res.status})`),
      { status: res.status },
    );
  }

  if (responseType === "blob") return res.blob();

  const contentType = res.headers.get("content-type");

  if (contentType?.includes("application/json")) {
    return res.json();
  }

  return null;
}
