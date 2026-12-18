// Ported from frontend/apps/customer/features/listings/view/phone-job-card.tsx
import {
  JOB_CATEGORIES,
  jobCategoryKey,
  jobExperience,
  jobLocation,
  jobPayLine,
  jobWorkMode,
  type JobCategoryKey,
} from "@vsolve/query/native";
import { COLOR_TOKENS, Text, cn } from "@vsolve/mobile-ui";
import { Image } from "expo-image";
import { Bookmark, Briefcase, Building2, MapPin } from "lucide-react-native";
import { Pressable, View } from "react-native";

import { resolveImageUrl } from "@/features/catalog/category-artwork";
import type { Listing } from "../queries";
import type { JobMatch } from "../seeker-queries";
import {
  VerifiedBadge,
  employerDetailLine,
  employerName,
  listingEmployer,
  type EmployerIdentity,
} from "./employer-identity";

const TONES: Record<JobCategoryKey, { tile: string; letter: string }> = {
  it: { tile: "bg-info-surface border-info-line", letter: "text-info-text" },
  finance: { tile: "bg-success-surface border-success-line", letter: "text-success-text" },
  healthcare: { tile: "bg-danger-surface border-danger-line", letter: "text-danger-text" },
  retail: { tile: "bg-warning-surface border-warning-line", letter: "text-warning-text" },
  logistics: { tile: "bg-selected-surface border-selected-line", letter: "text-selected" },
  construction: { tile: "bg-surface-sunken border-line", letter: "text-text" },
};

function jobTone(listing: Listing) {
  const category = listing.job_category || String(listing.structured_fields?.category ?? "");
  const key = jobCategoryKey(category, listing.title);
  return { ...TONES[key], label: JOB_CATEGORIES.find((row) => row.key === key)!.label };
}

/** The employer's logo, or the first letter of its name, on the category's colour. */
export function EmployerTile({
  employer,
  listing,
}: {
  employer: EmployerIdentity;
  listing: Listing;
}) {
  const tone = jobTone(listing);
  return (
    <View
      className={cn("size-[54px] shrink-0 items-center justify-center overflow-hidden rounded-2xl border", tone.tile)}
    >
      {employer.logo_url ? (
        <Image
          source={{ uri: resolveImageUrl(employer.logo_url) || employer.logo_url }}
          contentFit="cover"
          style={{ width: "100%", height: "100%" }}
        />
      ) : (
        <Text className={cn("text-lg font-extrabold", tone.letter)}>
          {employerName(employer).charAt(0).toUpperCase()}
        </Text>
      )}
    </View>
  );
}

export interface JobCardProps {
  listing: Listing;
  isSaved: boolean;
  isApplied?: boolean;
  match?: JobMatch;
  onToggleSaved: (listingId: string) => void;
  onView: (listing: Listing) => void;
}

export function JobCard({
  listing,
  isSaved,
  isApplied = false,
  match,
  onToggleSaved,
  onView,
}: JobCardProps) {
  const employer = listingEmployer(listing);
  const employerDetail = employerDetailLine(employer);
  const location = jobLocation(listing);
  const experience = jobExperience(listing);
  const workMode = jobWorkMode(listing);

  return (
    <View className="min-w-0 flex-1 gap-3 rounded-[22px] border border-line bg-surface p-4 shadow-xs">
      <View className="flex-row items-start gap-3">
        <EmployerTile employer={employer} listing={listing} />

        <Pressable
          accessibilityRole="button"
          onPress={() => onView(listing)}
          className="min-w-0 flex-1 items-start gap-1 active:opacity-80"
        >
          <Text className="text-[15px] font-bold leading-snug text-text">{listing.title}</Text>
          {match ? (
            <View className="rounded-full border border-line bg-canvas px-2 py-0.5">
              <Text className="text-[11px] font-extrabold text-text">{match.score}% match</Text>
            </View>
          ) : null}
          <Text className="text-[13px] font-semibold text-text">{employerName(employer)}</Text>
          <VerifiedBadge employer={employer} textClassName="text-[13px] font-semibold text-success-text" />
          {employerDetail ? <Text className="text-[13px] text-text-muted">{employerDetail}</Text> : null}
          {location ? (
            <View className="flex-row items-center gap-1">
              <MapPin size={14} color={COLOR_TOKENS.textMuted} />
              <Text className="shrink text-[13px] text-text-muted">{location}</Text>
            </View>
          ) : null}
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: isSaved }}
          accessibilityLabel={isSaved ? "Remove from saved" : "Save this job"}
          onPress={() => onToggleSaved(listing.id)}
          className="-mr-2.5 -mt-2.5 size-11 shrink-0 items-center justify-center active:opacity-70"
        >
          <Bookmark
            size={18}
            color={isSaved ? COLOR_TOKENS.actionStrong : COLOR_TOKENS.textMuted}
            fill={isSaved ? COLOR_TOKENS.actionStrong : "transparent"}
          />
        </Pressable>
      </View>

      <View className="mt-auto flex-row flex-wrap items-center gap-x-3.5 gap-y-1.5">
        {experience ? (
          <View className="flex-row items-center gap-1.5">
            <Briefcase size={14} color={COLOR_TOKENS.textSecondary} />
            <Text className="text-[13px] text-text-secondary">{experience}</Text>
          </View>
        ) : null}
        <Text className="text-[13px] font-bold text-text">
          {jobPayLine(listing) ?? "Pay on request"}
        </Text>
        {workMode ? (
          <View className="flex-row items-center gap-1.5">
            <Building2 size={14} color={COLOR_TOKENS.textSecondary} />
            <Text className="text-[13px] text-text-secondary">{workMode}</Text>
          </View>
        ) : null}
      </View>

      <View className="flex-row items-center justify-between gap-2.5">
        <View className="shrink rounded-lg bg-surface-sunken px-2.5 py-1">
          <Text className="text-xs font-semibold text-text-secondary">{jobTone(listing).label}</Text>
        </View>
        {isApplied ? (
          <View className="min-h-11 shrink-0 justify-center rounded-xl bg-success-surface px-5">
            <Text className="text-[13px] font-extrabold text-success-text">Applied</Text>
          </View>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="View job"
            onPress={() => onView(listing)}
            className="min-h-11 shrink-0 justify-center rounded-xl bg-action px-5 active:bg-action-active"
          >
            <Text className="text-[13px] font-extrabold text-action-text">View job</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}
