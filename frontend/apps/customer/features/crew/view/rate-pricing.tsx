import { Spinner, cn } from "@vsolve/ui";

/**
 * The published rate is being worked out. Shown wherever the price will land.
 *
 * Shown instead of any verdict while a fresh answer is in flight. The rate is
 * priced from the saved draft, so a read taken before the draft was saved can
 * say "no serviceable address" about a job that has one; printing that, even
 * for a moment, sends the Customer to a quote flow they did not need.
 */
export function RatePricing({ className }: { className?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "flex flex-col items-center justify-center gap-3 py-8 text-center text-text-secondary",
        className,
      )}
    >
      <Spinner size="lg" className="text-signal-500" />
      <p className="text-sm font-medium">Working out your live rate…</p>
    </div>
  );
}
