// Ported from frontend/apps/customer/features/requirement/view/requirement-flow.tsx (its pure helpers),
// frontend/apps/customer/features/project-request/view/parts/visit-plan-chooser.tsx (`defaultPlanSize`),
// frontend/apps/customer/features/project-request/view/visits-send-screen.tsx (`answerLabel`) and
// frontend/apps/customer/features/booking/view/parts/date-sheet.tsx (`offeredDays`).
import type { Schemas } from "@vsolve/api-client";

import type { PlanTierView } from "@/features/access/adapters";
import type {
  ChooseCustomerVisitSlotsInput,
  CustomerVisitSlotGrid,
} from "@/features/access/queries";
import {
  customerVisitSelectionVersion,
  readCustomerVisitSlotGrid,
  tokensForCustomerVisitSelection,
} from "@/features/project-request/model/customer-visit-slots";

import type { RequirementQuestionView } from "../adapters";
import type { SaveRequirementInput } from "../queries";
import { isAnswered } from "./state";

/**
 * The rules behind "Tell us what you need", kept out of the screen.
 *
 * Every function here is the web's, so the app and the website make the same decisions about
 * the same catalogue data: which variant takes the request, which steps it walks, what is
 * saved when, and what has to be true before a request is sent.
 */

type RequirementVariant = Schemas["RequirementVariant"];

/** The two lifecycles this flow can produce. Anything else is not a request. */
export const M2_ARCHETYPES: readonly string[] = ["A3_TIME_BLOCK", "A5_CUSTOM_PROJECT"];

/**
 * The variant that takes the request: the first A3 or A5 one, as on the web route.
 *
 * Never `requirement_variants[0]` and never a guess from the service's name. A service with
 * no A3/A5 variant has no M2 configuration behind it, and the server would refuse the draft
 * with `m2_lifecycle_not_supported` after the Customer had filled everything in.
 */
export function requestVariant(
  variants: readonly RequirementVariant[],
): RequirementVariant | null {
  return variants.find((entry) => M2_ARCHETYPES.includes(entry.fulfilment_archetype)) ?? null;
}

/** Midnight local, as an ISO date-time. */
export function startOfLocalDay(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(year ?? 0, (month ?? 1) - 1, day ?? 1, 0, 0, 0, 0).toISOString();
}

/** The place-and-date save, or null while either is still missing. */
export function toPlaceAndDateSaveInput({
  requirementId,
  addressId,
  requestedStart,
  flexibilityDays,
  serviceBy,
}: {
  requirementId: string;
  addressId: string | null;
  requestedStart: string | null;
  flexibilityDays: number;
  serviceBy: string | null;
}): SaveRequirementInput | null {
  if (addressId === null || requestedStart === null) return null;
  return {
    requirementId,
    addressId,
    requestedStart: startOfLocalDay(requestedStart),
    flexibilityDays,
    serviceBy,
  };
}

/** The saved draft, as much of it as the submit path needs. */
export interface PreparedDraft {
  requirementId: string;
  isA5: boolean;
}

interface SubmitPreparation {
  saveAnswers: () => Promise<PreparedDraft | null>;
  savePlaceAndDates: (requirementId: string) => Promise<boolean>;
  onPlaceAndDateFailure: () => void;
}

/** Make the server draft match the brief currently on screen. */
export async function prepareRequirementForSubmit({
  saveAnswers,
  savePlaceAndDates,
  onPlaceAndDateFailure,
}: SubmitPreparation): Promise<PreparedDraft | null> {
  const prepared = await saveAnswers();
  if (prepared === null) return null;

  if (!(await savePlaceAndDates(prepared.requirementId))) {
    onPlaceAndDateFailure();
    return null;
  }
  return prepared;
}

interface PersistVisitPlanSelectionInput {
  readonly isA5: boolean;
  readonly requirementId: string;
  readonly selectedPlanSize: number | null;
  readonly savedPlanSize: number | null;
  readonly choose: (input: { requirementId: string; planSize: number }) => Promise<unknown>;
}

/**
 * Save the one count visible on screen before matching is opened.
 *
 * A tap is only form state. The submit action awaits this write, so a draft that previously
 * held three cannot be sent while the screen says one.
 */
export async function persistVisitPlanSelectionForSubmit({
  isA5,
  requirementId,
  selectedPlanSize,
  savedPlanSize,
  choose,
}: PersistVisitPlanSelectionInput): Promise<void> {
  if (!isA5 || selectedPlanSize === null || selectedPlanSize === savedPlanSize) return;
  await choose({ requirementId, planSize: selectedPlanSize });
}

interface PersistCustomerVisitSlotsInput {
  readonly requirementId: string;
  readonly planSize: number;
  readonly selectedStarts: readonly string[];
  readonly refreshGrid: () => Promise<CustomerVisitSlotGrid | null>;
  readonly choose: (input: ChooseCustomerVisitSlotsInput) => Promise<unknown>;
}

/**
 * Refresh expiring signed tokens, resolve the Customer's visible choices against that
 * snapshot, and store them before matching is opened.
 *
 * Without this write the server has no time to offer each visit at, and matching stops with
 * "The Customer has not chosen this visit time yet." — the request is sent and no
 * professional ever receives it.
 */
export async function persistCustomerVisitSlotsForSubmit({
  requirementId,
  planSize,
  selectedStarts,
  refreshGrid,
  choose,
}: PersistCustomerVisitSlotsInput): Promise<void> {
  const rawGrid = await refreshGrid();
  if (rawGrid === null) throw new Error("Visit times could not be refreshed.");
  const grid = readCustomerVisitSlotGrid(rawGrid);
  const slotIds = tokensForCustomerVisitSelection(grid, selectedStarts, planSize);
  if (slotIds === null) {
    throw new Error("One or more selected visit times are no longer available.");
  }
  await choose({
    requirementId,
    slotIds,
    selectionVersion: customerVisitSelectionVersion(grid, selectedStarts),
  });
}

/**
 * The tier to start on, when the server offers one worth starting on.
 *
 * Two, where it exists — comparing two estimates is what most people want and choosing
 * charges nothing. Otherwise the smallest published size, and `null` where nothing is
 * published, because a default has to be an option the server actually sells.
 */
export function defaultPlanSize(tiers: readonly PlanTierView[]): number | null {
  if (tiers.length === 0) return null;
  const preferred = tiers.find((tier) => tier.planSize === 2);
  if (preferred !== undefined) return preferred.planSize;
  return Math.min(...tiers.map((tier) => tier.planSize));
}

/** The line under the send button. The price is the server's, and only when it has one. */
export function sendReassurance(planPriceLabel: string | null): string {
  return planPriceLabel === null
    ? "Free to send. Nothing is booked yet."
    : `Free to send. ${planPriceLabel} only when a pro confirms a time.`;
}

/** The send button's words: what is still missing, or the send itself. */
export function sendButtonLabel({
  needsVisitPlan,
  needsVisitTimes,
}: {
  needsVisitPlan: boolean;
  needsVisitTimes: boolean;
}): string {
  if (needsVisitPlan) return "Select number of estimates";
  if (needsVisitTimes) return "Choose visit times";
  return "Send a request";
}

/** True when every required question on the list has an answer. */
export function requiredAnswered(
  questions: readonly RequirementQuestionView[],
  answers: Readonly<Record<string, unknown>>,
): boolean {
  return questions.every((question) => !question.required || isAnswered(answers[question.code]));
}

/** The catalogue's published starting answers, applied once when the flow opens. */
export function defaultAnswers(
  questions: readonly RequirementQuestionView[],
): Record<string, unknown> {
  const answers: Record<string, unknown> = {};
  for (const question of questions) {
    if (question.defaultValue !== undefined) answers[question.code] = question.defaultValue;
  }
  return answers;
}

/**
 * The service picker's one question, when the whole of step 1 is a single choice.
 *
 * `?selected_service=` from the catalogue answers it. On a brief with several questions the
 * first choice is merely the first question, and pre-answering it would skip the rest.
 */
export function serviceQuestionOf(
  questions: readonly RequirementQuestionView[],
): RequirementQuestionView | null {
  if (questions.length !== 1) return null;
  const only = questions[0];
  return only !== undefined && only.kind === "choice" ? only : null;
}

/** An answer as the words the Customer tapped, or null when it says nothing. */
export function answerLabel(question: RequirementQuestionView, value: unknown): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (question.kind === "boolean") return value === true ? "Yes" : "No";
  const options = question.options ?? [];
  if (question.kind === "multi") {
    if (!Array.isArray(value) || value.length === 0) return null;
    return value
      .map((entry) => options.find((option) => option.value === entry)?.label ?? String(entry))
      .join(" + ");
  }
  if (question.kind === "choice") {
    return options.find((option) => option.value === value)?.label ?? String(value);
  }
  return String(value);
}

/** Add or remove one option code from a multi-select answer. */
export function toggleValue(values: readonly string[], value: string): string[] {
  return values.includes(value) ? values.filter((entry) => entry !== value) : [...values, value];
}

/** The flexibility bands, in days, as the wire wants them. */
export const FLEXIBILITY_OPTIONS = [
  { value: 0, label: "Exact" },
  { value: 7, label: "± a week" },
  { value: 30, label: "± a month" },
] as const;

/** The one line the visit-first screen says instead of asking more. */
export const VISIT_FIRST_REASSURANCE =
  "A pro visits, measures and quotes in writing. Nothing to fill.";

export interface OfferedDay {
  /** `YYYY-MM-DD`, built from local parts. */
  iso: string;
  /** Days from today. */
  offset: number;
  date: Date;
}

/** `YYYY-MM-DD` from local date parts — `toISOString()` would shift the day east of UTC. */
export function toIsoDate(date: Date): string {
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/**
 * The days a start date can be picked from, as the web's date sheet offers them.
 *
 * Ten days from today for a job or a visit; an event is booked further ahead and never for
 * today, so it starts tomorrow and runs 180 days. Each day keeps its true distance from
 * today, so "Tomorrow" stays "Tomorrow" wherever the list begins.
 */
export function offeredDays(
  { eventMode }: { eventMode: boolean },
  now: Date = new Date(),
): OfferedDay[] {
  const horizonDays = eventMode ? 180 : 10;
  const earliestOffsetDays = eventMode ? 1 : 0;
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  return Array.from({ length: horizonDays }, (_, index) => {
    const offset = index + earliestOffsetDays;
    const date = new Date(today);
    date.setDate(today.getDate() + offset);
    return { iso: toIsoDate(date), date, offset };
  });
}

/** Parse `YYYY-MM-DD` from local parts; `new Date(iso)` shifts the day west of UTC. */
export function localDate(isoDate: string): Date | null {
  const [year, month, day] = isoDate.split("-").map(Number);
  if (year === undefined || month === undefined || day === undefined) return null;
  if (Number.isNaN(year) || Number.isNaN(month) || Number.isNaN(day)) return null;
  return new Date(year, month - 1, day);
}
