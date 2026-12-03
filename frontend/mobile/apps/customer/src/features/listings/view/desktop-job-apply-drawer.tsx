// Ported from frontend/apps/customer/features/listings/view/job-apply-drawer.tsx
import { isApiRequestError } from "@vsolve/api-client";
import { useAuthStore } from "@vsolve/mobile-core";
import {
  Button,
  COLOR_TOKENS,
  MAX_FONT_SCALE,
  Text,
  cn,
} from "@vsolve/mobile-ui";
import {
  jobEmploymentType,
  jobExperience,
  jobLocation,
  jobPayLine,
  jobShift,
} from "@vsolve/query/native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  FileText,
  Heart,
  ShieldCheck,
  X,
} from "lucide-react-native";
import { useEffect, useState } from "react";
import { Modal, Platform, Pressable, ScrollView, TextInput, View } from "react-native";

import { resolveImageUrl } from "@/features/catalog/category-artwork";
import { CustomerLoginSheet } from "@/features/session/customer-login-sheet";
import { fetchListing, type Listing } from "../queries";
import {
  fetchMyJobProfile,
  fetchMyMatch,
  newSkillsFrom,
  quickApply,
  type JobProfile,
} from "../seeker-queries";
import { AlreadyAppliedCard } from "./already-applied-card";
import { resolveCategoryTone } from "./desktop-career-tones";
import {
  VerifiedBadge,
  employerDetailLine,
  employerName,
  listingEmployer,
} from "./employer-identity";

const PRESET_NOTES = [
  "I am interested in this job and can join soon.",
  "I have relevant experience for this role.",
  "I live nearby and can start immediately.",
];

export interface DesktopJobApplyDrawerProps {
  listing: Listing | null;
  isSaved: boolean;
  isApplied: boolean;
  appliedStatus?: string;
  onToggleSaved: (listingId: string) => void;
  onClose: () => void;
}

function DrawerQuickApply({
  listingId,
  posterName,
  profile,
  jobSkills,
}: {
  listingId: string;
  posterName: string;
  profile: JobProfile;
  jobSkills: string[];
}) {
  const router = useRouter();
  const qc = useQueryClient();
  const [note, setNote] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isDuplicate, setIsDuplicate] = useState(false);

  const profileSkills = (profile.skills as string[] | undefined) ?? [];
  const offered = newSkillsFrom([], jobSkills);
  const alreadyHave = new Set(profileSkills.map((s) => s.trim().toLowerCase()));
  const [ticked, setTicked] = useState<string[]>(() =>
    offered.filter((s) => alreadyHave.has(s.trim().toLowerCase())),
  );
  const adding = newSkillsFrom(profileSkills, ticked);

  const applyMutation = useMutation({
    mutationFn: () => quickApply(listingId, note.trim(), ticked),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["my-listing-applications"] });
      void qc.invalidateQueries({ queryKey: ["my-job-profile"] });
      setErrorMsg(null);
    },
    onError: (err: unknown) => {
      const e = err as { status?: number; code?: string; message?: string } | null;
      const duplicate =
        (isApiRequestError(err) && (err.code === "application_duplicate" || err.status === 409)) ||
        e?.status === 409 ||
        e?.code === "application_duplicate" ||
        (typeof e?.message === "string" &&
          (e.message.toLowerCase().includes("already applied") ||
            e.message.toLowerCase().includes("duplicate")));
      void qc.invalidateQueries({ queryKey: ["my-listing-applications"] });
      void qc.invalidateQueries({ queryKey: ["listing"] });
      if (duplicate) setIsDuplicate(true);
      setErrorMsg(e?.message || "Failed to submit application.");
    },
  });

  if (applyMutation.isSuccess) {
    return (
      <View className="items-center rounded-card border border-line bg-surface p-6">
        <CheckCircle2 size={32} color={COLOR_TOKENS.successText} />
        <Text className="mt-2 text-base font-bold text-success-text">Application sent</Text>
        <Text className="mt-1 text-center text-sm text-text-secondary">
          {posterName || "The employer"} has your profile. You&apos;ll be notified when they shortlist you.
        </Text>
        {adding.length > 0 ? (
          <Text className="mt-2 text-sm font-semibold text-text">
            Added {adding.length} new skill{adding.length === 1 ? "" : "s"} to your profile.
          </Text>
        ) : null}
        <Pressable
          accessibilityRole="link"
          onPress={() => router.push("/listings/my-applications" as never)}
          className="mt-4 cursor-pointer"
        >
          <Text className="text-sm font-bold text-text-link">Track it in My Applications →</Text>
        </Pressable>
      </View>
    );
  }

  if (isDuplicate) {
    return (
      <View className="items-center rounded-card border border-warning-line bg-warning-surface p-5">
        <AlertCircle size={32} color={COLOR_TOKENS.action} />
        <Text className="mt-2 text-base font-extrabold text-warning-text">Already Applied</Text>
        <Text className="mt-1 text-center text-xs text-warning-text">
          You have already submitted an application for this role. Track your progress under My Applications.
        </Text>
        <Button
          variant="primary"
          size="md"
          onPress={() => router.push("/listings/my-applications" as never)}
          className="mt-4 w-full"
        >
          Track in My Applications →
        </Button>
      </View>
    );
  }

  const roleText = (profile.roles || []).join(", ");
  const locationText = [profile.area, profile.city].filter(Boolean).join(", ");

  return (
    <View className="gap-4 rounded-card border border-line bg-surface p-5">
      <View>
        <Text className="text-lg font-bold text-text">Apply with your V Solve Hub profile</Text>
        <Text className="text-xs text-text-secondary">No forms to fill again.</Text>
      </View>

      <View className="gap-0.5 rounded-control border border-line bg-surface-sunken p-3">
        <Text className="text-sm font-semibold text-text">{profile.full_name || profile.name}</Text>
        {[roleText, locationText].filter(Boolean).length > 0 ? (
          <Text className="text-sm text-text-secondary">
            {[roleText, locationText].filter(Boolean).join(" · ")}
          </Text>
        ) : null}
        {profile.has_resume && profile.resume_name ? (
          <View className="mt-1 flex-row items-center gap-1">
            <FileText size={14} color={COLOR_TOKENS.textSecondary} />
            <Text className="text-xs text-text-secondary">{profile.resume_name}</Text>
          </View>
        ) : null}
        <Pressable
          accessibilityRole="link"
          onPress={() => router.push("/listings/profile" as never)}
          className="mt-1 self-start cursor-pointer"
        >
          <Text className="text-xs font-bold text-text-link">Edit profile</Text>
        </Pressable>
      </View>

      {offered.length > 0 ? (
        <View className="gap-2">
          <Text className="text-xs font-semibold text-text">Which of these skills do you have?</Text>
          <Text className="text-xs text-text-secondary">
            Ticked skills are added to your profile, so you also match jobs like this one.
          </Text>
          <View className="flex-row flex-wrap gap-1.5">
            {offered.map((skill) => {
              const on = ticked.includes(skill);
              return (
                <Pressable
                  key={skill}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  onPress={() =>
                    setTicked((cur) => (on ? cur.filter((s) => s !== skill) : [...cur, skill]))
                  }
                  className={cn(
                    "min-h-9 flex-row items-center gap-1.5 rounded-full border px-3 cursor-pointer",
                    on
                      ? "border-navy-900 bg-navy-50"
                      : "border-line bg-surface",
                  )}
                >
                  <View
                    className={cn(
                      "size-3.5 items-center justify-center rounded border",
                      on ? "border-navy-900 bg-navy-900" : "border-line-strong bg-surface",
                    )}
                  >
                    {on ? <Check size={10} color={COLOR_TOKENS.white} strokeWidth={3} /> : null}
                  </View>
                  <Text
                    className={cn(
                      "text-xs font-semibold",
                      on ? "text-navy-900" : "text-text-secondary",
                    )}
                  >
                    {skill}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}

      <View className="gap-2">
        <Text className="text-xs font-semibold text-text">Message (optional)</Text>
        <View className="flex-row flex-wrap gap-1.5">
          {PRESET_NOTES.map((preset) => (
            <Pressable
              key={preset}
              accessibilityRole="button"
              onPress={() => setNote(preset)}
              className={cn(
                "rounded-full border px-3 py-1.5 cursor-pointer",
                note === preset ? "border-action bg-action-surface" : "border-line bg-surface",
              )}
            >
              <Text className="text-xs text-text-secondary">{preset}</Text>
            </Pressable>
          ))}
        </View>
        <TextInput
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          multiline
          numberOfLines={2}
          maxLength={2000}
          value={note}
          onChangeText={setNote}
          placeholder="Or write your own"
          placeholderTextColor={COLOR_TOKENS.textMuted}
          className="min-h-16 rounded-control border border-line bg-canvas p-2.5 text-sm text-text"
        />
      </View>

      {errorMsg ? <Text className="text-sm font-semibold text-danger-text">{errorMsg}</Text> : null}

      <Button
        variant="primary"
        size="md"
        loading={applyMutation.isPending}
        loadingLabel="Sending…"
        onPress={() => applyMutation.mutate()}
        className="w-full"
      >
        Apply now
      </Button>

      <Text className="text-center text-xs text-text-secondary">
        Your name, phone and profile are shared with this employer.
      </Text>
    </View>
  );
}

/** Right-side slide-over job details & application drawer for desktop Careers browse. */
export function DesktopJobApplyDrawer({
  listing,
  isSaved,
  isApplied,
  appliedStatus,
  onToggleSaved,
  onClose,
}: DesktopJobApplyDrawerProps) {
  const router = useRouter();
  const signedIn = useAuthStore((state) => state.status) === "signedIn";
  const [loginOpen, setLoginOpen] = useState(false);

  const isOpen = Boolean(listing);
  const slug = listing?.slug || listing?.id || "";

  const detailQuery = useQuery({
    queryKey: ["listing-detail", slug],
    queryFn: () => fetchListing(slug),
    enabled: Boolean(isOpen && slug),
    staleTime: 60_000,
  });

  const profileQuery = useQuery({
    queryKey: ["my-job-profile"],
    queryFn: fetchMyJobProfile,
    enabled: Boolean(isOpen && signedIn),
  });

  const matchQuery = useQuery({
    queryKey: ["my-job-match", listing?.id],
    queryFn: () => fetchMyMatch(listing!.id),
    enabled: Boolean(isOpen && signedIn && listing?.id && profileQuery.data),
  });

  useEffect(() => {
    if (!isOpen || Platform.OS !== "web" || typeof document === "undefined") return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!listing) return null;

  const fields =
    listing.structured_fields && typeof listing.structured_fields === "object"
      ? (listing.structured_fields as Record<string, unknown>)
      : {};
  const employer = listingEmployer(listing);
  const name = employerName(employer);
  const employerDetail = employerDetailLine(employer);
  const toneConfig = resolveCategoryTone(
    listing.job_category || (fields.category as string | undefined),
    listing.title,
  );
  const logoUri = employer.logo_url ? resolveImageUrl(employer.logo_url) || employer.logo_url : null;

  const payText = jobPayLine(listing) ?? "Pay on request";
  const locationText = jobLocation(listing);
  const experienceText = jobExperience(listing);
  const typeText = [jobEmploymentType(listing), jobShift(listing)].filter(Boolean).join(" · ");

  const skillsList = [
    ...(Array.isArray(listing.required_skills) ? listing.required_skills : []),
    ...(Array.isArray(listing.preferred_skills) ? listing.preferred_skills : []),
  ].filter((s): s is string => typeof s === "string" && Boolean(s.trim()));

  const description = detailQuery.data?.description || String(fields.description || "");
  const facts = [
    { label: "Pay", value: payText },
    { label: "Location", value: locationText },
    { label: "Type & Shift", value: typeText },
    { label: "Experience", value: experienceText },
  ].filter((fact) => Boolean(fact.value));

  return (
    <>
      <Modal visible={isOpen} transparent animationType="fade" onRequestClose={onClose}>
        <View className="flex-1 flex-row justify-end">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close drawer backdrop"
            onPress={onClose}
            className="flex-1 bg-navy-900/50"
          />

          <View
            style={{ width: 540, maxWidth: "100%" }}
            className="h-full bg-surface shadow-2xl border-l border-line"
          >
            {/* Header */}
            <View className="flex-row items-center justify-between border-b border-line bg-surface px-5 py-4">
              <Text className="text-xs font-extrabold uppercase tracking-wider text-action-strong">
                Job details &amp; application
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close drawer"
                onPress={onClose}
                className="size-9 items-center justify-center rounded-xl hover:bg-canvas cursor-pointer"
              >
                <X size={20} color={COLOR_TOKENS.textSecondary} />
              </Pressable>
            </View>

            {/* Body */}
            <ScrollView className="flex-1" contentContainerClassName="gap-5 p-5">
              {/* Identity */}
              <View className="flex-row items-start gap-3.5">
                <View
                  className={cn(
                    "size-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl border",
                    toneConfig.badgeClass,
                  )}
                >
                  {logoUri ? (
                    <Image
                      source={{ uri: logoUri }}
                      contentFit="cover"
                      style={{ width: "100%", height: "100%" }}
                    />
                  ) : (
                    <Text className={cn("text-base font-extrabold", toneConfig.letterClass)}>
                      {name.charAt(0).toUpperCase()}
                    </Text>
                  )}
                </View>

                <View className="min-w-0 flex-1">
                  <Text className="text-xl font-extrabold leading-tight tracking-tight text-text">
                    {listing.title}
                  </Text>
                  <View className="mt-1 flex-row flex-wrap items-center gap-2">
                    <Text className="text-sm font-semibold text-text">{name}</Text>
                    {employer.is_verified ? (
                      <>
                        <Text className="text-sm font-bold text-text-muted">·</Text>
                        <VerifiedBadge
                          employer={employer}
                          color={COLOR_TOKENS.successText}
                          textClassName="text-xs font-bold text-success-text"
                        />
                      </>
                    ) : null}
                  </View>
                  {employerDetail ? (
                    <Text className="mt-0.5 text-xs text-text-muted">{employerDetail}</Text>
                  ) : null}
                </View>
              </View>

              {/* Key facts */}
              <View className="flex-row flex-wrap justify-between gap-y-2.5">
                {facts.map((fact) => (
                  <View
                    key={fact.label}
                    style={{ width: "48.5%" }}
                    className="rounded-xl border border-line bg-canvas p-2.5"
                  >
                    <Text className="text-xs font-extrabold uppercase tracking-wider text-text-muted">
                      {fact.label}
                    </Text>
                    <Text
                      className={cn(
                        "mt-0.5 text-sm font-bold",
                        fact.label === "Pay" ? "text-success-text" : "text-text",
                      )}
                    >
                      {fact.value}
                    </Text>
                  </View>
                ))}
              </View>

              {/* Match score */}
              {matchQuery.data ? (
                <View className="flex-row items-center justify-between rounded-xl border border-success-line bg-success-surface p-3">
                  <View className="flex-row items-center gap-1.5">
                    <CheckCircle2 size={16} color={COLOR_TOKENS.successText} />
                    <Text className="text-xs font-bold text-success-text">
                      {matchQuery.data.score}% profile match
                    </Text>
                  </View>
                  <View className="rounded-full border border-success-line bg-surface px-2 py-0.5">
                    <Text className="text-xs font-bold uppercase tracking-wider text-success-text">
                      {matchQuery.data.level}
                    </Text>
                  </View>
                </View>
              ) : null}

              {/* About the role */}
              {description ? (
                <View>
                  <Text className="mb-1.5 text-xs font-extrabold uppercase tracking-wider text-text">
                    About the role
                  </Text>
                  <Text className="text-sm leading-relaxed text-text-secondary">{description}</Text>
                </View>
              ) : null}

              {/* Skills */}
              {skillsList.length > 0 ? (
                <View>
                  <Text className="mb-2 text-xs font-extrabold uppercase tracking-wider text-text">
                    Key Skills &amp; Requirements
                  </Text>
                  <View className="flex-row flex-wrap gap-1.5">
                    {skillsList.map((skill) => (
                      <View
                        key={skill}
                        className="rounded-lg border border-line bg-surface-sunken px-2.5 py-1"
                      >
                        <Text className="text-xs font-semibold text-text">{skill}</Text>
                      </View>
                    ))}
                  </View>
                </View>
              ) : null}

              {/* Verification & trust callout */}
              <View className="flex-row items-start gap-2.5 rounded-xl border border-success-line bg-success-surface p-3">
                <ShieldCheck size={16} color={COLOR_TOKENS.successText} />
                <Text className="flex-1 text-xs leading-relaxed text-success-text">
                  <Text className="text-xs font-bold text-success-text">Free to apply. </Text>
                  {employer.is_verified ? "This employer is phone & ID verified. " : ""}
                  VSolveHub never charges candidates any registration or placement fees.
                </Text>
              </View>

              {/* Application engine */}
              <View className="border-t border-line pt-3">
                {isApplied ? (
                  <AlreadyAppliedCard posterName={name} status={appliedStatus ?? "SUBMITTED"} />
                ) : profileQuery.data ? (
                  <DrawerQuickApply
                    listingId={listing.id}
                    posterName={name}
                    profile={profileQuery.data}
                    jobSkills={skillsList}
                  />
                ) : !signedIn ? (
                  <View className="items-center gap-3 rounded-xl border border-line bg-canvas p-4">
                    <Text className="text-center text-sm font-extrabold text-text">
                      Sign in to apply in 1 tap
                    </Text>
                    <Text className="text-center text-xs text-text-muted">
                      Your profile and contact info are shared directly with {name}.
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => setLoginOpen(true)}
                      className="min-h-11 items-center justify-center rounded-xl bg-action px-5 cursor-pointer hover:bg-action-hover active:bg-action-active"
                    >
                      <Text className="text-sm font-extrabold text-action-text">
                        Sign in with mobile
                      </Text>
                    </Pressable>
                  </View>
                ) : (
                  <View className="items-center gap-3 rounded-xl border border-line bg-canvas p-4">
                    <Text className="text-center text-sm font-semibold text-text">
                      Set up your quick profile to apply in one click.
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        onClose();
                        router.push("/listings/profile" as never);
                      }}
                      className="min-h-11 items-center justify-center rounded-xl bg-action px-4 cursor-pointer hover:bg-action-hover active:bg-action-active"
                    >
                      <Text className="text-sm font-bold text-action-text">
                        Create Job Profile →
                      </Text>
                    </Pressable>
                  </View>
                )}
              </View>
            </ScrollView>

            {/* Footer */}
            <View className="flex-row items-center justify-between gap-3 border-t border-line bg-surface px-5 py-3.5">
              <Pressable
                accessibilityRole="button"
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
                  color={isSaved ? COLOR_TOKENS.danger : COLOR_TOKENS.textSecondary}
                  fill={isSaved ? COLOR_TOKENS.danger : "transparent"}
                />
              </Pressable>

              <View className="flex-row items-center gap-2">
                <Pressable
                  accessibilityRole="link"
                  onPress={() => {
                    onClose();
                    router.push(`/listings/${slug}` as never);
                  }}
                  className="h-10 items-center justify-center rounded-xl border border-line bg-surface px-4 hover:bg-canvas cursor-pointer"
                >
                  <Text className="text-xs font-bold text-text">Full Page Details</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={onClose}
                  className="h-10 items-center justify-center rounded-xl bg-navy-900 px-4 cursor-pointer"
                >
                  <Text className="text-xs font-bold text-white">Close</Text>
                </Pressable>
              </View>
            </View>
          </View>
        </View>
      </Modal>

      <CustomerLoginSheet open={loginOpen} onOpenChange={setLoginOpen} />
    </>
  );
}
