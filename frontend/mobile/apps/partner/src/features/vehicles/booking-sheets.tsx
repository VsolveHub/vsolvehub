import {
  PARTNER_CANCEL_REASONS,
  isPaid,
  reasonLabel,
  type PartnerRental,
} from "@vsolve/query/partner-vehicle-booking";
import { formatMoney, useT } from "@vsolve/mobile-ui";
import { RotateCcw } from "lucide-react-native";
import { useState, type ReactNode } from "react";

import { BookedVehicle } from "./booking-parts";
import { Action, Choices, Note, PanelTitle, Result, TextAction, VehicleSheet } from "./vehicle-kit";

interface SheetProps {
  open: boolean;
  busy: boolean;
  problem: string | null;
  onClose: () => void;
}

/** Asks once more before something that cannot be taken back. The way out is above the red button. */
export function ConfirmSheet({
  open,
  busy,
  problem,
  title,
  action,
  keep,
  danger = true,
  onClose,
  onConfirm,
  children,
}: SheetProps & {
  title: string;
  action: string;
  keep: string;
  danger?: boolean;
  onConfirm: () => void;
  children: ReactNode;
}) {
  return (
    <VehicleSheet
      open={open}
      title={title}
      onClose={() => {
        if (!busy) onClose();
      }}
      footer={
        <>
          <TextAction label={keep} disabled={busy} onPress={onClose} />
          <Action label={action} danger={danger} busy={busy} onPress={onConfirm} />
        </>
      }
    >
      {children}
      {problem ? (
        <Note tone="danger" alert>
          {problem}
        </Note>
      ) : null}
    </VehicleSheet>
  );
}

/** P24. */
export function CancelBookingSheet({
  rental,
  onCancel,
  ...sheet
}: SheetProps & { rental: PartnerRental; onCancel: (reason: string) => void }) {
  const t = useT();
  const [reason, setReason] = useState<(typeof PARTNER_CANCEL_REASONS)[number]>(PARTNER_CANCEL_REASONS[0]);
  const name = rental.customer_name;
  return (
    <ConfirmSheet
      {...sheet}
      title={t("vehicles.booking.cancel")}
      action={t("vehicles.booking.cancel")}
      keep={t("vehicles.booking.keep")}
      onConfirm={() => onCancel(reason)}
    >
      <BookedVehicle rental={rental} dates />
      <PanelTitle>{t("vehicles.booking.chooseReason")}</PanelTitle>
      <Choices
        label={t("vehicles.booking.chooseReason")}
        options={PARTNER_CANCEL_REASONS.map((value) => ({ value, label: reasonLabel(value, t) }))}
        value={reason}
        onChange={setReason}
      />
      {isPaid(rental) ? (
        <Note tone="warning">
          {t("vehicles.booking.fullRefund", { name, amount: formatMoney(rental.total_paise) })}
        </Note>
      ) : (
        <Note>{t("vehicles.booking.nothingPaid", { name })}</Note>
      )}
    </ConfirmSheet>
  );
}

/** P24, once it is cancelled. */
export function CancelledSheet({
  open,
  rental,
  onClose,
}: {
  open: boolean;
  rental: PartnerRental;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <VehicleSheet
      open={open}
      title={t("vehicles.v3.cancelled")}
      onClose={onClose}
      footer={<Action label={t("vehicles.v3.done")} onPress={onClose} />}
    >
      <Result
        icon={RotateCcw}
        tone="info"
        title={t("vehicles.v3.refundTitle")}
        detail={t("vehicles.v3.refundBody", {
          name: rental.customer_name,
          amount: formatMoney(rental.refund?.amount_paise || rental.total_paise),
        })}
      />
    </VehicleSheet>
  );
}

export function DeclineSheet({
  rental,
  onDecline,
  ...sheet
}: SheetProps & { rental: PartnerRental; onDecline: () => void }) {
  const t = useT();
  return (
    <ConfirmSheet
      {...sheet}
      title={t("vehicles.booking.decline.title")}
      action={t("vehicles.booking.decline")}
      keep={t("vehicles.booking.decline.keep")}
      onConfirm={onDecline}
    >
      <Note tone="warning">{t("vehicles.booking.decline.body", { name: rental.customer_name })}</Note>
    </ConfirmSheet>
  );
}
