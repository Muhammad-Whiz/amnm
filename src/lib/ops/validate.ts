// ─── Manual input validation helpers for ops routes (strict, no zod) ─────────
// Conventions: money = integer PAISA, durations = integer MINUTES,
// dates = "yyyy-mm-dd" strings, times = "HH:MM" strings.

/** Coerce unknown → trimmed string, hard-capped at maxLen. Null/absent → "". */
export function asString(v: unknown, maxLen = 200): string {
  if (v === undefined || v === null) return "";
  const s = typeof v === "string" ? v : String(v);
  return s.trim().slice(0, maxLen);
}

/** True when the field was actually provided in the payload (not undefined/null). */
export function provided(v: unknown): boolean {
  return v !== undefined && v !== null;
}

/** Coerce unknown → safe integer (default when NaN/empty). Negative → fallback unless allowNegative. */
export function asInt(v: unknown, fallback = 0, allowNegative = false): number {
  let n: number;
  if (typeof v === "number") n = v;
  else if (typeof v === "string" && v.trim() !== "") n = Number(v.trim());
  else return fallback;
  if (!Number.isFinite(n)) return fallback;
  const i = Math.trunc(n);
  if (!allowNegative && i < 0) return fallback;
  return i;
}

/** Non-negative int or null (for optional numeric fields like capacityTons). */
export function asIntOrNull(v: unknown): number | null {
  if (v === undefined || v === null || v === "") return null;
  const n = asInt(v, -1);
  return n < 0 ? null : n;
}

/** Validate "yyyy-mm-dd". */
export function isDateStr(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  return !Number.isNaN(Date.parse(`${v}T00:00:00.000Z`));
}

/** Normalize loose "H:MM"/"HH:MM" → "HH:MM". Invalid/absent → "". */
export function normTime(v: unknown): string {
  const s = asString(v, 5);
  const m = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (!m) return "";
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return "";
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

/** Boolean coercion accepting true/false/"true"/"false"/1/0. */
export function asBool(v: unknown, fallback = false): boolean {
  if (v === true || v === 1 || v === "1" || v === "true") return true;
  if (v === false || v === 0 || v === "0" || v === "false") return false;
  return fallback;
}

/** Parse body JSON or null (never throws). */
export async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = await req.json();
    return body && typeof body === "object" && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
