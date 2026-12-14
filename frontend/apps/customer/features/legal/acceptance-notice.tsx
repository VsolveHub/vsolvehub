import Link from "next/link";
import { Fragment } from "react";

import { legalDocumentHref } from "./routes";

export interface NoticeDocument {
  slug: string;
  title: string;
}

/** The two documents every sign-in names. */
export const SIGN_IN_NOTICE_DOCUMENTS: NoticeDocument[] = [
  { slug: "terms", title: "Terms & Conditions" },
  { slug: "privacy-policy", title: "Privacy Policy" },
];

/**
 * "By continuing, you agree to …": the notice beside a sign-in or pay button.
 *
 * Each title links to the document and opens in a new tab, so reading it never loses the code
 * already sent or the booking on screen.
 */
export function AcceptanceNotice({
  documents,
  action = "continuing",
  className,
}: {
  documents: readonly NoticeDocument[];
  /** The verb for the button: "continuing", "paying". */
  action?: string;
  className?: string;
}) {
  if (documents.length === 0) return null;
  return (
    <p
      className={
        className ??
        "text-center text-xs leading-relaxed text-text-secondary [&_a]:font-semibold [&_a]:text-action [&_a]:underline-offset-2 hover:[&_a]:underline"
      }
    >
      By {action}, you agree to the V Solve Hub{" "}
      {documents.map((document, index) => (
        <Fragment key={document.slug}>
          {index > 0 ? (index === documents.length - 1 ? " and " : ", ") : null}
          <Link href={legalDocumentHref(document.slug)} target="_blank" rel="noreferrer">
            {document.title}
          </Link>
        </Fragment>
      ))}
      .
    </p>
  );
}
