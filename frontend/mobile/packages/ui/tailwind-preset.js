/**
 * The one theme both apps use (owner decision 2026-11-30: one design system for the Customer and
 * Partner apps). Each app's tailwind.config.js adds only what is its own: `brand` (orange in the
 * Customer app, navy in the Partner app) and the Customer reviews marquee.
 *
 * Colours: signal, navy and warm are copied from frontend/packages/ui/src/tokens.css. `action.strong`
 * is phone-only: the orange to put white text on (#C2410C, about 5.2:1), because white on the brand
 * orange (#F87000) is too faint to read (about 2.9:1). Brand orange buttons keep navy text.
 *
 * Text sizes: use the scale (`text-xs` 12 to `text-3xl` 30), never `text-[..px]`; 12px is the
 * smallest. Tap targets: `min-h-touch` 44, `min-h-touch-lg` 48, `min-h-cta` 56 for the one main
 * action on a screen. `scripts/ui-guard.mjs` keeps new code to these rules.
 */
const signal = {
  50: "#fff4ec",
  100: "#ffe3d1",
  200: "#ffc4a0",
  300: "#ff9e63",
  400: "#fb8130",
  500: "#f87000",
  600: "#d65e00",
  700: "#a94900",
  800: "#8a3a00",
  900: "#5c2600",
};
const navy = {
  50: "#eef2fb",
  100: "#d9e2f5",
  200: "#b0c2e8",
  300: "#7d9ad6",
  400: "#4a70bf",
  500: "#2551a3",
  600: "#0f3a87",
  700: "#00246b",
  800: "#001a4e",
  900: "#00112e",
  950: "#000817",
};
const warm = {
  0: "#ffffff",
  25: "#fdfcfa",
  50: "#faf8f5",
  100: "#f4f1ec",
  200: "#e7e2da",
  300: "#d3ccc0",
  400: "#a89f90",
  500: "#756c5e",
  600: "#5f584d",
  700: "#453f37",
};

/** @type {import('tailwindcss').Config} */
module.exports = {
  // Without this empty list Tailwind loads its own defaults again under this preset, and they
  // override NativeWind's preset (its shadows, among others).
  presets: [],
  theme: {
    extend: {
      colors: {
        signal,
        navy,
        warm,
        canvas: warm[50],
        surface: { DEFAULT: warm[0], sunken: warm[100], hover: warm[50], muted: warm[100] },
        line: { DEFAULT: warm[200], strong: warm[500] },
        text: {
          DEFAULT: navy[900],
          secondary: warm[700],
          muted: warm[500],
          inverse: warm[0],
          link: navy[700],
        },
        action: {
          DEFAULT: signal[500],
          hover: signal[400],
          active: signal[600],
          text: navy[900],
          strong: "#c2410c",
          secondary: navy[700],
          "secondary-hover": navy[800],
          "secondary-text": warm[0],
          surface: signal[50],
          line: signal[200],
        },
        selected: { DEFAULT: navy[700], surface: navy[50], line: navy[200] },
        "focus-ring": { DEFAULT: navy[600], inverse: warm[0] },
        info: { DEFAULT: navy[700], surface: navy[50], line: navy[200], text: navy[700] },
        success: {
          DEFAULT: "#0e7c3a",
          surface: "#e8f6ed",
          line: "#a8ddbc",
          text: "#0e7c3a",
          active: "#0a5c2b",
        },
        warning: { DEFAULT: "#8a5200", surface: signal[50], line: signal[200], text: "#8a5200" },
        danger: { DEFAULT: "#b3261e", surface: "#fdecea", line: "#f4b8b3", text: "#b3261e" },
        accent: { 400: signal[400], 500: signal[500], 600: signal[600] },
        ink: { 800: navy[800], 900: navy[900] },
        border: warm[200],
        critical: { DEFAULT: "#b3261e", 50: "#fdecea", 200: "#f4b8b3" },
        aurora: { 1: "#2dd4bf", 2: "#34d399" },
      },
      borderRadius: { control: "0.5rem", card: "0.875rem", plate: "0.25rem" },
      minHeight: { touch: "2.75rem", "touch-lg": "3rem", cta: "3.5rem" },
      minWidth: { touch: "2.75rem", "touch-lg": "3rem" },
    },
  },
  palette: { signal, navy, warm },
};
