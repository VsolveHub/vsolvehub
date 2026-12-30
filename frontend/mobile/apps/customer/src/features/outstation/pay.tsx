// C11 review & pay, with C14 for a payment that was not finished or is still being confirmed.
import { Button, COLOR_TOKENS, Skeleton, Text, formatMoney, useToast } from "@vsolve/mobile-ui";
import { getApiClient } from "@vsolve/mobile-core";
import {
  describeError,
  isPaymentPreviewChanged,
  usePaymentBox,
  usePaymentOffers,
  type PaymentBox,
  type PaymentReference,
} from "@vsolve/query/native";
import { useRouter } from "expo-router";
import { CalendarX, CircleAlert, Hourglass, LockKeyhole, TicketPercent } from "lucide-react-native";
import { useState } from "react";

import { CouponSheet } from "@/features/payment/view/pay-box";
import { useOpenPayment } from "@/features/self-drive/open-payment";
import { MainButton, BottomSheet as Sheet } from "@/features/pickup-drop";

import { startPayment, useSharedBooking } from "./api";
import { BookingSummary, PolicyCard, WithBooking, priceRows } from "./booking-parts";
import {
  Arrow,
  Line,
  LinkButton,
  Page,
  Panel,
  PersonRow,
  Result,
  Row,
  Rule,
  Small,
  StepBar,
  Toggle,
  useTimeLeft,
} from "./kit";
import { countdownText, groupText, type SharedBooking } from "./model";
import { BOOKINGS_PATH, bookingPath, ridePath } from "./routes";

const coins = (n: number) => n.toLocaleString("en-IN");

/** What brings the price down: a coupon, V Coins and the wallet. Every figure is the server's. */
function Savings({ box, reference, feePaise }: { box: PaymentBox; reference: PaymentReference; feePaise: number }) {
  const [open, setOpen] = useState(false);
  const offers = usePaymentOffers(getApiClient(), reference, true);
  const { preview, locked } = box;
  if (preview === null || locked) return null;
  const { coupon, coins: vCoins, wallet } = preview;
  const best = Math.max(0, ...(offers.data ?? []).map((offer) => offer.saving_paise));
  return (
    <Panel>
      {coupon ? (
        <Row
          icon={TicketPercent}
          title={coupon.code}
          detail={`You save ${formatMoney(coupon.discount_paise)}`}
          end={<LinkButton label="Remove" onPress={box.removeCoupon} />}
        />
      ) : (
        <Row
          icon={TicketPercent}
          title="Apply coupon"
          detail={best ? `Save up to ${formatMoney(best)}` : undefined}
          end={<Arrow />}
          onPress={() => setOpen(true)}
        />
      )}
      {vCoins.allowed && vCoins.usable_coins > 0 ? (
        <>
          <Rule />
          <Toggle
            label={`Use ${coins(vCoins.usable_coins)} V Coins`}
            detail={`Save ${formatMoney(vCoins.saving_paise)}`}
            on={box.useCoins}
            onChange={box.setUseCoins}
          />
        </>
      ) : null}
      {wallet.allowed && wallet.balance_paise > 0 ? (
        <>
          <Rule />
          <Toggle
            label="Use wallet"
            detail={
              box.useWallet && wallet.applied_paise > 0
                ? `Using ${formatMoney(wallet.applied_paise)}`
                : `Available ${formatMoney(wallet.balance_paise)}`
            }
            on={box.useWallet}
            onChange={box.setUseWallet}
          />
        </>
      ) : null}
      <Small>{`Combined savings are limited to the ${formatMoney(feePaise)} platform fee.`}</Small>
      <CouponSheet
        box={box}
        reference={reference}
        // Closes itself once the server accepts a code.
        open={open && coupon === null}
        onClose={() => {
          setOpen(false);
          // A code the server refused is not kept once the sheet is closed.
          if (preview.coupon_error) box.removeCoupon();
        }}
      />
    </Panel>
  );
}

/** The price line by line, down to what is left to pay. */
function ToPay({ box, booking }: { box: PaymentBox; booking: SharedBooking }) {
  const { preview } = box;
  if (preview === null) {
    if (!box.error) return <Skeleton className="h-40 w-full rounded-[20px]" />;
    return (
      <Panel>
        <Text accessibilityRole="alert" className="text-sm text-text-secondary">
          {describeError(box.error, "read").message}
        </Text>
        <Button variant="outline" onPress={() => void box.refetch()}>
          Try again
        </Button>
      </Panel>
    );
  }
  return (
    <Panel>
      {priceRows(booking).map((row) => (
        <Line key={row.label} label={row.label} value={formatMoney(row.paise)} />
      ))}
      {preview.coupon ? <Line label="Coupon" value={`−${formatMoney(preview.coupon.discount_paise)}`} /> : null}
      {preview.coins.discount_paise > 0 ? <Line label="V Coins" value={`−${formatMoney(preview.coins.discount_paise)}`} /> : null}
      {preview.wallet.applied_paise > 0 ? <Line label="Wallet" value={`−${formatMoney(preview.wallet.applied_paise)}`} /> : null}
      <Line strong label="Total to pay" value={formatMoney(preview.to_pay_paise)} />
    </Panel>
  );
}

/** `slow`: the payment was not ready to open, or the bank is still working on it. */
type Attempted = "none" | "confirming" | "slow" | "unfinished";

function Review({ booking, refetch }: { booking: SharedBooking; refetch: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const reference = { kind: "SHARED_TRIP" as const, reference_id: booking.id };
  const box = usePaymentBox(getApiClient(), reference);
  const openPayment = useOpenPayment();
  const [busy, setBusy] = useState(false);
  const [attempted, setAttempted] = useState<Attempted>("none");
  const [terms, setTerms] = useState(false);
  const left = useTimeLeft(booking.pay_by, booking.server_now);
  const toPay = box.preview?.to_pay_paise;
  const riding = booking.passengers.filter((person) => !person.cancelled);

  const pay = async () => {
    if (!box.funding || busy) return;
    setBusy(true);
    try {
      const attempt = await startPayment(booking.id, box.funding);
      // A coupon and V Coins can cover it all, with no window to open.
      const landed = attempt.status === "CAPTURED" ? "paid" : await openPayment(attempt.id);
      setAttempted(landed === "paid" ? "confirming" : landed === "closed" ? "unfinished" : "slow");
    } catch (error) {
      if (isPaymentPreviewChanged(error)) void box.refresh();
      toast.notify(describeError(error, "mutation").message, "danger");
    } finally {
      setBusy(false);
      void box.refresh();
      refetch();
    }
  };

  const payLabel = toPay === 0 ? "Confirm booking" : toPay === undefined ? "Pay" : `Pay ${formatMoney(toPay)}`;
  const helpLink = <LinkButton label="Get help" onPress={() => router.push(bookingPath(booking.id, "help") as never)} />;

  if (attempted === "confirming" || attempted === "slow") {
    const slow = attempted === "slow";
    return (
      <Page
        title="Payment status"
        backTo={bookingPath(booking.id)}
        bookingId={booking.id}
        footer={
          <>
            {/* Paying again reopens the same payment, so it can't charge twice. */}
            {slow ? <LinkButton label="Back to payment" onPress={() => setAttempted("none")} /> : helpLink}
            <MainButton onPress={refetch}>
              Check status
            </MainButton>
          </>
        }
      >
        <Result
          icon={Hourglass}
          tone="info"
          title={slow ? "Still checking your payment" : "Confirming payment"}
          detail={
            slow
              ? "This is taking longer than usual. Check the status before you pay again."
              : "Please wait before trying again to avoid a second charge."
          }
        />
        <BookingSummary booking={booking} />
      </Page>
    );
  }

  return (
    <Page
      title={attempted === "unfinished" ? "Payment status" : "Review & pay"}
      backTo={BOOKINGS_PATH}
      bookingId={booking.id}
      footer={
        <>
          {attempted === "unfinished" ? helpLink : null}
          <MainButton
            disabled={box.funding === null || left === 0}
            loading={busy}
            loadingLabel="Opening payment"
            icon={<LockKeyhole size={18} color={COLOR_TOKENS.actionText} />}
            onPress={() => void pay()}
          >
            {attempted === "unfinished" ? "Try again" : payLabel}
          </MainButton>
        </>
      }
    >
      {attempted === "unfinished" ? (
        <Result
          icon={CircleAlert}
          tone="warn"
          title="Payment not finished"
          detail="Your seats are still held. If money left your account, check this page again before you pay."
        />
      ) : (
        <StepBar step={2} of={2} />
      )}
      <BookingSummary booking={booking} />
      {attempted === "unfinished" ? null : (
      <Panel>
        <PersonRow person={booking.driver} />
        <Line label="Passengers" value={riding.map((person) => person.name).join(", ")} />
        {riding.some((person) => person.is_child) ? <Line label="Travelling" value={groupText(riding)} /> : null}
      </Panel>
      )}
      {attempted === "unfinished" ? null : <Savings box={box} reference={reference} feePaise={booking.platform_fee_paise} />}
      <ToPay box={box} booking={booking} />
      <Panel>
        <Line label="Seats held for" value={left > 0 ? countdownText(left) : "Time’s up"} />
        {attempted === "unfinished" ? null : (
          <>
            <Rule />
            <Row icon={CalendarX} title="Cancellation & fee refunds" end={<Arrow />} onPress={() => setTerms(true)} />
          </>
        )}
      </Panel>
      <Sheet open={terms} onOpenChange={setTerms} title="Cancellation terms">
        <PolicyCard policy={booking.policy} />
      </Sheet>
    </Page>
  );
}

export function PayScreen({ id }: { id: string }) {
  const router = useRouter();
  const booking = useSharedBooking(id);
  return (
    <WithBooking id={id} title="Review & pay">
      {(data, _stale, refetch) => {
        if (data.status === "TO_PAY") return <Review booking={data} refetch={refetch} />;
        const paid = data.paid_paise > 0;
        return (
          <Page
            title="Payment status"
            backTo={BOOKINGS_PATH}
            footer={
              <MainButton
                loading={booking.isRefetching}
                onPress={() => router.replace(bookingPath(data.id) as never)}
              >
                View booking
              </MainButton>
            }
          >
            <Result
              icon={paid ? LockKeyhole : CircleAlert}
              tone={paid ? "good" : "warn"}
              title={paid ? "Payment received" : "Nothing to pay here"}
              detail={paid ? "Your booking is up to date." : "These seats are no longer held."}
            />
            <BookingSummary booking={data} />
            {paid ? null : (
              <LinkButton
                label="Look at the ride again"
                onPress={() =>
                  router.replace(ridePath({ rideId: data.ride_id, from: data.start.id, to: data.end.id }) as never)
                }
              />
            )}
          </Page>
        );
      }}
    </WithBooking>
  );
}
