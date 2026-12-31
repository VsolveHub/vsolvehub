// Ported from frontend/apps/customer/features/activity/view/activity-screen.tsx
import { describeError, listAmount, returnedRows, usePagedList, useServerCountdown } from "@vsolve/query/native";
import {
  Badge,
  Button,
  COLOR_TOKENS,
  EmptyState,
  ErrorState,
  Input,
  Skeleton,
  Text,
  buttonStyles,
} from "@vsolve/mobile-ui";
import { type Href, Link, useLocalSearchParams, useRouter } from "expo-router";
import { Search, X } from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";

import { filterBookingsBySearch } from "@/features/activity/model/booking-search";
import { useVoiceInput, voicePlaceholder, VoiceMessage, VoiceMicButton } from "@/features/voice";
import { groupListLine } from "@/features/activity/model/group-list-line";
import {
  BOOKING_STATUS_COPY,
  BOOKING_STATUS_TABS,
  BOOKING_TYPES,
  BOOKING_TYPE_LABELS,
  bookingStatusHref,
  countByStatus,
  engagementSection,
  groupSection,
  rentalSection,
  requestSection,
  stayEnquirySection,
  stayReservationSection,
  stayVisitSection,
  toBookingStatusTab,
  toBookingType,
  type BookingStatusTab,
  type BookingType,
} from "@/features/activity/model/booking-status";
import { GroupStatusBadge } from "@/features/bookings/view/group-status";
import { useBookingGroups, type BookingGroup } from "@/features/bookings/queries";
import { toEngagementLists, type EngagementRowView } from "@/features/engagement/adapters";
import { EngagementStatusBadge, nounsFor, stageKindCopy } from "@/features/engagement/view/engagement-status";
import { useEngagements, type Engagement } from "@/features/engagement/queries";
import { Money } from "@/features/payment/view/money";
import { toRequestRows, type RequestRowView } from "@/features/requirement/adapters";
import { requestState, showsQuoteDeadline, type RequestState } from "@/features/requirement/model/request-state";
import { useMyRequests, type RequirementSummary } from "@/features/requirement/queries";
import { RequestStateBadge } from "@/features/requirement/view/request-state";
import type { RentalBooking } from "@/features/rentals/model";
import { fetchMyRentalsPage } from "@/features/rentals/queries";
import { RentalBookingCard } from "@/features/rentals/view";
import { VehicleBookingCard } from "@/features/self-drive/vehicle-booking-card";
import {
  fetchMyStayEnquiriesPage,
  fetchMyStayReservationsPage,
  fetchMyStayVisitsPage,
  type StayEnquiry,
  type StayReservation,
  type StayVisit,
} from "@/features/stays/queries";
import { StayEnquiryCard, StayReservationCard, StayVisitCard } from "@/features/stays/view";
import { requestHref } from "@/lib/routes";
import { CatalogServiceThumb } from "@/features/catalog/view/catalog-service-thumb";
import { serviceSlugFromLineCode, type CatalogServiceHint } from "@/features/catalog/service-cover";

export function requestBelongsInBookings(requirement: RequirementSummary): boolean {
  return requirement.engagement_id === null;
}

type ItemBase = { key: string; type: BookingType; section: BookingStatusTab; sortAt: string };

/**
 * One row of the hub. Services (visits, crew, projects) and, since stays and rentals joined
 * this page, rental bookings and stay visits, enquiries and reservations.
 */
export type BookingItem = ItemBase &
  (
    | { kind: "request"; row: RequestRowView }
    | { kind: "engagement"; row: EngagementRowView }
    | { kind: "group"; group: BookingGroup }
    | { kind: "rental"; booking: RentalBooking }
    | { kind: "stay-enquiry"; enquiry: StayEnquiry }
    | { kind: "stay-visit"; visit: StayVisit }
    | { kind: "stay-reservation"; reservation: StayReservation }
  );

export interface MarketplaceRows {
  rentals: readonly RentalBooking[];
  enquiries: readonly StayEnquiry[];
  visits: readonly StayVisit[];
  reservations: readonly StayReservation[];
}

/** Rentals and stays as hub rows, sorted into the same three tabs as everything else. */
export function marketplaceItems(rows: MarketplaceRows, now: Date = new Date()): BookingItem[] {
  return [
    ...rows.rentals.map(
      (booking): BookingItem => ({
        kind: "rental",
        key: `rental:${booking.id}`,
        type: "rentals",
        section: rentalSection(booking),
        sortAt: booking.created_at ?? "",
        booking,
      }),
    ),
    ...rows.visits.map(
      (visit): BookingItem => ({
        kind: "stay-visit",
        key: `stay-visit:${visit.id}`,
        type: "stays",
        section: stayVisitSection(visit, now),
        sortAt: visit.created_at ?? "",
        visit,
      }),
    ),
    ...rows.enquiries.map(
      (enquiry): BookingItem => ({
        kind: "stay-enquiry",
        key: `stay-enquiry:${enquiry.id}`,
        type: "stays",
        section: stayEnquirySection(enquiry, now),
        sortAt: enquiry.created_at ?? "",
        enquiry,
      }),
    ),
    ...rows.reservations.map(
      (reservation): BookingItem => ({
        kind: "stay-reservation",
        key: `stay-reservation:${reservation.id}`,
        type: "stays",
        section: stayReservationSection(reservation),
        sortAt: reservation.created_at ?? "",
        reservation,
      }),
    ),
  ];
}

function byNewest(a: BookingItem, b: BookingItem): number {
  return Date.parse(b.sortAt) - Date.parse(a.sortAt);
}

function itemsFrom(
  requirements: readonly RequirementSummary[],
  engagements: readonly Engagement[],
  groups: readonly BookingGroup[],
): { items: BookingItem[]; unknownEngagements: number } {
  const requestRows = toRequestRows(
    requirements.filter(requestBelongsInBookings),
    (requirement) => titleForSlug(requirement.category_slug),
  );
  const requirementById = new Map(requirements.map((requirement) => [requirement.id, requirement]));
  const engagementLists = toEngagementLists(engagements);
  const engagementById = new Map(engagements.map((engagement) => [engagement.id, engagement]));

  return {
    items: [
      ...requestRows.map((row): BookingItem => {
        const source = requirementById.get(row.id);
        return {
          kind: "request",
          key: `request:${row.id}`,
          type: "services",
          section: requestSection(row.status),
          sortAt: source?.last_activity_at ?? "",
          row,
        };
      }),
      ...[...engagementLists.workforce, ...engagementLists.projects].map(
        (row): BookingItem => ({
          kind: "engagement",
          key: `engagement:${row.engagementId}`,
          type: "services",
          section: engagementSection(row),
          sortAt: engagementById.get(row.engagementId)?.created_at ?? "",
          row,
        }),
      ),
      ...groups.map(
        (group): BookingItem => ({
          kind: "group",
          key: `group:${group.id}`,
          type: "services",
          section: groupSection(group),
          sortAt: group.updated_at,
          group,
        }),
      ),
    ].sort(byNewest),
    unknownEngagements: engagementLists.undescribable.length,
  };
}

function titleForSlug(categorySlug: string): string {
  const words = categorySlug.replace(/-/g, " ").trim();
  if (words.length === 0) return "Your request";
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const BROWSE: Record<BookingType, { href: string; label: string }> = {
  services: { href: "/catalog", label: "Browse services" },
  rentals: { href: "/rentals", label: "Browse rentals" },
  stays: { href: "/stays", label: "Browse stays" },
};

const MARKETPLACE_LABEL: Partial<Record<BookingItem["kind"], string>> = {
  rental: "Rental",
  "stay-visit": "Stay visit",
  "stay-enquiry": "Stay enquiry",
  "stay-reservation": "Stay reservation",
};

export function ActivityScreen() {
  const [showPaymentInfo, setShowPaymentInfo] = useState(false);
  const requirementsQuery = useMyRequests();
  const engagementsQuery = useEngagements();
  const groupsQuery = useBookingGroups();

  // The same cache keys as My Rentals and My Stays, so a card that refreshes
  // its own list refreshes this one too.
  const rentalsList = usePagedList(["my-rentals", ""], (cursor) => fetchMyRentalsPage(undefined, cursor));
  const enquiriesList = usePagedList(["my-stay-enquiries"], (cursor) => fetchMyStayEnquiriesPage(cursor));
  const visitsList = usePagedList(["my-stay-visits"], (cursor) => fetchMyStayVisitsPage(cursor));
  const reservationsList = usePagedList(["my-stay-reservations"], (cursor) =>
    fetchMyStayReservationsPage(cursor),
  );
  const marketplaceLists = [rentalsList, enquiriesList, visitsList, reservationsList];

  const searchParams = useLocalSearchParams<{ status?: string; type?: string }>();
  const selectedTab = toBookingStatusTab(searchParams.status);
  const selectedType = toBookingType(searchParams.type);
  const [searchQuery, setSearchQuery] = useState("");

  const requirements = requirementsQuery.data ?? [];
  const engagements = (engagementsQuery.data?.pages ?? []).flatMap((page) => page.results);
  const groups = (groupsQuery.data?.pages ?? []).flatMap((page) => page.results);
  const services = itemsFrom(requirements, engagements, groups);
  const unknownEngagements = services.unknownEngagements;

  const allItems = [
    ...services.items,
    ...marketplaceItems({
      rentals: rentalsList.items,
      enquiries: enquiriesList.items,
      visits: visitsList.items,
      reservations: reservationsList.items,
    }),
  ].sort(byNewest);

  const typesPresent = BOOKING_TYPES.filter((type) => allItems.some((item) => item.type === type));
  const items = selectedType ? allItems.filter((item) => item.type === selectedType) : allItems;
  const counts = countByStatus(items);
  const tabItems = items.filter((item) => item.section === selectedTab);
  const visibleItems = filterBookingsBySearch(tabItems, searchQuery);
  const isSearching = searchQuery.trim().length > 0;
  const copy = BOOKING_STATUS_COPY[selectedTab];

  const isFirstLoad =
    allItems.length === 0 &&
    (requirementsQuery.isPending ||
      engagementsQuery.isPending ||
      groupsQuery.isPending ||
      marketplaceLists.some((list) => list.isLoading));

  const errors = [
    requirementsQuery.error,
    engagementsQuery.error,
    groupsQuery.error,
    ...marketplaceLists.map((list) => list.error),
  ].filter((error): error is Error => error instanceof Error);

  const hasOlder =
    Boolean(engagementsQuery.hasNextPage || groupsQuery.hasNextPage) ||
    marketplaceLists.some((list) => list.hasMore);

  const loadingOlder =
    engagementsQuery.isFetchingNextPage ||
    groupsQuery.isFetchingNextPage ||
    marketplaceLists.some((list) => list.loadingMore);

  const loadOlder = () => {
    if (engagementsQuery.hasNextPage) void engagementsQuery.fetchNextPage();
    if (groupsQuery.hasNextPage) void groupsQuery.fetchNextPage();
    for (const list of marketplaceLists) {
      if (list.hasMore) list.loadMore();
    }
  };

  const hasDirectPay = items.some((item) => item.kind === "engagement" && item.row.mode === "lead_only");
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([
      requirementsQuery.refetch(),
      engagementsQuery.refetch(),
      groupsQuery.refetch(),
      ...marketplaceLists.map((list) => list.refetch()),
    ]);
    setRefreshing(false);
  };

  return (
    <ScrollView
      className="flex-1 bg-canvas"
      contentContainerClassName="mx-auto w-full max-w-4xl px-4 pb-16 pt-6 sm:px-6 lg:px-8"
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
    >
      <View className="flex-col gap-3 md:flex-row md:items-center md:justify-between md:gap-6">
        <Text accessibilityRole="header" className="shrink-0 text-2xl font-extrabold tracking-tight text-navy-900 sm:text-3xl">
          Your Bookings
        </Text>
        <View className="w-full min-w-0 md:max-w-md md:flex-1 lg:max-w-lg">
          <BookingsSearchField value={searchQuery} onChange={setSearchQuery} />
        </View>
      </View>

      {hasDirectPay ? (
        <View className="mt-4 rounded-control border border-line bg-surface px-4 py-3 shadow-sm">
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: showPaymentInfo }} onPress={() => setShowPaymentInfo((open) => !open)}>
            <Text className="text-sm font-bold text-navy-900">ℹ️ How payments work</Text>
          </Pressable>
          {showPaymentInfo ? (
            <Text className="mt-2 text-xs leading-relaxed text-text-secondary sm:text-sm">
              Some crew bookings are paid directly to the professional. Vsolve does not hold those service payments; projects funded through Vsolve show their funded amount on the card.
            </Text>
          ) : null}
        </View>
      ) : null}

      {isFirstLoad ? (
        <View className="mt-6 gap-3" accessibilityLabel="Loading your bookings">
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} className="h-36 w-full rounded-card" />
          ))}
        </View>
      ) : null}

      {errors.length > 0 ? (
        <View className="mt-6">
          <ErrorState
            inline
            title="Some bookings could not be loaded"
            message={describeError(errors[0], "read").message}
            actionLabel="Try again"
            onAction={() => {
              void requirementsQuery.refetch();
              void engagementsQuery.refetch();
              void groupsQuery.refetch();
              for (const list of marketplaceLists) {
                void list.refetch();
              }
            }}
          />
        </View>
      ) : null}

      {!isFirstLoad && typesPresent.length > 1 ? (
        <BookingTypeFilter present={typesPresent} selected={selectedType} tab={selectedTab} />
      ) : null}

      {!isFirstLoad ? (
        <BookingStatusTabs selected={selectedTab} counts={counts} type={selectedType} />
      ) : null}

      {!isFirstLoad && !isSearching && tabItems.length === 0 && errors.length === 0 ? (
        <View className="mt-8">
          <EmptyState
            title={copy.emptyTitle}
            description={copy.emptyDescription}
            action={
              selectedTab === "active" ? (
                <Link href={BROWSE[selectedType ?? "services"].href as Href} asChild>
                  <Pressable className={buttonStyles({ variant: "outline" })}>
                    <Text className="text-sm font-semibold text-text">
                      {BROWSE[selectedType ?? "services"].label}
                    </Text>
                  </Pressable>
                </Link>
              ) : undefined
            }
          />
        </View>
      ) : null}

      {!isFirstLoad && isSearching && visibleItems.length === 0 ? (
        <View className="mt-8" accessibilityRole="summary">
          <EmptyState
            title="No bookings found"
            description="Try searching with a different service name, booking ID, or keyword."
            icon={<Search size={32} color={COLOR_TOKENS.textMuted} strokeWidth={1.6} />}
          />
        </View>
      ) : null}

      {!isFirstLoad && visibleItems.length > 0 ? (
        <View className="mt-5 gap-3.5" accessibilityRole="summary">
          {visibleItems.map((item) => (
            <BookingTimelineRow key={item.key} item={item} />
          ))}
        </View>
      ) : null}

      {unknownEngagements > 0 ? (
        <Text className="mt-6 rounded-control border border-line bg-surface-sunken p-4 text-sm leading-6 text-text-secondary">
          {unknownEngagements === 1 ? "One agreement uses" : `${unknownEngagements} agreements use`} a payment type this app cannot describe yet. Contact support to open the record safely.
        </Text>
      ) : null}

      {hasOlder ? (
        <View className="mt-8">
          <Button variant="outline" loading={loadingOlder} onPress={loadOlder}>
            Show older bookings
          </Button>
        </View>
      ) : null}
    </ScrollView>
  );
}

function BookingTypeFilter({
  present,
  selected,
  tab,
}: {
  present: readonly BookingType[];
  selected: BookingType | null;
  tab: BookingStatusTab;
}) {
  const options: { type: BookingType | null; label: string }[] = [
    { type: null, label: "All" },
    ...present.map((type) => ({ type, label: BOOKING_TYPE_LABELS[type] })),
  ];
  return (
    <View accessibilityRole="tablist" accessibilityLabel="Booking type" className="mt-5 flex-row flex-wrap gap-2">
        {options.map(({ type, label }) => {
          const active = selected === type;
          return (
            <Link key={label} href={bookingStatusHref(tab, type) as Href} asChild>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                className={
                  active
                    ? "min-h-9 items-center justify-center rounded-full bg-navy-900 px-4"
                    : "min-h-9 items-center justify-center rounded-full border border-line bg-surface px-4 active:bg-surface-sunken"
                }
              >
                <Text className={active ? "text-sm font-bold text-white" : "text-sm font-semibold text-text-secondary"}>
                  {label}
                </Text>
              </Pressable>
            </Link>
          );
        })}
    </View>
  );
}

function BookingStatusTabs({
  selected,
  counts,
  type,
}: {
  selected: BookingStatusTab;
  counts: Record<BookingStatusTab, number>;
  type: BookingType | null;
}) {
  const router = useRouter();
  return (
    <View accessibilityRole="tablist" accessibilityLabel="Booking status" className="mt-6 border-b border-line/80">
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        className="-mx-4 sm:mx-0"
        contentContainerClassName="gap-1 px-4 sm:gap-2 sm:px-0"
      >
        {BOOKING_STATUS_TABS.map((tab) => {
          const active = tab === selected;
          const label = BOOKING_STATUS_COPY[tab].label;
          return (
            <Pressable
              key={tab}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${label} ${counts[tab]}`}
              onPress={() => router.replace(bookingStatusHref(tab, type) as Href)}
              className={`-mb-px min-h-11 shrink-0 flex-row items-center gap-2 border-b-2 px-2.5 pb-2.5 pt-1 ${active ? "border-action" : "border-transparent"}`}
            >
              <Text className={`text-sm ${active ? "font-extrabold text-navy-900" : "font-semibold text-text-secondary"}`}>
                {label}
              </Text>
              <Text className={`text-sm tabular-nums ${active ? "font-extrabold text-navy-900" : "font-bold text-text-secondary"}`}>
                {counts[tab]}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

function BookingsSearchField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  // Speech fills the box as it is heard; the list below filters itself, as for typing.
  const voice = useVoiceInput({ onPartial: onChange, onFinal: onChange });
  return (
    <View className="w-full min-w-0">
      <Text className="sr-only">Search bookings</Text>
      <View className="relative">
        <View className="absolute left-3.5 top-1/2 z-10 -translate-y-1/2">
          <Search size={18} color={COLOR_TOKENS.textMuted} strokeWidth={1.8} />
        </View>
        <Input
          value={value}
          onChangeText={onChange}
          // Keep the same search hint as the customer website; the native field scrolls it when
          // the full hint does not fit on a narrow phone.
          placeholder={voicePlaceholder(voice.listening, "Search by service name, booking ID or keyword…", "AC repair")}
          autoComplete="off"
          enterKeyHint="search"
          accessibilityLabel="Search bookings"
          className={`h-12 rounded-card border border-line bg-surface pl-11 text-sm text-navy-900 ${value.length > 0 ? "pr-20" : "pr-12"}`}
        />
        {/* The mic stays put, so it can always be tapped again to stop; Clear sits beside it. */}
        <View className="absolute right-1.5 top-1/2 -translate-y-1/2 flex-row items-center">
          {value.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              hitSlop={8}
              onPress={() => onChange("")}
              className="size-8 items-center justify-center rounded-control"
            >
              <X size={16} color={COLOR_TOKENS.textMuted} strokeWidth={2} />
            </Pressable>
          ) : null}
          <VoiceMicButton voice={voice} />
        </View>
      </View>
      <VoiceMessage voice={voice} className="px-1" />
    </View>
  );
}

function BookingTimelineRow({ item }: { item: BookingItem }) {
  switch (item.kind) {
    case "group":
      return <BookingGroupRow group={item.group} />;
    case "engagement":
      return <EngagementListRow row={item.row} />;
    case "request":
      return (
        <RequestRow
          request={item.row}
          href={requestHref(item.row.id)}
          isClosed={item.section === "past" || item.section === "cancelled"}
        />
      );
    default:
      return (
        <View className="gap-1.5" testID={`booking-${item.kind}`}>
          <Text className="text-xs font-bold uppercase tracking-wider text-text-muted">
            {MARKETPLACE_LABEL[item.kind]}
          </Text>
          {item.kind === "rental" ? (
            item.booking.vehicle ? (
              <VehicleBookingCard booking={item.booking} vehicle={item.booking.vehicle} />
            ) : (
              <RentalBookingCard booking={item.booking} />
            )
          ) : null}
          {item.kind === "stay-visit" ? <StayVisitCard visit={item.visit} /> : null}
          {item.kind === "stay-enquiry" ? <StayEnquiryCard enquiry={item.enquiry} /> : null}
          {item.kind === "stay-reservation" ? (
            <StayReservationCard reservation={item.reservation} />
          ) : null}
        </View>
      );
  }
}

/**
 * The website's booking row, with the title beside its status and the price below.
 *
 * The status badges sit directly in the title row, with no box of their own: the kit's Badge caps
 * itself at 60% of its parent, and inside a box sized by the badge that cap shrinks the badge
 * below its own label, so "Completed" broke into "Com / plete / d".
 */
function BookingCard({
  href,
  hint,
  status,
  title,
  detail,
  amount,
}: {
  href: string;
  hint: CatalogServiceHint;
  status: ReactNode;
  title: string;
  detail: ReactNode;
  amount?: ReactNode;
}) {
  return (
    <Link href={href as Href} asChild>
      <Pressable accessibilityRole="link" className="flex-row items-center gap-3.5 rounded-card border border-line bg-surface p-4 sm:gap-4">
        <CatalogServiceThumb hint={hint} />
        <View className="min-w-0 flex-1 justify-center">
          <View className="flex-row items-start justify-between gap-3">
            <Text className="min-w-0 flex-1 text-base font-semibold leading-snug text-navy-900">{title}</Text>
            {status}
          </View>
          {detail != null || amount != null ? (
            <View className="mt-1 flex-row flex-wrap items-end justify-between gap-x-3">
              {typeof detail === "string" ? <Text className="min-w-0 shrink text-sm leading-5 text-text-secondary">{detail}</Text> : detail ?? <View />}
              {amount}
            </View>
          ) : null}
        </View>
      </Pressable>
    </Link>
  );
}

function BookingGroupRow({ group }: { group: BookingGroup }) {
  const first = group.units[0];
  const serviceLine = first?.lines.find((line) => line.kind === "SERVICE") ?? first?.lines[0] ?? null;
  const baseName = serviceLine?.label ?? "Booking";
  // The whole booking: every visit and any additional work. Never one visit's price.
  const amount = listAmount(group.payment_summary, group.pending_payment);
  const returned = returnedRows(group.payment_summary);
  const currency = group.payment_summary.currency;
  const line = groupListLine(group);
  // The row is already a link, so a line that asks for something is styled text, not a second link.
  const detail =
    line === null ? null : line.action ? (
      <Text className="text-sm font-medium text-signal-700">{line.text}</Text>
    ) : (
      line.text
    );

  const serviceSlug = serviceLine ? serviceSlugFromLineCode(serviceLine.code) : null;

  return (
    <BookingCard
      href={`/bookings/${group.id}`}
      hint={{ slug: serviceSlug, name: baseName }}
      status={<GroupStatusBadge group={group} />}
      title={baseName}
      detail={detail}
      amount={
        amount !== null ? (
          <View className="shrink-0 items-end">
            <Text className="text-xs text-text-secondary">{amount.label}</Text>
            <Money
              value={{ amount_paise: amount.paise, currency }}
              className="text-base font-semibold tabular-nums text-navy-900"
            />
            {returned.map((row) => (
              <Text key={row.key} className="text-xs text-text-secondary">
                {row.label}{" "}
                <Money
                  value={{ amount_paise: row.paise, currency }}
                  className="text-xs tabular-nums text-text-secondary"
                />
              </Text>
            ))}
          </View>
        ) : null
      }
    />
  );
}

function EngagementListRow({ row }: { row: EngagementRowView }) {
  const nouns = nounsFor(row.mode);
  const title = row.serviceName ?? row.activeStageLabel ?? nouns.engagementTitle;
  const line = engagementListLine(row, nouns);
  return (
    <BookingCard
      href={`/jobs/${row.engagementId}`}
      hint={{ slug: row.serviceSlug, name: row.serviceName }}
      status={
        <>
          {row.isDisputed ? <Badge tone="danger">Problem raised</Badge> : null}
          <EngagementStatusBadge status={row.status} />
        </>
      }
      title={title}
      detail={line}
      amount={
        row.stagedTotalPaise > 0 ? (
          <Text className="shrink-0 text-base font-extrabold tabular-nums text-navy-900">{row.stagedTotalLabel}</Text>
        ) : null
      }
    />
  );
}

function engagementListLine(row: EngagementRowView, nouns: ReturnType<typeof nounsFor>): string | null {
  switch (row.nextAction) {
    case "review_stage":
      return row.actionStageKind === "material_advance" ? "Check the materials" : "Check the work";
    case "accept_completion":
      return "Confirm the work is finished";
    case "fund_stage":
      return stageKindCopy(row.actionStageKind ?? "unknown", nouns).fundNextAction;
    default:
      return row.activeStageOn;
  }
}

function RequestRow({ request, href, isClosed }: { request: RequestRowView; href: string; isClosed?: boolean }) {
  const countdown = useServerCountdown(request.deadlineAt, 60_000);
  const state: RequestState = requestState({
    status: request.status,
    quoteDeadlineRemainingMs: countdown?.remainingMs ?? null,
  });
  const remaining =
    showsQuoteDeadline(state) && countdown !== null && !countdown.isExpired
      ? countdown.announce.replace(/ left$/, "")
      : null;
  const line =
    request.teaserCount > 0
      ? request.teaserCount === 1
        ? "1 quote waiting"
        : `${request.teaserCount} quotes waiting`
      : state === "DRAFT"
        ? "Finish and send"
        : showsQuoteDeadline(state) && remaining !== null
          ? `Quotes promised in ${remaining}`
          : state === "UNLOCKED"
            ? "Compare them and choose one"
            : isClosed
              ? "Closed"
              : request.serviceBy;
  return (
    <BookingCard
      href={href}
      hint={{ name: request.title, categorySlug: request.categorySlug }}
      status={<RequestStateBadge state={state} />}
      title={request.title}
      detail={line}
    />
  );
}
