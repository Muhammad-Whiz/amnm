"use client";

// ─── AM&M shared UI primitives — Apple usability × Swiss precision ───────────
import { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { formatPKR } from "@/lib/money";
import { Skeleton } from "@/components/ui/skeleton";

export function PageHeader({
  icon,
  title,
  subtitle,
  actions,
}: {
  icon?: ReactNode;
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        {icon && (
          <span className="flex size-10 items-center justify-center rounded-xl bg-primary/8 text-primary dark:bg-primary/12">
            {icon}
          </span>
        )}
        <div>
          <h1 className="text-xl font-bold tracking-tight text-foreground">{title}</h1>
          {subtitle && <p className="mt-0.5 text-[13px] text-muted-foreground">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

export function StatCard({
  label,
  value,
  sub,
  icon,
  tone = "default",
  className,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  icon?: ReactNode;
  tone?: "default" | "gold" | "navy" | "danger" | "success";
  className?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-2xl border bg-card p-4 shadow-sm",
        tone === "gold" && "border-gold/30 bg-gradient-to-b from-gold/8 to-transparent",
        tone === "navy" && "border-primary/25 bg-gradient-to-b from-primary/6 to-transparent",
        tone === "danger" && "border-destructive/25",
        tone === "success" && "border-emerald-600/25",
        className
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
          {label}
        </p>
        {icon && <span className="text-muted-foreground/70">{icon}</span>}
      </div>
      <p className="tabular mt-1.5 text-xl font-bold tracking-tight text-foreground">{value}</p>
      {sub && <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}

export function Money({
  paisa,
  decimals,
  className,
  compact,
}: {
  paisa: number;
  decimals?: boolean;
  className?: string;
  compact?: boolean;
}) {
  return (
    <span className={cn("tabular", className)}>
      {formatPKR(paisa ?? 0, { decimals, compact })}
    </span>
  );
}

export function SectionCard({
  title,
  description,
  actions,
  children,
  className,
  contentClassName,
}: {
  title?: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  contentClassName?: string;
}) {
  return (
    <section className={cn("rounded-2xl border bg-card shadow-sm", className)}>
      {(title || actions) && (
        <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
          <div>
            {title && (
              <h2 className="text-[13px] font-semibold uppercase tracking-[0.07em] text-foreground">
                {title}
              </h2>
            )}
            {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
          </div>
          {actions}
        </div>
      )}
      <div className={cn("p-4", contentClassName)}>{children}</div>
    </section>
  );
}

export function EmptyState({
  icon,
  title,
  hint,
  action,
}: {
  icon?: ReactNode;
  title: string;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed px-6 py-12 text-center">
      {icon && (
        <span className="mb-3 flex size-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
          {icon}
        </span>
      )}
      <p className="text-[15px] font-semibold text-foreground">{title}</p>
      {hint && <p className="mt-1 max-w-sm text-[13px] leading-relaxed text-muted-foreground">{hint}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function LoadingBlock({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-3">
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-12 w-full rounded-xl" />
      ))}
    </div>
  );
}

export function StatusPill({ status, className }: { status: string; className?: string }) {
  const s = status.toUpperCase();
  const tone =
    s === "APPROVED" || s === "PAID" || s === "ACTIVE" || s === "SYNCED"
      ? "bg-emerald-600/12 text-emerald-700 dark:text-emerald-400"
      : s === "PENDING" || s === "OPEN" || s === "SUBMITTED" || s === "PARTIAL" || s === "WAITING"
        ? "bg-gold/15 text-[#7a6114] dark:text-gold"
        : s === "REJECTED" || s === "CANCELLED" || s === "OVERDUE" || s === "SUSPENDED" || s === "FAILED"
          ? "bg-destructive/12 text-destructive"
          : "bg-muted text-muted-foreground";
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
        tone,
        className
      )}
    >
      {s}
    </span>
  );
}

export function Field({
  label,
  children,
  hint,
  className,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
  className?: string;
}) {
  return (
    <label className={cn("block", className)}>
      <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
        {label}
      </span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted-foreground">{hint}</span>}
    </label>
  );
}

export const inputCls =
  "h-10 w-full rounded-xl border border-input bg-background/70 px-3 text-[15px] outline-none transition placeholder:text-muted-foreground/60 focus:border-ring/60 focus:ring-2 focus:ring-ring/20";

/** Desktop data table wrapper — mobile views should render cards instead. */
export function DataTable({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("ios-scroll -mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0", className)}>
      <table className="am-table min-w-[640px]">{children}</table>
    </div>
  );
}

export function Toolbar({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("mb-4 flex flex-wrap items-center gap-2", className)}>{children}</div>
  );
}

export function ErrorNote({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <p className="rounded-xl border border-destructive/30 bg-destructive/8 px-3 py-2 text-[13px] font-medium text-destructive">
      {message}
    </p>
  );
}
