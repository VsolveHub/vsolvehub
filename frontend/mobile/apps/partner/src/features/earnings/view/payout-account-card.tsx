// Ported from frontend/apps/partner/features/earnings/view/payout-account-card.tsx
import { COLOR_TOKENS, Spinner, Text, formatMoney, useT } from "@vsolve/mobile-ui";
import { Badge, Button, Card } from "@/features/stays/view/stays-controls";
import { useRouter } from "expo-router";
import { View } from "react-native";
import { Pictogram } from "@/features/work-stack/view/pictogram";

import { isNoPayoutAccount, usePartnerBalance, usePartnerPayoutAccount, type PayoutAccount } from "../queries";

/** The bank account form, on a page of its own (`bank-account-screen.tsx`). */
export const BANK_ACCOUNT_ROUTE = "/money/bank-account";

function StatusLine({ account }: { account: PayoutAccount }) {
  const t = useT();
  const masked = `••••${account.account_last4}`;
  if (account.status === "REJECTED") {
    return (
      <View className="mt-1 flex-col gap-1">
        <Text className="text-sm font-medium text-rose-600">
          {t("money.payout.rejected.lead")} {masked}
          {account.rejection_reason ? `: ${account.rejection_reason}` : "."}
        </Text>
        <Text className="text-xs text-rose-500">
          {t("money.payout.rejected.action")}
        </Text>
      </View>
    );
  }
  if (account.status === "PENDING") {
    return (
      <View className="mt-1 flex-col gap-1">
        <Text className="text-sm text-text-secondary">
          {t("money.payout.pending.lead")} {masked} ({account.ifsc}, {account.holder_name}).
        </Text>
        <Text className="text-xs text-amber-700">
          {t("money.payout.pending.action")}
        </Text>
      </View>
    );
  }
  if (!account.is_payable_now) {
    const effective = new Date(account.effective_from).toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
    return (
      <View className="mt-1 flex-col gap-1">
        <Text className="text-sm text-text-secondary">
          {t("money.payout.notPayableYet.lead")} {masked} {t("money.payout.notPayableYet.action")} {effective}.
        </Text>
        <Text className="text-xs text-text-muted">
          {t("money.payout.coolingNote")}
        </Text>
      </View>
    );
  }
  return (
    <Text className="mt-1 text-sm text-text-secondary">
      {t("money.payout.active.lead")} {masked} · {account.ifsc} · {account.holder_name}
    </Text>
  );
}

function badgeFor(
  t: ReturnType<typeof useT>,
  status: string | null,
): {
  label: string;
  tone: "success" | "warning" | "danger" | "neutral";
} {
  if (status === null) return { label: t("money.payout.badge.notAdded"), tone: "neutral" };
  if (status === "PENDING") return { label: t("money.payout.badge.pending"), tone: "warning" };
  if (status === "VERIFIED") return { label: t("money.payout.badge.verified"), tone: "success" };
  if (status === "REJECTED") return { label: t("money.payout.badge.rejected"), tone: "danger" };
  return { label: status, tone: "neutral" };
}

export function PayoutAccountCard() {
  const t = useT();
  const router = useRouter();
  const account = usePartnerPayoutAccount();
  const balance = usePartnerBalance();

  const none = (account.isError && isNoPayoutAccount(account.error)) || account.data === null;
  const current = account.data;
  const badge = current ? badgeFor(t, current.status) : none ? badgeFor(t, null) : undefined;
  const waitingPaise = balance.data?.withdrawable_paise ?? balance.data?.available_paise ?? 0;

  const openForm = () => router.push(BANK_ACCOUNT_ROUTE as never);

  return (
    <Card padding="none" className="p-5">
      <View className="flex-row items-start gap-3">
        <View className="size-10 shrink-0 items-center justify-center rounded-xl bg-info-surface">
          <Pictogram name="money" size="sm" color={COLOR_TOKENS.info} />
        </View>
        <View className="min-w-0 flex-1">
          <View className="flex-row flex-wrap items-center gap-2">
            <Text className="text-sm font-semibold text-text">{t("money.payout.heading")}</Text>
            {badge ? <Badge tone={badge.tone}>{badge.label}</Badge> : null}
          </View>

          {account.isPending ? (
            <View className="mt-2 flex-row items-center gap-2">
              <Spinner size="sm" />
              <Text className="text-sm text-text-secondary">{t("money.payout.loading")}</Text>
            </View>
          ) : account.isError && !none ? (
            <View className="mt-1">
              <Text className="text-sm text-text-secondary">
                {t("money.payout.loadError")}{" "}
                <Text
                  className="font-semibold text-action underline"
                  onPress={() => void account.refetch()}
                >
                  {t("common.tryAgain")}
                </Text>
              </Text>
            </View>
          ) : current ? (
            <StatusLine account={current} />
          ) : (
            <Text className="mt-1 text-sm text-text-secondary">
              {waitingPaise > 0
                ? t("money.payout.moneyWaiting", { amount: formatMoney(waitingPaise) })
                : t("money.payout.noAccount")}
            </Text>
          )}

          {none ? (
            <View className="mt-3">
              <Button variant="primary" size="sm" onPress={openForm}>
                {t("money.payout.addAccount")}
              </Button>
              <Text className="mt-2 text-xs leading-relaxed text-text-muted">
                {t("money.payout.privacyNote")}
              </Text>
            </View>
          ) : null}

          {current ? (
            <View className="mt-3 flex-row">
              <Button variant="outline" size="sm" onPress={openForm}>
                {t("money.payout.changeAccount")}
              </Button>
            </View>
          ) : null}
        </View>
      </View>
    </Card>
  );
}
