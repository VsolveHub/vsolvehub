"use client";

import { Dialog, formatMoney, useT } from "@vsolve/ui";
import { ArrowLeft, ChevronRight, Copy, Plus } from "lucide-react";
import Image from "next/image";
import { useState } from "react";

import { periodKey, unitPrices, type StayProperty, type StayUnit } from "../queries";
import { configName, configurationFacilities } from "./room-management-model";

const card = "group flex w-full items-center gap-4 rounded-card border border-line bg-surface p-4 text-left shadow-xs transition hover:border-selected hover:bg-selected-surface hover:shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-selected";
const tile = "grid size-11 shrink-0 place-items-center rounded-control bg-selected-surface text-navy-700 transition group-hover:bg-surface";

/**
 * The first question when creating a configuration: copy an existing one, or start empty.
 *
 * A dialog over the rooms page, not a page of its own. Choosing hands the answer back: the
 * configuration to copy, or nothing for a fresh one.
 */
export function ConfigurationStartDialog({ open, property, rootName, options, onChoose, onClose }: { open: boolean; property: StayProperty; rootName: string; options: StayUnit[]; onChoose: (copyFrom?: string) => void; onClose: () => void }) {
  const t = useT();
  const [picking, setPicking] = useState(false);
  const close = () => { setPicking(false); onClose(); };

  return <Dialog open={open} onOpenChange={(next) => !next && close()} title={picking ? t("stays.copy.use") : t("stays.copy.create")} description={picking ? t("stays.copy.pick") : rootName} className="max-w-md">
    {picking ? <div className="space-y-3 pb-3">
      <button type="button" onClick={() => setPicking(false)} className="-ml-1 inline-flex min-h-11 items-center gap-2 rounded-control px-1 text-sm font-semibold text-text-link"><ArrowLeft className="size-4" aria-hidden />{t("stays.setup.back")}</button>
      <div className="space-y-2.5">{options.map((unit) => {
        const cover = unit.looks?.[0]?.media?.[0]?.url ?? unit.media?.[0]?.url;
        return <button type="button" key={unit.id} onClick={() => { setPicking(false); onChoose(unit.id); }} className={card}>
          {cover ? <Image unoptimized src={cover} alt="" width={56} height={56} className="size-14 shrink-0 rounded-control object-cover" /> : <span className={tile}><Copy className="size-5" aria-hidden /></span>}
          <span className="min-w-0 flex-1 space-y-1"><strong className="block break-words text-sm font-semibold text-navy-900">{configName(unit)}</strong><span className="block text-sm text-text-secondary">{unitPrices(unit, property.price_period).map((p) => `${formatMoney(p.amount_paise)} ${t(periodKey(p.period))}`).join(" · ")}</span><span className="block text-xs leading-relaxed text-text-muted">{configurationFacilities(unit).join(" · ")}</span></span>
          <ChevronRight className="size-4 shrink-0 text-text-muted transition group-hover:translate-x-0.5 group-hover:text-navy-700" aria-hidden />
        </button>;
      })}</div>
    </div> : <div className="space-y-3 pb-3 pt-1">
      <button type="button" disabled={!options.length} onClick={() => setPicking(true)} className={`${card} disabled:cursor-not-allowed disabled:opacity-60`}>
        <span className={tile}><Copy className="size-5" aria-hidden /></span>
        <span className="min-w-0 flex-1"><strong className="block text-sm font-semibold text-navy-900">{t("stays.copy.use")}</strong><span className="mt-1 block text-sm leading-relaxed text-text-secondary">{t("stays.copy.useHint")}</span></span>
        <ChevronRight className="size-4 shrink-0 text-text-muted transition group-hover:translate-x-0.5 group-hover:text-navy-700" aria-hidden />
      </button>
      <button type="button" onClick={() => { setPicking(false); onChoose(); }} className={card}>
        <span className={tile}><Plus className="size-5" aria-hidden /></span>
        <span className="min-w-0 flex-1"><strong className="block text-sm font-semibold text-navy-900">{t("stays.copy.fresh")}</strong><span className="mt-1 block text-sm leading-relaxed text-text-secondary">{t("stays.copy.freshHint")}</span></span>
        <ChevronRight className="size-4 shrink-0 text-text-muted transition group-hover:translate-x-0.5 group-hover:text-navy-700" aria-hidden />
      </button>
    </div>}
  </Dialog>;
}
