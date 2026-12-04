import { openAppStore, webBaseUrl, type RequiredUpdate } from "@vsolve/mobile-core";
import { UpdateRequiredScreen, useT, type UpdateRequiredLink } from "@vsolve/mobile-ui";
import { Linking, Platform } from "react-native";

import { openSupportCall } from "@/features/support/contact";

const STORE = Platform.OS === "ios" ? "App Store" : "Google Play";

/** The partner website, when this build names one; the update screen then offers it. */
function websiteUrl(): string | null {
  try {
    return webBaseUrl();
  } catch {
    return null;
  }
}

/** Shown in place of the app when the server says this build is too old (`VersionGate`). */
export function PartnerUpdateRequired({ update }: { update: RequiredUpdate }) {
  const t = useT();
  const links: UpdateRequiredLink[] = [];
  const website = websiteUrl();
  if (website) {
    links.push({ label: t("appUpdate.website"), onPress: () => void Linking.openURL(website) });
  }
  links.push({ label: t("appUpdate.callSupport"), onPress: openSupportCall });

  return (
    <UpdateRequiredScreen
      title={t("appUpdate.title")}
      message={t("appUpdate.message", { store: STORE })}
      reassurance={t("appUpdate.reassurance")}
      installedLabel={t("appUpdate.thisVersion")}
      installedVersion={update.installedVersion}
      newestLabel={t("appUpdate.latestVersion")}
      newestVersion={update.newestVersion}
      updateLabel={t("appUpdate.update", { store: STORE })}
      onUpdate={() => openAppStore(update.storeUrl)}
      storeUnavailableMessage={t("appUpdate.storeUnavailable", { store: STORE })}
      links={links}
    />
  );
}
