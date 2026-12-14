import type { Metadata } from "next";

import { LegalDocumentFromApi } from "@/features/legal/legal-document-page";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "What personal data V Solve Hub collects, why, who it is shared with, and your rights under India's Digital Personal Data Protection Act, 2023.",
  alternates: { canonical: "/privacy" },
};

export const revalidate = 300;

export default function PrivacyPage() {
  return <LegalDocumentFromApi slug="privacy-policy" fallbackTitle="Privacy Policy" />;
}
