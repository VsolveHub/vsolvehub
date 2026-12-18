"use client";

export function Choice({ label, selected, disabled, onPress }: {
  label: string;
  selected: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <button type="button" aria-pressed={selected} disabled={disabled} onClick={onPress}
      className="min-h-11 rounded-full border border-line px-4 py-2 text-sm font-semibold text-text transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action hover:border-action aria-pressed:border-action aria-pressed:bg-action aria-pressed:text-action-text disabled:opacity-60">
      {label}
    </button>
  );
}
