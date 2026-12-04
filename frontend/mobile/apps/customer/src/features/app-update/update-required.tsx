import { openAppStore, webBaseUrl, type RequiredUpdate } from "@vsolve/mobile-core";
import { UpdateRequiredScreen, type UpdateRequiredLink } from "@vsolve/mobile-ui";
import { Linking, Platform } from "react-native";

import { SUPPORT, talkToUsUrl } from "@/lib/support";

const STORE = Platform.OS === "ios" ? "the App Store" : "Google Play";
const STORE_BUTTON = Platform.OS === "ios" ? "App Store" : "Google Play";

/** The website, when this build names one; the update screen then offers it as a way to carry on. */
function websiteUrl(): string | null {
  try {
    return webBaseUrl();
  } catch {
    return null;
  }
}

/** Shown in place of the app when the server says this build is too old (`VersionGate`). */
export function CustomerUpdateRequired({ update }: { update: RequiredUpdate }) {
  const links: UpdateRequiredLink[] = [];
  const website = websiteUrl();
  if (website) {
    links.push({ label: "Use the website instead", onPress: () => void Linking.openURL(website) });
  }
  links.push({
    label: SUPPORT.phone ? "Need help? Chat with us on WhatsApp" : "Need help? Email us",
    onPress: () => void Linking.openURL(talkToUsUrl("Hi, I need help updating the V Solve Hub app.")),
  });

  return (
    <UpdateRequiredScreen
      title="Update V Solve Hub"
      message={`This version is out of date and can't be used any more. Update from ${STORE} to keep booking and tracking your services.`}
      reassurance="Your account, bookings and payments stay as they are."
      installedLabel="This version"
      installedVersion={update.installedVersion}
      newestLabel="Latest version"
      newestVersion={update.newestVersion}
      updateLabel={`Update on ${STORE_BUTTON}`}
      onUpdate={() => openAppStore(update.storeUrl)}
      storeUnavailableMessage={`${STORE_BUTTON} didn't open. Open ${STORE_BUTTON} yourself and search for V Solve Hub.`}
      links={links}
    />
  );
}
