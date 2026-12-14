import type { Metadata } from "next";
import { FileText } from "lucide-react";
import Link from "next/link";

import { LegalDocumentFromApi } from "@/features/legal/legal-document-page";
import { CUSTOMER_SITE_URL } from "@/lib/site";

export const revalidate = 300;
export const metadata: Metadata = {
  title: "Partner Terms",
  description:
    "The terms that apply to service partners who join and take work on V Solve Hub: verification, conduct, earnings, payouts, ratings and suspension.",
};

/**
 * The terms a partner accepts when they apply (`partners.PartnerConsentDocument`, purpose
 * `partner_terms`, points here). The text is the published Partner Policy; the Terms & Conditions
 * every user accepts sit on the customer site and are linked first.
 */
export default function TermsPage() {
  return (
    <LegalDocumentFromApi
      slug="partner-policy"
      fallbackTitle="Partner Terms"
      icon={FileText}
      tone="slate"
      leadIntro={
        <p>
          As a V Solve Hub partner you agree to this Partner Policy together with the V Solve Hub{" "}
          <a href={`${CUSTOMER_SITE_URL}/terms`} target="_blank" rel="noreferrer">
            Terms &amp; Conditions
          </a>
          , our <Link href="/privacy">Privacy Policy</Link> and the service terms for the work you
          offer, all listed on our{" "}
          <a href={`${CUSTOMER_SITE_URL}/legal`} target="_blank" rel="noreferrer">
            Legal &amp; Policies
          </a>{" "}
          page.
        </p>
      }
    />
  );
}
