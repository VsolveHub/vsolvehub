import { useState, useEffect } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  View,
} from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuthStore } from "@vsolve/mobile-core";
import { COLOR_TOKENS, ErrorState, Skeleton, Text, useToast } from "@vsolve/mobile-ui";
import {
  ArrowLeft,
  Briefcase,
  Clock,
  FileCheck2,
  Flag,
  Flame,
  Heart,
  Languages,
  MapPin,
  ShieldCheck,
  Users,
} from "lucide-react-native";

import {
  fetchListing,
  fetchMyApplications,
  reportListing,
  type ListingDetail,
} from "../queries";
import {
  fetchMyJobProfile,
  fetchMyMatch,
  fetchSavedJobs,
  setJobSaved,
  type JobMatch,
} from "../seeker-queries";
import { AlreadyAppliedCard } from "./already-applied-card";
import { EmployerMark, VerifiedBadge, employerDetailLine, employerName, listingEmployer } from "./employer-identity";
import { ApplySheet } from "./apply-sheet";
import { MatchCard } from "./match-card";
import { QuickApplyCard } from "./quick-apply-card";
import { ReportDialog } from "./report-dialog";
import { useIsDesktop } from "@/lib/responsive";
import { DesktopListingDetail } from "./desktop-listing-detail";

function formatDate(dateStr?: string | null): string {
  if (!dateStr) return "08/10/2026";
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return "08/10/2026";
    const day = String(d.getDate()).padStart(2, "0");
    const month = String(d.getMonth() + 1).padStart(2, "0");
    const year = d.getFullYear();
    return `${day}/${month}/${year}`;
  } catch {
    return "08/10/2026";
  }
}

export function ListingDetailScreen({ slug }: { slug: string }) {
  const router = useRouter();
  const isDesktop = useIsDesktop();
  const insets = useSafeAreaInsets();

  const {
    data: listing,
    isLoading,
    error,
    refetch,
    isRefetching,
  } = useQuery({
    queryKey: ["listing", slug],
    queryFn: () => fetchListing(slug),
    enabled: Boolean(slug),
  });

  // Canonical slug redirect
  useEffect(() => {
    if (listing?.slug && slug !== listing.slug) {
      router.replace(`/(tabs)/listings/${listing.slug}` as never);
    }
  }, [listing?.slug, slug, router]);

  if (isLoading) {
    return (
      <View
        className="flex-1 bg-warm-25 p-4 gap-4"
        style={{ paddingTop: Math.max(insets.top + 16, 36) }}
      >
        <Skeleton className="h-6 w-32 rounded-lg" />
        <Skeleton className="h-24 w-full rounded-2xl" />
        <Skeleton className="h-32 w-full rounded-2xl" />
        <Skeleton className="h-48 w-full rounded-2xl" />
      </View>
    );
  }

  if (error || !listing) {
    return (
      <View
        className="flex-1 bg-warm-25 p-6 justify-center"
        style={{ paddingTop: Math.max(insets.top + 16, 36) }}
      >
        <ErrorState
          title="Job listing not found"
          message="This opportunity may have expired, closed, or is temporarily under review."
          actionLabel="Retry"
          onAction={() => void refetch()}
        />
      </View>
    );
  }

  if (isDesktop) {
    return <DesktopListingDetail listing={listing} />;
  }

  return (
    <MobileListingDetailContent
      listing={listing}
      refetch={refetch}
      isRefetching={isRefetching}
      insets={insets}
      slug={slug}
    />
  );
}

function MobileListingDetailContent({
  listing,
  refetch,
  isRefetching,
  insets,
  slug,
}: {
  listing: ListingDetail;
  refetch: () => void;
  isRefetching: boolean;
  insets: ReturnType<typeof useSafeAreaInsets>;
  slug: string;
}) {
  const toast = useToast();
  const router = useRouter();
  const queryClient = useQueryClient();
  const authStatus = useAuthStore((s) => s.status);
  const isAuthenticated = authStatus === "signedIn";

  const [applyOpen, setApplyOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState("spam_or_abuse");
  const [reportDetail, setReportDetail] = useState("");
  const [reportError, setReportError] = useState<string | undefined>(undefined);
  const [descriptionExpanded, setDescriptionExpanded] = useState(false);

  const listingId = listing.id ?? "";

  const profileQuery = useQuery({
    queryKey: ["my-job-profile"],
    queryFn: fetchMyJobProfile,
    enabled: isAuthenticated,
  });

  const applicationsQuery = useQuery({
    queryKey: ["my-listing-applications"],
    queryFn: fetchMyApplications,
    enabled: isAuthenticated,
  });

  const savedJobsQuery = useQuery({
    queryKey: ["saved-jobs"],
    queryFn: fetchSavedJobs,
    enabled: isAuthenticated,
  });

  const isSaved = (savedJobsQuery.data ?? []).some((j) => j.id === listingId);

  const toggleSaveMutation = useMutation({
    mutationFn: () => setJobSaved(listingId, !isSaved),
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: ["saved-jobs"] });
      const previous = queryClient.getQueryData<ListingDetail[]>(["saved-jobs"]);
      if (previous && listing) {
        if (isSaved) {
          queryClient.setQueryData(
            ["saved-jobs"],
            previous.filter((j) => j.id !== listingId),
          );
        } else {
          queryClient.setQueryData(["saved-jobs"], [...previous, listing]);
        }
      }
      return { previous };
    },
    onError: (_err, _vars, context) => {
      if (context?.previous) {
        queryClient.setQueryData(["saved-jobs"], context.previous);
      }
      toast.notify("Could not update saved job status.", "danger");
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["saved-jobs"] });
    },
  });

  const handleToggleSave = () => {
    if (!isAuthenticated) {
      toast.notify("Sign in to save this job to your saved list.", "info");
      return;
    }
    toggleSaveMutation.mutate();
  };

  const matchQuery = useQuery({
    queryKey: ["my-job-match", listingId],
    queryFn: () => fetchMyMatch(listingId),
    enabled: Boolean(isAuthenticated && listingId && profileQuery.data),
  });

  const reportMutation = useMutation({
    mutationFn: () => reportListing(listingId, reportReason, reportDetail.trim()),
    onSuccess: () => {
      setReportOpen(false);
      setReportDetail("");
      setReportError(undefined);
      toast.notify("Thank you for notifying us. Our safety team will review this job posting immediately.", "success");
    },
    onError: (err: any) => {
      setReportError(err?.message || "Failed to submit report. Please try again.");
    },
  });

  const myApplications = applicationsQuery.data ?? [];
  const existingApplication = myApplications.find(
    (app) =>
      (app.listing === listing.id ||
        app.listing_id === listing.id ||
        (listing.slug && app.listing_slug === listing.slug) ||
        (slug && (app.listing === slug || app.listing_id === slug || app.listing_slug === slug))) &&
      app.status !== "WITHDRAWN" &&
      app.status !== "EXPIRED",
  );

const JOB_TYPE_LABELS: Record<string, string> = {
  FULL_TIME: "Full time",
  PART_TIME: "Part time",
  CONTRACT: "Contract",
  INTERNSHIP: "Internship",
};

const EXP_BAND_LABELS: Record<string, string> = {
  "0_1": "Less than 1 year",
  "1_3": "1 to 3 years",
  "3_5": "3 to 5 years",
  "5_PLUS": "5+ years",
};

const SHIFT_LABELS: Record<string, string> = {
  DAY: "Day shift",
  NIGHT: "Night shift",
  ROTATIONAL: "Rotational shift",
  FLEXIBLE: "Flexible shift",
};

const WEEKLY_OFF_LABELS: Record<string, string> = {
  SUNDAY: "Sunday off",
  WEEKEND: "Weekend off",
  ROTATIONAL: "Rotational off",
};

const LANGUAGE_LABELS: Record<string, string> = {
  ENGLISH: "English",
  HINDI: "Hindi",
  TELUGU: "Telugu",
};

/** The employer's value in words, or `null` when they gave none: never a stand-in value. */
function humanize(val: string | undefined, map: Record<string, string>): string | null {
  if (!val) return null;
  const upper = val.toUpperCase();
  if (map[upper]) return map[upper];
  if (map[val]) return map[val];
  return val.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

  const structuredFields = (listing.structured_fields || {}) as Record<string, any>;
  // Every fact on this page is the employer's own; a missing one is left out, never stood in
  // for. "Verified" shows only when the server says the employer is.
  const employer = listingEmployer(listing);
  const posterName = employerName(employer);
  const employerDetail = employerDetailLine(employer);
  const locationText: string | null = listing.location_text || null;
  const applicationCount = listing.application_count ?? 0;

  // Extract structured highlights
  const vacancies: number | null = listing.vacancies || structuredFields.vacancies || null;
  const jobType = humanize(listing.job_type || structuredFields.job_type || structuredFields.employment_type, JOB_TYPE_LABELS);
  const experienceBand = humanize(listing.experience_band || structuredFields.experience_band || structuredFields.experience_years, EXP_BAND_LABELS);
  const shift = humanize(listing.shift || structuredFields.shift, SHIFT_LABELS);
  const weeklyOff = humanize(listing.weekly_off || structuredFields.weekly_off, WEEKLY_OFF_LABELS);
  const workMode: string | null = listing.work_mode || structuredFields.work_mode || null;
  const rawLanguages = (listing.languages || structuredFields.languages || []) as string[];
  const languages = rawLanguages.map((l) => humanize(l, LANGUAGE_LABELS) ?? l).join(", ");
  const typeLine = [jobType, experienceBand].filter(Boolean).join(" · ");
  const shiftLine = [shift, weeklyOff].filter(Boolean).join(" · ");
  const placeLine = [locationText, workMode].filter(Boolean).join(" · ");

  const requiredSkills = ((listing.required_skills?.length ? listing.required_skills : structuredFields.required_skills) || []) as string[];
  const preferredSkills = ((listing.preferred_skills?.length ? listing.preferred_skills : structuredFields.preferred_skills) || []) as string[];
  const duties = ((listing.responsibilities?.length ? listing.responsibilities : structuredFields.responsibilities) || []) as string[];
  const benefits = ((listing.benefits?.length ? listing.benefits : structuredFields.benefits) || []) as string[];

  const descriptionText = listing.description?.trim() ?? "";

  const isFeatured =
    Boolean(listing.is_premium) ||
    Boolean(structuredFields.is_featured) ||
    Boolean(structuredFields.featured) ||
    (listing as any).tier === "SPOTLIGHT" ||
    (listing as any).tier === "PRIORITY";

  // The match is the server's verdict on this applicant, so it shows only once it has one.
  const match: JobMatch | null = matchQuery.data ?? null;

  return (
    <View className="flex-1 bg-warm-25">
      <View className="flex-1 bg-canvas" style={{ paddingTop: insets.top }}>
        <ScrollView
          className="flex-1"
          refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => void refetch()} />}
          contentContainerStyle={{
            paddingTop: 16,
            paddingBottom: Math.max(insets.bottom + 28, 48),
            paddingHorizontal: 16,
          }}
          contentContainerClassName="gap-5 max-w-xl mx-auto w-full"
        >
          {/* 1. Main Job Details Card */}
          <View className="rounded-3xl border border-line bg-surface p-5 shadow-xs gap-5">
            {/* Top Navigation Row */}
            <View className="flex-row flex-wrap items-center justify-between gap-x-3 gap-y-2">
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  if (router.canGoBack()) {
                    router.back();
                  } else {
                    router.push("/listings" as never);
                  }
                }}
                className="flex-row items-center gap-1.5 active:opacity-80"
              >
                <ArrowLeft size={16} color={COLOR_TOKENS.textMuted} />
                <Text className="text-sm font-medium text-text-muted">
                  Back to open listings
                </Text>
              </Pressable>
  
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push("/listings/my-applications" as never)}
                className="flex-row items-center gap-1.5 active:opacity-80"
              >
                <FileCheck2 size={15} color={COLOR_TOKENS.textLink} />
                <Text className="text-xs font-bold text-navy-700">My Applications</Text>
              </Pressable>
            </View>
  
            {/* Badges & Publication Meta */}
            <View className="flex-row flex-wrap items-center gap-2">
              <View className="flex-row items-center gap-2 rounded-full bg-warm-100 border border-line py-1 pl-1 pr-3">
                <View className="size-6 shrink-0 items-center justify-center overflow-hidden rounded-full bg-surface">
                  <EmployerMark employer={employer} />
                </View>
                <Text className="text-xs font-semibold text-text-secondary">{posterName}</Text>
              </View>
              <VerifiedBadge employer={employer} />
              {employerDetail ? <Text className="text-xs text-text-muted">{employerDetail}</Text> : null}
  
              {isFeatured ? (
                <View className="flex-row items-center gap-1 rounded-full bg-warning-surface border border-warning-line px-2.5 py-1">
                  <View className="size-1.5 rounded-full bg-action" />
                  <Flame size={12} color={COLOR_TOKENS.actionStrong} />
                  <Text className="text-xs font-bold text-warning-text">Featured</Text>
                </View>
              ) : null}
  
              <View className="flex-row items-center gap-1 ml-0.5">
                <Clock size={12} color={COLOR_TOKENS.textMuted} />
                <Text className="text-xs text-text-muted">
                  Published {formatDate(listing.published_at || (listing as any).created_at)}
                </Text>
              </View>
            </View>
  
            {/* Job Title */}
            <Text className="text-2xl font-black text-navy-900 tracking-tight leading-tight">
              {listing.title}
            </Text>
  
            {/* Location & Applicants count */}
            <View className="flex-row items-center gap-2 flex-wrap">
              {locationText ? (
                <>
                  <View className="flex-row items-center gap-1">
                    <MapPin size={13} color={COLOR_TOKENS.textMuted} />
                    <Text className="text-xs font-medium text-text-secondary">{locationText}</Text>
                  </View>
                  <Text className="text-text-muted text-xs">•</Text>
                </>
              ) : null}
              <Text className="text-xs text-text-muted">
                {applicationCount} {applicationCount === 1 ? "applicant" : "applicants"} applied
              </Text>
            </View>
  
            {/* Save Job Button */}
            <View className="flex-row">
              <Pressable
                accessibilityRole="button"
                onPress={handleToggleSave}
                className="flex-row items-center gap-1.5 rounded-full border border-line bg-surface px-4 py-2 active:bg-surface-sunken"
              >
                <Heart
                  size={14}
                  color={isSaved ? COLOR_TOKENS.actionStrong : COLOR_TOKENS.textMuted}
                  fill={isSaved ? COLOR_TOKENS.actionStrong : "transparent"}
                />
                <Text className="text-xs font-bold text-navy-900">
                  {isSaved ? "Saved" : "Save job"}
                </Text>
              </Pressable>
            </View>
  
            {/* Match Score Card: the server's verdict, shown once it has one (as on the web) */}
            {match ? <MatchCard match={match} /> : null}
  
            {/* Structured Job Highlight Tiles: one per fact the employer gave */}
            <View className="gap-2 pt-1">
              {vacancies ? (
                <View className="flex-row items-center gap-3 rounded-xl bg-warm-100 px-3.5 py-3 border border-line/40">
                  <Users size={16} color={COLOR_TOKENS.actionStrong} />
                  <Text className="text-xs font-bold text-navy-900">
                    {vacancies} {vacancies === 1 ? "person" : "people"} needed
                  </Text>
                </View>
              ) : null}
  
              {typeLine ? (
                <View className="flex-row items-center gap-3 rounded-xl bg-warm-100 px-3.5 py-3 border border-line/40">
                  <Briefcase size={16} color={COLOR_TOKENS.actionStrong} />
                  <Text className="text-xs font-bold text-navy-900">{typeLine}</Text>
                </View>
              ) : null}
  
              {shiftLine ? (
                <View className="flex-row items-center gap-3 rounded-xl bg-warm-100 px-3.5 py-3 border border-line/40">
                  <Clock size={16} color={COLOR_TOKENS.actionStrong} />
                  <Text className="text-xs font-bold text-navy-900">{shiftLine}</Text>
                </View>
              ) : null}
  
              {placeLine ? (
                <View className="flex-row items-center gap-3 rounded-xl bg-warm-100 px-3.5 py-3 border border-line/40">
                  <MapPin size={16} color={COLOR_TOKENS.actionStrong} />
                  <Text className="text-xs font-bold text-navy-900">{placeLine}</Text>
                </View>
              ) : null}
  
              {languages ? (
                <View className="flex-row items-center gap-3 rounded-xl bg-warm-100 px-3.5 py-3 border border-line/40">
                  <Languages size={16} color={COLOR_TOKENS.actionStrong} />
                  <Text className="text-xs font-bold text-navy-900">
                    Speaks {languages}
                  </Text>
                </View>
              ) : null}
            </View>
  
            {/* MUST HAVE Section */}
            {requiredSkills.length > 0 ? (
              <View className="gap-2 pt-2">
                <Text className="text-xs font-bold uppercase tracking-wider text-text-muted">
                  MUST HAVE
                </Text>
                <View className="flex-row flex-wrap gap-2">
                  {requiredSkills.map((skill) => (
                    <View
                      key={skill}
                      className="flex-row items-center gap-1 rounded-full bg-navy-50 px-3.5 py-1.5 border border-navy-200"
                    >
                      <Text className="text-xs font-bold text-navy-800">✓ {skill}</Text>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}
  
            {/* GOOD TO HAVE Section */}
            {preferredSkills.length > 0 ? (
              <View className="gap-2">
                <Text className="text-xs font-bold uppercase tracking-wider text-text-muted">
                  GOOD TO HAVE
                </Text>
                <View className="flex-row flex-wrap gap-2">
                  {preferredSkills.map((skill) => (
                    <View
                      key={skill}
                      className="rounded-full bg-warm-100 px-3.5 py-1.5 border border-line"
                    >
                      <Text className="text-xs font-medium text-text-secondary">{skill}</Text>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}
  
            {/* WHAT YOU WILL DO Section */}
            {duties.length > 0 ? (
              <View className="gap-2">
                <Text className="text-xs font-bold uppercase tracking-wider text-text-muted">
                  WHAT YOU WILL DO
                </Text>
                <View className="gap-1 pl-1">
                  {duties.map((duty, idx) => (
                    <Text key={idx} className="text-xs text-text-secondary leading-relaxed">
                      • {duty}
                    </Text>
                  ))}
                </View>
              </View>
            ) : null}
  
            {/* BENEFITS Section */}
            {benefits.length > 0 ? (
              <View className="gap-2">
                <Text className="text-xs font-bold uppercase tracking-wider text-text-muted">
                  BENEFITS
                </Text>
                <Text className="text-xs text-text-secondary">
                  {benefits.join(" · ")}
                </Text>
              </View>
            ) : null}
  
            {/* Disclaimer */}
            <Text className="text-xs text-text-muted leading-relaxed">
              This job is shown based on what the employer shared. Please read the full details before applying.
            </Text>
  
            {/* JOB DESCRIPTION Section: the employer's own words, or no section */}
            {descriptionText ? (
              <View className="gap-2">
                <Text className="text-xs font-bold uppercase tracking-wider text-text-muted">
                  JOB DESCRIPTION
                </Text>
                <Text
                  numberOfLines={descriptionExpanded ? undefined : 6}
                  className="text-xs text-text-secondary leading-relaxed"
                >
                  {descriptionText}
                </Text>
                <Pressable onPress={() => setDescriptionExpanded((v) => !v)}>
                  <Text className="text-xs font-bold text-navy-900">
                    {descriptionExpanded ? "Show less" : "Read more"}
                  </Text>
                </Pressable>
              </View>
            ) : null}
  
            {/* Privacy-Protected Contact Exchange Box */}
            <View className="rounded-2xl border border-navy-200 bg-[#f0f4fd] p-4 gap-1.5">
              <View className="flex-row items-center gap-2">
                <ShieldCheck size={16} color={COLOR_TOKENS.text} />
                <Text className="text-xs font-bold text-navy-900">
                  Privacy-Protected Contact Exchange
                </Text>
              </View>
              {listing.contact_masked?.phone || listing.contact_masked?.email ? (
                <Text className="text-xs text-text-secondary leading-relaxed">
                  Hiring contact info:{" "}
                  <Text className="font-bold text-navy-900">
                    {[listing.contact_masked?.phone, listing.contact_masked?.email].filter(Boolean).join(" | ")}
                  </Text>
                </Text>
              ) : null}
              <Text className="text-xs text-text-muted leading-relaxed">
                Neither your direct phone nor email is published publicly. Verified posters unlock candidate details only for legitimate recruitment interviews.
              </Text>
            </View>
  
            {/* Report Job Trigger */}
            <Pressable
              accessibilityRole="button"
              onPress={() => setReportOpen(true)}
              className="flex-row items-center gap-1.5 pt-1"
            >
              <Flag size={13} color={COLOR_TOKENS.textMuted} />
              <Text className="text-xs font-medium text-text-muted">
                Report suspicious or abusive job listing
              </Text>
            </Pressable>
          </View>
  
          {/* 2. Apply for this Position Card */}
          <View className="rounded-3xl border border-line bg-surface p-5 shadow-xs gap-3.5">
            <Text className="text-base font-bold text-navy-900">
              Apply for this Position
            </Text>
  
            {existingApplication ? (
              <AlreadyAppliedCard
                posterName={posterName}
                status={existingApplication.status}
              />
            ) : profileQuery.data ? (
              <QuickApplyCard
                listingId={listing.id}
                posterName={posterName}
                profile={profileQuery.data}
              />
            ) : (
              <Pressable
                accessibilityRole="button"
                onPress={() => setApplyOpen(true)}
                className="items-center justify-center rounded-xl bg-action py-3.5 active:bg-action-active"
              >
                <Text className="text-xs font-bold text-action-text">
                  Apply for this Position
                </Text>
              </Pressable>
            )}
          </View>
        </ScrollView>
      </View>

      {/* Application Sheet Modal */}
      <ApplySheet
        listing={listing}
        initialProfile={profileQuery.data}
        open={applyOpen}
        onOpenChange={setApplyOpen}
        alreadyApplied={Boolean(existingApplication)}
      />

      {/* Report Listing Dialog */}
      <ReportDialog
        isOpen={reportOpen}
        onClose={() => setReportOpen(false)}
        reason={reportReason}
        onReasonChange={setReportReason}
        detail={reportDetail}
        onDetailChange={setReportDetail}
        onSubmit={() => reportMutation.mutate()}
        isPending={reportMutation.isPending}
        error={reportError}
      />
    </View>
  );
}
