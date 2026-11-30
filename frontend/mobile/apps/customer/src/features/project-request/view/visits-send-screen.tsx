// Ported from frontend/apps/customer/features/project-request/view/visits-send-screen.tsx
import { COLOR_TOKENS, Text } from "@vsolve/mobile-ui";
import { Calendar, CheckCircle2, Clock, MapPin, PackageCheck } from "lucide-react-native";
import type { ReactNode } from "react";
import { View } from "react-native";

import { ScreenHeading } from "@/features/booking/view/mobile-screen";
import type { RequirementQuestionView } from "@/features/requirement/adapters";
import { answerLabel } from "@/features/requirement/model/request-flow";

/**
 * Step 3 of 3 — Choose visits & send: the service facts as the catalogue's labels, the site and
 * date, the 1/2/3 estimate selector and one Customer-owned time per requested estimate.
 */
export interface VisitsSendScreenProps {
  serviceName: string;
  questions: readonly RequirementQuestionView[];
  answers: Readonly<Record<string, unknown>>;
  addressLine: string | null;
  requestedStart: string | null;
  flexibilityDays: number;
  serviceBy: string | null;
  visitPlanChooser?: ReactNode;
  visitSlotChooser?: ReactNode;
  /** Event-shaped brief: the date is the event date and has no flexibility. */
  eventMode?: boolean;
  /** Visit-first (A5) brief: the date is the visit date, never "± n days". */
  visitFirst?: boolean;
}

const DAY_FORMATTER = new Intl.DateTimeFormat("en-IN", {
  weekday: "short",
  day: "numeric",
  month: "short",
});

function formatDay(isoDate: string | null): string | null {
  if (isoDate === null) return null;
  const [year, month, day] = isoDate.split("-").map(Number);
  if (year === undefined || month === undefined || day === undefined) return null;
  return DAY_FORMATTER.format(new Date(year, month - 1, day));
}

/** `text-text-muted`, `text-action-secondary`, `text-success-text`. */
const MUTED = COLOR_TOKENS.textMuted;
const NAVY_700 = COLOR_TOKENS.textLink;
const SUCCESS_TEXT = COLOR_TOKENS.success;

export function VisitsSendScreen({
  serviceName,
  questions,
  answers,
  addressLine,
  requestedStart,
  flexibilityDays,
  serviceBy,
  visitPlanChooser,
  visitSlotChooser,
  eventMode = false,
  visitFirst = false,
}: VisitsSendScreenProps) {
  const answeredFacts: { label: string; value: string }[] = [];
  for (const question of questions) {
    const label = answerLabel(question, answers[question.code]);
    if (label !== null) answeredFacts.push({ label: question.label, value: label });
  }

  const formattedStart = formatDay(requestedStart);
  const formattedDeadline = formatDay(serviceBy);
  const singleDate = eventMode || visitFirst;

  return (
    <View className="gap-4">
      <ScreenHeading title="Choose visits & send" />

      {/* With no answers — a visit-first brief that asked nothing — the card is the service
          name alone: no empty list, no divider under a heading with nothing beneath it. */}
      <View className="rounded-card border border-line bg-surface p-4">
        <View
          className={
            answeredFacts.length > 0
              ? "mb-3 flex-row items-center gap-2 border-b border-line pb-2"
              : "flex-row items-center gap-2"
          }
        >
          <CheckCircle2 size={16} color={NAVY_700} />
          <Text className="text-sm font-bold text-text">{serviceName}</Text>
        </View>
        {answeredFacts.length > 0 ? (
          <View className="gap-2">
            {answeredFacts.map((fact, index) => (
              <View
                key={fact.label}
                className={`flex-row justify-between gap-2 py-0.5 ${
                  index === answeredFacts.length - 1 ? "" : "border-b border-line"
                }`}
              >
                <Text className="text-xs font-medium text-text-muted">{fact.label}</Text>
                <Text className="min-w-0 flex-1 text-right text-xs font-semibold text-text">
                  {fact.value}
                </Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>

      <View className="rounded-card border border-line bg-surface p-4">
        <Text className="mb-2 text-xs font-bold uppercase tracking-[0.6px] text-text-muted">
          {eventMode ? "Venue & date" : "Location & Schedule"}
        </Text>
        <View className="gap-2.5">
          <View className="flex-row items-start gap-2.5">
            <View className="mt-0.5">
              <MapPin size={16} color={MUTED} />
            </View>
            <View className="min-w-0 flex-1">
              <Text className="text-xs font-medium text-text-muted">
                {eventMode ? "Venue" : "Site address"}
              </Text>
              <Text className="text-sm font-semibold text-text">
                {addressLine ?? "No address selected"}
              </Text>
            </View>
          </View>

          <View className="flex-row items-start gap-2.5">
            <View className="mt-0.5">
              <Calendar size={16} color={MUTED} />
            </View>
            <View className="min-w-0 flex-1">
              <Text className="text-xs font-medium text-text-muted">
                {eventMode ? "Event date" : visitFirst ? "Pro comes from" : "Start date"}
              </Text>
              <Text className="text-sm font-semibold text-text">
                {formattedStart ?? "Not specified"}
                {singleDate
                  ? ""
                  : ` ${flexibilityDays > 0 ? `(± ${flexibilityDays} days)` : "(Exact date)"}`}
              </Text>
            </View>
          </View>

          {formattedDeadline ? (
            <View className="flex-row items-start gap-2.5">
              <View className="mt-0.5">
                <Clock size={16} color={MUTED} />
              </View>
              <View className="min-w-0 flex-1">
                <Text className="text-xs font-medium text-text-muted">Must finish by</Text>
                <Text className="text-sm font-semibold text-text">{formattedDeadline}</Text>
              </View>
            </View>
          ) : null}
        </View>
      </View>

      {eventMode ? (
        <View className="flex-row gap-3 rounded-card border border-success-line bg-success-surface p-4">
          <View className="mt-0.5">
            <PackageCheck size={20} color={SUCCESS_TEXT} />
          </View>
          <View className="min-w-0 flex-1">
            <Text className="text-sm font-bold text-text">Your decorator handles the materials</Text>
            <Text className="mt-1 text-sm leading-6 text-text-secondary">
              After the visit, each decorator sends one complete supply-and-install estimate. You
              see every item and finish, but you do not need to shop for décor materials.
            </Text>
          </View>
        </View>
      ) : null}

      {visitPlanChooser}

      {visitSlotChooser}
    </View>
  );
}
