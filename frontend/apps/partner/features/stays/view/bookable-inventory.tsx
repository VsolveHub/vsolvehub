"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { request } from "@vsolve/api-client";
import { UserFacingError, friendlyErrorMessage } from "@vsolve/query";
import { Button, Field, Input, useT, formatMoney } from "@vsolve/ui";
import { getApiClient } from "@/lib/api/browser";
import { fetchStaySpaces, type StaySpace } from "../queries";

const periods = ["HOUR", "DAY", "NIGHT", "WEEK", "MONTH"] as const;

export function BookableInventory({ propertyId }: { propertyId: string }) {
  const t = useT();
  const spaces = useQuery({ queryKey: ["partner-stays", "spaces", propertyId], queryFn: () => fetchStaySpaces(propertyId) });
  return <section id="bookable-prices" className="scroll-mt-24 space-y-3">
    <h3 className="font-semibold text-navy-900">{t("stays.inventory.heading")}</h3>
    {spaces.isPending ? <p className="text-sm text-text-secondary">{t("common.loading")}</p> : null}
    {spaces.isError ? <p role="alert" className="text-sm text-danger-text">{friendlyErrorMessage(spaces.error)}</p> : null}
    {spaces.data?.length === 0 ? <p className="text-sm text-text-secondary">{t("stays.inventory.empty")}</p> : null}
    <div className="space-y-2">{spaces.data?.map(space => <SpaceRates key={space.id} space={space} />)}</div>
  </section>;
}

function SpaceRates({ space }: { space: StaySpace }) {
  const t = useT();
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const saved = (space.rates ?? {}) as Record<string, number>;
  const [draft, setDraft] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: async () => {
      const rates = Object.fromEntries(Object.entries(draft).filter(([, value]) => value.trim()).map(([period, value]) => [period, Math.round(Number(value) * 100)]));
      if (!Object.keys(rates).length || Object.values(rates).some(value => !Number.isSafeInteger(value) || value < 1 || value > 100000000)) throw new UserFacingError(t("stays.inventory.invalidPrice"));
      return request(() => getApiClient().PUT("/api/v1/partner/stays/spaces/{space_id}", { params: { path: { space_id: space.id } }, body: { rates } }));
    },
    onSuccess: () => { setEditing(false); void qc.invalidateQueries({ queryKey: ["partner-stays"] }); },
  });
  return <div className="min-w-0 rounded-control border border-line p-3">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0"><p className="break-words text-sm font-semibold">{space.floor} · {space.room_number} · {space.label}</p><p className="mt-1 text-xs text-text-secondary">{Object.entries(saved).map(([period, price]) => `${formatMoney(price)} / ${t(`stays.inventory.period.${period}`)}`).join(" · ")}</p></div>
      <Button size="sm" variant="outline" disabled={save.isPending} onClick={() => { setDraft(Object.fromEntries(Object.entries(saved).map(([period, price]) => [period, String(price / 100)]))); save.reset(); setEditing(!editing); }}>{t(editing ? "common.cancel" : "stays.inventory.editPrices")}</Button>
    </div>
    {editing ? <form className="mt-3 space-y-3" onSubmit={event => { event.preventDefault(); save.mutate(); }}>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">{periods.map(period => <Field key={period} label={`${t(`stays.inventory.period.${period}`)} (₹)`}><Input inputMode="decimal" value={draft[period] ?? ""} onChange={event => setDraft({ ...draft, [period]: event.target.value })} /></Field>)}</div>
      <p className="text-xs text-text-muted">{t("stays.inventory.priceHelp")}</p>
      {save.isError ? <p role="alert" className="text-sm text-danger-text">{friendlyErrorMessage(save.error)}</p> : null}
      <Button size="sm" type="submit" disabled={save.isPending}>{t(save.isPending ? "common.saving" : "common.save")}</Button>
    </form> : null}
  </div>;
}
