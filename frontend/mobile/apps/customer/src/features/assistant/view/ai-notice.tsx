import { webBaseUrl } from "@vsolve/mobile-core";
import { Button, Text } from "@vsolve/mobile-ui";
import * as WebBrowser from "expo-web-browser";
import { View } from "react-native";

import { legalDocumentHref } from "@/features/legal/routes";

/** Asked once, before anything the customer writes goes to an outside AI company. */
export function AiNotice({
  companies,
  bottomPadding,
  onAgree,
}: {
  companies: readonly string[];
  bottomPadding: number;
  onAgree: () => void;
}) {
  const who = companies.length > 0 ? companies.join(" or ") : "an outside AI company";
  return (
    <View style={{ paddingBottom: bottomPadding }} className="gap-3 border-t border-line bg-surface px-4 pt-4">
      <Text accessibilityRole="header" className="text-base font-bold text-text">
        This chat uses AI
      </Text>
      <Text className="text-sm leading-6 text-text-secondary">
        To answer you, we send your messages and the booking details they need, such as your saved
        address names and areas, to {who}. AI can make mistakes, so check the details before you
        pay. Please don&apos;t share passwords, OTPs or card numbers.
      </Text>
      <Button onPress={onAgree}>Agree and chat</Button>
      <Text
        accessibilityRole="link"
        onPress={() => void WebBrowser.openBrowserAsync(`${webBaseUrl()}${legalDocumentHref("privacy-policy")}`)}
        className="min-h-11 py-3 text-center text-sm font-semibold text-action-strong"
      >
        Read our Privacy Policy
      </Text>
    </View>
  );
}
