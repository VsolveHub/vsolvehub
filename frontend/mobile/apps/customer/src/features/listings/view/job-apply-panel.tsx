// Ported from frontend/apps/customer/features/listings/view/job-apply-drawer.tsx
import { useQuery } from "@tanstack/react-query";
import { useAuthStore } from "@vsolve/mobile-core";
import {
  isLiveApplication,
  jobEmploymentType,
  jobExperience,
  jobLocation,
  jobPayLine,
  jobShift,
} from "@vsolve/query/native";
import { COLOR_TOKENS, Text, cn } from "@vsolve/mobile-ui";
import { useRouter, type Href } from "expo-router";
import { CheckCircle2, Heart, ShieldCheck, X } from "lucide-react-native";
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { fetchListing, fetchMyApplications, type Listing } from "../queries";
import { fetchMyJobProfile, fetchMyMatch } from "../seeker-queries";
import { AlreadyAppliedCard } from "./already-applied-card";
import {
  VerifiedBadge,
  employerDetailLine,
  employerName,
  listingEmployer,
} from "./employer-identity";
import { EmployerTile } from "./job-card";
import { QuickApplyCard } from "./quick-apply-card";

export interface JobApplyPanelProps {
  listing: Listing | null;
  isSaved: boolean;
  onToggleSaved: (listingId: string) => void;
  onClose: () => void;
}

function SectionTitle({ children }: { children: string }) {
  return (
    <Text className="mb-1.5 text-xs font-extrabold uppercase tracking-wider text-text">
      {children}
    </Text>
  );
}

export function JobApplyPanel({ listing, isSaved, onToggleSaved, onClose }: JobApplyPanelProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const signedIn = useAuthStore((state) => state.status) === "signedIn";
  const open = listing !== null;
  const slug = listing?.slug || listing?.id || "";

  const detailQuery = useQuery({
    queryKey: ["listing-detail", slug],
    queryFn: () => fetchListing(slug),
    enabled: open,
    staleTime: 60_000,
  });
  const profileQuery = useQuery({
    queryKey: ["my-job-profile"],
    queryFn: fetchMyJobProfile,
    enabled: open && signedIn,
  });
  const applicationsQuery = useQuery({
    queryKey: ["my-listing-applications"],
    queryFn: fetchMyApplications,
    enabled: open && signedIn,
  });
  const matchQuery = useQuery({
    queryKey: ["my-job-match", listing?.id],
    queryFn: () => fetchMyMatch(listing!.id),
    enabled: Boolean(open && signedIn && profileQuery.data),
  });

  if (!listing) return null;

  const employer = listingEmployer(listing);
  const name = employerName(employer);
  const employerDetail = employerDetailLine(employer);
  const description =
    detailQuery.data?.description || String(listing.structured_fields?.description ?? "");
  const skills = [...(listing.required_skills ?? []), ...(listing.preferred_skills ?? [])].filter(
    (skill) => typeof skill === "string" && skill.trim(),
  );
  const application = (applicationsQuery.data ?? []).find(
    (row) => (row.listing || row.listing_id) === listing.id && isLiveApplication(row),
  );
  const facts = [
    { label: "Pay", value: jobPayLine(listing) ?? "Pay on request" },
    { label: "Location", value: jobLocation(listing) },
    {
      label: "Type & Shift",
      value: [jobEmploymentType(listing), jobShift(listing)].filter(Boolean).join(" · "),
    },
    { label: "Experience", value: jobExperience(listing) },
  ].filter((fact) => Boolean(fact.value));

  const leaveTo = (href: Href) => {
    onClose();
    router.push(href);
  };

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        className="flex-1 bg-surface"
        style={{ paddingTop: insets.top }}
      >
        <View className="flex-row items-center justify-between border-b border-line px-5 py-2">
          <Text className="shrink text-xs font-extrabold uppercase tracking-wider text-action-strong">
            Job details & application
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close drawer"
            onPress={onClose}
            className="size-11 items-center justify-center rounded-xl active:bg-canvas"
          >
            <X size={20} color={COLOR_TOKENS.textSecondary} />
          </Pressable>
        </View>

        <ScrollView
          className="flex-1"
          contentContainerClassName="gap-5 p-5"
          keyboardShouldPersistTaps="handled"
        >
          <View className="flex-row items-start gap-3.5">
            <EmployerTile employer={employer} listing={listing} />
            <View className="min-w-0 flex-1 gap-1">
              <Text accessibilityRole="header" className="text-xl font-extrabold text-text">
                {listing.title}
              </Text>
              <Text className="text-sm font-semibold text-text">{name}</Text>
              <VerifiedBadge employer={employer} />
              {employerDetail ? (
                <Text className="text-xs text-text-muted">{employerDetail}</Text>
              ) : null}
            </View>
          </View>

          <View className="flex-row flex-wrap justify-between gap-y-2.5">
            {facts.map((fact) => (
              <View key={fact.label} className="w-[48.5%] rounded-xl border border-line bg-canvas p-2.5">
                <Text className="text-xs font-extrabold uppercase text-text-muted">{fact.label}</Text>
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

          {matchQuery.data ? (
            <View className="flex-row items-center justify-between rounded-xl border border-success-line bg-success-surface p-3">
              <View className="flex-row items-center gap-1.5">
                <CheckCircle2 size={16} color={COLOR_TOKENS.successText} />
                <Text className="text-xs font-bold text-success-text">
                  {matchQuery.data.score}% profile match
                </Text>
              </View>
              <Text className="text-xs font-bold uppercase text-success-text">
                {matchQuery.data.level}
              </Text>
            </View>
          ) : null}

          {description ? (
            <View>
              <SectionTitle>About the role</SectionTitle>
              <Text className="text-sm leading-relaxed text-text-secondary">{description}</Text>
            </View>
          ) : null}

          {skills.length > 0 ? (
            <View>
              <SectionTitle>Key Skills & Requirements</SectionTitle>
              <View className="flex-row flex-wrap gap-1.5">
                {skills.map((skill) => (
                  <View key={skill} className="rounded-lg border border-line bg-surface-sunken px-2.5 py-1">
                    <Text className="text-xs font-semibold text-text">{skill}</Text>
                  </View>
                ))}
              </View>
            </View>
          ) : null}

          <View className="flex-row items-start gap-2.5 rounded-xl border border-success-line bg-success-surface p-3">
            <ShieldCheck size={16} color={COLOR_TOKENS.successText} />
            <Text className="flex-1 text-xs leading-relaxed text-success-text">
              <Text className="text-xs font-bold text-success-text">Free to apply. </Text>
              {employer.is_verified ? "This employer is phone & ID verified. " : ""}
              VSolveHub never charges candidates any registration or placement fees.
            </Text>
          </View>

          <View className="border-t border-line pt-3">
            {application ? (
              <AlreadyAppliedCard posterName={name} status={application.status} />
            ) : signedIn && profileQuery.data ? (
              <QuickApplyCard
                listingId={listing.id}
                posterName={name}
                profile={profileQuery.data}
                jobSkills={skills}
              />
            ) : (
              <View className="items-center gap-3 rounded-xl border border-line bg-canvas p-4">
                <Text className="text-center text-sm font-extrabold text-text">
                  {signedIn
                    ? "Set up your quick profile to apply in one click."
                    : "Sign in to apply in 1 tap"}
                </Text>
                {signedIn ? null : (
                  <Text className="text-center text-xs text-text-muted">
                    Your profile and contact info are shared directly with {name}.
                  </Text>
                )}
                <Pressable
                  accessibilityRole="button"
                  onPress={() =>
                    leaveTo((signedIn ? "/listings/profile" : "/login?next=%2Flistings") as Href)
                  }
                  className="min-h-11 items-center justify-center rounded-xl bg-action px-4 active:bg-action-active"
                >
                  <Text className="text-sm font-bold text-action-text">
                    {signedIn ? "Create Job Profile →" : "Sign in with mobile"}
                  </Text>
                </Pressable>
              </View>
            )}
          </View>
        </ScrollView>

        <View
          className="flex-row items-center justify-between gap-3 border-t border-line px-5 pt-3"
          style={{ paddingBottom: Math.max(insets.bottom, 12) }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isSaved ? "Remove from saved" : "Save this job"}
            onPress={() => onToggleSaved(listing.id)}
            className={cn(
              "size-11 items-center justify-center rounded-xl border",
              isSaved ? "border-danger-line bg-danger-surface" : "border-line bg-surface",
            )}
          >
            <Heart
              size={16}
              color={isSaved ? COLOR_TOKENS.danger : COLOR_TOKENS.textSecondary}
              fill={isSaved ? COLOR_TOKENS.danger : "transparent"}
            />
          </Pressable>
          <View className="flex-row gap-2">
            <Pressable
              accessibilityRole="button"
              onPress={() => leaveTo(`/listings/${slug}` as Href)}
              className="min-h-11 justify-center rounded-xl border border-line bg-surface px-4 active:bg-canvas"
            >
              <Text className="text-xs font-bold text-text">Full Page Details</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={onClose}
              className="min-h-11 justify-center rounded-xl bg-navy-900 px-4 active:opacity-80"
            >
              <Text className="text-xs font-bold text-white">Close</Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
