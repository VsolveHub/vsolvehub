import type { Metadata } from "next";
import { permanentRedirect } from "next/navigation";

import { LegalDocumentFromApi } from "@/features/legal/legal-document-page";
import { getLegalDocument } from "@/features/legal/queries";
import { hasCanonicalRoute, legalDocumentHref } from "@/features/legal/routes";

type PageProps = { params: Promise<{ slug: string }> };

export const revalidate = 300;

/** Names the document in the tab; an unpublished slug keeps the generic title and 404s below. */
export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const result = await getLegalDocument(slug);
  if (result.kind !== "ok") return { title: "Legal & Policies" };
  return {
    title: result.document.title,
    description: result.document.summary[0] ?? `The V Solve Hub ${result.document.title}.`,
    alternates: { canonical: legalDocumentHref(slug) },
  };
}

/**
 * Any published document by its slug. The Terms, the Privacy Policy and the Cancellation & Refund
 * Policy live at their short addresses, so their slugs here redirect there.
 */
export default async function LegalDocumentPage({ params }: PageProps) {
  const { slug } = await params;
  if (hasCanonicalRoute(slug)) permanentRedirect(legalDocumentHref(slug));
  return <LegalDocumentFromApi slug={slug} fallbackTitle="Legal & Policies" />;
}
