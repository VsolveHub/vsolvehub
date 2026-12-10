import type { Metadata } from "next";
import Link from "next/link";

import { LegalDocument, type LegalSection } from "@/features/legal/legal-document";
import { SUPPORT } from "@/lib/support";

/**
 * The public account-deletion page Google Play asks for: reachable without the app, showing the
 * steps first, and saying what is deleted and what is kept. The Partner app has its own.
 *
 * Every promise here is a rule in `backend/apps/identity/account_deletion.py`. Change them
 * together.
 */
export const metadata: Metadata = {
  title: "Delete your account",
  description:
    "How to delete your V Solve Hub customer account, what we delete, and what the law requires us to keep.",
  alternates: { canonical: "/delete-account" },
};

const SECTIONS: LegalSection[] = [
  {
    id: "how",
    title: "How to delete it",
    body: (
      <>
        <p>In the V Solve Hub app or on this website:</p>
        <ul>
          <li>Sign in.</li>
          <li>
            Open <Link href="/account/privacy">Account, then Privacy</Link>.
          </li>
          <li>
            Choose <strong>Delete my account</strong> and confirm.
          </li>
        </ul>
        <p>
          Can&rsquo;t sign in? Write to{" "}
          <a href={`mailto:${SUPPORT.email}?subject=Delete%20my%20customer%20account`}>
            {SUPPORT.email}
          </a>{" "}
          with your mobile number. We confirm it is really you, then file the request for you.
        </p>
      </>
    ),
  },
  {
    id: "after",
    title: "What happens after you ask",
    body: (
      <ul>
        <li>
          <strong>Your account closes straight away</strong> and you are signed out of it.
        </li>
        <li>
          <strong>It is deleted 30 days later.</strong> Sign in again before then to keep it.
        </li>
        <li>
          <strong>Open bookings and projects come first.</strong> Finish or cancel them before you
          delete your account.
        </li>
        <li>
          <strong>Money is settled before deletion.</strong> If money is left in your wallet, we
          delete the account after it has been settled, which can take longer than 30 days.
        </li>
      </ul>
    ),
  },
  {
    id: "deleted",
    title: "What we delete",
    body: (
      <ul>
        <li>Your customer profile and saved addresses. Past bookings keep only the general area.</li>
        <li>Your job profile and resumes, and your details on job applications you sent.</li>
        <li>
          Pickup and drop addresses on past rides, and the names and phone numbers on parcels. Past
          rides keep only the general area.
        </li>
        <li>Your name and phone number on stay bookings, and messages you sent to hosts.</li>
        <li>Your chats with our assistant.</li>
        <li>Your notification settings for the customer app and website.</li>
        <li>
          Your mobile number, name and email address, unless you also have a partner account on the
          same number.
        </li>
      </ul>
    ),
  },
  {
    id: "partner",
    title: "If you are also a partner",
    body: (
      <p>
        Only your customer account is deleted. Your partner account, documents, earnings and
        listings are not touched, and you keep signing in with the same mobile number.
      </p>
    ),
  },
  {
    id: "kept",
    title: "What we keep",
    body: (
      <p>
        Indian tax and accounting law requires us to keep bookings, payments and invoices. We keep
        them without your name or number, together with the record of the agreements you accepted.
        See our <Link href="/privacy">Privacy Policy</Link>.
      </p>
    ),
  },
];

export default function DeleteAccountPage() {
  return (
    <LegalDocument
      title="Delete your account"
      updated="10 December 2026"
      intro={
        <p>
          This page explains how to delete your V Solve Hub customer account. You can do it at any
          time and do not need to give a reason.
        </p>
      }
      sections={SECTIONS}
    />
  );
}
