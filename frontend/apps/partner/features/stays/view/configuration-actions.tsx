"use client";

import { useT } from "@vsolve/ui";
import { Copy, MoreHorizontal, Pencil, Plus } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

import type { StayUnit } from "../queries";
import { configName } from "./room-management-model";

export function ConfigurationActions({ propertyId, unit, onAddRooms }: { propertyId: string; unit: StayUnit; onAddRooms?: () => void }) {
  const t = useT();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const path = `/stays/properties/${propertyId}/rooms/new`;
  const label = t("stays.copy.actions", { name: configName(unit) });

  useEffect(() => {
    if (!anchor) return;
    const close = () => setAnchor(null);
    const outside = (e: Event) => {
      if (e.target instanceof Node && !panel.current?.contains(e.target) && !trigger.current?.contains(e.target)) close();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        close();
        trigger.current?.focus({ preventScroll: true });
      }
    };
    panel.current?.querySelector<HTMLElement>("a, button")?.focus({ preventScroll: true });
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [anchor]);

  const row = "flex min-h-11 items-center gap-3 rounded-control px-3 py-2 text-sm font-semibold text-navy-900 hover:bg-selected-surface focus-visible:bg-selected-surface";
  return <>
    <button ref={trigger} type="button" aria-label={label} aria-expanded={!!anchor} aria-controls={anchor ? id : undefined}
      style={{ margin: -8 }}
      className="inline-flex size-11 items-center justify-center rounded-control text-text-link hover:bg-selected-surface"
      onClick={e => setAnchor(anchor ? null : e.currentTarget.getBoundingClientRect())}>
      <MoreHorizontal className="size-4" />
    </button>
    {anchor && createPortal(
      <div id={id} ref={panel} role="group" aria-label={label}
        className="fixed rounded-card border border-line bg-surface p-1.5 shadow-lg"
        style={{ zIndex: 100, width: "min(252px, calc(100vw - 24px))", right: Math.max(12, window.innerWidth - anchor.right),
          ...(anchor.bottom + (onAddRooms ? 204 : 156) < window.innerHeight ? { top: anchor.bottom + 4 } : { bottom: window.innerHeight - anchor.top + 4 }) }}>
        {onAddRooms && <button type="button" className={`${row} w-full text-left`} onClick={() => { setAnchor(null); onAddRooms(); }}><Plus className="size-4 shrink-0" />{t("stays.setup.rooms.addRooms")}</button>}
        <Link className={row} href={`${path}?edit=${unit.id}`}><Pencil className="size-4 shrink-0" />{t("stays.copy.edit")}</Link>
        <Link className={row} href={`${path}?roomType=${unit.room_type || unit.id}&copyFrom=${unit.id}`}><Copy className="size-4 shrink-0" />{t("stays.copy.duplicate")}</Link>
      </div>, document.body)}
  </>;
}
