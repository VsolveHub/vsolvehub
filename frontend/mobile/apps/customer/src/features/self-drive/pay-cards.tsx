import { Skeleton, Text, formatMoney } from "@vsolve/mobile-ui";
import type { PaymentBox, PaymentReference } from "@vsolve/query/native";
import type { PriceRow } from "@vsolve/query/vehicle-booking";
import { Ticket } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import { CouponSheet, RetryLine, unlockDate } from "@/features/payment/view/pay-box";
import { Arrow, LinkButton, Rows, Small, Toggle } from "@/features/pickup-drop";

import { Panel, Row, Rule } from "./kit";

function Amount({ label, paise, off = false }: { label: string; paise: number; off?: boolean }) {
  return (
    <View className="flex-row items-baseline justify-between gap-3">
      <Text className="min-w-0 flex-1 text-sm text-text-secondary">{label}</Text>
      <Text className="shrink-0 text-sm font-bold tabular-nums text-text">
        {off ? "−" : ""}
        {formatMoney(paise)}
      </Text>
    </View>
  );
}

const counted = (coins: number) => coins.toLocaleString("en-IN");

/** Shown when none can be used, "0 V Coins" included, so the customer always sees where they stand. */
function CoinsHeld({ coins }: { coins: NonNullable<PaymentBox["preview"]>["coins"] }) {
  return (
    <View className="min-h-touch flex-row items-center justify-between gap-3">
      <View className="min-w-0 flex-1">
        <Text className="text-sm font-bold text-text">V Coins</Text>
        {coins.next_unlock_coins > 0 && coins.next_unlock_at ? (
          <Small>{`${counted(coins.next_unlock_coins)} unlock on ${unlockDate(coins.next_unlock_at)}`}</Small>
        ) : null}
      </View>
      <Text className="shrink-0 text-sm font-semibold tabular-nums text-text-secondary">
        {`${counted(coins.spendable_coins)} V Coins`}
      </Text>
    </View>
  );
}

/**
 * Review & pay's two cards: what it costs, then what can be taken off it (V3 C23).
 *
 * The same payment preview as `PayBox`, so every figure is the server's. A coupon, V Coins and
 * wallet money in use are lines of the first card, so its rows always add up to the total.
 */
export function PayCards({
  box,
  reference,
  rows = [],
}: {
  box: PaymentBox;
  reference: PaymentReference;
  rows?: readonly PriceRow[];
}) {
  const [choosing, setChoosing] = useState(false);
  const { preview, locked } = box;

  if (preview === null) {
    if (box.error) return <RetryLine error={box.error} onRetry={() => void box.refetch()} />;
    return (
      <>
        <Skeleton className="h-44 w-full rounded-[20px]" />
        <Skeleton className="h-28 w-full rounded-[20px]" />
      </>
    );
  }

  const { coins, coupon, wallet } = preview;
  const canUseCoins = coins.allowed && coins.usable_coins > 0;
  return (
    <>
      <Panel>
        {rows.map((row) => (
          <Amount key={row.label} label={row.label} paise={row.paise} />
        ))}
        {coupon ? <Amount label={`Coupon · ${coupon.code}`} paise={coupon.discount_paise} off /> : null}
        {coins.applied_coins > 0 ? (
          <Amount label="V Coins" paise={coins.discount_paise} off />
        ) : null}
        {wallet.applied_paise > 0 ? <Amount label="Wallet" paise={wallet.applied_paise} off /> : null}
        <Rule />
        <View className="flex-row items-center justify-between gap-3">
          <Text className="text-sm font-bold text-text">Total to pay</Text>
          <Text className="shrink-0 text-2xl font-extrabold tabular-nums text-text">
            {formatMoney(preview.to_pay_paise)}
          </Text>
        </View>
      </Panel>
      {/* Once a payment has started, what it holds cannot be changed. */}
      {locked ? null : (
        <Rows>
          {[
            coupon ? (
              <Row
                key="coupon"
                icon={Ticket}
                title="Coupon applied"
                detail={`${coupon.code} · You save ${formatMoney(coupon.discount_paise)}`}
                end={
                  <LinkButton
                    label="Remove"
                    onPress={() => {
                      setChoosing(false);
                      box.removeCoupon();
                    }}
                  />
                }
              />
            ) : (
              <Row key="coupon" icon={Ticket} title="Apply coupon" end={<Arrow />} onPress={() => setChoosing(true)} />
            ),
            canUseCoins ? (
              <Toggle
                key="coins"
                small
                label={`Use ${counted(coins.usable_coins)} V Coins · ${formatMoney(coins.saving_paise)}`}
                on={box.useCoins}
                onChange={box.setUseCoins}
              />
            ) : coins.allowed ? (
              <CoinsHeld key="coins" coins={coins} />
            ) : null,
            wallet.allowed && wallet.balance_paise > 0 ? (
              <Toggle
                key="wallet"
                small
                label={`Use wallet · ${formatMoney(wallet.balance_paise)}`}
                on={box.useWallet}
                onChange={box.setUseWallet}
              />
            ) : null,
          ]}
        </Rows>
      )}
      <CouponSheet
        box={box}
        reference={reference}
        // Closes itself once the server accepts a code.
        open={choosing && coupon === null && !locked}
        onClose={() => {
          setChoosing(false);
          // A code the server refused is not kept once the sheet is closed.
          if (preview.coupon_error) box.removeCoupon();
        }}
      />
    </>
  );
}
