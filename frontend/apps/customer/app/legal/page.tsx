import type { Metadata } from "next";

import { LegalHero } from "@/features/legal/legal-document";
import { formatLegalDate } from "@/features/legal/legal-document-page";
import { LegalHub } from "@/features/legal/legal-hub";
import { getLegalDocuments } from "@/features/legal/queries";
import { SUPPORT } from "@/lib/support";

export const metadata: Metadata = {
  title: "Legal & Policies",
  description:
    "The V Solve Hub Terms & Conditions, service terms and policies: payments, refunds, privacy, safety, reviews and complaints.",
  alternates: { canonical: "/legal" },
};

export const revalidate = 300;

export default async function LegalHubPage() {
  const list = await getLegalDocuments();
  if (list === null) {
    return (
      <main className="min-h-screen bg-[#FAF9F7] pb-16">
        <LegalHero title="Legal & Policies" subtitle="Every term and policy that applies when you use V Solve Hub." />
        <p className="mx-auto max-w-xl px-4 py-12 text-center text-sm font-medium text-text-secondary [&_a]:font-semibold [&_a]:text-action">
          We could not load the list just now. Please refresh the page in a minute, or write to{" "}
          <a href={`mailto:${SUPPORT.email}`}>{SUPPORT.email}</a> and we will send you any document.
        </p>
      </main>
    );
  }
  return <LegalHub list={list} effectiveFrom={formatLegalDate(list.effective_date)} />;
}
