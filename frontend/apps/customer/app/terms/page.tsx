import type { Metadata } from "next";

import type { LegalSection } from "@/features/legal/legal-document";
import { LegalDocumentFromApi } from "@/features/legal/legal-document-page";
import { PICK_UP_AND_DROP_TERMS_ID, ridesTermsPublished } from "@/features/legal/rides-terms";

export const metadata: Metadata = {
  title: "Terms & Conditions",
  description:
    "The Terms & Conditions for using V Solve Hub to book home services, projects, crews, rentals, stays and jobs with independent, verified professionals.",
  alternates: { canonical: "/terms" },
};

export const revalidate = 300;

/**
 * The Pick up & Drop rules (D22, D23), kept on this page beside the published Terms & Conditions
 * and shown only once Rides is open to everyone.
 */
const PICK_UP_AND_DROP: LegalSection = {
  id: PICK_UP_AND_DROP_TERMS_ID,
  title: "Pick up & Drop",
  body: (
    <>
      <p>
        Pick up &amp; Drop lets you send or receive a package by bike or auto: a captain takes it
        from one place to another. These rules apply to it as well as the rest of these terms.
      </p>
      <ul>
        <li>
          <strong>Not insured.</strong> Items are not insured. Please do not send anything worth
          more than ₹5,000.
        </li>
        <li>
          <strong>Package guidelines.</strong> Your package must be securely sealed and ready for
          pickup, and must fit the vehicle you choose. The most each vehicle takes, in weight and
          size, is shown on the review screen before you confirm. By confirming, you agree your
          package follows these guidelines and is not on the prohibited list.
        </li>
        <li>
          <strong>Prohibited items.</strong> We do not carry:
          <ul>
            <li>weapons and ammunition;</li>
            <li>fireworks and explosives;</li>
            <li>gas cylinders, fuel and other flammable or hazardous chemicals;</li>
            <li>drugs and narcotics;</li>
            <li>alcohol;</li>
            <li>cash, currency, cheques and securities;</li>
            <li>gold, silver, jewellery and precious stones;</li>
            <li>live animals; and</li>
            <li>anything illegal.</li>
          </ul>
        </li>
        <li>
          <strong>The captain may refuse an item.</strong> At the pickup, a captain may refuse a
          package that is too heavy or too big for the vehicle, is not sealed, or is on the
          prohibited list. The booking is then cancelled, you are not charged, and the package is
          not offered to another captain.
        </li>
        <li>
          <strong>Who pays.</strong> When you book, you choose whether the sender or the receiver
          pays. The sender pays the captain at the pickup, and the receiver pays the captain at
          the drop, in cash or by UPI. A package is not handed to a receiver who has not paid.
        </li>
        <li>
          <strong>If the receiver is not available.</strong> After a short wait, the captain may
          bring the package back to the pickup. The return trip is charged, and everything still
          due, including the return trip and the fare if the receiver was to pay, is paid by the
          sender to the captain at the pickup. Amounts left unpaid may be followed up by us.
        </li>
      </ul>
    </>
  ),
};

export default async function TermsPage() {
  // Pick up & Drop's terms appear with its launch (RIDES_ACCESS=everyone), not before.
  const trailingSections = (await ridesTermsPublished())
    ? [{ ...PICK_UP_AND_DROP, number: "P" }]
    : [];
  return (
    <LegalDocumentFromApi
      slug="terms"
      fallbackTitle="Terms & Conditions"
      trailingSections={trailingSections}
    />
  );
}
