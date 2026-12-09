const preset = require("../../packages/ui/tailwind-preset");
const { SITE_COLORS } = require("./src/lib/site-colors");

const { signal } = preset.palette;

/** The shared theme (packages/ui/tailwind-preset.js) plus what is the Customer app's own. */
module.exports = {
  darkMode: "class",
  content: ["./app/**/*.{ts,tsx}", "./src/**/*.{ts,tsx}", "../../packages/ui/src/**/*.{ts,tsx}"],
  presets: [require("nativewind/preset"), preset],
  theme: {
    extend: {
      colors: {
        // The website's own colours, for screens that match it exactly.
        site: SITE_COLORS,
        // The Customer app's brand is the orange; the Partner app's is navy.
        brand: {
          DEFAULT: signal[500],
          50: signal[50],
          100: signal[100],
          200: signal[200],
          300: signal[300],
          400: signal[400],
          500: signal[500],
          600: signal[600],
          700: signal[700],
          800: signal[800],
          900: signal[900],
        },
      },
      keyframes: {
        "reviews-marquee": {
          from: { transform: "translateX(0)" },
          to: { transform: "translateX(-50%)" },
        },
      },
      animation: {
        "reviews-marquee": "reviews-marquee 55s linear infinite",
      },
    },
  },
};
