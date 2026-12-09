"use client";

import { useId } from "react";

import { cn } from "./cn";

export interface WhatsAppUpdatesSwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  /** The opt-in itself, naming WhatsApp and V Solve Hub. */
  label: string;
  /** Where it can be changed later. */
  hint?: string;
  /** Inline checkout choice without the standalone card treatment. */
  variant?: "card" | "inline";
  disabled?: boolean;
  className?: string;
}

/**
 * The WhatsApp opt-in, worded the same wherever it is asked: sign-in, checkout and settings.
 *
 * WhatsApp's policy requires the person to have chosen, and to have been told it is WhatsApp and
 * who will message them, so the label carries both. A native checkbox with `role="switch"`, so it
 * works with a keyboard and a screen reader and needs no script to be operable.
 */
export function WhatsAppUpdatesSwitch({
  checked,
  onCheckedChange,
  label,
  hint,
  variant = "card",
  disabled = false,
  className,
}: WhatsAppUpdatesSwitchProps) {
  const id = useId();
  return (
    <label
      htmlFor={id}
      className={cn(
        "flex cursor-pointer items-center gap-3",
        variant === "card" && "rounded-xl border border-line bg-surface px-4 py-3",
        variant === "inline" && "gap-2 rounded-none border-0 bg-transparent p-0",
        disabled && "cursor-not-allowed opacity-70",
        className,
      )}
    >
      {variant === "card" ? <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full bg-success-surface">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-success-text">
          <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />
        </svg>
      </span> : null}
      <span className="min-w-0 flex-1">
        <span className={cn("block text-sm font-semibold leading-5 text-navy-900", variant === "inline" && "whitespace-nowrap")}>{label}</span>
        {hint ? <span className="mt-0.5 block text-xs leading-5 text-text-muted">{hint}</span> : null}
      </span>
      <input
        id={id}
        type="checkbox"
        role="switch"
        aria-checked={checked}
        checked={checked}
        disabled={disabled}
        onChange={(event) => onCheckedChange(event.target.checked)}
        className="peer sr-only"
      />
      <span
        aria-hidden
        className={cn(
          "relative h-6 w-11 shrink-0 rounded-full transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-action",
          checked ? "bg-success-text" : "bg-line-strong",
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 size-5 rounded-full bg-white shadow transition-transform",
            checked ? "translate-x-5" : "translate-x-0.5",
          )}
        />
      </span>
    </label>
  );
}
