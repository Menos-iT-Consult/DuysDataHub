import { createHash, randomBytes } from "node:crypto";

function pepper(): string {
  const value = process.env.API_KEY_PEPPER;
  if (!value || value.length < 32) throw new Error("API_KEY_PEPPER must be set to at least 32 characters.");
  return value;
}

export function issueApiKey(): { token: string; prefix: string; hash: string } {
  const prefix = `dyd_${randomBytes(4).toString("hex")}`;
  const token = `${prefix}_${randomBytes(32).toString("base64url")}`;
  return { token, prefix, hash: hashApiKey(token) };
}

export function hashApiKey(token: string): string {
  return createHash("sha256").update(`${pepper()}:${token}`).digest("hex");
}
