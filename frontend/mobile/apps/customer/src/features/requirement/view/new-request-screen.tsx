// Ported from frontend/apps/customer/features/requirement/view/requirement-flow.tsx (its phone-width
// branch) and frontend/apps/customer/app/(flow)/requests/new/[service]/page.tsx.
import { ApiRequestError } from "@vsolve/api-client";
import {
  COLOR_TOKENS,
  EmptyState,
  ErrorState,
  Skeleton,
  Text,
  buttonStyles,
  ErrorAnchor,
  useShowFirstError,
} from "@vsolve/mobile-ui";
import { describeError, isLifecycleUnsupported } from "@vsolve/query/native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Pressable, RefreshControl, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { toPlanTierViews } from "@/features/access/adapters";
import {
  useChooseCustomerVisitSlots,
  useChooseVisitPlan,
  useCustomerVisitSlotGrid,
  useVisitPlan,
} from "@/features/access/queries";
import { preferredAddressId, useAddresses } from "@/features/addresses/queries";
import { useServiceability } from "@/features/booking/queries";
import { useServiceDetail } from "@/features/catalog/client-queries";
import { CrewAddressPicker } from "@/features/crew/view/crew-address-picker";
import {
  readCustomerVisitSlotGrid,
  tokensForCustomerVisitSelection,
} from "@/features/project-request/model/customer-visit-slots";
import { CustomerVisitSlotChooser } from "@/features/project-request/view/parts/customer-visit-slot-chooser";
import { VisitPlanChooser } from "@/features/project-request/view/parts/visit-plan-chooser";
import { VisitsSendScreen } from "@/features/project-request/view/visits-send-screen";
import { WhatScreen } from "@/features/project-request/view/what-screen";
import { WhereWhenScreen } from "@/features/project-request/view/where-when-screen";
import { WizardShell } from "@/features/project-request/view/wizard-shell";

import {
  selectionOnlyQuestionSet,
  toArchetype,
  toDraftIntent,
  toQuestionSet,
  type RequirementArchetype,
} from "../adapters";
import { activeScreens, firstScreen, stepNumber } from "../model/active-screens";
import { eventBriefShape } from "../model/event-brief";
import {
  defaultAnswers,
  defaultPlanSize,
  persistCustomerVisitSlotsForSubmit,
  persistVisitPlanSelectionForSubmit,
  prepareRequirementForSubmit,
  requestVariant,
  requiredAnswered,
  sendReassurance,
  serviceQuestionOf,
  startOfLocalDay,
  toIsoDate,
  toPlaceAndDateSaveInput,
  type PreparedDraft,
} from "../model/request-flow";
import { nextScreen, previousScreen, type Screen } from "../model/screens";
import { isAnswered, isServiceDateUsable } from "../model/state";
import {
  existingDraftId,
  isDraftUnusable,
  isRequirementExpired,
  isSubmitInProgress,
  useCreateRequirement,
  useMyRequests,
  useProbableDuplicates,
  useRequirement,
  useSaveRequirement,
  useSubmitRequirement,
  type RequirementDraft,
} from "../queries";
import { RequirementSent } from "./requirement-sent";

/**
 * "Tell us what you need" — the request flow for workforce (A3) and project (A5) services, as the
 * website draws it at phone width: the wizard shell with its step meter, "What needs doing?",
 * "Where and when" and "Choose visits & send", then "Your request is with us".
 *
 * The steps are read off the catalogue with the web's own `activeScreens`: a variant that
 * publishes no questions opens on "Where and when" and counts "1 of 2". As on the web, leaving
 * "What" creates (or reuses) the draft with the answers; leaving "Where and when" saves the
 * address and dates; "Send" saves the visit plan, then one visit time per professional, then
 * submits. Prices and visit times are the server's.
 */

type ServiceDetail = NonNullable<ReturnType<typeof useServiceDetail>["data"]>;
type RequirementVariant = ServiceDetail["requirement_variants"][number];
type Address = NonNullable<ReturnType<typeof useAddresses>["data"]>[number];

export function NewRequestScreen({ serviceSlug }: { serviceSlug: string }) {
  const service = useServiceDetail(serviceSlug);
  const params = useLocalSearchParams<{ selected_service?: string | string[] }>();
  const initialSelection =
    typeof params.selected_service === "string"
      ? params.selected_service
      : (params.selected_service?.[0] ?? null);

  if (service.isPending) {
    return (
      <PageState>
        <View accessibilityLabel="Loading this service" className="w-full gap-3">
          <Skeleton className="h-8 w-2/3" />
          <Skeleton className="h-40 w-full" />
        </View>
      </PageState>
    );
  }

  if (service.isError || service.data === undefined) {
    return (
      <PageState>
        <ErrorState
          title="We could not load this service"
          message={describeError(service.error).message}
          actionLabel="Try again"
          onAction={() => void service.refetch()}
        />
      </PageState>
    );
  }

  const variant = requestVariant(service.data.requirement_variants);
  if (variant === null) {
    return <NotTakingRequests service={service.data} />;
  }

  return (
    <RequestFlow
      // A different variant is a different brief; nothing typed for one carries to the other.
      key={variant.id}
      service={service.data}
      variant={variant}
      initialSelection={initialSelection}
      onRefreshService={async () => {
        await service.refetch();
      }}
    />
  );
}

/** The web route's `main mx-auto max-w-2xl px-4 pb-16 pt-10`, below the status bar. */
function PageState({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={{ paddingTop: insets.top + 40, paddingBottom: Math.max(insets.bottom, 16) + 48 }}
      className="flex-1 bg-canvas px-4"
    >
      {children}
    </View>
  );
}

/** A service with no workforce or project variant: say so before anything is filled in. */
function NotTakingRequests({ service }: { service: ServiceDetail }) {
  const router = useRouter();
  return (
    <PageState>
      <EmptyState
        title="We do not take requests for this yet"
        description={`${service.name} is not open for workforce or project requests at the moment. Nothing has been sent and nothing is charged. You may be able to book it as a single visit instead.`}
        action={
          <View className="flex-row flex-wrap items-center justify-center gap-3">
            <Pressable
              accessibilityRole="button"
              onPress={() => router.replace(`/book/${service.slug}` as never)}
              className={buttonStyles({ variant: "primary" })}
            >
              <Text className="text-sm font-semibold text-action-text">Book a visit instead</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.replace("/requests/new" as never)}
              className={buttonStyles({ variant: "outline" })}
            >
              <Text className="text-sm font-semibold text-text">Choose something else</Text>
            </Pressable>
          </View>
        }
      />
    </PageState>
  );
}

/** Locality and pincode. A full address truncates to the part that identifies nothing. */
function addressSummaryLine(addresses: readonly Address[], addressId: string | null): string | null {
  if (addressId === null) return null;
  const address = addresses.find((candidate) => candidate.id === addressId);
  if (address === undefined) return null;
  const locality = address.locality || address.city;
  return locality === "" ? address.postal_code : `${locality} — ${address.postal_code}`;
}

/**
 * The sentence under a refused submit. Three refusals are named because each needs a different
 * next action and the generic copy gets all three wrong.
 */
function submitFailureCopy(error: unknown): string | null {
  if (error === null || error === undefined) return null;
  if (isSubmitInProgress(error)) {
    return "We are already sending this one. Give it a moment and refresh — sending it twice would ask the same professionals twice.";
  }
  if (isRequirementExpired(error)) {
    return "The date you needed this by has passed, so we have closed it. Start a new request with a later date.";
  }
  if (isLifecycleUnsupported(error)) {
    return "We do not cover this kind of request yet. Nothing has been sent and nothing is charged.";
  }
  return describeError(error, "mutation").message;
}

function FlowNotices({
  writeError,
  choosePlanError,
  chooseVisitSlotsError,
  submitError,
}: {
  writeError: unknown;
  choosePlanError?: unknown;
  chooseVisitSlotsError?: unknown;
  submitError?: string | null;
}) {
  // These sit at the top of the step; the button that brought them on is docked below it.
  const failure = writeError ?? choosePlanError ?? chooseVisitSlotsError ?? submitError ?? null;
  const showFirstError = useShowFirstError();
  useEffect(() => {
    if (failure) showFirstError();
  }, [failure, showFirstError]);

  return (
    <ErrorAnchor active={Boolean(failure)} className="gap-3">
      {writeError !== null && writeError !== undefined ? (
        <ErrorState
          title="We could not save that"
          message={
            isLifecycleUnsupported(writeError)
              ? "We do not take requests for this service yet. Nothing you entered has been sent."
              : describeError(writeError, "mutation").message
          }
          severity="error"
          inline
        />
      ) : null}
      {choosePlanError !== null && choosePlanError !== undefined ? (
        <ErrorState
          title="We could not save that choice"
          message={describeError(choosePlanError, "mutation").message}
          severity="error"
          inline
        />
      ) : null}
      {chooseVisitSlotsError !== null && chooseVisitSlotsError !== undefined ? (
        <ErrorState
          title="We could not save those visit times"
          message={describeError(chooseVisitSlotsError, "mutation").message}
          severity="error"
          inline
        />
      ) : null}
      {submitError !== null && submitError !== undefined ? (
        <ErrorState title="We could not send that" message={submitError} severity="error" inline />
      ) : null}
    </ErrorAnchor>
  );
}

function RequestFlow({
  service,
  variant,
  initialSelection,
  onRefreshService,
}: {
  service: ServiceDetail;
  variant: RequirementVariant;
  initialSelection: string | null;
  onRefreshService: () => Promise<void>;
}) {
  const router = useRouter();

  // The brief, read off the catalogue — never off the service's name or slug.
  const questions = useMemo(
    () => selectionOnlyQuestionSet(service.slug, toQuestionSet(variant)).questions,
    [service.slug, variant],
  );
  const brief = useMemo(() => eventBriefShape(questions), [questions]);
  const screens = useMemo(() => activeScreens(questions), [questions]);
  // `?selected_service=` from the catalogue answers a one-question brief (the fit-out picker),
  // as on the web. A value that is not one of its options is ignored, never stored.
  const initialAnswer = useMemo(() => {
    const question = serviceQuestionOf(questions);
    if (question === null || initialSelection === null) return null;
    const offered = (question.options ?? []).some((option) => option.value === initialSelection);
    return offered ? { code: question.code, value: initialSelection } : null;
  }, [initialSelection, questions]);
  // Visit-first is the A5 shape: a pro visits, measures and quotes, so the date is the visit
  // date and there is no flexibility band or deadline to ask. Events keep their own wording.
  const visitFirst = variant.fulfilment_archetype === "A5_CUSTOM_PROJECT" && !brief.isEvent;
  const singleDate = brief.isEvent || visitFirst;

  const [screen, setScreen] = useState<Screen>(() => firstScreen(screens));
  const [answers, setAnswers] = useState<Record<string, unknown>>(() => ({
    ...defaultAnswers(questions),
    ...(initialAnswer === null ? {} : { [initialAnswer.code]: initialAnswer.value }),
  }));
  const [chosenAddressId, setChosenAddressId] = useState<string | null>(null);
  const [requestedStart, setRequestedStart] = useState<string | null>(null);
  const [flexibilityDays, setFlexibilityDays] = useState(0);
  const [serviceBy, setServiceBy] = useState<string | null>(null);
  const [requirementId, setRequirementId] = useState<string | null>(null);
  const [archetype, setArchetype] = useState<RequirementArchetype | null>(null);
  const [pendingPlanSize, setPendingPlanSize] = useState<number | null>(null);
  const [visitSlotOverrides, setVisitSlotOverrides] = useState<{
    requirementId: string | null;
    startsByIndex: Readonly<Record<number, string>>;
  }>({ requirementId: null, startsByIndex: {} });
  const [isPreparingSubmit, setIsPreparingSubmit] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [addressSignal, setAddressSignal] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  /** Set once the Customer changes anything, so a resumed draft never overwrites it. */
  const [touched, setTouched] = useState(initialAnswer !== null);
  const initialAnswerSaved = useRef(false);

  const addressesQuery = useAddresses();
  const addresses = useMemo(() => addressesQuery.data ?? [], [addressesQuery.data]);
  // The web's rule: the chosen address while it exists, else the default, else the first.
  const addressId = preferredAddressId(addresses, chosenAddressId);
  // Django's own answer for the chosen address. Only a clear "no" stops the Customer; while it is
  // loading, or if it cannot be read, the submit command still re-checks it.
  const chosenPostalCode =
    addresses.find((address) => address.id === addressId)?.postal_code ?? null;
  const serviceability = useServiceability({
    postalCode: chosenPostalCode,
    serviceVariantId: variant.id,
  });
  const addressNotCovered = serviceability.data?.is_serviceable === false;

  const createRequirement = useCreateRequirement();
  const saveRequirement = useSaveRequirement();
  const submitRequirement = useSubmitRequirement();
  const requestsQuery = useMyRequests(requirementId === null);
  const resumableRequirementId =
    requirementId ?? existingDraftId(requestsQuery.data ?? [], service.slug);
  const record = useRequirement(resumableRequirementId);

  const isA5 = archetype === "A5_CUSTOM_PROJECT";
  const planQuery = useVisitPlan(requirementId, isA5);
  const choosePlan = useChooseVisitPlan();
  const chooseVisitSlots = useChooseCustomerVisitSlots();
  const visitSlotGridQuery = useCustomerVisitSlotGrid(
    requirementId,
    isA5 && screen === "visits_send",
  );

  const planState = planQuery.data ?? null;
  const savedPlanSize = planState?.plan?.plan_size ?? null;
  const planTiers = useMemo(
    () => toPlanTierViews(planState?.available_tiers ?? []),
    [planState?.available_tiers],
  );
  const chosenPlanSize =
    pendingPlanSize !== null && pendingPlanSize !== savedPlanSize
      ? pendingPlanSize
      : (savedPlanSize ?? defaultPlanSize(planTiers));
  const chosenPlanPrice =
    planTiers.find((tier) => tier.planSize === chosenPlanSize)?.priceLabel ?? null;
  const visitSlotGrid = useMemo(
    () =>
      visitSlotGridQuery.data === undefined
        ? null
        : readCustomerVisitSlotGrid(visitSlotGridQuery.data),
    [visitSlotGridQuery.data],
  );
  const currentSlotOverrides =
    visitSlotOverrides.requirementId === requirementId ? visitSlotOverrides.startsByIndex : {};
  const selectedVisitStarts: readonly (string | null)[] =
    chosenPlanSize === null
      ? []
      : Array.from({ length: chosenPlanSize }, (_, index) => {
          const overridden = currentSlotOverrides[index];
          if (overridden !== undefined) return overridden;
          return (
            planState?.plan?.shares.find((share) => share.position === index + 1)
              ?.requested_start ?? null
          );
        });
  const selectedVisitSlotTokens = tokensForCustomerVisitSelection(
    visitSlotGrid,
    selectedVisitStarts,
    chosenPlanSize,
  );

  // An open request for the same work at the same place and day is reopened rather than sent
  // twice — the web's behaviour.
  const duplicatesQuery = useProbableDuplicates(
    addressId !== null && requestedStart !== null
      ? {
          addressId,
          requestedStart: startOfLocalDay(requestedStart),
          variantId: variant.id,
        }
      : null,
  );
  const requestToReopen =
    (duplicatesQuery.data ?? []).find(
      (duplicate) => duplicate.mergeable && duplicate.id !== requirementId,
    ) ?? null;

  useEffect(() => {
    if (requestToReopen === null) return;
    router.replace(`/requests/${requestToReopen.id}` as never);
  }, [requestToReopen, router]);

  // Resume this Customer's open draft for the service, as the web does: a draft already sent
  // opens its request; an editable one fills the screen unless the Customer has started.
  const resumable = requirementId === null ? (record.data ?? null) : null;

  useEffect(() => {
    if (resumable === null || resumable.status === "DRAFT") return;
    router.replace(`/requests/${resumable.id}` as never);
  }, [resumable, router]);

  // Adopted during render — React's pattern for state derived from a newly arrived value — so
  // the screen never paints the empty brief first. Runs once: afterwards the draft is ours.
  if (resumable !== null && resumable.status === "DRAFT") {
    setRequirementId(resumable.id);
    setArchetype(toArchetype(resumable));
    if (!touched) {
      const intent = toDraftIntent(resumable);
      setAnswers((current) => ({ ...current, ...intent.answers }));
      if (intent.addressId !== null) setChosenAddressId(intent.addressId);
      // A remembered date that has passed is left for the Customer to pick again.
      if (
        intent.requestedStart !== null &&
        isServiceDateUsable(intent.requestedStart, toIsoDate(new Date()))
      ) {
        setRequestedStart(intent.requestedStart);
      }
      if (!singleDate) {
        setFlexibilityDays(intent.flexibilityDays);
        setServiceBy(intent.serviceBy);
      }
    }
  }

  async function saveAnswers(
    nextAnswers: Record<string, unknown> = answers,
  ): Promise<PreparedDraft | null> {
    try {
      let targetId = requirementId ?? existingDraftId(requestsQuery.data ?? [], service.slug);
      if (targetId === null && requestsQuery.isPending) {
        const lookup = await requestsQuery.refetch();
        targetId = existingDraftId(lookup.data ?? [], service.slug);
      }
      let draft: RequirementDraft;
      if (targetId === null) {
        draft = await createRequirement.mutateAsync({
          variantId: variant.id,
          answers: nextAnswers,
          language: "en-IN",
        });
      } else {
        try {
          draft = await saveRequirement.mutateAsync({
            requirementId: targetId,
            answers: nextAnswers,
          });
        } catch (saveError) {
          // Only a remembered draft that is gone (404) or already sent (409) is replaced. A bad
          // answer or a network failure must reach the Customer instead of quietly opening a
          // second request.
          if (!isDraftUnusable(saveError)) throw saveError;
          draft = await createRequirement.mutateAsync({
            variantId: variant.id,
            answers: nextAnswers,
            language: "en-IN",
          });
        }
      }
      const draftArchetype = toArchetype(draft);
      setRequirementId(draft.id);
      setArchetype(draftArchetype);
      return { requirementId: draft.id, isA5: draftArchetype === "A5_CUSTOM_PROJECT" };
    } catch {
      // Shown by the notices, from the mutation's own error.
      return null;
    }
  }

  async function savePlaceAndDates(targetId: string): Promise<boolean> {
    const input = toPlaceAndDateSaveInput({
      requirementId: targetId,
      addressId,
      requestedStart,
      flexibilityDays,
      serviceBy,
    });
    if (input === null) return false;
    try {
      await saveRequirement.mutateAsync(input);
      return true;
    } catch {
      return false;
    }
  }

  // A brief answered by `?selected_service=` is saved and moves on to "Where and when", as on
  // the web. The save is the only work here; the answer itself is already in state.
  useEffect(() => {
    if (initialAnswer === null || initialAnswerSaved.current) return;
    initialAnswerSaved.current = true;
    void (async () => {
      if ((await saveAnswers()) !== null) setScreen("where_when");
    })();
    // Runs once, on the first render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialAnswer]);

  const submitted = submitRequirement.data;
  if (submitted !== undefined) {
    return (
      <RequirementSent
        requirementId={submitted.id}
        isFree={submitted.is_free}
        quoteDeadlineAt={submitted.quote_delivery_deadline_at}
        onFollowRequest={() => router.replace(`/requests/${submitted.id}` as never)}
        onBrowse={() => router.replace("/catalog" as never)}
      />
    );
  }

  const whatComplete = requiredAnswered(brief.whatQuestions, answers);
  const setupAccessQuestion = brief.setupAccessQuestion;
  const whereComplete =
    addressId !== null &&
    !addressNotCovered &&
    requestedStart !== null &&
    (setupAccessQuestion === null ||
      !setupAccessQuestion.required ||
      isAnswered(answers[setupAccessQuestion.code]));
  const needsVisitPlan = isA5 && chosenPlanSize === null;
  const needsVisitTimes = isA5 && chosenPlanSize !== null && selectedVisitSlotTokens === null;
  const canSend =
    requirementId !== null && whatComplete && whereComplete && !needsVisitPlan && !needsVisitTimes;

  const isWriting = createRequirement.isPending || saveRequirement.isPending;
  const isSending =
    isPreparingSubmit ||
    submitRequirement.isPending ||
    choosePlan.isPending ||
    chooseVisitSlots.isPending;
  const isFinal = screen === "visits_send";
  // Only the action visible on the current screen may busy its button.
  const isSaving = isFinal ? isWriting || isSending : isWriting;

  function markTouched() {
    if (!touched) setTouched(true);
  }

  function answer(code: string, value: unknown) {
    markTouched();
    setAnswers((current) => ({ ...current, [code]: value }));
  }

  function goBack() {
    const previous = previousScreen(screen, screens);
    if (previous !== null) {
      setScreen(previous);
    } else if (router.canGoBack()) {
      router.back();
    } else {
      router.push("/catalog" as never);
    }
  }

  async function handleAdvance() {
    markTouched();
    setProblem(null);
    if (screen === "what") {
      if (!whatComplete) return;
      if ((await saveAnswers()) === null) return;
      setScreen(nextScreen(screen, screens) ?? screen);
    } else if (screen === "where_when") {
      if (!whereComplete) return;
      let targetId = requirementId;
      if (targetId === null) {
        const prepared = await saveAnswers();
        if (prepared === null) return;
        targetId = prepared.requirementId;
      }
      if (await savePlaceAndDates(targetId)) setScreen("visits_send");
    }
  }

  async function handleSubmit() {
    if (!canSend || isWriting || isSending) return;
    submitRequirement.reset();
    chooseVisitSlots.reset();
    setProblem(null);
    setIsPreparingSubmit(true);
    try {
      const prepared = await prepareRequirementForSubmit({
        saveAnswers: () => saveAnswers(),
        savePlaceAndDates,
        onPlaceAndDateFailure: () => setScreen("where_when"),
      });
      if (prepared === null) return;

      const selectedStarts = selectedVisitStarts.filter(
        (startsAt): startsAt is string => startsAt !== null,
      );
      if (prepared.isA5 && (chosenPlanSize === null || selectedStarts.length !== chosenPlanSize)) {
        return;
      }

      await persistVisitPlanSelectionForSubmit({
        isA5: prepared.isA5,
        requirementId: prepared.requirementId,
        selectedPlanSize: chosenPlanSize,
        savedPlanSize,
        choose: (input) => choosePlan.mutateAsync(input),
      });
      setPendingPlanSize(null);

      if (prepared.isA5 && chosenPlanSize !== null) {
        await persistCustomerVisitSlotsForSubmit({
          requirementId: prepared.requirementId,
          planSize: chosenPlanSize,
          selectedStarts,
          refreshGrid: async () => {
            const refreshed = await visitSlotGridQuery.refetch();
            if (refreshed.isError) throw refreshed.error;
            return refreshed.data ?? null;
          },
          choose: (input) => chooseVisitSlots.mutateAsync(input),
        });
      }

      await submitRequirement.mutateAsync({
        requirementId: prepared.requirementId,
        allowDuplicate: false,
      });
    } catch (error) {
      // A refused write is shown from its own mutation. Anything else — a visit time that went
      // while the Customer looked at it — is said here rather than swallowed.
      if (!(error instanceof ApiRequestError)) {
        setProblem(
          error instanceof Error ? error.message : "Something went wrong. Please try again.",
        );
      }
    } finally {
      setIsPreparingSubmit(false);
    }
  }

  async function handleRefresh() {
    setRefreshing(true);
    await Promise.all([
      onRefreshService(),
      addressesQuery.refetch(),
      ...(isA5 && requirementId !== null ? [planQuery.refetch()] : []),
      ...(isA5 && isFinal ? [visitSlotGridQuery.refetch()] : []),
    ]);
    setRefreshing(false);
  }

  const addressLine = addressSummaryLine(addresses, addressId);
  const setupAccessControl =
    setupAccessQuestion === null
      ? null
      : {
          question: setupAccessQuestion,
          value:
            typeof answers[setupAccessQuestion.code] === "string"
              ? (answers[setupAccessQuestion.code] as string)
              : null,
          onChange: (value: string) => answer(setupAccessQuestion.code, value),
        };

  return (
    <WizardShell
      title={service.name}
      step={stepNumber(screens, screen)}
      total={screens.length}
      onBack={goBack}
      onContinue={() => {
        if (isFinal) {
          void handleSubmit();
        } else {
          void handleAdvance();
        }
      }}
      canContinue={isFinal ? canSend : screen === "what" ? whatComplete : whereComplete}
      isSaving={isSaving}
      continueLabel={isFinal ? "Send a request" : "Continue →"}
      reassurance={isFinal ? sendReassurance(chosenPlanPrice) : undefined}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => void handleRefresh()}
          colors={[COLOR_TOKENS.action]}
          tintColor={COLOR_TOKENS.action}
        />
      }
    >
      <FlowNotices
        writeError={createRequirement.error ?? saveRequirement.error ?? null}
        choosePlanError={choosePlan.error}
        chooseVisitSlotsError={chooseVisitSlots.error}
        submitError={problem ?? submitFailureCopy(submitRequirement.error)}
      />

      {screen === "what" ? (
        <WhatScreen questions={brief.whatQuestions} answers={answers} onAnswer={answer} />
      ) : screen === "where_when" ? (
        <WhereWhenScreen
          addressLine={addressLine}
          onOpenAddress={() => setAddressSignal((signal) => signal + 1)}
          addressPicker={
            <CrewAddressPicker
              variantId={variant.id}
              presentation="none"
              selectedAddressId={addressId}
              openSignal={addressSignal}
              onSelect={(id) => {
                markTouched();
                setChosenAddressId(id);
              }}
            />
          }
          requestedStart={requestedStart}
          onRequestedStart={(isoDate) => {
            markTouched();
            setRequestedStart(isoDate);
          }}
          flexibilityDays={flexibilityDays}
          onFlexibilityDays={(days) => {
            markTouched();
            setFlexibilityDays(days);
          }}
          serviceBy={serviceBy}
          onServiceBy={(isoDate) => {
            markTouched();
            setServiceBy(isoDate);
          }}
          eventMode={brief.isEvent}
          visitFirst={visitFirst}
          setupAccess={setupAccessControl}
        />
      ) : (
        <VisitsSendScreen
          serviceName={service.name}
          questions={questions}
          answers={answers}
          addressLine={addressLine}
          requestedStart={requestedStart}
          flexibilityDays={flexibilityDays}
          serviceBy={serviceBy}
          eventMode={brief.isEvent}
          visitFirst={visitFirst}
          visitPlanChooser={
            isA5 && requirementId !== null ? (
              planQuery.isError ? (
                <ErrorState
                  inline
                  title="We could not load the visit plans"
                  message={describeError(planQuery.error).message}
                  actionLabel="Try again"
                  onAction={() => void planQuery.refetch()}
                />
              ) : (
                <VisitPlanChooser
                  tiers={planTiers}
                  value={chosenPlanSize}
                  onChange={(planSize) => {
                    choosePlan.reset();
                    setPendingPlanSize(planSize);
                  }}
                  isLoading={planQuery.isPending}
                />
              )
            ) : undefined
          }
          visitSlotChooser={
            isA5 && requirementId !== null ? (
              <CustomerVisitSlotChooser
                planSize={chosenPlanSize}
                grid={visitSlotGrid}
                selectedStarts={selectedVisitStarts}
                onChange={(visitIndex, startsAt) => {
                  chooseVisitSlots.reset();
                  setProblem(null);
                  setVisitSlotOverrides((current) => ({
                    requirementId,
                    startsByIndex: {
                      ...(current.requirementId === requirementId ? current.startsByIndex : {}),
                      [visitIndex]: startsAt,
                    },
                  }));
                }}
                isLoading={visitSlotGridQuery.isPending}
                error={visitSlotGridQuery.error}
                onRetry={() => void visitSlotGridQuery.refetch()}
              />
            ) : undefined
          }
        />
      )}
    </WizardShell>
  );
}
