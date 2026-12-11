import fs from "node:fs";
import path from "node:path";

// Private file storage.
// - Supabase Storage when SUPABASE_URL + a service/secret key are set (production on Vercel,
//   where the local filesystem is ephemeral).
// - Local disk otherwise (development and tests).

const SUPABASE_URL = (process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/+$/, "");
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SECRET_KEY ?? "";
const BUCKET = process.env.SUPABASE_STORAGE_BUCKET ?? "sterzo-private";

const LOCAL_ROOT = process.env.STORAGE_ROOT
  ? path.resolve(process.env.STORAGE_ROOT)
  : process.env.VERCEL
    ? "/tmp/sterzo/storage"
    : path.resolve(process.cwd(), "storage");

export const storageDriver: "supabase" | "local" = SUPABASE_URL && SUPABASE_KEY ? "supabase" : "local";

function supabaseHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = { apikey: SUPABASE_KEY, ...extra };
  // Legacy service_role keys are JWTs and also go in Authorization; new sb_secret_ keys only use apikey.
  if (SUPABASE_KEY.startsWith("eyJ")) headers.Authorization = `Bearer ${SUPABASE_KEY}`;
  return headers;
}

function objectUrl(key: string): string {
  const encoded = key.split("/").map(encodeURIComponent).join("/");
  return `${SUPABASE_URL}/storage/v1/object/${BUCKET}/${encoded}`;
}

let bucketReady: Promise<void> | null = null;

function ensureBucket(): Promise<void> {
  if (!bucketReady) {
    bucketReady = (async () => {
      const res = await fetch(`${SUPABASE_URL}/storage/v1/bucket`, {
        method: "POST",
        headers: supabaseHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ id: BUCKET, name: BUCKET, public: false }),
      });
      if (!res.ok) {
        const text = await res.text();
        // Already existing is fine; anything else is a real configuration problem.
        if (!/already exists|Duplicate|409/i.test(text) && res.status !== 409) {
          throw new Error(`Supabase bucket setup failed (${res.status}): ${text.slice(0, 200)}`);
        }
      }
    })().catch((err) => {
      bucketReady = null;
      throw err;
    });
  }
  return bucketReady;
}

/** Key must be a relative path such as "private/123-abc.pdf". */
function assertSafeKey(key: string): void {
  if (!key || key.startsWith("/") || key.split("/").some((p) => p === ".." || p === "")) {
    throw new Error("Invalid storage key");
  }
}

export async function putObject(key: string, data: Buffer, contentType: string): Promise<void> {
  assertSafeKey(key);
  if (storageDriver === "supabase") {
    await ensureBucket();
    const res = await fetch(objectUrl(key), {
      method: "POST",
      headers: supabaseHeaders({ "Content-Type": contentType, "x-upsert": "false" }),
      body: new Uint8Array(data),
    });
    if (!res.ok) {
      throw new Error(`Supabase upload failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
    }
    return;
  }
  const fullPath = path.join(LOCAL_ROOT, key);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, data);
}

export async function getObject(key: string): Promise<{ data: Buffer; contentType: string } | null> {
  assertSafeKey(key);
  if (storageDriver === "supabase") {
    const res = await fetch(objectUrl(key), { headers: supabaseHeaders() });
    if (res.status === 404 || res.status === 400) return null;
    if (!res.ok) {
      throw new Error(`Supabase download failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
    }
    return {
      data: Buffer.from(await res.arrayBuffer()),
      contentType: res.headers.get("content-type") ?? "application/octet-stream",
    };
  }
  const resolved = path.resolve(LOCAL_ROOT, key);
  if (!resolved.startsWith(LOCAL_ROOT + path.sep) || !fs.existsSync(resolved)) return null;
  return { data: fs.readFileSync(resolved), contentType: contentTypeFor(resolved) };
}

function contentTypeFor(file: string): string {
  switch (path.extname(file).toLowerCase()) {
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".png":
      return "image/png";
    case ".webp":
      return "image/webp";
    case ".pdf":
      return "application/pdf";
    case ".mp4":
      return "video/mp4";
    default:
      return "application/octet-stream";
  }
}
