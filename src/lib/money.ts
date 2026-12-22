// ─── Money & number helpers — all amounts are INTEGER PAISA (brief Part 7) ───
// 1 PKR = 100 paisa. No floating point in financial math.

export function formatPKR(
  paisa: number,
  opts: { withSymbol?: boolean; decimals?: boolean; compact?: boolean } = {}
): string {
  const { withSymbol = true, decimals = false, compact = false } = opts;
  const sign = paisa < 0 ? "-" : "";
  const abs = Math.abs(paisa);
  const rupees = Math.floor(abs / 100);
  const rem = abs % 100;

  if (compact && rupees >= 10_000_000) {
    return `${sign}${withSymbol ? "PKR " : ""}${trim(rupees / 10_000_000)}Cr`;
  }
  if (compact && rupees >= 100_000) {
    return `${sign}${withSymbol ? "PKR " : ""}${trim(rupees / 100_000)}L`;
  }

  const grouped = rupees.toLocaleString("en-PK");
  const frac = decimals && rem > 0 ? `.${String(rem).padStart(2, "0")}` : "";
  return `${sign}${withSymbol ? "PKR " : ""}${grouped}${frac}`;
}

function trim(n: number): string {
  return (Math.round(n * 100) / 100).toString();
}

/** Parse user input ("2,000", "2,000.50", "2000") → paisa integer. */
export function parseToPaisa(input: string | number): number {
  if (typeof input === "number") return Math.round(input * 100);
  const clean = input.replace(/[,\s]/g, "");
  if (!/^-?\d*(\.\d{0,2})?$/.test(clean) || clean === "" || clean === "-") return 0;
  const [r, f = ""] = clean.split(".");
  const rupees = parseInt(r || "0", 10) || 0;
  const frac = Math.round(parseInt((f + "00").slice(0, 2), 10) || 0);
  const sign = clean.startsWith("-") ? -1 : 1;
  return sign * (Math.abs(rupees) * 100 + frac);
}

export function paisaToRupeeNumber(paisa: number): number {
  return Math.round(paisa) / 100;
}

// ─── Duration helpers (minutes) ──────────────────────────────────────────────

export function formatHours(minutes: number): string {
  const sign = minutes < 0 ? "-" : "";
  const abs = Math.abs(minutes);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return m === 0 ? `${sign}${h}h` : `${sign}${h}h ${m}m`;
}

/** Overnight-safe minutes between "HH:MM" start and close (brief Part 5). */
export function minutesBetween(start: string, close: string): number {
  const [sh, sm] = start.split(":").map(Number);
  const [ch, cm] = close.split(":").map(Number);
  if ([sh, sm, ch, cm].some(Number.isNaN)) return 0;
  let mins = ch * 60 + cm - (sh * 60 + sm);
  if (mins < 0) mins += 24 * 60; // overnight shift
  return mins;
}

// ─── Date helpers (yyyy-mm-dd strings, site-local) ──────────────────────────

export function todayISO(): string {
  const d = new Date();
  return toISO(d);
}

export function toISO(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function fmtDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${d} ${months[m - 1]} ${y}`;
}

/** Stable UUID for offline idempotency (brief Part 11). */
export function uuid(): string {
  try {
    if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  } catch {
    /* fall through */
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
