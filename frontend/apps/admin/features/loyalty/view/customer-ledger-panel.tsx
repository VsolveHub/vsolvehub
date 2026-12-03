"use client";

import { getStableIdempotencyKey } from "@vsolve/api-client";
import { Button, Card, ErrorState, Field, Input, Spinner } from "@vsolve/ui";
import { useState } from "react";

import { isStepUpRequired } from "@/features/finance/queries";

import { rupees, signedRupeesToPaise, useAdjustCoins, useAdjustWallet, useCustomerLedger } from "../queries";

function when(value?: string | null): string {
  return value ? new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "—";
}

/**
 * One customer's wallet, coins and referral history, with corrections. Lives on the customer
 * record, which passes the customer's phone; there is no separate lookup any more.
 */
export function CustomerLedgerPanel({
  phone,
  onStepUpRequired,
}: {
  phone: string;
  onStepUpRequired: (reason: string) => void;
}) {
  const ledger = useCustomerLedger(phone);
  const adjust = useAdjustCoins();
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");

  const amountValue = /^-?\d+$/.test(amount.trim()) ? Number(amount.trim()) : null;
  const wallet = useAdjustWallet();
  const [walletAmount, setWalletAmount] = useState("");
  const [walletReason, setWalletReason] = useState("");
  const [walletSaved, setWalletSaved] = useState(0);
  const walletPaise = signedRupeesToPaise(walletAmount);
  const data = ledger.data;

  return (
    <div className="grid gap-4">
      {ledger.isPending ? (
        <Spinner />
      ) : ledger.isError || !data ? (
        <ErrorState severity="warning" title="The wallet could not be loaded" message="Try again in a moment." />
      ) : (
        <>
          <Card padding="md">
            <h2 className="text-sm font-semibold">{data.phone_number}</h2>
            <dl className="mt-2 grid gap-1 text-sm sm:grid-cols-3">
              <div>Wallet available: {rupees(data.wallet_available_paise)}</div>
              <div>Wallet held at checkout: {rupees(data.wallet_reserved_paise)}</div>
              <div>Referral code: {data.referral_code || "—"}</div>
              <div>Spendable coins: {data.coins.spendable_coins ?? 0}</div>
              <div>Pending coins: {data.coins.pending_coins ?? 0}</div>
              <div>Locked coins: {data.coins.locked_coins ?? 0}</div>
            </dl>
            <p className="mt-2 text-sm">
              {data.referred_by
                ? `Referred by ${data.referred_by.referrer_phone} (${data.referred_by.status})`
                : "Not referred by anyone."}{" "}
              Has referred {data.referrals_made.length} customer(s).
            </p>
          </Card>

          <Card padding="md">
            <h2 className="text-sm font-semibold">Credit or debit the wallet</h2>
            <p className="mt-1 text-xs text-text-secondary">
              In rupees. Positive adds money the customer can spend (a goodwill credit); negative
              takes it back and cannot go below the available balance. The reason is saved on the
              entry.
            </p>
            <div className="mt-3 flex flex-wrap items-end gap-2">
              <Field label="Amount ₹ (e.g. 250 or -250)">
                <Input inputMode="decimal" value={walletAmount} onChange={(e) => setWalletAmount(e.target.value)} />
              </Field>
              <Field label="Reason" className="w-full min-w-0 sm:w-auto sm:min-w-64 sm:flex-1">
                <Input value={walletReason} maxLength={240} onChange={(e) => setWalletReason(e.target.value)} />
              </Field>
              <Button
                loading={wallet.isPending}
                disabled={walletPaise === null || walletReason.trim() === ""}
                onClick={() =>
                  wallet.mutate(
                    {
                      customer_id: data.customer_id,
                      amount_paise: walletPaise ?? 0,
                      reason: walletReason.trim(),
                      // One key per distinct request: a double tap is one credit.
                      idempotency_key: getStableIdempotencyKey(
                        `wallet-adjustment:${data.customer_id}:${walletPaise}:${walletReason.trim()}:${walletSaved}`,
                      ),
                    },
                    {
                      onSuccess: () => {
                        setWalletAmount("");
                        setWalletReason("");
                        setWalletSaved((count) => count + 1);
                      },
                      onError: (error) => {
                        if (isStepUpRequired(error)) {
                          onStepUpRequired("Your confirmation lapsed. The wallet was not changed.");
                        }
                      },
                    },
                  )
                }
              >
                {walletPaise !== null && walletPaise < 0 ? `Debit ${rupees(-walletPaise)}` : walletPaise ? `Credit ${rupees(walletPaise)}` : "Save"}
              </Button>
            </div>
            {wallet.isSuccess ? <p className="mt-2 text-sm text-success-text">Saved to the wallet ledger.</p> : null}
            {wallet.isError && !isStepUpRequired(wallet.error) ? (
              <ErrorState
                inline
                className="mt-2"
                severity="warning"
                title="Not saved"
                message="A debit cannot take the wallet below what the customer has available."
              />
            ) : null}
          </Card>

          <Card padding="md">
            <h2 className="text-sm font-semibold">Add or deduct coins</h2>
            <p className="mt-1 text-xs text-text-secondary">
              Positive adds coins, negative deducts spendable coins. The reason and your number are
              saved on the ledger entry.
            </p>
            <div className="mt-3 flex flex-wrap items-end gap-2">
              <Field label="Coins (e.g. 200 or -200)">
                <Input value={amount} onChange={(e) => setAmount(e.target.value)} />
              </Field>
              <Field label="Reason" className="w-full min-w-0 sm:w-auto sm:min-w-64 sm:flex-1">
                <Input value={reason} onChange={(e) => setReason(e.target.value)} />
              </Field>
              <Button
                loading={adjust.isPending}
                disabled={!amountValue || reason.trim() === ""}
                onClick={() =>
                  adjust.mutate(
                    { customer_id: data.customer_id, amount: amountValue ?? 0, reason: reason.trim() },
                    {
                      onSuccess: () => {
                        setAmount("");
                        setReason("");
                      },
                      onError: (error) => {
                        if (isStepUpRequired(error)) {
                          onStepUpRequired("Your confirmation lapsed. No coins were changed.");
                        }
                      },
                    },
                  )
                }
              >
                Save adjustment
              </Button>
            </div>
            {adjust.isError && !isStepUpRequired(adjust.error) ? (
              <ErrorState inline className="mt-2" severity="warning" title="Not saved" message="A deduction cannot exceed the spendable coins." />
            ) : null}
          </Card>

          <Card padding="md">
            <h2 className="text-sm font-semibold">V Coins ledger</h2>
            <div className="mt-2 md:overflow-x-auto">
              <table className="block w-full text-left text-xs md:table">
                <thead className="hidden text-text-muted md:table-header-group">
                  <tr>
                    <th className="py-1 pr-3">When</th>
                    <th className="py-1 pr-3">Type</th>
                    <th className="py-1 pr-3">Coins</th>
                    <th className="py-1 pr-3">Source</th>
                    <th className="py-1 pr-3">Rule</th>
                    <th className="py-1">Note</th>
                  </tr>
                </thead>
                <tbody className="block space-y-2 md:table-row-group md:space-y-0">
                  {data.coin_transactions.map((txn) => (
                    <tr
                      key={txn.id}
                      className="block rounded-control border border-line bg-surface-sunken/30 p-3 md:table-row md:rounded-none md:border-0 md:border-t md:border-border md:bg-transparent md:p-0"
                    >
                      <td className="flex items-center justify-between gap-2 whitespace-nowrap py-1 md:table-cell md:pr-3">
                        <span className="font-medium text-text-secondary md:hidden">When</span>
                        <span>{when(txn.created_at)}</span>
                      </td>
                      <td className="flex items-center justify-between gap-2 py-1 md:table-cell md:pr-3">
                        <span className="font-medium text-text-secondary md:hidden">Type</span>
                        <span>
                          {txn.kind}
                          {txn.status && txn.status !== "CAPTURED" ? ` (${txn.status.toLowerCase()})` : ""}
                        </span>
                      </td>
                      <td className="flex items-center justify-between gap-2 py-1 md:table-cell md:pr-3" data-numeric>
                        <span className="font-medium text-text-secondary md:hidden">Coins</span>
                        <span>{txn.amount}</span>
                      </td>
                      <td className="flex items-center justify-between gap-2 py-1 md:table-cell md:pr-3">
                        <span className="font-medium text-text-secondary md:hidden">Source</span>
                        <span>{txn.source_type ? `${txn.source_type} ${txn.source_id?.slice(0, 8) ?? ""}` : "—"}</span>
                      </td>
                      <td className="flex items-center justify-between gap-2 py-1 md:table-cell md:pr-3">
                        <span className="font-medium text-text-secondary md:hidden">Rule</span>
                        <span>{txn.rule_name || "—"}</span>
                      </td>
                      <td className="flex items-start justify-between gap-2 py-1 md:table-cell">
                        <span className="shrink-0 font-medium text-text-secondary md:hidden">Note</span>
                        <span className="text-right md:text-left">{txn.notes || "—"}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card padding="md">
            <h2 className="text-sm font-semibold">Wallet ledger</h2>
            <div className="mt-2 md:overflow-x-auto">
              <table className="block w-full text-left text-xs md:table">
                <thead className="hidden text-text-muted md:table-header-group">
                  <tr>
                    <th className="py-1 pr-3">When</th>
                    <th className="py-1 pr-3">Type</th>
                    <th className="py-1 pr-3">Amount</th>
                    <th className="py-1 pr-3">Status</th>
                    <th className="py-1 pr-3">Order</th>
                    <th className="py-1">Note</th>
                  </tr>
                </thead>
                <tbody className="block space-y-2 md:table-row-group md:space-y-0">
                  {data.wallet_transactions.map((txn) => (
                    <tr
                      key={txn.id}
                      className="block rounded-control border border-line bg-surface-sunken/30 p-3 md:table-row md:rounded-none md:border-0 md:border-t md:border-border md:bg-transparent md:p-0"
                    >
                      <td className="flex items-center justify-between gap-2 whitespace-nowrap py-1 md:table-cell md:pr-3">
                        <span className="font-medium text-text-secondary md:hidden">When</span>
                        <span>{when(txn.created_at)}</span>
                      </td>
                      <td className="flex items-center justify-between gap-2 py-1 md:table-cell md:pr-3">
                        <span className="font-medium text-text-secondary md:hidden">Type</span>
                        <span>{txn.kind}</span>
                      </td>
                      <td className="flex items-center justify-between gap-2 py-1 md:table-cell md:pr-3" data-numeric>
                        <span className="font-medium text-text-secondary md:hidden">Amount</span>
                        <span>{rupees(txn.amount_paise)}</span>
                      </td>
                      <td className="flex items-center justify-between gap-2 py-1 md:table-cell md:pr-3">
                        <span className="font-medium text-text-secondary md:hidden">Status</span>
                        <span>{txn.status}</span>
                      </td>
                      <td className="flex items-center justify-between gap-2 py-1 md:table-cell md:pr-3">
                        <span className="font-medium text-text-secondary md:hidden">Order</span>
                        <span>{txn.order_id?.slice(0, 8) ?? "—"}</span>
                      </td>
                      <td className="flex items-start justify-between gap-2 py-1 md:table-cell">
                        <span className="shrink-0 font-medium text-text-secondary md:hidden">Note</span>
                        <span className="text-right md:text-left">{txn.notes || "—"}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
