// Ported from frontend/apps/partner/features/visit/view/site-address.tsx
import type { Schemas } from "@vsolve/api-client";
import { Card, Text, buttonStyles, useT } from "@vsolve/mobile-ui";
import { LockKeyhole, MapPin, Navigation } from "lucide-react-native";
import { Linking, Pressable, View } from "react-native";

export interface SiteAddressProps {
  readonly address: Schemas["PartnerSiteAddress"] | null;
  readonly approximateArea: string;
}

export function SiteAddress({ address, approximateArea }: SiteAddressProps) {
  const t = useT();
  if (address === null) {
    return (
      <Card className="flex-row items-start gap-3 p-4">
        <View className="h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface-sunken">
          <LockKeyhole size={19} color="#00246b" />
        </View>
        <View className="min-w-0 flex-1">
          <Text className="text-sm font-bold text-text">{t("visit.siteAddress.locationTitle")}</Text>
          {approximateArea.trim() === "" ? null : (
            <View className="mt-1 flex-row items-center gap-1.5">
              <MapPin size={15} color="#453f37" />
              <Text className="text-sm font-semibold text-text-secondary">{t("screens.near", { approximateArea })}</Text>
            </View>
          )}
          <Text className="mt-1 text-xs leading-5 text-text-muted">
            {t("visit.siteAddress.lockedNote")}
          </Text>
        </View>
      </Card>
    );
  }

  const localityLine = [address.locality, address.city, address.postal_code].filter((part) => part.trim() !== "").join(", ");
  const destination = [address.line1, address.line2, address.landmark, address.locality, address.city, address.postal_code]
    .filter((part) => part.trim() !== "")
    .join(", ");
  const mapsHref = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`;

  return (
    <Card className="flex-row items-start gap-3 border-success-line p-4">
      <View className="h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-success-surface">
        <MapPin size={20} color="#166534" />
      </View>
      <View className="min-w-0 flex-1">
        <Text className="text-sm font-bold text-text">{t("visit.siteAddress.title")}</Text>
        <Text className="mt-1 text-sm font-semibold leading-6 text-text">{address.line1}</Text>
        {address.line2.trim() === "" ? null : <Text className="text-sm leading-6 text-text">{address.line2}</Text>}
        {address.landmark.trim() === "" ? null : <Text className="text-sm leading-6 text-text">{t("screens.near2", { landmark: address.landmark })}</Text>}
        {localityLine === "" ? null : <Text className="text-sm leading-6 text-text">{localityLine}</Text>}
        {address.state.trim() === "" ? null : <Text className="text-sm leading-6 text-text">{address.state}</Text>}
        <Pressable accessibilityRole="button" className={buttonStyles({ variant: "outline", className: "mt-3 w-full" })} onPress={() => void Linking.openURL(mapsHref)}>
          <Navigation size={16} color="#00112e" />
          <Text className="text-sm font-semibold text-text">{t("rentals.delivery.openRoute")}</Text>
        </Pressable>
      </View>
    </Card>
  );
}
