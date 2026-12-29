// Ported from frontend/apps/customer/features/payment/view/pay-box.tsx
import { getApiClient } from "@vsolve/mobile-core";
import {
  Button,
  COLOR_TOKENS,
  Input,
  Sheet,
  Skeleton,
  Text,
  formatMoney,
} from "@vsolve/mobile-ui";
import {
  describeError,
  usePaymentOffers,
  type PaymentBox,
  type PaymentReference,
} from "@vsolve/query/native";
import { ChevronRight, Coins, Tag, Wallet } from "lucide-react-native";
import { useState, type ReactNode } from "react";
import { Pressable, Switch, View } from "react-native";

function unlockDate(value: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    timeZone: "Asia/Kolkata",
  }).format(new Date(value));
}

function AmountRow({ label, paise, minus }: { label: string; paise: number; minus?: boolean }) {
  return (
    <View className="flex-row items-baseline justify-between gap-3">
      <Text className="min-w-0 flex-1 text-sm text-text-secondary">{label}</Text>
      <Text className="shrink-0 text-sm tabular-nums text-text">
        {minus ? "−" : ""}
        {formatMoney(paise)}
      </Text>
    </View>
  );
}

function RetryLine({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <View className="mt-3">
      <Text className="text-sm text-text-secondary" accessibilityRole="alert">
        {describeError(error, "read").message}
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={onRetry}
        className="min-h-touch justify-center self-start active:opacity-80"
      >
        <Text className="text-sm font-semibold text-text-link">Try again</Text>
      </Pressable>
    </View>
  );
}

function SwitchRow({
  icon,
  title,
  detail,
  value,
  onChange,
}: {
  icon: ReactNode;
  title: string;
  detail: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <View className="min-h-touch flex-row items-center justify-between gap-3">
      {icon}
      <View className="min-w-0 flex-1">
        <Text className="text-sm font-semibold text-text">{title}</Text>
        <Text className="text-xs text-text-secondary">{detail}</Text>
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        trackColor={{ true: COLOR_TOKENS.actionStrong, false: COLOR_TOKENS.line }}
        accessibilityRole="switch"
        accessibilityLabel={title}
      />
    </View>
  );
}

export function CouponSheet({
  box,
  reference,
  open,
  onClose,
}: {
  box: PaymentBox;
  reference: PaymentReference;
  open: boolean;
  onClose: () => void;
}) {
  const [code, setCode] = useState("");
  const offers = usePaymentOffers(getApiClient(), reference, open);
  const refused = box.ready ? (box.preview?.coupon_error ?? null) : null;
  const apply = () => {
    if (code.trim()) box.applyCoupon(code);
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title="Apply coupon"
    >
      <View className="flex-row items-center gap-2">
        <Input
          className="min-w-0 flex-1"
          accessibilityLabel="Coupon code"
          placeholder="Enter code"
          maxLength={20}
          autoCapitalize="characters"
          autoCorrect={false}
          value={code}
          onChangeText={(value) => setCode(value.toUpperCase())}
          onSubmitEditing={apply}
        />
        <Button disabled={!code.trim()} loading={!box.ready && !box.error} onPress={apply}>
          Apply
        </Button>
      </View>
      {refused ? (
        <Text className="mt-2 text-sm text-critical" accessibilityRole="alert">
          {refused.message}
        </Text>
      ) : box.error ? (
        <Text className="mt-2 text-sm text-critical" accessibilityRole="alert">
          {describeError(box.error, "read").message}
        </Text>
      ) : null}

      <Text className="mt-5 text-sm font-semibold text-text">Offers for this payment</Text>
      {offers.isPending ? (
        <Skeleton className="mt-3 h-16 w-full" />
      ) : offers.isError ? (
        <RetryLine error={offers.error} onRetry={() => void offers.refetch()} />
      ) : offers.data.length === 0 ? (
        <Text className="mt-2 text-sm text-text-secondary">No offers for this payment right now.</Text>
      ) : (
        <View className="mt-2 gap-2">
          {offers.data.map((offer) => (
            <View
              key={offer.code}
              className="flex-row items-center justify-between gap-3 rounded-xl border border-line p-3"
            >
              <View className="min-w-0 flex-1">
                <Text className="text-sm font-semibold text-text">{offer.title}</Text>
                <Text className="text-xs text-text-secondary">{offer.customer_line}</Text>
                <Text className="mt-1 text-xs font-semibold text-success-text">
                  {offer.code} · Save {formatMoney(offer.saving_paise)}
                </Text>
              </View>
              <Button
                variant="outline"
                accessibilityLabel={`Apply ${offer.code}`}
                onPress={() => box.applyCoupon(offer.code)}
              >
                Apply
              </Button>
            </View>
          ))}
        </View>
      )}
    </Sheet>
  );
}

/** Shown after a payment start is refused because the total is no longer the one on screen. */
export function AmountChangedNotice() {
  return (
    <Text className="text-sm text-critical" accessibilityRole="alert">
      The amount changed. Check the new total, then pay. You have not been charged.
    </Text>
  );
}

/**
 * The pay box: price, coupon, V Coins, wallet and To pay. The same box on every pay screen.
 *
 * Every figure is from the server's payment preview (`usePaymentBox`). Nothing is worked out here.
 */
export function PayBox({ box, reference }: { box: PaymentBox; reference: PaymentReference }) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const { preview, locked } = box;

  if (preview === null) {
    if (box.error) return <RetryLine error={box.error} onRetry={() => void box.refetch()} />;
    return <Skeleton className="mt-4 h-32 w-full" />;
  }

  const { coins, wallet, coupon } = preview;
  // A quote unlock takes V Coins only.
  const takesCoupon = reference.kind !== "QUOTE_UNLOCK";
  const canChooseCoupon = takesCoupon && reference.kind !== "CHECKOUT";

  return (
    <View className="mt-4 gap-3 rounded-xl border border-line bg-surface-sunken p-4">
      <AmountRow label="Price" paise={preview.price_paise} />
      {preview.taxes_and_fee_paise > 0 ? (
        <AmountRow label="Taxes and fee" paise={preview.taxes_and_fee_paise} />
      ) : null}
      {preview.deposit_paise > 0 ? (
        <AmountRow label="Refundable deposit" paise={preview.deposit_paise} />
      ) : null}

      {coupon ? (
        <View className="flex-row items-center justify-between gap-3">
          <View className="min-w-0 flex-1 flex-row flex-wrap items-center gap-x-2">
            <Text className="text-sm text-text-secondary">
              Coupon <Text className="text-sm font-semibold text-text">{coupon.code}</Text>
            </Text>
            {locked || !canChooseCoupon ? null : (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setSheetOpen(false);
                  box.removeCoupon();
                }}
                className="min-h-touch justify-center active:opacity-80"
              >
                <Text className="text-sm font-semibold text-text-link">Remove</Text>
              </Pressable>
            )}
          </View>
          <Text className="shrink-0 text-sm tabular-nums text-success-text">
            −{formatMoney(coupon.discount_paise)}
          </Text>
        </View>
      ) : canChooseCoupon && !locked ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Apply coupon"
          onPress={() => setSheetOpen(true)}
          className="min-h-touch flex-row items-center justify-between gap-3 active:opacity-80"
        >
          <View className="min-w-0 flex-1 flex-row items-center gap-2">
            <Tag size={16} color={COLOR_TOKENS.actionStrong} />
            <Text className="min-w-0 flex-1 text-sm font-semibold text-text">Apply coupon</Text>
          </View>
          <ChevronRight size={16} color={COLOR_TOKENS.text} />
        </Pressable>
      ) : null}
      {reference.kind === "CHECKOUT" && preview.coupon_error ? (
        <Text className="text-sm text-critical" accessibilityRole="alert">{preview.coupon_error.message} Review the updated total before confirming payment.</Text>
      ) : null}

      {locked ? (
        coins.applied_coins > 0 ? (
          <AmountRow label={`V Coins (${coins.applied_coins})`} paise={coins.discount_paise} minus />
        ) : null
      ) : coins.allowed && coins.usable_coins > 0 ? (
        <SwitchRow
          icon={<Coins size={16} color={COLOR_TOKENS.action} />}
          title="V Coins"
          detail={`Use ${coins.usable_coins.toLocaleString("en-IN")} · save ${formatMoney(coins.saving_paise)}`}
          value={box.useCoins}
          onChange={box.setUseCoins}
        />
      ) : coins.allowed &&
        coins.spendable_coins === 0 &&
        coins.next_unlock_coins > 0 &&
        coins.next_unlock_at !== null ? (
        <View className="flex-row items-center gap-2">
          <Coins size={16} color={COLOR_TOKENS.text} />
          <Text className="min-w-0 flex-1 text-xs text-text-muted">
            {coins.next_unlock_coins.toLocaleString("en-IN")} V Coins unlock on{" "}
            {unlockDate(coins.next_unlock_at)}
          </Text>
        </View>
      ) : null}

      {locked ? (
        wallet.applied_paise > 0 ? (
          <AmountRow label="Wallet" paise={wallet.applied_paise} minus />
        ) : null
      ) : wallet.allowed && wallet.balance_paise > 0 ? (
        <SwitchRow
          icon={<Wallet size={16} color={COLOR_TOKENS.actionStrong} />}
          title="Wallet"
          detail={
            box.useWallet && wallet.applied_paise > 0
              ? `Using ${formatMoney(wallet.applied_paise)}`
              : `Available ${formatMoney(wallet.balance_paise)}`
          }
          value={box.useWallet}
          onChange={box.setUseWallet}
        />
      ) : null}

      <View className="flex-row items-baseline justify-between border-t border-line pt-3">
        <Text className="text-base font-bold text-text">To pay</Text>
        <Text className="text-lg font-extrabold tabular-nums text-text">
          {formatMoney(preview.to_pay_paise)}
        </Text>
      </View>

      {canChooseCoupon ? <CouponSheet
        box={box}
        reference={reference}
        // Closes itself once the server accepts a code.
        open={sheetOpen && coupon === null && !locked}
        onClose={() => {
          setSheetOpen(false);
          // A code the server refused is not kept once the sheet is closed.
          if (preview.coupon_error) box.removeCoupon();
        }}
      /> : null}
    </View>
  );
}
