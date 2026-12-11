const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "/partner";

function resolveApiBase(): string {
  if (typeof window === "undefined") {
    if (process.env.API_INTERNAL_URL) {
      return new URL("/api/v1", process.env.API_INTERNAL_URL).toString().replace(/\/$/, "");
    }
    return process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api/v1";
  }
  return process.env.NEXT_PUBLIC_API_URL ?? "/api/v1";
}

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem("sterzo_partner_token");
}

export function setToken(token: string) {
  localStorage.setItem("sterzo_partner_token", token);
}

export function clearToken() {
  localStorage.removeItem("sterzo_partner_token");
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    ...(init.body && !(init.body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...((init.headers as Record<string, string>) ?? {}),
  };

  const res = await fetch(`${resolveApiBase()}${path}`, { ...init, headers });
  if (res.status === 401 && typeof window !== "undefined" && !path.includes("/auth/login")) {
    clearToken();
    window.location.href = `${BASE_PATH}/login`;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export function getRealtimeUrl(): string {
  const token = getToken();
  return `${resolveApiBase()}/realtime/stream${token ? `?token=${encodeURIComponent(token)}` : ""}`;
}
