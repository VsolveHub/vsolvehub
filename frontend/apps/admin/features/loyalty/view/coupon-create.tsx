"use client";

import { friendlyErrorMessage } from "@vsolve/query";
import { Button, Card, ChoiceChips, ErrorState, Field, Input, Spinner } from "@vsolve/ui";
import { useState, type ReactNode } from "react";

import { isStepUpRequired, type StepUpSession } from "@/features/finance/queries";
import { StepUpGate } from "@/features/finance/view/step-up-gate";

import {
  COUPON_STEPS,
  EMPTY_COUPON,
  couponErrorMessage,
  fromCoupon,
  stepProblem,
  toCouponEdit,
  toCouponRequest,
  type CouponBookingType,
  type CouponDraft,
  type TargetDraft,
} from "../coupon-form";
import {
  rupees,
  useActivateCoupon,
  useCouponBookingTypes,
  useCreateCoupon,
  useUpdateCoupon,
  type OpsCouponDetail,
} from "../queries";

type Change = (changes: Partial<CouponDraft>) => void;

function Tick({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label
      className={`flex min-h-10 items-center gap-2.5 text-sm ${disabled ? "text-text-muted" : "text-text"}`}
    >
      <input
        type="checkbox"
        className="size-4"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      {label}
    </label>
  );
}

function toggled(values: string[], value: string, on: boolean): string[] {
  return on ? [...values, value] : values.filter((item) => item !== value);
}

function DetailsStep({
  draft,
  change,
  locked,
}: {
  draft: CouponDraft;
  change: Change;
  locked: boolean;
}) {
  return (
    <div className="grid max-w-md gap-4">
      <Field label="Code" description="4 to 20 letters or digits, for example FLAT50." required>
        <Input
          value={draft.code}
          maxLength={20}
          disabled={locked}
          onChange={(e) => change({ code: e.target.value.toUpperCase() })}
        />
      </Field>
      <Field label="Title" required>
        <Input value={draft.title} maxLength={120} onChange={(e) => change({ title: e.target.value })} />
      </Field>
      <Field label="Customer line" description="The sentence customers see." required>
        <Input
          value={draft.customerLine}
          maxLength={240}
          onChange={(e) => change({ customerLine: e.target.value })}
        />
      </Field>
    </div>
  );
}

function BookingTypesStep({
  draft,
  change,
  types,
}: {
  draft: CouponDraft;
  change: Change;
  types: CouponBookingType[];
}) {
  const setTarget = (type: string, target: TargetDraft) =>
    change({ targets: { ...draft.targets, [type]: target } });
  const tickType = (type: CouponBookingType, on: boolean) => {
    const targets = { ...draft.targets };
    if (on) {
      targets[type.booking_type] = {
        allCategories: true,
        categoryIds: [],
        paymentKinds: type.payment_kinds.map((payment) => payment.kind),
      };
    } else {
      delete targets[type.booking_type];
    }
    change({ targets });
  };

  return (
    <div className="grid gap-3">
      {types.map((type) => {
        const target = draft.targets[type.booking_type];
        return (
          <div key={type.booking_type} className="rounded-xl border border-line p-3">
            <Tick
              label={
                <span>
                  <span className="font-semibold">{type.label}</span>
                  {type.live ? null : " · No online payment yet"}
                </span>
              }
              checked={target !== undefined}
              disabled={!type.live}
              onChange={(on) => tickType(type, on)}
            />
            {target ? (
              <div className="mt-2 border-t border-line pt-3 pl-6">
                <ChoiceChips
                  name={`categories-${type.booking_type}`}
                  label={`Categories for ${type.label}`}
                  value={target.allCategories ? "all" : "some"}
                  options={[
                    { value: "all", label: "All categories" },
                    { value: "some", label: "Choose categories" },
                  ]}
                  onChange={(value) =>
                    setTarget(type.booking_type, {
                      ...target,
                      allCategories: value === "all",
                      // Choosing starts with everything ticked, so Ops unticks what to leave out.
                      categoryIds: value === "all" ? [] : type.categories.map((c) => c.id),
                    })
                  }
                />
                <p className="mt-2 text-xs text-text-secondary">
                  {target.allCategories
                    ? "Also covers categories added later."
                    : "Covers only the categories ticked here. New categories won't be added."}
                </p>
                {target.allCategories ? null : (
                  <div className="mt-1 grid gap-x-6 sm:grid-cols-2">
                    {type.categories.map((category) => (
                      <Tick
                        key={category.id}
                        label={category.name}
                        checked={target.categoryIds.includes(category.id)}
                        onChange={(on) =>
                          setTarget(type.booking_type, {
                            ...target,
                            categoryIds: toggled(target.categoryIds, category.id, on),
                          })
                        }
                      />
                    ))}
                  </div>
                )}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function PaymentsStep({
  draft,
  change,
  types,
}: {
  draft: CouponDraft;
  change: Change;
  types: CouponBookingType[];
}) {
  return (
    <div className="grid gap-4">
      {types.map((type) => {
        const target = draft.targets[type.booking_type];
        if (!target) return null;
        return (
          <fieldset key={type.booking_type}>
            <legend className="text-sm font-semibold text-text">{type.label}</legend>
            {type.payment_kinds.map((payment) => (
              <Tick
                key={payment.kind}
                label={payment.label}
                checked={target.paymentKinds.includes(payment.kind)}
                onChange={(on) =>
                  change({
                    targets: {
                      ...draft.targets,
                      [type.booking_type]: {
                        ...target,
                        paymentKinds: toggled(target.paymentKinds, payment.kind, on),
                      },
                    },
                  })
                }
              />
            ))}
          </fieldset>
        );
      })}
    </div>
  );
}

function DiscountStep({ draft, change }: { draft: CouponDraft; change: Change }) {
  return (
    <div className="grid max-w-md gap-4">
      <ChoiceChips
        name="discount-type"
        label="Kind of discount"
        value={draft.discountType}
        options={[
          { value: "FLAT", label: "Flat ₹ off" },
          { value: "PERCENT", label: "% off" },
        ]}
        onChange={(value) => change({ discountType: value as CouponDraft["discountType"] })}
      />
      {draft.discountType === "FLAT" ? (
        <Field label="Amount off (₹)" required>
          <Input inputMode="decimal" value={draft.flat} onChange={(e) => change({ flat: e.target.value })} />
        </Field>
      ) : (
        <>
          <Field label="Percent off" required>
            <Input inputMode="numeric" value={draft.percent} onChange={(e) => change({ percent: e.target.value })} />
          </Field>
          <Field label="Maximum discount (₹)" required>
            <Input inputMode="decimal" value={draft.maxDiscount} onChange={(e) => change({ maxDiscount: e.target.value })} />
          </Field>
        </>
      )}
      <Field label="Minimum amount (₹)">
        <Input inputMode="decimal" value={draft.minAmount} onChange={(e) => change({ minAmount: e.target.value })} />
      </Field>
    </div>
  );
}

function LimitsStep({ draft, change }: { draft: CouponDraft; change: Change }) {
  return (
    <div className="grid max-w-md gap-4">
      <Field label="Starts (India time)" required>
        <Input type="datetime-local" value={draft.startsAt} onChange={(e) => change({ startsAt: e.target.value })} />
      </Field>
      <Field label="Ends (India time)" required>
        <Input type="datetime-local" value={draft.endsAt} onChange={(e) => change({ endsAt: e.target.value })} />
      </Field>
      <Field label="Uses per customer" required>
        <Input inputMode="numeric" value={draft.usesPerCustomer} onChange={(e) => change({ usesPerCustomer: e.target.value })} />
      </Field>
      <Field label="Total uses" description="Leave empty for no limit.">
        <Input inputMode="numeric" value={draft.totalUses} onChange={(e) => change({ totalUses: e.target.value })} />
      </Field>
      <Field label="Total budget (₹)" description="Leave empty for no limit.">
        <Input inputMode="decimal" value={draft.budget} onChange={(e) => change({ budget: e.target.value })} />
      </Field>
      <div>
        <Tick
          label="First booking only"
          checked={draft.firstBookingOnly}
          onChange={(on) => change({ firstBookingOnly: on })}
        />
        <Tick
          label="Show in offers list"
          checked={draft.showInOffers}
          onChange={(on) => change({ showInOffers: on })}
        />
        {draft.showInOffers ? null : (
          <p className="text-xs text-text-secondary">
            This is a secret code. Only customers who type it can use it.
          </p>
        )}
      </div>
    </div>
  );
}

const WHEN = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kolkata",
});

function ReviewStep({ draft, types }: { draft: CouponDraft; types: CouponBookingType[] }) {
  const coupon = toCouponRequest(draft);
  const ticked = types.filter((type) => draft.targets[type.booking_type]);
  const rows: [string, string][] = [
    ["Code", coupon.code],
    ["Title", coupon.title],
    ["Customers see", coupon.customer_line],
    [
      "Discount",
      coupon.discount_type === "FLAT"
        ? `${rupees(coupon.flat_paise)} off`
        : `${coupon.percent}% off, maximum ${rupees(coupon.max_discount_paise)}`,
    ],
    ["Minimum amount", coupon.min_amount_paise ? rupees(coupon.min_amount_paise) : "None"],
    ["Starts", WHEN.format(new Date(coupon.starts_at))],
    ["Ends", WHEN.format(new Date(coupon.ends_at))],
    ["Uses per customer", String(coupon.uses_per_customer)],
    ["Total uses", coupon.total_uses ? String(coupon.total_uses) : "No limit"],
    ["Budget", coupon.budget_paise ? rupees(coupon.budget_paise) : "No limit"],
    ["First booking only", coupon.first_booking_only ? "Yes" : "No"],
    ["Offers list", coupon.show_in_offers ? "Shown" : "Hidden (secret code)"],
  ];

  return (
    <div className="grid gap-5">
      <dl className="grid gap-y-2 text-sm sm:grid-cols-[12rem_minmax(0,1fr)]">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-text-secondary">{label}</dt>
            <dd className="font-medium break-words text-text">{value}</dd>
          </div>
        ))}
      </dl>
      <div>
        <h3 className="text-sm font-bold text-text">Works on, and what VSolveHub earns</h3>
        <ul className="mt-2 grid gap-2">
          {ticked.map((type) => {
            const target = draft.targets[type.booking_type]!;
            const payments = type.payment_kinds
              .filter((payment) => target.paymentKinds.includes(payment.kind))
              .map((payment) => payment.label);
            const categories = target.allCategories
              ? "All categories"
              : type.categories
                  .filter((category) => target.categoryIds.includes(category.id))
                  .map((category) => category.name)
                  .join(", ");
            return (
              <li key={type.booking_type} className="rounded-xl border border-line p-3 text-sm">
                <p className="font-semibold text-text">{type.label}</p>
                <p className="mt-1 text-xs text-text-secondary">
                  {categories} · {payments.join(", ")}
                </p>
                {type.we_earn.map((line) => (
                  <p key={line} className="mt-1 text-xs text-text">
                    We earn: {line}
                  </p>
                ))}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

/** The six steps, for a new coupon or, given `editing`, for one that exists. */
export function CouponCreate({
  editing,
  onClose,
}: {
  editing?: OpsCouponDetail;
  onClose: () => void;
}) {
  const bookingTypes = useCouponBookingTypes();
  const create = useCreateCoupon();
  const update = useUpdateCoupon();
  const activate = useActivateCoupon();
  const locked = editing?.rules_locked ?? false;
  const [draft, setDraft] = useState(() => (editing ? fromCoupon(editing) : EMPTY_COUPON));
  const [step, setStep] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  /** Set once the draft exists, so trying Activate again never creates a second coupon. */
  const [savedId, setSavedId] = useState<string | null>(null);
  const [session, setSession] = useState<StepUpSession | null>(null);

  if (bookingTypes.isLoading) return <Spinner />;
  if (bookingTypes.error || !bookingTypes.data) {
    return (
      <ErrorState
        severity="warning"
        title="The coupon form could not be loaded"
        message={friendlyErrorMessage(bookingTypes.error)}
        actionLabel="Try again"
        onAction={() => void bookingTypes.refetch()}
      />
    );
  }

  const types = bookingTypes.data;
  const change: Change = (changes) => {
    setDraft((current) => ({ ...current, ...changes }));
    setProblem(null);
  };
  const next = () => {
    const found = stepProblem(draft, step, new Date());
    setProblem(found);
    if (found === null) setStep(step + 1);
  };
  const back = () => {
    setProblem(null);
    create.reset();
    setStep(step - 1);
  };
  const save = async (andActivate: boolean) => {
    create.reset();
    activate.reset();
    try {
      let id = savedId;
      if (id === null) {
        id = (await create.mutateAsync(toCouponRequest(draft))).id;
        setSavedId(id);
      }
      if (andActivate) await activate.mutateAsync(id);
      onClose();
    } catch {
      // Shown below from `create.error` or `activate.error`.
    }
  };

  const saveChanges = async () => {
    if (!editing) return;
    update.reset();
    try {
      await update.mutateAsync({ id: editing.id, body: toCouponEdit(draft, locked) });
      onClose();
    } catch {
      // Shown below from `update.error`.
    }
  };

  const failure = create.error ?? activate.error ?? update.error;
  const busy = create.isPending || activate.isPending || update.isPending;
  const last = COUPON_STEPS.length - 1;

  return (
    <div className="grid gap-4">
      <Card padding="md">
        <p className="text-xs font-semibold uppercase tracking-wide text-text-muted">
          Step {step + 1} of {COUPON_STEPS.length}
        </p>
        <h2 className="mt-1 mb-4 text-base font-bold text-text">{COUPON_STEPS[step]}</h2>

        {locked && step < 4 ? (
          <p className="mb-4 text-sm text-text-secondary">
            This coupon has been used, so its code, discount, booking types, categories and
            payments are locked.
          </p>
        ) : null}
        {step === 0 ? <DetailsStep draft={draft} change={change} locked={locked} /> : null}
        <fieldset disabled={locked} className="min-w-0">
          {step === 1 ? <BookingTypesStep draft={draft} change={change} types={types} /> : null}
          {step === 2 ? <PaymentsStep draft={draft} change={change} types={types} /> : null}
          {step === 3 ? <DiscountStep draft={draft} change={change} /> : null}
        </fieldset>
        {step === 4 ? <LimitsStep draft={draft} change={change} /> : null}
        {step === last ? <ReviewStep draft={draft} types={types} /> : null}

        {problem ? (
          <p role="alert" className="mt-4 text-sm text-danger-text">
            {problem}
          </p>
        ) : null}
        {failure ? (
          <ErrorState
            inline
            className="mt-4"
            severity="warning"
            title={
              editing
                ? "The changes were not saved"
                : savedId
                  ? "Saved as a draft, but not activated"
                  : "The coupon was not saved"
            }
            message={
              isStepUpRequired(failure)
                ? "Confirm it is you below, then try again."
                : couponErrorMessage(failure)
            }
          />
        ) : null}

        <div className="mt-5 flex flex-wrap gap-2">
          {savedId ? (
            <Button variant="ghost" onClick={onClose} disabled={busy}>
              Back to coupons
            </Button>
          ) : (
            <>
              <Button variant="ghost" onClick={step === 0 ? onClose : back} disabled={busy}>
                {step === 0 ? "Cancel" : "Back"}
              </Button>
              {step === last && !editing ? (
                <Button variant="outline" onClick={() => void save(false)} disabled={busy}>
                  Save draft
                </Button>
              ) : null}
            </>
          )}
          {step === last ? (
            <Button
              onClick={() => void (editing ? saveChanges() : save(true))}
              loading={busy}
              loadingLabel="Saving"
            >
              {editing ? "Save changes" : "Activate"}
            </Button>
          ) : (
            <Button onClick={next}>Next</Button>
          )}
        </div>
      </Card>

      {step === last ? (
        <StepUpGate
          session={session}
          onSteppedUp={(stepped) => {
            setSession(stepped);
            create.reset();
            update.reset();
            activate.reset();
          }}
        />
      ) : null}
    </div>
  );
}
