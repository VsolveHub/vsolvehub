// C20 the receipt and C21 rating the driver.
import { COLOR_TOKENS, FluidTextInput, formatMoney } from "@vsolve/mobile-ui";
import { describeError } from "@vsolve/query/native";
import { useRouter } from "expo-router";
import { Check, Share2, Star } from "lucide-react-native";
import { useState } from "react";
import { Share, View } from "react-native";

import { MainButton, BottomSheet as Sheet, StarPicker } from "@/features/pickup-drop";

import { useRateDriver } from "./api";
import { BookingSummary, PriceCard, priceRows } from "./booking-parts";
import { Line, LinkButton, Note, Page, Panel, PersonRow, Result, useOpenings } from "./kit";
import { moment, routeTitle, type SharedBooking } from "./model";
import { BOOKINGS_PATH, bookingPath, disputePath } from "./routes";

function receiptText(booking: SharedBooking): string {
  return [
    `VSolve shared trip receipt · ${booking.code}`,
    routeTitle(booking.start.town, booking.end.town),
    moment(booking.start.planned_at),
    ...priceRows(booking).map((row) => `${row.label}: ${formatMoney(row.paise)}`),
    ...(booking.coupon_discount_paise ? [`Coupon: −${formatMoney(booking.coupon_discount_paise)}`] : []),
    ...(booking.coin_discount_paise ? [`V Coins: −${formatMoney(booking.coin_discount_paise)}`] : []),
    `Paid: ${formatMoney(booking.paid_paise)}`,
  ].join("\n");
}

function Rate({ booking, open, onClose }: { booking: SharedBooking; open: boolean; onClose: () => void }) {
  const router = useRouter();
  const rate = useRateDriver(booking.id);
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState("");
  const done = rate.isSuccess;
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title="Rate your ride"
      footer={
        done ? (
          <MainButton
            onPress={() => {
              onClose();
              router.replace(BOOKINGS_PATH as never);
            }}
          >
            Your bookings
          </MainButton>
        ) : (
          <MainButton disabled={!stars} loading={rate.isPending} onPress={() => rate.mutate({ stars, comment: comment.trim() })}>
            Submit rating
          </MainButton>
        )
      }
    >
      {done ? (
        <View className="pb-3">
          <Result icon={Check} title="Thank you" detail="Your rating has been saved." />
        </View>
      ) : (
        <View className="gap-4 pb-3">
          <Panel>
            <PersonRow person={booking.driver} />
            <View className="flex-row flex-wrap items-center justify-between">
              <StarPicker label="Stars" stars={stars} onChange={setStars} describe={(value) => `${value} ${value === 1 ? "star" : "stars"}`} />
              <LinkButton
                danger
                label="Report"
                onPress={() => {
                  onClose();
                  router.push(bookingPath(booking.id, "help") as never);
                }}
              />
            </View>
          </Panel>
          <FluidTextInput
            accessibilityLabel="Comment"
            value={comment}
            onChangeText={setComment}
            maxLength={300}
            multiline
            placeholder="Add a comment (optional)"
            placeholderTextColor={COLOR_TOKENS.textMuted}
            textAlignVertical="top"
            className="min-h-20 rounded-[16px] border border-line bg-surface p-3 text-base text-text"
          />
          {rate.isError ? <Note tone="danger">{describeError(rate.error, "mutation").message}</Note> : null}
        </View>
      )}
    </Sheet>
  );
}

export function CompletedPage({ booking }: { booking: SharedBooking }) {
  const [rating, setRating] = useState(false);
  const rateKey = useOpenings(rating);
  const router = useRouter();
  return (
    <Page
      title="Trip receipt"
      backTo={BOOKINGS_PATH}
      bookingId={booking.id}
      footer={
        booking.can_rate ? (
          <MainButton icon={<Star size={18} color={COLOR_TOKENS.actionText} />} onPress={() => setRating(true)}>
            Rate your driver
          </MainButton>
        ) : (
          <MainButton onPress={() => router.replace(BOOKINGS_PATH as never)}>
            Your bookings
          </MainButton>
        )
      }
    >
      <Result icon={Check} title="Trip completed" detail={routeTitle(booking.start.town, booking.end.town)} />
      <BookingSummary booking={booking} />
      <PriceCard booking={booking} />
      <Panel>
        <Line label="Reference" value={booking.code} />
        <LinkButton
          label="Share receipt"
          icon={Share2}
          onPress={() => void Share.share({ message: receiptText(booking) }).catch(() => undefined)}
        />
      </Panel>
      {booking.dispute ? (
        <Note>{`Dispute ${booking.dispute.code} · ${booking.dispute.status === "OPEN" ? "being looked at" : booking.dispute.status === "REFUNDED" ? "refunded" : "charge kept"}`}</Note>
      ) : booking.can_dispute ? (
        <LinkButton label="Dispute a charge" onPress={() => router.push(disputePath(booking.id) as never)} />
      ) : null}
      <Rate key={rateKey} booking={booking} open={rating} onClose={() => setRating(false)} />
    </Page>
  );
}
