import * as WebBrowser from "expo-web-browser";

export function openPartnerLegalPage(path: "/terms" | "/privacy") {
  const base = process.env.EXPO_PUBLIC_WEB_BASE_URL?.trim() || "https://partner.vsolvehub.com";
  void WebBrowser.openBrowserAsync(`${base.replace(/\/$/, "")}${path}`);
}
