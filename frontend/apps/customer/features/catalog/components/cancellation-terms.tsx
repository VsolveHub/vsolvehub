import Link from "next/link";
import { formatMoney } from "@vsolve/ui";

import type { Schemas } from "@vsolve/api-client";

import { SECTION_HEADING_CLASS } from "./policy-list";

type PublishedCancellationPolicy = Schemas["PublishedCancellationPolicy"];

/**
 * The cancellation ladder, one row per band, exactly as the server publishes it.
 *
 * The same policy checkout charges from, so the sheet can never quote a fee the checkout no longer
 * takes. While it loads the rows are skeletons; when it fails or there is no policy the whole
 * section is hidden. It never falls back to a remembered fee.
 */
export function CancellationTerms({
  policy,
  isLoading = false,
  headingClassName,
  className,
}: {
  policy: PublishedCancellationPolicy | null | undefined;
  isLoading?: boolean;
  headingClassName?: string;
  className?: string;
}) {
  const heading = (
    <h2 id="cancellation-terms-heading" className={headingClassName ?? SECTION_HEADING_CLASS}>
      Cancellation policy
    </h2>
  );

  if (isLoading && !policy) {
    return (
      <section aria-labelledby="cancellation-terms-heading" aria-busy className={className}>
        {heading}
        <div className="mt-3 space-y-2" data-testid="cancellation-terms-loading">
          {Array.from({ length: 3 }, (_, index) => (
            <div key={index} className="h-9 animate-pulse rounded-lg bg-surface-sunken" />
          ))}
        </div>
      </section>
    );
  }

  if (!policy || policy.bands.length === 0) return null;

  return (
    <section aria-labelledby="cancellation-terms-heading" className={className}>
      {heading}
      <table className="mt-3 w-full overflow-hidden rounded-xl border border-line/70 bg-white text-[13px]">
        <tbody className="divide-y divide-line/60">
          {policy.bands.map((band) => (
            <tr key={band.code}>
              <td className="px-3 py-2.5 leading-snug text-text">{band.condition_text}</td>
              <td data-numeric className="whitespace-nowrap px-3 py-2.5 text-right font-bold tabular-nums text-navy-900">
                {band.fee.amount_paise === 0 ? "Free" : formatMoney(band.fee.amount_paise)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-[12px] leading-relaxed text-text-secondary">
        Reschedule free up to {policy.reschedule_free_notice_hours} hrs before.
      </p>
      <Link
        href="/refund-policy"
        className="mt-1 inline-flex items-center gap-1 text-[12px] font-bold text-action hover:text-action-hover"
      >
        Full cancellation policy <span aria-hidden>→</span>
      </Link>
    </section>
  );
}
