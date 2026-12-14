import "server-only";

import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { SUPPORT } from "@/lib/support";

import { LegalSummary, sectionsFromBlocks } from "./legal-blocks";
import { LegalDocument, type LegalSection } from "./legal-document";
import { getLegalDocument } from "./queries";
import { LEGAL_HUB_HREF } from "./routes";

/** `2026-12-01` → `1 December 2026`, the way every legal page prints a date. */
export function formatLegalDate(isoDate: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${isoDate}T00:00:00Z`));
}

/**
 * A legal document as the API publishes it (contract 1.139.0), in the shared legal layout.
 *
 * `leadSections` and `trailingSections` let a page keep live, page-specific sections around the
 * published text — the refund page's fee table, the Pick up & Drop rules on /terms.
 */
export async function LegalDocumentFromApi({
  slug,
  fallbackTitle,
  leadIntro,
  leadSections = [],
  trailingSections = [],
}: {
  slug: string;
  /** The title to show if the API cannot be reached. */
  fallbackTitle: string;
  leadIntro?: ReactNode;
  leadSections?: LegalSection[];
  trailingSections?: LegalSection[];
}) {
  const result = await getLegalDocument(slug);
  if (result.kind === "not-found") notFound();
  if (result.kind === "unavailable") {
    return (
      <LegalDocument
        title={fallbackTitle}
        updated="—"
        dateLabel="Effective from"
        intro={
          <p>
            We could not load this document just now. Please refresh the page in a minute, or write
            to <a href={`mailto:${SUPPORT.email}`}>{SUPPORT.email}</a> and we will send it to you.
          </p>
        }
        sections={[]}
      />
    );
  }

  const { document } = result;
  const { opening, sections } = sectionsFromBlocks(document.blocks);
  return (
    <LegalDocument
      title={document.title}
      updated={formatLegalDate(document.effective_date)}
      dateLabel="Effective from"
      intro={
        <>
          {leadIntro}
          <LegalSummary items={document.summary} />
          {opening ? <div className="mt-4 [&_p+p]:mt-3">{opening}</div> : null}
          <p className="mt-4">
            Every V Solve Hub term and policy is listed on our{" "}
            <Link href={LEGAL_HUB_HREF}>Legal &amp; Policies</Link> page.
          </p>
        </>
      }
      sections={[...leadSections, ...sections, ...trailingSections]}
    />
  );
}
