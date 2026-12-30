// Turns on instant phone alerts. First download the key: Firebase console → project srezro-app →
// Project settings → Service accounts → Generate new private key. Then run: npm run push:connect
// It takes the newest key in Downloads (or the path you give), asks Google whether it works, stores it as
// a secret in Vercel and publishes the server again. The key is never printed.
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const PROJECT = "srezro-app";
const VERCEL = ["--yes", "vercel"];
const SCOPE = ["--scope", "aliislam123"];
const stop = (message) => {
  console.error(`\n✖ ${message}`);
  process.exit(1);
};

const downloads = path.join(os.homedir(), "Downloads");
const file =
  process.argv[2] ??
  fs
    .readdirSync(downloads)
    .filter((f) => f.startsWith(`${PROJECT}-`) && f.endsWith(".json"))
    .map((f) => path.join(downloads, f))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
if (!file) stop(`No ${PROJECT}-….json key file in ${downloads}. Download it from Firebase first.`);

let key;
try {
  key = JSON.parse(fs.readFileSync(file, "utf8"));
} catch {
  stop(`${path.basename(file)} is not a readable key file.`);
}
if (key.type !== "service_account" || key.project_id !== PROJECT || !key.private_key) stop(`${path.basename(file)} is not a private key of ${PROJECT}.`);

const now = Math.floor(Date.now() / 1000);
const url = "https://oauth2.googleapis.com/token";
const encode = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const claim = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({ iss: key.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging", aud: url, iat: now, exp: now + 600 })}`;
const assertion = `${claim}.${crypto.sign("RSA-SHA256", Buffer.from(claim), key.private_key).toString("base64url")}`;
const signIn = await fetch(url, { method: "POST", body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }) });
if (!signIn.ok) stop(`Google refused this key (${signIn.status}).`);
const { access_token } = await signIn.json();
// A made-up phone: Google only gets as far as refusing the phone when sending itself is allowed.
const probe = await fetch(`https://fcm.googleapis.com/v1/projects/${PROJECT}/messages:send`, {
  method: "POST",
  headers: { authorization: `Bearer ${access_token}`, "content-type": "application/json" },
  body: JSON.stringify({ validate_only: true, message: { token: "not-a-phone", notification: { title: "x" } } }),
});
if (![200, 400, 404].includes(probe.status)) stop(`Firebase does not allow sending with this key (${probe.status}): ${(await probe.text()).slice(0, 300)}`);
console.log("✔ The key works.");

const run = (args, input) => spawnSync("npx", [...VERCEL, ...args, ...SCOPE], { input, stdio: [input ? "pipe" : "inherit", "inherit", "inherit"], shell: process.platform === "win32" });
if (run(["env", "add", "FIREBASE_SERVICE_ACCOUNT", "production", "--project", "stezro-app", "--sensitive", "--force"], JSON.stringify(key)).status !== 0) stop("Vercel did not store the key.");
console.log("✔ Stored in Vercel. Publishing the server again…");
if (run(["redeploy", "stezro-app.vercel.app"]).status !== 0) stop("The key is stored, but publishing failed. Run this again.");
console.log(`\n✔ Instant alerts are on. You can delete ${file}`);
