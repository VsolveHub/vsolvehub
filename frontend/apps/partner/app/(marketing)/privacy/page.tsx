import type { Metadata } from "next";
import { ShieldCheck } from "lucide-react";

import { LegalDocumentFromApi } from "@/features/legal/legal-document-page";

export const revalidate = 300;
export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "What personal data V Solve Hub collects from customers and service partners, why, who it is shared with, and your rights under India's Digital Personal Data Protection Act, 2023.",
};

/** The one Privacy Policy, for customers and partners alike (`privacy_notice` points here). */
export default function PrivacyPage() {
  return (
    <LegalDocumentFromApi
      slug="privacy-policy"
      fallbackTitle="Privacy Policy"
      icon={ShieldCheck}
      tone="brand"
    />
  );
}
