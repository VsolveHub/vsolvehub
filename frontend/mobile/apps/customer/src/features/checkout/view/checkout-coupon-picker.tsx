// Ported from frontend/apps/customer/features/checkout/view/checkout-coupon-picker.tsx
import { getApiClient } from "@vsolve/mobile-core";
import { Button, COLOR_TOKENS, Text, formatMoney } from "@vsolve/mobile-ui";
import { describeError, usePaymentBox, usePaymentOffers, type PaymentReference } from "@vsolve/query/native";
import { Tag } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { CouponSheet } from "@/features/payment/view/pay-box";

export function CheckoutCouponPicker({ box, reference }: { box: ReturnType<typeof usePaymentBox>; reference: PaymentReference | null }) {
  const [open, setOpen] = useState(false);
  const offers = usePaymentOffers(getApiClient(), reference, reference !== null);
  const coupon = box.preview?.coupon;
  return (
    <View className="rounded-2xl border border-line bg-surface p-4">
      {coupon ? (
        <View className="min-h-touch flex-row items-center justify-between gap-3">
          <Text className="min-w-0 flex-1 text-sm font-semibold text-text">{coupon.code} · Save {formatMoney(coupon.discount_paise)}</Text>
          <Button size="sm" variant="ghost" onPress={() => { setOpen(false); box.removeCoupon(); }}>Remove</Button>
        </View>
      ) : (
        <Pressable accessibilityRole="button" accessibilityLabel="Apply coupon" onPress={() => setOpen(true)} className="min-h-touch flex-row items-center justify-between gap-3">
          <View className="flex-row items-center gap-2"><Tag size={16} color={COLOR_TOKENS.action} /><Text className="text-sm font-semibold text-text">Apply coupon</Text></View>
          <Text className="text-xs text-text-secondary">{offers.isPending ? "Loading offers…" : `${offers.data?.length ?? 0} offers`}</Text>
        </Pressable>
      )}
      {box.preview?.coupon_error ? <Text className="mt-2 text-sm text-critical" accessibilityRole="alert">{box.preview.coupon_error.message}</Text> : null}
      {box.error ? <Pressable onPress={() => void box.refetch()} className="mt-2 min-h-touch justify-center"><Text className="text-sm text-critical" accessibilityRole="alert">{describeError(box.error, "read").message} Try again</Text></Pressable> : null}
      <CouponSheet box={box} reference={reference!} open={open && coupon === null} onClose={() => setOpen(false)} />
    </View>
  );
}
