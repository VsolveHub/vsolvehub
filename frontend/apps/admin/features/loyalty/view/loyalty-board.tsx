"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { request } from "@vsolve/api-client";
import { Badge, Button, Card, ErrorState, Field, Input, Spinner, buttonStyles, formatMoney } from "@vsolve/ui";
import { Download } from "lucide-react";
import { useEffect, useState } from "react";

import { getApiClient } from "@/lib/api/browser";
import { PUBLIC_API_BASE_URL } from "@/lib/api/config";

import { RewardRulesCard } from "./reward-rules-card";

export function LoyaltyBoard() {
  const queryClient = useQueryClient();
  const burn = useQuery({
    queryKey: ["ops", "burn-policies"],
    queryFn: () => request(() => getApiClient().GET("/api/v1/ops/loyalty/burn-policies/")),
  });
  const policies = useQuery({
    queryKey: ["ops", "wallet-policies"],
    queryFn: () => request(() => getApiClient().GET("/api/v1/ops/wallet/policies/")),
  });
  const liability = useQuery({
    queryKey: ["ops", "wallet-liability"],
    queryFn: () => request(() => getApiClient().GET("/api/v1/ops/wallet/liability/")),
  });

  const [maxPercent, setMaxPercent] = useState("");
  const [coinValue, setCoinValue] = useState("");
  const [minPaise, setMinPaise] = useState("");
  const [maxPaise, setMaxPaise] = useState("");
  const [seeded, setSeeded] = useState(false);

  useEffect(() => {
    if (seeded || !burn.data || !policies.data) return;
    const burnPolicy = burn.data.find((policy) => policy.is_active) ?? burn.data[0];
    const walletPolicy = policies.data.find((policy) => policy.is_active) ?? policies.data[0];
    if (burnPolicy) {
      setMaxPercent(burnPolicy.max_burn_percent == null ? "" : String(burnPolicy.max_burn_percent));
      setCoinValue(burnPolicy.coin_value_paise == null ? "" : String(burnPolicy.coin_value_paise));
    }
    if (walletPolicy) {
      setMinPaise(walletPolicy.min_paise == null ? "" : String(walletPolicy.min_paise));
      setMaxPaise(walletPolicy.max_paise == null ? "" : String(walletPolicy.max_paise));
    }
    setSeeded(true);
  }, [burn.data, policies.data, seeded]);

  const publishBurn = useMutation({
    mutationFn: () =>
      request(() =>
        getApiClient().POST("/api/v1/ops/loyalty/burn-policies/", {
          body: {
            max_burn_percent: Number(maxPercent),
            coin_value_paise: Number(coinValue),
          },
        }),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["ops", "burn-policies"] });
    },
  });
  const publishWallet = useMutation({
    mutationFn: () =>
      request(() =>
        getApiClient().POST("/api/v1/ops/wallet/policies/", {
          body: { min_paise: Number(minPaise), max_paise: Number(maxPaise) },
        }),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["ops", "wallet-policies"] });
    },
  });
  if (burn.isPending || policies.isPending) {
    return <Spinner />;
  }
  if (burn.isError || policies.isError) {
    return (
      <ErrorState
        severity="warning"
        title="Loyalty settings could not be loaded"
        message="Operations access is required to read wallet and coin configuration."
      />
    );
  }

  return (
    <div className="mt-6 grid grid-cols-1 items-start gap-5 xl:grid-cols-2">
      <Card padding="md" className="xl:col-span-2">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-navy-900">Wallet liability</h2>
            <p className="mt-2 text-2xl font-bold tracking-tight tabular-nums text-navy-900">
              {liability.isError
                ? "Liability total is unavailable for this sign-in."
                : `${formatMoney(liability.data?.total_liability_paise ?? 0, { showPaise: true })} across ${(liability.data?.active_wallets_count ?? 0).toLocaleString("en-IN")} wallets`}
            </p>
          </div>
          <a
            className={buttonStyles({ variant: "outline", size: "sm", className: "whitespace-nowrap" })}
            href={`${PUBLIC_API_BASE_URL}/api/v1/ops/wallet/liability.xlsx`}
          >
            <Download className="mr-1.5 h-3.5 w-3.5 shrink-0" />
            Download Excel
          </a>
        </div>
      </Card>

      <Card padding="md" className="h-full">
        <h2 className="text-base font-semibold text-navy-900">V Coins at checkout</h2>
        <p className="mt-2 text-sm leading-relaxed text-text-secondary">
          Max % of an order customers can pay with coins, and what one coin is worth (10 paise =
          100 coins for ₹10).
        </p>
        <ul className="mt-4 flex flex-wrap items-center gap-2 rounded-control bg-surface-sunken px-3 py-2.5 text-sm text-text-secondary">
          {(burn.data ?? []).map((policy) => (
            <li key={policy.id} className="inline-flex items-center gap-2">
              <span className="font-medium text-text tabular-nums">
                {policy.max_burn_percent}% · {policy.coin_value_paise} paise/coin
              </span>
              {policy.is_active ? <Badge tone="success">Active</Badge> : null}
            </li>
          ))}
        </ul>
        <div className="mt-5 grid grid-cols-1 gap-4 border-t border-line pt-5 sm:grid-cols-2 sm:items-end">
          <Field label="Max % of an order" showOptional={false}>
            <Input value={maxPercent} onChange={(event) => setMaxPercent(event.target.value)} />
          </Field>
          <Field label="Coin value (paise per coin)" showOptional={false}>
            <Input value={coinValue} onChange={(event) => setCoinValue(event.target.value)} />
          </Field>
          <Button
            className="w-full whitespace-nowrap sm:col-span-2 sm:justify-self-start sm:w-auto"
            loading={publishBurn.isPending}
            disabled={
              maxPercent.trim() === "" ||
              coinValue.trim() === "" ||
              !Number.isInteger(Number(maxPercent)) ||
              !Number.isInteger(Number(coinValue))
            }
            onClick={() => publishBurn.mutate()}
          >
            Save coin policy
          </Button>
        </div>
      </Card>

      <Card padding="md" className="h-full">
        <h2 className="text-base font-semibold text-navy-900">Wallet top-up limits</h2>
        <p className="mt-2 text-sm leading-relaxed text-text-secondary">
          Set the minimum and maximum amount customers can add to their wallet. Enter amounts in paise.
        </p>
        <ul className="mt-4 flex flex-wrap items-center gap-2 rounded-control bg-surface-sunken px-3 py-2.5 text-sm text-text-secondary">
          {(policies.data ?? []).map((policy) => (
            <li key={policy.id} className="inline-flex items-center gap-2">
              <span className="font-medium text-text tabular-nums">
                {policy.min_paise}–{policy.max_paise} paise
              </span>
              {policy.is_active ? <Badge tone="success">Active</Badge> : null}
            </li>
          ))}
        </ul>
        <div className="mt-5 grid grid-cols-1 gap-4 border-t border-line pt-5 sm:grid-cols-2 sm:items-end">
          <Field label="Minimum paise" showOptional={false}>
            <Input value={minPaise} onChange={(event) => setMinPaise(event.target.value)} />
          </Field>
          <Field label="Maximum paise" showOptional={false}>
            <Input value={maxPaise} onChange={(event) => setMaxPaise(event.target.value)} />
          </Field>
          <Button
            className="w-full whitespace-nowrap sm:col-span-2 sm:justify-self-start sm:w-auto"
            loading={publishWallet.isPending}
            disabled={
              minPaise.trim() === "" ||
              maxPaise.trim() === "" ||
              !Number.isInteger(Number(minPaise)) ||
              !Number.isInteger(Number(maxPaise))
            }
            onClick={() => publishWallet.mutate()}
          >
            Publish top-up policy
          </Button>
        </div>
      </Card>

      <div className="xl:col-span-2">
        <RewardRulesCard />
      </div>
    </div>
  );
}
