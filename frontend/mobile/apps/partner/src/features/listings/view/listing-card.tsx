import { Text, useT } from "@vsolve/mobile-ui";
import { Briefcase, Download, IndianRupee, MapPin, PauseCircle, Pencil, Play, RotateCcw, UserPlus, Zap } from "lucide-react-native";
import { Pressable, View } from "react-native";

import type { PartnerListing } from "../model";

function formatSalaryText(listing: PartnerListing): string {
  if (listing.salary_min_paise && listing.salary_min_paise > 0) {
    const minRs = Math.round(listing.salary_min_paise / 100).toLocaleString("en-IN");
    const period = listing.salary_period ? ` / ${listing.salary_period.toLowerCase()}` : "";
    if (listing.salary_max_paise && listing.salary_max_paise > listing.salary_min_paise) {
      const maxRs = Math.round(listing.salary_max_paise / 100).toLocaleString("en-IN");
      return `₹${minRs} - ₹${maxRs}${period}`;
    }
    return `₹${minRs}${period}`;
  }
  if (listing.salary_display) {
    return listing.salary_display;
  }
  if (listing.structured_fields?.salary_range) {
    return String(listing.structured_fields.salary_range);
  }
  return "";
}

function formatDateLabel(isoString?: string): string {
  if (!isoString) return "";
  try {
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return "";
    const dd = String(d.getDate()).padStart(2, "0");
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const yyyy = d.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
  } catch {
    return "";
  }
}

export function ListingCard({
  listing,
  onViewApplicants,
  onClose,
  onEdit,
  onPublishNow,
  onRepublish,
  onDuplicate,
  isActionPending = false,
}: {
  listing: PartnerListing;
  onViewApplicants: (listing: PartnerListing) => void;
  onClose: (listing: PartnerListing) => void;
  onEdit?: (listing: PartnerListing) => void;
  onPublishNow?: (listing: PartnerListing) => void;
  onRepublish?: (listing: PartnerListing) => void;
  onDuplicate?: (listing: PartnerListing) => void;
  isActionPending?: boolean;
}) {
  const t = useT();
  const status = (listing.status ?? "").toUpperCase();
  const isDraft = status === "DRAFT" || status === "UNPUBLISHED";
  const isClosed = status === "CLOSED" || status === "EXPIRED";
  const isLive = !isDraft && !isClosed;

  const displayPay = formatSalaryText(listing);
  // Only what the listing says; a missing fact is left out, never stood in for.
  const location: string | null =
    listing.location_text || listing.location || listing.city || listing.area || null;

  const exp: string | null =
    listing.experience ||
    listing.experience_band ||
    (listing.structured_fields?.experience_years
      ? `${listing.structured_fields.experience_years} years`
      : null);

  const companyLine = [listing.service_name, listing.poster_name].filter(Boolean).join(" · ");

  const skills = (listing.required_skills as string[] | undefined) ?? [];
  const counts = listing.counts ?? {
    views: listing.view_count ?? 0,
    applied: listing.application_count ?? 0,
    shortlisted: 0,
    interviews: 0,
    connected: 0,
    matches: 0,
  };

  const vacancies = listing.vacancies ?? null;

  const dateText = isLive
    ? listing.expires_at
      ? `Expires ${formatDateLabel(listing.expires_at)}`
      : `Created ${formatDateLabel(listing.created_at)}`
    : isDraft
    ? "Updated 10 days ago"
    : `Closed ${formatDateLabel(listing.expires_at)}`;

  return (
    <View
      style={{
        backgroundColor: "#ffffff",
        borderColor: "#e7e2da",
        borderWidth: 1,
        borderRadius: 14,
      }}
      className="mb-3 p-4"
    >
      {/* 1. Job Title */}
      <Text className="text-base font-semibold text-text">
        {listing.title}
      </Text>

      {/* 2. Company / Poster Line */}
      {companyLine ? (
        <Text className="mt-1 text-xs text-warm-500">
          {companyLine}
        </Text>
      ) : null}

      {/* 3. Location & Experience Meta Row */}
      <View className="mt-1.5 flex-row flex-wrap items-center gap-3">
        {location ? (
          <View className="flex-row items-center gap-1">
            <MapPin size={12} color="#756c5e" />
            <Text className="text-xs text-warm-500">{location}</Text>
          </View>
        ) : null}

        {exp ? (
          <View className="flex-row items-center gap-1">
            <Briefcase size={12} color="#756c5e" />
            <Text className="text-xs text-warm-500">{exp}</Text>
          </View>
        ) : null}
      </View>

      {/* 4. Salary Row */}
      {displayPay ? (
        <View className="mt-1.5 flex-row items-center gap-1">
          <IndianRupee size={12} color="#071328" />
          <Text className="text-xs font-semibold text-text">{displayPay}</Text>
        </View>
      ) : null}

      {/* 5. Vacancies Needed */}
      {vacancies ? (
        <Text className="mt-1.5 text-xs font-semibold text-text">
          👥 {vacancies} needed
        </Text>
      ) : null}

      {/* 6. Skills Tags or Description Snippet */}
      {skills.length > 0 ? (
        <View className="mt-2 flex-row flex-wrap gap-1.5">
          {skills.slice(0, 5).map((skill) => (
            <View
              key={skill}
              className="rounded-md bg-surface-sunken px-2.5 py-1"
            >
              <Text className="text-xs font-medium text-text-secondary">{skill}</Text>
            </View>
          ))}
        </View>
      ) : listing.description ? (
        <Text className="mt-2 text-xs text-warm-500 leading-relaxed">
          {listing.description}
        </Text>
      ) : null}

      {/* 7. Status Badge & Date */}
      <View className="mt-2.5 flex-row items-center gap-2">
        {isLive ? (
          <View className="rounded-full border border-success-line bg-success-surface px-2.5 py-0.5">
            <Text className="text-xs font-bold text-success-text">{t("screens.liveOnApp")}</Text>
          </View>
        ) : isDraft ? (
          <View className="rounded-full border border-line bg-surface-sunken px-2.5 py-0.5">
            <Text className="text-xs font-bold text-text-secondary">{t("apply.statusBanner.draft.label")}</Text>
          </View>
        ) : (
          <View className="rounded-full border border-danger-line bg-danger-surface px-2.5 py-0.5">
            <Text className="text-xs font-bold text-danger-text">{t("apply.statusBanner.offboarded.label")}</Text>
          </View>
        )}

        <Text className="text-xs text-warm-500">{dateText}</Text>
      </View>

      {/* 8. Activity Stats Lines */}
      <View className="mt-3 gap-0.5 border-t border-line pt-3">
        <Text className="text-xs text-warm-500">
          {t("screens.appliedApprovedInterviews", { applied: counts.applied, shortlisted: counts.shortlisted, interviews: counts.interviews })}</Text>
        <Text className="text-xs text-warm-500">
          {t("screens.views0HireClicks0Saves", { views: counts.views })}</Text>
      </View>

      {/* 9. Action Buttons */}
      <View className="mt-3 gap-2">
        {/* Row 1 Actions */}
        <View className="flex-row flex-wrap items-center gap-2">
          {/* Download / View Applicants */}
          <Pressable
            accessibilityRole="button"
            onPress={() => onViewApplicants(listing)}
            style={{
              backgroundColor: "#ffffff",
              borderColor: "#e7e2da",
              borderWidth: 1,
              borderRadius: 10,
            }}
            className="flex-row items-center gap-1.5 px-3 py-2 active:bg-surface-hover"
          >
            <Download size={13} color="#071328" />
            <Text className="text-xs font-semibold text-text">
              {counts.applied > 0 ? `View applicants (${counts.applied})` : "Download applicants"}
            </Text>
          </Pressable>

          {/* Boost Repost Free */}
          <Pressable
            accessibilityRole="button"
            onPress={() => (onRepublish ? onRepublish(listing) : undefined)}
            style={{
              backgroundColor: "#ffffff",
              borderColor: "#e7e2da",
              borderWidth: 1,
              borderRadius: 10,
            }}
            className="flex-row items-center gap-1.5 px-3 py-2 active:bg-surface-hover"
          >
            <Zap size={13} color="#f87000" />
            <Text className="text-xs font-semibold text-text">
              {t("screens.boostRepostForFree03")}
            </Text>
          </Pressable>

          {/* Matches Button if matches exist */}
          {counts.matches && counts.matches > 0 ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => onViewApplicants(listing)}
              style={{
                backgroundColor: "#ffffff",
                borderColor: "#e7e2da",
                borderWidth: 1,
                borderRadius: 10,
              }}
              className="flex-row items-center gap-1.5 px-3 py-2 active:bg-surface-hover"
            >
              <UserPlus size={13} color="#071328" />
              <Text className="text-xs font-semibold text-text">
                {t("screens.matches", { matches: counts.matches })}</Text>
            </Pressable>
          ) : null}
        </View>

        {/* Row 2 Actions: Pause post / Edit job / Duplicate */}
        <View className="flex-row items-center gap-2">
          {/* Pause / Close */}
          {isLive ? (
            <Pressable
              accessibilityRole="button"
              disabled={isActionPending}
              onPress={() => onClose(listing)}
              style={{
                backgroundColor: "#ffffff",
                borderColor: "#e7e2da",
                borderWidth: 1,
                borderRadius: 10,
              }}
              className="flex-row items-center gap-1.5 px-3 py-2 active:bg-surface-hover"
            >
              <PauseCircle size={13} color="#071328" />
              <Text className="text-xs font-semibold text-text">{t("screens.pausePost")}</Text>
            </Pressable>
          ) : isClosed && onRepublish ? (
            <Pressable
              accessibilityRole="button"
              disabled={isActionPending}
              onPress={() => onRepublish(listing)}
              style={{
                backgroundColor: "#ffffff",
                borderColor: "#e7e2da",
                borderWidth: 1,
                borderRadius: 10,
              }}
              className="flex-row items-center gap-1.5 px-3 py-2 active:bg-surface-hover"
            >
              <RotateCcw size={13} color="#071328" />
              <Text className="text-xs font-semibold text-text">{t("screens.republish")}</Text>
            </Pressable>
          ) : null}

          {/* Edit Job */}
          {onEdit ? (
            <Pressable
              accessibilityRole="button"
              disabled={isActionPending}
              onPress={() => onEdit(listing)}
              style={{
                backgroundColor: "#ffffff",
                borderColor: "#e7e2da",
                borderWidth: 1,
                borderRadius: 10,
              }}
              className="flex-row items-center gap-1.5 px-3 py-2 active:bg-surface-hover"
            >
              <Pencil size={13} color="#071328" />
              <Text className="text-xs font-semibold text-text">{t("listings.card.editJob")}</Text>
            </Pressable>
          ) : null}
        </View>

        {/* Draft Publish Now Full-width Orange Button */}
        {isDraft && onPublishNow ? (
          <Pressable
            accessibilityRole="button"
            disabled={isActionPending}
            onPress={() => onPublishNow(listing)}
            style={{
              backgroundColor: "#f87000",
              borderRadius: 10,
            }}
            className="flex-row items-center justify-center gap-2 py-3 px-4 active:opacity-90 mt-1"
          >
            <Play size={14} color="#ffffff" fill="#ffffff" />
            <Text className="text-xs font-bold text-white">{t("listings.card.publishNow")}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}
