"use client";

import { Button, Disclosure, ErrorState, Field, Input, Select, Spinner } from "@vsolve/ui";
import { useState } from "react";

import {
  usePublishReferralProgram,
  useReferralPrograms,
  wholeNumber,
  type ReferralProgramVersion,
} from "../queries";
import { offerLines } from "../referral-offer";
import { FormDialog, RuleRow } from "./panel-parts";

type Sides = NonNullable<ReferralProgramVersion["reward_sides"]>;

const SIDES_LABEL: Record<Sides, string> = {
  BOTH: "Both people",
  REFERRER_ONLY: "Only the person who invites",
  REFEREE_ONLY: "Only the friend who joins",
};

interface TierRow {
  from: string;
  coins: string;
  walletRupees: string;
}

/** Client-spec launch tiers. A starting point for the form, not a server default. */
const SUGGESTED_TIERS: TierRow[] = [
  { from: "1", coins: "100", walletRupees: "" },
  { from: "4", coins: "150", walletRupees: "" },
  { from: "10", coins: "250", walletRupees: "" },
  { from: "25", coins: "350", walletRupees: "" },
  { from: "50", coins: "500", walletRupees: "" },
];

/** The form starts from the offer in force, so changing one number does not retype the rest. */
function rowsOf(offer: ReferralProgramVersion): TierRow[] {
  return offer.tiers.map((tier) => ({
    from: String(tier.min_qualified_referrals ?? 1),
    coins: String(tier.referrer_coins_amount ?? 0),
    walletRupees: tier.referrer_wallet_paise ? String(tier.referrer_wallet_paise / 100) : "",
  }));
}

function OfferList({ offer }: { offer: ReferralProgramVersion }) {
  return (
    <dl className="mt-1 grid gap-1">
      {offerLines(offer).map((line) => (
        <div key={line.who} className="flex flex-wrap gap-x-2">
          <dt>{line.who}:</dt>
          <dd className="font-semibold text-text">{line.gets}</dd>
        </div>
      ))}
    </dl>
  );
}

/** What a referral pays today, the form that changes it, and the offers before it. */
export function ReferralOffer() {
  const programs = useReferralPrograms();
  const [changing, setChanging] = useState(false);

  if (programs.isPending) return <Spinner />;
  if (programs.isError) {
    return (
      <ErrorState
        inline
        severity="warning"
        title="The offer could not be loaded"
        message="Try again in a moment."
        actionLabel="Try again"
        onAction={() => void programs.refetch()}
      />
    );
  }
  const current = programs.data.find((program) => program.is_active);
  const past = programs.data.filter((program) => program !== current);
  return (
    <RuleRow
      title="What it pays"
      action={
        <Button size="sm" variant="outline" onClick={() => setChanging(true)}>
          Change offer
        </Button>
      }
    >
      {current ? (
        <OfferList offer={current} />
      ) : (
        "The standard launch offer is used until you save your own."
      )}
      {past.length > 0 ? (
        <Disclosure summary={`Past offers (${past.length})`} className="mt-2">
          <div className="grid gap-3">
            {past.map((offer) => (
              <div key={offer.id}>
                <p className="font-semibold text-text">
                  {offer.version_code}, from {new Date(offer.effective_from).toLocaleDateString("en-IN")}
                  {offer.effective_until
                    ? ` to ${new Date(offer.effective_until).toLocaleDateString("en-IN")}`
                    : ""}
                </p>
                <OfferList offer={offer} />
              </div>
            ))}
          </div>
        </Disclosure>
      ) : null}
      {changing ? <OfferForm current={current} onClose={() => setChanging(false)} /> : null}
    </RuleRow>
  );
}

function OfferForm({ current, onClose }: { current: ReferralProgramVersion | undefined; onClose: () => void }) {
  const publish = usePublishReferralProgram();
  const friendPaise = current?.referee_wallet_paise ?? 0;
  const [versionCode, setVersionCode] = useState("");
  const [sides, setSides] = useState<Sides>(current?.reward_sides ?? "BOTH");
  const [refereeCoins, setRefereeCoins] = useState(String(current?.referee_coins_amount ?? 100));
  const [refereeWallet, setRefereeWallet] = useState(friendPaise ? String(friendPaise / 100) : "");
  const [tiers, setTiers] = useState<TierRow[]>(current ? rowsOf(current) : SUGGESTED_TIERS);
  const [showWallet, setShowWallet] = useState(
    friendPaise > 0 || tiers.some((tier) => tier.walletRupees !== ""),
  );

  const parsed = tiers.map((row) => ({
    from: wholeNumber(row.from),
    coins: row.coins.trim() === "" ? 0 : wholeNumber(row.coins),
    // Unticking "Also give wallet money" means none, whatever is still typed in the hidden boxes.
    wallet: !showWallet || row.walletRupees.trim() === "" ? 0 : wholeNumber(row.walletRupees),
  }));
  const friendWallet = !showWallet || refereeWallet.trim() === "" ? 0 : wholeNumber(refereeWallet);
  const froms = parsed.map((t) => t.from);
  const valid =
    versionCode.trim() !== "" &&
    parsed.every((t) => t.from != null && t.from >= 1 && t.coins != null && t.wallet != null) &&
    froms.includes(1) &&
    new Set(froms).size === froms.length &&
    wholeNumber(refereeCoins || "0") != null &&
    friendWallet != null;

  function submit() {
    publish.mutate(
      {
        version_code: versionCode.trim(),
        reward_sides: sides,
        referee_coins_amount: wholeNumber(refereeCoins || "0") ?? 0,
        referee_wallet_paise: (friendWallet ?? 0) * 100,
        tiers: parsed.map((t) => ({
          min_qualified_referrals: t.from ?? 1,
          referrer_coins_amount: t.coins ?? 0,
          referrer_wallet_paise: (t.wallet ?? 0) * 100,
        })),
      },
      { onSuccess: onClose },
    );
  }

  return (
    <FormDialog
      wide
      title="Change the referral offer"
      description="For friends who join after you save. Friends who already joined keep the offer they joined with."
      onClose={onClose}
      canSave={valid}
      saving={publish.isPending}
      saveLabel="Save offer"
      error={publish.error}
      errorMessage="That offer name may already be used, or two steps start at the same friend number."
      onSave={submit}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Offer name (only you see it)" showOptional={false}>
          <Input value={versionCode} onChange={(e) => setVersionCode(e.target.value)} placeholder="Diwali offer" maxLength={32} />
        </Field>
        <Field label="Who gets a reward" showOptional={false}>
          <Select value={sides} onChange={(e) => setSides(e.target.value as Sides)}>
            {Object.entries(SIDES_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Coins for the friend" showOptional={false}>
          <Input value={refereeCoins} onChange={(e) => setRefereeCoins(e.target.value)} />
        </Field>
      </div>

      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={showWallet} onChange={(e) => setShowWallet(e.target.checked)} />
        Also give wallet money
      </label>
      {showWallet ? (
        <Field label="Wallet ₹ for the friend" className="max-w-xs" showOptional={false}>
          <Input value={refereeWallet} onChange={(e) => setRefereeWallet(e.target.value)} />
        </Field>
      ) : null}

      <div>
        <h3 className="text-sm font-semibold text-navy-900">For the person who invites</h3>
        <p className="mt-0.5 text-xs text-text-secondary">
          Start at friend 1. Each step applies until the next one starts.
        </p>
        {tiers.map((row, index) => (
          <div
            key={index}
            className={`mt-2 grid grid-cols-1 gap-2 sm:items-end ${
              showWallet
                ? "sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto]"
                : "sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
            }`}
          >
            <Field label="From friend number" showOptional={false}>
              <Input
                value={row.from}
                onChange={(e) => setTiers(tiers.map((r, i) => (i === index ? { ...r, from: e.target.value } : r)))}
              />
            </Field>
            <Field label="Coins for each" showOptional={false}>
              <Input
                value={row.coins}
                onChange={(e) => setTiers(tiers.map((r, i) => (i === index ? { ...r, coins: e.target.value } : r)))}
              />
            </Field>
            {showWallet ? (
              <Field label="Wallet ₹ for each" showOptional={false}>
                <Input
                  value={row.walletRupees}
                  onChange={(e) =>
                    setTiers(tiers.map((r, i) => (i === index ? { ...r, walletRupees: e.target.value } : r)))
                  }
                />
              </Field>
            ) : null}
            {tiers.length > 1 ? (
              <Button variant="ghost" onClick={() => setTiers(tiers.filter((_, i) => i !== index))}>
                Remove
              </Button>
            ) : null}
          </div>
        ))}
        <Button
          variant="outline"
          className="mt-2"
          onClick={() => setTiers([...tiers, { from: "", coins: "", walletRupees: "" }])}
        >
          Add step
        </Button>
      </div>
    </FormDialog>
  );
}
