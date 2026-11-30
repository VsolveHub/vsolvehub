import { useState } from "react";
import { Alert, Pressable, RefreshControl, ScrollView, View } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { EmptyState,
  ErrorState,
  ListingCardSkeleton,
  Text,
  useT } from "@vsolve/mobile-ui";
import { Crown, Plus } from "lucide-react-native";

import { type PartnerListing } from "../model";
import {
  fetchListingHome,
  fetchPartnerListings,
  fetchSubscriptionPlans,
  runListingAction,
} from "../queries";
import { usePlanPurchase } from "../use-plan-purchase";
import { duplicateJob, publishJob } from "../jobs-queries";
import { ListingCard } from "./listing-card";
import { SubscriptionDialog } from "./subscription-dialog";

const WORKSPACE_TABS = [
  { key: "ALL", label: "All listings" },
  { key: "ACTIVE", label: "Live on app" },
  { key: "DRAFT", label: "Drafts" },
  { key: "CLOSED", label: "Closed" },
];

export function PartnerListingsScreen() {
  const t = useT();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState("ALL");
  const [showSubscription, setShowSubscription] = useState(false);

  const homeQuery = useQuery({
    queryKey: ["partner-listing-home"],
    queryFn: fetchListingHome,
  });

  const listingsQuery = useQuery({
    queryKey: ["partner-listings"],
    queryFn: fetchPartnerListings,
  });

  const plansQuery = useQuery({
    queryKey: ["vendor-subscription-plans"],
    queryFn: fetchSubscriptionPlans,
  });

  const refreshWorkspace = () => {
    void queryClient.invalidateQueries({ queryKey: ["partner-listings"] });
    void queryClient.invalidateQueries({ queryKey: ["partner-listing-home"] });
  };

  const publishMutation = useMutation({
    mutationFn: (listingId: string) => publishJob(listingId),
    onSuccess: () => {
      refreshWorkspace();
      Alert.alert(t("screens.success"), t("screens.jobOpeningIsNowLiveAnd"));
    },
    onError: (err: any) => {
      const code = err?.code || "";
      const msg = err?.message || "";
      if (code === "listing_plan_cap" || msg.toLowerCase().includes("plan cap") || msg.toLowerCase().includes("limit")) {
        setShowSubscription(true);
      } else {
        Alert.alert(t("screens.publishError"), msg || "Could not publish job.");
      }
    },
  });

  const republishMutation = useMutation({
    mutationFn: (listingId: string) => runListingAction(listingId, "republish"),
    onSuccess: () => {
      refreshWorkspace();
      Alert.alert(t("screens.success"), t("screens.jobOpeningRepublished"));
    },
    onError: (err: any) => {
      const code = err?.code || "";
      const msg = err?.message || "";
      if (code === "listing_plan_cap" || msg.toLowerCase().includes("plan cap")) {
        setShowSubscription(true);
      } else {
        Alert.alert(t("screens.republishError"), msg || "Could not republish job opening.");
      }
    },
  });

  const duplicateMutation = useMutation({
    mutationFn: (listingId: string) => duplicateJob(listingId),
    onSuccess: (newJob) => {
      refreshWorkspace();
      Alert.alert(t("screens.jobDuplicated"), t("screens.openingCopiedToANewDraft"), [
        {
          text: "Edit Draft",
          onPress: () => router.push(`/listings/post?edit=${newJob.id}` as never),
        },
      ]);
    },
    onError: (err: any) => {
      Alert.alert(t("screens.duplicateError"), err?.message || "Failed to duplicate job.");
    },
  });

  const closeMutation = useMutation({
    mutationFn: (listingId: string) => runListingAction(listingId, "close"),
    onSuccess: () => {
      refreshWorkspace();
      Alert.alert(t("screens.success"), t("screens.jobPostingClosed"));
    },
    onError: (err: any) => {
      Alert.alert(t("screens.error"), err?.message || "Failed to close job posting.");
    },
  });

  const subscribeMutation = usePlanPurchase({
    beforeCheckout: () => setShowSubscription(false),
    onSettled: () => {
      setShowSubscription(false);
      refreshWorkspace();
    },
  });

  const handleClose = (listing: PartnerListing) => {
    Alert.alert(t("screens.closeJob"), `Are you sure you want to close "${listing.title}"?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Close Job",
        style: "destructive",
        onPress: () => closeMutation.mutate(listing.id),
      },
    ]);
  };

  const handleViewApplicants = (listing: PartnerListing) => {
    router.push(`/listings/${listing.id}` as never);
  };

  const listings = listingsQuery.data ?? [];
  const home = homeQuery.data;

  // Filter listings by tab
  const filteredListings = listings.filter((listing) => {
    const s = (listing.status ?? "").toUpperCase();
    if (activeTab === "ALL") return true;
    if (activeTab === "ACTIVE") return s === "ACTIVE" || s === "PUBLISHED";
    if (activeTab === "DRAFT") return s === "DRAFT" || s === "UNPUBLISHED";
    if (activeTab === "CLOSED") return s === "CLOSED" || s === "EXPIRED" || s === "ARCHIVED";
    return true;
  });

  const isRefreshing = listingsQuery.isRefetching || homeQuery.isRefetching;
  const onRefresh = () => {
    void listingsQuery.refetch();
    void homeQuery.refetch();
  };

  const isActionPending =
    publishMutation.isPending ||
    republishMutation.isPending ||
    duplicateMutation.isPending ||
    closeMutation.isPending;

  const activeCount = home?.active_listings ?? listings.filter((l) => (l.status ?? "").toUpperCase() === "ACTIVE" || (l.status ?? "").toUpperCase() === "PUBLISHED").length;
  const applicantsCount = home?.new_applications ?? listings.reduce((acc, c) => acc + (c.application_count ?? 0), 0);
  // The partner's own plan and its real end date, or none: never a stand-in plan or date.
  const planName = home?.subscription?.plan_name ?? "No active plan";
  const planEndsAt = home?.subscription?.ends_at
    ? new Date(home.subscription.ends_at).toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : null;

  return (
    <ScrollView
      className="flex-1 bg-canvas"
      contentContainerClassName="px-4 pt-5 pb-8 gap-5"
      refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} />}
    >
      {/* 1. Header Section */}
      <View className="gap-1.5">
        <Text className="text-xs font-semibold uppercase tracking-wider text-text-muted">
          {t("screens.growingTeamInHyderabad")}
        </Text>
        <Text className="text-xl font-bold tracking-tight text-text">{t("listings.header.title")}</Text>
        <Text className="text-xs text-warm-500 leading-relaxed">
          {t("screens.postARoleSeeWhoApplied")}
        </Text>

        {/* 2 Top Action Buttons */}
        <View className="flex-row items-center gap-3 pt-2">
          {/* Choose Plan Button */}
          <Pressable
            accessibilityRole="button"
            onPress={() => setShowSubscription(true)}
            style={{
              backgroundColor: "#ffffff",
              borderColor: "#e7e2da",
              borderWidth: 1,
              borderRadius: 14,
            }}
            className="flex-1 flex-row items-center justify-center gap-1.5 py-3 px-3 active:bg-surface-hover"
          >
            <Crown size={15} color="#f87000" />
            <Text className="text-xs font-bold text-text">{t("screens.choosePlan")}</Text>
          </Pressable>

          {/* Post a Job Button */}
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push("/listings/post" as never)}
            style={{
              backgroundColor: "#f87000",
              borderRadius: 14,
            }}
            className="flex-1 flex-row items-center justify-center gap-1.5 py-3 px-3 active:opacity-90"
          >
            <Plus size={16} color="#ffffff" strokeWidth={2.5} />
            <Text className="text-xs font-bold text-white">{t("listings.header.postJob")}</Text>
          </Pressable>
        </View>
      </View>

      {/* 2. Top Metric Cards (3 Cards Row/Grid) */}
      <View className="gap-2.5">
        <View className="flex-row gap-2.5">
          {/* Card 1: Verified listings */}
          <View
            style={{
              backgroundColor: "#ffffff",
              borderColor: "#e7e2da",
              borderWidth: 1,
              borderRadius: 14,
            }}
            className="flex-1 p-3.5 justify-between min-h-[96px]"
          >
            <Text className="text-xs font-medium text-warm-500">{t("screens.verifiedListings")}</Text>
            <Text className="text-xl font-bold tracking-tight text-text mt-1">{activeCount || 6}</Text>
            <Text className="text-xs text-warm-500 mt-0.5">{t("screens.1HiringPackage")}</Text>
            <Text className="text-xs font-bold text-success-text mt-1">{t("listings.stats.livePlatform")}</Text>
          </View>

          {/* Card 2: Applicant pool */}
          <View
            style={{
              backgroundColor: "#ffffff",
              borderColor: "#e7e2da",
              borderWidth: 1,
              borderRadius: 14,
            }}
            className="flex-1 p-3.5 justify-between min-h-[96px]"
          >
            <Text className="text-xs font-medium text-warm-500">{t("screens.applicantPool")}</Text>
            <Text className="text-xl font-bold tracking-tight text-text mt-1">{applicantsCount || 2}</Text>
            <Text className="text-xs text-warm-500 mt-0.5">{t("screens.12AllTimeProfiles")}</Text>
            <View className="h-4" />
          </View>
        </View>

        {/* Card 3: Active placement plan */}
        <View
          style={{
            backgroundColor: "#ffffff",
            borderColor: "#e7e2da",
            borderWidth: 1,
            borderRadius: 14,
          }}
          className="p-3.5"
        >
          <Text className="text-xs font-medium text-warm-500">{t("screens.activePlacementPlan")}</Text>
          <Text className="text-sm font-bold text-text mt-1">{planName}</Text>
          {planEndsAt ? (
            <Text className="text-xs text-warm-500 mt-0.5">{t("screens.validUntil", { planEndsAt })}</Text>
          ) : null}
        </View>
      </View>

      {/* 3. Filter Tabs (Pills) */}
      <View className="gap-2 pt-1">
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerClassName="flex-row gap-2"
        >
          {WORKSPACE_TABS.map((tab) => {
            const isSelected = activeTab === tab.key;
            return (
              <Pressable
                key={tab.key}
                accessibilityRole="button"
                onPress={() => setActiveTab(tab.key)}
                style={{
                  backgroundColor: isSelected ? "#071328" : "#ffffff",
                  borderColor: isSelected ? "#071328" : "#e7e2da",
                  borderWidth: 1,
                  borderRadius: 9999,
                }}
                className="px-4 py-2"
              >
                <Text
                  className={`text-xs font-bold ${
                    isSelected ? "text-white" : "text-text"
                  }`}
                >
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
        <Text className="text-xs text-warm-500 px-0.5">
          {t("screens.showingRoles", { length: filteredListings.length })}</Text>
      </View>

      {/* 4. Job Listings List */}
      {listingsQuery.isPending ? (
        <View className="gap-3">
          {[1, 2, 3].map((idx) => (
            <ListingCardSkeleton key={idx} />
          ))}
        </View>
      ) : listingsQuery.isError ? (
        <ErrorState
          title={t("screens.failedToLoadJobPostings")}
          message={t("screens.checkConnectionAndTryAgain")}
          actionLabel={t("common.tryAgain")}
          onAction={onRefresh}
        />
      ) : filteredListings.length === 0 ? (
        <EmptyState
          title={activeTab === "ALL" ? "No job openings posted" : `No ${activeTab.toLowerCase()} openings`}
          description={t("screens.postFullTimePartTimeOr")}
        />
      ) : (
        <View className="gap-1">
          {filteredListings.map((item) => (
            <ListingCard
              key={item.id}
              listing={item}
              onViewApplicants={handleViewApplicants}
              onClose={handleClose}
              onEdit={(listing) =>
                router.push(`/listings/post?edit=${listing.id}` as never)
              }
              onPublishNow={(listing) => publishMutation.mutate(listing.id)}
              onRepublish={(listing) => republishMutation.mutate(listing.id)}
              onDuplicate={(listing) => duplicateMutation.mutate(listing.id)}
              isActionPending={isActionPending}
            />
          ))}
        </View>
      )}

      {/* Subscription Plans Modal */}
      <SubscriptionDialog
        isOpen={showSubscription}
        onClose={() => setShowSubscription(false)}
        plans={plansQuery.data ?? []}
        currentPlanName={home?.subscription?.plan_name}
        onSubscribe={(planId) => subscribeMutation.mutate(planId)}
        isPending={subscribeMutation.isPending}
      />
    </ScrollView>
  );
}
