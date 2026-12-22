// ─── AM&M password hashing — scrypt (N=16384), zero dependencies ─────────────
// Format: scrypt$N$r$p$saltHex$hashHex  — never plaintext (brief Part 4)
import { randomBytes, scrypt as _scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(_scrypt) as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number,
  options: { N: number; r: number; p: number }
) => Promise<Buffer>;

const PARAMS = { N: 16384, r: 8, p: 1 };
const KEYLEN = 64;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = await scrypt(password.normalize("NFKC"), salt, KEYLEN, PARAMS);
  return `scrypt$${PARAMS.N}$${PARAMS.r}$${PARAMS.p}$${salt.toString("hex")}$${derived.toString("hex")}`;
}

export async function verifyPassword(
  password: string,
  stored: string
): Promise<boolean> {
  try {
    const [scheme, N, r, p, saltHex, hashHex] = stored.split("$");
    if (scheme !== "scrypt") return false;
    const derived = await scrypt(
      password.normalize("NFKC"),
      Buffer.from(saltHex, "hex"),
      Buffer.from(hashHex, "hex").length,
      { N: Number(N), r: Number(r), p: Number(p) }
    );
    return timingSafeEqual(derived, Buffer.from(hashHex, "hex"));
  } catch {
    return false;
  }
}

/** Strong password policy (brief Part 4: strong password required). */
export function passwordIssues(pw: string): string[] {
  const issues: string[] = [];
  if (pw.length < 10) issues.push("At least 10 characters");
  if (!/[A-Za-z]/.test(pw)) issues.push("At least one letter");
  if (!/[0-9]/.test(pw)) issues.push("At least one number");
  if (!/[^A-Za-z0-9]/.test(pw)) issues.push("At least one symbol");
  return issues;
}

export function isStrongPassword(pw: string): boolean {
  return passwordIssues(pw).length === 0;
}
