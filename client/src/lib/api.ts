const API_BASE = "/api";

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

export async function api<T = any>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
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
      const fieldMsgs = Object.entries(data.details)
        .flatMap(([field, errs]) =>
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
