const preset = require("../../packages/ui/tailwind-preset");

const { navy } = preset.palette;

/** The shared theme (packages/ui/tailwind-preset.js) plus what is the Partner app's own. */
module.exports = {
  darkMode: "class",
  content: ["./app/**/*.{ts,tsx}", "./src/**/*.{ts,tsx}", "../../packages/ui/src/**/*.{ts,tsx}"],
  presets: [require("nativewind/preset"), preset],
  theme: {
    extend: {
      colors: {
        // The Partner app's brand is navy; the Customer app's is the orange.
        brand: { DEFAULT: navy[700], 50: navy[50], 100: navy[100], 500: navy[600], 600: navy[700], 700: navy[800], 900: navy[900] },
      },
    },
  },
};
