import { APP } from "@/config";

export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public messageAr: string
  ) {
    super(message);
  }
}

const base = process.env.NEXT_PUBLIC_API_URL ?? "/api/v1";

export const getToken = () => localStorage.getItem(APP.tokenKey);
export const setToken = (token: string) => localStorage.setItem(APP.tokenKey, token);
export const clearToken = () => localStorage.removeItem(APP.tokenKey);

/** Files come back as "/api/v1/files/…", relative to the API. */
export const fileUrl = (path: string) => (base.startsWith("http") && path.startsWith("/") ? new URL(path, base).toString() : path);

export async function api<T = any>(path: string, method = "GET", body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  const token = getToken();
  const form = body instanceof FormData;
  let res: Response;
  try {
    res = await fetch(base + path, {
      method,
      headers: {
        ...(body !== undefined && !form ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : form ? body : JSON.stringify(body),
      cache: "no-store",
    });
  } catch {
    throw new ApiError("OFFLINE", "No connection. Check the internet and try again.", "لا يوجد اتصال. تأكد من الإنترنت وحاول مرة أخرى.");
  }
  const data = await res.json().catch(() => ({}));
  if (res.ok) return data as T;
  if (res.status === 401 && token && !headers["x-job-token"]) {
    clearToken();
    window.location.href = `${APP.basePath}/login`;
  }
  throw new ApiError(data.error ?? "UNKNOWN", data.message ?? "Something went wrong. Try again.", data.messageAr ?? "حدث خطأ. حاول مرة أخرى.");
}

/** Uploads a private file and returns the path to attach to a record. */
export async function upload(file: File): Promise<string> {
  if (file.size > 4 * 1024 * 1024) {
    throw new ApiError("FILE_TOO_LARGE", "Choose a file smaller than 4 MB.", "اختر ملفًا أصغر من 4 ميجابايت.");
  }
  const form = new FormData();
  form.append("file", file);
  return (await api<{ filePath: string }>("/files/upload", "POST", form)).filePath;
}

export const realtimeUrl = () => `${base}/realtime/stream?token=${encodeURIComponent(getToken() ?? "")}`;
