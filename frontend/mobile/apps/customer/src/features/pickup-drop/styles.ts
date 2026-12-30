// Pick up & Drop only. Class names are literal so NativeWind can discover them.
export const pickup = {
  page: "flex-1 bg-canvas",
  card: "rounded-[20px] border border-line bg-surface shadow-sm",
  roundedCard: "!rounded-[20px]",
  tile: "rounded-[16px]",
  action: "min-h-cta min-w-touch !rounded-[16px]",
  sheet: "!rounded-t-[26px]",
  selectedCard: "border-action bg-action-surface",
  idleCard: "border-line bg-surface active:bg-surface-hover",
  selected: "border-navy-700 bg-navy-700",
  selectedText: "text-text-inverse",
  touch: "min-h-touch min-w-touch",
  heading: "text-lg font-extrabold text-text",
  secondary: "text-sm text-text-secondary",
  meta: "text-xs text-text-muted",
  // For native surfaces such as LinearGradient, which do not accept className.
  cardRadius: 20,
  tileRadius: 16,
} as const;
