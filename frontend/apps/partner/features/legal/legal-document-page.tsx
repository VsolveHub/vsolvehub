import "server-only";

import { LegalBlocks, LegalSummary, splitLegalBlocks } from "@vsolve/ui";
import type { LucideIcon } from "lucide-react";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { LegalPage } from "@/components/legal-page";
import type { Tone } from "@/components/graphics";

import { getLegalDocument } from "./queries";

/** `2026-12-01` → `1 December 2026`. */
export function formatLegalDate(isoDate: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${isoDate}T00:00:00Z`));
}

/** A published legal document in the Partner site's legal layout. */
export async function LegalDocumentFromApi({
  slug,
  fallbackTitle,
  icon,
  tone,
  leadIntro,
}: {
  slug: string;
  /** The title to show if the API cannot be reached. */
  fallbackTitle: string;
  icon: LucideIcon;
  tone?: Tone;
  leadIntro?: ReactNode;
}) {
  const result = await getLegalDocument(slug);
  if (result.kind === "not-found") notFound();
  if (result.kind === "unavailable") {
    return (
      <LegalPage
        icon={icon}
        tone={tone}
        title={fallbackTitle}
        updated="—"
        dateLabel="Effective from"
        intro={
          <p>
            We could not load this document just now. Please refresh the page in a minute, or write
            to <a href="mailto:support@vsolvehub.com">support@vsolvehub.com</a> and we will send it
            to you.
          </p>
        }
        sections={[]}
      />
    );
  }

  const { document } = result;
  const { opening, sections } = splitLegalBlocks(document.blocks);
  return (
    <LegalPage
      icon={icon}
      tone={tone}
      title={document.title}
      updated={formatLegalDate(document.effective_date)}
      dateLabel="Effective from"
      intro={
        <>
          {leadIntro}
          <LegalSummary items={document.summary} />
          {opening.length ? <LegalBlocks blocks={opening} /> : null}
        </>
      }
      sections={sections.map((section) => ({
        id: section.id,
        number: section.number,
        heading: section.title,
        body: <LegalBlocks blocks={section.blocks} />,
      }))}
    />
  );
}
