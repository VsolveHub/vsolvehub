// Ported from frontend/apps/customer/features/access/view/vendor-identity.tsx
import { experienceLabel } from "@vsolve/query/partner-preferences";
import { Badge, Text } from "@vsolve/mobile-ui";
import { Image } from "expo-image";
import { View } from "react-native";

import type { VisitVendorView } from "../adapters";

/**
 * Who is coming: photograph (or initials), name, the verified mark beside the name, and what
 * kind of business they are. Disclosure starts at slot confirmation.
 */
export interface VendorIdentityProps {
  vendor: VisitVendorView;
  size?: "sm" | "lg";
  className?: string;
}

const AVATAR_SIZE = {
  sm: { box: "h-11 w-11 rounded-control", text: "text-sm", pixels: 44 },
  lg: { box: "h-14 w-14 rounded-card", text: "text-lg", pixels: 56 },
} as const;

export function VendorIdentity({ vendor, size = "sm", className = "" }: VendorIdentityProps) {
  const avatar = AVATAR_SIZE[size];

  return (
    <View className={`min-w-0 flex-row items-center gap-3 ${className}`.trim()}>
      {vendor.photoUrl !== null ? (
        <Image
          source={{ uri: vendor.photoUrl }}
          accessibilityIgnoresInvertColors
          contentFit="cover"
          style={{ width: avatar.pixels, height: avatar.pixels }}
          className={`shrink-0 border border-line ${avatar.box}`}
        />
      ) : (
        <View
          className={`shrink-0 items-center justify-center border border-line bg-surface-sunken ${avatar.box}`}
        >
          <Text className={`font-semibold text-text-secondary ${avatar.text}`}>{vendor.initials}</Text>
        </View>
      )}

      <View className="min-w-0 flex-1">
        <View className="min-w-0 flex-row items-center gap-1.5">
          <Text
            className={`shrink font-semibold text-text ${size === "lg" ? "text-base" : "text-sm"}`}
          >
            {vendor.displayName}
          </Text>
          {vendor.isVerified ? <Badge tone="success">Verified</Badge> : null}
        </View>
        <Text className="text-sm text-text-secondary">
          {vendorMeta(vendor)}
        </Text>
      </View>
    </View>
  );
}

function vendorMeta(vendor: VisitVendorView): string {
  const parts: string[] = [];
  const type = BUSINESS_TYPE_LABEL[vendor.businessType];
  if (type !== undefined) parts.push(type);
  if (vendor.experienceBand) {
    parts.push(experienceLabel({ experience_band: vendor.experienceBand, experience_years: vendor.experienceYears }));
  } else if (vendor.experienceYears && vendor.experienceYears > 0) {
    parts.push(vendor.experienceYears === 1 ? "1 year" : `${vendor.experienceYears} years`);
  }
  return parts.join(" · ");
}

const BUSINESS_TYPE_LABEL: Record<string, string> = {
  INDIVIDUAL: "Independent professional",
  SOLE_PROPRIETOR: "Sole proprietor",
  PARTNERSHIP: "Partnership firm",
  PRIVATE_LIMITED: "Registered company",
  LLP: "Registered firm",
};
