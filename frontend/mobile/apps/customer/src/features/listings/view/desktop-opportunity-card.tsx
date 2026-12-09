// Ported from frontend/apps/customer/features/listings/listing-opportunity-card.tsx
import {
  jobEmploymentType,
  jobExperience,
  jobLocation,
  jobPay,
  jobShift,
} from "@vsolve/query/native";
import { COLOR_TOKENS, Text, cn } from "@vsolve/mobile-ui";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { Check, Heart, MapPin } from "lucide-react-native";
import { Pressable, View } from "react-native";

import { resolveImageUrl } from "@/features/catalog/category-artwork";
import type { Listing } from "../queries";
import { MATCH_LOOK, type JobMatch } from "../seeker-queries";
import { resolveCategoryTone } from "./desktop-career-tones";
import {
  VerifiedBadge,
  employerDetailLine,
  employerName,
  listingEmployer,
} from "./employer-identity";

export interface DesktopOpportunityCardProps {
  listing: Listing;
  density?: "comfortable" | "compact";
  isSaved: boolean;
  isApplied?: boolean;
  onToggleSaved: (listingId: string) => void;
  onApply: (listing: Listing) => void;
  match?: JobMatch;
}

function listingFields(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** Desktop job opportunity card matching the customer web portal. */
export function DesktopOpportunityCard({
  listing,
  density = "comfortable",
  isSaved,
  isApplied = false,
  onToggleSaved,
  onApply,
  match,
}: DesktopOpportunityCardProps) {
  const router = useRouter();
  const fields = listingFields(listing.structured_fields);
  const matchLook = match
    ? ((match.level ? MATCH_LOOK[match.level] : null) ?? MATCH_LOOK.OTHER)
    : null;

  const pay = jobPay(listing);
  const locationText = jobLocation(listing);
  const experience = jobExperience(listing);
  // Only what the listing states; nothing is assumed.
  const factsLine = [jobEmploymentType(listing), jobShift(listing), experience]
    .filter(Boolean)
    .join(" · ");

  const employer = listingEmployer(listing);
  const employerDetail = employerDetailLine(employer);
  const toneConfig = resolveCategoryTone(
    listing.job_category || (fields.category as string | undefined),
    listing.title,
  );

  const isUrgent = Boolean(listing.urgency === "URGENT" || fields.urgent || fields.is_featured);
  const workModeRaw = String(fields.work_mode || "").toLowerCase();
  const isHybrid = listing.work_mode === "HYBRID" || workModeRaw.includes("hybrid");
  const isRemote =
    listing.work_mode === "REMOTE" ||
    listing.work_mode === "WORK_FROM_HOME" ||
    workModeRaw.includes("remote");
  const workModeLabel = isHybrid ? "Hybrid" : isRemote ? "Remote" : null;

  const isCompact = density === "compact";
  const detailHref = `/listings/${listing.slug || listing.id}`;
  const logoUri = employer.logo_url ? resolveImageUrl(employer.logo_url) || employer.logo_url : null;

  return (
    <View
      className={cn(
        "flex-row items-start justify-between rounded-2xl border border-line bg-surface shadow-sm hover:border-action",
        isCompact ? "gap-3.5 p-4" : "gap-4 p-5",
      )}
    >
      {/* Left + Middle: Clickable job details navigating to /listings/[slug] */}
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={`View ${listing.title} details`}
        onPress={() => router.push(detailHref as never)}
        className={cn(
          "min-w-0 flex-1 flex-row items-start cursor-pointer",
          isCompact ? "gap-3.5" : "gap-4",
        )}
      >
        {/* Employer logo or first initial on category tone */}
        <View
          className={cn(
            "shrink-0 items-center justify-center overflow-hidden rounded-xl border",
            toneConfig.badgeClass,
            isCompact ? "size-10" : "size-12",
          )}
        >
          {logoUri ? (
            <Image
              source={{ uri: logoUri }}
              contentFit="cover"
              style={{ width: "100%", height: "100%" }}
            />
          ) : (
            <Text
              className={cn(
                "font-extrabold",
                isCompact ? "text-xs" : "text-sm",
                toneConfig.letterClass,
              )}
            >
              {employerName(employer).charAt(0).toUpperCase()}
            </Text>
          )}
        </View>

        {/* Job details */}
        <View className="min-w-0 flex-1">
          <View className="flex-row flex-wrap items-center gap-2">
            <Text
              className={cn(
                "font-extrabold leading-snug tracking-tight text-text",
                isCompact ? "text-base" : "text-lg",
              )}
            >
              {listing.title}
            </Text>

            {match && matchLook ? (
              <View className="flex-row items-center gap-1.5 rounded-full border border-selected-line bg-selected-surface px-2.5 py-0.5">
                <Text className="text-xs font-black text-text">{match.score}%</Text>
                <Text className="text-xs font-extrabold text-selected">{matchLook.label}</Text>
              </View>
            ) : null}

            {isUrgent ? (
              <View className="rounded-full border border-warning-line bg-warning-surface px-2 py-0.5">
                <Text className="text-xs font-extrabold text-action-strong">Urgent hiring</Text>
              </View>
            ) : null}

            {workModeLabel ? (
              <View className="rounded-full border border-info-line bg-info-surface px-2 py-0.5">
                <Text className="text-xs font-extrabold text-info-text">{workModeLabel}</Text>
              </View>
            ) : null}
          </View>

          <View className="mt-1 flex-row flex-wrap items-center gap-2">
            <Text className="text-sm font-semibold text-text">{employerName(employer)}</Text>
            <VerifiedBadge
              employer={employer}
              color={COLOR_TOKENS.successText}
              textClassName="text-xs font-bold text-success-text"
            />
          </View>

          {employerDetail ? (
            <Text className="mt-0.5 text-xs font-medium text-text-muted">{employerDetail}</Text>
          ) : null}

          {locationText ? (
            <View className="mt-1.5 flex-row items-center gap-1.5">
              <MapPin size={14} color={COLOR_TOKENS.actionStrong} />
              <Text className="text-sm font-semibold text-text">{locationText}</Text>
            </View>
          ) : null}

          {factsLine ? (
            <Text className="mt-1 text-xs font-medium text-text-muted">{factsLine}</Text>
          ) : null}
        </View>
      </Pressable>

      {/* Right: Pay & Action Controls */}
      <View className="shrink-0 items-end justify-start gap-3">
        <View className="items-end">
          <Text className="text-base font-extrabold leading-tight tracking-tight text-success-text">
            {pay?.amount ?? "Pay on request"}
          </Text>
          {pay?.period ? (
            <Text className="text-xs font-medium text-text-muted">per {pay.period}</Text>
          ) : null}
        </View>

        <View className="flex-row items-center gap-2">
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: isSaved }}
            accessibilityLabel={isSaved ? "Remove from saved" : "Save this job"}
            onPress={() => onToggleSaved(listing.id)}
            className={cn(
              "size-10 items-center justify-center rounded-xl border cursor-pointer",
              isSaved
                ? "border-danger-line bg-danger-surface"
                : "border-line bg-surface hover:border-danger-line",
            )}
          >
            <Heart
              size={16}
              color={isSaved ? COLOR_TOKENS.danger : COLOR_TOKENS.textMuted}
              fill={isSaved ? COLOR_TOKENS.danger : "transparent"}
            />
          </Pressable>

          {isApplied ? (
            <View className="h-10 flex-row items-center justify-center gap-1.5 rounded-xl border border-success-line bg-success-surface px-4">
              <Check size={16} color={COLOR_TOKENS.successText} />
              <Text className="text-sm font-bold text-success-text">Applied</Text>
            </View>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Apply for ${listing.title}`}
              onPress={() => onApply(listing)}
              className="h-10 items-center justify-center rounded-xl bg-action px-5 shadow-xs hover:bg-action-hover active:bg-action-active cursor-pointer"
            >
              <Text className="text-sm font-extrabold text-action-text">Apply</Text>
            </Pressable>
          )}
        </View>
      </View>
    </View>
  );
}
