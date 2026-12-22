import { cn } from "@/lib/utils";

// ─── AM&M brand components — vector identity used consistently app-wide ──────

/** The Monolith — compact symbol mark. Scales via className (size-6 etc.). */
export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={cn("size-8", className)} aria-hidden="true">
      <g transform="translate(4,0)">
        <polygon points="4,16 24,16 24,58 4,58" className="fill-[#12314E] dark:fill-[#3D5F82]" />
        <polygon points="24,16 42,5 42,47 24,58" className="fill-[#2E4A66] dark:fill-[#6D8CAB]" />
        <polygon points="4,16 24,5 42,5 24,16" className="fill-[#C9A227] dark:fill-[#E9C64F]" />
        <rect x="4" y="27" width="20" height="2.4" className="fill-[#C9A227] opacity-55 dark:fill-[#E9C64F]" />
        <rect x="4" y="35" width="20" height="1.6" className="fill-white opacity-20" />
        <rect x="4" y="43" width="20" height="1.6" className="fill-[#C9A227] opacity-35 dark:fill-[#E9C64F]" />
        <polygon points="24,27 42,16 42,17.6 24,28.6" className="fill-[#C9A227] opacity-40 dark:fill-[#E9C64F]" />
        <polygon points="24,43 42,32 42,33.4 24,44.4" className="fill-[#0B1E30] opacity-45" />
      </g>
    </svg>
  );
}

/** Full lockup: monolith + AM&M wordmark + subline. */
export function LogoFull({
  className,
  dark = false,
  compact = false,
}: {
  className?: string;
  dark?: boolean;
  compact?: boolean;
}) {
  return (
    <span className={cn("inline-flex items-center gap-3", className)}>
      <Mark className="size-9 shrink-0" />
      <span className="flex flex-col justify-center leading-none">
        <span
          className={cn(
            "font-extrabold tracking-tight",
            compact ? "text-lg" : "text-2xl",
            dark ? "text-[#F5F7FA]" : "text-[#0F2A43] dark:text-[#F5F7FA]"
          )}
        >
          AM<span className="text-[#C9A227] dark:text-[#E9C64F]">&amp;</span>M
        </span>
        {!compact && (
          <span
            className={cn(
              "mt-1.5 text-[9px] font-semibold uppercase tracking-[0.28em]",
              dark ? "text-[#9FB3C8]" : "text-[#2E4A66] dark:text-[#9FB3C8]"
            )}
          >
            Abdullah Mine &amp; Minerals
          </span>
        )}
      </span>
    </span>
  );
}

/** Navy plate app-icon style tile (used on login, splash, headers). */
export function IconTile({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center justify-center rounded-[22%] bg-gradient-to-b from-[#16375A] to-[#0C2338] shadow-lg",
        className
      )}
    >
      <Mark className="size-[58%] drop-shadow" />
    </span>
  );
}
