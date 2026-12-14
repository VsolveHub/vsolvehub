// Ported from frontend/apps/customer/features/legal/acceptance-notice.tsx
import { webBaseUrl } from "@vsolve/mobile-core";
import { Text, cn } from "@vsolve/mobile-ui";
import * as WebBrowser from "expo-web-browser";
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
 * "By continuing, you agree to …": the notice beside a sign-in, confirm or pay button. Each title
 * opens that document on the website in the in-app browser, so the screen underneath is kept.
 */
export function AcceptanceNotice({
  documents,
  action = "continuing",
  className,
}: {
  documents: readonly NoticeDocument[];
  /** The verb for the button: "continuing", "confirming", "paying". */
  action?: string;
  className?: string;
}) {
  if (documents.length === 0) return null;
  return (
    <Text className={cn("text-center text-xs leading-5 text-text-muted", className)}>
      By {action}, you agree to the V Solve Hub{" "}
      {documents.map((document, index) => (
        <Fragment key={document.slug}>
          {index > 0 ? (index === documents.length - 1 ? " and " : ", ") : null}
          <Text
            accessibilityRole="link"
            className="font-semibold text-action-strong"
            onPress={() =>
              void WebBrowser.openBrowserAsync(`${webBaseUrl()}${legalDocumentHref(document.slug)}`)
            }
          >
            {document.title}
          </Text>
        </Fragment>
      ))}
      .
    </Text>
  );
}
