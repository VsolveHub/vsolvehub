"use client";

import { Dialog, Input } from "@vsolve/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { NAV_GROUPS } from "./nav-groups";

/** Open state for the quick-search dialog, plus the Ctrl/Cmd + K shortcut that toggles it. */
export function useQuickSearch() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return { open, setOpen };
}

/**
 * "Ctrl K" or "⌘ K", depending on the machine. Starts as Ctrl so server and first client render
 * agree, then switches on Apple platforms once mounted.
 */
export function useShortcutLabel() {
  const [label, setLabel] = useState("Ctrl K");
  useEffect(() => {
    const platform = navigator.platform || navigator.userAgent || "";
    if (/Mac|iPhone|iPad|iPod/i.test(platform)) setLabel("⌘ K");
  }, []);
  return label;
}

/** Jump to any screen in the console by name. Mounted once by the Operations shell. */
export function QuickSearchDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open]);

  const destinations = useMemo(
    () =>
      NAV_GROUPS.flatMap((group) =>
        group.links.map((link) => ({
          group: group.label,
          label: link.label,
          href: link.href,
        })),
      ).concat([
        { group: "Quick actions", label: "Book for a customer", href: "/operations/home-services?tab=book" },
        { group: "Quick actions", label: "Crew documents to verify", href: "/operations/partners?mode=crew-documents" },
        { group: "Quick actions", label: "Partner withdrawals", href: "/operations/payouts?tab=withdrawals" },
      ]),
    [],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return destinations;
    return destinations.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q) ||
        item.href.toLowerCase().includes(q),
    );
  }, [destinations, query]);

  const active = Math.min(activeIndex, Math.max(filtered.length - 1, 0));

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('[aria-current="true"]')?.scrollIntoView?.({ block: "nearest" });
  }, [active]);

  const close = () => {
    onOpenChange(false);
    setQuery("");
    setActiveIndex(0);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setQuery("");
          setActiveIndex(0);
        }
        onOpenChange(next);
      }}
      title="Go to a screen"
      description="Type a screen name, then use the arrow keys and Enter. This finds screens, not individual cases or partners."
    >
      <div className="space-y-3">
        <Input
          ref={inputRef}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" && filtered.length > 0) {
              e.preventDefault();
              setActiveIndex((active + 1) % filtered.length);
            } else if (e.key === "ArrowUp" && filtered.length > 0) {
              e.preventDefault();
              setActiveIndex((active - 1 + filtered.length) % filtered.length);
            } else if (e.key === "Enter" && filtered[active]) {
              e.preventDefault();
              const target = filtered[active].href;
              close();
              router.push(target);
            }
          }}
          placeholder="Screen name, e.g. refunds, areas, partners…"
          aria-label="Find an Operations screen"
        />
        <ul ref={listRef} className="max-h-72 divide-y divide-line overflow-y-auto rounded-control border border-line">
          {filtered.length === 0 ? (
            <li className="px-3 py-4 text-center text-xs text-text-secondary">
              No matching console screen.
            </li>
          ) : (
            filtered.map((item, index) => (
              <li key={`${item.group}-${item.href}`}>
                <Link
                  href={item.href}
                  onClick={close}
                  aria-current={index === active ? "true" : undefined}
                  className={`flex items-center justify-between gap-3 px-3 py-2.5 text-sm transition-colors hover:bg-surface-hover ${
                    index === active ? "bg-selected-surface" : ""
                  }`}
                >
                  <span className="font-medium text-text">{item.label}</span>
                  <span className="text-xs text-text-muted">{item.group}</span>
                </Link>
              </li>
            ))
          )}
        </ul>
      </div>
    </Dialog>
  );
}
