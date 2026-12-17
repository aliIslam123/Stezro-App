import { signFileAccessToken } from "./auth.js";
import { fail } from "./errors.js";

/** Turns a stored path into something a client can open. External URLs pass through. */
export function fileUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  if (/^https?:\/\//.test(path)) return path;
  return `/api/v1/files/signed/${signFileAccessToken(path)}`;
}

/** Uploads live under the uploader's own folder, so nobody can attach someone else's file. */
export function uploadFolder(userId: string): string {
  return `private/u_${userId}`;
}

export function assertOwnUpload(path: string | null | undefined, userId: string): void {
  if (!path) return;
  if (!path.startsWith(`${uploadFolder(userId)}/`) || path.includes("..")) {
    fail(400, "INVALID_FILE", "Upload the file again and retry", "ارفع الملف مرة أخرى ثم أعد المحاولة");
  }
}
