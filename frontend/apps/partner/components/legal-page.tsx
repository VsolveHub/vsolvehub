import Link from "next/link";
import { ArrowLeft, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Medallion, type Tone } from "./graphics";

export interface LegalSection {
  heading: string;
  /** The clause number to print before the heading; by default its position. */
  number?: string;
  /** Anchor id, so a clause can be linked to directly. */
  id?: string;
  body: React.ReactNode;
}

/** Shared layout for long-form legal pages (Terms, Privacy). Renders inside the
 *  marketing layout, so the site header/footer wrap it. */
export function LegalPage({
  title,
  updated,
  dateLabel = "Last updated",
  intro,
  icon,
  tone = "brand",
  sections,
}: {
  title: string;
  updated: string;
  /** What the date is: "Last updated" or "Effective from". */
  dateLabel?: string;
  intro: ReactNode;
  icon: LucideIcon;
  tone?: Tone;
  sections: LegalSection[];
}) {
  return (
    <main className="px-5 pt-24 sm:pt-28 lg:pt-32 pb-20">
      <div className="mx-auto max-w-3xl">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-500 transition-colors hover:text-ink-900"
        >
          <ArrowLeft className="h-4 w-4" /> Back to home
        </Link>

        <div className="mt-6 flex items-center gap-4">
          <Medallion icon={icon} tone={tone} size={64} />
          <div>
            <h1 className="text-3xl font-bold text-ink-900 sm:text-4xl">{title}</h1>
            <p className="mt-1 text-sm text-gray-400">
              {dateLabel} {updated}
            </p>
          </div>
        </div>

        <div className="mt-8 space-y-4 text-base leading-relaxed text-gray-600 [&_a]:font-medium [&_a]:text-brand-600 [&_a:hover]:underline [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5">
          {intro}
        </div>

        <div className="mt-10 space-y-9">
          {sections.map((s, i) => (
            <section key={s.id ?? s.heading} id={s.id} className="scroll-mt-28">
              <h2 className="text-lg font-semibold text-ink-900">
                {s.number ?? i + 1}. {s.heading}
              </h2>
              <div className="mt-2 space-y-3 text-sm leading-relaxed text-gray-600 [&_a]:font-medium [&_a]:text-brand-600 [&_a:hover]:underline [&_h3]:pt-2 [&_h3]:font-semibold [&_h3]:text-ink-900 [&_li]:ml-1 [&_strong]:text-ink-900 [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5">
                {s.body}
              </div>
            </section>
          ))}
        </div>

        <p className="mt-12 rounded-xl border border-border bg-surface-muted/60 p-4 text-xs leading-relaxed text-gray-400">
          Questions about this document? Contact us at{" "}
          <a href="mailto:support@vsolvehub.com" className="font-medium text-brand-600 hover:underline">
            support@vsolvehub.com
          </a>
          .
        </p>
      </div>
    </main>
  );
}
