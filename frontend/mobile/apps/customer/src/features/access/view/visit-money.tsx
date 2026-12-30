// Ported from frontend/apps/customer/features/access/view/visit-money.tsx
import { Text } from "@vsolve/mobile-ui";

import type { VisitSlotRow } from "../adapters";

/** What one slot's money did, in the server's own figures — never added up here. */
export function SlotMoneyLine({ row }: { row: VisitSlotRow }) {
  switch (row.money.kind) {
    case "unspent":
      return (
        <Text className="mt-2 text-sm text-text-secondary">
          {`${row.money.amountLabel} of your plan is set aside for this slot. If nobody takes it, that comes back to you.`}
        </Text>
      );
    case "committed":
      return (
        <Text className="mt-2 text-sm text-text-secondary">
          {`${row.money.amountLabel} of your plan covers this visit. It is paid to the professional only once they have been and sent you an estimate.`}
        </Text>
      );
    case "earned":
      return (
        <Text className="mt-2 text-sm text-text">
          {`${row.money.vendorPayoutLabel ?? row.money.amountLabel} of your ${row.money.amountLabel} goes to the professional who came and wrote your estimate. The rest is our fee.`}
        </Text>
      );
    case "refunded":
      return (
        <Text className="mt-2 text-sm text-text">
          {"This part of your plan is returned to you, the way you paid for it. Nobody is paid for a visit that did not deliver an estimate."}
        </Text>
      );
    case "replaced":
      return (
        <Text className="mt-2 text-sm text-text">
          {`This slot is owed a replacement visit, free. Your ${row.money.amountLabel} stays with the plan rather than being refunded.`}
        </Text>
      );
    default:
      return null;
  }
}

export function slotMoneySummary(row: VisitSlotRow): string {
  switch (row.money.kind) {
    case "unspent":
      return `${row.money.amountLabel} set aside · comes back if nobody takes it`;
    case "committed":
      return `${row.money.amountLabel} held · released after the estimate`;
    case "earned":
      return `${row.money.vendorPayoutLabel ?? row.money.amountLabel} paid to the professional`;
    case "refunded":
      return "Returned to you";
    case "replaced":
      return "A replacement visit is owed to you, free";
    default:
      return "See below";
  }
}
