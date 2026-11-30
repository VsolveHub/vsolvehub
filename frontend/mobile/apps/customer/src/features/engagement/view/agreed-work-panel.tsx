// Ported from frontend/apps/customer/features/engagement/view/agreed-work-panel.tsx
import { readVendorIdentity } from "@vsolve/query/native";
import { COLOR_TOKENS, Badge, Skeleton, Text, buttonStyles } from "@vsolve/mobile-ui";
import { Link } from "expo-router";
import { Linking, Pressable, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { useCustomerQuotes } from "@/features/quotes/queries";
import type { EngagementView } from "../adapters";
import type { ModeNouns } from "./engagement-status";

/**
 * Who is doing the work. A3 reads the supervisor and the frozen terms off the engagement itself;
 * A5 reads the quote the engagement was frozen from.
 */

export interface AgreedWorkPanelProps {
  engagement: EngagementView;
  nouns: ModeNouns;
  /** Where the full quote is read. */
  quotesHref: string;
}

export function AgreedWorkPanel({ engagement, nouns, quotesHref }: AgreedWorkPanelProps) {
  if (engagement.mode === "lead_only") {
    return <CrewPartnerPanel engagement={engagement} />;
  }
  return <QuotedProfessionalPanel engagement={engagement} nouns={nouns} quotesHref={quotesHref} />;
}

/* A3 — the supervisor, from the engagement */

function CrewPartnerPanel({ engagement }: { engagement: EngagementView }) {
  const contact = engagement.partnerContact;
  const terms = engagement.crewTerms;
  const site = engagement.siteAddress;

  return (
    <View className="mt-6">
      <Text className="text-xs font-bold uppercase text-text-muted">Your crew</Text>
      <Text accessibilityRole="header" className="mt-1 text-xl font-extrabold text-text">
        Who is coming
      </Text>

      <View className="mt-3 overflow-hidden rounded-card border border-line bg-surface">
        <View className="flex-row items-center gap-4 p-4">
          <VendorMark name={contact?.name ?? null} />
          <View className="min-w-0 flex-1">
            <Text className="text-lg font-extrabold text-text">{contact?.name ?? "Supervisor"}</Text>
            <Text className="mt-0.5 text-sm font-medium text-text-secondary">
              {contact === null
                ? engagement.contactReleasedAt === null
                  ? "Name and number arrive once the booking fee is confirmed."
                  : "Number not published for this booking."
                : contact.phone}
            </Text>
          </View>
          {contact !== null && contact.phone !== "" ? (
            <Pressable
              accessibilityRole="link"
              onPress={() => void Linking.openURL(contact.telHref)}
              className={buttonStyles({ variant: "primary" })}
            >
              <Text className="text-sm font-semibold text-action-text">Call</Text>
            </Pressable>
          ) : null}
        </View>

        {terms !== null ? (
          <View className="flex-row items-center gap-3 border-t border-line px-4 py-3">
            <PanelIcon kind="team" />
            <Text className="min-w-0 flex-1 text-sm font-medium text-text-secondary">
              <Text className="font-extrabold text-text">
                {terms.headcount} {terms.headcount === 1 ? "person" : "people"}
              </Text>{" "}
              · {terms.days} {terms.days === 1 ? "day" : "days"} · {terms.perWorkerDayLabel}
              /person/day
            </Text>
          </View>
        ) : null}

        {site !== null ? (
          <View className="flex-row items-center gap-3 border-t border-line px-4 py-3">
            <PanelIcon kind="pin" />
            <Text className="min-w-0 flex-1 text-sm font-medium text-text-secondary">{site.summary}</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

/* A5 — the accepted quote */

function QuotedProfessionalPanel({ engagement, nouns, quotesHref }: AgreedWorkPanelProps) {
  const query = useCustomerQuotes(engagement.requirementId);
  const quote =
    query.data === undefined
      ? null
      : (query.data.quotes.find((candidate) => candidate.status === "ACCEPTED") ??
        query.data.quotes.find((candidate) => candidate.status === "SELECTED") ??
        null);

  return (
    <View className="mt-6">
      <Text className="text-xs font-bold uppercase text-text-muted">Your professional</Text>
      <Text accessibilityRole="header" className="mt-1 text-xl font-extrabold text-text">
        Who is doing the work
      </Text>

      {query.isPending ? (
        <View className="mt-3">
          <Skeleton className="h-28 w-full" />
        </View>
      ) : quote === null ? (
        <View className="mt-3 gap-3 rounded-card border border-line bg-surface p-4">
          <VendorMark name={null} />
          <View className="min-w-0">
            <Text className="text-sm font-extrabold text-text">Professional details unavailable</Text>
            <Text className="mt-0.5 text-xs font-medium text-text-secondary">
              {`The accepted quote remains available for this ${nouns.engagement}.`}
            </Text>
          </View>
          <Link href={quotesHref as never} asChild>
            <Pressable accessibilityRole="link" className={buttonStyles({ variant: "outline" })}>
              <Text className="text-sm font-semibold text-text">Open quote</Text>
            </Pressable>
          </Link>
        </View>
      ) : (
        <View className="mt-3 overflow-hidden rounded-card border border-line bg-surface">
          <View className="flex-row items-center gap-4 p-4">
            <Identity vendor={quote.vendor} />
          </View>

          <View className="border-t border-line">
            <View className="min-h-16 flex-row items-center gap-3 px-4 py-3">
              <PanelIcon kind="contact" />
              <View className="min-w-0 flex-1">
                <Text className="text-xs font-semibold text-text-muted">Contact</Text>
                <Text className="mt-0.5 text-sm font-bold text-text">
                  {engagement.contactReleasedAt !== null
                    ? `Available from ${engagement.contactReleasedAt}`
                    : "Not released yet"}
                </Text>
              </View>
            </View>
            <Link href={quotesHref as never} asChild>
              <Pressable
                accessibilityRole="link"
                className="min-h-16 flex-row items-center gap-3 border-t border-line px-4 py-3 active:bg-surface-hover"
              >
                <PanelIcon kind="quote" />
                <View className="min-w-0 flex-1">
                  <Text className="text-xs font-semibold text-text-muted">Accepted quote</Text>
                  <Text className="mt-0.5 text-sm font-bold text-text">Scope and milestone terms</Text>
                </View>
                <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
                  <Path d="m9 18 6-6-6-6" stroke={COLOR_TOKENS.textMuted} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                </Svg>
              </Pressable>
            </Link>
          </View>
        </View>
      )}
    </View>
  );
}

function Identity({ vendor }: { vendor: unknown }) {
  const identity = readVendorIdentity(vendor);
  const name = identity.displayName ?? "Professional assigned";

  return (
    <>
      <VendorMark name={identity.displayName} />
      <View className="min-w-0 flex-1">
        <Text className="text-lg font-extrabold text-text">{name}</Text>
        <View className="mt-1.5 flex-row flex-wrap items-center gap-2">
          {identity.vendorType !== null ? <Badge tone="neutral">{friendlyVendorType(identity.vendorType)}</Badge> : null}
          {identity.isVerified ? <Badge tone="success">Verified</Badge> : null}
        </View>
      </View>
    </>
  );
}

function VendorMark({ name }: { name: string | null }) {
  const initials = (name ?? "Professional")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="size-12 shrink-0 items-center justify-center rounded-full border border-action-line bg-selected-surface"
    >
      <Text className="text-sm font-extrabold text-action-active">{initials}</Text>
    </View>
  );
}

function friendlyVendorType(value: string): string {
  return value
    .toLowerCase()
    .split("_")
    .filter(Boolean)
    .map((word) => `${word[0]?.toUpperCase() ?? ""}${word.slice(1)}`)
    .join(" ");
}

function PanelIcon({ kind }: { kind: "team" | "contact" | "quote" | "pin" }) {
  const path = {
    team: "M16 18v-1.5A3.5 3.5 0 0 0 12.5 13h-5A3.5 3.5 0 0 0 4 16.5V18m6-8a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7 1a2.5 2.5 0 0 0 0-5m1 12v-1a3 3 0 0 0-2-2.83",
    contact: "M6 4h3l2 5-2 1.5a14 14 0 0 0 4.5 4.5L15 13l5 2v3a2 2 0 0 1-2 2C10.27 20 4 13.73 4 6a2 2 0 0 1 2-2Z",
    quote: "M7 3h7l4 4v14H7V3Zm7 0v5h5M10 13h5m-5 4h5",
    pin: "M12 21s-6-5.5-6-11a6 6 0 1 1 12 0c0 5.5-6 11-6 11Zm0-8.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z",
  }[kind];

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="size-9 shrink-0 items-center justify-center rounded-full bg-surface-sunken"
    >
      <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
        <Path d={path} stroke={COLOR_TOKENS.actionActive} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    </View>
  );
}
