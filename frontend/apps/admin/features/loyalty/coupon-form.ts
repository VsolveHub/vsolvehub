import { isApiRequestError, type Schemas } from "@vsolve/api-client";
import { friendlyErrorMessage } from "@vsolve/query";

export type CouponBookingType = Schemas["OpsCouponBookingType"];
type CouponDetail = Schemas["OpsCouponDetail"];

export const COUPON_STATUS: Record<
  CouponDetail["status"],
  { label: string; tone: "neutral" | "success" | "warning" }
> = {
  DRAFT: { label: "Draft", tone: "neutral" },
  ACTIVE: { label: "Active", tone: "success" },
  PAUSED: { label: "Paused", tone: "warning" },
  ENDED: { label: "Ended", tone: "neutral" },
};

type CouponRequest = Schemas["OpsCouponWriteRequest"];
type TargetRequest = Schemas["OpsCouponTargetRequest"];

/** What Ops has ticked for one booking type. */
export interface TargetDraft {
  allCategories: boolean;
  categoryIds: string[];
  paymentKinds: string[];
}

/** The create form as typed. Text stays text until `toCouponRequest`. */
export interface CouponDraft {
  code: string;
  title: string;
  customerLine: string;
  /** Keyed by booking type. A type is ticked when it has an entry. */
  targets: Record<string, TargetDraft>;
  discountType: "FLAT" | "PERCENT";
  flat: string;
  percent: string;
  maxDiscount: string;
  minAmount: string;
  /** `datetime-local` values, read as India time. */
  startsAt: string;
  endsAt: string;
  usesPerCustomer: string;
  totalUses: string;
  budget: string;
  firstBookingOnly: boolean;
  showInOffers: boolean;
}

export const EMPTY_COUPON: CouponDraft = {
  code: "",
  title: "",
  customerLine: "",
  targets: {},
  discountType: "FLAT",
  flat: "",
  percent: "",
  maxDiscount: "",
  minAmount: "",
  startsAt: "",
  endsAt: "",
  usesPerCustomer: "1",
  totalUses: "",
  budget: "",
  firstBookingOnly: false,
  showInOffers: true,
};

export const COUPON_STEPS = [
  "Details",
  "Booking types",
  "Payments",
  "Discount",
  "Limits",
  "Review",
] as const;

/** Rupees as typed ("50", "99.50") → integer paise. Null unless it is more than zero. */
export function rupeesToPaise(raw: string): number | null {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(raw.trim());
  if (!match) return null;
  const paise = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return paise > 0 ? paise : null;
}

function positiveWhole(raw: string): number | null {
  const text = raw.trim();
  if (!/^\d+$/.test(text)) return null;
  const value = Number(text);
  return value > 0 ? value : null;
}

/** Ops works in India time, whatever the laptop's clock is set to. */
function indiaTime(local: string): string {
  return `${local}:00+05:30`;
}

/** What stops this step from being finished, or null. The server checks everything again. */
export function stepProblem(draft: CouponDraft, step: number, now: Date): string | null {
  const targets = Object.values(draft.targets);
  switch (step) {
    case 0:
      if (!/^[A-Za-z0-9]{4,20}$/.test(draft.code)) return "The code must be 4 to 20 letters or digits.";
      if (!draft.title.trim()) return "Enter a title.";
      if (!draft.customerLine.trim()) return "Enter the line customers will see.";
      return null;
    case 1:
      if (targets.length === 0) return "Tick at least one booking type.";
      if (targets.some((target) => !target.allCategories && target.categoryIds.length === 0)) {
        return "Choose at least one category, or pick All categories.";
      }
      return null;
    case 2:
      return targets.some((target) => target.paymentKinds.length === 0)
        ? "Tick at least one payment for each booking type."
        : null;
    case 3:
      if (draft.discountType === "FLAT") {
        if (rupeesToPaise(draft.flat) === null) return "Enter the amount off, in rupees.";
      } else {
        const percent = positiveWhole(draft.percent);
        if (percent === null || percent > 100) return "Enter a percent from 1 to 100.";
        if (rupeesToPaise(draft.maxDiscount) === null) return "A percent discount needs a maximum, in rupees.";
      }
      if (draft.minAmount.trim() && rupeesToPaise(draft.minAmount) === null) {
        return "Enter the minimum amount in rupees, or leave it empty.";
      }
      return null;
    case 4:
      if (!draft.startsAt || !draft.endsAt) return "Choose when the coupon starts and ends.";
      if (draft.endsAt <= draft.startsAt) return "The end must be after the start.";
      if (new Date(indiaTime(draft.endsAt)) <= now) return "The end must be in the future.";
      if (positiveWhole(draft.usesPerCustomer) === null) return "Uses per customer must be 1 or more.";
      if (draft.totalUses.trim() && positiveWhole(draft.totalUses) === null) {
        return "Total uses must be a whole number, or leave it empty.";
      }
      if (draft.budget.trim() && rupeesToPaise(draft.budget) === null) {
        return "Enter the budget in rupees, or leave it empty.";
      }
      return null;
    default:
      return null;
  }
}

/** Call only once every step has passed `stepProblem`. */
export function toCouponRequest(draft: CouponDraft): CouponRequest {
  const flat = draft.discountType === "FLAT";
  return {
    code: draft.code.toUpperCase(),
    title: draft.title.trim(),
    customer_line: draft.customerLine.trim(),
    discount_type: draft.discountType,
    flat_paise: flat ? rupeesToPaise(draft.flat) : null,
    percent: flat ? null : positiveWhole(draft.percent),
    max_discount_paise: flat ? null : rupeesToPaise(draft.maxDiscount),
    min_amount_paise: rupeesToPaise(draft.minAmount),
    starts_at: indiaTime(draft.startsAt),
    ends_at: indiaTime(draft.endsAt),
    uses_per_customer: positiveWhole(draft.usesPerCustomer) ?? 1,
    total_uses: positiveWhole(draft.totalUses),
    budget_paise: rupeesToPaise(draft.budget),
    first_booking_only: draft.firstBookingOnly,
    show_in_offers: draft.showInOffers,
    targets: Object.entries(draft.targets).map(([bookingType, target]) => ({
      booking_type: bookingType as TargetRequest["booking_type"],
      all_categories: target.allCategories,
      category_ids: target.allCategories ? [] : target.categoryIds,
      payment_kinds: target.paymentKinds as TargetRequest["payment_kinds"],
    })),
  };
}

function paiseToRupees(paise: number | null | undefined): string {
  if (paise == null) return "";
  const rest = paise % 100;
  const whole = String((paise - rest) / 100);
  return rest === 0 ? whole : `${whole}.${String(rest).padStart(2, "0")}`;
}

/** An instant as a `datetime-local` value in India time. */
function indiaLocal(iso: string): string {
  return new Intl.DateTimeFormat("sv-SE", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  })
    .format(new Date(iso))
    .replace(" ", "T");
}

/** A saved coupon as the form shows it, for editing. */
export function fromCoupon(coupon: CouponDetail): CouponDraft {
  return {
    code: coupon.code,
    title: coupon.title,
    customerLine: coupon.customer_line,
    targets: Object.fromEntries(
      coupon.targets.map((target) => [
        target.booking_type,
        {
          allCategories: target.all_categories ?? true,
          categoryIds: target.category_ids ?? [],
          paymentKinds: target.payment_kinds,
        },
      ]),
    ),
    discountType: coupon.discount_type,
    flat: paiseToRupees(coupon.flat_paise),
    percent: coupon.percent == null ? "" : String(coupon.percent),
    maxDiscount: paiseToRupees(coupon.max_discount_paise),
    minAmount: paiseToRupees(coupon.min_amount_paise),
    startsAt: indiaLocal(coupon.starts_at),
    endsAt: indiaLocal(coupon.ends_at),
    usesPerCustomer: String(coupon.uses_per_customer ?? 1),
    totalUses: coupon.total_uses == null ? "" : String(coupon.total_uses),
    budget: paiseToRupees(coupon.budget_paise),
    firstBookingOnly: coupon.first_booking_only ?? false,
    showInOffers: coupon.show_in_offers ?? true,
  };
}

/** The body of an edit. Once a coupon has a use, its code, discount and targets are not sent. */
export function toCouponEdit(
  draft: CouponDraft,
  rulesLocked: boolean,
): Schemas["PatchedOpsCouponWriteRequest"] {
  const request = toCouponRequest(draft);
  if (!rulesLocked) return request;
  return {
    title: request.title,
    customer_line: request.customer_line,
    starts_at: request.starts_at,
    ends_at: request.ends_at,
    uses_per_customer: request.uses_per_customer,
    total_uses: request.total_uses,
    budget_paise: request.budget_paise,
    first_booking_only: request.first_booking_only,
    show_in_offers: request.show_in_offers,
  };
}

/** The server's own words for a refused field ("A coupon with this code already exists."). */
export function couponErrorMessage(error: unknown): string {
  if (isApiRequestError(error)) {
    // A coupon's 409s are written for Operations: "This coupon already has 34 uses."
    if (error.status === 409) return error.message;
    const messages = Object.values(error.fieldErrors).flat();
    if (messages.length > 0) return messages.join(" ");
  }
  return friendlyErrorMessage(error);
}
