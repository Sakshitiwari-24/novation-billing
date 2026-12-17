const API_BASE = "/api";

const getCache = new Map<string, { data: unknown; ts: number }>();
const inflightGets = new Map<string, Promise<unknown>>();
const CACHE_TTL_MS = 120_000;
const STORAGE_CACHE_PREFIX = "nb_api_cache:";

export function readApiCache<T = any>(path: string): T | null {
  const entry = getCache.get(path);
  if (entry && Date.now() - entry.ts <= CACHE_TTL_MS) {
    return entry.data as T;
  }
  try {
    const raw = localStorage.getItem(`${STORAGE_CACHE_PREFIX}${path}`);
    if (raw) {
      const parsed = JSON.parse(raw) as { data: T; ts: number };
      if (Date.now() - parsed.ts <= CACHE_TTL_MS) {
        getCache.set(path, parsed);
        return parsed.data;
      }
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export function clearApiCache(prefix?: string) {
  if (!prefix) {
    getCache.clear();
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k?.startsWith(STORAGE_CACHE_PREFIX)) localStorage.removeItem(k);
      }
    } catch {
      // ignore
    }
    return;
  }
  for (const key of getCache.keys()) {
    if (key.startsWith(prefix)) getCache.delete(key);
  }
}

export function getAccessToken() {
  return localStorage.getItem("nb_access_token");
}

export function getRefreshToken() {
  return localStorage.getItem("nb_refresh_token");
}

export function setTokens(accessToken: string, refreshToken: string) {
  localStorage.setItem("nb_access_token", accessToken);
  localStorage.setItem("nb_refresh_token", refreshToken);
}

export function clearTokens() {
  localStorage.removeItem("nb_access_token");
  localStorage.removeItem("nb_refresh_token");
  localStorage.removeItem("nb_user_cache");
  localStorage.removeItem("nb_shop_cache");
  clearApiCache();
}

async function tryRefresh(): Promise<string | null> {
  const refreshToken = getRefreshToken();
  if (!refreshToken) return null;
  try {
    const res = await fetch(`${API_BASE}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    setTokens(data.accessToken, data.refreshToken);
    return data.accessToken;
  } catch {
    return null;
  }
}

async function executeFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getAccessToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string>),
  };
  if (token) headers["Authorization"] = `Bearer ${token}`;

  let res = await fetch(`${API_BASE}${path}`, { ...options, headers });

  if (res.status === 401 && !path.includes("/auth/login")) {
    const newToken = await tryRefresh();
    if (newToken) {
      headers["Authorization"] = `Bearer ${newToken}`;
      res = await fetch(`${API_BASE}${path}`, { ...options, headers });
    } else {
      clearTokens();
      window.location.href = "/login";
      throw new Error("Session expired");
    }
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    let msg = data.error || `Request failed (${res.status})`;
    if (data.details && typeof data.details === "object") {
      const fieldMsgs = Object.entries(data.details).flatMap(([field, errs]) =>
        Array.isArray(errs) && errs.length > 0 ? [`${field}: ${errs.join(", ")}`] : []
      );
      if (fieldMsgs.length > 0) {
        msg = `${msg} — ${fieldMsgs.join(" | ")}`;
      }
    }
    throw new Error(msg);
  }
  return data as T;
}

export async function api<T = any>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const method = (options.method || "GET").toUpperCase();

  if (method !== "GET") {
    clearApiCache();
    return executeFetch<T>(path, options);
  }

  const inflight = inflightGets.get(path);
  if (inflight) return inflight as Promise<T>;

  const p = executeFetch<T>(path, options)
    .then((data) => {
      const record = { data, ts: Date.now() };
      getCache.set(path, record);
      try {
        const serialized = JSON.stringify(record);
        if (serialized.length < 250_000) {
          localStorage.setItem(`${STORAGE_CACHE_PREFIX}${path}`, serialized);
        }
      } catch {
        // ignore quota exceeded
      }
      return data;
    })
    .finally(() => {
      inflightGets.delete(path);
    });

  inflightGets.set(path, p);
  return p;
}
