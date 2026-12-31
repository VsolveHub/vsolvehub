// P38: what the rentals have earned, and sending it to the bank.
import { Text, formatMoney, useT, useTranslator } from "@vsolve/mobile-ui";
import { describeError, friendlyErrorMessage } from "@vsolve/query/native";
import { partnerBookingPath, partnerMoment } from "@vsolve/query/partner-vehicle-booking";
import { useRouter } from "expo-router";
import { Bike, CarFront, Landmark, Wallet, type LucideIcon } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import {
  isNoPayoutAccount,
  isWithdrawalRefused,
  usePartnerBalance,
  usePartnerLedger,
  usePartnerPayoutAccount,
  usePartnerWithdrawals,
  useRequestWithdrawal,
  useWithdrawalPreview,
  type LedgerEntry,
  type WithdrawalPreview,
} from "@/features/earnings/queries";
import { BANK_ACCOUNT_ROUTE } from "@/features/earnings/view/payout-account-card";

import { ConfirmSheet } from "./booking-sheets";
import {
  Action,
  Between,
  DarkPanel,
  InfoRow,
  Note,
  Outline,
  Panel,
  PanelTitle,
  Small,
  VehicleFailed,
  VehicleLoading,
  VehicleScreen,
} from "./vehicle-kit";

/** The number the booking pages show: the server makes it from the start of the booking's id. */
const referenceOf = (id: string) => `#VR${id.replace(/-/g, "").slice(0, 8).toUpperCase()}`;

function Amount({ value, label }: { value: number; label: string }) {
  return (
    <View className="min-w-0 flex-1">
      <Text className="text-sm font-extrabold tabular-nums tracking-[-0.4px] text-white">{formatMoney(value)}</Text>
      <Text className="text-xs font-medium text-navy-100">{label}</Text>
    </View>
  );
}

function useEntryState(): (entry: LedgerEntry) => string {
  const t = useT();
  const { locale } = useTranslator();
  const day = (iso: string) => partnerMoment(iso, locale).split(", ")[0] ?? "";
  return (entry) => {
    if (entry.is_on_hold) return t("vehicles.v3.onHold");
    switch (entry.status) {
      case "PAID":
        return `${t("vehicles.v3.paid")} · ${day(entry.created_at)}`;
      case "AVAILABLE":
        return `${t("vehicles.v3.ready")} · ${day(entry.created_at)}`;
      case "RELEASED":
        return t("vehicles.v3.released");
      default:
        return entry.clears_at
          ? `${t("vehicles.v3.onTheWay")} · ${day(entry.clears_at)}`
          : t("vehicles.v3.onTheWay");
    }
  };
}

/** Each booking's money. A row that is not about a vehicle keeps its own name. */
function ByBooking() {
  const t = useT();
  const router = useRouter();
  const state = useEntryState();
  const ledger = usePartnerLedger();
  const entries = ledger.data?.pages.flatMap((page) => page.results) ?? [];
  const row = (entry: LedgerEntry): { icon: LucideIcon; name: string; path?: string } => {
    const { origin } = entry;
    const booking = origin.type === "RENTAL" ? origin.rental_booking_id : null;
    if (booking && origin.vehicle_kind) {
      return {
        icon: origin.vehicle_kind === "CAR" ? CarFront : Bike,
        name: referenceOf(booking),
        path: partnerBookingPath(booking),
      };
    }
    const fee = entry.kind === "FEE";
    const name = fee
      ? t("money.earnings.entry.withdrawalFee")
      : origin.title || (origin.type === "TDS" ? t("money.earnings.origin.TDS") : entry.reason) || t("vehicles.v3.otherMoney");
    if (booking) return { icon: Wallet, name, path: `/rentals/bookings?booking=${booking}` };
    return origin.engagement_id
      ? { icon: Wallet, name, path: `/work/jobs/${origin.engagement_id}` }
      : { icon: Wallet, name };
  };
  return (
    <Panel>
      <PanelTitle>{t("vehicles.v3.byBooking")}</PanelTitle>
      {ledger.isPending ? <Small>{t("money.earnings.loading")}</Small> : null}
      {ledger.isError ? (
        <Outline label={t("vehicles.retry")} onPress={() => void ledger.refetch()} />
      ) : null}
      {ledger.isSuccess && entries.length === 0 ? <Small>{t("vehicles.v3.noMoney")}</Small> : null}
      {entries.map((entry) => {
        const { icon, name, path } = row(entry);
        return (
          <InfoRow
            key={entry.id}
            icon={icon}
            title={`${name} · ${formatMoney(entry.net_paise)}`}
            detail={state(entry)}
            {...(path ? { onPress: () => router.push(path as never) } : {})}
          />
        );
      })}
      {ledger.hasNextPage ? (
        <Outline
          label={t("vehicles.booking.more")}
          busy={ledger.isFetchingNextPage}
          onPress={() => void ledger.fetchNextPage()}
        />
      ) : null}
    </Panel>
  );
}

function BankRow() {
  const t = useT();
  const router = useRouter();
  const account = usePartnerPayoutAccount();
  if (!account.data && !isNoPayoutAccount(account.error)) return null;
  const { data } = account;
  return (
    <Panel>
      <InfoRow
        icon={Landmark}
        title={t(data ? "vehicles.v3.bankAccount" : "money.payout.addAccount")}
        detail={
          data
            ? [
                t("vehicles.v3.accountEnding", { last4: data.account_last4 }),
                data.status === "PENDING" ? t("money.payout.badge.pending") : "",
                data.status === "REJECTED" ? t("money.payout.badge.rejected") : "",
              ]
                .filter(Boolean)
                .join(" · ")
            : undefined
        }
        onPress={() => router.push(BANK_ACCOUNT_ROUTE as never)}
      />
    </Panel>
  );
}

function WithdrawSheet({
  preview,
  open,
  busy,
  onClose,
  onConfirm,
}: {
  preview: WithdrawalPreview;
  open: boolean;
  busy: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const t = useT();
  return (
    <ConfirmSheet
      danger={false}
      open={open}
      busy={busy}
      problem={null}
      title={t("money.withdraw.confirmTitle", { amount: formatMoney(preview.send_paise) })}
      action={t("money.withdraw.action")}
      keep={t("vehicles.return.back")}
      onClose={onClose}
      onConfirm={onConfirm}
    >
      <Text className="text-sm leading-[21px] text-text-secondary">
        {t("money.withdraw.confirmBody", {
          amount: formatMoney(preview.amount_paise),
          last4: preview.account_last4 || "",
        })}
        {preview.fee_paise > 0
          ? ` ${t("money.withdraw.confirmFeeNote", { fee: formatMoney(preview.fee_paise) })}`
          : ""}
      </Text>
      <Small>
        {`${t(preview.needs_review ? "money.withdraw.confirmReviewNote" : "money.withdraw.confirmInstantNote")} ${t("money.withdraw.confirmRejectNote")}`}
      </Small>
    </ConfirmSheet>
  );
}

export function VehicleEarnings() {
  const t = useT();
  const { locale } = useTranslator();
  const balance = usePartnerBalance();
  const { data: preview, refetch: refetchPreview } = useWithdrawalPreview();
  const latest = usePartnerWithdrawals().data?.pages[0]?.results[0];
  const withdraw = useRequestWithdrawal();
  const [confirming, setConfirming] = useState(false);
  const title = t("vehicles.v3.earnings");
  const { data } = balance;
  if (!data) {
    return balance.isPending ? (
      <VehicleLoading title={title} label={t("money.earnings.loading.ariaLabel")} />
    ) : (
      <VehicleFailed
        title={title}
        heading={t("money.earnings.error.title")}
        error={balance.error}
        onRetry={() => void balance.refetch()}
      />
    );
  }
  const { error } = withdraw;
  const refused = error
    ? isWithdrawalRefused(error)
      ? friendlyErrorMessage(error)
      : t("money.withdraw.failureSafety", { failure: describeError(error, "financial").message })
    : null;
  const cooling =
    preview?.refusal_reason === "account_cooling" && preview.account_payable_from
      ? ` ${t("money.withdraw.coolingFrom", { date: partnerMoment(preview.account_payable_from, locale) })}`
      : "";
  return (
    <VehicleScreen
      aboveDock
      title={title}
      refreshing={balance.isRefetching}
      onRefresh={() => {
        void balance.refetch();
        void refetchPreview();
      }}
      footer={
        preview?.is_enabled ? (
          <Action
            label={
              preview.can_withdraw
                ? t("money.withdraw.actionAmount", { amount: formatMoney(preview.send_paise) })
                : t("money.withdraw.action")
            }
            disabled={!preview.can_withdraw}
            busy={withdraw.isPending}
            onPress={() => setConfirming(true)}
          />
        ) : undefined
      }
    >
      <DarkPanel>
        <View className="gap-3">
          <View>
            <Text className="text-sm text-navy-100">{t("vehicles.v3.readyToWithdraw")}</Text>
            <Text className="mt-1 text-2xl font-extrabold tabular-nums tracking-[-1px] text-white">
              {formatMoney(data.withdrawable_paise)}
            </Text>
          </View>
          <View className="h-px bg-white/15" />
          <Between>
            <Amount value={data.clearing_paise + data.reserved_paise} label={t("vehicles.v3.onTheWay")} />
            <Amount value={data.paid_paise} label={t("vehicles.v3.paid")} />
          </Between>
        </View>
      </DarkPanel>
      {data.held_paise > 0 ? (
        <Note tone="warning">{t("vehicles.v3.heldNote", { amount: formatMoney(data.held_paise) })}</Note>
      ) : null}
      {latest?.status === "FAILED" && latest.failure_message ? (
        <Note tone="danger">{latest.failure_message}</Note>
      ) : null}
      {preview?.is_enabled && !preview.can_withdraw && preview.refusal_message ? (
        <Note>{`${preview.refusal_message}${cooling}`}</Note>
      ) : null}
      {refused ? (
        <Note tone="danger" alert>
          {refused}
        </Note>
      ) : null}
      <ByBooking />
      <BankRow />
      {preview ? (
        <WithdrawSheet
          preview={preview}
          open={confirming}
          busy={withdraw.isPending}
          onClose={() => setConfirming(false)}
          onConfirm={() => withdraw.mutate(undefined, { onSettled: () => setConfirming(false) })}
        />
      ) : null}
    </VehicleScreen>
  );
}
