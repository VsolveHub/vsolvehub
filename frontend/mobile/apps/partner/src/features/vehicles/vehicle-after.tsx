// P36, P37 and P39: after the rental.
import { getApiClient } from "@vsolve/mobile-core";
import {
  ErrorAnchor,
  ErrorState,
  Field,
  PALETTE,
  Text,
  Textarea,
  formatMoney,
  useScrollToError,
  useT,
  useTranslator,
} from "@vsolve/mobile-ui";
import { shortDay } from "@vsolve/query/day-calendar";
import { friendlyErrorMessage } from "@vsolve/query/native";
import { partnerBookingPath, partnerMoment } from "@vsolve/query/partner-vehicle-booking";
import { usePartnerRental } from "@vsolve/query/partner-vehicle-booking-api";
import {
  FINE_KINDS,
  PARTNER_REVIEWS_PATH,
  fineDays,
  fineKey,
  fineStatusKey,
  partnerFinePath,
  typedTime,
  type PartnerAfter,
  type PublicReview,
  type Score,
} from "@vsolve/query/vehicle-after";
import {
  useFineForm,
  usePartnerAfter,
  usePartnerReviews,
  useRateCustomer,
  useReplyToReview,
} from "@vsolve/query/vehicle-after-api";
import { VEHICLES_PATH } from "@vsolve/query/vehicle-listing";
import { usePartnerVehicles } from "@vsolve/query/vehicle-listing-api";
import { EVIDENCE_SLOTS } from "@vsolve/query/vehicle-return-api";
import { useRouter } from "expo-router";
import { Check, MessageCircle, ReceiptText, Star } from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";

import { TripCard } from "./booking-parts";
import { EvidencePhotos } from "./condition-photo-grid";
import {
  Action,
  AmountLine,
  Between,
  Choices,
  EmptyList,
  Grid,
  Half,
  LoadingCards,
  Note,
  Outline,
  Pair,
  Panel,
  PanelTitle,
  PickBox,
  Result,
  Rule,
  Small,
  StateTag,
  TextAction,
  TextBox,
  VehicleFailed,
  VehicleLoading,
  VehicleScreen,
  VehicleSheet,
} from "./vehicle-kit";
import { VehicleSections } from "./vehicle-sections";

const FIVE = [1, 2, 3, 4, 5] as const;

const OneStar = ({ on, size }: { on: boolean; size: number }) => (
  <Star
    size={size}
    strokeWidth={1.85}
    color={on ? PALETTE.signal[500] : PALETTE.warm[400]}
    fill={on ? PALETTE.signal[500] : "none"}
  />
);

/** Stars to read. */
function Stars({ score, size = 16 }: { score: number; size?: number }) {
  const t = useT();
  return (
    <View accessible accessibilityLabel={t("vehicles.after.reviews.stars", { score })} className="flex-row">
      {FIVE.map((value) => (
        <OneStar key={value} on={value <= score} size={size} />
      ))}
    </View>
  );
}

/** Stars to give. */
function GiveStars({ label, score, onScore }: { label: string; score: number; onScore: (score: number) => void }) {
  const t = useT();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} className="flex-row">
      {FIVE.map((value) => (
        <Pressable
          key={value}
          accessibilityRole="radio"
          accessibilityLabel={t("vehicles.after.done.star", { score: value })}
          accessibilityState={{ checked: score === value }}
          onPress={() => onScore(value)}
          className="size-11 items-center justify-center active:opacity-70"
        >
          <OneStar on={value <= score} size={30} />
        </Pressable>
      ))}
    </View>
  );
}

// P37 -----------------------------------------------------------------------------------------

/** The fines already sent, and the way to add one while there is still time. */
export function RentalFines({ bookingId }: { bookingId: string }) {
  const t = useT();
  const { locale } = useTranslator();
  const router = useRouter();
  const data = usePartnerAfter(getApiClient(), bookingId).data;
  if (!data) return null;
  return (
    <>
      {data.fines.length > 0 ? (
        <Panel>
          <PanelTitle>{t("vehicles.after.done.fines")}</PanelTitle>
          {data.fines.map((fine) => (
            <View key={fine.id} className="border-t border-line pt-3">
              <AmountLine label={t(fineKey(fine.kind))} value={formatMoney(fine.amount_paise)} />
              <Small>{`${partnerMoment(fine.occurred_at, locale)} · ${fine.place}`}</Small>
              <Small>{t(fineStatusKey(fine.status))}</Small>
            </View>
          ))}
        </Panel>
      ) : null}
      {data.can_add_fine ? (
        <TextAction
          icon={ReceiptText}
          label={t("vehicles.after.done.addFine")}
          onPress={() => router.push(partnerFinePath(bookingId) as never)}
        />
      ) : null}
    </>
  );
}

function RateCustomer({ bookingId, data }: { bookingId: string; data: PartnerAfter }) {
  const t = useT();
  const rate = useRateCustomer(getApiClient(), bookingId);
  const [score, setScore] = useState(0);
  if (!data.can_rate_customer && !data.customer_score) return null;
  const title = t("vehicles.after.done.rate", { name: data.customer_name });
  return (
    <Panel>
      <PanelTitle>{title}</PanelTitle>
      {data.customer_score ? (
        <Stars score={data.customer_score} size={30} />
      ) : (
        <>
          <GiveStars label={title} score={score} onScore={setScore} />
          {/* A rating is given once, so a slip of the finger must not send it. */}
          {score > 0 ? (
            <Outline label={t("vehicles.v3.sendRating")} busy={rate.isPending} onPress={() => rate.mutate(score)} />
          ) : null}
        </>
      )}
      {rate.isError ? (
        <Note tone="danger" alert>
          {friendlyErrorMessage(rate.error, t("vehicles.nothingChanged"))}
        </Note>
      ) : null}
    </Panel>
  );
}

/** What is left to see and do once the deposit is settled. */
export function AfterRental({
  bookingId,
  vehicle,
  lines,
}: {
  bookingId: string;
  vehicle?: ReactNode;
  /** More to say about the money. */
  lines?: ReactNode;
}) {
  const t = useT();
  const { locale } = useTranslator();
  const data = usePartnerAfter(getApiClient(), bookingId).data;
  if (!data) return <LoadingCards label={t("vehicles.return.loading")} />;
  return (
    <>
      {data.completed ? (
        <Result
          icon={Check}
          title={t("vehicles.v3.youEarned", { amount: formatMoney(data.earned_paise) })}
          {...(data.payable_at
            ? { detail: t("vehicles.v3.payoutOn", { when: partnerMoment(data.payable_at, locale).split(", ")[0] ?? "" }) }
            : {})}
        />
      ) : null}
      <Panel>
        {vehicle}
        {vehicle ? <Rule /> : null}
        <AmountLine label={t("vehicles.after.done.deposit")} value={formatMoney(data.deposit_returned_paise)} />
        {lines}
        <AmountLine
          label={t("vehicles.after.done.listing")}
          end={
            <StateTag
              tone={data.listing_live ? "success" : "neutral"}
              label={t(data.listing_live ? "vehicles.after.done.live" : "vehicles.after.done.notLive")}
            />
          }
        />
      </Panel>
      <RateCustomer bookingId={bookingId} data={data} />
      <RentalFines bookingId={bookingId} />
    </>
  );
}

// P36 -----------------------------------------------------------------------------------------

export function VehicleFinePage({ bookingId }: { bookingId: string }) {
  const t = useT();
  const router = useRouter();
  const rental = usePartnerRental(getApiClient(), bookingId).data;
  const query = usePartnerAfter(getApiClient(), bookingId);
  const data = query.data;
  const scroll = useScrollToError();
  const fine = useFineForm(getApiClient(), bookingId, data);
  const title = t("vehicles.after.add.title");
  if (!data) {
    return query.error ? (
      <VehicleFailed
        title={title}
        heading={t("vehicles.return.loadFailed")}
        error={query.error}
        onRetry={() => void query.refetch()}
      />
    ) : (
      <VehicleLoading title={title} label={t("vehicles.return.loading")} />
    );
  }
  const problem = (name: (typeof fine.problems)[number]) =>
    fine.problems.includes(name) ? t(`vehicles.after.add.error.${name}`) : undefined;
  const done = () => router.replace(partnerBookingPath(bookingId) as never);
  const outside = problem("outside");
  return (
    <VehicleScreen
      title={title}
      errorScroll={scroll}
      footer={
        data.can_add_fine ? (
          <Action
            label={t("vehicles.after.add.send")}
            disabled={fine.sending}
            busy={fine.saving.isPending}
            onPress={() => {
              if (!fine.send(done)) scroll.showFirstError();
            }}
          />
        ) : (
          <Action label={t("vehicles.booking.view")} onPress={done} />
        )
      }
    >
      {rental ? <TripCard rental={rental} /> : null}
      {data.can_add_fine ? (
        <>
          <Panel>
            <Choices
              equal
              label={t("vehicles.after.add.kind")}
              options={FINE_KINDS.map((kind) => ({ value: kind, label: t(fineKey(kind)) }))}
              value={fine.form.kind}
              onChange={(kind) => fine.change({ kind })}
            />
            <ErrorAnchor>
              <Grid>
                <Half>
                  <Field label={t("vehicles.after.add.date")} showOptional={false} error={problem("date")}>
                    <PickBox
                      value={fine.form.date}
                      options={[
                        { value: "", label: t("vehicles.after.add.chooseDate") },
                        ...fineDays(data).map((day) => ({ value: day, label: shortDay(day) })),
                      ]}
                      onChange={(event) => fine.change({ date: event.target.value })}
                    />
                  </Field>
                </Half>
                <Half>
                  <Field label={t("vehicles.v3.time")} showOptional={false}>
                    <TextBox
                      keyboardType="number-pad"
                      autoComplete="off"
                      maxLength={5}
                      placeholder="14:20"
                      accessibilityLabel={t("vehicles.after.add.time")}
                      value={fine.form.time}
                      onChangeText={(time) => fine.change({ time: typedTime(time) })}
                    />
                  </Field>
                </Half>
              </Grid>
            </ErrorAnchor>
            <ErrorAnchor>
              <Field label={t("vehicles.after.add.place")} showOptional={false} error={problem("place")}>
                <TextBox maxLength={160} value={fine.form.place} onChangeText={(place) => fine.change({ place })} />
              </Field>
            </ErrorAnchor>
            <ErrorAnchor>
              <Field label={t("vehicles.return.amount")} showOptional={false} error={problem("amount")}>
                <TextBox
                  keyboardType="decimal-pad"
                  autoComplete="off"
                  maxLength={10}
                  value={fine.form.amount}
                  onChangeText={(amount) => fine.change({ amount })}
                />
              </Field>
            </ErrorAnchor>
          </Panel>
          <EvidencePhotos
            box={{
              icon: ReceiptText,
              title: t("vehicles.v3.addProof"),
              detail: t("vehicles.v3.proofOf"),
            }}
            slots={EVIDENCE_SLOTS}
            photos={fine.photos}
            add={fine.add}
            refuse={fine.refuse}
          />
          {problem("photo") ? (
            <ErrorAnchor>
              <Note tone="danger" alert>
                {problem("photo")}
              </Note>
            </ErrorAnchor>
          ) : null}
          {outside ? (
            <ErrorAnchor>
              <Note tone="danger" alert>
                {outside}
              </Note>
            </ErrorAnchor>
          ) : (
            <Note>{t("vehicles.after.add.rule")}</Note>
          )}
        </>
      ) : (
        <Note tone="warning">{t("vehicles.after.add.closed")}</Note>
      )}
      {fine.saving.isError ? (
        <Note tone="danger" alert>
          {friendlyErrorMessage(fine.saving.error, t("vehicles.nothingChanged"))}
        </Note>
      ) : null}
    </VehicleScreen>
  );
}

// P39 -----------------------------------------------------------------------------------------

/** The average, and how many gave each number of stars. */
function Breakdown({ score }: { score: Score }) {
  const t = useT();
  return (
    <View className="flex-row items-center gap-[22px]">
      <View className="items-center">
        <Text className="text-3xl font-extrabold tabular-nums tracking-[-1px] text-text">
          {score.average?.toFixed(1) ?? "–"}
        </Text>
        <Stars score={Math.round(score.average ?? 0)} />
        <Small>
          {t(score.count === 1 ? "vehicles.after.reviews.one" : "vehicles.after.reviews.count", {
            count: score.count,
          })}
        </Small>
      </View>
      <View className="flex-1 gap-1">
        {score.stars.map((count, at) => (
          <View
            key={at}
            accessible
            accessibilityLabel={`${t("vehicles.after.done.star", { score: 5 - at })}: ${count}`}
            className="flex-row items-center gap-2"
          >
            <Text className="w-2.5 text-xs font-medium text-text">{5 - at}</Text>
            <View className="h-[5px] flex-1 overflow-hidden rounded-full bg-warm-200">
              <View
                className="h-full rounded-full bg-action"
                style={{ width: `${score.count ? (100 * count) / score.count : 0}%` }}
              />
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

function Review({ review, onReply }: { review: PublicReview; onReply: () => void }) {
  const t = useT();
  const { locale } = useTranslator();
  return (
    <View className="gap-2 border-t border-line pt-3">
      <Between>
        <Pair title={review.name} detail={partnerMoment(review.created_at, locale).split(", ")[0]} />
        <Stars score={review.score} />
      </Between>
      {review.comment ? <Text className="text-sm leading-[21px] text-text">{review.comment}</Text> : null}
      {review.reply ? (
        <Note>{review.reply}</Note>
      ) : (
        <TextAction icon={MessageCircle} label={t("vehicles.after.reviews.reply")} onPress={onReply} />
      )}
    </View>
  );
}

function ReplySheet({ review, onClose }: { review: PublicReview; onClose: () => void }) {
  const t = useT();
  const send = useReplyToReview(getApiClient());
  const [reply, setReply] = useState("");
  return (
    <VehicleSheet
      open
      title={t("vehicles.after.reviews.reply")}
      onClose={() => {
        if (!send.isPending) onClose();
      }}
      footer={
        <Action
          label={t("vehicles.after.reviews.send")}
          disabled={reply.trim() === ""}
          busy={send.isPending}
          onPress={() => send.mutate({ reviewId: review.id, reply }, { onSuccess: onClose })}
        />
      }
    >
      <Between>
        <Pair title={review.name} detail={review.comment} />
        <Stars score={review.score} />
      </Between>
      <Field label={t("vehicles.after.reviews.replyLabel")} showOptional={false}>
        <Textarea maxLength={480} value={reply} onChangeText={setReply} />
      </Field>
      {send.isError ? (
        <Note tone="danger" alert>
          {friendlyErrorMessage(send.error, t("vehicles.nothingChanged"))}
        </Note>
      ) : null}
    </VehicleSheet>
  );
}

const outOfFive = (score: Score) => `${score.average?.toFixed(1) ?? "–"} / 5`;

export function VehicleReviewsPage() {
  const t = useT();
  const router = useRouter();
  const [vehicleId, setVehicleId] = useState("");
  const [answering, setAnswering] = useState<PublicReview | null>(null);
  const vehicles = usePartnerVehicles(getApiClient());
  const query = usePartnerReviews(getApiClient(), vehicleId);
  const data = query.data;
  return (
    <VehicleScreen
      aboveDock
      title={t("vehicles.v3.rentals")}
      refreshing={query.isRefetching}
      onRefresh={() => void query.refetch()}
    >
      <VehicleSections current={PARTNER_REVIEWS_PATH} />
      <Field label={t("vehicles.after.reviews.vehicle")} showOptional={false}>
        <PickBox
          value={vehicleId}
          options={[
            { value: "", label: t("vehicles.after.reviews.all") },
            ...(vehicles.data ?? []).map((vehicle) => ({ value: vehicle.id, label: vehicle.title })),
          ]}
          onChange={(event) => setVehicleId(event.target.value)}
        />
      </Field>
      {!data ? (
        query.error ? (
          <ErrorState
            title={t("vehicles.v3.reviewsFailed")}
            message={friendlyErrorMessage(query.error, t("vehicles.nothingChanged"))}
            actionLabel={t("vehicles.retry")}
            onAction={() => void query.refetch()}
          />
        ) : (
          <LoadingCards />
        )
      ) : data.reviews.length === 0 ? (
        <EmptyList icon={Star} title={t(vehicleId ? "vehicles.v3.noReviewsVehicle" : "vehicles.after.reviews.none")}>
          <Outline label={t("vehicles.booking.mine")} onPress={() => router.replace(VEHICLES_PATH as never)} />
        </EmptyList>
      ) : (
        <>
          <Panel>
            <Between>
              <Pair title={outOfFive(data.vehicle)} detail={t("vehicles.after.reviews.vehicle")} />
              <Pair title={outOfFive(data.partner)} detail={t("vehicles.after.reviews.partner")} />
            </Between>
            <Rule />
            <Breakdown score={data.vehicle} />
          </Panel>
          <Panel>
            <PanelTitle>{t("vehicles.v3.recentReviews")}</PanelTitle>
            {data.reviews.map((review) => (
              <Review key={review.id} review={review} onReply={() => setAnswering(review)} />
            ))}
          </Panel>
        </>
      )}
      {answering ? <ReplySheet key={answering.id} review={answering} onClose={() => setAnswering(null)} /> : null}
    </VehicleScreen>
  );
}
