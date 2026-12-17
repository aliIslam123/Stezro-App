import crypto from "node:crypto";

// No 0/O or 1/I, so a reference can be read out over the phone.
const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

export function reference(prefix: string, length = 6): string {
  let out = "";
  for (const byte of crypto.randomBytes(length)) out += ALPHABET[byte % ALPHABET.length];
  return `${prefix}-${out}`;
}
